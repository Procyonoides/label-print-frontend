// Ubah template Designer jadi data cetak untuk printer (dikirim ke /api/print-template).
//
// - Teks, kotak, elips, garis, gambar & teks di bawah barcode digambar di canvas dengan resolusi
//   printer (8 titik/mm), lalu dijadikan gambar hitam-putih (1 bit). Dengan begitu hasil cetak sama
//   dengan Designer (font Arial Narrow, huruf yang ditarik/digepengkan, dll).
// - Batang barcode TIDAK digambar: dicetak dengan perintah barcode printer (^BC) supaya tajam &
//   pasti terbaca scanner. Ukurannya dari barcodeLayout() yang juga dipakai preview Designer.
// - Template mendatar (lebar > tinggi) diputar 90° searah jarum jam, seperti label QC PASS.
//
// Aturan menggambar di sini harus sama dengan ElementShape di DesignerPage.tsx.
import type { LabelElement, Template } from '../types'
import { barcodeLayout, DOTS_PER_MM } from './barcode'
import { LABEL_FONT, canvasFont, fontSizeFor, lineBox } from './text'
import { boxRadius } from './shape'
import { rotOf } from './rotate'
import { DEFAULT_SAMPLE, dataTextBox, resolveEl } from './labelData'
import type { LabelData } from './labelData'

const D = DOTS_PER_MM

// Label fisik di printer: 50 × 74 mm, 2 kolom per baris kertas (sama dengan MAX_W / MAX_H di
// label_template.py). Template yang lebih kecil dicetak di tengah label.
export const LABEL_W_MM = 50
export const LABEL_H_MM = 74

export type PrintBarcode = { x: number; y: number; height: number; module: number; data: string; rotate: boolean }
export type PrintJob = {
  width: number // ukuran gambar dalam titik (sesudah diputar)
  height: number
  bytesPerRow: number
  hex: string // gambar 1 bit, 1 = hitam, baris demi baris (format ~DG ZPL)
  barcodes: PrintBarcode[] // posisi dalam titik, relatif pojok kiri atas gambar
  warnings: string[]
}

function loadImage(src: string): Promise<HTMLImageElement> {
  const img = new Image()
  img.src = src
  return img.decode().then(() => img)
}

const luminance = (d: Uint8ClampedArray, i: number) => {
  const a = d[i + 3] / 255 // transparan = putih
  return ((0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]) / 255) * a + (1 - a)
}

// Gambar → hitam-putih dengan ambang (sama seperti filter preview di Designer), digambar di area w×h (mm)
async function drawImage(ctx: CanvasRenderingContext2D, el: LabelElement) {
  if (!el.src) return
  const img = await loadImage(el.src)
  let dw = el.w
  let dh = el.h
  if (el.keepRatio !== false) {
    // preserveAspectRatio="xMidYMid meet": muat di dalam kotak, di tengah
    const scale = Math.min(el.w / img.naturalWidth, el.h / img.naturalHeight)
    dw = img.naturalWidth * scale
    dh = img.naturalHeight * scale
  }
  const pw = Math.max(1, Math.round(dw * D))
  const ph = Math.max(1, Math.round(dh * D))
  const off = document.createElement('canvas')
  off.width = pw
  off.height = ph
  const octx = off.getContext('2d')!
  octx.drawImage(img, 0, 0, pw, ph)
  const data = octx.getImageData(0, 0, pw, ph)
  const limit = (el.threshold ?? 50) / 100
  for (let i = 0; i < data.data.length; i += 4) {
    const v = luminance(data.data, i) < limit ? 0 : 255
    data.data[i] = data.data[i + 1] = data.data[i + 2] = v
    data.data[i + 3] = 255
  }
  octx.putImageData(data, 0, 0)
  ctx.drawImage(off, el.x + (el.w - dw) / 2, el.y + (el.h - dh) / 2, dw, dh)
}

