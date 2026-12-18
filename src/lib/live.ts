// Koneksi live (WebSocket) ke server: siapa yang online, siapa mengedit template apa,
// dan kabar perubahan dari PC lain. Satu koneksi per tab, dipakai semua halaman.
import { useSyncExternalStore } from 'react'
import { API_URL, setConnId } from '../api'

export type Presence = {
  connId: string
  userId: number
  name: string
  role: string
  page: string
  editing: string | null // id template yang sedang dikunci
  editingName: string | null
}
export type LockInfo = { connId: string; userId: number; name: string; since: number }
export type LiveState = {
  connected: boolean
  connId: string
  presence: Presence[]
  locks: Record<string, LockInfo>
}
// pesan dari server (lihat api_live.py di backend)
export type LiveMessage = { type: string; [key: string]: unknown }

const EMPTY: LiveState = { connected: false, connId: '', presence: [], locks: {} }

class LiveClient {
  private ws: WebSocket | null = null
  private token = ''
  private stopped = true
  private retry = 0
  private retryTimer: number | undefined
  private state: LiveState = EMPTY
  private stateSubs = new Set<() => void>()
  private msgSubs = new Set<(m: LiveMessage) => void>()
  private page = ''
  private wantLock: { templateId: string; name: string } | null = null // diminta ulang setelah sambung ulang

  start(token: string) {
    this.stop()
    this.token = token
    this.stopped = false
    this.open()
  }

  stop() {
    this.stopped = true
    window.clearTimeout(this.retryTimer)
    const ws = this.ws
    this.ws = null
    ws?.close()
    this.wantLock = null
    setConnId('')
    this.setState(EMPTY)
  }

  private open() {
    const url = `${API_URL.replace(/^http/, 'ws')}/ws?token=${encodeURIComponent(this.token)}`
    const ws = new WebSocket(url)
    this.ws = ws
    ws.onmessage = (e) => {
      const m = JSON.parse(e.data) as LiveMessage
      if (m.type === 'hello') {
        this.retry = 0
        setConnId(m.connId as string)
        this.setState({ ...this.state, connected: true, connId: m.connId as string })
        if (this.page) this.send({ type: 'page', page: this.page })
        if (this.wantLock) this.send({ type: 'lock', ...this.wantLock })
      } else if (m.type === 'state') {
        this.setState({ ...this.state, presence: m.presence as Presence[], locks: m.locks as Record<string, LockInfo> })
      } else if (m.type === 'kicked') {
        this.stopped = true // sesi berakhir → jangan sambung ulang
      }
      this.msgSubs.forEach((fn) => fn(m))
    }
    ws.onclose = (e) => {
      if (this.ws !== ws) return // koneksi lama yang memang ditutup
      this.ws = null
      setConnId('')
      this.setState({ ...EMPTY })
      if (e.code === 4401) this.stopped = true
      if (this.stopped) return
      // putus (server restart / jaringan) → coba lagi: 1, 2, 4, 8, 10, 10 … detik
      const delay = Math.min(1000 * 2 ** this.retry, 10000)
      this.retry++
      this.retryTimer = window.setTimeout(() => this.open(), delay)
    }
  }

  send(msg: object) {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg))
  }

  setPage(page: string) {
    this.page = page
    this.send({ type: 'page', page })
  }

  // minta kunci template (mulai mengedit). take = admin ambil alih dari orang lain.
  lock(templateId: string, name: string, take = false) {
    this.wantLock = { templateId, name }
    this.send({ type: take ? 'take' : 'lock', templateId, name })
  }

  unlock() {
    this.wantLock = null
    this.send({ type: 'unlock' })
  }

  // ---- untuk React ----
  private setState(s: LiveState) {
    this.state = s
    this.stateSubs.forEach((fn) => fn())
  }
  subscribe = (fn: () => void) => {
    this.stateSubs.add(fn)
    return () => this.stateSubs.delete(fn)
  }
  getSnapshot = () => this.state
  onMessage(fn: (m: LiveMessage) => void) {
    this.msgSubs.add(fn)
    return () => {
      this.msgSubs.delete(fn)
    }
  }
}

export const live = new LiveClient()

// Hook: komponen ikut render ulang saat status live berubah
export function useLive(): LiveState {
  return useSyncExternalStore(live.subscribe, live.getSnapshot)
}

// ---- Tugas sebelum logout (misal Designer menyimpan perubahan terakhir) ----
const beforeLogoutHooks = new Set<() => Promise<void>>()
export function onBeforeLogout(fn: () => Promise<void>) {
  beforeLogoutHooks.add(fn)
  return () => {
    beforeLogoutHooks.delete(fn)
  }
}
export async function runBeforeLogout() {
  await Promise.all([...beforeLogoutHooks].map((fn) => fn().catch(() => {})))
}
