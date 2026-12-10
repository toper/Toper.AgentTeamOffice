import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  plugins: [vue()],
  build: {
    outDir: '../src/Toper.AgentTeamOffice.Web/wwwroot',
    emptyOutDir: true,
    // three.js lives in its own lazily loaded chunk (~620 kB minified).
    chunkSizeWarningLimit: 700,
  },
  server: {
    proxy: {
      '/api': 'http://localhost:5080',
      '/hooks': 'http://localhost:5080',
      '/hubs': { target: 'http://localhost:5080', ws: true },
    },
  },
})
