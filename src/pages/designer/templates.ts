// Template Designer: template bawaan, template lama di localStorage, muat dari database server.
import type { Template } from '../../types'
import { getTemplates, saveTemplate } from '../../api'
import { LABEL_H_MM, LABEL_W_MM } from '../../lib/labelRaster'
import { qcPassTemplate } from '../../lib/qcTemplate'
import { withCategory } from '../../lib/labelData'
import { centered, makeEl, now } from './elements'

export const LEGACY_KEY = 'templates' // dulu template disimpan di localStorage browser
export const LEGACY_BACKUP_KEY = 'templates-browser-lama' // salinan setelah dipindah ke database

export function starterTemplates(): Template[] {
  // id tetap (bukan acak): kalau tersimpan dua kali (React StrictMode / dua PC bersamaan), tidak jadi dobel
  const sticker = (name: string, word: string): Template => ({
    id: `starter-${word.toLowerCase()}`,
    name,
    widthMm: LABEL_W_MM,
    heightMm: LABEL_H_MM,
    category: 'sticker',
    updatedAt: now(),
    elements: [
      makeEl('box', { x: 2, y: 2, w: LABEL_W_MM - 4, h: LABEL_H_MM - 4, thickness: 0.8 }),
      centered(makeEl('text', { y: (LABEL_H_MM - 30) / 2, h: 30, text: word, align: 'C' }), LABEL_W_MM),
    ],
  })
  return [sticker('STIKER INF', 'INF'), sticker('STIKER CH', 'CH'), qcPassTemplate('starter-qc')]
}

// Template lama yang masih tersimpan di localStorage browser ini (sebelum pakai database)
export function readLegacyTemplates(): Template[] {
  try {
    const list = JSON.parse(localStorage.getItem(LEGACY_KEY) ?? '[]') as Template[]
    return Array.isArray(list) ? list : []
  } catch {
    return []
  }
}

// isi yang disimpan (tanpa updatedAt/updatedBy dari server) → untuk tahu template mana yang berubah
export const saveKey = (t: Template) => JSON.stringify([t.name, t.widthMm, t.heightMm, t.elements, t.category ?? null])

// "2026-12-16T14:20:37" → "16/12 14:20"
export const shortTime = (iso: string) => (iso.length >= 16 ? `${iso.slice(8, 10)}/${iso.slice(5, 7)} ${iso.slice(11, 16)}` : '')

// isi template tanpa id (untuk cek apakah dua template sama persis)
export const contentKey = (t: Template) =>
  JSON.stringify([t.name, t.widthMm, t.heightMm, t.elements.map((e) => ({ ...e, id: '' }))])

// Ambil template dari database. Pertama kali: pindahkan template lama dari browser ini ke database.
export async function loadFromServer(): Promise<{ templates: Template[]; migrated: number }> {
  const server = await getTemplates()
  const legacy = readLegacyTemplates()
  const known = new Set(server.map(contentKey))
  const ids = new Set(server.map((t) => t.id))
  // yang sudah ada di database (id sama / isi sama persis) tidak diupload lagi
  const toUpload = legacy.filter((t) => !ids.has(t.id) && !known.has(contentKey(t)))
  if (server.length === 0 && toUpload.length === 0) toUpload.push(...starterTemplates())
  for (const t of toUpload) await saveTemplate(t)
  if (localStorage.getItem(LEGACY_KEY) !== null) {
    // simpan salinan, jaga-jaga; tidak dipakai lagi oleh aplikasi
    localStorage.setItem(LEGACY_BACKUP_KEY, localStorage.getItem(LEGACY_KEY) ?? '')
    localStorage.removeItem(LEGACY_KEY)
  }
  return { templates: [...server, ...toUpload].map(withCategory), migrated: legacy.length ? toUpload.length : 0 }
}
