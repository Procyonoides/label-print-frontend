import { useCallback, useState } from 'react'
import { getPrinters } from '../api'

// Daftar printer + printer yang dipilih (diingat per komputer di localStorage 'printer').
// Sumber daftar sekarang backend (printer di PC server); nanti (roadmap 9) bisa dari print agent di PC ini.
export function usePrinters() {
  const [printers, setPrinters] = useState<string[]>([])
  const [printer, setPrinter] = useState('')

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

  const choosePrinter = useCallback((p: string) => {
    setPrinter(p)
    localStorage.setItem('printer', p)
  }, [])

  return { printers, printer, choosePrinter, loadPrinters }
}
