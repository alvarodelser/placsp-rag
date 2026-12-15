// npm run demos: the minidemo gallery (demos.html) on its own, without the API proxy, so it needs no backend.
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: { port: 5174, open: '/demos.html' },
})
