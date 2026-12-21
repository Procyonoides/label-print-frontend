// Template QC PASS bawaan untuk Designer, dibuat dari layout hardcode label_qc.py (desain mendatar).
// label_qc.py dulu dibuat 70 mm (kotak luar 1,25..68,75 mm); di sini semua posisi mendatar
// dipanjangkan supaya kotak luar 2,5..72,5 mm di label 74 mm. Posisi tegak & tinggi huruf tetap.
// Angka di bawah dalam titik printer (8 titik = 1 mm) supaya mudah dicocokkan dengan label_qc.py.
// Semua teks memakai font Arial Black (2026-12-21), sama dengan label QC PASS lama di ZebraDesigner.
import type { DataField, LabelElement, Template, TextFont } from '../types'
import { naturalTextWidth } from './text'

const D = 8 // titik per mm
const W_MM = 74
const H_MM = 50
const OLD_L = 10 // kotak luar lama: 10..550 titik
const OLD_LEN = 540
const NEW_L = 2.5 // kotak luar baru: 2,5..72,5 mm
const NEW_LEN = 70
const K = NEW_LEN / (OLD_LEN / D) // faktor panjang (±1,037)

const U = (dots: number) => r2(NEW_L + ((dots - OLD_L) / D) * K) // posisi mendatar (titik lama → mm)
const UW = (dots: number) => r2((dots / D) * K) // lebar mendatar
const V = (dots: number) => r2(dots / D) // posisi / tinggi tegak
const r2 = (n: number) => Math.round(n * 100) / 100

// garis tebal 3 titik, kotak luar 4 titik (sama dengan label_qc.py)
const LINE = V(3)
const L = 10, R = 550, T = 16, B = 384
const SEP = 486, LBL = 100, MID = 245, QX = 335
const FONT: TextFont = 'arial-black'

export function qcPassTemplate(id: string, name = 'QC PASS'): Template {
  let n = 0
  const el = (patch: Partial<LabelElement> & Pick<LabelElement, 'type'>): LabelElement => ({
    id: `${id}-${++n}`,
    x: 0,
    y: 0,
    w: 10,
    h: 10,
    text: '',
    align: 'L',
    thickness: 0.5,
    ...patch,
  })
  // teks tetap: lebar alami, dipadatkan kalau lebih lebar dari area (seperti fit_width di label_qc.py)
  const label = (u: number, v: number, w: number, h: number, text: string, align: 'L' | 'C' = 'L') => {
    const tw = r2(Math.min(UW(w), naturalTextWidth(text, V(h), FONT)))
    const x = align === 'C' ? r2(U(u) + (UW(w) - tw) / 2) : U(u)
    return el({ type: 'text', x, y: V(v), w: tw, h: V(h), text, align, font: FONT })
  }
  // teks dari data: kotak selebar area, isi dipadatkan otomatis kalau kepanjangan
  const data = (u: number, v: number, w: number, h: number, field: DataField, align: 'L' | 'C' = 'L') =>
    el({ type: 'text', x: U(u), y: V(v), w: UW(w), h: V(h), field, align, font: FONT })
  const hline = (u: number, v: number, w: number) => el({ type: 'line', x: U(u), y: V(v), w: UW(w), h: LINE })
  const vline = (u: number, v: number, h: number) => el({ type: 'line', x: U(u), y: V(v), w: LINE, h: V(h) })

  // strip QC PASS: antara garis SEP dan sisi dalam kotak luar
  const stripX = U(SEP) + LINE
  const stripW = U(R) - V(4) - stripX
  const qcSize = V(52) // tinggi huruf QC PASS (label_qc.py: ^A0N,52)
  const qcLen = 36 // panjang tulisan QC PASS (mm), di tengah tinggi label

  const elements: LabelElement[] = [
    el({ type: 'box', x: U(L), y: V(T), w: UW(R - L), h: V(B - T), thickness: V(4) }),
    vline(SEP, T, B - T),
    vline(LBL, T, 318 - T),
    vline(MID, 170, 38),
    vline(QX, 170, 148),
    hline(L, 282, QX - L),
    hline(QX, 247, SEP - QX),
    ...[74, 122, 170, 208, 318].map((v) => hline(L, v, SEP - L)),

    label(14, 24, 82, 40, 'MODEL'),
    label(14, 80, 82, 36, 'COLOR'),
    label(14, 128, 82, 36, 'SIZE'),
    label(14, 176, 82, 30, 'PRD'),
    label(MID + 6, 176, 82, 30, 'ITEM'),
    label(14, 228, 82, 40, 'DATE'),
    label(14, 288, 82, 28, 'SHIFT'),
    label(QX + 4, 212, SEP - QX - 8, 32, 'Q T Y', 'C'),

    data(LBL + 6, 22, SEP - LBL - 12, 48, 'model'),
    data(LBL + 6, 78, SEP - LBL - 12, 40, 'color'),
    data(LBL + 6, 127, SEP - LBL - 12, 40, 'size'),
    data(LBL + 6, 176, MID - LBL - 10, 30, 'production'),
    data(QX + 5, 176, SEP - QX - 10, 30, 'item'),
    data(QX + 4, 256, SEP - QX - 8, 56, 'qty', 'C'),

    // barcode tanpa teks bawaan; teksnya elemen terpisah (seperti label_qc.py: batang 36 titik, teks 18 titik)
    el({ type: 'barcode', x: U(L), y: V(324), w: UW(SEP - L), h: V(36), field: 'barcode', noText: true }),
    data(L, 361, SEP - L, 18, 'barcode', 'C'),

    // QC PASS tegak (dibaca dari bawah ke atas), memenuhi panjang qcLen
    el({
      type: 'text',
      vertical: true,
      x: r2(stripX + (stripW - qcSize) / 2),
      y: r2(V(T) + (V(B - T) - qcLen) / 2),
      w: qcSize,
      h: qcLen,
      text: 'QC PASS',
      align: 'C',
      font: FONT,
    }),
  ]
  return { id, name, widthMm: W_MM, heightMm: H_MM, category: 'barcode', updatedAt: new Date().toISOString(), elements }
}
