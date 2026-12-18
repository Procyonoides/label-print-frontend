import JsBarcode from 'jsbarcode'

// Pola batang Code 128 subset B (sama seperti ^BC di printer) sebagai string "1101...".
// '1' = batang hitam selebar 1 module, '0' = spasi.
export function code128Bits(value: string): string {
  if (!value) return ''
  const out: { encodings?: { data: string }[] } = {}
  try {
    JsBarcode(out, value, { format: 'CODE128B' })
  } catch {
    return '' // karakter tidak valid untuk Code 128
  }
  return (out.encodings ?? []).map((e) => e.data).join('')
}

// Catatan: rumus barcode (production + model + warna + size [+ satuan qty]) dihitung di server
// (FORMULA_SQL di api_data.py), supaya hanya ada di satu tempat.

// ---------- Barcode di label custom (Designer) ----------
export const DOTS_PER_MM = 8 // ZT411 203 dpi

// Posisi & ukuran barcode yang BENAR-BENAR dicetak. Lebar 1 batang tipis (module) di printer harus
// bilangan bulat titik, jadi barcode tidak bisa persis selebar kotaknya: dipilih module terbesar yang
// muat, lalu barcode ditaruh di tengah kotak. Dipakai untuk preview Designer & untuk cetak (sama persis).
export function barcodeLayout(el: { x: number; y: number; w: number; h: number; text: string; noText?: boolean }) {
  const bits = code128Bits(el.text)
  const moduleDots = bits ? Math.floor((el.w * DOTS_PER_MM) / bits.length) : 0
  const moduleMm = moduleDots / DOTS_PER_MM
  const width = bits.length * moduleMm
  return {
    bits,
    moduleDots, // 0 = kotak terlalu sempit untuk barcode ini
    moduleMm,
    x: el.x + (el.w - width) / 2,
    y: el.y,
    width,
    barH: el.noText ? el.h : el.h * 0.78, // sisa tinggi untuk teks di bawah batang (kalau ditampilkan)
  }
}