function drawElement(ctx: CanvasRenderingContext2D, el: LabelElement) {
  ctx.fillStyle = '#000'
  ctx.strokeStyle = '#000'
  switch (el.type) {
    case 'text': {
      if (!el.text) return
      // seperti SVG textLength: huruf ditarik/digepengkan supaya tepat selebar kotak.
      // teks tegak: digambar mendatar di kotak baris b lalu diputar -90°
      const b = lineBox(el)
      ctx.font = canvasFont(fontSizeFor(b.h), el.font)
      const natural = ctx.measureText(el.text).width
      if (natural <= 0) return
      // teks tetap: memenuhi kotak; teks dari data: lebar alami, dipadatkan kalau kepanjangan
      const { x, w } = b.field ? dataTextBox(b, b.text) : { x: b.x, w: b.w }
      ctx.save()
      if (el.flip) {
        // putar 180° di tengah kotak
        ctx.translate(el.x + el.w / 2, el.y + el.h / 2)
        ctx.rotate(Math.PI)
        ctx.translate(-(el.x + el.w / 2), -(el.y + el.h / 2))
      }
      if (el.vertical) {
        ctx.translate(el.x, el.y + el.h)
        ctx.rotate(-Math.PI / 2)
      }
      ctx.translate(x, b.y + b.h * 0.82)
      ctx.scale(w / natural, 1)
      ctx.fillText(el.text, 0, 0)
      ctx.restore()
      return
    }
    case 'barcode': {
      // hanya teks di bawah batang; batangnya dicetak printer (^BC)
      if (!el.text || el.noText) return
      ctx.font = `700 ${el.h * 0.18}px ${LABEL_FONT}`
      ctx.textAlign = 'center'
      ctx.fillText(el.text, el.x + el.w / 2, el.y + el.h * 0.97)
      ctx.textAlign = 'left'
      return
    }
    case 'box': {
      const t = el.thickness
      const r = boxRadius(el)
      if (el.filled) {
        if (!r) return ctx.fillRect(el.x, el.y, el.w, el.h)
        ctx.beginPath()
        ctx.roundRect(el.x, el.y, el.w, el.h, r)
        return ctx.fill()
      }
      ctx.lineWidth = t
      if (!r) return ctx.strokeRect(el.x + t / 2, el.y + t / 2, Math.max(0, el.w - t), Math.max(0, el.h - t))
      ctx.beginPath()
      ctx.roundRect(el.x + t / 2, el.y + t / 2, Math.max(0, el.w - t), Math.max(0, el.h - t), Math.max(0, r - t / 2))
      ctx.stroke()
      return
    }
    case 'ellipse': {
      const t = el.filled ? 0 : el.thickness
      ctx.beginPath()
      ctx.ellipse(el.x + el.w / 2, el.y + el.h / 2, Math.max(0, (el.w - t) / 2), Math.max(0, (el.h - t) / 2), 0, 0, Math.PI * 2)
      if (el.filled) ctx.fill()
      else {
        ctx.lineWidth = t
        ctx.stroke()
      }
      return
    }
    case 'line':
      ctx.fillRect(el.x, el.y, el.w, el.h)
      return
  }
}

// data = isi untuk teks/barcode yang tersambung ke kolom data (satu label = satu baris data)
export async function renderTemplate(t: Template, data: LabelData = DEFAULT_SAMPLE): Promise<PrintJob> {
  const elements = t.elements.map((el) => resolveEl(el, data))
  const rotate = t.widthMm > t.heightMm
  const width = Math.round((rotate ? t.heightMm : t.widthMm) * D)
  const height = Math.round((rotate ? t.widthMm : t.heightMm) * D)
  const canvas = document.createElement('canvas')
  canvas.width = width
  canvas.height = height
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, width, height)
  // satuan menggambar = mm (sama dengan Designer); diputar 90° searah jarum jam kalau mendatar
  if (rotate) {
    ctx.translate(width, 0)
    ctx.rotate(Math.PI / 2)
  }
  ctx.scale(D, D)
  for (const el of elements) {
    // diputar di tengah kotaknya (sama dengan preview); barcode tidak pernah diputar
    const r = el.type === 'barcode' ? 0 : rotOf(el)
    ctx.save()
    if (r) {
      ctx.translate(el.x + el.w / 2, el.y + el.h / 2)
      ctx.rotate((r * Math.PI) / 180)
      ctx.translate(-(el.x + el.w / 2), -(el.y + el.h / 2))
    }
    if (el.type === 'image') await drawImage(ctx, el)
    else drawElement(ctx, el)
    ctx.restore()
  }

  // canvas → 1 bit (garis tipis yang abu-abu karena antialias dianggap hitam kalau lebih gelap dari 60%)
  const pixels = ctx.getImageData(0, 0, width, height).data
  const bytesPerRow = Math.ceil(width / 8)
  const parts: string[] = []
  for (let y = 0; y < height; y++) {
    for (let bx = 0; bx < bytesPerRow; bx++) {
      let byte = 0
      for (let bit = 0; bit < 8; bit++) {
        const x = bx * 8 + bit
        if (x < width && luminance(pixels, (y * width + x) * 4) < 0.6) byte |= 0x80 >> bit
      }
      parts.push(byte.toString(16).toUpperCase().padStart(2, '0'))
    }
  }

  // barcode: posisi mm desain → titik fisik (ikut diputar)
  const warnings: string[] = []
  const barcodes: PrintBarcode[] = []
  for (const el of elements) {
    if (el.type !== 'barcode' || !el.text) continue
    const bc = barcodeLayout(el)
    if (bc.moduleDots < 1) {
      warnings.push(`Barcode ${el.text} terlalu sempit, tidak dicetak (lebarkan kotaknya)`)
      continue
    }
    const barH = Math.round(bc.barH * D)
    const x = Math.round(bc.x * D)
    const y = Math.round(bc.y * D)
    barcodes.push(
      rotate
        ? { x: width - y - barH, y: x, height: barH, module: bc.moduleDots, data: el.text, rotate: true }
        : { x, y, height: barH, module: bc.moduleDots, data: el.text, rotate: false },
    )
  }
  return { width, height, bytesPerRow, hex: parts.join(''), barcodes, warnings }
}
