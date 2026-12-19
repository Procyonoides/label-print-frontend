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
  const [form, setForm] = useState({ username: '', name: '', password: '', role: 'user' as Role })
  const [busy, setBusy] = useState(false)
  const live = useLive()
  const onlineIds = new Set(live.presence.map((p) => p.userId))

  const refresh = useCallback(() => {
    getUsers()
      .then(setUsers)
      .catch((e: Error) => notify(e.message, 'error'))
  }, [notify])
  useEffect(refresh, [refresh])

  const run = async (action: () => Promise<unknown>, ok: string) => {
    setBusy(true)
    try {
      await action()
      notify(ok, 'success')
    } catch (e) {
      notify((e as Error).message, 'error')
    } finally {
      setBusy(false)
      refresh()
    }
  }

  const add = (e: FormEvent) => {
    e.preventDefault()
    run(async () => {
      await createUser(form)
      setForm({ username: '', name: '', password: '', role: 'user' })
    }, `Pengguna ${form.name} ditambahkan`)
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
    <section className="panel settings-card">
      <h2>Pengguna</h2>
      <p className="muted small">
        Admin: semua fitur. Pengguna: print, tambah/edit/hapus data & kode model/warna, buat & edit template (tidak
        bisa hapus template, backup/restore/import, ambil alih kunci, atau kelola pengguna). Login berakhir sendiri
        kalau tidak ada aktivitas atau browser ditutup.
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

      <form className="setting-row" onSubmit={add}>
        <div className="setting-label">Tambah pengguna</div>
        <div className="db-buttons">
          <input placeholder="Nama (misal Umam)" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <input placeholder="Username" className="w-md" value={form.username} onChange={(e) => setForm({ ...form, username: e.target.value.toLowerCase() })} />
          <input type="password" placeholder="Password" className="w-md" autoComplete="new-password" value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} />
          <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })}>
            <option value="user">Pengguna</option>
            <option value="admin">Admin</option>
          </select>
          <button className="btn-primary" disabled={busy || !form.name || !form.username || !form.password}>
            + Tambah
          </button>
        </div>
      </form>
    </section>
  )
}
