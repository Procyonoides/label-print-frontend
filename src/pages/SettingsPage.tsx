import { useCallback, useEffect, useRef, useState } from 'react'
import type { ChangeEvent } from 'react'
import type { Theme } from '../lib/theme'
import { DEFAULT_THEME, PRESET_COLORS } from '../lib/theme'
import { AGENT_DOWNLOAD_URL, API_URL, downloadBackup, exportTemplates, getAgentLatest, getDbInfo, importTemplates, restoreBackup, sendPrint } from '../api'
import type { DbInfo, User } from '../api'
import { AccountSection, UsersSection } from './UsersSection'
import type { Notify } from '../lib/useToast'
import type { Template } from '../types'
import { LABEL_H_MM, LABEL_W_MM } from '../lib/labelRaster'
import { usePrinterSettings } from '../lib/printSettings'
import { agentHealth, isOlderVersion } from '../lib/agent'
import type { AgentInfo } from '../lib/agent'

type Props = {
  theme: Theme
  setTheme: (t: Theme) => void
  notify: Notify
  user: User
  printer: string
}

// simpan Blob sebagai file download di browser
function saveFile(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

const formatSize = (b: number) => (b < 1024 * 1024 ? `${(b / 1024).toFixed(0)} KB` : `${(b / 1024 / 1024).toFixed(1)} MB`)
const today = () => new Date().toISOString().slice(0, 10).replaceAll('-', '')

// cek isi file JSON export: harus berisi daftar template
function parseExport(text: string): Template[] {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    throw new Error('File bukan JSON yang valid')
  }
  const list = (data as { templates?: unknown })?.templates
  if (!Array.isArray(list) || list.length === 0) throw new Error('File tidak berisi template (bukan hasil Export dari aplikasi ini?)')
  const ok = list.every(
    (t) => t && typeof t.id === 'string' && typeof t.name === 'string' && typeof t.widthMm === 'number' && Array.isArray(t.elements),
  )
  if (!ok) throw new Error('Format template di file tidak dikenali')
  return list as Template[]
}

