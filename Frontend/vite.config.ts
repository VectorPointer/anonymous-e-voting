import path from 'node:path'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const __filename = fileURLToPath(import.meta.url)
const __dirname = path.dirname(__filename)
const sharedUi = path.resolve(__dirname, '../Shared/ui/src')
const workspaceRoot = path.resolve(__dirname, '..')
const require = createRequire(import.meta.url)
const resolvePackageFile = (specifier: string) => require.resolve(specifier)

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  const backendUrl = env.VITE_BACKEND_URL || 'http://localhost:3000'
  const caUrl = env.VITE_CA_DEV_URL || 'http://localhost:4000'
  const relayerUrl = env.VITE_RELAYER_DEV_URL || 'http://localhost:4001'
  const isProd = mode === 'production'

  return {
    plugins: [
      react(),
      tailwindcss(),
    ],
    resolve: {
      dedupe: ['react', 'react-dom'],
      alias: [
        { find: '@isego/ui', replacement: sharedUi },
        { find: /^react\/jsx-runtime$/, replacement: resolvePackageFile('react/jsx-runtime') },
        { find: /^react\/jsx-dev-runtime$/, replacement: resolvePackageFile('react/jsx-dev-runtime') },
        { find: /^react-dom$/, replacement: resolvePackageFile('react-dom') },
        { find: /^react$/, replacement: resolvePackageFile('react') },
      ],
    },
    build: {
      sourcemap: !isProd,
    },
    server: {
      fs: {
        allow: [workspaceRoot],
      },
      proxy: {
        // Relayer endpoints must come before the generic /api rule.
        '/api/votes': {
          target: relayerUrl,
          changeOrigin: true,
        },
        '/api/vote-status': {
          target: relayerUrl,
          changeOrigin: true,
        },
        '/api': {
          target: backendUrl,
          changeOrigin: true,
        },
        '/health': {
          target: backendUrl,
          changeOrigin: true,
        },
        // Mirror nginx routing: census snapshots and CA API come from the CA service.
        '^/artifacts/elections/[^/]+/census/': {
          target: caUrl,
          changeOrigin: true,
          rewrite: (path) => path,
        },
        '/ca/api/': {
          target: caUrl,
          changeOrigin: true,
          rewrite: (path) => path.replace(/^\/ca/, ''),
        },
        // Everything else under /artifacts/ comes from the backend.
        '/artifacts/': {
          target: backendUrl,
          changeOrigin: true,
        },
      },
    },
  }
})
