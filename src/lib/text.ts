// Ukur lebar "alami" teks (tanpa ditarik/digepengkan) dalam mm.
import type { TextFont } from '../types'
import { fillAuto } from './autoText'

export const LABEL_FONT = "'Arial Narrow', 'Roboto Condensed', 'Helvetica Neue', Arial, sans-serif"

// Pilihan font teks (kosong = standar). Arial Black = font label QC PASS lama di ZebraDesigner.
export const TEXT_FONTS: { key: TextFont | ''; label: string }[] = [
  { key: '', label: 'Standar (Arial Narrow tebal)' },
  { key: 'arial-black', label: 'Arial Black' },
]
const FONT_CSS: Record<TextFont, { family: string; weight: number }> = {
  'arial-black': { family: "'Arial Black', 'Arial Bold', Arial, sans-serif", weight: 900 },
}
// font CSS (family + tebal) untuk font teks; dipakai preview SVG, ukur lebar, dan cetak (canvas)
export const fontCss = (font?: TextFont) => FONT_CSS[font as TextFont] ?? { family: LABEL_FONT, weight: 700 }
export const canvasFont = (sizePx: number, font?: TextFont) => {
  const f = fontCss(font)
  return `${f.weight} ${sizePx}px ${f.family}`
}

// tinggi huruf h (mm) → ukuran font yang dipakai saat menggambar teks
export const fontSizeFor = (h: number) => h * 0.98

let ctx: CanvasRenderingContext2D | null = null

export function naturalTextWidth(raw: string, h: number, font?: TextFont): number {
  const text = fillAuto(raw) // {TANGGAL} diukur sesuai isinya
  if (!text) return 0
  ctx ??= document.createElement('canvas').getContext('2d')
  if (!ctx) return text.length * h * 0.5 // cadangan kalau canvas tidak ada
  ctx.font = canvasFont(100, font)
  return (ctx.measureText(text).width / 100) * fontSizeFor(h)
}

// Teks tegak digambar sebagai teks mendatar di "kotak baris" ini lalu diputar -90° (dibaca dari bawah ke atas):
// panjang baris = tinggi kotak, tinggi huruf = lebar kotak. Posisi kotak baris (0,0) ada di pojok kiri bawah
// kotak elemen → transform: translate(x, y + h) rotate(-90°). Teks mendatar: kotak elemen itu sendiri.
export function lineBox<E extends { x: number; y: number; w: number; h: number; vertical?: boolean }>(el: E): E {
  return el.vertical ? { ...el, x: 0, y: 0, w: el.h, h: el.w } : el
}

// Persentase lebar huruf dibanding normal (100% = tidak ditarik/digepengkan)
export function textStretch(text: string, w: number, h: number, font?: TextFont): number {
  const nat = naturalTextWidth(text, h, font)
  return nat > 0 ? w / nat : 1
}
