import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChangeEvent, DragEvent, PointerEvent as RPointerEvent } from 'react'
import type { ElementType, LabelElement, Template, TemplateCategory } from '../types'
import { LABEL_H_MM, LABEL_W_MM, renderTemplate } from '../lib/labelRaster'
import { ElementShape } from '../components/LabelSvg'
import { usePrinterSettings } from '../lib/printSettings'
import PrintSettingsFields from '../components/PrintSettingsFields'
import { todayText, usesDate } from '../lib/autoText'
import type { Notify } from '../lib/useToast'
import { readImageFile } from '../lib/image'
import { HANDLES, resizeBox } from '../lib/resize'
import { aabbOf, canRotate, handleCursor, resizeRotated, rotOf, ROTATE_CURSOR, rotateEls, rotTransform } from '../lib/rotate'
import type { Box, Handle } from '../lib/resize'
import { qcPassTemplate } from '../lib/qcTemplate'
import { boxRadius } from '../lib/shape'
import { deleteTemplateApi, getTemplates, importLbl, printTemplate, saveTemplate } from '../api'
import { lblToTemplate } from '../lib/lblImport'
import type { User } from '../api'
import { live, onBeforeLogout, useLive } from '../lib/live'
import { CATEGORIES, categoryName, isCategory, loadSample, matchName, saveSample, templateCategory, withCategory } from '../lib/labelData'
import type { LabelData } from '../lib/labelData'
import {
  alignEls,
  ALIGNS,
  boundsOf,
  boxFrom,
  cleanGroups,
  cloneEls,
  insideBox,
  makeEl,
  now,
  round2,
  sameIds,
  scaleEls,
  uid,
  unitOf,
  withGroups,
} from './designer/elements'
import type { AlignMode } from './designer/elements'
import { loadFromServer, saveKey, shortTime } from './designer/templates'
import { ElementProps, NumField, SelectionProps } from './designer/PropertyPanels'

const SAVE_DELAY = 600 // ms: tunggu berhenti mengedit dulu baru simpan ke server
const GRID_KEY = 'designer-grid'
const TAB_KEY = 'designer-tab' // tab daftar template terakhir (barcode / sticker / cu)
const GRID_SIZES = [0.5, 1, 2, 2.5, 5] // mm
const MAX_HISTORY = 100
const PAD = 4 // margin di sekitar label di canvas (mm)
const ZOOM_100 = 7 // 7 px per mm dianggap 100%
const clampZoom = (z: number) => Math.max(2, Math.min(14, Math.round(z * 10) / 10))

const millis = () => Date.now() // dipakai di event handler (undo), bukan saat render

// ---------- Pengaturan grid ----------
type GridSettings = { snap: boolean; size: number; show: boolean }

function loadGrid(): GridSettings {
  try {
    const g = JSON.parse(localStorage.getItem(GRID_KEY) ?? '') as Partial<GridSettings>
    return {
      snap: g.snap ?? true,
      size: GRID_SIZES.includes(g.size ?? 0) ? (g.size as number) : 1,
      show: g.show ?? true,
    }
  } catch {
    return { snap: true, size: 1, show: true }
  }
}

const SHORTCUTS: [string, string][] = [
  ['Ctrl + A', 'Pilih semua elemen'],
  ['Ctrl + G', 'Grup'],
  ['Ctrl + Shift + G', 'Pisah grup'],
  ['Ctrl + C', 'Salin elemen'],
  ['Ctrl + X', 'Potong elemen'],
  ['Ctrl + V', 'Tempel elemen'],
  ['Ctrl + D', 'Duplikat elemen'],
  ['Ctrl + Z', 'Undo'],
  ['Ctrl + Y', 'Redo'],
  ['Delete', 'Hapus elemen'],
  ['Panah', 'Geser 1 kotak grid'],
  ['Shift + Panah', 'Geser 5 mm'],
  ['L / C / R', 'Rata kiri / tengah / kanan'],
  ['T / E / B', 'Rata atas / tengah / bawah'],
  ['Esc', 'Batal pilih'],
  ['Ctrl + tarik node', 'Ubah ukuran proporsional'],
  ['Shift + tarik node', 'Ubah ukuran dari tengah'],
  ['Ctrl + geser', 'Geser lurus (horizontal / vertikal)'],
]

// Urutan & nama tool mengikuti ZebraDesigner
const TOOLS: { type: ElementType; icon: string; label: string; hint: string }[] = [
  { type: 'text', icon: 'T', label: 'Teks', hint: 'Tambah teks' },
  { type: 'barcode', icon: '▌▌▌', label: 'Barcode', hint: 'Tambah barcode Code 128' },
  { type: 'image', icon: '🖼', label: 'Gambar', hint: 'Sisipkan gambar (atau drag file gambar ke canvas)' },
  { type: 'box', icon: '▭', label: 'Kotak', hint: 'Tambah kotak' },
  { type: 'line', icon: '╱', label: 'Garis', hint: 'Tambah garis' },
  { type: 'ellipse', icon: '◯', label: 'Elips', hint: 'Tambah elips / lingkaran' },
]

// Geser / ubah ukuran / kotak pilih yang sedang berjalan di canvas
type ClickInfo = {
  elId: string // elemen yang diklik
  unit: string[] // elemen itu, atau seluruh anggota grupnya
  toggle: boolean // Shift/Ctrl ditekan
  wasSelected: boolean // elemen sudah terpilih sebelum diklik
  before: string[] // pilihan sebelum diklik
}
type DragState = {
  mode: 'move' | Handle | 'marquee' | 'rotate'
  sx: number // posisi awal mouse (mm)
  sy: number
  orig: LabelElement[] // elemen terpilih saat mulai (posisi & ukuran awal)
  box: Box // kotak pembungkusnya
  moved: boolean // mouse sudah benar-benar bergeser (bukan sekadar klik)
  click?: ClickInfo // klik tanpa geser: pilihan akhirnya diputuskan saat tombol mouse dilepas
  base?: string[] // kotak pilih + Shift/Ctrl: pilihan lama yang ditambah
  rot?: { cx: number; cy: number; a0: number } // putar: poros (tengah pilihan) & sudut mouse awal (derajat)
}

// Undo/redo per template (yang sedang dibuka saja), supaya tidak pernah membatalkan hasil kerja orang lain
type History = { past: Template[]; future: Template[] }
const NO_HISTORY: History = { past: [], future: [] }

type Props = { printer: string; notify: Notify; user: User }
type SaveState = 'saved' | 'saving' | 'error'

// Pembungkus: ambil template dari database dulu, baru tampilkan editor
export default function DesignerPage({ printer, notify, user }: Props) {
  const [load, setLoad] = useState<{ status: 'loading' } | { status: 'error'; msg: string } | { status: 'ready'; templates: Template[] }>({
    status: 'loading',
  })
  const [attempt, setAttempt] = useState(0)
  const discard = useRef(false) // true = jangan simpan isi editor lama (database baru saja di-restore/import)

  useEffect(() => {
    let cancelled = false
    loadFromServer()
      .then(({ templates, migrated }) => {
        if (cancelled) return
        discard.current = false
        setLoad({ status: 'ready', templates })
        if (migrated > 0) notify(`${migrated} template dari browser ini dipindahkan ke database`, 'success')
      })
      .catch((err: Error) => !cancelled && setLoad({ status: 'error', msg: err.message }))
    return () => {
      cancelled = true
    }
  }, [attempt, notify])

  // admin melakukan restore/import → muat ulang semua template dari server
  useEffect(
    () =>
      live.onMessage((m) => {
        if (m.type !== 'templates-reloaded') return
        discard.current = true
        notify(`Template dimuat ulang karena admin melakukan ${m.reason === 'restore' ? 'restore database' : 'import template'}`, 'info')
        setLoad({ status: 'loading' })
        setAttempt((a) => a + 1)
      }),
    [notify],
  )

  if (load.status === 'loading') return <div className="panel designer-status">Memuat template dari database…</div>
  if (load.status === 'error')
    return (
      <div className="panel designer-status">
        <p>
          <strong>Gagal memuat template.</strong> {load.msg}
        </p>
        <p className="muted small">
          Template disimpan di database server. Pastikan uvicorn jalan; kalau backend baru di-update, restart uvicorn dulu.
        </p>
        <button
          className="btn-primary"
          onClick={() => {
            setLoad({ status: 'loading' })
            setAttempt((a) => a + 1)
          }}
        >
          Coba lagi
        </button>
      </div>
    )
  return <DesignerEditor printer={printer} notify={notify} user={user} initial={load.templates} discard={discard} />
}

