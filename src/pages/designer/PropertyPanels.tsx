// Panel properti di kanan Designer: 1 elemen (ElementProps) atau banyak elemen / grup (SelectionProps).
import { useRef } from 'react'
import type { DataField, ElementType, LabelElement, TextFont } from '../../types'
import type { Box } from '../../lib/resize'
import { barcodeLayout, DOTS_PER_MM } from '../../lib/barcode'
import { TEXT_FONTS, naturalTextWidth, textStretch } from '../../lib/text'
import { DATA_FIELDS, fieldLabel, resolveEl } from '../../lib/labelData'
import type { LabelData } from '../../lib/labelData'
import { AUTO_TOKENS, fillAuto, hasAutoText } from '../../lib/autoText'
import { canRotate, normDeg, rotOf } from '../../lib/rotate'
import { ALIGNS, round2, textEditPatch, textLen, textLenPatch, textSize, textSizePatch, toggleVertical } from './elements'
import type { AlignMode } from './elements'

// ---------- Panel properti elemen ----------
// nama patokan / rata teks: teks tegak dibaca dari bawah, jadi awal teks = bawah
const alignName = (el: LabelElement, a: 'L' | 'C' | 'R') =>
  a === 'C' ? 'Tengah' : el.vertical ? (a === 'L' ? 'Bawah' : 'Atas') : a === 'L' ? 'Kiri' : 'Kanan'

const TYPE_NAME: Record<ElementType, string> = {
  text: 'Teks',
  barcode: 'Barcode (Code 128)',
  box: 'Kotak',
  ellipse: 'Elips',
  line: 'Garis',
  image: 'Gambar',
}

