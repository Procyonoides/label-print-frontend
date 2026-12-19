import { Fragment, useCallback, useEffect, useMemo, useState } from 'react'
import type { CodeEntry, Codes, DataRow, Kind } from '../types'
import { createBarcode, createCode, deleteBarcode, deleteCode, getCodes, getFormula, updateBarcode, updateCode } from '../api'
import type { BarcodeInput, CodeInput, CodeKind } from '../api'
import { useBarcodes, useDataSummary } from '../lib/useBarcodes'
import { live } from '../lib/live'
import type { Notify } from '../lib/useToast'

type Tab = 'data' | 'models' | 'colors'
const EMPTY_CODES: Codes = { productions: [], models: [], colors: [], sizes: [] }

const fmt = (n: number) => n.toLocaleString('id-ID')
const shortDate = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('id-ID', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' }) : ''

export default function DataPage({ notify }: { notify: Notify }) {
  const [tab, setTab] = useState<Tab>('data')
  const [codes, setCodes] = useState<Codes>(EMPTY_CODES)

  // daftar kode dipakai untuk pilihan isian & tab kode; dimuat ulang kalau PC lain mengubahnya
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
      </div>
      {tab === 'data' && <DataTable codes={codes} notify={notify} />}
      {tab === 'models' && <CodeTable kind="models" title="model" items={codes.models} onChanged={loadCodes} notify={notify} />}
      {tab === 'colors' && <CodeTable kind="colors" title="warna" items={codes.colors} onChanged={loadCodes} notify={notify} />}
    </div>
  )
}

// ---------------- Tabel data label ----------------
type Draft = BarcodeInput & { id: number | null } // id null = baris baru
type FormulaResult = { barcode: string | null; missing: string[] }

// item default dari kategori: GOODSOLE (RETURN) → GOODSOLE
const itemOf = (category: string) => category.replace(/\s*\(.*\)\s*$/, '')

