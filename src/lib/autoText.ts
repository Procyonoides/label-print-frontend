// Teks otomatis di dalam teks tetap Designer (mis. stiker CU "{TANGGAL}", "TGL : {TANGGAL}"):
//   {TANGGAL} → tanggal hari ini saat dicetak, dd/mm/yyyy (mis. 28/11/2026), menurut jam PC yang mencetak
// Diganti saat preview & cetak (resolveEl), juga saat mengukur lebar teks (naturalTextWidth),
// supaya lebar huruf % dihitung dari isi yang tercetak, bukan dari tulisan kodenya.
// Shift sengaja tidak otomatis (keputusan user 2026-12-22: Sabtu kadang 5 jam, kadang 7 jam lembur)
// → satu template per shift, nomor shift = teks biasa.
import type { LabelElement, Template } from '../types'

export const AUTO_TOKENS = [{ token: '{TANGGAL}', label: 'Tanggal', hint: 'Tanggal hari ini saat dicetak (dd/mm/yyyy)' }] as const

export type AutoValues = { tanggal?: string }

const pad2 = (n: number) => String(n).padStart(2, '0')
export const todayText = (d = new Date()) => `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()}`

const TOKEN_RE = /\{TANGGAL\}/gi
export const hasAutoText = (text: string) => /\{TANGGAL\}/i.test(text)

// isi kode otomatis; tanggal tidak diberikan → hari ini
export function fillAuto(text: string, v: AutoValues = {}): string {
  if (!text.includes('{')) return text
  return text.replace(TOKEN_RE, () => v.tanggal ?? todayText())
}

const hasDate = (el: LabelElement) => (el.type === 'text' || el.type === 'barcode') && !el.field && hasAutoText(el.text)
export const usesDate = (t: Template) => t.elements.some(hasDate)
