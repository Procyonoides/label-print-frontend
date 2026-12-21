// Bagian halaman Pengaturan: akun sendiri (ganti password) & kelola pengguna (admin)
import { useCallback, useEffect, useState } from 'react'
import type { FormEvent } from 'react'
import { changePassword, createUser, getUsers, updateUser } from '../api'
import type { Role, User, UserFull } from '../api'
import type { Notify } from '../lib/useToast'
import { useLive } from '../lib/live'

export function AccountSection({ user, notify }: { user: User; notify: Notify }) {
  const [oldPw, setOldPw] = useState('')
  const [newPw, setNewPw] = useState('')
  const [newPw2, setNewPw2] = useState('')
  const [busy, setBusy] = useState(false)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (newPw !== newPw2) return notify('Ulangi password baru tidak sama', 'error')
    setBusy(true)
    try {
      await changePassword(oldPw, newPw)
      notify('Password berhasil diganti', 'success')
      setOldPw('')
      setNewPw('')
      setNewPw2('')
    } catch (err) {
      notify((err as Error).message, 'error')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section className="panel settings-card">
      <h2>Akun saya</h2>
      <p className="muted small">
        Login sebagai <strong>{user.name}</strong> ({user.username}) · {user.role === 'admin' ? 'Admin' : 'Pengguna'}
      </p>
      <form className="setting-row" onSubmit={submit}>
        <div className="setting-label">Ganti password</div>
        <div className="db-buttons">
          <input type="password" placeholder="Password lama" autoComplete="current-password" value={oldPw} onChange={(e) => setOldPw(e.target.value)} />
          <input type="password" placeholder="Password baru" autoComplete="new-password" value={newPw} onChange={(e) => setNewPw(e.target.value)} />
          <input type="password" placeholder="Ulangi password baru" autoComplete="new-password" value={newPw2} onChange={(e) => setNewPw2(e.target.value)} />
          <button className="btn-primary" disabled={busy || !oldPw || !newPw || !newPw2}>
            Simpan
          </button>
        </div>
      </form>
    </section>
  )
}

