// Fungsi murni Designer untuk elemen label (tanpa React): buat elemen, teks, pilih banyak & grup, skala, ratakan.
// Semua ukuran dalam mm.
import type { ElementType, LabelElement } from '../../types'
import type { Box } from '../../lib/resize'
import { naturalTextWidth, textStretch } from '../../lib/text'
import { aabbOf, rotOf } from '../../lib/rotate'

export const uid = () => Math.random().toString(36).slice(2, 10)
export const now = () => new Date().toISOString()
export const round2 = (n: number) => Math.round(n * 100) / 100

// ---------- Membuat elemen ----------
export function makeEl(type: ElementType, patch: Partial<LabelElement> = {}): LabelElement {
  const base: Record<ElementType, Partial<LabelElement>> = {
    text: { x: 5, y: 5, w: 40, h: 10, text: 'TEKS', align: 'C' },
    barcode: { x: 5, y: 40, w: 40, h: 14, text: 'HR4CFNAC003T' },
    box: { x: 3, y: 3, w: 44, h: 64, thickness: 0.6 },
    ellipse: { x: 10, y: 20, w: 30, h: 30, thickness: 0.6 },
    line: { x: 3, y: 35, w: 44, h: 0.5 },
    image: { x: 10, y: 10, w: 30, h: 30, keepRatio: true, threshold: 50 },
  }
  const el: LabelElement = { id: uid(), type, x: 0, y: 0, w: 10, h: 10, text: '', align: 'L', thickness: 0.5, ...base[type], ...patch }
  // teks baru: lebar kotak = lebar alami teks (lebar huruf 100%)
  if (type === 'text' && patch.w === undefined) el.w = round2(naturalTextWidth(el.text, el.h, el.font))
  return el
}

// Teks tegak: "panjang" teks = tinggi kotak, tinggi huruf = lebar kotak
export const textLen = (el: LabelElement) => (el.vertical ? el.h : el.w)
export const textSize = (el: LabelElement) => (el.vertical ? el.w : el.h)

// ubah panjang teks, sisi patokan (align) tetap di tempat. Tegak: kiri = bawah (awal teks), kanan = atas
export function textLenPatch(el: LabelElement, len: number): Partial<LabelElement> {
  if (!el.vertical) return { w: len, x: anchorX(el, len) }
  const y = el.align === 'L' ? el.y + el.h - len : el.align === 'C' ? el.y + (el.h - len) / 2 : el.y
  return { h: len, y: round2(y) }
}

// Ubah isi teks tapi pertahankan "lebar huruf" (hasil tarik/gepeng) dan titik patokan (align)
export function textEditPatch(el: LabelElement, text: string): Partial<LabelElement> {
  if (el.type !== 'text') return { text }
  const stretch = el.text ? textStretch(el.text, textLen(el), textSize(el), el.font) : 1
  const len = Math.max(0.5, round2(naturalTextWidth(text, textSize(el), el.font) * stretch))
  return { text, ...textLenPatch(el, len) }
}

// Ubah tinggi huruf. Teks tetap: panjang ikut supaya lebar huruf % tetap. Teks dari data: hanya kotaknya.
export function textSizePatch(el: LabelElement, size: number): Partial<LabelElement> {
  const sizePatch = el.vertical ? { w: size } : { h: size }
  if (el.field) return sizePatch
  const len = round2((textLen(el) * size) / textSize(el))
  return { ...sizePatch, ...textLenPatch(el, len) }
}

// Putar teks mendatar ↔ tegak, titik tengahnya tetap
export function toggleVertical(el: LabelElement): Partial<LabelElement> {
  const cx = el.x + el.w / 2
  const cy = el.y + el.h / 2
  return { vertical: el.vertical ? undefined : true, w: el.h, h: el.w, x: round2(cx - el.h / 2), y: round2(cy - el.w / 2) }
}

// posisi x baru saat lebar berubah, supaya sisi patokan (kiri/tengah/kanan) tetap di tempat
export function anchorX(el: LabelElement, newW: number): number {
  if (el.align === 'C') return round2(el.x + (el.w - newW) / 2)
  if (el.align === 'R') return round2(el.x + el.w - newW)
  return el.x
}

export const centered = (el: LabelElement, labelW: number) => ({ ...el, x: round2((labelW - el.w) / 2) })

// ---------- Pilih banyak & grup ----------
// Grup = elemen-elemen dengan groupId sama (grup tidak bertingkat).

// Kotak pembungkus beberapa elemen (elemen yang diputar: kotak setelah diputar)
export function boundsOf(els: LabelElement[]): Box {
  const bs = els.map(aabbOf)
  const x1 = Math.min(...bs.map((e) => e.x))
  const y1 = Math.min(...bs.map((e) => e.y))
  const x2 = Math.max(...bs.map((e) => e.x + e.w))
  const y2 = Math.max(...bs.map((e) => e.y + e.h))
  return { x: round2(x1), y: round2(y1), w: round2(x2 - x1), h: round2(y2 - y1) }
}

export const boxFrom = (x0: number, y0: number, x1: number, y1: number): Box => ({
  x: Math.min(x0, x1),
  y: Math.min(y0, y1),
  w: Math.abs(x1 - x0),
  h: Math.abs(y1 - y0),
})

export const insideBox = (el: LabelElement, b: Box) => {
  const e = aabbOf(el)
  return e.x >= b.x && e.y >= b.y && e.x + e.w <= b.x + b.w && e.y + e.h <= b.y + b.h
}

export const sameIds = (a: string[], b: string[]) => a.length === b.length && a.every((id) => b.includes(id))

// "Satu unit" yang terpilih saat elemen diklik: elemen itu sendiri, atau seluruh anggota grupnya
export const unitOf = (els: LabelElement[], el: LabelElement) =>
  el.groupId ? els.filter((e) => e.groupId === el.groupId).map((e) => e.id) : [el.id]