export function ElementProps({
  el,
  groupSize,
  onSelectGroup,
  onChange,
  onAlign,
  onDelete,
  onDuplicate,
  onLayer,
  onReplaceImage,
  sample,
  onSampleChange,
}: {
  el: LabelElement
  groupSize: number // > 1 = elemen ini anggota grup yang sedang diubah sendirian
  onSelectGroup: () => void
  onChange: (p: Partial<LabelElement>) => void
  onAlign: (how: AlignMode) => void
  onDelete: () => void
  onDuplicate: () => void
  onLayer: (dir: 1 | -1) => void
  onReplaceImage: () => void
  sample: LabelData
  onSampleChange: (f: DataField, v: string) => void
}) {
  const field = el.type === 'text' || el.type === 'barcode' ? el.field : undefined
  const shown = resolveEl(el, sample) // elemen dengan isi contoh data (untuk info barcode)
  // sisipkan kode otomatis ({TANGGAL}) di posisi kursor kolom "Isi teks"
  const textInput = useRef<HTMLInputElement>(null)
  const insertToken = (token: string) => {
    const inp = textInput.current
    const start = inp?.selectionStart ?? el.text.length
    const end = inp?.selectionEnd ?? start
    onChange(textEditPatch(el, el.text.slice(0, start) + token + el.text.slice(end)))
    requestAnimationFrame(() => {
      inp?.focus()
      inp?.setSelectionRange(start + token.length, start + token.length)
    })
  }
  const hasAuto = el.type === 'text' && !field && hasAutoText(el.text)
  return (
    <>
      <div className="panel-title">{TYPE_NAME[el.type]}</div>
      {groupSize > 1 && (
        <div className="group-note small">
          <span>Bagian dari grup ({groupSize} objek)</span>
          <button onClick={onSelectGroup}>Pilih grup</button>
        </div>
      )}
      {(el.type === 'text' || el.type === 'barcode') && (
        <label className="field">
          <span>Sumber isi</span>
          <select
            className="field-source"
            value={field ?? ''}
            onChange={(e) => onChange({ field: (e.target.value || undefined) as DataField | undefined })}
          >
            <option value="">{el.type === 'text' ? 'Teks tetap (diketik)' : 'Data tetap (diketik)'}</option>
            {DATA_FIELDS.map((f) => (
              <option key={f.key} value={f.key}>
                Dari data: {f.label}
              </option>
            ))}
          </select>
        </label>
      )}
      {(el.type === 'text' || el.type === 'barcode') && !field && (
        <label className="field">
          <span>{el.type === 'text' ? 'Isi teks' : 'Data barcode'}</span>
          <input ref={textInput} value={el.text} onChange={(e) => onChange(textEditPatch(el, e.target.value.toUpperCase()))} />
        </label>
      )}
      {el.type === 'text' && !field && (
        <div className="auto-insert small">
          <span className="muted">Sisipkan:</span>
          {AUTO_TOKENS.map((a) => (
            <button key={a.token} type="button" title={`${a.token} = ${a.hint}`} onClick={() => insertToken(a.token)}>
              {a.label}
            </button>
          ))}
        </div>
      )}
      {hasAuto && (
        <p className="muted small auto-preview">
          Dicetak: <strong>{fillAuto(el.text, sample)}</strong>
          <br />
          {'{TANGGAL}'} = tanggal hari ini saat dicetak.
        </p>
      )}
      {field && (
        <>
          <label className="field">
            <span>
              Contoh isi <span className="muted">(untuk preview)</span>
            </span>
            <input className="sample-input" value={sample[field]} onChange={(e) => onSampleChange(field, e.target.value.toUpperCase())} />
          </label>
          <p className="muted small">
            Saat dicetak diganti kolom <strong>{fieldLabel(field)}</strong>.
            {el.type === 'text' && ' Kalau kepanjangan, otomatis dipadatkan.'}
          </p>
        </>
      )}
      {el.type === 'barcode' && (
        <label className="check field-check">
          <input type="checkbox" checked={!el.noText} onChange={(e) => onChange({ noText: e.target.checked ? undefined : true })} />
          Tampilkan teks di bawah barcode
        </label>
      )}
      {el.type === 'barcode' && shown.text && <BarcodeInfo el={shown} />}
      {el.type === 'text' && <FontField value={el.font} onChange={(font) => onChange({ font })} />}
      {el.type === 'text' && (
        <div className="field">
          <span>Arah teks</span>
          <div className="seg">
            <button className={!el.vertical ? 'active' : ''} onClick={() => el.vertical && onChange(toggleVertical(el))}>
              Mendatar
            </button>
            <button className={el.vertical ? 'active' : ''} onClick={() => !el.vertical && onChange(toggleVertical(el))} title="Dibaca dari bawah ke atas">
              Tegak
            </button>
          </div>
          <label className="check field-check" title={el.vertical ? 'Tegak dibaca dari atas ke bawah' : 'Tulisan terbalik (kepala di bawah)'}>
            <input type="checkbox" checked={!!el.flip} onChange={(e) => onChange({ flip: e.target.checked || undefined })} />
            Putar 180°
          </label>
        </div>
      )}
      {el.type === 'text' && field && (
        <div className="field">
          <span>Rata teks di dalam kotak</span>
          <div className="seg">
            {(['L', 'C', 'R'] as const).map((a) => (
              <button key={a} className={el.align === a ? 'active' : ''} onClick={() => onChange({ align: a })}>
                {alignName(el, a)}
              </button>
            ))}
          </div>
        </div>
      )}
      {el.type === 'text' && !field && (
        <>
          <div className="field">
            <span>Lebar huruf: {Math.round(textStretch(el.text, textLen(el), textSize(el), el.font) * 100)}% <span className="muted">(100% = normal)</span></span>
            <button onClick={() => onChange(textLenPatch(el, round2(naturalTextWidth(el.text, textSize(el), el.font))))}>
              Kembalikan ke 100%
            </button>
          </div>
          <div className="field">
            <span>Patokan saat isi teks diubah</span>
            <div className="seg">
              {(['L', 'C', 'R'] as const).map((a) => (
                <button key={a} className={el.align === a ? 'active' : ''} onClick={() => onChange({ align: a })}>
                  {alignName(el, a)}
                </button>
              ))}
            </div>
          </div>
        </>
      )}
      <AlignButtons toLabel onAlign={onAlign} />
      <div className="field-row">
        <NumField label="X (mm)" value={el.x} onChange={(v) => onChange({ x: v })} />
        <NumField label="Y (mm)" value={el.y} onChange={(v) => onChange({ y: v })} />
        {/* putar di tengah objek; barcode tidak bisa (printer hanya 0/90/180/270°) */}
        {canRotate(el) && <NumField label="Putar (°)" value={rotOf(el)} step={1} onChange={(v) => onChange({ rotation: normDeg(v) })} />}
      </div>
      {el.type === 'text' && el.vertical ? (
        // teks tegak: lebar kotak = tinggi huruf, tinggi kotak = panjang teks
        <div className="field-row">
          <NumField label="Tinggi huruf (mm)" value={el.w} onChange={(v) => onChange(textSizePatch(el, Math.max(0.5, v)))} />
          <NumField label="Panjang (mm)" value={el.h} onChange={(v) => onChange({ h: Math.max(0.5, v) })} />
        </div>
      ) : (
        <div className="field-row">
          <NumField label="Lebar (mm)" value={el.w} onChange={(v) => onChange({ w: Math.max(0.5, v) })} />
          <NumField
            label={el.type === 'text' ? 'Tinggi huruf (mm)' : 'Tinggi (mm)'}
            value={el.h}
            onChange={(v) => {
              const h = Math.max(0.5, v)
              onChange(el.type === 'text' ? textSizePatch(el, h) : { h })
            }}
          />
        </div>
      )}
      {(el.type === 'box' || el.type === 'ellipse') && (
        <>
          <label className="check field-check">
            <input type="checkbox" checked={!!el.filled} onChange={(e) => onChange({ filled: e.target.checked })} />
            Isi hitam penuh
          </label>
          {el.type === 'box' ? (
            <div className="field-row">
              {!el.filled && (
                <NumField label="Tebal garis (mm)" value={el.thickness} onChange={(v) => onChange({ thickness: Math.max(0.1, v) })} />
              )}
              <NumField label="Sudut bulat (mm)" value={el.radius ?? 0} onChange={(v) => onChange({ radius: Math.max(0, v) })} />
            </div>
          ) : (
            !el.filled && <NumField label="Tebal garis (mm)" value={el.thickness} onChange={(v) => onChange({ thickness: Math.max(0.1, v) })} />
          )}
        </>
      )}
      {el.type === 'image' && (
        <>
          <label className="check field-check">
            <input type="checkbox" checked={el.keepRatio !== false} onChange={(e) => onChange({ keepRatio: e.target.checked })} />
            Pertahankan rasio gambar
          </label>
          <label className="field">
            <span>
              Ambang hitam-putih: {el.threshold ?? 50}
              <span className="muted"> (geser kanan = lebih hitam)</span>
            </span>
            <input
              type="range"
              min={5}
              max={95}
              value={el.threshold ?? 50}
              onChange={(e) => onChange({ threshold: Number(e.target.value) })}
            />
          </label>
          <button className="field-btn" onClick={onReplaceImage}>
            🖼 Ganti gambar…
          </button>
        </>
      )}
      <div className="btn-row">
        <button onClick={onDuplicate} title="Ctrl+D">Duplikat</button>
        <button onClick={() => onLayer(1)} title="Pindah ke depan">▲</button>
        <button onClick={() => onLayer(-1)} title="Pindah ke belakang">▼</button>
        <button className="danger" onClick={onDelete} title="Delete">Hapus</button>
      </div>
    </>
  )
}