export function UsersSection({ user, notify }: { user: User; notify: Notify }) {
  const [users, setUsers] = useState<UserFull[]>([])
  const [busy, setBusy] = useState(false)
  const [showAdd, setShowAdd] = useState(false)
  const live = useLive()
  const onlineIds = new Set(live.presence.map((p) => p.userId))

  const refresh = useCallback(() => {
    getUsers()
      .then(setUsers)
      .catch((e: Error) => notify(e.message, 'error'))
  }, [notify])
  useEffect(refresh, [refresh])

  // true = berhasil (dipakai dialog tambah: tutup hanya kalau berhasil)
  const run = async (action: () => Promise<unknown>, ok: string) => {
    setBusy(true)
    try {
      await action()
      notify(ok, 'success')
      return true
    } catch (e) {
      notify((e as Error).message, 'error')
      return false
    } finally {
      setBusy(false)
      refresh()
    }
  }

  const resetPassword = (u: UserFull) => {
    const pw = prompt(`Password baru untuk ${u.name} (${u.username}):`)
    if (!pw) return
    run(() => updateUser(u.id, { password: pw }), `Password ${u.name} direset. Dia harus login ulang.`)
  }

  const rename = (u: UserFull) => {
    const name = prompt('Nama tampilan:', u.name)
    if (!name || name === u.name) return
    run(() => updateUser(u.id, { name }), 'Nama diubah')
  }

  return (
    // users-card: setinggi panel; tabel mengisi sisa ruang (scroll sendiri). Tambah pengguna = tombol di judul → dialog
    <section className="panel settings-card users-card">
      <div className="users-head">
        <h2>Pengguna</h2>
        <button className="btn-primary users-add-btn" disabled={busy} onClick={() => setShowAdd(true)}>
          + Tambah pengguna
        </button>
      </div>
      <p className="muted small">
        Admin: semua fitur. Pengguna: print, import Excel data barcode, buat & edit template (tidak bisa hapus
        template, backup/restore database, ambil alih kunci, atau kelola pengguna). Login berakhir sendiri kalau tidak
        ada aktivitas atau browser ditutup.
      </p>

      <div className="table-wrap users-table">
        <table className="grid">
          <thead>
            <tr>
              <th>Nama</th>
              <th>Username</th>
              <th>Peran</th>
              <th>Status</th>
              <th className="col-actions"></th>
            </tr>
          </thead>
          <tbody>
            {users.map((u) => (
              <tr key={u.id} className={u.active ? '' : 'inactive'}>
                <td>
                  <span className={`dot ${onlineIds.has(u.id) ? 'ok' : ''}`} title={onlineIds.has(u.id) ? 'Online' : 'Offline'} /> {u.name}
                  {u.id === user.id && <span className="muted small"> (kamu)</span>}
                </td>
                <td className="mono">{u.username}</td>
                <td>
                  <select
                    value={u.role}
                    disabled={busy || u.id === user.id}
                    title={u.id === user.id ? 'Tidak bisa mengubah peran sendiri' : ''}
                    onChange={(e) => run(() => updateUser(u.id, { role: e.target.value as Role }), `Peran ${u.name} diubah`)}
                  >
                    <option value="user">Pengguna</option>
                    <option value="admin">Admin</option>
                  </select>
                </td>
                <td>
                  <span className={`badge ${u.active ? 'ok' : 'bad'}`}>{u.active ? 'AKTIF' : 'NONAKTIF'}</span>
                </td>
                <td className="col-actions">
                  <button disabled={busy} onClick={() => rename(u)} title="Ubah nama">✎</button>
                  <button disabled={busy} onClick={() => resetPassword(u)} title="Reset password">🔑</button>
                  {u.id !== user.id && (
                    <button
                      disabled={busy}
                      onClick={() => run(() => updateUser(u.id, { active: !u.active }), u.active ? `${u.name} dinonaktifkan` : `${u.name} diaktifkan`)}
                      title={u.active ? 'Nonaktifkan (tidak bisa login)' : 'Aktifkan lagi'}
                    >
                      {u.active ? '⛔' : '✓'}
                    </button>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {showAdd && (
        <AddUserDialog
          busy={busy}
          onClose={() => setShowAdd(false)}
          onAdd={async (form) => {
            if (await run(() => createUser(form), `Pengguna ${form.name} ditambahkan`)) setShowAdd(false)
          }}
        />
      )}
    </section>
  )
}

type NewUser = { username: string; name: string; password: string; role: Role }

// Dialog tambah pengguna: Enter = simpan, Esc / klik di luar = batal. Gagal (mis. username sudah dipakai) → tetap terbuka
function AddUserDialog({ busy, onClose, onAdd }: { busy: boolean; onClose: () => void; onAdd: (f: NewUser) => void }) {
  const [form, setForm] = useState<NewUser>({ username: '', name: '', password: '', role: 'user' })
  const ready = !!form.name.trim() && !!form.username.trim() && !!form.password

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !busy && onClose()
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [busy, onClose])

  const submit = (e: FormEvent) => {
    e.preventDefault()
    if (ready && !busy) onAdd({ ...form, name: form.name.trim(), username: form.username.trim() })
  }

  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && !busy && onClose()}>
      <form className="modal modal-sm" role="dialog" aria-label="Tambah pengguna" onSubmit={submit}>
        <div className="modal-title">+ Tambah pengguna</div>
        <div className="form-grid">
          <label htmlFor="nu-name">Nama</label>
          <input id="nu-name" autoFocus placeholder="misal Umam" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <label htmlFor="nu-username">Username</label>
          <input
            id="nu-username"
            placeholder="untuk login, huruf kecil"
            autoComplete="off"
            value={form.username}
            onChange={(e) => setForm({ ...form, username: e.target.value.toLowerCase() })}
          />
          <label htmlFor="nu-password">Password</label>
          <input id="nu-password" type="password" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          <label htmlFor="nu-role">Peran</label>
          <select id="nu-role" value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
            <option value="user">Pengguna</option>
            <option value="admin">Admin</option>
          </select>
        </div>
        <div className="modal-actions">
          <button type="submit" className="btn-primary" disabled={busy || !ready}>
            Simpan
          </button>
          <button type="button" onClick={onClose} disabled={busy}>
            Batal
          </button>
        </div>
      </form>
    </div>
  )
}
