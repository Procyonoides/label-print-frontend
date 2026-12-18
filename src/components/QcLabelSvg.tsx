import type { QcLabel } from '../types'
import BarcodeBars from './BarcodeBars'

// Preview label QC PASS. Koordinat SAMA dengan backend label_qc.py
// (desain landscape 560 x 400 dots = 70 x 50 mm), supaya preview = hasil cetak.
const W = 560
const H = 400
const L = 10, R = 550, T = 16, B = 384
const SEP = 486, LBL = 100, MID = 245, QX = 335
const FONT = "'Arial Narrow', 'Roboto Condensed', 'Helvetica Neue', Arial, sans-serif"

// sama dengan fit_width() di label_qc.py
function fitWidth(s: string, maxW: number, h: number) {
  let fw = Math.floor(h * 0.8)
  if (s.length * fw * 0.55 > maxW) fw = Math.floor(maxW / (s.length * 0.55))
  return Math.max(fw, 10)
}

type TextProps = { u: number; v: number; w: number; h: number; s: string | number; align?: 'L' | 'C' }

function T_({ u, v, w, h, s, align = 'L' }: TextProps) {
  const str = String(s)
  // Lebar teks dipaksa sama dengan perkiraan lebar di printer (rumus fit_width),
  // supaya preview tidak lebih lebar/sempit dari hasil cetak.
  const width = Math.min(w, str.length * fitWidth(str, w, h) * 0.55)
  const anchor = align === 'C' ? 'middle' : 'start'
  const x = align === 'C' ? u + w / 2 : u
  return (
    <text
      x={x}
      y={v + h * 0.82}
      fontSize={h * 0.98}
      fontFamily={FONT}
      fontWeight={700}
      textAnchor={anchor}
      textLength={width}
      lengthAdjust="spacingAndGlyphs"
    >
      {str}
    </text>
  )
}

function Line({ u, v, w, h }: { u: number; v: number; w: number; h: number }) {
  return <rect x={u} y={v} width={w} height={h} fill="#000" />
}

export default function QcLabelSvg({ label, className }: { label: QcLabel | null; className?: string }) {
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={className} role="img" aria-label="Preview label QC PASS">
      <rect x={0} y={0} width={W} height={H} rx={28} fill="#fff" stroke="#d0d4da" strokeWidth={2} />
      {label && (
        <g>
          <rect x={L + 2} y={T + 2} width={R - L - 4} height={B - T - 4} fill="none" stroke="#000" strokeWidth={4} />
          <Line u={SEP} v={T} w={3} h={B - T} />
          <Line u={LBL} v={T} w={3} h={318 - T} />
          <Line u={MID} v={170} w={3} h={38} />
          <Line u={QX} v={170} w={3} h={148} />
          <Line u={L} v={282} w={QX - L} h={3} />
          <Line u={QX} v={247} w={SEP - QX} h={3} />
          {[74, 122, 170, 208, 318].map((v) => (
            <Line key={v} u={L} v={v} w={SEP - L} h={3} />
          ))}

          <T_ u={14} v={24} w={82} h={40} s="MODEL" />
          <T_ u={14} v={80} w={82} h={36} s="COLOR" />
          <T_ u={14} v={128} w={82} h={36} s="SIZE" />
          <T_ u={14} v={176} w={82} h={30} s="PRD" />
          <T_ u={MID + 6} v={176} w={82} h={30} s="ITEM" />
          <T_ u={14} v={228} w={82} h={40} s="DATE" />
          <T_ u={14} v={288} w={82} h={28} s="SHIFT" />
          <T_ u={QX + 4} v={212} w={SEP - QX - 8} h={32} s="Q T Y" align="C" />

          <T_ u={LBL + 6} v={22} w={SEP - LBL - 12} h={48} s={label.model} />
          <T_ u={LBL + 6} v={78} w={SEP - LBL - 12} h={40} s={label.color} />
          <T_ u={LBL + 6} v={127} w={SEP - LBL - 12} h={40} s={label.size} />
          <T_ u={LBL + 6} v={176} w={MID - LBL - 10} h={30} s={label.prd} />
          <T_ u={QX + 5} v={176} w={SEP - QX - 10} h={30} s={label.item} />
          <T_ u={QX + 4} v={256} w={SEP - QX - 8} h={56} s={label.qty} align="C" />

          <BarcodeBars value={label.barcode} x={L} y={324} height={36} module={2} maxWidth={SEP - L} />
          <T_ u={L} v={361} w={SEP - L} h={18} s={label.barcode} align="C" />

          <text
            transform={`translate(${SEP + 6 + 52 * 0.82}, ${(T + B) / 2}) rotate(-90)`}
            fontSize={52 * 0.98}
            fontFamily={FONT}
            fontWeight={700}
            textAnchor="middle"
            textLength={B - T - 60}
            lengthAdjust="spacingAndGlyphs"
          >
            QC PASS
          </text>
        </g>
      )}
    </svg>
  )
}
