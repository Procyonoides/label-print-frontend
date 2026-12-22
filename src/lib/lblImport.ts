// Import desain ZebraDesigner (.lbl): server membaca file-nya (lbl_import.py → objek dalam mm),
// di sini objek itu disusun jadi template Designer.
import type { LabelElement, Template, TemplateCategory } from '../types'
import { LABEL_H_MM, LABEL_W_MM } from './labelRaster'
import { naturalTextWidth } from './text'

type Rect = { x: number; y: number; w: number; h: number }
export type LblObject =
  | (Rect & { kind: 'text'; text: string; fontMm: number; rotation: number; bold: boolean; font: string })
  | (Rect & { kind: 'box'; thickness: number })
  | (Rect & { kind: 'line' })
  | (Rect & { kind: 'image'; src: string })
export type LblResult = { widthMm: number; heightMm: number; objects: LblObject[]; skipped: Record<string, number> }

// Kalibrasi dengan preview asli ZebraDesigner (2026-12-19, 35 teks di 12 stiker; diukur tinggi & panjang
// huruf yang tercetak, garis/kotak/gambar di sekitarnya ditutup dulu):
// - huruf besar ZEBRA 0 & Arial = ±0,675 × tinggi huruf di file → tinggi huruf Designer = × TEXT_SIZE
// - huruf memenuhi ±92% kotak teks ZebraDesigner → panjang teks Designer = kotak × TEXT_LEN
// - huruf Designer duduk sedikit di atas tengah kotaknya → diturunkan GLYPH_SHIFT × tinggi huruf
export const TEXT_SIZE = 0.95
export const TEXT_LEN = 0.98
const GLYPH_SHIFT = 0.03
// sudut kotak ZebraDesigner sedikit membulat: jari-jari luar ±0,75 × tebal garis
export const BOX_RADIUS = 0.75
// label asli boleh lebih besar dari label fisik sampai segini (mm): isinya digeser ke tengah
const FIT_TOLERANCE = 2

const r2 = (n: number) => Math.round(n * 100) / 100
const rnd = () => Math.random().toString(36).slice(2, 10)

export type LblImport = { template: Template; notes: string[] }

// Stiker CU ZebraDesigner: tanggal diketik ulang tiap hari → saat import, teks tanggal dd/mm/yyyy jadi {TANGGAL}.
// (Nomor shift tetap teks biasa: satu template per shift, keputusan user 2026-12-22.)
const DATE_RE = /^\s*\d{1,2}\/\d{1,2}\/\d{4}\s*$/
function autoLines(text: string, found: Set<string>) {
  return text
    .split(/(\r\n?|\n)/)
    .map((line) => {
      if (!DATE_RE.test(line)) return line
      found.add('tanggal → {TANGGAL}')
      return '{TANGGAL}'
    })
    .join('')
}