function DatabaseSection({ notify }: { notify: Notify }) {
  const [info, setInfo] = useState<DbInfo | null>(null)
  const [infoError, setInfoError] = useState('')
  const [busy, setBusy] = useState(false)
  const [importMode, setImportMode] = useState<'merge' | 'replace'>('merge')
  const restoreInput = useRef<HTMLInputElement>(null)
  const importInput = useRef<HTMLInputElement>(null)

  const refresh = useCallback(() => {
    getDbInfo()
      .then((i) => {
        setInfo(i)
        setInfoError('')
      })
      .catch((e: Error) => setInfoError(e.message))
  }, [])
  useEffect(refresh, [refresh])

  // jalankan aksi: tombol dikunci selama proses, error → toast
  const run = async (action: () => Promise<void>) => {
    setBusy(true)
    try {
      await action()
    } catch (e) {
      notify((e as Error).message, 'error')
    } finally {
      setBusy(false)
      refresh()
    }
  }

  const doBackup = () =>
    run(async () => {
      const { blob, filename } = await downloadBackup()
      saveFile(blob, filename)
      notify(`Backup diunduh: ${filename}`, 'success')
    })

  const doExport = () =>
    run(async () => {
      const data = await exportTemplates()
      saveFile(new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' }), `label-template-${today()}.json`)
      notify(`${data.templates.length} template diexport`, 'success')
    })

  const onRestoreFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = '' // supaya file yang sama bisa dipilih lagi
    if (!file) return
    const msg =
      `Restore dari "${file.name}"?\n\nSELURUH isi database sekarang akan DIGANTI dengan isi file ini ` +
      `(berlaku untuk semua PC). Isi sekarang disimpan dulu sebagai backup otomatis di server.`
    if (!confirm(msg)) return
    run(async () => {
      const r = await restoreBackup(file)
      notify(`Database dipulihkan. Isi sebelumnya disimpan sebagai ${r.autoBackup}`, 'success')
    })
  }

  const onImportFile = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    run(async () => {
      const list = parseExport(await file.text())
      const msg =
        importMode === 'replace'
          ? `Import ${list.length} template dan HAPUS semua template lain yang ada sekarang?`
          : `Import ${list.length} template? Template dengan id sama akan ditimpa, yang lain tetap ada.`
      if (!confirm(msg)) return
      const r = await importTemplates(list, importMode)
      notify(`${r.count} template diimport`, 'success')
    })
  }

  return (
    <section className="panel settings-card">
      <h2>Database</h2>
      <p className="muted small">
        Template desain tersimpan di database server (dipakai bersama semua PC). Backup berisi seluruh database;
        Export hanya berisi template desain.
      </p>

      <div className="setting-row">
        <div className="setting-label">Status</div>
        {info ? (
          <div className="db-info">
            <span>
              <strong>{info.templates}</strong> template · {formatSize(info.sizeBytes)}
            </span>
            <code className="small" title="Lokasi file database di server">{info.path}</code>
          </div>
        ) : (
          <span className={infoError ? 'db-error' : 'muted'}>{infoError || 'Memuat…'}</span>
        )}
      </div>

      <div className="setting-row">
        <div className="setting-label">Backup</div>
        <div className="db-actions">
          <div className="db-buttons">
            <button className="btn-primary" disabled={busy || !info} onClick={doBackup}>⤓ Download backup (.db)</button>
            <button disabled={busy || !info} onClick={() => restoreInput.current?.click()}>⤒ Restore dari backup…</button>
            <input ref={restoreInput} type="file" accept=".db,.sqlite,.sqlite3" hidden onChange={onRestoreFile} />
          </div>
          <p className="muted small">
            Restore mengganti <strong>seluruh</strong> database. Sebelum restore/import, server otomatis menyimpan salinan isi
            lama ({info ? info.autoBackups.length : 0} tersimpan, maks 20) di folder <code>data/backups</code>.
          </p>
        </div>
      </div>

      <div className="setting-row">
        <div className="setting-label">Template</div>
        <div className="db-actions">
          <div className="db-buttons">
            <button disabled={busy || !info} onClick={doExport}>⤓ Export template (.json)</button>
            <button disabled={busy || !info} onClick={() => importInput.current?.click()}>⤒ Import template…</button>
            <input ref={importInput} type="file" accept=".json,application/json" hidden onChange={onImportFile} />
            <div className="seg">
              <button className={importMode === 'merge' ? 'active' : ''} onClick={() => setImportMode('merge')} title="Tambahkan ke template yang ada">
                Gabung
              </button>
              <button className={importMode === 'replace' ? 'active' : ''} onClick={() => setImportMode('replace')} title="Hapus semua template lalu isi dari file">
                Ganti semua
              </button>
            </div>
          </div>
          <p className="muted small">Cocok untuk memindahkan desain ke server/PC lain atau berbagi desain tertentu.</p>
        </div>
      </div>
    </section>
  )
}

type TabId = 'appearance' | 'account' | 'users' | 'database' | 'info'
const TABS: { id: TabId; label: string; icon: string; adminOnly?: boolean }[] = [
  { id: 'appearance', label: 'Tampilan', icon: '🎨' },
  { id: 'account', label: 'Akun saya', icon: '👤' },
  { id: 'users', label: 'Pengguna', icon: '👥', adminOnly: true },
  { id: 'database', label: 'Database', icon: '🗄', adminOnly: true },
  { id: 'info', label: 'Info', icon: 'ℹ' },
]
const TAB_KEY = 'settings-tab' // tab terakhir yang dibuka, diingat per komputer

