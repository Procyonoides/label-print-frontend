import { useState } from 'react'
import { useLive } from '../lib/live'

const PAGE_NAMES: Record<string, string> = { print: 'Print', data: 'Data', designer: 'Designer', settings: 'Pengaturan' }

// Tombol "N online" di topbar + popup daftar siapa online & sedang di halaman/template apa (lewat WebSocket live).
export default function OnlineButton() {
  const liveState = useLive()
  const [open, setOpen] = useState(false)
  const online = liveState.presence

  return (
    <div className="online-wrap">
      <button
        className={`online-btn ${liveState.connected ? '' : 'off'}`}
        onClick={() => setOpen((v) => !v)}
        title={liveState.connected ? 'Siapa saja yang sedang online' : 'Status live terputus, mencoba menyambung lagi…'}
      >
        <span className={`dot ${liveState.connected ? 'ok' : 'bad'}`} />
        {liveState.connected ? `${online.length} online` : 'Offline'}
      </button>
      {open && (
        <div className="online-pop panel" onMouseLeave={() => setOpen(false)}>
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
                <div className="muted small">{p.editingName ? `✎ mengedit ${p.editingName}` : PAGE_NAMES[p.page] ?? '—'}</div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}