export function lblToTemplate(r: LblResult, name: string, category: TemplateCategory): LblImport {
  const notes: string[] = []
  const auto = new Set<string>()
  const landscape = r.widthMm > r.heightMm
  const maxW = landscape ? LABEL_H_MM : LABEL_W_MM
  const maxH = landscape ? LABEL_W_MM : LABEL_H_MM
  const fits = r.widthMm <= maxW + FIT_TOLERANCE && r.heightMm <= maxH + FIT_TOLERANCE
  const widthMm = fits ? Math.min(r.widthMm, maxW) : r.widthMm
  const heightMm = fits ? Math.min(r.heightMm, maxH) : r.heightMm
  if (!fits) notes.push(`label asli ${r.widthMm} × ${r.heightMm} mm lebih besar dari label fisik ${maxW} × ${maxH} mm`)
  // label asli sedikit lebih besar (mis. 51 × 74,9) → isi digeser supaya tetap di tengah
  const dx = (widthMm - r.widthMm) / 2
  const dy = (heightMm - r.heightMm) / 2

  const base = (patch: Partial<LabelElement> & Pick<LabelElement, 'type'> & Rect): LabelElement => ({
    id: rnd(),
    text: '',
    align: 'C',
    thickness: 0.5,
    ...patch,
    x: r2(patch.x + dx),
    y: r2(patch.y + dy),
    w: r2(patch.w),
    h: r2(patch.h),
  })

  const elements: LabelElement[] = []
  for (const o of r.objects) {
    if (o.kind === 'box') {
      elements.push(base({ type: 'box', x: o.x, y: o.y, w: o.w, h: o.h, thickness: o.thickness, radius: r2(o.thickness * BOX_RADIUS) }))
    } else if (o.kind === 'line') {
      elements.push(base({ type: 'line', x: o.x, y: o.y, w: o.w, h: o.h }))
    } else if (o.kind === 'image') {
      elements.push(base({ type: 'image', x: o.x, y: o.y, w: o.w, h: o.h, src: o.src, keepRatio: false, threshold: 50 }))
    } else if (o.text.trim()) {
      elements.push(...textElements({ ...o, text: autoLines(o.text, auto) }, base))
    }
  }
  if (auto.size) notes.push(`otomatis: ${[...auto].join(', ')}`)
  for (const [what, n] of Object.entries(r.skipped))
    notes.push(
      what === 'objek di luar label'
        ? `${n} objek di luar label dilewati (tidak tercetak juga di ZebraDesigner)`
        : `${n} ${what} dilewati (belum didukung)`,
    )

  return {
    template: { id: rnd(), name, widthMm: r2(widthMm), heightMm: r2(heightMm), category, updatedAt: new Date().toISOString(), elements },
    notes,
  }
}

// Satu objek teks ZebraDesigner → satu elemen teks per baris (beberapa baris = satu grup), rata tengah.
// "Sepanjang" = arah tulisan, "melintang" = arah tinggi huruf.
function textElements(o: Extract<LblObject, { kind: 'text' }>, base: (p: Partial<LabelElement> & Pick<LabelElement, 'type'> & Rect) => LabelElement) {
  const vertical = o.rotation === 90 || o.rotation === 270
  // 180°/270° = 0°/90° diputar setengah putaran (elemen teks "Putar 180°")
  const flip = o.rotation === 180 || o.rotation === 270
  const lines = o.text.replace(/\r\n?/g, '\n').split('\n')
  // diputar 180°: baris pertama ada di sisi seberang
  if (flip) lines.reverse()
  const along = vertical ? o.h : o.w
  const across = vertical ? o.w : o.h
  const slot = across / lines.length
  const size = Math.min(slot, o.fontMm * TEXT_SIZE)
  // font Arial Black di file → Arial Black juga di Designer; font lain (ZEBRA 0, Arial, …) → standar
  const font = /arial\s*black/i.test(o.font) ? ('arial-black' as const) : undefined
  const nat = lines.map((s) => naturalTextWidth(s, size, font))
  const longest = Math.max(...nat)
  // baris terpanjang = selebar kotak; baris lain ikut perbandingan yang sama (lebar huruf sama)
  const stretch = longest > 0 ? (along * TEXT_LEN) / longest : 1
  const groupId = lines.filter((s) => s.trim()).length > 1 ? rnd() : undefined
  const out: LabelElement[] = []
  lines.forEach((text, k) => {
    if (!text.trim()) return
    const len = Math.max(0.5, nat[k] * stretch)
    const a = (along - len) / 2
    // huruf diturunkan ke arah "kaki" huruf; diputar 180° → arah sebaliknya
    const c = k * slot + (slot - size) / 2 + (flip ? -1 : 1) * size * GLYPH_SHIFT
    out.push(
      vertical
        ? base({ type: 'text', text, font, vertical: true, flip: flip || undefined, x: o.x + c, y: o.y + a, w: size, h: len, groupId })
        : base({ type: 'text', text, font, flip: flip || undefined, x: o.x + a, y: o.y + c, w: len, h: size, groupId }),
    )
  })
  return out
}
