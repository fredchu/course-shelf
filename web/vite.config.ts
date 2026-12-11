import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// 字型套件每個字型同時列 woff2 與舊格式 woff；我們的瀏覽器都吃 woff2，拿掉 woff 讓 CSS 變小、也不打包用不到的檔
const woff2Only = {
  name: 'woff2-only',
  enforce: 'pre' as const,
  transform(code: string, id: string) {
    if (!id.includes('@fontsource') || !id.endsWith('.css')) return null
    return code.replace(/,\s*url\([^)]+\.woff\)\s*format\(['"]woff['"]\)/g, '')
  },
}

export default defineConfig({
  plugins: [react(), woff2Only],
  server: { port: 5181, proxy: { '/api': 'http://127.0.0.1:8850' } },
})
