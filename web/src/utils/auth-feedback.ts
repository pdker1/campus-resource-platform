import { ApiError } from '../api/errors'

export function feedback(error: unknown): string {
  if (!(error instanceof ApiError)) return '操作未完成，请稍后重试'
  const data = error.data
  if (typeof data === 'object' && data !== null) {
    if ('fieldErrors' in data && Array.isArray(data.fieldErrors)) {
      const details = data.fieldErrors.map((field: unknown) =>
        typeof field === 'object' && field !== null && 'message' in field && typeof field.message === 'string' ? field.message : '').filter(Boolean)
      if (details.length) return details.join('；')
    }
    if ('retryAfterSeconds' in data && typeof data.retryAfterSeconds === 'number') return `${error.message}（约 ${data.retryAfterSeconds} 秒）`
    if ('codeConsumed' in data && data.codeConsumed === true && !error.resultUncertain) return `${error.message}；本次验证码已使用，请重新申请`
  }
  return error.message
}
export { characterLength, newPasswordError } from './password-validation'
export function isUncertain(error: unknown): boolean {
  return error instanceof ApiError && (error.resultUncertain || error.status === null || error.status === 503)
}
