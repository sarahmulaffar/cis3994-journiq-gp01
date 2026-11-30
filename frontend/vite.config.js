import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // Fixed port so it always matches CLIENT_URL in backend/.env.
  // If 5173 is busy, Vite stops with an error instead of silently using another port.
  server: { port: 5173, strictPort: true },
})