function DesignerEditor({
  printer,
  notify,
  user,
  initial,
  discard,
}: Props & { initial: Template[]; discard: { current: boolean } }) {
  const [templates, setTemplates] = useState<Template[]>(initial)
  // tab daftar template: Stiker biasa / Stiker CU / Barcode (diingat per browser)
  const [tab, setTab] = useState<TemplateCategory>(() => {
    const k = localStorage.getItem(TAB_KEY)
    const s: TemplateCategory = isCategory(k) ? k : 'barcode'
    return templates.some((x) => templateCategory(x) === s) ? s : templateCategory(templates[0])
  })
  useEffect(() => localStorage.setItem(TAB_KEY, tab), [tab])
  const [query, setQuery] = useState('') // cari nama template
  const [activeId, setActiveId] = useState<string>(
    () => (templates.find((x) => templateCategory(x) === tab) ?? templates[0]).id,
  )
  const lastInTab = useRef<Partial<Record<TemplateCategory, string>>>({}) // template terakhir dibuka per tab
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [marquee, setMarquee] = useState<Box | null>(null) // kotak pilih yang sedang ditarik
  const [rotInfo, setRotInfo] = useState<{ x: number; y: number; deg: number } | null>(null) // sudut saat memutar
  const [zoom, setZoom] = useState(ZOOM_100) // pixel per mm
  const [copies, setCopies] = useState(2)
  // petunjuk & shortcut dilipat dulu supaya bagian print kelihatan; tidak diingat setelah halaman ditutup
  const [showHelp, setShowHelp] = useState(false)
  // contoh isi untuk teks/barcode yang tersambung ke data (preview & print dari Designer), diingat per browser
  const [sample, setSample] = useState<LabelData>(loadSample)
  useEffect(() => saveSample(sample), [sample])
  const [grid, setGrid] = useState<GridSettings>(loadGrid)
  const [history, setHistory] = useState<History>(NO_HISTORY)
  const svgRef = useRef<SVGSVGElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const drag = useRef<DragState | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const replaceTarget = useRef<string | null>(null) // id gambar yang mau diganti (null = gambar baru)
  const clipboard = useRef<LabelElement[]>([])
  const pasteCount = useRef(0)
  const lastRecord = useRef({ key: '', time: 0 })

  const t = templates.find((x) => x.id === activeId) ?? templates[0]
  // template yang dibuka pindah jenis / dipilih dari tab lain → tab ikut (disesuaikan saat render, bukan effect)
  const tCat = templateCategory(t)
  const [followed, setFollowed] = useState(`${t.id}:${tCat}`)
  if (followed !== `${t.id}:${tCat}`) {
    setFollowed(`${t.id}:${tCat}`)
    setTab(tCat)
  }
  // elemen terpilih (urutan lapisan); id yang sudah tidak ada (dihapus PC lain / undo) otomatis terbuang
  const selectedEls = t.elements.filter((e) => selectedIds.includes(e.id))
  const selected = selectedEls.length === 1 ? selectedEls[0] : null // tepat satu elemen
  const multi = selectedEls.length > 1
  const selBox = selectedEls.length > 0 ? boundsOf(selectedEls) : null
  const unitCount = new Set(selectedEls.map((e) => e.groupId ?? e.id)).size // grup dihitung satu
  const canGroup = unitCount >= 2
  const canUngroup = selectedEls.some((e) => e.groupId)
  const isGroup = multi && unitCount === 1 // yang terpilih tepat satu grup
  const alignToLabel = unitCount === 1 // cuma 1 objek / 1 grup → diratakan terhadap label
  // satu anggota grup sedang diubah sendirian → anggota lain grupnya (untuk garis bantu & tombol "Pilih grup")
  const groupOfSelected = selected?.groupId ? t.elements.filter((e) => e.groupId === selected.groupId) : []
  const isAdmin = user.role === 'admin'

  // ---- Kunci: hanya satu orang yang boleh mengedit satu template ----
  const liveState = useLive()
  const lock = liveState.locks[t.id]
  const lockedByMe = liveState.connected && !!lock && lock.connId === liveState.connId
  const lockedByOther = !!lock && !lockedByMe
  const readOnly = !lockedByMe // belum dapat kunci / dipegang orang lain / live terputus → hanya lihat
  const lockHolder = lock?.connId
  const sentName = useRef('')

  // buka template → minta kunci; ganti nama → kabari (untuk daftar "sedang mengedit")
  useEffect(() => {
    if (!liveState.connected) {
      sentName.current = ''
      return
    }
    const mine = lockHolder === liveState.connId
    if (!lockHolder || (mine && sentName.current !== `${t.id}:${t.name}`)) {
      sentName.current = `${t.id}:${t.name}`
      live.lock(t.id, t.name)
    }
  }, [t.id, t.name, liveState.connected, liveState.connId, lockHolder])

  // keluar dari Designer → lepas kunci
  useEffect(() => () => live.unlock(), [])

  // pindah template: pilihan & riwayat undo direset
  // cat: jenis template baru yang belum ada di state `templates`
  const selectTemplate = (id: string, cat?: TemplateCategory) => {
    const x = templates.find((y) => y.id === id)
    const c = cat ?? (x && templateCategory(x))
    if (c) lastInTab.current[c] = id
    setActiveId(id)
    setSelectedIds([])
    setHistory(NO_HISTORY)
  }

  // ---- Simpan otomatis ke database ----
  // saved = isi terakhir yang sudah tersimpan di server (per id), untuk tahu mana yang berubah
  const saved = useRef(new Map(initial.map((x) => [x.id, saveKey(x)])))
  const saveQueue = useRef(Promise.resolve()) // antrean: simpan satu per satu, tidak tabrakan
  const latest = useRef(templates)
  const [saveState, setSaveState] = useState<SaveState>('saved')
  const saveStateRef = useRef<SaveState>('saved')

  const sync = useCallback(
    (list: Template[]) => {
      const setState = (st: SaveState) => {
        if (st === 'error' && saveStateRef.current !== 'error')
          notify('Gagal menyimpan ke database. Perubahan akan dicoba simpan lagi.', 'error')
        saveStateRef.current = st
        setSaveState(st)
      }
      saveQueue.current = saveQueue.current.then(async () => {
        const map = saved.current
        const changed = list.filter((x) => map.get(x.id) !== saveKey(x))
        const removed = [...map.keys()].filter((id) => !list.some((x) => x.id === id))
        if (changed.length === 0 && removed.length === 0) {
          if (saveStateRef.current === 'error') setState('saved')
          return
        }
        setState('saving')
        try {
          for (const x of changed) {
            const key = saveKey(x)
            const r = await saveTemplate(x)
            map.set(x.id, key)
            // catat siapa & kapan terakhir menyimpan (tidak dianggap perubahan, tidak masuk undo)
            setTemplates((l) => l.map((y) => (y.id === x.id ? { ...y, updatedAt: r.updatedAt, updatedBy: r.updatedBy } : y)))
          }
          for (const id of removed) {
            await deleteTemplateApi(id)
            map.delete(id)
          }
          setState('saved')
        } catch {
          setState('error')
        }
      })
    },
    [notify],
  )

  // tunggu sebentar setelah perubahan terakhir, baru kirim ke server
  useEffect(() => {
    latest.current = templates
    const timer = setTimeout(() => sync(templates), SAVE_DELAY)
    return () => clearTimeout(timer)
  }, [templates, sync])

  // pindah halaman sebelum jeda selesai → langsung simpan (kecuali database baru di-restore/import)
  useEffect(
    () => () => {
      if (!discard.current) sync(latest.current)
    },
    [sync, discard],
  )

  // logout → simpan dulu perubahan terakhir
  useEffect(
    () =>
      onBeforeLogout(async () => {
        sync(latest.current)
        await saveQueue.current
      }),
    [sync],
  )

  // ---- Kabar dari PC lain ----
  useEffect(
    () =>
      live.onMessage((m) => {
        if (m.type === 'template-saved') {
          const tpl = withCategory(m.template as Template)
          saved.current.set(tpl.id, saveKey(tpl))
          setTemplates((l) => (l.some((x) => x.id === tpl.id) ? l.map((x) => (x.id === tpl.id ? tpl : x)) : [...l, tpl]))
        } else if (m.type === 'template-deleted') {
          const id = m.templateId as string
          const name = latest.current.find((x) => x.id === id)?.name
          if (name) notify(`Template ${name} dihapus oleh ${m.by}`, 'info')
          saved.current.delete(id)
          setTemplates((l) => {
            const rest = l.filter((x) => x.id !== id)
            if (rest.length > 0) return rest
            // jangan sampai daftar kosong
            return [{ id: uid(), name: 'STIKER BARU', widthMm: LABEL_W_MM, heightMm: LABEL_H_MM, category: 'sticker', updatedAt: now(), elements: [] }]
          })
          setActiveId((cur) => (cur === id ? '' : cur)) // '' → otomatis template pertama
        } else if (m.type === 'lock-lost') {
          // admin mengambil alih → perubahan yang belum tersimpan dibuang, ambil versi server
          const id = m.templateId as string
          notify(`${m.by} mengambil alih template ini. Sekarang kamu hanya bisa melihat.`, 'info')
          setHistory(NO_HISTORY)
          getTemplates()
            .then((list) => {
              const found = list.find((x) => x.id === id)
              if (!found) return
              const fresh = withCategory(found)
              saved.current.set(id, saveKey(fresh))
              setTemplates((l) => l.map((x) => (x.id === id ? fresh : x)))
            })
            .catch(() => {})
        }
      }),
    [notify],
  )

  // tutup/refresh tab saat masih ada yang belum tersimpan → browser minta konfirmasi
  useEffect(() => {
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      const map = saved.current
      const dirty = latest.current.some((x) => map.get(x.id) !== saveKey(x)) || map.size !== latest.current.length
      if (dirty) e.preventDefault()
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [])

  useEffect(() => {
    localStorage.setItem(GRID_KEY, JSON.stringify(grid))
  }, [grid])

  // Zoom "pas layar": hitung zoom supaya label penuh terlihat di area canvas
  const fitZoomFor = (wMm: number, hMm: number) => {
    const el = wrapRef.current
    if (!el) return
    const z = Math.min((el.clientWidth - 40) / (wMm + PAD * 2), (el.clientHeight - 40) / (hMm + PAD * 2))
    setZoom(clampZoom(z))
  }

  // otomatis pas layar saat Designer dibuka / ukuran label berubah
  const { widthMm, heightMm } = t
  useEffect(() => {
    const id = requestAnimationFrame(() => {
      const el = wrapRef.current
      if (!el) return
      const z = Math.min((el.clientWidth - 40) / (widthMm + PAD * 2), (el.clientHeight - 40) / (heightMm + PAD * 2))
      setZoom(clampZoom(z))
    })
    return () => cancelAnimationFrame(id)
  }, [widthMm, heightMm])

  // Snap: bulatkan ke kelipatan grid (kalau snap mati, ke 0,1 mm)
  const snapTo = (n: number) => round2(grid.snap ? Math.round(n / grid.size) * grid.size : Math.round(n * 10) / 10)
  const nudgeStep = grid.snap ? grid.size : 0.5

  // ---- Undo / redo ----
  // Simpan kondisi sebelum perubahan. Perubahan dengan key sama dalam 1,5 detik digabung
  // (misal mengetik di kolom properti) supaya satu Ctrl+Z tidak cuma mundur satu huruf.
  const record = (key = '') => {
    const time = millis()
    if (key && key === lastRecord.current.key && time - lastRecord.current.time < 1500) {
      lastRecord.current.time = time
      return
    }
    lastRecord.current = { key, time }
    const snapshot = t
    setHistory((h) => ({ past: [...h.past, snapshot].slice(-MAX_HISTORY), future: [] }))
  }

  const restoreSnapshot = (snap: Template) => {
    setTemplates((l) => l.map((x) => (x.id === snap.id ? snap : x)))
    lastRecord.current = { key: '', time: 0 }
  }

  const undo = () => {
    if (readOnly || history.past.length === 0) return
    const prev = history.past[history.past.length - 1]
    setHistory({ past: history.past.slice(0, -1), future: [t, ...history.future].slice(0, MAX_HISTORY) })
    restoreSnapshot(prev)
  }

  const redo = () => {
    if (readOnly || history.future.length === 0) return
    const next = history.future[0]
    setHistory({ past: [...history.past, t].slice(-MAX_HISTORY), future: history.future.slice(1) })
    restoreSnapshot(next)
  }

  // ---- Ubah template / elemen ----
  // rec: '' = catat untuk undo, 'key' = catat (digabung per key), false = jangan catat
  const updateTemplate = (fn: (t: Template) => Template, rec: string | false = '') => {
    if (readOnly) return // template dikunci orang lain → tidak bisa diubah
    if (rec !== false) record(rec)
    setTemplates((list) => list.map((x) => (x.id === t.id ? { ...fn(x), updatedAt: now() } : x)))
  }

  const updateEl = (id: string, patch: Partial<LabelElement>, rec: string | false = `el-${id}`) =>
    updateTemplate((tp) => ({ ...tp, elements: tp.elements.map((e) => (e.id === id ? { ...e, ...patch } : e)) }), rec)

  // ubah beberapa elemen sekaligus (satu langkah undo)
  const updateEls = (patches: Map<string, Partial<LabelElement>>, rec: string | false = '') =>
    updateTemplate(
      (tp) => ({ ...tp, elements: tp.elements.map((e) => (patches.has(e.id) ? { ...e, ...patches.get(e.id) } : e)) }),
      rec,
    )

  // tambah elemen di lapisan paling depan, lalu pilih elemen-elemen itu
  const insertEls = (els: LabelElement[]) => {
    if (readOnly) return
    updateTemplate((tp) => ({ ...tp, elements: cleanGroups([...tp.elements, ...els]) }))
    setSelectedIds(els.map((e) => e.id))
  }
  const insertEl = (e: LabelElement) => insertEls([e])

  const addEl = (type: ElementType) => insertEl(makeEl(type))

  // ---- Gambar ----
  const pickImage = (replaceId: string | null = null) => {
    replaceTarget.current = replaceId
    fileInput.current?.click()
  }

  // pos = posisi tengah gambar (mm); kalau kosong, taruh di kiri atas
  const addImageFile = async (file: File, pos?: { x: number; y: number }) => {
    try {
      const { src, ratio } = await readImageFile(file)
      const target = replaceTarget.current
      replaceTarget.current = null
      if (target) {
        const old = t.elements.find((e) => e.id === target)
        updateEl(target, { src, h: old ? round2(old.w * ratio) : 30 * ratio }, '')
        return
      }
      const w = Math.min(30, t.widthMm - 4)
      const h = round2(w * ratio)
      const x = pos ? snapTo(pos.x - w / 2) : 5
      const y = pos ? snapTo(pos.y - h / 2) : 5
      insertEl(makeEl('image', { src, w, h, x, y }))
    } catch (err) {
      notify(`Gagal membuka gambar: ${(err as Error).message}`, 'error')
    }
  }

  const onFileChosen = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = '' // supaya file yang sama bisa dipilih lagi
    if (file) addImageFile(file)
  }

  const onDropFile = (e: DragEvent) => {
    e.preventDefault()
    if (readOnly) return
    const file = Array.from(e.dataTransfer.files).find((f) => f.type.startsWith('image/'))
    if (!file) return notify('Yang di-drop bukan file gambar', 'error')
    const ctm = svgRef.current?.getScreenCTM()
    const p = ctm ? new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse()) : undefined
    replaceTarget.current = null
    addImageFile(file, p ? { x: p.x, y: p.y } : undefined)
  }

  // ---- Elemen yang terpilih (satu atau banyak) ----
  const removeSelected = () => {
    if (readOnly || selectedEls.length === 0) return
    const ids = new Set(selectedIds)
    updateTemplate((tp) => ({ ...tp, elements: cleanGroups(tp.elements.filter((e) => !ids.has(e.id))) }))
    setSelectedIds([])
  }

  // salinan bergeser ±2 mm; yang menempel ke grid adalah kotak pembungkusnya, jadi jarak antar elemen tetap
  const duplicateSelected = () => {
    if (!selBox) return
    const off = Math.max(nudgeStep, 2)
    insertEls(cloneEls(selectedEls, snapTo(selBox.x + off) - selBox.x, snapTo(selBox.y + off) - selBox.y))
  }

  // ▲▼ lapisan: tiap elemen terpilih melewati satu elemen yang tidak terpilih di depan/belakangnya
  const moveLayer = (dir: 1 | -1) =>
    updateTemplate((tp) => {
      const els = [...tp.elements]
      const sel = new Set(selectedIds)
      const swap = (i: number, j: number) => {
        ;[els[i], els[j]] = [els[j], els[i]]
      }
      if (dir === 1) {
        for (let i = els.length - 2; i >= 0; i--) if (sel.has(els[i].id) && !sel.has(els[i + 1].id)) swap(i, i + 1)
      } else {
        for (let i = 1; i < els.length; i++) if (sel.has(els[i].id) && !sel.has(els[i - 1].id)) swap(i, i - 1)
      }
      return { ...tp, elements: els }
    })

  const nudge = (dx: number, dy: number) =>
    updateEls(
      new Map(selectedEls.map((e) => [e.id, { x: round2(e.x + dx), y: round2(e.y + dy) }])),
      `nudge-${selectedIds.join(',')}`,
    )

  // pindahkan semua yang terpilih supaya pojok kiri atas kotak pembungkusnya di (x, y)
  const moveSelectedTo = (x: number, y: number) => {
    if (!selBox) return
    const dx = x - selBox.x
    const dy = y - selBox.y
    updateEls(new Map(selectedEls.map((e) => [e.id, { x: round2(e.x + dx), y: round2(e.y + dy) }])), `pos-${selectedIds.join(',')}`)
  }

  // ---- Ratakan ----
  // 2 objek atau lebih (grup dihitung satu): sejajar satu sama lain, patokannya kotak pembungkus pilihan.
  // Cuma 1 objek / 1 grup: terhadap label.
  const alignSelected = (how: AlignMode) => {
    if (readOnly || !selBox) return
    const to = alignToLabel ? { x: 0, y: 0, w: t.widthMm, h: t.heightMm } : selBox
    const patches = alignEls(selectedEls, how, to)
    const same = selectedEls.every((e) => patches.get(e.id)?.x === e.x && patches.get(e.id)?.y === e.y)
    if (!same) updateEls(patches) // sudah rata → tidak membuat langkah undo kosong
  }

  // ---- Grup ----
  // Anggota grup ditumpuk berurutan di lapisan anggota yang paling depan (seperti CorelDRAW).
  const groupSelected = () => {
    if (readOnly || !canGroup) return
    const gid = uid()
    const ids = new Set(selectedIds)
    updateTemplate((tp) => {
      const last = tp.elements.reduce((m, e, i) => (ids.has(e.id) ? i : m), -1)
      const members = tp.elements.filter((e) => ids.has(e.id)).map((e) => ({ ...e, groupId: gid }))
      const below = tp.elements.slice(0, last + 1).filter((e) => !ids.has(e.id))
      const above = tp.elements.slice(last + 1)
      return { ...tp, elements: cleanGroups([...below, ...members, ...above]) }
    })
  }

  // Pisah grup: semua grup yang tersentuh pilihan dibubarkan (elemennya tetap terpilih)
  const ungroupSelected = () => {
    if (readOnly || !canUngroup) return
    const gids = new Set(selectedEls.map((e) => e.groupId).filter((g) => !!g))
    updateTemplate((tp) => ({
      ...tp,
      elements: tp.elements.map((e) => (e.groupId && gids.has(e.groupId) ? { ...e, groupId: undefined } : e)),
    }))
  }

  // ---- Clipboard (salin / potong / tempel) ----
  const copySelected = () => {
    if (selectedEls.length === 0) return
    clipboard.current = selectedEls.map((e) => ({ ...e }))
    pasteCount.current = 0
  }

  const cutSelected = () => {
    if (readOnly) return
    copySelected()
    pasteCount.current = -1 // tempel pertama setelah potong = di posisi semula
    removeSelected()
  }

  const paste = () => {
    const c = clipboard.current
    if (c.length === 0) return
    pasteCount.current += 1
    const off = pasteCount.current * Math.max(nudgeStep, 2)
    // tidak di-snap supaya hasil tempel dari posisi semula persis sejajar
    insertEls(cloneEls(c, off, off))
  }

  // ---- Template ----
  const [newMenu, setNewMenu] = useState(false)
  const newMenuRef = useRef<HTMLDivElement>(null)
  // ganti nama langsung di daftar template (dobel klik nama / tombol ✎): id template yang sedang diganti namanya
  const [renaming, setRenaming] = useState<string | null>(null)
  const [renameText, setRenameText] = useState('')
  const startRename = (x: Template) => {
    if (readOnly || x.id !== t.id) return
    setRenaming(x.id)
    setRenameText(x.name)
  }
  const commitRename = () => {
    const name = renameText.trim().toUpperCase()
    if (renaming === t.id && name && name !== t.name) updateTemplate((tp) => ({ ...tp, name }))
    setRenaming(null)
  }
  // menu terbuka: klik di luar menu (termasuk canvas) atau Esc → tutup
  useEffect(() => {
    if (!newMenu) return
    const onDown = (e: PointerEvent) => {
      if (!newMenuRef.current?.contains(e.target as Node)) setNewMenu(false)
    }
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setNewMenu(false)
    }
    document.addEventListener('pointerdown', onDown, true)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      document.removeEventListener('keydown', onKey)
    }
  }, [newMenu])
  // tab Barcode: contoh QC PASS / label kosong mendatar 74 × 50 (dicetak diputar seperti QC PASS);
  // tab Stiker biasa / Stiker CU: stiker kosong tegak 50 × 74
  const newTemplate = (kind: 'blank' | 'qc') => {
    setNewMenu(false)
    setQuery('')
    const id = uid()
    const tp: Template =
      kind === 'qc'
        ? qcPassTemplate(id)
        : tab === 'barcode'
          ? { id, name: 'BARCODE BARU', widthMm: LABEL_H_MM, heightMm: LABEL_W_MM, category: 'barcode', updatedAt: now(), elements: [] }
          : { id, name: tab === 'cu' ? 'STIKER CU BARU' : 'STIKER BARU', widthMm: LABEL_W_MM, heightMm: LABEL_H_MM, category: tab, updatedAt: now(), elements: [] }
    setTemplates((l) => [...l, tp])
    selectTemplate(tp.id, templateCategory(tp))
  }
  // Import desain ZebraDesigner (.lbl), bisa banyak file sekaligus → template baru di tab yang sedang dibuka.
  // File asli tidak diubah; server hanya membacanya (lbl_import.py).
  const lblInput = useRef<HTMLInputElement>(null)
  const [importing, setImporting] = useState('')
  const chooseLbl = () => {
    setNewMenu(false)
    lblInput.current?.click()
  }
  const onLblFiles = async (e: ChangeEvent<HTMLInputElement>) => {
    const files = [...(e.target.files ?? [])]
    e.target.value = '' // file yang sama bisa dipilih lagi
    if (!files.length) return
    setQuery('')
    const made: Template[] = []
    const problems: string[] = []
    for (const [k, file] of files.entries()) {
      setImporting(files.length > 1 ? `${k + 1}/${files.length}` : '…')
      const name = file.name.replace(/\.lbl$/i, '')
      try {
        const { template, notes } = lblToTemplate(await importLbl(file), name, tab)
        made.push(template)
        if (notes.length) problems.push(`${name}: ${notes.join('; ')}`)
      } catch (err) {
        problems.push(`${name}: ${err instanceof Error ? err.message : String(err)}`)
      }
    }
    setImporting('')
    if (made.length) {
      setTemplates((l) => [...l, ...made])
      selectTemplate(made[made.length - 1].id, tab)
    }
    const head = made.length ? `${made.length} template diimport dari ZebraDesigner` : 'Tidak ada yang bisa diimport'
    const failed = made.length < files.length
    notify(problems.length ? `${head}. ${problems.slice(0, 3).join(' | ')}${problems.length > 3 ? ` (+${problems.length - 3} lagi)` : ''}` : head,
      failed && !made.length ? 'error' : made.length && !problems.length ? 'success' : 'info')
  }
  // pindah tab → buka template terakhir di tab itu (atau yang pertama); tab kosong → canvas tetap
  const switchTab = (c: TemplateCategory) => {
    setTab(c)
    if (templateCategory(t) === c) return
    const inTab = templates.filter((x) => templateCategory(x) === c)
    const next = inTab.find((x) => x.id === lastInTab.current[c]) ?? inTab[0]
    if (next) selectTemplate(next.id)
  }
  const tabCount = (c: TemplateCategory) =>
    templates.filter((x) => templateCategory(x) === c && matchName(x.name, query)).length
  const visibleTemplates = templates.filter((x) => templateCategory(x) === tab && matchName(x.name, query))
  const duplicateTemplate = () => {
    const tp: Template = {
      ...t,
      id: uid(),
      name: `${t.name} (salinan)`,
      updatedAt: now(),
      elements: t.elements.map((e) => ({ ...e, id: uid() })),
    }
    setQuery('')
    setTemplates((l) => [...l, tp])
    selectTemplate(tp.id, templateCategory(tp))
  }
  const deleteTemplate = () => {
    if (!isAdmin) return
    if (lockedByOther) return notify(`Tidak bisa dihapus: sedang diedit ${lock?.name}`, 'error')
    if (templates.length <= 1) return notify('Minimal harus ada satu template', 'error')
    if (!confirm(`Hapus template "${t.name}"? Template hilang untuk semua PC.`)) return
    const rest = templates.filter((x) => x.id !== t.id)
    setTemplates(rest)
    // berikutnya: template lain di tab yang sama, kalau tidak ada baru tab lain
    setActiveId((rest.find((x) => templateCategory(x) === tab) ?? rest[0]).id)
    setSelectedIds([])
    setHistory(NO_HISTORY)
  }

  // ---- Drag & resize di canvas ----
  const toMm = (e: RPointerEvent) => {
    const svg = svgRef.current
    const ctm = svg?.getScreenCTM()
    if (!svg || !ctm) return { x: 0, y: 0 }
    const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(ctm.inverse())
    return { x: p.x, y: p.y }
  }

  // Klik / mulai geser elemen. Shift/Ctrl + klik = tambah/kurangi pilihan.
  // Klik tanpa geser pada elemen yang sudah terpilih diputuskan saat tombol mouse dilepas (endDrag),
  // supaya pilihan banyak tetap bisa digeser bersama.
  const startMove = (e: RPointerEvent, el: LabelElement) => {
    e.stopPropagation()
    if (e.button !== 0) return
    const unit = unitOf(t.elements, el)
    const toggle = e.shiftKey || e.ctrlKey || e.metaKey
    const wasSelected = selectedIds.includes(el.id)
    // sedang mengubah satu anggota grup, lalu klik anggota lain di grup yang sama → pindah ke anggota itu
    const memberMode = !!selected && !!selected.groupId && selected.groupId === el.groupId
    let next = selectedIds
    if (!wasSelected) {
      if (toggle) next = [...selectedIds, ...unit.filter((id) => !selectedIds.includes(id))]
      else next = memberMode ? [el.id] : unit
    }
    setSelectedIds(next)
    const p = toMm(e)
    const orig = t.elements.filter((x) => next.includes(x.id))
    drag.current = {
      mode: 'move',
      sx: p.x,
      sy: p.y,
      orig,
      box: boundsOf(orig),
      moved: false,
      click: { elId: el.id, unit, toggle, wasSelected, before: selectedIds },
    }
    svgRef.current?.setPointerCapture(e.pointerId)
  }

  // Tarik node: ubah ukuran yang terpilih (satu elemen, atau semua yang terpilih sekaligus)
  const startResize = (e: RPointerEvent, handle: Handle) => {
    e.stopPropagation()
    if (e.button !== 0 || readOnly || selectedEls.length === 0) return
    const p = toMm(e)
    drag.current = { mode: handle, sx: p.x, sy: p.y, orig: selectedEls, box: boundsOf(selectedEls), moved: false }
    svgRef.current?.setPointerCapture(e.pointerId)
  }

  // Tarik area di luar node pojok = putar (seperti CorelDRAW), poros = tengah yang terpilih
  const startRotate = (e: RPointerEvent) => {
    e.stopPropagation()
    if (e.button !== 0 || readOnly || selectedEls.length === 0 || !selectedEls.every(canRotate)) return
    const p = toMm(e)
    const b = boundsOf(selectedEls)
    const cx = b.x + b.w / 2
    const cy = b.y + b.h / 2
    drag.current = {
      mode: 'rotate',
      sx: p.x,
      sy: p.y,
      orig: selectedEls,
      box: b,
      moved: false,
      rot: { cx, cy, a0: (Math.atan2(p.y - cy, p.x - cx) * 180) / Math.PI },
    }
    svgRef.current?.setPointerCapture(e.pointerId)
  }

  // Tarik di area kosong = kotak pilih: elemen yang seluruhnya di dalam kotak ikut terpilih
  const startMarquee = (e: RPointerEvent<HTMLDivElement>) => {
    const wrap = wrapRef.current
    if (e.button !== 0 || !wrap) return
    const r = wrap.getBoundingClientRect()
    if (e.clientX - r.left > wrap.clientWidth || e.clientY - r.top > wrap.clientHeight) return // klik di scrollbar
    const add = e.shiftKey || e.ctrlKey || e.metaKey // Shift/Ctrl: tambah ke pilihan yang sudah ada
    if (!add) setSelectedIds([])
    const p = toMm(e)
    drag.current = { mode: 'marquee', sx: p.x, sy: p.y, orig: [], box: { x: p.x, y: p.y, w: 0, h: 0 }, moved: false, base: add ? selectedIds : [] }
    svgRef.current?.setPointerCapture(e.pointerId)
  }

  const onPointerMove = (e: RPointerEvent) => {
    const d = drag.current
    if (!d) return
    const p = toMm(e)
    let dx = p.x - d.sx
    let dy = p.y - d.sy
    if (!d.moved) {
      if (Math.hypot(dx, dy) * zoom < 3) return // geseran < 3 px masih dianggap klik
      d.moved = true
      if (d.mode !== 'marquee' && !readOnly) record() // satu langkah undo untuk satu kali geser / ubah ukuran
    }
    if (d.mode === 'marquee') {
      setMarquee(boxFrom(d.sx, d.sy, p.x, p.y))
      return
    }
    if (readOnly) return // hanya lihat: boleh memilih, tidak bisa menggeser
    if (d.mode === 'rotate') {
      if (!d.rot) return
      // sudut putar = perubahan arah mouse dari poros; Ctrl = kelipatan 15° (seperti CorelDRAW)
      const a = (Math.atan2(p.y - d.rot.cy, p.x - d.rot.cx) * 180) / Math.PI
      let delta = a - d.rot.a0
      if (e.ctrlKey) {
        const base = d.orig.length === 1 ? rotOf(d.orig[0]) : 0
        delta = Math.round((base + delta) / 15) * 15 - base
      }
      const patch = rotateEls(d.orig, d.rot.cx, d.rot.cy, delta)
      updateEls(patch, false)
      const shown = d.orig.length === 1 ? (patch.get(d.orig[0].id)?.rotation ?? 0) : Math.round(((((delta % 360) + 540) % 360) - 180) * 10) / 10
      setRotInfo({ x: p.x, y: p.y, deg: shown })
      return
    }
    if (d.mode === 'move') {
      // Ctrl saat geser: kunci ke arah horizontal atau vertikal saja
      if (e.ctrlKey) {
        if (Math.abs(dx) > Math.abs(dy)) dy = 0
        else dx = 0
      }
      // yang menempel ke grid = pojok kotak pembungkus; semua elemen bergeser sama jauh
      const mx = snapTo(d.box.x + dx) - d.box.x
      const my = snapTo(d.box.y + dy) - d.box.y
      updateEls(new Map(d.orig.map((o) => [o.id, { x: round2(o.x + mx), y: round2(o.y + my) }])), false)
      return
    }
    const opt = {
      keepRatio: e.ctrlKey, // Ctrl = proporsional
      fromCenter: e.shiftKey, // Shift = dari tengah
      snap: snapTo,
    }
    if (d.orig.length === 1 && rotOf(d.orig[0]) && canRotate(d.orig[0])) {
      // objek yang diputar: node ikut miring, ukuran menurut arah objek (tanpa snap grid)
      const o = d.orig[0]
      updateEl(o.id, resizeRotated(o, d.mode, dx, dy, { ...opt, min: o.type === 'line' ? 0.2 : 0.5 }), false)
    } else if (d.orig.length === 1) {
      const o = d.orig[0]
      updateEl(o.id, resizeBox(o, d.mode, dx, dy, { ...opt, min: o.type === 'line' ? 0.2 : 0.5 }), false)
    } else {
      updateEls(scaleEls(d.orig, d.box, resizeBox(d.box, d.mode, dx, dy, { ...opt, min: 1 })), false)
    }
  }

  const endDrag = (e: RPointerEvent) => {
    const d = drag.current
    drag.current = null
    setMarquee(null)
    setRotInfo(null)
    if (!d) return
    if (d.mode === 'marquee') {
      if (!d.moved) return // klik di area kosong: pilihan sudah dikosongkan saat mouse ditekan
      const p = toMm(e)
      const area = boxFrom(d.sx, d.sy, p.x, p.y)
      const hit = withGroups(t.elements, t.elements.filter((x) => insideBox(x, area)).map((x) => x.id))
      const base = d.base ?? []
      setSelectedIds([...base, ...hit.filter((id) => !base.includes(id))])
      return
    }
    const c = d.click
    if (d.moved || !c || !c.wasSelected) return
    // klik tanpa geser pada elemen yang sudah terpilih:
    if (c.toggle) setSelectedIds((ids) => ids.filter((id) => !c.unit.includes(id))) // Shift/Ctrl → batal pilih
    else if (c.unit.length > 1 && sameIds(c.before, c.unit)) setSelectedIds([c.elId]) // grup → ubah satu anggota saja
    else if (!sameIds(c.before, [c.elId]) && !sameIds(c.before, c.unit)) setSelectedIds(c.unit) // dari banyak → yang diklik saja
  }

  const cancelDrag = () => {
    drag.current = null
    setMarquee(null)
    setRotInfo(null)
  }

  // ---- Keyboard shortcut ----
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement).tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return // sedang mengetik
      const ctrl = e.ctrlKey || e.metaKey
      const k = e.key.toLowerCase()
      // jalankan aksi & cegah aksi bawaan browser (misal Ctrl+D = bookmark)
      const run = (action: () => void) => {
        e.preventDefault()
        action()
      }

      if (ctrl && k === 'z' && !e.shiftKey) return run(undo)
      if (ctrl && (k === 'y' || (k === 'z' && e.shiftKey))) return run(redo)
      if (ctrl && k === 'v') return run(paste)
      if (ctrl && k === 'a') return run(() => setSelectedIds(t.elements.map((x) => x.id)))
      if (e.key === 'Escape') return setSelectedIds([])
      if (selectedEls.length === 0) return

      if (ctrl && k === 'g') return run(e.shiftKey ? ungroupSelected : groupSelected)
      if (ctrl && k === 'c') return run(copySelected)
      if (ctrl && k === 'x') return run(cutSelected)
      if (ctrl && k === 'd') return run(duplicateSelected)
      if (e.key === 'Delete' || e.key === 'Backspace') return run(removeSelected)
      // L C R / T E B = ratakan, seperti CorelDRAW
      const align = !ctrl && !e.altKey && !e.shiftKey && ALIGNS.find((a) => a.key.toLowerCase() === k)
      if (align) return run(() => alignSelected(align.mode))

      const step = e.shiftKey ? 5 : nudgeStep
      const moves: Record<string, [number, number]> = {
        ArrowLeft: [-step, 0],
        ArrowRight: [step, 0],
        ArrowUp: [0, -step],
        ArrowDown: [0, step],
      }
      if (moves[e.key]) {
        e.preventDefault()
        const [dx, dy] = moves[e.key]
        nudge(dx, dy)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  })

  const [printing, setPrinting] = useState(false)
  const [printSettings, setPrintSettings] = usePrinterSettings(printer)
  const handlePrint = async () => {
    if (!printer) return notify('Pilih printer dulu di bagian atas', 'error')
    const rows = Math.ceil(copies / 2)
    if (copies > 20 && !confirm(`Cetak ${copies} label "${t.name}" (${rows} baris kertas)?`)) return
    setPrinting(true)
    try {
      const job = await renderTemplate(t, sample) // gambar label di browser → 1 bit + daftar barcode ({TANGGAL} = hari ini)
      job.warnings.forEach((w) => notify(w, 'error'))
      const { width, height, bytesPerRow, hex, barcodes } = job
      await printTemplate({ printer, copies, width, height, bytesPerRow, hex, barcodes, ...printSettings })
      notify(`Terkirim: ${copies} label "${t.name}" (${rows} baris kertas)`, 'success')
    } catch (e) {
      notify((e as Error).message, 'error')
    } finally {
      setPrinting(false)
    }
  }

  // label lebih besar dari label fisik (setelah diputar kalau mendatar) → tidak bisa dicetak
  const physW = Math.min(t.widthMm, t.heightMm)
  const physH = Math.max(t.widthMm, t.heightMm)
  const tooBig = physW > LABEL_W_MM || physH > LABEL_H_MM

  const showMinor = grid.size * zoom >= 4 // grid terlalu rapat → sembunyikan garis kecil

  // Area canvas = label + margin, diperluas kalau ada elemen yang keluar dari label
  // (supaya elemen & node-nya tetap terlihat dan bisa diklik)
  const boxes = t.elements.map(aabbOf) // elemen yang diputar: kotak setelah diputar
  const minX = Math.min(0, ...boxes.map((e) => e.x)) - PAD
  const minY = Math.min(0, ...boxes.map((e) => e.y)) - PAD
  const maxX = Math.max(t.widthMm, ...boxes.map((e) => e.x + e.w)) + PAD
  const maxY = Math.max(t.heightMm, ...boxes.map((e) => e.y + e.h)) + PAD
  const view = { x: minX, y: minY, w: maxX - minX, h: maxY - minY }
  const groupBox = groupOfSelected.length > 1 ? boundsOf(groupOfSelected) : null
  // kotak pilih + node: satu objek → kotaknya sendiri, ikut miring kalau diputar; banyak/grup → kotak pembungkus
  const frame = selected
    ? { box: { x: selected.x, y: selected.y, w: selected.w, h: selected.h }, rot: canRotate(selected) ? rotOf(selected) : 0, tf: rotTransform(selected) }
    : selBox && { box: selBox, rot: 0, tf: undefined }
  const rotatable = selectedEls.length > 0 && selectedEls.every(canRotate)

  return (
    <div className="designer-page">
      {/* ---------- Kiri: daftar template ---------- */}
      <aside className="panel tpl-panel">
        <div className="panel-title tpl-title">
          Template
          <button
            className={`save-badge ${saveState}`}
            title={saveState === 'error' ? 'Klik untuk coba simpan lagi' : 'Tersimpan otomatis di database server'}
            disabled={saveState !== 'error'}
            onClick={() => sync(templates)}
          >
            {saveState === 'saved' ? '✓ Tersimpan' : saveState === 'saving' ? 'Menyimpan…' : '⚠ Gagal simpan'}
          </button>
        </div>
        {/* tab: baris 1 stiker biasa (INF, CH, …) | stiker CU, baris 2 label barcode (isi dari data, mis. QC PASS) */}
        <div className="tpl-tabs" role="tablist">
          {CATEGORIES.map((c) => (
            <button
              key={c.key}
              role="tab"
              aria-selected={tab === c.key}
              className={`${tab === c.key ? 'active' : ''}${c.wide ? ' tpl-tab-wide' : ''}`}
              onClick={() => switchTab(c.key)}
              title={`Template ${c.name}`}
            >
              <span className="tpl-tab-label">{c.tab}</span>
              <span className="tpl-count">{tabCount(c.key)}</span>
            </button>
          ))}
        </div>
        <input
          className="tpl-search"
          type="search"
          placeholder="Cari template…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => e.key === 'Escape' && setQuery('')}
          aria-label="Cari nama template"
        />
        <div className="tpl-actions">
          {/* menu + Baru: barcode = contoh QC PASS / label kosong; stiker = stiker kosong; keduanya: import .lbl */}
          <div className="new-menu" ref={newMenuRef}>
            <button
              className="btn-primary"
              onClick={() => setNewMenu((v) => !v)}
              disabled={!!importing}
              aria-haspopup="menu"
              aria-expanded={newMenu}
              title={tab === 'barcode' ? 'Buat template barcode baru: contoh QC PASS, label kosong, atau import dari ZebraDesigner' : `Buat ${categoryName(tab)} baru: kosong atau import dari ZebraDesigner`}
            >
              {importing ? `Import ${importing}` : '+ Baru ▾'}
            </button>
            {newMenu && (
              <div className="new-menu-list" role="menu">
                {tab === 'barcode' ? (
                  <>
                    <button role="menuitem" onClick={() => newTemplate('qc')}>
                      QC PASS <span className="muted">(contoh, isi dari data)</span>
                    </button>
                    <button role="menuitem" onClick={() => newTemplate('blank')}>
                      Label barcode kosong <span className="muted">(74 × 50)</span>
                    </button>
                  </>
                ) : (
                  <button role="menuitem" onClick={() => newTemplate('blank')}>
                    {tab === 'cu' ? 'Stiker CU kosong' : 'Stiker kosong'} <span className="muted">(50 × 74)</span>
                  </button>
                )}
                <button role="menuitem" onClick={chooseLbl}>
                  Import dari ZebraDesigner <span className="muted">(.lbl, bisa banyak)</span>
                </button>
              </div>
            )}
            <input ref={lblInput} type="file" accept=".lbl" multiple hidden onChange={onLblFiles} />
          </div>
          <button onClick={duplicateTemplate}>Duplikat</button>
          {isAdmin && (
            <button onClick={deleteTemplate} disabled={lockedByOther} title={lockedByOther ? 'Sedang diedit orang lain' : 'Hapus template (admin)'}>
              Hapus
            </button>
          )}
        </div>
        <ul className="tpl-list">
          {visibleTemplates.length === 0 && (
            <li className="tpl-empty muted small">
              {query.trim()
                ? `Tidak ada template ${categoryName(tab)} yang cocok dengan "${query.trim()}".`
                : `Belum ada template ${categoryName(tab)}. Klik + Baru.`}
            </li>
          )}
          {visibleTemplates.map((x) => {
            const lk = liveState.locks[x.id]
            const other = lk && lk.connId !== liveState.connId
            return (
              <li key={x.id} className={x.id === t.id ? 'active' : ''} onClick={() => selectTemplate(x.id, templateCategory(x))}>
                {renaming === x.id && x.id === t.id ? (
                  <input
                    className="tpl-rename"
                    value={renameText}
                    autoFocus
                    onFocus={(e) => e.currentTarget.select()}
                    onClick={(e) => e.stopPropagation()}
                    onChange={(e) => setRenameText(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') commitRename()
                      if (e.key === 'Escape') setRenaming(null)
                    }}
                    onBlur={commitRename}
                    aria-label="Nama template baru"
                  />
                ) : (
                  <span
                    className="tpl-name"
                    onDoubleClick={() => startRename(x)}
                    title={x.id === t.id && !readOnly ? 'Dobel klik untuk ganti nama' : undefined}
                  >
                    {x.name}
                    {other && <span className="lock-chip" title={`Sedang diedit ${lk.name}`}>🔒 {lk.name}</span>}
                  </span>
                )}
                <span className="muted small">
                  {x.widthMm}×{x.heightMm} mm · {x.elements.length} elemen
                </span>
                {x.updatedBy && (
                  <span className="muted small">
                    diubah {x.updatedBy} · {shortTime(x.updatedAt)}
                  </span>
                )}
                {/* template yang dibuka bisa dipindah ke tab lain (tab ikut pindah, bisa di-undo) */}
                {x.id === t.id && !readOnly && renaming !== x.id && (
                  <span className="tpl-links">
                    <button
                      className="tpl-move"
                      onClick={(e) => {
                        e.stopPropagation()
                        startRename(x)
                      }}
                    >
                      ✎ Ganti nama
                    </button>
                    {/* tujuan pindah ada 2 → pilihan, bukan tombol */}
                    <select
                      className="tpl-move-select"
                      value=""
                      onClick={(e) => e.stopPropagation()}
                      onChange={(e) => {
                        const c = e.target.value
                        if (isCategory(c)) updateTemplate((tp) => ({ ...tp, category: c }))
                      }}
                      aria-label="Pindahkan template ke tab lain"
                    >
                      <option value="">Pindah ke…</option>
                      {CATEGORIES.filter((c) => c.key !== tab).map((c) => (
                        <option key={c.key} value={c.key}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </span>
                )}
              </li>
            )
          })}
        </ul>
        <div className="muted small tpl-note">
          Tersimpan otomatis di database server. Template yang sedang dibuka orang lain terkunci 🔒 (hanya bisa dilihat).
        </div>
      </aside>

      {/* ---------- Tengah: toolbox + canvas ---------- */}
      <section className="panel canvas-panel">
        {lockedByOther && (
          <div className="lock-banner">
            <span>
              🔒 <strong>{lock.name}</strong> sedang mengedit template ini. Kamu hanya bisa melihat; perubahannya langsung
              tampil di sini.
            </span>
            {isAdmin && (
              <button
                onClick={() => {
                  if (confirm(`Ambil alih template dari ${lock.name}? Perubahan dia yang belum tersimpan akan hilang.`))
                    live.lock(t.id, t.name, true)
                }}
              >
                Ambil alih
              </button>
            )}
          </div>
        )}
        {!liveState.connected && (
          <div className="lock-banner warn">⚠ Koneksi live terputus, sementara hanya bisa melihat. Menyambung ulang…</div>
        )}
        <div className="toolbar">
          <button onClick={undo} disabled={readOnly || history.past.length === 0} title="Undo (Ctrl+Z)">↶ Undo</button>
          <button onClick={redo} disabled={readOnly || history.future.length === 0} title="Redo (Ctrl+Y)">↷ Redo</button>
          <span className="toolbar-sep" />
          <button
            onClick={groupSelected}
            disabled={readOnly || !canGroup}
            title="Gabungkan elemen yang dipilih jadi satu grup (Ctrl+G). Pilih banyak: Shift/Ctrl + klik, atau tarik kotak di area kosong."
          >
            Grup
          </button>
          <button onClick={ungroupSelected} disabled={readOnly || !canUngroup} title="Pisahkan grup jadi elemen biasa (Ctrl+Shift+G)">
            Pisah grup
          </button>
          <div className="spacer" />
          <label className="check" title="Posisi & ukuran elemen menempel ke grid">
            <input type="checkbox" checked={grid.snap} onChange={(e) => setGrid({ ...grid, snap: e.target.checked })} />
            Snap
          </label>
          <select value={grid.size} onChange={(e) => setGrid({ ...grid, size: Number(e.target.value) })} title="Ukuran grid">
            {GRID_SIZES.map((s) => (
              <option key={s} value={s}>
                {String(s).replace('.', ',')} mm
              </option>
            ))}
          </select>
          <label className="check">
            <input type="checkbox" checked={grid.show} onChange={(e) => setGrid({ ...grid, show: e.target.checked })} />
            Grid
          </label>
        </div>

        <div className="canvas-body">
          {/* Toolbox vertikal seperti ZebraDesigner */}
          <div className="toolbox">
            {TOOLS.map((tool) => (
              <button
                key={tool.type}
                className="tool-btn"
                title={tool.hint}
                disabled={readOnly}
                onClick={() => (tool.type === 'image' ? pickImage() : addEl(tool.type))}
              >
                <span className="tool-ico">{tool.icon}</span>
                {tool.label}
              </button>
            ))}
            <input ref={fileInput} type="file" accept="image/*" hidden onChange={onFileChosen} />
          </div>

          <div
            className="canvas-wrap"
            ref={wrapRef}
            onPointerDown={startMarquee}
            onDragOver={(e) => e.preventDefault()}
            onDrop={onDropFile}
          >
            <svg
              ref={svgRef}
              width={view.w * zoom}
              height={view.h * zoom}
              viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
              onPointerMove={onPointerMove}
              onPointerUp={endDrag}
              onPointerCancel={cancelDrag}
              className="design-svg"
            >
              <defs>
                <pattern id="grid-minor" width={grid.size} height={grid.size} patternUnits="userSpaceOnUse">
                  <path d={`M ${grid.size} 0 L 0 0 0 ${grid.size}`} fill="none" stroke="#3b82f6" strokeOpacity={0.18} strokeWidth={0.06} />
                </pattern>
                <pattern id="grid-major" width={10} height={10} patternUnits="userSpaceOnUse">
                  <path d="M 10 0 L 0 0 0 10" fill="none" stroke="#3b82f6" strokeOpacity={0.35} strokeWidth={0.1} />
                </pattern>
                <clipPath id="label-clip">
                  <rect x={0} y={0} width={t.widthMm} height={t.heightMm} rx={3} />
                </clipPath>
              </defs>

              <rect
                x={0}
                y={0}
                width={t.widthMm}
                height={t.heightMm}
                rx={3}
                fill="#fff"
                stroke="#c3c8d0"
                strokeWidth={0.3}
              />
              {grid.show && (
                <g pointerEvents="none" clipPath="url(#label-clip)">
                  {showMinor && <rect x={0} y={0} width={t.widthMm} height={t.heightMm} fill="url(#grid-minor)" />}
                  <rect x={0} y={0} width={t.widthMm} height={t.heightMm} fill="url(#grid-major)" />
                </g>
              )}

              {t.elements.map((el) => (
                <g key={el.id} onPointerDown={(e) => startMove(e, el)} className="design-el">
                  <ElementShape el={el} data={sample} />
                  <g transform={rotTransform(el)}>
                    <HitArea el={el} zoom={zoom} />
                  </g>
                </g>
              ))}
              {selBox && (
                <g pointerEvents="none">
                  {/* satu anggota grup sedang diubah sendirian: garis tipis di sekeliling grupnya */}
                  {groupBox && (
                    <rect
                      x={groupBox.x}
                      y={groupBox.y}
                      width={groupBox.w}
                      height={groupBox.h}
                      fill="none"
                      stroke="#1677ff"
                      strokeOpacity={0.45}
                      strokeWidth={0.15}
                      strokeDasharray="0.4 0.6"
                    />
                  )}
                  {/* pilihan banyak: garis tipis tiap elemen + kotak pembungkus */}
                  {multi &&
                    selectedEls.map((s) => (
                      <rect
                        key={s.id}
                        transform={rotTransform(s)}
                        x={s.x}
                        y={s.y}
                        width={s.w}
                        height={s.h}
                        fill="none"
                        stroke="#1677ff"
                        strokeOpacity={0.6}
                        strokeWidth={0.15}
                        strokeDasharray="0.6 0.6"
                      />
                    ))}
                  {frame && (
                    <rect
                      transform={frame.tf}
                      x={frame.box.x}
                      y={frame.box.y}
                      width={frame.box.w}
                      height={frame.box.h}
                      fill="none"
                      stroke="#1677ff"
                      strokeWidth={0.25}
                      strokeDasharray="1 0.6"
                    />
                  )}
                </g>
              )}
              {frame && !readOnly && (
                <g transform={frame.tf}>
                  {/* area putar: sedikit di luar tiap node pojok (kursor panah putar), di bawah node */}
                  {rotatable &&
                    HANDLES.filter((hd) => hd.fx !== 0.5 && hd.fy !== 0.5).map((hd) => {
                      // ±3–17 px dari pojok (di luar objek), supaya kotak pilih di dekatnya masih bisa ditarik
                      const off = 7 / zoom
                      return (
                        <circle
                          key={`rot-${hd.id}`}
                          className="rotate-zone"
                          cx={frame.box.x + frame.box.w * hd.fx + (hd.fx ? off : -off)}
                          cy={frame.box.y + frame.box.h * hd.fy + (hd.fy ? off : -off)}
                          r={7 / zoom}
                          fill="transparent"
                          style={{ cursor: ROTATE_CURSOR }}
                          onPointerDown={startRotate}
                        >
                          <title>Tarik untuk memutar (Ctrl = kelipatan 15°)</title>
                        </circle>
                      )
                    })}
                  {HANDLES.map((hd) => {
                    const size = 8 / zoom // node selalu ±8 px di layar, berapa pun zoom-nya
                    return (
                      <rect
                        key={hd.id}
                        x={frame.box.x + frame.box.w * hd.fx - size / 2}
                        y={frame.box.y + frame.box.h * hd.fy - size / 2}
                        width={size}
                        height={size}
                        fill="#fff"
                        stroke="#1677ff"
                        strokeWidth={1.5 / zoom}
                        style={{ cursor: frame.rot ? handleCursor(hd.id, frame.rot) : hd.cursor }}
                        onPointerDown={(e) => startResize(e, hd.id)}
                      />
                    )
                  })}
                </g>
              )}
              {rotInfo && (
                <text
                  className="rotate-info"
                  x={rotInfo.x + 14 / zoom}
                  y={rotInfo.y - 10 / zoom}
                  fontSize={12 / zoom}
                  fill="#1677ff"
                  stroke="#fff"
                  strokeWidth={3 / zoom}
                  paintOrder="stroke"
                  pointerEvents="none"
                >
                  {rotInfo.deg}°
                </text>
              )}
              {marquee && (
                <rect
                  className="marquee"
                  x={marquee.x}
                  y={marquee.y}
                  width={marquee.w}
                  height={marquee.h}
                  fill="#1677ff"
                  fillOpacity={0.08}
                  stroke="#1677ff"
                  strokeWidth={1 / zoom}
                  strokeDasharray={`${4 / zoom} ${3 / zoom}`}
                  pointerEvents="none"
                />
              )}
            </svg>
          </div>
        </div>
        <div className="status-bar">
          <span className="zoom">
            <button onClick={() => setZoom((z) => clampZoom(z - 1))} title="Perkecil">−</button>
            <span className="zoom-val">{Math.round((zoom / ZOOM_100) * 100)}%</span>
            <button onClick={() => setZoom((z) => clampZoom(z + 1))} title="Perbesar">+</button>
            <button onClick={() => fitZoomFor(t.widthMm, t.heightMm)} title="Zoom pas dengan area canvas">Pas</button>
          </span>
          <span className="spacer">
            Label {t.widthMm} × {t.heightMm} mm
            {selected && (
              <span className="muted">
                {' '}
                · elemen di X {selected.x} Y {selected.y}, {selected.w} × {selected.h} mm
              </span>
            )}
            {multi && selBox && (
              <span className="muted">
                {' '}
                · {isGroup ? 'grup ' : ''}
                {selectedEls.length} objek di X {selBox.x} Y {selBox.y}, {selBox.w} × {selBox.h} mm
              </span>
            )}
          </span>
          <span className="muted">Garis grid tebal = tiap 10 mm</span>
        </div>
      </section>

      {/* ---------- Kanan: properti + print ---------- */}
      <aside className="panel props-panel">
        <fieldset className="plain-fieldset" disabled={readOnly}>
        {selected ? (
          <ElementProps
            el={selected}
            groupSize={groupOfSelected.length}
            onSelectGroup={() => setSelectedIds(groupOfSelected.map((e) => e.id))}
            onChange={(p) => updateEl(selected.id, p)}
            onAlign={alignSelected}
            onDelete={removeSelected}
            onDuplicate={duplicateSelected}
            onLayer={moveLayer}
            onReplaceImage={() => pickImage(selected.id)}
            sample={sample}
            onSampleChange={(f, v) => setSample((s) => ({ ...s, [f]: v }))}
          />
        ) : multi && selBox ? (
          <SelectionProps
            els={selectedEls}
            box={selBox}
            isGroup={isGroup}
            canGroup={canGroup}
            canUngroup={canUngroup}
            alignToLabel={alignToLabel}
            onAlign={alignSelected}
            onMove={moveSelectedTo}
            onGroup={groupSelected}
            onUngroup={ungroupSelected}
            onDuplicate={duplicateSelected}
            onLayer={moveLayer}
            onDelete={removeSelected}
            onFont={(font) => updateEls(new Map(selectedEls.filter((e) => e.type === 'text').map((e) => [e.id, { font }])))}
          />
        ) : (
          <>
            <div className="panel-title">Label</div>
            <label className="field">
              <span>Nama template</span>
              <input
                value={t.name}
                onChange={(e) => updateTemplate((tp) => ({ ...tp, name: e.target.value.toUpperCase() }), `name-${t.id}`)}
              />
            </label>
            <div className="field-row">
              <NumField
                label="Lebar (mm)"
                value={t.widthMm}
                onChange={(v) => updateTemplate((tp) => ({ ...tp, widthMm: Math.max(10, v) }), `size-${t.id}`)}
              />
              <NumField
                label="Tinggi (mm)"
                value={t.heightMm}
                onChange={(v) => updateTemplate((tp) => ({ ...tp, heightMm: Math.max(10, v) }), `size-${t.id}`)}
              />
            </div>
            <p className="muted small">
              Klik elemen di canvas untuk mengubah propertinya. Label fisik {LABEL_W_MM} × {LABEL_H_MM} mm, 2 kolom per
              baris. Template yang lebih kecil dicetak di tengah label.
            </p>
            {/* petunjuk & shortcut dilipat supaya bagian print kelihatan tanpa scroll.
                <details> tetap bisa dibuka walau fieldset disabled (template dikunci orang lain) */}
            <details className="help-box" open={showHelp} onToggle={(e) => setShowHelp(e.currentTarget.open)}>
              <summary className="panel-title" title={showHelp ? 'Sembunyikan petunjuk & shortcut' : 'Lihat petunjuk & shortcut'}>
                <svg className="chevron" width={10} height={10} viewBox="0 0 10 10" aria-hidden="true">
                  <path d="M3 1.5 6.5 5 3 8.5" fill="none" stroke="currentColor" strokeWidth={1.6} />
                </svg>
                Petunjuk & shortcut
              </summary>
              <p className="muted small">
                Pilih banyak elemen: <strong>Shift/Ctrl + klik</strong>, atau tarik kotak di area kosong. Kotak & elips
                tanpa isi dipilih lewat garisnya. Klik sekali lagi objek di dalam grup untuk mengubah objek itu saja.
              </p>
              <p className="muted small">
                Tombol <strong>Ratakan</strong> muncul di panel ini setelah objek dipilih: 2 objek atau lebih diratakan
                satu sama lain, 1 objek / 1 grup diratakan terhadap label.
              </p>
              <table className="shortcuts">
                <tbody>
                  {SHORTCUTS.map(([key, desc]) => (
                    <tr key={key}>
                      <td>
                        <kbd>{key}</kbd>
                      </td>
                      <td>{desc}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          </>
        )}
        </fieldset>

        <div className="print-box">
          <label className="field">
            <span>Jumlah label</span>
            <input type="number" min={1} value={copies} onChange={(e) => setCopies(Math.max(1, Number(e.target.value) || 1))} />
          </label>
          <div className="muted small">
            {Math.ceil(copies / 2)} baris kertas
            {usesDate(t) && <span className="auto-date"> · tanggal {todayText()}</span>}
          </div>
          <PrintSettingsFields settings={printSettings} onChange={setPrintSettings} />
          {t.widthMm > t.heightMm && <div className="muted small">Label mendatar: dicetak diputar 90°.</div>}
          {t.elements.some((e) => e.field) && (
            <div className="muted small">Template ini memakai data: Print di sini mencetak contoh data.</div>
          )}
          {tooBig && (
            <div className="warn small">
              ⚠ Label {t.widthMm} × {t.heightMm} mm lebih besar dari label fisik {LABEL_W_MM} × {LABEL_H_MM} mm.
            </div>
          )}
          <button className="btn-primary big" onClick={handlePrint} disabled={printing || tooBig}>
            {printing ? 'Mengirim…' : '🖨  Print'}
          </button>
        </div>
      </aside>
    </div>
  )
}

// Area klik elemen di canvas. Kotak & elips tanpa isi hanya bisa diklik di garisnya (seperti CorelDRAW),
// jadi klik di dalamnya bisa memilih elemen lain atau menarik kotak pilih. Garis tipis diberi area klik ±8 px.
function HitArea({ el, zoom }: { el: LabelElement; zoom: number }) {
  const tol = 8 / zoom
  if ((el.type === 'box' || el.type === 'ellipse') && !el.filled) {
    const t = el.thickness
    const common = { fill: 'none', stroke: 'transparent', strokeWidth: Math.max(t, tol), pointerEvents: 'stroke' } as const
    return el.type === 'box' ? (
      <rect
        x={el.x + t / 2}
        y={el.y + t / 2}
        width={Math.max(0, el.w - t)}
        height={Math.max(0, el.h - t)}
        rx={Math.max(0, boxRadius(el) - t / 2)}
        {...common}
      />
    ) : (
      <ellipse
        cx={el.x + el.w / 2}
        cy={el.y + el.h / 2}
        rx={Math.max(0, (el.w - t) / 2)}
        ry={Math.max(0, (el.h - t) / 2)}
        {...common}
      />
    )
  }
  if (el.type === 'line') {
    const w = Math.max(el.w, tol)
    const h = Math.max(el.h, tol)
    return <rect x={el.x + (el.w - w) / 2} y={el.y + (el.h - h) / 2} width={w} height={h} fill="transparent" />
  }
  return <rect x={el.x} y={el.y} width={el.w} height={el.h} fill="transparent" />
}
