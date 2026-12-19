import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  // host: true → dev server bisa dibuka dari PC lain di jaringan (http://<IP PC ini>:5173)
  server: { host: true },
})
