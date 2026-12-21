import { useCallback, useEffect, useRef, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import { getBarcodes, getDataSummary } from '../api'
import type { BarcodeQuery } from '../api'
import { live } from './live'
import type { CategoryCount, DataRow, ProductionCount } from '../types'

const PAGE = 200 // baris per pengambilan; "Muat lebih banyak" mengambil 200 berikutnya

type Filter = Omit<BarcodeQuery, 'offset' | 'limit'>

// Ambil baris data dari server sesuai filter (pencarian dikerjakan server karena datanya ±650 ribu baris).
// - pencarian ditunda 300 ms setelah berhenti mengetik
// - jawaban lama yang datang terlambat diabaikan (AbortController)
// - PC lain mengubah data kategori yang sama → muat ulang otomatis
export function useBarcodes(filter: Filter) {
  const [rows, setRows] = useState<DataRow[]>([])
  const [total, setTotal] = useState(0)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [version, setVersion] = useState(0) // dinaikkan untuk memuat ulang
  const abort = useRef<AbortController | null>(null)
  // teks cari ditunda 300 ms setelah berhenti mengetik; filter lain (kategori, jenis) langsung berlaku
  const [q, setQ] = useState(filter.q ?? '')
  useEffect(() => {
    const t = window.setTimeout(() => setQ(filter.q ?? ''), 300)
    return () => window.clearTimeout(t)
  }, [filter.q])
  const debouncedKey = JSON.stringify({ ...filter, q })
  const searching = (filter.q ?? '') !== q

  const fetchPage = useCallback(
    async (offset: number) => {
      abort.current?.abort()
      const ctrl = new AbortController()
      abort.current = ctrl
      setLoading(true)
      try {
        const res = await getBarcodes({ ...(JSON.parse(debouncedKey) as Filter), offset, limit: PAGE }, ctrl.signal)
        if (ctrl.signal.aborted) return
        setTotal(res.total)
        setRows((prev) => (offset === 0 ? res.rows : [...prev, ...res.rows]))
        setError('')
      } catch (e) {
        if (ctrl.signal.aborted) return
        setError((e as Error).message)
      } finally {
        if (!ctrl.signal.aborted) setLoading(false)
      }
    },
    [debouncedKey],
  )

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- memuat data dari server saat filter berubah
    fetchPage(0)
    return () => abort.current?.abort()
  }, [fetchPage, version])

  // PC lain mengubah data → muat ulang kalau kategori & jenisnya sama (atau tidak disebut)
  useEffect(() => {
    const f = JSON.parse(debouncedKey) as Filter
    return live.onMessage((m) => {
      if (m.type === 'templates-reloaded') return setVersion((v) => v + 1)
      if (m.type !== 'data-changed') return
      if ((m.kind && m.kind !== f.kind) || (m.category && m.category !== f.category)) return
      setVersion((v) => v + 1)
    })
  }, [debouncedKey])

  const loadMore = () => fetchPage(rows.length)
  const reload = () => setVersion((v) => v + 1)

  return {
    rows,
    setRows: setRows as Dispatch<SetStateAction<DataRow[]>>,
    total,
    setTotal,
    loading: loading || searching,
    error,
    hasMore: rows.length < total,
    loadMore,
    reload,
  }
}

// Daftar kategori + jumlah baris genap/pecahan (untuk tab kategori) + daftar production di data.
// production diisi → jumlah per kategori hanya untuk production itu (filter halaman Print).
// Production itu tidak ada di data (mis. setelah import ulang) → dianggap semua; `production` hasil = yang dipakai.
export function useDataSummary(production = '') {
  const [categories, setCategories] = useState<CategoryCount[]>([])
  const [productions, setProductions] = useState<ProductionCount[]>([])
  const [error, setError] = useState('')
  const [missing, setMissing] = useState<string | null>(null)
  const used = production && production === missing ? '' : production
  const reload = useCallback(() => {
    getDataSummary(used)
      .then((s) => {
        const has = (name: string) => s.productions.some((p) => p.name === name)
        if (used && !has(used)) return setMissing(used) // → dimuat ulang tanpa filter
        if (missing && has(missing)) setMissing(null) // muncul lagi di data → filter dipakai lagi
        setCategories(s.categories)
        setProductions(s.productions)
        setError('')
      })
      .catch((e: Error) => setError(e.message))
  }, [used, missing])
  useEffect(() => {
    reload()
    return live.onMessage((m) => {
      if (m.type === 'data-changed' || m.type === 'templates-reloaded') reload()
    })
  }, [reload])
  return { categories, productions, production: used, error, reload }
}
