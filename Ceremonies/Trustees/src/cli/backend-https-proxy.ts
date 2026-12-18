import { readFileSync } from 'node:fs'
import http from 'node:http'
import https from 'node:https'
import { URL } from 'node:url'

function requiredEnv(name: string): string {
  const value = process.env[name]?.trim()
  if (!value) {
    console.error(`Missing required env var: ${name}`)
    process.exit(1)
  }
  return value
}

const listenHost = process.env.BACKEND_HTTPS_PROXY_HOST ?? '127.0.0.1'
const listenPort = Number.parseInt(process.env.BACKEND_HTTPS_PROXY_PORT ?? '3443', 10)
const target = new URL(requiredEnv('BACKEND_HTTPS_PROXY_TARGET'))
const certFile = requiredEnv('BACKEND_HTTPS_PROXY_CERT_FILE')
const keyFile = requiredEnv('BACKEND_HTTPS_PROXY_KEY_FILE')

const upstream = target.protocol === 'https:' ? https : http

const server = https.createServer({
  cert: readFileSync(certFile),
  key: readFileSync(keyFile),
}, (req, res) => {
  const upstreamUrl = new URL(req.url ?? '/', target)
  const headers = { ...req.headers }
  delete headers.connection
  delete headers['keep-alive']
  delete headers['proxy-authenticate']
  delete headers['proxy-authorization']
  delete headers.te
  delete headers.trailer
  delete headers['transfer-encoding']
  delete headers.upgrade

  const upstreamReq = upstream.request(upstreamUrl, {
    method: req.method,
    headers: {
      ...headers,
      host: target.host,
      'x-forwarded-proto': 'https',
      'x-forwarded-host': req.headers.host ?? `${listenHost}:${listenPort}`,
    },
  }, (upstreamRes) => {
    res.writeHead(upstreamRes.statusCode ?? 502, upstreamRes.headers)
    upstreamRes.pipe(res)
  })

  upstreamReq.on('error', (error) => {
    if (!res.headersSent) {
      res.writeHead(502, { 'content-type': 'application/json' })
    }
    res.end(JSON.stringify({ message: `Backend HTTPS proxy upstream error: ${error.message}` }))
  })

  req.pipe(upstreamReq)
})

server.listen(listenPort, listenHost, () => {
  console.log(`[Backend HTTPS Proxy] listening on https://${listenHost}:${listenPort}`)
  console.log(`[Backend HTTPS Proxy] upstream ${target.href}`)
})

process.on('SIGINT', () => server.close(() => process.exit(0)))
process.on('SIGTERM', () => server.close(() => process.exit(0)))
