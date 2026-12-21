import { useCallback, useState } from 'react'
import { getAgentLatest, getPrinters, setPrintVia } from '../api'
import { agentHealth, agentPrinters } from './agent'

// Dari mana daftar printer & lewat mana print dikirim
export type PrintRoute = { via: 'agent'; computer: string; version: string } | { via: 'server' }

// Daftar printer + printer yang dipilih (diingat per komputer di localStorage 'printer').
// Print agent jalan di PC ini → printer di PC ini (lewat agent); kalau tidak → printer di PC server.
export function usePrinters() {
  const [printers, setPrinters] = useState<string[]>([])
  const [printer, setPrinter] = useState('')
  const [route, setRoute] = useState<PrintRoute>({ via: 'server' })
  const [agentLatest, setAgentLatest] = useState<string | null>(null) // versi agent yang bisa di-download dari server

  const loadPrinters = useCallback(async () => {
    const [agent, latest] = await Promise.all([agentHealth(), getAgentLatest()])
    setAgentLatest(latest)
    try {
      const list = agent ? await agentPrinters() : await getPrinters()
      setPrintVia(agent ? 'agent' : 'server')
      setRoute(agent ? { via: 'agent', ...agent } : { via: 'server' })
      setPrinters(list)
      const saved = localStorage.getItem('printer')
      // Default ke ZT411 (printer label QC). ZD411 jangan dipakai untuk label ini.
      const zt411 = list.find((p) => p.includes('ZT411'))
      setPrinter(saved && list.includes(saved) ? saved : (zt411 ?? list[0] ?? ''))
    } catch {
      setPrinters([])
    }
  }, [])

  const choosePrinter = useCallback((p: string) => {
    setPrinter(p)
    localStorage.setItem('printer', p)
  }, [])

  return { printers, printer, route, agentLatest, choosePrinter, loadPrinters }
}
