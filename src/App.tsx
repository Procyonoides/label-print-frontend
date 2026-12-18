import { useCallback, useEffect, useRef, useState } from 'react'
import './App.css'
import { clearToken, getAuthStatus, getHealth, getMe, getPrinters, getToken, logout, ping, sendPrint, setUnauthorizedHandler } from './api'
import type { User } from './api'
import { live, runBeforeLogout, useLive } from './lib/live'
import LoginPage from './pages/LoginPage'
import PrintPage from './pages/PrintPage'
import DataPage from './pages/DataPage'
import DesignerPage from './pages/DesignerPage'
import SettingsPage from './pages/SettingsPage'
import type { Theme } from './lib/theme'
import { applyTheme, loadTheme, saveTheme } from './lib/theme'

export type ToastKind = 'success' | 'error' | 'info'
export type Notify = (text: string, kind?: ToastKind) => void

type Page = 'print' | 'data' | 'designer' | 'settings'

type AuthState =
  | { status: 'checking' } // menunggu backend
  | { status: 'setup' } // belum ada pengguna → buat admin
  | { status: 'login'; message?: string }
  | { status: 'ready'; user: User }

type LogoutReason = 'manual' | 'idle' | 'expired' | 'account-changed'
const LOGOUT_MESSAGES: Record<LogoutReason, string> = {
  manual: '',
  idle: 'Kamu otomatis logout karena tidak ada aktivitas.',
  expired: 'Sesi login sudah berakhir, silakan login lagi.',
  'account-changed': 'Akun kamu diubah admin (password/peran/status). Silakan login lagi.',
}
const IDLE_WARN_SECONDS = 60 // peringatan muncul sekian detik sebelum logout otomatis
const PING_EVERY_MS = 60_000 // kabari server bahwa pengguna masih aktif

const PAGE_NAMES: Record<string, string> = { print: 'Print', data: 'Data', designer: 'Designer', settings: 'Pengaturan' }

const PAGES: { id: Page; label: string; icon: string; desc: string }[] = [
  { id: 'print', label: 'Print', icon: '🖨', desc: 'Pilih data, atur copies, lalu cetak label QC PASS' },
  { id: 'data', label: 'Data', icon: '▦', desc: 'Kelola data label, kode model, dan kode warna' },
  { id: 'designer', label: 'Designer', icon: '✎', desc: 'Buat & simpan label custom (INF, CH, dll)' },
  { id: 'settings', label: 'Pengaturan', icon: '⚙', desc: 'Tema warna, database & backup, info' },
]

