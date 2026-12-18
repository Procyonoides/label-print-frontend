import { DARKNESS, SPEEDS } from '../lib/printSettings'
import type { PrinterSettings } from '../lib/printSettings'

type Props = { settings: PrinterSettings; onChange: (patch: Partial<PrinterSettings>) => void }

// Pilihan metode cetak, speed & darkness di kotak print (halaman Print & Designer)
export default function PrintSettingsFields({ settings, onChange }: Props) {
  return (
    <div className="print-settings" title="Dikirim bersama setiap job print. 'Ikuti printer' = pakai pengaturan yang sedang aktif di printer.">
      <label className="wide">
        <span>Metode cetak</span>
        <select
          value={settings.method ?? ''}
          onChange={(e) => onChange({ method: e.target.value === '' ? null : (e.target.value as 'T' | 'D') })}
        >
          <option value="T">Thermal transfer (pakai ribbon)</option>
          <option value="D">Direct thermal (tanpa ribbon)</option>
          <option value="">Ikuti printer</option>
        </select>
      </label>
      <label>
        <span>Speed</span>
        <select value={settings.speed ?? ''} onChange={(e) => onChange({ speed: e.target.value === '' ? null : Number(e.target.value) })}>
          <option value="">Ikuti printer</option>
          {SPEEDS.map((v) => (
            <option key={v} value={v}>
              {v} ips ({Math.round(v * 25.4)} mm/s)
            </option>
          ))}
        </select>
      </label>
      <label>
        <span>Darkness</span>
        <select value={settings.darkness ?? ''} onChange={(e) => onChange({ darkness: e.target.value === '' ? null : Number(e.target.value) })}>
          <option value="">Ikuti printer</option>
          {DARKNESS.map((v) => (
            <option key={v} value={v}>
              {v}
            </option>
          ))}
        </select>
      </label>
    </div>
  )
}
