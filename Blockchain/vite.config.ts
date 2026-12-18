import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const workspaceRoot = path.resolve(__dirname, '..')
const sharedUi = path.resolve(__dirname, '../Shared/ui/src')

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const besuRpcUrl = env.VITE_BESU_RPC_URL || 'http://localhost:8545'
  const backendUrl = env.VITE_BACKEND_URL || 'http://localhost:3000'
  const isProd = mode === 'production'

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@isego/ui': sharedUi,
      },
    },
    build: {
      sourcemap: !isProd,
    },
    server: {
      fs: {
        allow: [workspaceRoot],
      },
      proxy: {
        '/rpc': {
          target: besuRpcUrl,
          changeOrigin: true,
          rewrite: () => '/',
        },
        '/api': {
          target: backendUrl,
          changeOrigin: true,
        },
      },
    },
  }
})