function App() {
  const [auth, setAuth] = useState<AuthState>({ status: 'checking' })
  const [idleMinutes, setIdleMinutes] = useState(15)
  const [idleLeft, setIdleLeft] = useState<number | null>(null) // detik menuju logout otomatis (saat peringatan)
  const [showOnline, setShowOnline] = useState(false)
  const loggingOut = useRef(false)
  const liveState = useLive()
  const user = auth.status === 'ready' ? auth.user : null

  // Halaman awal: dari alamat (#print / #data / #designer), kalau tidak ada pakai yang terakhir dibuka
  const [page, setPage] = useState<Page>(() => {
    const valid = (p: string | null) => PAGES.some((x) => x.id === p)
    const fromHash = window.location.hash.slice(1)
    const saved = localStorage.getItem('page')
    return (valid(fromHash) ? fromHash : valid(saved) ? saved : 'print') as Page
  })
  const [printers, setPrinters] = useState<string[]>([])
  const [printer, setPrinter] = useState('')
  const [backendOk, setBackendOk] = useState<boolean | null>(null)
  const [toast, setToast] = useState<{ text: string; kind: ToastKind; id: number } | null>(null)
  const toastTimer = useRef<number | undefined>(undefined)
  const [theme, setTheme] = useState<Theme>(loadTheme)

  // setiap tema berubah: pasang ke halaman & simpan
  useEffect(() => {
    applyTheme(theme)
    saveTheme(theme)
  }, [theme])

  const notify: Notify = useCallback((text, kind = 'info') => {
    window.clearTimeout(toastTimer.current)
    setToast({ text, kind, id: Date.now() })
    toastTimer.current = window.setTimeout(() => setToast(null), kind === 'error' ? 8000 : 4000)
  }, [])

  const loadPrinters = useCallback(() => {
    getPrinters()
      .then((list) => {
        setPrinters(list)
        const saved = localStorage.getItem('printer')
        // Default ke ZT411 (printer label QC). ZD411 jangan dipakai untuk label ini.
        const zt411 = list.find((p) => p.includes('ZT411'))
        setPrinter(saved && list.includes(saved) ? saved : (zt411 ?? list[0] ?? ''))
      })
      .catch(() => setPrinters([]))
  }, [])

  // Cek backend tiap 10 detik; daftar printer dimuat saat backend hidup & sudah login
  const userId = user?.id
  useEffect(() => {
    let alive = true
    let wasOk = false
    const check = async () => {
      const ok = await getHealth()
      if (!alive) return
      setBackendOk(ok)
      if (ok && !wasOk && userId) loadPrinters()
      wasOk = ok
    }
    check()
    const id = window.setInterval(check, 10000)
    return () => {
      alive = false
      window.clearInterval(id)
    }
  }, [loadPrinters, userId])

  // ---- Login ----
  // Saat backend hidup: cek perlu setup admin? token di tab ini masih berlaku?
  const backendUp = backendOk === true
  useEffect(() => {
    if (!backendUp || auth.status !== 'checking') return
    let cancelled = false
    ;(async () => {
      try {
        const st = await getAuthStatus()
        if (cancelled) return
        setIdleMinutes(st.idleMinutes)
        if (st.needsSetup) return setAuth({ status: 'setup' })
        if (getToken()) {
          try {
            const me = await getMe()
            if (!cancelled) setAuth({ status: 'ready', user: me })
            return
          } catch {
            clearToken()
          }
        }
        if (!cancelled) setAuth({ status: 'login' })
      } catch {
        /* backend mati lagi → tetap 'checking', dicoba lagi saat hidup */
      }
    })()
    return () => {
      cancelled = true
    }
  }, [backendUp, auth.status])

  const doLogout = useCallback(async (reason: LogoutReason, detail?: string) => {
    if (loggingOut.current) return
    loggingOut.current = true
    if (reason === 'manual' || reason === 'idle') {
      await runBeforeLogout() // misal Designer simpan perubahan terakhir
      await logout().catch(() => {})
    }
    live.stop()
    clearToken()
    setIdleLeft(null)
    setShowOnline(false)
    setAuth({ status: 'login', message: LOGOUT_MESSAGES[reason] || detail })
    loggingOut.current = false
  }, [])

  // server menolak token (401) → kembali ke login
  useEffect(() => {
    setUnauthorizedHandler(() => doLogout('expired'))
  }, [doLogout])

  // Sudah login: sambungkan live (WebSocket); server bisa menendang (logout di tempat lain, akun diubah, kedaluwarsa)
  useEffect(() => {
    if (!userId) return
    live.start(getToken())
    const off = live.onMessage((m) => {
      if (m.type !== 'kicked') return
      const reason = m.reason === 'account-changed' ? 'account-changed' : 'expired'
      if (m.reason !== 'logout') doLogout(reason)
    })
    return () => {
      off()
      live.stop()
    }
  }, [userId, doLogout])

  useEffect(() => {
    live.setPage(page)
  }, [page, liveState.connected])

  // Logout otomatis kalau tidak ada aktivitas (mouse/keyboard) selama idleMinutes
  useEffect(() => {
    if (!userId) return
    let lastActivity = Date.now()
    let lastPing = Date.now()
    const onActivity = () => {
      lastActivity = Date.now()
    }
    const events = ['pointerdown', 'pointermove', 'keydown', 'wheel', 'touchstart'] as const
    events.forEach((ev) => window.addEventListener(ev, onActivity, { passive: true }))
    const timer = window.setInterval(() => {
      const now = Date.now()
      const left = idleMinutes * 60 - (now - lastActivity) / 1000
      if (left <= 0) {
        doLogout('idle')
        return
      }
      setIdleLeft(left <= IDLE_WARN_SECONDS ? Math.ceil(left) : null)
      // masih aktif → perpanjang sesi di server (maks sekali semenit)
      if (lastActivity > lastPing && now - lastPing > PING_EVERY_MS) {
        lastPing = now
        ping().catch(() => {})
      }
    }, 1000)
    return () => {
      events.forEach((ev) => window.removeEventListener(ev, onActivity))
      window.clearInterval(timer)
    }
  }, [userId, idleMinutes, doLogout])

  const choosePage = (p: Page) => {
    setPage(p)
    localStorage.setItem('page', p)
    window.history.replaceState(null, '', `#${p}`)
  }

  const choosePrinter = (p: string) => {
    setPrinter(p)
    localStorage.setItem('printer', p)
  }

  const handleTestPrint = async () => {
    try {
      await sendPrint('/api/print-test', { printer })
      notify('Print test (KIRI/KANAN) terkirim', 'success')
    } catch (e) {
      notify((e as Error).message, 'error')
    }
  }

  const current = PAGES.find((p) => p.id === page) ?? PAGES[0]

  if (!user) {
    return (
      <>
        <LoginPage
          key={auth.status}
          mode={auth.status === 'setup' ? 'setup' : auth.status === 'login' ? 'login' : 'waiting'}
          message={auth.status === 'login' ? auth.message : undefined}
          onDone={(u) => setAuth({ status: 'ready', user: u })}
        />
        {toast && (
          <div key={toast.id} className={`toast ${toast.kind}`} onClick={() => setToast(null)}>
            {toast.text}
          </div>
        )}
      </>
    )
  }

  const isAdmin = user.role === 'admin'
  const online = liveState.presence

  return (
    <div className="app">
      <nav className="sidebar">
        <div className="brand">
          <div className="brand-logo">▌▌▌</div>
          <div>
            <div className="brand-name">Label Print</div>
            <div className="brand-sub">Zebra ZT411</div>
          </div>
        </div>
        {PAGES.map((p) => (
          <button key={p.id} className={`nav-item ${p.id === page ? 'active' : ''}`} onClick={() => choosePage(p.id)}>
            <span className="nav-icon">{p.icon}</span>
            {p.label}
          </button>
        ))}
        <div className="sidebar-foot">
          <span className={`dot ${backendOk ? 'ok' : backendOk === false ? 'bad' : ''}`} />
          {backendOk === null ? 'Mengecek backend…' : backendOk ? 'Backend tersambung' : 'Backend mati'}
        </div>
      </nav>

      <div className="main">
        <header className="topbar">
          <div>
            <h1>{current.label}</h1>
            <div className="muted small">{current.desc}</div>
          </div>
          <div className="spacer" />
          <label className="printer-select">
            <span>Printer</span>
            <select value={printer} onChange={(e) => choosePrinter(e.target.value)} disabled={printers.length === 0}>
              {printers.length === 0 && <option value="">— tidak ada —</option>}
              {printers.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>
          </label>
          <button onClick={loadPrinters} title="Muat ulang daftar printer" disabled={!backendOk}>
            ⟳
          </button>
          <button onClick={handleTestPrint} disabled={!printer || !backendOk} title="Cetak kotak KIRI/KANAN untuk cek posisi">
            Tes printer
          </button>
          <div className="topbar-sep" />
          <div className="online-wrap">
            <button
              className={`online-btn ${liveState.connected ? '' : 'off'}`}
              onClick={() => setShowOnline((v) => !v)}
              title={liveState.connected ? 'Siapa saja yang sedang online' : 'Status live terputus, mencoba menyambung lagi…'}
            >
              <span className={`dot ${liveState.connected ? 'ok' : 'bad'}`} />
              {liveState.connected ? `${online.length} online` : 'Offline'}
            </button>
            {showOnline && (
              <div className="online-pop panel" onMouseLeave={() => setShowOnline(false)}>
                <div className="panel-title">Sedang online</div>
                {online.length === 0 && <div className="muted small">Tidak tersambung</div>}
                {online.map((p) => (
                  <div key={p.connId} className="online-row">
                    <span className="avatar">{p.name.slice(0, 1).toUpperCase()}</span>
                    <div>
                      <div>
                        <strong>{p.name}</strong>
                        {p.connId === liveState.connId && <span className="muted small"> (kamu)</span>}
                        {p.role === 'admin' && <span className="role-badge">admin</span>}
                      </div>
                      <div className="muted small">
                        {p.editingName ? `✎ mengedit ${p.editingName}` : PAGE_NAMES[p.page] ?? '—'}
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
          <div className="user-chip" title={`Login sebagai ${user.username}`}>
            <span className="avatar">{user.name.slice(0, 1).toUpperCase()}</span>
            <span>
              {user.name}
              {isAdmin && <span className="role-badge">admin</span>}
            </span>
          </div>
          <button onClick={() => doLogout('manual')}>Logout</button>
        </header>

        {idleLeft !== null && (
          <div className="banner warn">
            Tidak ada aktivitas. Logout otomatis dalam <strong>{idleLeft} detik</strong> — gerakkan mouse atau tekan
            tombol apa saja untuk tetap login.
          </div>
        )}

        {backendOk === false && (
          <div className="banner">
            Backend tidak bisa dihubungi. Jalankan di folder <code>label-print-backend</code>:{' '}
            <code>uvicorn main:app --port 3100</code>
          </div>
        )}

        <main className="content">
          {page === 'print' && <PrintPage printer={printer} notify={notify} />}
          {page === 'data' && <DataPage notify={notify} />}
          {page === 'designer' && <DesignerPage printer={printer} notify={notify} user={user} />}
          {page === 'settings' && <SettingsPage theme={theme} setTheme={setTheme} notify={notify} user={user} printer={printer} />}
        </main>
      </div>

      {toast && (
        <div key={toast.id} className={`toast ${toast.kind}`} onClick={() => setToast(null)}>
          {toast.text}
        </div>
      )}
    </div>
  )
}

export default App
