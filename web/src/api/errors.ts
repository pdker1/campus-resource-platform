export class ApiError extends Error {
  readonly code: number | null
  readonly status: number | null
  readonly data: unknown

  constructor(message: string, options: { code?: number; status?: number; data?: unknown } = {}) {
    super(message)
    this.name = 'ApiError'
    this.code = options.code ?? null
    this.status = options.status ?? null
    this.data = options.data ?? null
  }

  get resultUncertain(): boolean {
    return typeof this.data === 'object' && this.data !== null
      && 'resultUncertain' in this.data && this.data.resultUncertain === true
  }
}

export function isApiEnvelope(value: unknown): value is { code: number; message: string; data: unknown } {
  return typeof value === 'object' && value !== null
    && 'code' in value && typeof value.code === 'number'
    && 'message' in value && typeof value.message === 'string'
    && 'data' in value
}

export function shouldClearSession(status: number | null, code: number | null): boolean {
  return status === 401 && code === 10002 || status === 403 && code === 11002
}
