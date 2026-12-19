import type { ToastMsg } from '../lib/useToast'

// Tampilan notifikasi dari useToast(). key = id → animasi muncul diulang tiap pesan baru.
export default function Toast({ toast, onClose }: { toast: ToastMsg | null; onClose: () => void }) {
  if (!toast) return null
  return (
    <div key={toast.id} className={`toast ${toast.kind}`} onClick={onClose}>
      {toast.text}
    </div>
  )
}