export default function SettingsPage({ theme, setTheme, notify, user, printer }: Props) {
  const tabs = TABS.filter((t) => !t.adminOnly || user.role === 'admin')
  const [tab, setTabState] = useState<TabId>(() => {
    const saved = localStorage.getItem(TAB_KEY)
    return tabs.find((t) => t.id === saved)?.id ?? 'appearance'
  })
  const setTab = (id: TabId) => {
    setTabState(id)
    localStorage.setItem(TAB_KEY, id)
  }

  return (
    <div className="settings-page">
      <nav className="settings-tabs panel">
        {tabs.map((t) => (
          <button key={t.id} className={`settings-tab ${tab === t.id ? 'active' : ''}`} onClick={() => setTab(t.id)}>
            <span className="settings-tab-icon">{t.icon}</span>
            {t.label}
          </button>
        ))}
      </nav>
      <div className="settings-content">
        {tab === 'appearance' && <AppearanceSection theme={theme} setTheme={setTheme} />}
        {tab === 'account' && <AccountSection user={user} notify={notify} />}
        {tab === 'users' && <UsersSection user={user} notify={notify} />}
        {tab === 'database' && <DatabaseSection notify={notify} />}
        {tab === 'info' && <InfoSection printer={printer} notify={notify} />}
      </div>
    </div>
  )
}

function AppearanceSection({ theme, setTheme }: { theme: Theme; setTheme: (t: Theme) => void }) {
  const isPreset = PRESET_COLORS.some((c) => c.value === theme.primary)
  return (
    <section className="panel settings-card">
      <h2>Tampilan</h2>
      <p className="muted small">Tersimpan di browser komputer ini, jadi tiap PC bisa punya tema sendiri.</p>

      <div className="setting-row">
        <div className="setting-label">Mode</div>
        <div className="seg mode-seg">
          <button className={theme.mode === 'light' ? 'active' : ''} onClick={() => setTheme({ ...theme, mode: 'light' })}>
            ☀ Terang
          </button>
          <button className={theme.mode === 'dark' ? 'active' : ''} onClick={() => setTheme({ ...theme, mode: 'dark' })}>
            ☾ Gelap
          </button>
        </div>
      </div>

      <div className="setting-row">
        <div className="setting-label">Warna utama</div>
        <div className="swatches">
          {PRESET_COLORS.map((c) => (
            <button
              key={c.value}
              className={`swatch ${theme.primary === c.value ? 'active' : ''}`}
              style={{ background: c.value }}
              title={c.name}
              aria-label={c.name}
              onClick={() => setTheme({ ...theme, primary: c.value })}
            />
          ))}
          <label className={`swatch custom ${!isPreset ? 'active' : ''}`} title="Pilih warna sendiri" style={!isPreset ? { background: theme.primary } : undefined}>
            <input type="color" value={theme.primary} onChange={(e) => setTheme({ ...theme, primary: e.target.value })} />
            {isPreset && '+'}
          </label>
        </div>
      </div>

      <div className="setting-row">
        <div className="setting-label">Contoh</div>
        <div className="theme-sample">
          <button className="btn-primary">Tombol utama</button>
          <button>Tombol biasa</button>
          <span className="badge ok">BENAR</span>
          <span className="badge bad">SALAH</span>
          <input placeholder="Kolom isian" />
        </div>
      </div>

      <div className="setting-row">
        <div className="setting-label" />
        <button onClick={() => setTheme(DEFAULT_THEME)}>Kembalikan ke default</button>
      </div>
    </section>
  )
}

