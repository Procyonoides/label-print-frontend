// Isi satu label QC PASS (sama dengan QcLabel di backend main.py)
export type QcLabel = {
  model: string
  color: string
  size: string
  prd: string
  item: string
  qty: number
  barcode: string
}

// ---- Data barcode (dari database server, hasil import Excel) ----
export type Kind = 'G' | 'P' // G = genap (qty ikat penuh), P = pecahan (qty sisa)

// ok = barcode sesuai rumus, diff = beda dari rumus, unknown = kode model/warna/size belum terdaftar
export type BarcodeStatus = 'ok' | 'diff' | 'unknown'

// Satu baris data (seperti satu baris di sheet Excel DATA ...)
export type DataRow = {
  id: number
  kind: Kind
  category: string // IP, PHYLON, BLOKER, …
  production: string // HSK R
  model: string
  color: string
  size: string
  qty: number | null
  item: string
  paint: string
  barcode: string
  formula: string | null // barcode menurut rumus (null kalau kodenya belum ada)
  status: BarcodeStatus
  createdAt: string
  createdBy: string | null
  updatedAt: string | null
  updatedBy: string | null
}

// Kode dari sheet LIST
export type CodeEntry = { id: number; name: string; code: string; longName: string | null; brand?: string | null }
export type SizeEntry = { label: string; codeGenap: string | null; codePecahan: string | null }
export type Codes = { productions: CodeEntry[]; models: CodeEntry[]; colors: CodeEntry[]; sizes: SizeEntry[] }
export type CategoryCount = { name: string; G: number; P: number }
// production yang ada di data (hasil import Excel) + jumlah baris genap/pecahan
export type ProductionCount = CategoryCount

// ---- Designer label custom ----
// Font teks Designer. Teks digambar oleh browser (jadi gambar), jadi font harus terpasang di PC yang mencetak;
// Arial Black bawaan Windows.
export type TextFont = 'arial-black'
export type ElementType = 'text' | 'barcode' | 'box' | 'ellipse' | 'line' | 'image'

// Kolom data yang bisa disambungkan ke teks/barcode (nama sama dengan kolom DataRow)
export type DataField = 'model' | 'color' | 'size' | 'production' | 'item' | 'qty' | 'barcode' | 'paint'

export type LabelElement = {
  id: string
  type: ElementType
  x: number // semua dalam mm, dari pojok kiri atas label
  y: number
  w: number
  h: number
  text: string // isi teks / data barcode (kalau field diisi: tidak dipakai, isinya dari data)
  field?: DataField // teks/barcode: isi diambil dari kolom data ini (seperti variable di ZebraDesigner)
  align: 'L' | 'C' | 'R'
  vertical?: boolean // teks tegak, dibaca dari bawah ke atas (lebar kotak = tinggi huruf, tinggi kotak = panjang teks)
  font?: TextFont // teks: huruf yang dipakai; kosong = standar (Arial Narrow tebal)
  rotation?: number // derajat searah jarum jam, berporos di tengah kotak (lib/rotate.ts); kosong = 0. Barcode tidak bisa
  flip?: boolean // teks diputar 180° di tengah kotaknya: tegak → dibaca dari atas ke bawah, mendatar → terbalik
  noText?: boolean // barcode tanpa teks di bawah batang (teksnya bisa dibuat elemen teks sendiri)
  thickness: number // tebal garis kotak/elips (mm)
  filled?: boolean // kotak/elips diisi hitam penuh
  radius?: number // kotak: jari-jari sudut membulat (mm); kosong/0 = sudut siku
  src?: string // gambar (data URL PNG)
  keepRatio?: boolean // gambar: pertahankan perbandingan lebar-tinggi
  threshold?: number // gambar: ambang hitam-putih 0–100 (makin besar makin banyak hitam)
  groupId?: string // elemen dengan groupId sama = satu grup (dipilih & digeser bersama)
}

// tab di Designer: label barcode (isi dari data, mis. QC PASS), stiker biasa, atau stiker CU
export type TemplateCategory = 'barcode' | 'sticker' | 'cu'

export type Template = {
  id: string
  name: string
  widthMm: number
  heightMm: number
  elements: LabelElement[]
  category?: TemplateCategory // kosong = template lama (lihat templateCategory)
  updatedAt: string
  updatedBy?: string | null // nama pengguna yang terakhir menyimpan (diisi server)
}
