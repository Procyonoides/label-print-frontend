// Gambar elemen label sebagai SVG (satuan mm). Dipakai canvas Designer & preview halaman Print.
// Aturan menggambar harus sama dengan lib/labelRaster.ts (hasil cetak).
import type { LabelElement, Template } from '../types'
import BarcodeBars from './BarcodeBars'
import { barcodeLayout } from '../lib/barcode'
import { thresholdTable } from '../lib/image'
import { LABEL_FONT, fontCss, fontSizeFor, lineBox } from '../lib/text'
import { boxRadius } from '../lib/shape'
import { rotTransform } from '../lib/rotate'
import { dataTextBox, fieldLabel, resolveEl } from '../lib/labelData'
import type { LabelData } from '../lib/labelData'

const FONT = LABEL_FONT

// ---------- Gambar satu elemen ----------
// marks = tanda elemen data (latar biru tipis & {Kolom} kalau kosong), hanya di Designer
export function ElementShape({ el: raw, data, marks = true }: { el: LabelElement; data: LabelData; marks?: boolean }) {
  const rot = rotTransform(raw) // diputar di tengah kotaknya (sama dengan cetak)
  const shape = <ElementBody el={raw} data={data} marks={marks} />
  return rot ? <g transform={rot}>{shape}</g> : shape
}

function ElementBody({ el: raw, data, marks }: { el: LabelElement; data: LabelData; marks: boolean }) {
  const el = resolveEl(raw, data) // isi dari data → contoh data
  if (marks && raw.field && (el.type === 'text' || el.type === 'barcode')) {
    // tanda elemen data (latar biru tipis, tidak ikut tercetak) + nama kolom kalau contohnya kosong
    return (
      <g>
        <rect className="data-mark" x={el.x} y={el.y} width={el.w} height={el.h} fill="#1677ff" fillOpacity={0.08} />
        {el.text ? (
          <ShapeOf el={el} />
        ) : (
          <text x={el.x + el.w / 2} y={el.y + el.h * 0.7} fontSize={Math.min(el.h * 0.6, 4)} fontFamily={FONT} textAnchor="middle" fill="#8a94a6">
            {`{${fieldLabel(raw.field)}}`}
          </text>
        )}
      </g>
    )
  }
  return <ShapeOf el={el} />
}

function ShapeOf({ el }: { el: LabelElement }) {
  switch (el.type) {
    case 'text': {
      if (!el.text) return null
      // teks tetap: textLength = lebar kotak → huruf ikut ditarik / digepengkan memenuhi kotak.
      // teks dari data: lebar alami, dipadatkan kalau lebih panjang dari kotak (sama dengan cetak)
      // teks tegak: digambar mendatar di kotak baris b lalu diputar -90° (sama dengan cetak)
      const b = lineBox(el)
      const { x, w } = b.field ? dataTextBox(b, b.text) : { x: b.x, w: b.w }
      const f = fontCss(el.font)
      const node = (
        <text
          x={x}
          y={b.y + b.h * 0.82}
          fontSize={fontSizeFor(b.h)}
          fontFamily={f.family}
          fontWeight={f.weight}
          textLength={w}
          lengthAdjust="spacingAndGlyphs"
        >
          {el.text}
        </text>
      )
      const turned = el.vertical ? <g transform={`translate(${el.x} ${el.y + el.h}) rotate(-90)`}>{node}</g> : node
      // putar 180° di tengah kotak (sama dengan cetak)
      return el.flip ? <g transform={`rotate(180 ${el.x + el.w / 2} ${el.y + el.h / 2})`}>{turned}</g> : turned
    }
    case 'barcode': {
      // ukuran batang sama persis dengan hasil cetak (module = bilangan bulat titik printer)
      const bc = barcodeLayout(el)
      return (
        <g>
          {bc.moduleDots > 0 ? (
            <BarcodeBars value={el.text} x={bc.x} y={bc.y} height={bc.barH} module={bc.moduleMm} />
          ) : (
            el.text && (
              <g>
                <rect x={el.x} y={el.y} width={el.w} height={bc.barH} fill="#fde2e2" stroke="#c0392b" strokeWidth={0.2} />
                <text x={el.x + el.w / 2} y={el.y + bc.barH / 2} fontSize={Math.min(3, bc.barH / 2)} textAnchor="middle" fill="#c0392b">
                  terlalu sempit
                </text>
              </g>
            )
          )}
          {!el.noText && (
            <text x={el.x + el.w / 2} y={el.y + el.h * 0.97} fontSize={el.h * 0.18} fontFamily={FONT} fontWeight={700} textAnchor="middle">
              {el.text}
            </text>
          )}
        </g>
      )
    }
    case 'box': {
      const t = el.thickness
      const r = boxRadius(el)
      if (el.filled) return <rect x={el.x} y={el.y} width={el.w} height={el.h} rx={r} fill="#000" />
      // garis digambar di tengah tepi dalam → jari-jari lengkung tengah garis = r − t/2
      const ri = Math.max(0, r - t / 2)
      return (
        <rect x={el.x + t / 2} y={el.y + t / 2} width={Math.max(0, el.w - t)} height={Math.max(0, el.h - t)} rx={ri} fill="none" stroke="#000" strokeWidth={t} />
      )
    }
    case 'ellipse': {
      const t = el.filled ? 0 : el.thickness
      return (
        <ellipse
          cx={el.x + el.w / 2}
          cy={el.y + el.h / 2}
          rx={Math.max(0, (el.w - t) / 2)}
          ry={Math.max(0, (el.h - t) / 2)}
          fill={el.filled ? '#000' : 'none'}
          stroke="#000"
          strokeWidth={t}
        />
      )
    }
    case 'line':
      return <rect x={el.x} y={el.y} width={el.w} height={el.h} fill="#000" />
    case 'image': {
      if (!el.src) return <rect x={el.x} y={el.y} width={el.w} height={el.h} fill="none" stroke="#999" strokeDasharray="1 1" strokeWidth={0.2} />
      // preview hitam-putih, seperti hasil printer thermal
      const table = thresholdTable(el.threshold ?? 50)
      const fid = `bw-${el.id}`
      return (
        <g>
          <filter id={fid} colorInterpolationFilters="sRGB">
            <feColorMatrix type="matrix" values="0.299 0.587 0.114 0 0  0.299 0.587 0.114 0 0  0.299 0.587 0.114 0 0  0 0 0 1 0" />
            <feComponentTransfer>
              <feFuncR type="discrete" tableValues={table} />
              <feFuncG type="discrete" tableValues={table} />
              <feFuncB type="discrete" tableValues={table} />
            </feComponentTransfer>
          </filter>
          <image
            href={el.src}
            x={el.x}
            y={el.y}
            width={el.w}
            height={el.h}
            preserveAspectRatio={el.keepRatio === false ? 'none' : 'xMidYMid meet'}
            filter={`url(#${fid})`}
          />
        </g>
      )
    }
  }
}

// Seluruh label (seperti hasil cetak, tanpa tanda Designer), untuk preview halaman Print.
export function TemplateSvg({ template, data, className }: { template: Template; data: LabelData; className?: string }) {
  const { widthMm: w, heightMm: h } = template
  return (
    <svg viewBox={`-0.5 -0.5 ${w + 1} ${h + 1}`} className={className} role="img" aria-label={`Preview ${template.name}`}>
      <rect x={0} y={0} width={w} height={h} rx={2.5} fill="#fff" stroke="#d0d4da" strokeWidth={0.25} />
      {template.elements.map((el) => (
        <ElementShape key={el.id} el={el} data={data} marks={false} />
      ))}
    </svg>
  )
}
