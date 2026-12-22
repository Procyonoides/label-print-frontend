import { useEffect, useMemo, useRef, useState } from 'react'
import type { DataRow, Kind, QcLabel, Template } from '../types'
import { getTemplates, printLabels, saveTemplate, sendPrint } from '../api'
import type { BarcodeQuery } from '../api'
import QcLabelSvg from '../components/QcLabelSvg'
import { TemplateSvg } from '../components/LabelSvg'
import { LABEL_H_MM, LABEL_W_MM, renderTemplate } from '../lib/labelRaster'
import { rowToData, templateCategory, usesData } from '../lib/labelData'
import { qcPassTemplate } from '../lib/qcTemplate'
import { live } from '../lib/live'
import PrintSettingsFields from '../components/PrintSettingsFields'
import { usePrinterSettings } from '../lib/printSettings'
import { useBarcodes, useDataSummary } from '../lib/useBarcodes'
import type { Notify } from '../lib/useToast'

type Props = {
  printer: string
  notify: Notify
}

type SearchField = NonNullable<BarcodeQuery['field']>

// Pilihan template: QC PASS layout lama (ZPL hardcode label_qc.py, cadangan) atau template Designer
const QC_OLD = 'qc-lama'
const TEMPLATE_KEY = 'print-template'
// Filter production (diingat per browser). Belum pernah memilih → HSK R (permintaan user 2026-12-21). '' = semua
const PRODUCTION_KEY = 'print-production'
const DEFAULT_PRODUCTION = 'HSK R'
const yieldUi = () => new Promise((r) => setTimeout(r)) // beri kesempatan browser menggambar ulang (progress)

function toLabel(r: DataRow): QcLabel {
  return { model: r.model, color: r.color, size: r.size, prd: r.production, item: r.item, qty: r.qty ?? 0, barcode: r.barcode }
}

