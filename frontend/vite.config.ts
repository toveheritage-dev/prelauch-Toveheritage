import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    proxy: {
      '/api': {
        target: 'http://localhost:4000',
        changeOrigin: true,
      },
      '/uploads': {
        target: 'http://localhost:4000',
        changeOrigin: true,
      },
    },
  },
  build: {
    sourcemap: false,
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/')
          if (!normalized.includes('node_modules')) return undefined
          if (
            normalized.includes('/@stellar/') ||
            normalized.includes('/@noble/') ||
            normalized.includes('/@exodus/')
          ) {
            return 'stellar-web3'
          }
          if (
            normalized.includes('/gsap/') ||
            normalized.includes('/@gsap/') ||
            normalized.includes('/lenis/')
          ) {
            return 'motion-gsap'
          }
          if (
            normalized.includes('/framer-motion/') ||
            normalized.includes('/motion-dom/') ||
            normalized.includes('/motion-utils/')
          ) {
            return 'motion-framer'
          }
          if (
            normalized.includes('/react/') ||
            normalized.includes('/react-dom/') ||
            normalized.includes('/react-router')
          ) {
            return 'react-vendor'
          }
          return 'vendor-misc'
        },
      },
    },
  },
})
