import { code128Bits } from '../lib/barcode'

type Props = {
  value: string
  x: number
  y: number
  height: number
  module?: number // lebar 1 batang tipis (satuan SVG)
  maxWidth?: number // kalau diisi, barcode ditaruh di tengah area ini
  stretchTo?: number // kalau diisi, barcode dipaksa selebar ini
}

// Gambar barcode Code 128 sebagai kumpulan <rect> di dalam SVG
export default function BarcodeBars({ value, x, y, height, module = 2, maxWidth, stretchTo }: Props) {
  const bits = code128Bits(value)
  if (!bits) return null
  const m = stretchTo ? stretchTo / bits.length : module
  const width = bits.length * m
  const x0 = maxWidth && !stretchTo ? x + Math.max(0, (maxWidth - width) / 2) : x

  // gabungkan '1' yang berurutan jadi satu rect
  const rects: { x: number; w: number }[] = []
  let i = 0
  while (i < bits.length) {
    if (bits[i] === '1') {
      let j = i
      while (j < bits.length && bits[j] === '1') j++
      rects.push({ x: x0 + i * m, w: (j - i) * m })
      i = j
    } else i++
  }
  return (
    <g fill="#000">
      {rects.map((r, k) => (
        <rect key={k} x={r.x} y={y} width={r.w} height={height} />
      ))}
    </g>
  )
}