function InfoSection({ printer, notify }: { printer: string; notify: Notify }) {
  const [settings] = usePrinterSettings(printer) // metode cetak sama dengan halaman Print
  const [sending, setSending] = useState(false)
  const printRuler = async () => {
    if (!printer) return notify('Pilih printer dulu di bagian atas', 'error')
    setSending(true)
    try {
      await sendPrint('/api/print-ruler', { printer, method: settings.method })
      notify('Tes penggaris terkirim (1 baris kertas)', 'success')
    } catch (e) {
      notify((e as Error).message, 'error')
    } finally {
      setSending(false)
    }
  }
  return (
    <>
    <section className="panel settings-card">
      <h2>Info</h2>
      <div className="setting-row">
        <div className="setting-label">Alamat backend</div>
        <code>{API_URL}</code>
      </div>
      <div className="setting-row">
        <div className="setting-label">Printer label</div>
        <span>
          Zebra ZT411 203 dpi · label {LABEL_W_MM} × {LABEL_H_MM} mm · 2 kolom per baris
        </span>
      </div>
    </section>

    <AgentCard />

    {/* tes cetak penggaris: ukur posisi label di kertas untuk kalibrasi (COL_X / LABEL_TOP di backend) */}
    <section className="panel settings-card ruler-card">
      <h2>Kalibrasi posisi label</h2>
      <p className="muted small">
        Mencetak 1 baris kertas berisi penggaris dalam mm. Garis yang jatuh di celah antar label tidak tercetak,
        jadi tepi label kelihatan dari garis pertama &amp; terakhir yang tercetak.
      </p>
      <ol className="small ruler-steps">
        <li>
          <strong>Penggaris tegak</strong> (di tengah tiap label): angka di <strong>tepi atas</strong> dan{' '}
          <strong>tepi bawah</strong> label.
        </li>
        <li>
          <strong>Penggaris datar</strong> (melintang): angka di <strong>tepi kiri</strong> dan{' '}
          <strong>tepi kanan</strong> label kiri &amp; label kanan.
        </li>
        <li>Foto hasilnya dari dekat (tegak lurus), lalu kirim ke Claude bersama angka-angka tadi.</li>
      </ol>
      <p className="muted small">
        Perkiraan sekarang: label setinggi {LABEL_H_MM} mm mulai di 1 mm (tegak); label kiri 0,75–50,75 mm, label kanan
        53,5–103,5 mm (datar).
      </p>
      <button className="btn-primary" onClick={printRuler} disabled={sending || !printer}>
        {sending ? 'Mengirim…' : '📏  Cetak penggaris'}
      </button>
      <span className="muted small ruler-printer">{printer || 'Belum pilih printer'}</span>
    </section>
    </>
  )
}

// Print agent di PC ini: versi, versi terbaru di server, download (pasang & update = double-click file-nya)
function AgentCard() {
  const [agent, setAgent] = useState<AgentInfo | null | undefined>(undefined) // undefined = sedang dicek
  const [latest, setLatest] = useState<string | null | undefined>(undefined)
  useEffect(() => {
    let alive = true
    agentHealth().then((a) => alive && setAgent(a))
    getAgentLatest().then((v) => alive && setLatest(v))
    return () => {
      alive = false
    }
  }, [])
  const outdated = !!agent && !!latest && isOlderVersion(agent.version, latest)
  return (
    <section className="panel settings-card agent-card">
      <h2>Print agent</h2>
      <p className="muted small">
        Program kecil di PC yang tersambung printer Zebra, supaya print dari PC itu dikirim ke printernya sendiri (bukan
        lewat PC server).
      </p>
      <div className="setting-row">
        <div className="setting-label">Di PC ini</div>
        <span className="agent-here">
          {agent === undefined
            ? 'Mengecek…'
            : agent
              ? `Versi ${agent.version} · ${agent.computer}`
              : 'Tidak ada agent (print lewat server)'}
          {outdated && <span className="badge warn"> perlu update</span>}
        </span>
      </div>
      <div className="setting-row">
        <div className="setting-label">Terbaru di server</div>
        <span className="agent-latest">{latest === undefined ? '…' : (latest ?? 'belum di-build (.\\build_agent.ps1)')}</span>
      </div>
      {latest && (
        <>
          <a className={`btn-link ${outdated || !agent ? 'btn-primary' : ''}`} href={AGENT_DOWNLOAD_URL} download>
            ⬇ Download LabelPrintAgent.exe ({latest})
          </a>
          <ol className="small agent-steps">
            <li>Download di PC yang tersambung printer Zebra.</li>
            <li>
              Browser biasanya memperingatkan (file .exe lewat jaringan tanpa HTTPS): pilih <em>Keep</em> / <em>Simpan</em>.
              Lalu double-click file-nya; kalau muncul layar biru Windows, klik <em>More info → Run anyway</em>.
            </li>
            <li>
              Selesai: agent lama otomatis dihentikan &amp; diganti, dan jalan sendiri setiap Windows nyala. Lalu klik ⟳ di
              sebelah printer.
            </li>
          </ol>
          <p className="muted small">
            Browser menolak download? Salin LabelPrintAgent.exe lewat flashdisk / folder sharing lalu double-click, hasilnya
            sama.
          </p>
        </>
      )}
    </section>
  )
}
