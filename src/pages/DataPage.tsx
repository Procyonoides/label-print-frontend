import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import type { CodeEntry, Codes, DataRow, Kind } from '../types'
import { getCodes, getImportStatus, startImport, uploadImportFile } from '../api'
import type { ImportKind, ImportStatus, ImportUpload } from '../api'
import { useBarcodes, useDataSummary } from '../lib/useBarcodes'
import { live } from '../lib/live'
import type { Notify } from '../lib/useToast'

// Keputusan user 2026-12-21 ("Plan A"): Excel TEMPLATE BARCODE = sumber utama data.
// Halaman ini hanya untuk melihat & mencari; data & kode diperbarui lewat tombol Import Excel (semua pengguna).

type Tab = 'data' | 'models' | 'colors'
const EMPTY_CODES: Codes = { productions: [], models: [], colors: [], sizes: [] }
const KIND_NAME: Record<ImportKind, string> = { G: 'GENAP', P: 'PECAHAN' }

const fmt = (n: number) => n.toLocaleString('id-ID')
const shortDate = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString('id-ID', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''
const fileSize = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.max(1, Math.round(bytes / 1024))} KB` : `${(bytes / 1024 / 1024).toLocaleString('id-ID', { maximumFractionDigits: 1 })} MB`

export default function DataPage({ notify }: { notify: Notify }) {
  const [tab, setTab] = useState<Tab>('data')
  const [codes, setCodes] = useState<Codes>(EMPTY_CODES)
  const imp = useImportStatus(notify)
  const [showImport, setShowImport] = useState(false)

  // daftar kode untuk tab kode; dimuat ulang setelah import / restore
  const loadCodes = useCallback(() => {
    getCodes()
      .then(setCodes)
      .catch((e: Error) => notify(`Gagal memuat kode: ${e.message}`, 'error'))
  }, [notify])
  useEffect(() => {
    loadCodes()
    return live.onMessage((m) => {
      if (m.type === 'codes-changed' || m.type === 'templates-reloaded') loadCodes()
    })
  }, [loadCodes])

  const job = imp.status?.job
  return (
    <div className="data-page panel">
      <div className="sub-tabs">
        <button className={tab === 'data' ? 'active' : ''} onClick={() => setTab('data')}>
          Data label
        </button>
        <button className={tab === 'models' ? 'active' : ''} onClick={() => setTab('models')}>
          Kode model <span className="count">{fmt(codes.models.length)}</span>
        </button>
        <button className={tab === 'colors' ? 'active' : ''} onClick={() => setTab('colors')}>
          Kode warna <span className="count">{fmt(codes.colors.length)}</span>
        </button>
        <div className="spacer" />
        <button className="btn-primary import-btn" onClick={() => setShowImport(true)}>
          📥 Import Excel
        </button>
      </div>
      {job?.state === 'running' && !showImport && (
        <div className="import-banner">
          <span>
            ⏳ <strong>{job.by}</strong> sedang mengimport Excel ({job.message?.replace(/…$/, '')}
            {!!job.rows && `, ${fmt(job.rows)} baris`}). Data diperbarui otomatis setelah selesai.
          </span>
          <button onClick={() => setShowImport(true)}>Lihat</button>
        </div>
      )}
      {tab === 'data' && <DataTable last={imp.status?.last ?? null} />}
      {tab === 'models' && <CodeTable title="model" items={codes.models} />}
      {tab === 'colors' && <CodeTable title="warna" items={codes.colors} />}
      {showImport && <ImportDialog imp={imp} onClose={() => setShowImport(false)} />}
    </div>
  )
}

// ---------------- Status import (dipakai tombol, banner & dialog) ----------------
type ImportState = ReturnType<typeof useImportStatus>

function useImportStatus(notify: Notify) {
  const [status, setStatus] = useState<ImportStatus | null>(null)
  const mine = useRef(false) // import dimulai dari tab ini → hasilnya sudah tampil di dialog, tidak perlu toast
  const refresh = useCallback(() => {
    getImportStatus()
      .then(setStatus)
      .catch(() => {})
  }, [])
  useEffect(() => {
    refresh()
    return live.onMessage((m) => {
      if (m.type !== 'data-import') return
      refresh()
      // import oleh orang lain selesai → kabari (yang mengimport sendiri melihat hasilnya di dialog)
      if (m.state === 'done' && !mine.current) notify(`Data diperbarui dari Excel oleh ${String(m.by)}`, 'success')
      if (m.state !== 'running') mine.current = false
    })
  }, [refresh, notify])
  // selama import jalan: tanya progres tiap detik
  const running = status?.job.state === 'running'
  useEffect(() => {
    if (!running) return
    const t = window.setInterval(refresh, 1000)
    return () => window.clearInterval(t)
  }, [running, refresh])
  const markMine = () => {
    mine.current = true
  }
  return { status, refresh, markMine }
}

// ---------------- Dialog import Excel ----------------
function ImportDialog({ imp, onClose }: { imp: ImportState; onClose: () => void }) {
  const summary = useDataSummary()
  const [files, setFiles] = useState<ImportUpload[]>([])
  const [uploading, setUploading] = useState('')
  const [error, setError] = useState('')
  const [started, setStarted] = useState(false) // import dimulai dari dialog ini → tampilkan hasilnya
  const job = imp.status?.job
  const running = job?.state === 'running'
  const totals = useMemo(
    () => ({
      G: summary.categories.reduce((n, c) => n + c.G, 0),
      P: summary.categories.reduce((n, c) => n + c.P, 0),
    }),
    [summary.categories],
  )

  // Esc menutup dialog (import tetap jalan di server)
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !uploading && onClose()
    document.addEventListener('keydown', onKey)
    return () => document.removeEventListener('keydown', onKey)
  }, [onClose, uploading])

  const choose = async (e: ChangeEvent<HTMLInputElement>) => {
    const list = Array.from(e.target.files ?? [])
    e.target.value = '' // supaya file yang sama bisa dipilih lagi
    setError('')
    for (const f of list) {
      setUploading(f.name)
      try {
        const u = await uploadImportFile(f)
        setFiles((prev) => [...prev.filter((x) => x.kind !== u.kind), u].sort((a, b) => a.kind.localeCompare(b.kind)))
      } catch (err) {
        setError(`${f.name}: ${(err as Error).message}`)
      }
    }
    setUploading('')
  }

  const start = async () => {
    setError('')
    try {
      imp.markMine()
      await startImport(files.map((f) => f.id))
      setStarted(true)
      setFiles([])
      imp.refresh()
    } catch (err) {
      setError((err as Error).message)
      if ((err as Error).message.includes('kedaluwarsa')) setFiles([])
    }
  }

  let body
  if (running) {
    const pct = job.rowsEstimate ? Math.min(99, Math.round(((job.rows ?? 0) / job.rowsEstimate) * 100)) : 0
    body = (
      <>
        <p>
          {job.by} sedang mengimport {job.files?.map((f) => KIND_NAME[f.kind]).join(' + ')} (mulai {shortDate(job.startedAt)}).
          File besar butuh ±1–2 menit. Dialog boleh ditutup, import tetap jalan.
        </p>
        <div className="progress">
          <div style={{ width: `${pct}%` }} />
        </div>
        <p className="muted small">
          {job.message} {!!job.rows && `· ${fmt(job.rows)} dari ±${fmt(job.rowsEstimate ?? 0)} baris`}
        </p>
      </>
    )
  } else if (started && job?.state === 'done' && job.result) {
    const r = job.result
    const c = r.codes
    body = (
      <>
        <p className="import-ok">✓ Import selesai. Semua PC sudah memakai data baru.</p>
        <table className="import-result">
          <tbody>
            {(Object.keys(r.rows) as ImportKind[]).map((k) => (
              <tr key={k}>
                <td>{KIND_NAME[k]}</td>
                <td className="num">{fmt(r.rows[k] ?? 0)} baris</td>
                <td className="muted">
                  {r.categories.filter((x) => x.kind === k).map((x) => `${x.name} ${fmt(x.rows)}`).join(' · ')}
                </td>
              </tr>
            ))}
            <tr>
              <td>Kode baru</td>
              <td colSpan={2}>
                {c.models.new} model · {c.colors.new} warna · {c.sizes.new} size · {c.productions.new} production
              </td>
            </tr>
            <tr>
              <td>Kode berubah</td>
              <td colSpan={2}>
                {c.models.changed} model · {c.colors.changed} warna · {c.sizes.changed} size · {c.productions.changed} production
              </td>
            </tr>
            <tr>
              <td>Bermasalah</td>
              <td colSpan={2}>
                {(Object.keys(r.problems) as ImportKind[]).map((k) => `${KIND_NAME[k]} ${fmt(r.problems[k] ?? 0)}`).join(' · ')}{' '}
                <span className="muted">(barcode beda dari rumus / kode belum ada di LIST; tetap disimpan apa adanya)</span>
              </td>
            </tr>
          </tbody>
        </table>
        {r.backup && <p className="muted small">Data sebelum import disimpan di backup: {r.backup}</p>}
      </>
    )
  } else {
    const failed = started && job?.state === 'error'
    body = (
      <>
        {failed && <p className="import-err">✗ {job.error}. Data lama tidak berubah.</p>}
        <p>
          Pilih file Excel <strong>TEMPLATE BARCODE GENAP</strong> dan/atau <strong>PECAHAN</strong> (.xlsx). Semua sheet DATA
          dan sheet LIST (kode model, warna, size) ikut dibaca.
        </p>
        <label className={`btn file-btn ${uploading ? 'disabled' : ''}`}>
          {uploading ? `Mengupload ${uploading}…` : 'Pilih file Excel…'}
          <input type="file" accept=".xlsx" multiple hidden disabled={!!uploading} onChange={choose} />
        </label>
        {files.length > 0 && (
          <ul className="import-files">
            {files.map((f) => (
              <li key={f.id}>
                <span className={`badge ${f.kind === 'G' ? 'ok' : 'warn'}`}>{KIND_NAME[f.kind]}</span> {f.name}{' '}
                <span className="muted small">
                  · {fileSize(f.sizeBytes)} · {f.categories.length} sheet · ±{fmt(f.rowsEstimate)} baris
                </span>
                <button className="link" onClick={() => setFiles((p) => p.filter((x) => x.id !== f.id))} title="Batal pilih">
                  ✕
                </button>
              </li>
            ))}
          </ul>
        )}
        {files.length > 0 && (
          <div className="import-warn">
            ⚠ Akan <strong>mengganti</strong>{' '}
            {files.map((f) => `semua ${fmt(totals[f.kind])} baris ${KIND_NAME[f.kind]}`).join(' dan ')} dengan isi file.
            {files.length === 1 && ` Data ${KIND_NAME[files[0].kind === 'G' ? 'P' : 'G']} tidak disentuh.`} Kode dari sheet LIST
            ditambah/diperbarui. Database di-backup otomatis dulu.
          </div>
        )}
      </>
    )
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !uploading && onClose()}>
      <div className="modal" role="dialog" aria-label="Import Excel">
        <div className="modal-title">📥 Import Excel TEMPLATE BARCODE</div>
        {body}
        {error && <p className="import-err">{error}</p>}
        <div className="modal-actions">
          {!running && !(started && job?.state === 'done') && (
            <button className="btn-primary" onClick={start} disabled={files.length === 0 || !!uploading}>
              Mulai import
            </button>
          )}
          <button onClick={onClose} disabled={!!uploading}>
            {running || (started && job?.state === 'done') ? 'Tutup' : 'Batal'}
          </button>
        </div>
      </div>
    </div>
  )
}

// ---------------- Tabel data label (hanya lihat & cari) ----------------
function DataTable({ last }: { last: ImportStatus['last'] }) {
  const [kind, setKind] = useState<Kind>(() => (localStorage.getItem('data-kind') === 'P' ? 'P' : 'G'))
  const [category, setCategory] = useState(() => localStorage.getItem('data-category') ?? 'BLOKER')
  const [search, setSearch] = useState('')
  const [onlyProblem, setOnlyProblem] = useState(false)
  const summary = useDataSummary()
  const { rows, total, loading, error, hasMore, loadMore } = useBarcodes({
    kind,
    category,
    q: search.trim(),
    status: onlyProblem ? 'problem' : 'all',
  })

  const changeView = (c: string, k: Kind) => {
    setCategory(c)
    setKind(k)
    localStorage.setItem('data-category', c)
    localStorage.setItem('data-kind', k)
  }
  const counts = summary.categories.find((c) => c.name === category)

  return (
    <>
      <div className="toolbar">
        <div className="seg kind-seg">
          <button className={kind === 'G' ? 'active' : ''} onClick={() => changeView(category, 'G')}>Genap</button>
          <button className={kind === 'P' ? 'active' : ''} onClick={() => changeView(category, 'P')}>Pecahan</button>
        </div>
        <select value={category} onChange={(e) => changeView(e.target.value, kind)}>
          {!summary.categories.some((c) => c.name === category) && <option>{category}</option>}
          {summary.categories.map((c) => (
            <option key={c.name} value={c.name}>
              {c.name} ({fmt(c[kind])})
            </option>
          ))}
        </select>
        <input className="search" placeholder="Cari model, warna, size, barcode…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <label className="check" title="Barcode beda dari rumus, atau kode model/warna/size belum terdaftar">
          <input type="checkbox" checked={onlyProblem} onChange={(e) => setOnlyProblem(e.target.checked)} />
          Hanya yang bermasalah
        </label>
      </div>

      <div className="table-wrap">
        <table className="grid">
          <thead>
            <tr>
              <th>Production</th>
              <th>Model</th>
              <th>Color</th>
              <th>Size</th>
              <th className="num">Qty</th>
              <th>Item</th>
              <th>Paint</th>
              <th>Barcode</th>
              <th>Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td>{r.production}</td>
                <td>{r.model}</td>
                <td>{r.color}</td>
                <td>{r.size}</td>
                <td className="num">{r.qty ?? ''}</td>
                <td>{r.item}</td>
                <td>{r.paint}</td>
                <td className="mono">{r.barcode || <span className="muted">(kosong)</span>}</td>
                <td><Status status={r.status} formula={r.formula} /></td>
              </tr>
            ))}
            {rows.length === 0 && (
              <tr>
                <td colSpan={9} className="empty">{error || (loading ? 'Memuat…' : 'Tidak ada data')}</td>
              </tr>
            )}
            {hasMore && (
              <tr>
                <td colSpan={9} className="empty">
                  <button onClick={loadMore} disabled={loading}>
                    {loading ? 'Memuat…' : `Muat lebih banyak (${fmt(total - rows.length)} lagi)`}
                  </button>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="status-bar">
        <span>
          Ditampilkan {fmt(rows.length)} dari {fmt(total)} baris
          {loading && <span className="muted"> · memuat…</span>}
        </span>
        {counts && (
          <span className="muted">
            {category}: {fmt(counts.G)} genap · {fmt(counts.P)} pecahan
          </span>
        )}
        <span className="muted import-last">
          {last
            ? `Import terakhir: ${last.files.map((f) => KIND_NAME[f.kind]).join(' + ')} oleh ${last.by} · ${shortDate(last.at)}`
            : 'Belum pernah import lewat aplikasi'}
        </span>
      </div>
    </>
  )
}

function Status({ status, formula }: { status: DataRow['status'] | null; formula: string | null }) {
  if (status === null) return <span className="muted small">…</span>
  if (status === 'ok') return <span className="badge ok">BENAR</span>
  if (status === 'diff') return <span className="badge bad" title={`Menurut rumus: ${formula}`}>BEDA</span>
  return <span className="badge warn" title="Kode model/warna/production/size belum ada di sheet LIST">? KODE</span>
}

// ---------------- Tabel kode model / warna (hanya lihat & cari; diubah lewat sheet LIST) ----------------
function CodeTable({ title, items }: { title: string; items: CodeEntry[] }) {
  const [search, setSearch] = useState('')
  const list = useMemo(() => {
    const words = search.trim().toUpperCase().split(/\s+/).filter(Boolean)
    if (words.length === 0) return items
    return items.filter((it) => {
      const hay = [it.name, it.code, it.longName ?? ''].join(' ').toUpperCase()
      return words.every((w) => hay.includes(w))
    })
  }, [items, search])
  // daftar warna ±1.300 baris: digambar per 300 supaya cepat, tombol "Tampilkan lagi" menambah 300 berikutnya
  const STEP = 300
  const [visible, setVisible] = useState(STEP)

  return (
    <>
      <div className="toolbar">
        <input
          className="search"
          placeholder={`Cari ${title}…`}
          value={search}
          onChange={(e) => {
            setSearch(e.target.value)
            setVisible(STEP)
          }}
        />
      </div>
      <div className="table-wrap">
        <table className="grid">
          <thead>
            <tr>
              <th>Nama {title}</th>
              <th>Kode</th>
              <th>Nama panjang</th>
            </tr>
          </thead>
          <tbody>
            {list.slice(0, visible).map((it) => (
              <tr key={it.id}>
                <td>{it.name}</td>
                <td className="mono">{it.code}</td>
                <td>{it.longName}</td>
              </tr>
            ))}
            {list.length === 0 && (
              <tr>
                <td colSpan={3} className="empty">Tidak ada yang cocok</td>
              </tr>
            )}
            {list.length > visible && (
              <tr>
                <td colSpan={3} className="empty">
                  <button onClick={() => setVisible((v) => v + STEP)}>
                    Tampilkan {fmt(Math.min(STEP, list.length - visible))} lagi ({fmt(list.length - visible)} belum tampil)
                  </button>
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="status-bar">
        <span>
          {fmt(list.length)} dari {fmt(items.length)} kode {title}
        </span>
        <span className="muted">Diubah lewat sheet LIST di Excel, lalu Import Excel</span>
      </div>
    </>
  )
}
