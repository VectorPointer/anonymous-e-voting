export interface InternalClientConfig {
  readonly baseUrl: string
  readonly apiKey: string
  readonly callerService: string
  readonly timeoutMs?: number
}

interface GetOptions {
  readonly etagKey?: string
}

interface PostOptions {
  readonly idempotencyKey?: string
}

export declare abstract class AbstractInternalClient {
  constructor(config: InternalClientConfig)
  protected clearEtagCache(): void
  protected get<T>(path: string, options?: GetOptions): Promise<T | null>
  protected post<T>(path: string, body: unknown, options?: PostOptions): Promise<T>
}