// pilihan + anggota lain dari grup yang ikut terpilih
export function withGroups(els: LabelElement[], ids: string[]): string[] {
  const groups = new Set(els.filter((e) => ids.includes(e.id) && e.groupId).map((e) => e.groupId))
  return els.filter((e) => ids.includes(e.id) || (!!e.groupId && groups.has(e.groupId))).map((e) => e.id)
}

// grup yang tinggal 1 anggota (sisanya dihapus/dipindah) → bukan grup lagi
export function cleanGroups(els: LabelElement[]): LabelElement[] {
  const count = new Map<string, number>()
  for (const e of els) if (e.groupId) count.set(e.groupId, (count.get(e.groupId) ?? 0) + 1)
  return els.map((e) => (e.groupId && count.get(e.groupId) === 1 ? { ...e, groupId: undefined } : e))
}

// Salinan elemen (id baru), digeser dx/dy mm. Grup yang ikut disalin jadi grup baru.
export function cloneEls(els: LabelElement[], dx: number, dy: number): LabelElement[] {
  const groups = new Map<string, string>()
  return els.map((e) => {
    let groupId = e.groupId
    if (groupId) {
      if (!groups.has(groupId)) groups.set(groupId, uid())
      groupId = groups.get(groupId)
    }
    return { ...e, id: uid(), groupId, x: round2(e.x + dx), y: round2(e.y + dy) }
  })
}

// Ubah ukuran beberapa elemen sekaligus: posisi & ukurannya ikut skala kotak pembungkus.
// Tebal garis (kotak, elips, garis) tidak ikut berubah, seperti CorelDRAW.
export function scaleEls(els: LabelElement[], from: Box, to: Box): Map<string, Partial<LabelElement>> {
  const sx = from.w > 0 ? to.w / from.w : 1
  const sy = from.h > 0 ? to.h / from.h : 1
  const out = new Map<string, Partial<LabelElement>>()
  for (const e of els) {
    const r = rotOf(e)
    if (r) {
      // elemen yang diputar: tengahnya ikut skala; ukurannya ikut skala menurut arah objek (90° → lebar ↔ tinggi)
      const turned = Math.abs(Math.sin((r * Math.PI) / 180)) > Math.abs(Math.cos((r * Math.PI) / 180))
      const [ew, eh] = turned ? [sy, sx] : [sx, sy]
      const cx = to.x + (e.x + e.w / 2 - from.x) * sx
      const cy = to.y + (e.y + e.h / 2 - from.y) * sy
      let w = e.w * ew
      let h = e.h * eh
      if (e.type === 'line') {
        // garis: tebalnya (sisi pendek) tetap
        if (e.w >= e.h) h = e.h
        else w = e.w
      }
      out.set(e.id, { x: round2(cx - w / 2), y: round2(cy - h / 2), w: Math.max(0.1, round2(w)), h: Math.max(0.1, round2(h)) })
      continue
    }
    let x = to.x + (e.x - from.x) * sx
    let y = to.y + (e.y - from.y) * sy
    let w = e.w * sx
    let h = e.h * sy
    if (e.type === 'line') {
      // garis: panjangnya ikut skala, tebalnya tetap (yang ikut skala posisi garis tengahnya)
      if (e.w >= e.h) {
        h = e.h
        y = to.y + (e.y + e.h / 2 - from.y) * sy - e.h / 2
      } else {
        w = e.w
        x = to.x + (e.x + e.w / 2 - from.x) * sx - e.w / 2
      }
    }
    out.set(e.id, { x: round2(x), y: round2(y), w: Math.max(0.1, round2(w)), h: Math.max(0.1, round2(h)) })
  }
  return out
}

// ---------- Ratakan ----------
export type AlignMode = 'left' | 'hcenter' | 'right' | 'top' | 'vcenter' | 'bottom'

// key = shortcut keyboard, sama dengan CorelDRAW
export const ALIGNS: { mode: AlignMode; key: string; label: string }[] = [
  { mode: 'left', key: 'L', label: 'Rata kiri' },
  { mode: 'hcenter', key: 'C', label: 'Rata tengah kiri-kanan' },
  { mode: 'right', key: 'R', label: 'Rata kanan' },
  { mode: 'top', key: 'T', label: 'Rata atas' },
  { mode: 'vcenter', key: 'E', label: 'Rata tengah atas-bawah' },
  { mode: 'bottom', key: 'B', label: 'Rata bawah' },
]

// Geser tiap objek supaya sisi / tengahnya sejajar dengan kotak acuan `to`.
// Grup dihitung satu objek: bergeser utuh, jarak antar anggotanya tetap.
export function alignEls(els: LabelElement[], how: AlignMode, to: Box): Map<string, Partial<LabelElement>> {
  const units = new Map<string, LabelElement[]>()
  for (const e of els) {
    const key = e.groupId ?? e.id
    units.set(key, [...(units.get(key) ?? []), e])
  }
  const out = new Map<string, Partial<LabelElement>>()
  for (const members of units.values()) {
    const b = boundsOf(members)
    let dx = 0
    let dy = 0
    if (how === 'left') dx = to.x - b.x
    else if (how === 'hcenter') dx = to.x + to.w / 2 - (b.x + b.w / 2)
    else if (how === 'right') dx = to.x + to.w - (b.x + b.w)
    else if (how === 'top') dy = to.y - b.y
    else if (how === 'vcenter') dy = to.y + to.h / 2 - (b.y + b.h / 2)
    else dy = to.y + to.h - (b.y + b.h)
    for (const e of members) out.set(e.id, { x: round2(e.x + dx), y: round2(e.y + dy) })
  }
  return out
}
