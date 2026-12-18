// Baca file gambar → PNG data URL yang sudah diperkecil.
// Diperkecil supaya muat di penyimpanan browser (localStorage ±5 MB) dan cukup tajam:
// 600 px untuk label 50 mm ≈ 12 px/mm, lebih rapat dari printer 203 dpi (8 dots/mm).
const MAX_PX = 600

export async function readImageFile(file: File): Promise<{ src: string; ratio: number }> {
  if (!file.type.startsWith('image/')) throw new Error('File bukan gambar')
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const scale = Math.min(1, MAX_PX / Math.max(img.naturalWidth, img.naturalHeight))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale))
    const ctx = canvas.getContext('2d')
    if (!ctx) throw new Error('Browser tidak mendukung canvas')
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)
    return { src: canvas.toDataURL('image/png'), ratio: canvas.height / canvas.width }
  } finally {
    URL.revokeObjectURL(url)
  }
}

// Tabel untuk filter SVG hitam-putih: kecerahan di bawah ambang → hitam (0), di atas → putih (1)
export function thresholdTable(threshold: number): string {
  const steps = 50
  return Array.from({ length: steps }, (_, i) => ((i + 0.5) / steps < threshold / 100 ? 0 : 1)).join(' ')
}
