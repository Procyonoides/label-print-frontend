import type { CategoryCount, CodeEntry, Codes, DataRow, Kind, Template } from './types'
import { agentPrint } from './lib/agent'

// Semua pemanggilan ke backend FastAPI dikumpulkan di sini.
// Default: komputer yang sama dengan alamat halaman, port 3100
// (dibuka di http://192.168.5.117:5173 → backend http://192.168.5.117:3100),
// jadi PC lain di jaringan otomatis memanggil backend di PC server, bukan di PC-nya sendiri.
// Bisa diganti lewat file .env: VITE_API_URL=http://server:3100
export const API_URL: string =
  import.meta.env.VITE_API_URL ?? `${window.location.protocol}//${window.location.hostname}:3100`

// ---------- Token login ----------
// Disimpan di sessionStorage: hilang saat browser/tab ditutup → otomatis logout (PC dipakai bergantian).
const TOKEN_KEY = 'session-token'
export const getToken = () => sessionStorage.getItem(TOKEN_KEY) ?? ''
export const setToken = (t: string) => sessionStorage.setItem(TOKEN_KEY, t)
export const clearToken = () => sessionStorage.removeItem(TOKEN_KEY)

// Dipanggil kalau server bilang sesi sudah berakhir (401) → App kembali ke layar login
let onUnauthorized: (msg: string) => void = () => {}
export const setUnauthorizedHandler = (fn: (msg: string) => void) => {
  onUnauthorized = fn
}

// id koneksi WebSocket tab ini; dikirim saat simpan supaya server tidak mengabari diri sendiri
let connId = ''
export const setConnId = (id: string) => {
  connId = id
}

export async function getHealth(): Promise<boolean> {
  try {
    const res = await fetch(`${API_URL}/api/health`)
    return res.ok
  } catch {
    return false
  }
}

// ---------- Helper umum ----------
// fetch + token + ubah error jadi pesan yang siap ditampilkan
async function request(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers)
  const token = getToken()
  if (token) headers.set('Authorization', `Bearer ${token}`)
  if (connId) headers.set('X-Conn-Id', connId)
  let res: Response
  try {
    res = await fetch(`${API_URL}${path}`, { ...init, headers })
  } catch {
    throw new Error('Tidak bisa menghubungi backend. Uvicorn sudah jalan?')
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    const msg = typeof data.detail === 'string' ? data.detail : `Request gagal (HTTP ${res.status})`
    if (res.status === 401 && token) onUnauthorized(msg)
    throw new Error(msg)
  }
  return res
}

const jsonBody = (method: string, body: unknown): RequestInit => ({
  method,
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
})

// ---------- Login & pengguna ----------
export type Role = 'admin' | 'user'
export type User = { id: number; username: string; name: string; role: Role }
export type UserFull = User & { active: boolean; createdAt: string }

export async function getAuthStatus(): Promise<{ needsSetup: boolean; idleMinutes: number }> {
  return (await request('/api/auth/status')).json()
}

export async function login(username: string, password: string): Promise<User> {
  const r = await (await request('/api/auth/login', jsonBody('POST', { username, password }))).json()
  setToken(r.token)
  return r.user
}

export async function setupAdmin(username: string, name: string, password: string): Promise<User> {
  const r = await (await request('/api/auth/setup', jsonBody('POST', { username, name, password }))).json()
  setToken(r.token)
  return r.user
}

export async function logout(): Promise<void> {
  try {
    await request('/api/auth/logout', { method: 'POST' })
  } finally {
    clearToken()
  }
}

export async function getMe(): Promise<User> {
  return (await request('/api/auth/me')).json()
}

export async function ping(): Promise<void> {
  await request('/api/auth/ping', { method: 'POST' })
}

export async function changePassword(oldPw: string, newPw: string): Promise<void> {
  await request('/api/auth/password', jsonBody('POST', { old: oldPw, new: newPw }))
}

export async function getUsers(): Promise<UserFull[]> {
  return (await (await request('/api/users')).json()).users
}

export async function createUser(u: { username: string; name: string; password: string; role: Role }): Promise<UserFull> {
  return (await request('/api/users', jsonBody('POST', u))).json()
}

export async function updateUser(
  id: number,
  patch: Partial<{ name: string; role: Role; active: boolean; password: string }>,
): Promise<UserFull> {
  return (await request(`/api/users/${id}`, jsonBody('PATCH', patch))).json()
}

// ---------- Printer ----------
export async function getPrinters(): Promise<string[]> {
  return (await (await request('/api/printers')).json()).printers
}

// Jalur print, dipilih usePrinters saat memuat daftar printer:
//   'server' → POST /api/print-x: server membuat ZPL & mengirim ke printer di PC server
//   'agent'  → POST /api/zpl/x (body sama): server hanya membuat ZPL, lalu browser mengirimnya
//              ke print agent di PC ini (printer di PC ini)
export type PrintVia = 'server' | 'agent'
let printVia: PrintVia = 'server'
export const setPrintVia = (v: PrintVia) => {
  printVia = v
}

type PrintBody = { printer: string } & Record<string, unknown>

async function doPrint<T>(path: string, body: PrintBody): Promise<T> {
  if (printVia === 'server') return (await request(path, jsonBody('POST', body))).json()
  const result = await (await request(path.replace('/api/print-', '/api/zpl/'), jsonBody('POST', body))).json()
  await agentPrint(body.printer, result.zpl)
  return result
}