// ---------- Panel properti untuk banyak elemen / grup ----------
export function SelectionProps({
  els,
  box,
  isGroup,
  canGroup,
  canUngroup,
  alignToLabel,
  onAlign,
  onMove,
  onGroup,
  onUngroup,
  onDuplicate,
  onLayer,
  onDelete,
  onFont,
}: {
  els: LabelElement[]
  box: Box
  isGroup: boolean
  canGroup: boolean
  canUngroup: boolean
  alignToLabel: boolean
  onAlign: (how: AlignMode) => void
  onMove: (x: number, y: number) => void
  onGroup: () => void
  onUngroup: () => void
  onDuplicate: () => void
  onLayer: (dir: 1 | -1) => void
  onDelete: () => void
  onFont: (font: TextFont | undefined) => void
}) {
  // font semua teks yang dipilih: sama semua → nilainya, campur → 'mixed'
  const texts = els.filter((e) => e.type === 'text')
  const fonts = new Set(texts.map((e) => e.font ?? ''))
  const font = fonts.size === 1 ? [...fonts][0] : 'mixed'
  // ringkasan isi pilihan, misal "2 Teks, 1 Kotak"
  const counts = new Map<ElementType, number>()
  for (const e of els) counts.set(e.type, (counts.get(e.type) ?? 0) + 1)
  const summary = [...counts].map(([type, n]) => `${n} ${TYPE_NAME[type]}`).join(', ')
  return (
    <>
      <div className="panel-title">{isGroup ? `Grup (${els.length} objek)` : `${els.length} objek dipilih`}</div>
      <p className="muted small">{summary}</p>
      <AlignButtons toLabel={alignToLabel} onAlign={onAlign} />
      <div className="field-row">
        <NumField label="X (mm)" value={box.x} onChange={(v) => onMove(v, box.y)} />
        <NumField label="Y (mm)" value={box.y} onChange={(v) => onMove(box.x, v)} />
      </div>
      <p className="muted small">
        Ukuran {box.w} × {box.h} mm. Tarik node untuk mengubah ukuran semuanya sekaligus (Ctrl = proporsional).
      </p>
      {texts.length > 0 && (
        <FontField value={font} label={`Font (${texts.length} teks)`} onChange={onFont} />
      )}
      <div className="btn-row">
        <button onClick={onGroup} disabled={!canGroup} title="Ctrl+G">
          Grup
        </button>
        <button onClick={onUngroup} disabled={!canUngroup} title="Ctrl+Shift+G">
          Pisah grup
        </button>
      </div>
      <div className="btn-row">
        <button onClick={onDuplicate} title="Ctrl+D">Duplikat</button>
        <button onClick={() => onLayer(1)} title="Pindah ke depan">▲</button>
        <button onClick={() => onLayer(-1)} title="Pindah ke belakang">▼</button>
        <button className="danger" onClick={onDelete} title="Delete">Hapus</button>
      </div>
      {isGroup && <p className="muted small">Klik sekali lagi salah satu objek di grup untuk mengubah objek itu saja.</p>}
    </>
  )
}

