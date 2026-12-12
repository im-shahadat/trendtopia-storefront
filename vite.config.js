import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  server: {
    proxy: {
      '/inventory-api': {
        target: 'https://trendtopia.shahadatsarker.com',
        changeOrigin: true,
        rewrite: path => path.replace(/^\/inventory-api/, '/wp-json'),
      },
    },
  },
  plugins: [
    react(),
    tailwindcss(),
  ],
})
