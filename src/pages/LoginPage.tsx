import { useState } from 'react'
import type { FormEvent } from 'react'
import { login, setupAdmin } from '../api'
import type { User } from '../api'

type Props = {
  mode: 'login' | 'setup' | 'waiting' // waiting = backend belum bisa dihubungi
  message?: string // misal "logout otomatis karena tidak ada aktivitas"
  onDone: (user: User) => void
}

export default function LoginPage({ mode, message, onDone }: Props) {
  const [username, setUsername] = useState('')
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [password2, setPassword2] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const setup = mode === 'setup'

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (setup && password !== password2) return setError('Ulangi password tidak sama')
    setBusy(true)
    setError('')
    try {
      onDone(setup ? await setupAdmin(username, name, password) : await login(username, password))
    } catch (err) {
      setError((err as Error).message)
      setPassword('')
      setPassword2('')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="login-screen">
      <form className="panel login-card" onSubmit={submit}>
        <div className="login-brand">
          <div className="brand-logo">▌▌▌</div>
          <div>
            <div className="login-title">Label Print</div>
            <div className="muted small">Zebra ZT411</div>
          </div>
        </div>

        {mode === 'waiting' ? (
          <p className="login-note">
            Menunggu backend… Jalankan di folder <code>label-print-backend</code>: <code>uvicorn main:app --host 0.0.0.0 --port 3100</code>
          </p>
        ) : (
          <>
            <h2>{setup ? 'Buat akun admin pertama' : 'Login'}</h2>
            {setup && (
              <p className="muted small">Belum ada pengguna. Akun ini menjadi admin dan bisa menambah pengguna lain.</p>
            )}
            {message && <div className="login-message">{message}</div>}

            <label className="field">
              <span>Username</span>
              <input autoFocus autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} />
            </label>
            {setup && (
              <label className="field">
                <span>Nama tampilan</span>
                <input value={name} placeholder="misal: Umam" onChange={(e) => setName(e.target.value)} />
              </label>
            )}
            <label className="field">
              <span>Password</span>
              <input
                type="password"
                autoComplete={setup ? 'new-password' : 'current-password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </label>
            {setup && (
              <label className="field">
                <span>Ulangi password</span>
                <input type="password" autoComplete="new-password" value={password2} onChange={(e) => setPassword2(e.target.value)} />
              </label>
            )}

            {error && <div className="login-error">{error}</div>}
            <button className="btn-primary login-btn" disabled={busy || !username || !password || (setup && !name)}>
              {busy ? 'Memproses…' : setup ? 'Buat admin & masuk' : 'Masuk'}
            </button>
            {!setup && <p className="muted small login-hint">Lupa password? Minta admin untuk reset.</p>}
          </>
        )}
      </form>
    </div>
  )
}
