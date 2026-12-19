import { sendPrint } from '../api'
import type { Notify } from '../lib/useToast'

type Props = {
  printers: string[]
  printer: string
  onChange: (p: string) => void
  onReload: () => void
  backendOk: boolean | null
  notify: Notify
}

// Pilihan printer di topbar: dropdown + muat ulang daftar + tes printer (kotak KIRI/KANAN).
export default function PrinterSelect({ printers, printer, onChange, onReload, backendOk, notify }: Props) {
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
        <span>Printer</span>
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
