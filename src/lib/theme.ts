// Tema aplikasi: mode terang/gelap + warna utama. Disimpan per komputer di localStorage.
export type ThemeMode = 'light' | 'dark'
export type Theme = { mode: ThemeMode; primary: string }

export const DEFAULT_THEME: Theme = { mode: 'light', primary: '#0b5cad' }

export const PRESET_COLORS: { name: string; value: string }[] = [
  { name: 'Biru Zebra', value: '#0b5cad' },
  { name: 'Biru Langit', value: '#0284c7' },
  { name: 'Teal', value: '#0f766e' },
  { name: 'Hijau', value: '#15803d' },
  { name: 'Ungu', value: '#6d28d9' },
  { name: 'Pink', value: '#be185d' },
  { name: 'Merah', value: '#b91c1c' },
  { name: 'Oranye', value: '#c2410c' },
  { name: 'Cokelat', value: '#8a5a2b' },
  { name: 'Abu-abu', value: '#475569' },
]

const KEY = 'theme'

export function loadTheme(): Theme {
  try {
    const t = JSON.parse(localStorage.getItem(KEY) ?? '') as Partial<Theme>
    return {
      mode: t.mode === 'dark' ? 'dark' : 'light',
      primary: typeof t.primary === 'string' && /^#[0-9a-f]{6}$/i.test(t.primary) ? t.primary : DEFAULT_THEME.primary,
    }
  } catch {
    return DEFAULT_THEME
  }
}

export function saveTheme(t: Theme) {
  localStorage.setItem(KEY, JSON.stringify(t))
}

// Pasang tema ke <html>: data-theme untuk mode, variabel CSS --primary untuk warna
export function applyTheme(t: Theme) {
  const root = document.documentElement
  root.dataset.theme = t.mode
  root.style.setProperty('--primary', t.primary)
}
