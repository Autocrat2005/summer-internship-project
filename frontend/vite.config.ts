import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  server: {
    // Run the backend with `npm run dev:backend`; the dashboard calls /api on the same origin.
    proxy: {
      '/api': 'http://127.0.0.1:4000',
    },
  },
})
