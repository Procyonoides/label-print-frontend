// Rotasi elemen Designer, seperti CorelDRAW: `rotation` = derajat searah jarum jam, berporos di tengah kotak.
// Kotak elemen (x, y, w, h) tetap kotak sebelum diputar; rotasi hanya dipasang saat menggambar
// (preview SVG & cetak canvas) → ukuran, lebar huruf, sudut bulat dll tidak berubah karena diputar.
// Barcode tidak bisa diputar bebas: batangnya dicetak printer (^BC) yang hanya bisa 0/90/180/270°.
import type { LabelElement } from '../types'
import type { Box, Handle } from './resize'
import { HANDLES, resizeBox } from './resize'

const r2 = (n: number) => Math.round(n * 100) / 100
const RAD = Math.PI / 180

export const rotOf = (el: { rotation?: number }) => el.rotation ?? 0
export const canRotate = (el: LabelElement) => el.type !== 'barcode'
// sudut yang dipakai menggambar (barcode selalu 0)
const angle = (el: LabelElement) => (canRotate(el) ? rotOf(el) : 0)

// 0..360 (dibulatkan 0,1°); 0 → undefined supaya elemen yang tidak diputar tidak menyimpan apa-apa
export function normDeg(d: number): number | undefined {
  const n = Math.round((((d % 360) + 360) % 360) * 10) / 10
  return n === 0 || n === 360 ? undefined : n
}

// transform SVG untuk elemen yang diputar (undefined = tidak diputar)
export function rotTransform(el: LabelElement): string | undefined {
  const r = angle(el)
  return r ? `rotate(${r} ${el.x + el.w / 2} ${el.y + el.h / 2})` : undefined
}

export function rotatePoint(x: number, y: number, cx: number, cy: number, deg: number) {
  const c = Math.cos(deg * RAD)
  const s = Math.sin(deg * RAD)
  const dx = x - cx
  const dy = y - cy
  return { x: cx + dx * c - dy * s, y: cy + dx * s + dy * c }
}

// kotak pembungkus (tegak lurus sumbu) elemen setelah diputar
export function aabbOf(el: LabelElement): Box {
  const r = angle(el)
  if (!r) return { x: el.x, y: el.y, w: el.w, h: el.h }
  const c = Math.abs(Math.cos(r * RAD))
  const s = Math.abs(Math.sin(r * RAD))
  const w = el.w * c + el.h * s
  const h = el.w * s + el.h * c
  return { x: el.x + el.w / 2 - w / 2, y: el.y + el.h / 2 - h / 2, w, h }
}

// Putar beberapa elemen `delta` derajat di sekitar titik (cx, cy): tengah tiap elemen ikut berputar,
// sudut tiap elemen bertambah delta (grup / pilihan banyak berputar utuh).
export function rotateEls(els: LabelElement[], cx: number, cy: number, delta: number): Map<string, Partial<LabelElement>> {
  const out = new Map<string, Partial<LabelElement>>()
  for (const e of els) {
    const c = rotatePoint(e.x + e.w / 2, e.y + e.h / 2, cx, cy, delta)
    out.set(e.id, { x: r2(c.x - e.w / 2), y: r2(c.y - e.h / 2), rotation: normDeg(rotOf(e) + delta) })
  }
  return out
}

// Ubah ukuran elemen yang sudah diputar dengan node-nya (node ikut miring): tarikan mouse diubah ke arah
// objek, ukuran dihitung seperti biasa (resizeBox, tanpa snap grid), lalu kotak digeser supaya sisi / pojok
// seberang (atau tengah kalau Shift) tetap di tempatnya di label.
export function resizeRotated(
  o: LabelElement,
  handle: Handle,
  dx: number,
  dy: number,
  opt: { keepRatio: boolean; fromCenter: boolean; min: number },
): Box {
  const r = rotOf(o)
  const local = rotatePoint(dx, dy, 0, 0, -r)
  const nb = resizeBox(o, handle, local.x, local.y, { ...opt, snap: (n) => n })
  if (opt.fromCenter) return nb // tengah tetap → posisi sudah benar
  // titik patokan = node seberang (posisi relatif di kotak)
  const hd = HANDLES.find((h) => h.id === handle)!
  const fx = 1 - hd.fx
  const fy = 1 - hd.fy
  const world = (b: Box) => rotatePoint(b.x + b.w * fx, b.y + b.h * fy, b.x + b.w / 2, b.y + b.h / 2, r)
  const before = world(o)
  const after = world(nb)
  return { x: r2(nb.x + before.x - after.x), y: r2(nb.y + before.y - after.y), w: nb.w, h: nb.h }
}

// kursor node mengikuti kemiringan objek (dibulatkan ke 45° terdekat)
const CURSORS = ['ns-resize', 'nesw-resize', 'ew-resize', 'nwse-resize'] // arah 0°, 45°, 90°, 135°
const HANDLE_DEG: Record<Handle, number> = { n: 0, ne: 45, e: 90, se: 135, s: 180, sw: 225, w: 270, nw: 315 }
export function handleCursor(handle: Handle, deg: number) {
  const k = Math.round((HANDLE_DEG[handle] + deg) / 45)
  return CURSORS[((k % 4) + 4) % 4]
}

// kursor putar (panah melengkung), ujung panah = titik klik di tengah
export const ROTATE_CURSOR = `url("data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24"><g fill="none" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12a7 7 0 1 1 2.05 4.95" stroke="#fff" stroke-width="4"/><path d="M5 12a7 7 0 1 1 2.05 4.95" stroke="#000" stroke-width="2"/><path d="M2 9l3 3.5 3.5-3" stroke="#fff" stroke-width="4"/><path d="M2 9l3 3.5 3.5-3" stroke="#000" stroke-width="2"/></g></svg>',
)}") 12 12, crosshair`
