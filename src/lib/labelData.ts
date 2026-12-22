// Teks & barcode yang isinya dari data (seperti variable / data source di ZebraDesigner).
// Elemen dengan `field` mengambil isi dari kolom data itu; di Designer tampil "contoh data".
import type { DataField, DataRow, LabelElement, Template, TemplateCategory } from '../types'
import { naturalTextWidth } from './text'
import { fillAuto } from './autoText'
import type { AutoValues } from './autoText'

export const DATA_FIELDS: { key: DataField; label: string }[] = [
  { key: 'model', label: 'Model' },
  { key: 'color', label: 'Color' },
  { key: 'size', label: 'Size' },
  { key: 'production', label: 'Production (PRD)' },
  { key: 'item', label: 'Item' },
  { key: 'qty', label: 'Qty' },
  { key: 'barcode', label: 'Barcode' },
  { key: 'paint', label: 'Paint' },
]

export const fieldLabel = (f: DataField) => DATA_FIELDS.find((d) => d.key === f)?.label ?? f

// Isi satu label: kolom → teks (qty juga teks), + nilai kode otomatis {TANGGAL} (kosong = hari ini)
export type LabelData = Record<DataField, string> & AutoValues

// Contoh data untuk preview Designer (bisa diubah di panel properti, disimpan per browser)
export const DEFAULT_SAMPLE: LabelData = {
  model: 'BLKR NB COMPV4 FF R',
  color: 'NAVY COLORO',
  size: '3T',
  production: 'HSK R',
  item: 'BLOKER',
  qty: '12',
  barcode: 'HR4CFNAC003T',
  paint: '',
}

// Satu baris data (halaman Print / Data) → isi label
export const rowToData = (r: DataRow): LabelData => ({
  model: r.model,
  color: r.color,
  size: r.size,
  production: r.production,
  item: r.item,
  qty: r.qty == null ? '' : String(r.qty),
  barcode: r.barcode,
  paint: r.paint,
})

// Template memakai isi dari data? (kalau tidak, semua label hasil cetaknya sama)
export const usesData = (t: Template) => t.elements.some((e) => e.field)

// urutan = urutan tab di Designer: baris 1 Stiker (biasa) | Stiker CU, baris 2 Barcode (wide = selebar panel)
// tab = tulisan di tab (pendek: tab baris 1 cuma ±80 px), label = nama lengkap (tooltip, pilihan "Pindah ke…")
export const CATEGORIES: { key: TemplateCategory; tab: string; label: string; name: string; wide?: boolean }[] = [
  { key: 'sticker', tab: 'Stiker', label: 'Stiker biasa', name: 'stiker biasa' },
  { key: 'cu', tab: 'Stiker CU', label: 'Stiker CU', name: 'stiker CU' },
  { key: 'barcode', tab: 'Barcode', label: 'Barcode', name: 'barcode', wide: true },
]
export const categoryName = (c: TemplateCategory) => CATEGORIES.find((x) => x.key === c)?.name ?? c
export const isCategory = (s: unknown): s is TemplateCategory => CATEGORIES.some((x) => x.key === s)

// template lama (sebelum ada tab) belum punya jenis → ditebak: memakai data = barcode
export const templateCategory = (t: Template): TemplateCategory => t.category ?? (usesData(t) ? 'barcode' : 'sticker')

// tebakan dipasang sekali saat dimuat, supaya template tidak pindah tab saat elemen data ditambah/dihapus
export const withCategory = (t: Template): Template => (t.category ? t : { ...t, category: templateCategory(t) })

// cari nama template: beberapa kata = semua harus ada, huruf besar/kecil sama saja
export function matchName(name: string, query: string) {
  const n = name.toLowerCase()
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((w) => n.includes(w))
}

const SAMPLE_KEY = 'designer-sample'

export function loadSample(): LabelData {
  try {
    const s = JSON.parse(localStorage.getItem(SAMPLE_KEY) ?? '') as Partial<LabelData>
    return { ...DEFAULT_SAMPLE, ...s }
  } catch {
    return { ...DEFAULT_SAMPLE }
  }
}

export const saveSample = (s: LabelData) => localStorage.setItem(SAMPLE_KEY, JSON.stringify(s))

// Elemen dengan isi dari data → elemen biasa dengan text = isi data; teks tetap: kode {TANGGAL} diisi
export const resolveEl = (el: LabelElement, data: LabelData): LabelElement =>
  el.field ? { ...el, text: data[el.field] ?? '' } : el.text?.includes('{') ? { ...el, text: fillAuto(el.text, data) } : el

// Teks dari data: tinggi huruf tetap, lebar alami (100%). Kalau lebih panjang dari kotak, dipadatkan
// supaya pas selebar kotak. Posisi di dalam kotak sesuai align (kiri/tengah/kanan).
// Dipakai preview Designer & cetak (labelRaster) supaya hasilnya sama.
export function dataTextBox(el: LabelElement, text: string): { x: number; w: number } {
  const w = Math.min(el.w, naturalTextWidth(text, el.h, el.font))
  const x = el.align === 'C' ? el.x + (el.w - w) / 2 : el.align === 'R' ? el.x + el.w - w : el.x
  return { x, w }
}
