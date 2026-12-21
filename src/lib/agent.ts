// Print agent di PC ini (label-print-backend/agent.py, http://127.0.0.1:3101).
// Agent hanya tahu printer di PC-nya sendiri & mengirim ZPL; ZPL-nya dibuat server pusat (/api/zpl/…).
// Alamat bisa diganti lewat file .env: VITE_AGENT_URL=http://127.0.0.1:3101
export const AGENT_URL: string = import.meta.env.VITE_AGENT_URL ?? 'http://127.0.0.1:3101'

export type AgentInfo = { version: string; computer: string }

const NOT_REACHABLE =
  'Print agent di PC ini tidak bisa dihubungi. Jalankan agent lagi, atau klik ⟳ di sebelah printer untuk print lewat server.'

// Agent jalan di PC ini? null = tidak ada / bukan agent kita.
// Tidak jalan → localhost langsung menolak koneksi, jadi biasanya cepat; batas 4 detik untuk jaga-jaga
// (Chrome bisa menahan permintaan sambil menunggu izin "akses perangkat lokal" dijawab).
export async function agentHealth(): Promise<AgentInfo | null> {
  try {
    const res = await fetch(`${AGENT_URL}/health`, { signal: AbortSignal.timeout(4000) })
    if (!res.ok) return null
    const d = await res.json()
    return d.agent === 'label-print' ? { version: d.version, computer: d.computer } : null
  } catch {
    return null
  }
}

async function agentRequest(path: string, init: RequestInit = {}): Promise<Response> {
  let res: Response
  try {
    res = await fetch(`${AGENT_URL}${path}`, init)
  } catch {
    throw new Error(NOT_REACHABLE)
  }
  if (!res.ok) {
    const data = await res.json().catch(() => ({}))
    throw new Error(typeof data.detail === 'string' ? data.detail : `Print agent gagal (HTTP ${res.status})`)
  }
  return res
}

export async function agentPrinters(): Promise<string[]> {
  return (await (await agentRequest('/printers')).json()).printers
}

export async function agentPrint(printer: string, zpl: string): Promise<void> {
  await agentRequest('/print', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ printer, zpl }),
  })
}

// "0.2.0" lebih lama dari "0.3.0"? (angka per bagian, bukan urutan huruf: 0.10.0 > 0.9.0)
export function isOlderVersion(a: string, b: string): boolean {
  const pa = a.split('.').map(Number)
  const pb = b.split('.').map(Number)
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0)
    if (d !== 0) return d < 0
  }
  return false
}
