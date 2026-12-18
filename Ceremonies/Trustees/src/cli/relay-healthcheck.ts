import { Socket } from 'node:net'

const port = parseInt(process.env.RELAY_PORT ?? '8080', 10)
const host = process.env.RELAY_HEALTHCHECK_HOST ?? '127.0.0.1'

const socket = new Socket()
const timeout = setTimeout(() => {
  socket.destroy()
  process.exit(1)
}, 2000)

socket.once('connect', () => {
  clearTimeout(timeout)
  socket.end()
  process.exit(0)
})

socket.once('error', () => {
  clearTimeout(timeout)
  process.exit(1)
})

socket.connect(port, host)
