// Hitung ukuran & posisi baru saat node (handle) ditarik — mirip CorelDRAW.
//   Ctrl  = proporsional (perbandingan lebar:tinggi tetap)
//   Shift = dari tengah (sisi seberang ikut bergerak)

export type Box = { x: number; y: number; w: number; h: number }

// 8 node: sudut (2 arah) & sisi (1 arah). fx/fy = posisi relatif di kotak (0 = kiri/atas, 1 = kanan/bawah)
export type Handle = 'nw' | 'n' | 'ne' | 'e' | 'se' | 's' | 'sw' | 'w'

export const HANDLES: { id: Handle; fx: number; fy: number; cursor: string }[] = [
  { id: 'nw', fx: 0, fy: 0, cursor: 'nwse-resize' },
  { id: 'n', fx: 0.5, fy: 0, cursor: 'ns-resize' },
  { id: 'ne', fx: 1, fy: 0, cursor: 'nesw-resize' },
  { id: 'e', fx: 1, fy: 0.5, cursor: 'ew-resize' },
  { id: 'se', fx: 1, fy: 1, cursor: 'nwse-resize' },
  { id: 's', fx: 0.5, fy: 1, cursor: 'ns-resize' },
  { id: 'sw', fx: 0, fy: 1, cursor: 'nesw-resize' },
  { id: 'w', fx: 0, fy: 0.5, cursor: 'ew-resize' },
]

type Options = {
  keepRatio: boolean // Ctrl
  fromCenter: boolean // Shift
  snap: (n: number) => number // pembulatan ke grid
  min: number // ukuran minimum (mm)
}

const r2 = (n: number) => Math.round(n * 100) / 100

export function resizeBox(o: Box, handle: Handle, dx: number, dy: number, opt: Options): Box {
  const left = handle.includes('w')
  const right = handle.includes('e')
  const top = handle.includes('n')
  const bottom = handle.includes('s')

  // --- Cara biasa: geser sisi yang ditarik, sisi seberang diam, ikut snap grid ---
  if (!opt.keepRatio && !opt.fromCenter) {
    let x1 = o.x, x2 = o.x + o.w, y1 = o.y, y2 = o.y + o.h
    if (left) x1 = Math.min(opt.snap(o.x + dx), x2 - opt.min)
    if (right) x2 = Math.max(opt.snap(x2 + dx), x1 + opt.min)
    if (top) y1 = Math.min(opt.snap(o.y + dy), y2 - opt.min)
    if (bottom) y2 = Math.max(opt.snap(y2 + dy), y1 + opt.min)
    return { x: r2(x1), y: r2(y1), w: r2(x2 - x1), h: r2(y2 - y1) }
  }

  // --- Proporsional / dari tengah: hitung lebar-tinggi dulu, lalu posisinya ---
  const k = opt.fromCenter ? 2 : 1 // dari tengah: tarikan 1 mm = lebar bertambah 2 mm
  let w = o.w + (right ? dx : left ? -dx : 0) * k
  let h = o.h + (bottom ? dy : top ? -dy : 0) * k

  if (opt.keepRatio && o.w > 0 && o.h > 0) {
    if ((left || right) && (top || bottom)) {
      const s = Math.max(w / o.w, h / o.h) // sudut: ikuti tarikan yang paling besar
      w = o.w * s
      h = o.h * s
    } else if (left || right) {
      h = (w / o.w) * o.h
    } else {
      w = (h / o.h) * o.w
    }
  }
  // jaga ukuran minimum (kalau proporsional: ukuran terkecil yang masih sebanding)
  if (w < opt.min || h < opt.min) {
    if (opt.keepRatio) {
      const s = Math.max(opt.min / o.w, opt.min / o.h)
      w = o.w * s
      h = o.h * s
    } else {
      w = Math.max(w, opt.min)
      h = Math.max(h, opt.min)
    }
  }

  const cx = o.x + o.w / 2
  const cy = o.y + o.h / 2
  let x: number, y: number
  if (opt.fromCenter || (!left && !right)) x = cx - w / 2 // dari tengah, atau node atas/bawah (proporsional) → melebar ke dua sisi
  else x = left ? o.x + o.w - w : o.x
  if (opt.fromCenter || (!top && !bottom)) y = cy - h / 2
  else y = top ? o.y + o.h - h : o.y

  return { x: r2(x), y: r2(y), w: r2(w), h: r2(h) }
}
