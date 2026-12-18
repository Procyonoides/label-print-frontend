// Ukur lebar "alami" teks (tanpa ditarik/digepengkan) dalam mm.
export const LABEL_FONT = "'Arial Narrow', 'Roboto Condensed', 'Helvetica Neue', Arial, sans-serif"

// tinggi huruf h (mm) → ukuran font yang dipakai saat menggambar teks
export const fontSizeFor = (h: number) => h * 0.98

let ctx: CanvasRenderingContext2D | null = null

export function naturalTextWidth(text: string, h: number): number {
  if (!text) return 0
  ctx ??= document.createElement('canvas').getContext('2d')
  if (!ctx) return text.length * h * 0.5 // cadangan kalau canvas tidak ada
  ctx.font = `700 100px ${LABEL_FONT}`
  return (ctx.measureText(text).width / 100) * fontSizeFor(h)
}

// Teks tegak digambar sebagai teks mendatar di "kotak baris" ini lalu diputar -90° (dibaca dari bawah ke atas):
// panjang baris = tinggi kotak, tinggi huruf = lebar kotak. Posisi kotak baris (0,0) ada di pojok kiri bawah
// kotak elemen → transform: translate(x, y + h) rotate(-90°). Teks mendatar: kotak elemen itu sendiri.
export function lineBox<E extends { x: number; y: number; w: number; h: number; vertical?: boolean }>(el: E): E {
  return el.vertical ? { ...el, x: 0, y: 0, w: el.h, h: el.w } : el
}

// Persentase lebar huruf dibanding normal (100% = tidak ditarik/digepengkan)
export function textStretch(text: string, w: number, h: number): number {
  const nat = naturalTextWidth(text, h)
  return nat > 0 ? w / nat : 1
}
