import { useCallback, useEffect, useRef, useState } from 'react'
import type { Dispatch, SetStateAction } from 'react'
import { getBarcodes, getDataSummary } from '../api'
import type { BarcodeQuery } from '../api'
import { live } from './live'
import type { CategoryCount, DataRow } from '../types'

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

// Daftar kategori + jumlah baris genap/pecahan (untuk tab kategori)
export function useDataSummary() {
  const [categories, setCategories] = useState<CategoryCount[]>([])
  const [error, setError] = useState('')
  const reload = useCallback(() => {
    getDataSummary()
      .then((c) => {
        setCategories(c)
        setError('')
      })
      .catch((e: Error) => setError(e.message))
  }, [])
  useEffect(() => {
    reload()
    return live.onMessage((m) => {
      if (m.type === 'data-changed' || m.type === 'templates-reloaded') reload()
    })
  }, [reload])
  return { categories, error, reload }
}
