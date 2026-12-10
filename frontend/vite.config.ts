import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { resolveBuildVersion } from './src/buildVersion.ts'

// Node global (no @types/node in this project).
declare const process: { env: Record<string, string | undefined> }

// Shown in the footer ("wersja 2026.12.10-1432"); the Docker build passes BUILD_VERSION, else build time.
const buildVersion = resolveBuildVersion(process.env.BUILD_VERSION)

export default defineConfig({
  plugins: [vue()],
  define: {
    __APP_VERSION__: JSON.stringify(buildVersion),
  },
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
