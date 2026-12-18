import { useState } from 'react'

// Speed, darkness & metode cetak per printer, diingat di browser PC ini.
// null = ikuti pengaturan printer (tidak dikirim). method: T = thermal transfer (pakai ribbon),
// D = direct thermal. Default T (permintaan user 2026-12-17). Dipakai halaman Print & Designer.
export type PrinterSettings = { speed: number | null; darkness: number | null; method: 'T' | 'D' | null }

export const DEFAULT_SETTINGS: PrinterSettings = { speed: null, darkness: null, method: 'T' }
export const SPEEDS = Array.from({ length: 13 }, (_, i) => i + 2) // ZT411 203 dpi: 2–14 inci/detik
export const DARKNESS = Array.from({ length: 31 }, (_, i) => i) // 0–30
const SETTINGS_KEY = 'print-settings'

function readAll(): Record<string, PrinterSettings> {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}')
  } catch {
    return {} // data lama rusak → mulai baru
  }
}

export function loadSettings(printer: string): PrinterSettings {
  return { ...DEFAULT_SETTINGS, ...readAll()[printer] }
}

function saveSettings(printer: string, s: PrinterSettings) {
  const all = readAll()
  all[printer] = s
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(all))
}

// Pengaturan untuk printer yang sedang dipilih (dibaca ulang saat printer diganti)
export function usePrinterSettings(printer: string) {
  const [settingsFor, setSettingsFor] = useState(printer)
  const [settings, setState] = useState<PrinterSettings>(() => loadSettings(printer))
  if (settingsFor !== printer) {
    setSettingsFor(printer)
    setState(loadSettings(printer))
  }
  const update = (patch: Partial<PrinterSettings>) => {
    const next = { ...settings, ...patch }
    setState(next)
    if (printer) saveSettings(printer, next)
  }
  return [settings, update] as const
}