export default function PrintPage({ printer, notify }: Props) {
  const [category, setCategory] = useState(() => localStorage.getItem('category') ?? 'BLOKER')
  const [kind, setKind] = useState<Kind>(() => (localStorage.getItem('print-kind') === 'P' ? 'P' : 'G'))
  const [production, setProduction] = useState(() => localStorage.getItem(PRODUCTION_KEY) ?? DEFAULT_PRODUCTION)
  const [search, setSearch] = useState('')
  const [field, setField] = useState<SearchField>('all')
  // baris yang dicentang disimpan lengkap (bukan hanya id), karena bisa tidak tampil lagi setelah cari lain
  const [checked, setChecked] = useState<Map<number, DataRow>>(new Map())
  const [copies, setCopies] = useState<Record<number, number>>({})
  const [bulkCopies, setBulkCopies] = useState(1)
  const [activeId, setActiveId] = useState<number | null>(null)
  const [page, setPage] = useState(0)
  const [printing, setPrinting] = useState(false)
  const [progress, setProgress] = useState('')
  const [settings, setSettings] = usePrinterSettings(printer)

  // ---- Template ----
  const [templates, setTemplates] = useState<Template[]>([])
  const [tplChoice, setTplChoice] = useState(() => localStorage.getItem(TEMPLATE_KEY))
  useEffect(() => {
    let alive = true
    const load = () =>
      getTemplates()
        .then((l) => alive && setTemplates(l))
        .catch(() => alive && setTemplates([]))
    load()
    // template diubah / dihapus di PC lain, atau database di-restore → muat ulang daftar
    const off = live.onMessage((m) => {
      if (m.type === 'template-saved' || m.type === 'template-deleted' || m.type === 'templates-reloaded') load()
    })
    return () => {
      alive = false
      off()
    }
  }, [])
  // template barcode = tab Barcode di Designer; stiker biasa / stiker CU = tab Stiker (tanpa data, semua label sama)
  const dataTemplates = templates.filter((t) => templateCategory(t) === 'barcode')
  const plainTemplates = templates.filter((t) => templateCategory(t) === 'sticker')
  const cuTemplates = templates.filter((t) => templateCategory(t) === 'cu')
  // belum pernah memilih → template barcode pertama yang memakai data; template sudah dihapus → QC lama
  const tplId = tplChoice ?? (dataTemplates.find(usesData) ?? dataTemplates[0])?.id ?? QC_OLD
  const template = templates.find((t) => t.id === tplId) ?? null // null = QC PASS layout lama
  const chooseTemplate = (id: string) => {
    setTplChoice(id)
    localStorage.setItem(TEMPLATE_KEY, id)
  }
  // belum ada template barcode → buat template QC PASS bawaan (bisa diedit di Designer) langsung dari sini
  const [creating, setCreating] = useState(false)
  const createQcTemplate = async () => {
    setCreating(true)
    try {
      const saved = await saveTemplate(qcPassTemplate(`qc-${Date.now().toString(36)}`))
      setTemplates((l) => [...l, saved])
      chooseTemplate(saved.id)
      notify('Template QC PASS dibuat. Desainnya bisa diubah di menu Designer.', 'success')
    } catch (e) {
      notify((e as Error).message, 'error')
    } finally {
      setCreating(false)
    }
  }
  const tooBig =
    !!template &&
    (Math.min(template.widthMm, template.heightMm) > LABEL_W_MM || Math.max(template.widthMm, template.heightMm) > LABEL_H_MM)

  // production pilihan sudah tidak ada di data (mis. setelah import ulang) → tampilkan semua (pilihan tetap diingat)
  const summary = useDataSummary(production)
  const prod = summary.production
  const chooseProduction = (p: string) => {
    setProduction(p)
    localStorage.setItem(PRODUCTION_KEY, p)
  }
  const { rows: filtered, total, loading, error, hasMore, loadMore } = useBarcodes({
    kind,
    category,
    production: prod,
    q: search.trim(),
    field,
  })

  // Job print = baris yang dicentang (urut seperti di Excel), diulang sesuai copies
  const job = useMemo(() => [...checked.values()].sort((a, b) => a.id - b.id), [checked])
  const jobLabels = useMemo(
    () => job.flatMap((r) => Array.from({ length: copies[r.id] ?? 1 }, () => r)),
    [job, copies],
  )
  const totalPages = Math.ceil(jobLabels.length / 2)
  const pageIdx = Math.min(page, Math.max(0, totalPages - 1))

  // Belum ada yang dicentang → preview baris yang diklik, atau baris pertama sebagai contoh
  const activeRow = filtered.find((r) => r.id === activeId) ?? checked.get(activeId ?? -1) ?? filtered[0] ?? null
  const isSample = jobLabels.length === 0
  const previewPair: (DataRow | null)[] = isSample
    ? [activeRow, null]
    : [jobLabels[pageIdx * 2] ?? null, jobLabels[pageIdx * 2 + 1] ?? null]
  const wrongPrinter = printer !== '' && !printer.includes('ZT411')

  const shownIds = new Set(filtered.map((r) => r.id))
  const hiddenChecked = job.filter((r) => !shownIds.has(r.id)).length
  const allFilteredChecked = filtered.length > 0 && filtered.every((r) => checked.has(r.id))

  const changeCategory = (c: string, k: Kind = kind) => {
    setCategory(c)
    setKind(k)
    localStorage.setItem('category', c)
    localStorage.setItem('print-kind', k)
    setChecked(new Map())
    setActiveId(null)
    setPage(0)
  }

  // data diganti lewat Import Excel (di PC mana pun) → nomor baris berubah, centang & copies lama direset
  const checkedCount = useRef(0)
  useEffect(() => {
    checkedCount.current = checked.size
  }, [checked])
  useEffect(
    () =>
      live.onMessage((m) => {
        if (m.type !== 'data-changed' || !m.reloaded) return
        if (checkedCount.current > 0) notify(`Data diperbarui dari Excel oleh ${String(m.by)}: centang direset, pilih lagi`, 'info')
        setChecked(new Map())
        setCopies({})
        setActiveId(null)
        setPage(0)
      }),
    [notify],
  )

  const toggle = (r: DataRow) => {
    setChecked((prev) => {
      const next = new Map(prev)
      if (next.has(r.id)) next.delete(r.id)
      else next.set(r.id, r)
      return next
    })
  }

  // centang/hapus centang semua baris yang TAMPIL di tabel
  const toggleAllFiltered = () => {
    setChecked((prev) => {
      const next = new Map(prev)
      if (allFilteredChecked) filtered.forEach((r) => next.delete(r.id))
      else filtered.forEach((r) => next.set(r.id, r))
      return next
    })
  }

  const setRowCopies = (id: number, n: number) => {
    setCopies((prev) => ({ ...prev, [id]: Math.max(1, Math.min(999, Math.floor(n) || 1)) }))
  }

  const applyBulkCopies = () => {
    setCopies((prev) => {
      const next = { ...prev }
      job.forEach((r) => (next[r.id] = bulkCopies))
      return next
    })
  }

  // Klik baris → preview lompat ke label pertama baris itu (kalau dicentang)
  const focusRow = (r: DataRow) => {
    setActiveId(r.id)
    const idx = jobLabels.findIndex((x) => x.id === r.id)
    if (idx >= 0) setPage(Math.floor(idx / 2))
  }

  const handlePrint = async () => {
    if (!printer) return notify('Pilih printer dulu di bagian atas', 'error')
    if (jobLabels.length === 0) return notify('Centang dulu data yang mau dicetak', 'error')
    if (jobLabels.length > 20 && !confirm(`Cetak ${jobLabels.length} label (${totalPages} baris kertas)?`)) return
    if (template) {
      // baris tanpa barcode (kosong / #N/A di Excel) → labelnya tercetak tanpa batang barcode
      const needBarcode = template.elements.some((e) => e.type === 'barcode' && e.field === 'barcode')
      const noBarcode = job.filter((r) => !r.barcode.trim()).length
      if (needBarcode && noBarcode > 0 && !confirm(`${noBarcode} baris tidak punya barcode, labelnya dicetak tanpa barcode. Lanjutkan?`)) return
    }
    setPrinting(true)
    try {
      if (!template) {
        await sendPrint('/api/print-qc', {
          printer,
          labels: job.map((r) => ({ ...toLabel(r), copies: copies[r.id] ?? 1 })),
          speed: settings.speed,
          darkness: settings.darkness,
          method: settings.method,
        })
      } else {
        // tiap baris data digambar sekali di browser (copies memakai gambar yang sama)
        const labels = []
        const warnings = new Set<string>()
        for (let i = 0; i < job.length; i++) {
          if (i % 10 === 0) {
            setProgress(`Menyiapkan ${i + 1}/${job.length}…`)
            await yieldUi()
          }
          const r = job[i]
          const { width, height, bytesPerRow, hex, barcodes, warnings: w } = await renderTemplate(template, rowToData(r))
          w.forEach((x) => warnings.add(x))
          labels.push({ width, height, bytesPerRow, hex, barcodes, copies: copies[r.id] ?? 1 })
        }
        warnings.forEach((w) => notify(w, 'error'))
        setProgress('Mengirim ke printer…')
        await printLabels({ printer, labels, speed: settings.speed, darkness: settings.darkness, method: settings.method })
      }
      notify(`Terkirim: ${jobLabels.length} label (${totalPages} baris kertas)`, 'success')
    } catch (e) {
      notify((e as Error).message, 'error')
    } finally {
      setPrinting(false)
      setProgress('')
    }
  }

  return (
    <div className="print-page">
      {/* ---------- Kiri: data ---------- */}
      <section className="panel data-panel">
        <div className="cat-tabs">
          {summary.categories.map((c) => (
            <button key={c.name} className={c.name === category ? 'active' : ''} onClick={() => changeCategory(c.name)}>
              {c.name}
              <span className="count">{c[kind].toLocaleString('id-ID')}</span>
            </button>
          ))}
        </div>

        <div className="toolbar">
          <select
            className="prod-select"
            value={prod}
            onChange={(e) => chooseProduction(e.target.value)}
            title="Filter production (dari data hasil import Excel). Centang yang sudah dipilih tidak hilang."
          >
            <option value="">Semua production</option>
            {summary.productions.map((p) => (
              <option key={p.name} value={p.name}>
                {p.name}
              </option>
            ))}
            {/* sebelum daftar dimuat, pilihan tersimpan tetap tampil */}
            {prod && !summary.productions.some((p) => p.name === prod) && <option value={prod}>{prod}</option>}
          </select>
          <div className="seg kind-seg">
            <button className={kind === 'G' ? 'active' : ''} onClick={() => changeCategory(category, 'G')} title="Qty ikat penuh">
              Genap
            </button>
            <button className={kind === 'P' ? 'active' : ''} onClick={() => changeCategory(category, 'P')} title="Qty sisa (kurang dari genap)">
              Pecahan
            </button>
          </div>
          <input
            className="search"
            placeholder="Cari…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select value={field} onChange={(e) => setField(e.target.value as SearchField)}>
            <option value="all">Semua kolom</option>
            <option value="model">Model</option>
            <option value="color">Color</option>
            <option value="size">Size</option>
            <option value="barcode">Barcode</option>
            <option value="production">Production</option>
          </select>
          <div className="spacer" />
          <span className="muted">Copies terpilih:</span>
          <input
            type="number"
            className="num"
            min={1}
            value={bulkCopies}
            onChange={(e) => setBulkCopies(Math.max(1, Number(e.target.value) || 1))}
          />
          <button onClick={applyBulkCopies} disabled={job.length === 0}>
            Terapkan
          </button>
          <button onClick={() => setChecked(new Map())} disabled={checked.size === 0}>
            Kosongkan
          </button>
        </div>

        <div className="table-wrap">
          <table className="grid">
            <thead>
              <tr>
                <th className="col-check">
                  <input type="checkbox" checked={allFilteredChecked} onChange={toggleAllFiltered} title="Centang semua yang tampil" />
                </th>
                <th className="col-copies">Copies</th>
                <th>Production</th>
                <th>Model</th>
                <th>Color</th>
                <th>Size</th>
                <th className="num">Qty</th>
                <th>Item</th>
                <th>Barcode</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((r) => {
                const on = checked.has(r.id)
                return (
                  <tr
                    key={r.id}
                    className={`${on ? 'checked' : ''} ${r.id === activeId ? 'active' : ''}`}
                    onClick={() => focusRow(r)}
                  >
                    <td className="col-check" onClick={(e) => e.stopPropagation()}>
                      <input type="checkbox" checked={on} onChange={() => toggle(r)} />
                    </td>
                    <td className="col-copies" onClick={(e) => e.stopPropagation()}>
                      <div className="stepper">
                        <button onClick={() => setRowCopies(r.id, (copies[r.id] ?? 1) - 1)}>−</button>
                        <input
                          type="number"
                          min={1}
                          value={copies[r.id] ?? 1}
                          onChange={(e) => setRowCopies(r.id, Number(e.target.value))}
                        />
                        <button onClick={() => setRowCopies(r.id, (copies[r.id] ?? 1) + 1)}>+</button>
                      </div>
                    </td>
                    <td>{r.production}</td>
                    <td>{r.model}</td>
                    <td>{r.color}</td>
                    <td>{r.size}</td>
                    <td className="num">{r.qty ?? ''}</td>
                    <td>{r.item}</td>
                    <td className="mono">{r.barcode}</td>
                  </tr>
                )
              })}
              {filtered.length === 0 && (
                <tr>
                  <td colSpan={9} className="empty">
                    {error || (loading ? 'Memuat…' : search.trim() ? 'Tidak ada yang cocok dengan pencarian' : `Belum ada data ${kind === 'G' ? 'genap' : 'pecahan'} untuk ${category}`)}
                  </td>
                </tr>
              )}
              {hasMore && (
                <tr>
                  <td colSpan={9} className="empty">
                    <button onClick={loadMore} disabled={loading}>
                      {loading ? 'Memuat…' : `Muat lebih banyak (${(total - filtered.length).toLocaleString('id-ID')} lagi)`}
                    </button>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>

        <div className="status-bar">
          <span>
            Ditampilkan {filtered.length.toLocaleString('id-ID')} dari {total.toLocaleString('id-ID')}
            {loading && <span className="muted"> · memuat…</span>}
          </span>
          <span>
            Dicentang <b>{job.length}</b> baris data
            {hiddenChecked > 0 && <span className="muted"> ({hiddenChecked} tidak tampil karena filter/pencarian)</span>}
          </span>
        </div>
      </section>

      {/* ---------- Kanan: preview & print ---------- */}
      <section className="panel preview-panel">
        <div className="preview-head">
          <h3>
            Preview {isSample && activeRow && <span className="muted small">(contoh, belum dicentang)</span>}
          </h3>
          {totalPages > 0 && (
            <div className="pager">
              <button onClick={() => setPage(Math.max(0, pageIdx - 1))} disabled={pageIdx === 0}>
                ‹
              </button>
              <span>
                Baris {pageIdx + 1} / {totalPages}
              </span>
              <button onClick={() => setPage(Math.min(totalPages - 1, pageIdx + 1))} disabled={pageIdx >= totalPages - 1}>
                ›
              </button>
            </div>
          )}
        </div>

        <label className="print-template">
          <span>Template</span>
          <select value={template ? template.id : QC_OLD} onChange={(e) => chooseTemplate(e.target.value)}>
            {dataTemplates.length > 0 && (
              <optgroup label="Barcode (Designer, isi dari data)">
                {dataTemplates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </optgroup>
            )}
            <optgroup label="Cadangan">
              <option value={QC_OLD}>QC PASS (layout lama)</option>
            </optgroup>
            {plainTemplates.length > 0 && (
              <optgroup label="Stiker (semua label sama)">
                {plainTemplates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </optgroup>
            )}
            {cuTemplates.length > 0 && (
              <optgroup label="Stiker CU (semua label sama)">
                {cuTemplates.map((t) => (
                  <option key={t.id} value={t.id}>
                    {t.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </label>
        {dataTemplates.length === 0 && (
          <div className="tpl-hint small">
            <span>Belum ada template QC PASS yang bisa diedit (sekarang pakai layout lama).</span>
            <button onClick={createQcTemplate} disabled={creating}>
              {creating ? 'Membuat…' : '＋ Buat template QC PASS'}
            </button>
          </div>
        )}
        {template && !usesData(template) && (
          <div className="warn small">Template ini tidak memakai data: semua label isinya sama.</div>
        )}
        {tooBig && template && (
          <div className="warn small">
            ⚠ Template {template.widthMm} × {template.heightMm} mm lebih besar dari label fisik {LABEL_W_MM} × {LABEL_H_MM} mm.
          </div>
        )}
        <div className="preview-stack">
          {previewPair.map((r, i) => (
            <div key={i} className="preview-item">
              <span className="preview-tag">{i === 0 ? 'Label kiri' : 'Label kanan'}</span>
              {r ? (
                template ? (
                  <TemplateSvg template={template} data={rowToData(r)} className="label-svg" />
                ) : (
                  <QcLabelSvg label={toLabel(r)} className="label-svg" />
                )
              ) : (
                <div className="label-empty">{i === 0 ? 'Tidak ada data' : 'Kosong'}</div>
              )}
            </div>
          ))}
        </div>

        <div className="print-box">
          <PrintSettingsFields settings={settings} onChange={setSettings} />
          <div className="print-summary">
            <div>
              <b>{jobLabels.length}</b> label
            </div>
            <div>
              <b>{totalPages}</b> baris kertas
            </div>
          </div>
          <div className="print-printer" title={printer}>
            {printer || <span className="warn">Belum pilih printer</span>}
          </div>
          {wrongPrinter && (
            <div className="warn small">⚠ Label dirancang untuk ZT411 (203 dpi). Printer ini bisa salah ukuran.</div>
          )}
          <button className="btn-primary big" onClick={handlePrint} disabled={printing || jobLabels.length === 0 || tooBig}>
            {printing ? progress || 'Mengirim…' : '🖨  Print'}
          </button>
        </div>
      </section>
    </div>
  )
}