// Kirim request print (path = /api/print-…). Melempar Error berisi pesan yang siap ditampilkan.
export async function sendPrint(path: string, body: PrintBody): Promise<void> {
  await doPrint(path, body)
}

// Label custom dari Designer (gambar dibuat di browser, lib/labelRaster.ts)
export async function printTemplate(body: PrintBody): Promise<{ rows: number }> {
  return doPrint('/api/print-template', body)
}

// Banyak label dari template Designer + data (halaman Print): tiap label = satu gambar + copies
export async function printLabels(body: PrintBody): Promise<{ labels: number; rows: number; bytes: number }> {
  return doPrint('/api/print-labels', body)
}

// ---------- Template desain (database) ----------
export async function getTemplates(): Promise<Template[]> {
  const data = await (await request('/api/templates')).json()
  return data.templates
}

export async function saveTemplate(t: Template): Promise<Template> {
  return (await request(`/api/templates/${encodeURIComponent(t.id)}`, jsonBody('PUT', t))).json()
}

export async function deleteTemplateApi(id: string): Promise<void> {
  await request(`/api/templates/${encodeURIComponent(id)}`, { method: 'DELETE' })
}

// ---------- Database: info, backup/restore, export/import ----------
export type DbInfo = {
  path: string
  sizeBytes: number
  templates: number
  autoBackups: { name: string; sizeBytes: number }[]
}

export async function getDbInfo(): Promise<DbInfo> {
  return (await request('/api/db/info')).json()
}

// Download file backup database (.db). Mengembalikan isi file + nama file dari server.
export async function downloadBackup(): Promise<{ blob: Blob; filename: string }> {
  const res = await request('/api/db/backup')
  const cd = res.headers.get('Content-Disposition') ?? ''
  const filename = /filename="([^"]+)"/.exec(cd)?.[1] ?? 'label-backup.db'
  return { blob: await res.blob(), filename }
}

export async function restoreBackup(file: File): Promise<{ autoBackup: string }> {
  const res = await request('/api/db/restore', {
    method: 'POST',
    headers: { 'Content-Type': 'application/octet-stream' },
    body: file,
  })
  return res.json()
}

export type TemplateExport = { app: string; kind: string; version: number; exportedAt: string; templates: Template[] }

export async function exportTemplates(): Promise<TemplateExport> {
  return (await request('/api/db/export')).json()
}

export async function importTemplates(templates: Template[], mode: 'merge' | 'replace'): Promise<{ count: number; autoBackup: string }> {
  return (await request('/api/db/import', jsonBody('POST', { mode, templates }))).json()
}

// ---------- Data barcode ----------
export type BarcodeQuery = {
  kind: Kind
  category: string
  q?: string
  field?: 'all' | 'model' | 'color' | 'size' | 'barcode' | 'production'
  status?: 'all' | 'problem'
  offset?: number
  limit?: number
}
// isi baris yang dikirim saat tambah/ubah (kolom lain diisi server)
export type BarcodeInput = Pick<DataRow, 'kind' | 'category' | 'production' | 'model' | 'color' | 'size' | 'qty' | 'item' | 'paint' | 'barcode'>

export async function getDataSummary(): Promise<CategoryCount[]> {
  return (await (await request('/api/data/summary')).json()).categories
}

export async function getBarcodes(query: BarcodeQuery, signal?: AbortSignal): Promise<{ total: number; rows: DataRow[] }> {
  const params = new URLSearchParams()
  Object.entries(query).forEach(([k, v]) => v !== undefined && v !== '' && params.set(k, String(v)))
  return (await request(`/api/data/barcodes?${params}`, { signal })).json()
}

export async function createBarcode(row: BarcodeInput): Promise<DataRow> {
  return (await request('/api/data/barcodes', jsonBody('POST', row))).json()
}

export async function updateBarcode(id: number, row: BarcodeInput): Promise<DataRow> {
  return (await request(`/api/data/barcodes/${id}`, jsonBody('PUT', row))).json()
}

export async function deleteBarcode(id: number): Promise<void> {
  await request(`/api/data/barcodes/${id}`, { method: 'DELETE' })
}

// barcode menurut rumus untuk isian yang sedang diketik; missing = kode yang belum terdaftar
export async function getFormula(
  row: Pick<DataRow, 'kind' | 'production' | 'model' | 'color' | 'size' | 'qty'>,
  signal?: AbortSignal,
): Promise<{ barcode: string | null; missing: string[] }> {
  return (await request('/api/data/formula', { ...jsonBody('POST', row), signal })).json()
}

export async function getCodes(): Promise<Codes> {
  return (await request('/api/data/codes')).json()
}

export type CodeKind = 'models' | 'colors'
export type CodeInput = Pick<CodeEntry, 'name' | 'code' | 'longName' | 'brand'>

export async function createCode(kind: CodeKind, c: CodeInput): Promise<CodeEntry> {
  return (await request(`/api/data/codes/${kind}`, jsonBody('POST', c))).json()
}

export async function updateCode(kind: CodeKind, id: number, c: CodeInput): Promise<CodeEntry & { renamedRows: number }> {
  return (await request(`/api/data/codes/${kind}/${id}`, jsonBody('PUT', c))).json()
}

export async function deleteCode(kind: CodeKind, id: number): Promise<void> {
  await request(`/api/data/codes/${kind}/${id}`, { method: 'DELETE' })
}
