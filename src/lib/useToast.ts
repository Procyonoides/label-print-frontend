import { useCallback, useRef, useState } from 'react'

export type ToastKind = 'success' | 'error' | 'info'
export type Notify = (text: string, kind?: ToastKind) => void
export type ToastMsg = { text: string; kind: ToastKind; id: number }

// Notifikasi singkat di pojok layar. Hilang sendiri (error 8 detik, lainnya 4 detik) atau diklik.
export function useToast() {
  const [toast, setToast] = useState<ToastMsg | null>(null)
  const timer = useRef<number | undefined>(undefined)

  const notify: Notify = useCallback((text, kind = 'info') => {
    window.clearTimeout(timer.current)
    setToast({ text, kind, id: Date.now() })
    timer.current = window.setTimeout(() => setToast(null), kind === 'error' ? 8000 : 4000)
  }, [])

  const dismiss = useCallback(() => {
    window.clearTimeout(timer.current)
    setToast(null)
  }, [])

  return { toast, notify, dismiss }
}
