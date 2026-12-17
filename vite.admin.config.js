import { defineConfig } from 'vite'
import react, { reactCompilerPreset } from '@vitejs/plugin-react'
import babel from '@rolldown/plugin-babel'
import tailwindcss from '@tailwindcss/vite'
import fs from 'node:fs'
import path from 'node:path'

// Inline plugin: renames dist-admin/admin.html → dist-admin/index.html
// so Vercel finds the correct entry point without needing vercel.json.
const renameAdminHtml = {
  name: 'rename-admin-html',
  closeBundle() {
    const from = path.resolve('dist-admin', 'admin.html')
    const to   = path.resolve('dist-admin', 'index.html')
    if (fs.existsSync(from)) {
      fs.renameSync(from, to)
      console.log('✓ Renamed dist-admin/admin.html → dist-admin/index.html')
    }
  },
}

// Dev-only plugin: rewrites '/' and '/admin*' HTML navigation requests to '/admin.html'
// so direct deep-linking and browser reloads work identically to Vercel production rewrites.
const adminDevEntry = {
  name: 'admin-dev-entry',
  configureServer(server) {
    server.middlewares.use((req, _res, next) => {
      const urlPath = (req.url || '').split('?')[0]
      const isHtmlAccept = (req.headers.accept || '').includes('text/html')
      const hasFileExtension = /\.[a-z0-9]+$/i.test(urlPath)
      if (
        urlPath === '/' ||
        urlPath === '' ||
        (urlPath.startsWith('/admin') && !hasFileExtension && (isHtmlAccept || !req.headers.accept))
      ) {
        req.url = '/admin.html'
      }
      next()
    })
  },
}

export default defineConfig({
  plugins: [
    tailwindcss(),
    react(),
    babel({ presets: [reactCompilerPreset()] }),
    renameAdminHtml,
    adminDevEntry,
  ],
  server: {
    port: 5174,
  },
  build: {
    outDir: 'dist-admin',
    rollupOptions: {
      input: 'admin.html',
    },
  },
})