function DataTable({ codes, notify }: { codes: Codes; notify: Notify }) {
  const [kind, setKind] = useState<Kind>(() => (localStorage.getItem('data-kind') === 'P' ? 'P' : 'G'))
  const [category, setCategory] = useState(() => localStorage.getItem('data-category') ?? 'BLOKER')
  const [search, setSearch] = useState('')
  const [onlyProblem, setOnlyProblem] = useState(false)
  const summary = useDataSummary()
  const { rows, setRows, total, setTotal, loading, error, hasMore, loadMore } = useBarcodes({
    kind,
    category,
    q: search.trim(),
    status: onlyProblem ? 'problem' : 'all',
  })

  const [draft, setDraft] = useState<Draft | null>(null)
  const [autoBarcode, setAutoBarcode] = useState(false) // barcode baris baru ikut rumus sampai diketik manual
  const [formula, setFormula] = useState<FormulaResult | null>(null)
  const [saving, setSaving] = useState(false)

  const changeView = (c: string, k: Kind) => {
    if (draft && !confirm('Batalkan perubahan yang belum disimpan?')) return
    setDraft(null)
    setCategory(c)
    setKind(k)
    localStorage.setItem('data-category', c)
    localStorage.setItem('data-kind', k)
  }

  // hitung barcode menurut rumus (di server) setiap isian draft berubah
  const formulaKey = draft ? JSON.stringify([draft.kind, draft.production, draft.model, draft.color, draft.size, draft.qty]) : ''
  useEffect(() => {
    if (!formulaKey) return
    const [k, production, model, color, size, qty] = JSON.parse(formulaKey)
    const ctrl = new AbortController()
    const t = window.setTimeout(() => {
      getFormula({ kind: k, production, model, color, size, qty }, ctrl.signal)
        .then((f) => {
          setFormula(f)
          if (autoBarcode && f.barcode) setDraft((d) => (d ? { ...d, barcode: f.barcode! } : d))
        })
        .catch(() => {})
    }, 250)
    return () => {
      window.clearTimeout(t)
      ctrl.abort()
    }
  }, [formulaKey, autoBarcode])

  const startEdit = (r: DataRow) => {
    setDraft({ id: r.id, kind: r.kind, category: r.category, production: r.production, model: r.model, color: r.color,
      size: r.size, qty: r.qty, item: r.item, paint: r.paint, barcode: r.barcode })
    setAutoBarcode(false)
    setFormula(null)
  }

  const addRow = () => {
    // isian awal meniru baris pertama yang tampil (production/model/warna biasanya sama), kecuali size & barcode
    const ref = rows[0]
    setDraft({
      id: null, kind, category,
      production: ref?.production ?? codes.productions[0]?.name ?? '',
      model: ref?.model ?? '', color: ref?.color ?? '', size: '',
      qty: kind === 'G' ? (ref?.qty ?? 10) : 1,
      item: ref?.item || itemOf(category), paint: ref?.paint || '-', barcode: '',
    })
    setAutoBarcode(true)
    setFormula(null)
  }

  const cancelEdit = () => setDraft(null)

  const saveEdit = async () => {
    if (!draft) return
    const { id, ...body } = draft
    if (!body.model.trim() || !body.color.trim() || !body.size.trim()) return notify('Model, color, dan size wajib diisi', 'error')
    if (!body.barcode.trim()) return notify('Barcode masih kosong (kode model/warna/size belum terdaftar?)', 'error')
    setSaving(true)
    try {
      if (id === null) {
        const row = await createBarcode(body)
        setRows((prev) => [row, ...prev])
        setTotal((t) => t + 1)
        notify(`Ditambahkan: ${row.barcode}`, 'success')
      } else {
        const row = await updateBarcode(id, body)
        setRows((prev) => prev.map((r) => (r.id === id ? row : r)))
        notify(`Disimpan: ${row.barcode}`, 'success')
      }
      setDraft(null)
      summary.reload()
    } catch (e) {
      notify((e as Error).message, 'error')
    } finally {
      setSaving(false)
    }
  }

  const removeRow = async (r: DataRow) => {
    if (!confirm(`Hapus ${r.model} / ${r.color} / size ${r.size} (${r.barcode})?`)) return
    try {
      await deleteBarcode(r.id)
      setRows((prev) => prev.filter((x) => x.id !== r.id))
      setTotal((t) => t - 1)
      summary.reload()
      notify(`Dihapus: ${r.barcode}`, 'success')
    } catch (e) {
      notify((e as Error).message, 'error')
    }
  }

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d))
  const editing = draft !== null
  const counts = summary.categories.find((c) => c.name === category)

  const editRow = draft && (
    <tr className="editing">
      <td>
        <select value={draft.production} onChange={(e) => set('production', e.target.value)}>
          {!codes.productions.some((p) => p.name === draft.production) && <option>{draft.production}</option>}
          {codes.productions.map((p) => (
            <option key={p.id} value={p.name}>{p.name}</option>
          ))}
        </select>
      </td>
      <td><input list="dl-models" value={draft.model} onChange={(e) => set('model', e.target.value.toUpperCase())} /></td>
      <td><input list="dl-colors" value={draft.color} onChange={(e) => set('color', e.target.value.toUpperCase())} /></td>
      <td><input list="dl-sizes" className="w-sm" value={draft.size} onChange={(e) => set('size', e.target.value.toUpperCase())} /></td>
      <td>
        <input className="w-sm" type="number" min={0} value={draft.qty ?? ''} onChange={(e) => set('qty', e.target.value === '' ? null : Number(e.target.value))} />
      </td>
      <td><input className="w-sm" value={draft.item} onChange={(e) => set('item', e.target.value.toUpperCase())} /></td>
      <td><input className="w-sm" value={draft.paint} onChange={(e) => set('paint', e.target.value.toUpperCase())} /></td>
      <td>
        <div className="inline">
          <input
            className="mono"
            value={draft.barcode}
            onChange={(e) => {
              set('barcode', e.target.value.toUpperCase())
              setAutoBarcode(false)
            }}
          />
          <button
            title={formula?.barcode ? `Pakai rumus: ${formula.barcode}` : 'Kode belum terdaftar'}
            disabled={!formula?.barcode}
            onClick={() => {
              set('barcode', formula!.barcode!)
              setAutoBarcode(true)
            }}
          >
            ƒ
          </button>
        </div>
        {formula && formula.missing.length > 0 && (
          <div className="hint warn">Belum terdaftar: {formula.missing.join(', ')}</div>
        )}
      </td>
      <td>
        <Status status={!formula ? null : !formula.barcode ? 'unknown' : formula.barcode === draft.barcode ? 'ok' : 'diff'} formula={formula?.barcode ?? null} />
      </td>
      <td />
      <td className="col-actions">
        <button className="btn-primary" onClick={saveEdit} disabled={saving}>{saving ? '…' : 'Simpan'}</button>
        <button onClick={cancelEdit} disabled={saving}>Batal</button>
      </td>
    </tr>
  )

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
        <div className="spacer" />
        <button className="btn-primary" onClick={addRow} disabled={editing}>
          + Tambah baris
        </button>
      </div>

      <datalist id="dl-models">
        {codes.models.map((m) => (
          <option key={m.id} value={m.name} />
        ))}
      </datalist>
      <datalist id="dl-colors">
        {codes.colors.map((c) => (
          <option key={c.id} value={c.name} />
        ))}
      </datalist>
      <datalist id="dl-sizes">
        {codes.sizes.map((s) => (
          <option key={s.label} value={s.label} />
        ))}
      </datalist>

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
              <th>Diubah</th>
              <th className="col-actions"></th>
            </tr>
          </thead>
          <tbody>
            {draft?.id === null && editRow}
            {rows.map((r) => {
              if (draft?.id === r.id) return <Fragment key={r.id}>{editRow}</Fragment>
              const by = r.updatedBy ?? (r.createdBy !== 'import' ? r.createdBy : null)
              return (
                <tr key={r.id} onDoubleClick={() => !editing && startEdit(r)}>
                  <td>{r.production}</td>
                  <td>{r.model}</td>
                  <td>{r.color}</td>
                  <td>{r.size}</td>
                  <td className="num">{r.qty ?? ''}</td>
                  <td>{r.item}</td>
                  <td>{r.paint}</td>
                  <td className="mono">{r.barcode || <span className="muted">(kosong)</span>}</td>
                  <td><Status status={r.status} formula={r.formula} /></td>
                  <td className="muted small" title={by ? `${by} · ${shortDate(r.updatedAt ?? r.createdAt)}` : 'Dari import Excel'}>
                    {by ? `${by} · ${shortDate(r.updatedAt ?? r.createdAt)}` : ''}
                  </td>
                  <td className="col-actions">
                    <button onClick={() => startEdit(r)} disabled={editing} title="Edit (atau dobel klik baris)">✎</button>
                    <button onClick={() => removeRow(r)} disabled={editing} title="Hapus">🗑</button>
                  </td>
                </tr>
              )
            })}
            {rows.length === 0 && !draft && (
              <tr>
                <td colSpan={11} className="empty">{error || (loading ? 'Memuat…' : 'Tidak ada data')}</td>
              </tr>
            )}
            {hasMore && (
              <tr>
                <td colSpan={11} className="empty">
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
      </div>
    </>
  )
}

