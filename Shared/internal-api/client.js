import { randomUUID } from 'node:crypto'
import { InternalApiError } from './errors.js'

export class AbstractInternalClient {
  #etagStore = new Map()
  #baseUrl
  #apiKey
  #callerService
  #timeoutMs

  constructor(config) {
    this.#baseUrl = config.baseUrl.replace(/\/$/, '')
    this.#apiKey = config.apiKey
    this.#callerService = config.callerService
    this.#timeoutMs = config.timeoutMs ?? 10_000
  }

  clearEtagCache() {
    this.#etagStore.clear()
  }

  async get(path, options) {
    const url = `${this.#baseUrl}${path}`
    const etagKey = options?.etagKey ?? path
    const etag = this.#etagStore.get(etagKey)

    const headers = {
      Authorization: `Bearer ${this.#apiKey}`,
      'X-Caller-Service': this.#callerService,
      'X-Request-ID': randomUUID(),
      Accept: 'application/json',
    }
    if (etag) {
      headers['If-None-Match'] = etag
    }

    const response = await this.#fetchWithTimeout(url, { method: 'GET', headers })

    if (response.status === 304) {
      return null
    }

    if (!response.ok) {
      return this.#throwFromResponse(response, url)
    }

    const newEtag = response.headers.get('ETag')
    if (newEtag) {
      this.#etagStore.set(etagKey, newEtag)
    }

    return response.json()
  }

  async post(path, body, options) {
    const url = `${this.#baseUrl}${path}`

    const headers = {
      Authorization: `Bearer ${this.#apiKey}`,
      'X-Caller-Service': this.#callerService,
      'X-Request-ID': randomUUID(),
      'Content-Type': 'application/json',
      Accept: 'application/json',
    }
    if (options?.idempotencyKey) {
      headers['Idempotency-Key'] = options.idempotencyKey
    }

    const response = await this.#fetchWithTimeout(url, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
    })

    if (!response.ok) {
      return this.#throwFromResponse(response, url)
    }

    return response.json()
  }

  async #throwFromResponse(response, url) {
    let errorBody = null
    try {
      const raw = await response.json()
      if (raw && typeof raw === 'object' && 'code' in raw && 'message' in raw) {
        errorBody = raw
      }
    } catch {
      // unparseable body
    }

    throw new InternalApiError(
      response.status,
      errorBody?.code ?? 'UPSTREAM_ERROR',
      errorBody?.message ?? `Internal API returned HTTP ${response.status} for ${url}`,
      errorBody?.traceId,
    )
  }

  async #fetchWithTimeout(url, init) {
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), this.#timeoutMs)
    try {
      return await fetch(url, { ...init, signal: controller.signal })
    } finally {
      clearTimeout(timer)
    }
  }
}
