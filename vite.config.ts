import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { marketPlugin } from './api/vite'

export default defineConfig({
  root: 'web',
  envDir: '..',
  plugins: [react(), tailwindcss(), marketPlugin()],
  build: { outDir: '../dist', emptyOutDir: true },
})
