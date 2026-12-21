import { AGENT_DOWNLOAD_URL, sendPrint } from '../api'
import { isOlderVersion } from '../lib/agent'
import type { Notify } from '../lib/useToast'
import type { PrintRoute } from '../lib/usePrinters'

type Props = {
  printers: string[]
  printer: string
  route: PrintRoute
  agentLatest: string | null
  onChange: (p: string) => void
  onReload: () => void
  backendOk: boolean | null
  notify: Notify
}

// Pilihan printer di topbar: dropdown + muat ulang daftar + tes printer (kotak KIRI/KANAN).
// Di bawah tulisan "Printer": lewat print agent di PC ini, atau lewat server.
export default function PrinterSelect({ printers, printer, route, agentLatest, onChange, onReload, backendOk, notify }: Props) {
  // agent di PC ini lebih lama dari versi di server → tautan download (double-click = update sendiri)
  const outdated = route.via === 'agent' && !!agentLatest && isOlderVersion(route.version, agentLatest)
  const handleTestPrint = async () => {
    try {
      await sendPrint('/api/print-test', { printer })
      notify('Print test (KIRI/KANAN) terkirim', 'success')
    } catch (e) {
      notify((e as Error).message, 'error')
    }
  }

  return (
    <>
      <label className="printer-select">
        <span
          className="printer-label"
          title={
            route.via === 'agent'
              ? `Printer di PC ini (${route.computer}), dikirim lewat print agent ${route.version}`
              : 'Printer di PC server. Jalankan print agent di PC ini untuk memakai printer PC ini, lalu klik ⟳.'
          }
        >
          Printer
          <small className={`printer-route ${route.via}`}>
            {route.via === 'agent' ? `PC ini · ${route.computer}` : 'lewat server'}
            {outdated && (
              <a
                className="agent-update"
                href={AGENT_DOWNLOAD_URL}
                download
                title={`Print agent di PC ini versi ${route.version}, terbaru ${agentLatest}. Download, lalu double-click file-nya: agent lama otomatis diganti. Setelah itu klik ⟳.`}
              >
                {' '}
                ⬆ update
              </a>
            )}
          </small>
        </span>
        <select value={printer} onChange={(e) => onChange(e.target.value)} disabled={printers.length === 0}>
          {printers.length === 0 && <option value="">— tidak ada —</option>}
          {printers.map((p) => (
            <option key={p} value={p}>
              {p}
            </option>
          ))}
        </select>
      </label>
      <button onClick={onReload} title="Muat ulang daftar printer" disabled={!backendOk}>
        ⟳
      </button>
      <button onClick={handleTestPrint} disabled={!printer || !backendOk} title="Cetak kotak KIRI/KANAN untuk cek posisi">
        Tes printer
      </button>
    </>
  )
}