// Pilihan font teks. Kotak teks tidak berubah: teks tetap memenuhi kotaknya (lebar huruf % bisa berubah),
// teks dari data tetap dipadatkan kalau kepanjangan.
function FontField({
  value,
  label = 'Font',
  onChange,
}: {
  value: TextFont | '' | 'mixed' | undefined
  label?: string
  onChange: (font: TextFont | undefined) => void
}) {
  return (
    <label className="field">
      <span>{label}</span>
      <select className="font-select" value={value ?? ''} onChange={(e) => onChange((e.target.value || undefined) as TextFont | undefined)}>
        {value === 'mixed' && (
          <option value="mixed" disabled>
            (campuran)
          </option>
        )}
        {TEXT_FONTS.map((f) => (
          <option key={f.key} value={f.key}>
            {f.label}
          </option>
        ))}
      </select>
    </label>
  )
}

// Tombol ratakan: kiri / tengah / kanan | atas / tengah / bawah
function AlignButtons({ toLabel, onAlign }: { toLabel: boolean; onAlign: (how: AlignMode) => void }) {
  return (
    <div className="field">
      <span>{toLabel ? 'Ratakan ke label' : 'Ratakan'}</span>
      <div className="align-btns">
        {ALIGNS.map((a) => (
          <button
            key={a.mode}
            data-align={a.mode}
            title={`${a.label}${toLabel ? ' ke label' : ''} (${a.key})`}
            aria-label={a.label}
            onClick={() => onAlign(a.mode)}
          >
            <AlignIcon mode={a.mode} />
          </button>
        ))}
      </div>
    </div>
  )
}

// Ikon ratakan: garis = sisi patokan, dua batang = objek yang diratakan.
// Gambar dibuat untuk kiri/tengah/kanan; atas/tengah/bawah = gambar yang sama dengan x ↔ y ditukar.
function AlignIcon({ mode }: { mode: AlignMode }) {
  const vertical = mode === 'top' || mode === 'vcenter' || mode === 'bottom'
  const side = mode === 'left' || mode === 'top' ? 0 : mode === 'hcenter' || mode === 'vcenter' ? 1 : 2
  const r = (x: number, y: number, w: number, h: number) =>
    vertical ? { x: y, y: x, width: h, height: w } : { x, y, width: w, height: h }
  const barX = (w: number) => [4, 8 - w / 2, 12 - w][side]
  return (
    <svg width={16} height={16} viewBox="0 0 16 16" aria-hidden="true">
      <rect {...r(barX(10), 3, 10, 4)} rx={0.6} fill="currentColor" opacity={0.55} />
      <rect {...r(barX(6), 9, 6, 4)} rx={0.6} fill="currentColor" opacity={0.55} />
      <rect {...r([2, 8, 14][side] - 0.75, 1, 1.5, 14)} fill="currentColor" />
    </svg>
  )
}

export function NumField({ label, value, onChange, step = 0.5 }: { label: string; value: number; onChange: (v: number) => void; step?: number }) {
  return (
    <label className="field">
      <span>{label}</span>
      <input type="number" step={step} value={value} onChange={(e) => onChange(Number(e.target.value) || 0)} />
    </label>
  )
}

// Info ukuran batang barcode yang akan dicetak + peringatan kalau terlalu tipis untuk di-scan
function BarcodeInfo({ el }: { el: LabelElement }) {
  const bc = barcodeLayout(el)
  if (!bc.bits) return <div className="warn small">Data barcode berisi karakter yang tidak bisa dibuat Code 128</div>
  const needMm = (m: number) => Math.ceil(((bc.bits.length * m) / DOTS_PER_MM) * 10) / 10
  if (bc.moduleDots === 0) return <div className="warn small">⚠ Kotak terlalu sempit, barcode tidak bisa dicetak. Lebar minimal {needMm(1)} mm.</div>
  return (
    <div className={`small ${bc.moduleDots < 2 ? 'warn' : 'muted'}`}>
      Batang tipis {bc.moduleDots} titik ({bc.moduleMm} mm), lebar barcode {round2(bc.width)} mm.
      {bc.moduleDots < 2 && ` ⚠ Terlalu tipis, bisa susah di-scan. Lebarkan kotak ke ≥ ${needMm(2)} mm.`}
    </div>
  )
}
