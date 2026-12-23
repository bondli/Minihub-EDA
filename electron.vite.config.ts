// 用途：electron-vite 配置：main/preload/renderer 插件、@ 路径别名、renderer PostCSS 挂 Tailwind + autoprefixer。
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import tailwindcss from 'tailwindcss'
import autoprefixer from 'autoprefixer'
import { resolve } from 'path'

export default defineConfig({
  main: { plugins: [externalizeDepsPlugin()] },
  preload: { plugins: [externalizeDepsPlugin()] },
  renderer: {
    resolve: { alias: { '@': resolve('src/renderer/src') } },
    css: {
      postcss: {
        plugins: [tailwindcss({ config: resolve(__dirname, 'tailwind.config.cjs') }), autoprefixer()]
      }
    },
    build: {
      rollupOptions: {
        output: {
          manualChunks(id) {
            if (!id.includes('node_modules')) return
            const rel = id.replace(/\\/g, '/').split('node_modules/').pop() || ''
            const pkg = rel.startsWith('@') ? rel.split('/').slice(0, 2).join('/') : rel.split('/')[0]
            if (pkg === 'react' || pkg === 'react-dom' || pkg === 'scheduler') return 'react-vendor'
            if (pkg.startsWith('@radix-ui/')) return 'radix-vendor'
            if (pkg === 'lucide-react') return 'icons-vendor'
            return 'vendor'
          }
        }
      }
    },
    plugins: [react()]
  }
})