function Status({ status, formula }: { status: DataRow['status'] | null; formula: string | null }) {
  if (status === null) return <span className="muted small">…</span>
  if (status === 'ok') return <span className="badge ok">BENAR</span>
  if (status === 'diff') return <span className="badge bad" title={`Menurut rumus: ${formula}`}>BEDA</span>
  return <span className="badge warn" title="Kode model/warna/production/size belum terdaftar di daftar kode">? KODE</span>
}

// ---------------- Tabel kode model / warna ----------------
const EMPTY_CODE: CodeInput = { name: '', code: '', longName: '', brand: '' }

function CodeTable({
  kind,
  title,
  items,
  onChanged,
  notify,
}: {
  kind: CodeKind
  title: string
  items: CodeEntry[]
  onChanged: () => void
  notify: Notify
}) {
  const withBrand = kind === 'models'
  const [search, setSearch] = useState('')
  const [form, setForm] = useState<CodeInput>(EMPTY_CODE)
  const [editId, setEditId] = useState<number | null>(null)
  const [draft, setDraft] = useState<CodeInput>(EMPTY_CODE)
  const [busy, setBusy] = useState(false)

  const list = useMemo(() => {
    const words = search.trim().toUpperCase().split(/\s+/).filter(Boolean)
    if (words.length === 0) return items
    return items.filter((it) => {
      const hay = [it.name, it.code, it.longName ?? '', it.brand ?? ''].join(' ').toUpperCase()
      return words.every((w) => hay.includes(w))
    })
  }, [items, search])
  const dupCode = form.code !== '' && items.some((x) => x.code === form.code)
  const dupName = form.name !== '' && items.some((x) => x.name === form.name)

  const run = async (fn: () => Promise<string>) => {
    setBusy(true)
    try {
      notify(await fn(), 'success')
      onChanged()
    } catch (e) {
      notify((e as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }

  const add = () =>
    run(async () => {
      const c = await createCode(kind, form)
      setForm(EMPTY_CODE)
      setSearch(c.name)
      return `Kode ${title} ditambahkan: ${c.name} (${c.code})`
    })

  const save = (id: number) =>
    run(async () => {
      const c = await updateCode(kind, id, draft)
      setEditId(null)
      return c.renamedRows > 0 ? `Disimpan. ${fmt(c.renamedRows)} baris data ikut berganti nama ${title}.` : `Disimpan: ${c.name}`
    })

  const remove = (it: CodeEntry) => {
    if (!confirm(`Hapus kode ${title} ${it.name} (${it.code})?`)) return
    run(async () => {
      await deleteCode(kind, it.id)
      return `Dihapus: ${it.name}`
    })
  }

  const startEdit = (it: CodeEntry) => {
    setEditId(it.id)
    setDraft({ name: it.name, code: it.code, longName: it.longName ?? '', brand: it.brand ?? '' })
  }

  const setF = (k: keyof CodeInput, v: string) => setForm((f) => ({ ...f, [k]: v.toUpperCase() }))
  const setD = (k: keyof CodeInput, v: string) => setDraft((f) => ({ ...f, [k]: v.toUpperCase() }))
  const VISIBLE = 300 // daftar warna ±1.300 baris: tampilkan sebagian, sisanya lewat cari
  const cols = withBrand ? 5 : 4

  return (
    <>
      <div className="toolbar">
        <input className="search" placeholder={`Cari ${title}…`} value={search} onChange={(e) => setSearch(e.target.value)} />
        <div className="spacer" />
        <input className={dupName ? 'invalid' : ''} placeholder={`Nama ${title}`} value={form.name} onChange={(e) => setF('name', e.target.value)} title={dupName ? 'Nama sudah ada' : ''} />
        <input
          className={`w-sm mono ${dupCode ? 'invalid' : ''}`}
          placeholder="Kode"
          maxLength={3}
          value={form.code}
          onChange={(e) => setF('code', e.target.value)}
          title={dupCode ? 'Kode sudah dipakai' : '3 karakter'}
        />
        <input placeholder="Nama panjang (opsional)" value={form.longName ?? ''} onChange={(e) => setF('longName', e.target.value)} />
        {withBrand && <input className="w-md" placeholder="Brand" value={form.brand ?? ''} onChange={(e) => setF('brand', e.target.value)} />}
        <button className="btn-primary" onClick={add} disabled={busy || !form.name || form.code.length !== 3 || dupCode || dupName}>
          + Tambah
        </button>
      </div>
      <div className="table-wrap">
        <table className="grid">
          <thead>
            <tr>
              <th>Nama {title}</th>
              <th>Kode</th>
              <th>Nama panjang</th>
              {withBrand && <th>Brand</th>}
              <th className="col-actions"></th>
            </tr>
          </thead>
          <tbody>
            {list.slice(0, VISIBLE).map((it) =>
              editId === it.id ? (
                <tr key={it.id} className="editing">
                  <td><input value={draft.name} onChange={(e) => setD('name', e.target.value)} /></td>
                  <td><input className="w-sm mono" maxLength={3} value={draft.code} onChange={(e) => setD('code', e.target.value)} /></td>
                  <td><input value={draft.longName ?? ''} onChange={(e) => setD('longName', e.target.value)} /></td>
                  {withBrand && <td><input className="w-md" value={draft.brand ?? ''} onChange={(e) => setD('brand', e.target.value)} /></td>}
                  <td className="col-actions">
                    <button className="btn-primary" onClick={() => save(it.id)} disabled={busy || !draft.name || draft.code.length !== 3}>Simpan</button>
                    <button onClick={() => setEditId(null)} disabled={busy}>Batal</button>
                  </td>
                </tr>
              ) : (
                <tr key={it.id} onDoubleClick={() => editId === null && startEdit(it)}>
                  <td>{it.name}</td>
                  <td className="mono">{it.code}</td>
                  <td>{it.longName}</td>
                  {withBrand && <td>{it.brand ?? <span className="muted">—</span>}</td>}
                  <td className="col-actions">
                    <button onClick={() => startEdit(it)} disabled={editId !== null} title="Edit (atau dobel klik baris)">✎</button>
                    <button onClick={() => remove(it)} disabled={busy || editId !== null} title="Hapus">🗑</button>
                  </td>
                </tr>
              ),
            )}
            {list.length === 0 && (
              <tr>
                <td colSpan={cols} className="empty">Tidak ada yang cocok</td>
              </tr>
            )}
            {list.length > VISIBLE && (
              <tr>
                <td colSpan={cols} className="empty">{fmt(list.length - VISIBLE)} lagi — persempit pencarian</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <div className="status-bar">
        <span>
          {fmt(list.length)} dari {fmt(items.length)} kode {title}
        </span>
        {withBrand && <span className="muted">Brand diisi per model (berlaku untuk semua warnanya)</span>}
      </div>
    </>
  )
}
