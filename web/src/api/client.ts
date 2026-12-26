import axios, { type AxiosRequestConfig } from 'axios'
import { useSessionStore } from '@/stores/session'
import { ApiError, isApiEnvelope, shouldClearSession } from './errors'

export const http = axios.create({
  baseURL: import.meta.env.VITE_API_BASE_URL || '/api/v1',
  timeout: 30_000,
  withCredentials: false,
})

http.interceptors.request.use((config) => {
  const token = useSessionStore().token
  if (token) config.headers.set('Authorization', `Bearer ${token}`)
  return config
})

/** 不自动重放变更；预约网络重试必须由调用方显式复用原幂等键。 */
export async function request<T>(config: AxiosRequestConfig): Promise<T> {
  const tokenAtStart = useSessionStore().token
  try {
    const response = await http.request<unknown>(config)
    if (!isApiEnvelope(response.data)) {
      throw new ApiError('服务响应格式不正确', { status: response.status })
    }
    if (response.data.code !== 0) {
      throw new ApiError(response.data.message, {
        code: response.data.code, status: response.status, data: response.data.data,
      })
    }
    // 返回形状由调用接口的类型契约约束，运行时字段校验随对应模块实现。
    return response.data.data as T
  } catch (cause) {
    let error: ApiError
    if (cause instanceof ApiError) error = cause
    else if (axios.isAxiosError(cause)) {
      const envelope: unknown = cause.response?.data
      if (isApiEnvelope(envelope)) {
        error = new ApiError(envelope.message, {
          status: cause.response?.status, code: envelope.code, data: envelope.data,
        })
      } else {
        error = new ApiError(cause.code === 'ECONNABORTED'
          ? '请求超时，请先核对操作结果' : '服务连接失败，请稍后重试', { status: cause.response?.status })
      }
    } else error = new ApiError('请求未完成')
    const session = useSessionStore()
    if (shouldClearSession(error.status, error.code) && session.token === tokenAtStart) session.clear('expired')
    if (error.status === 403 && error.code === 10003 && config.url !== '/auth/me' && session.token === tokenAtStart) {
      void session.refresh().catch(() => { /* The original permission error remains visible. */ })
    }
    throw error
  }
}

export const CSV_IMPORT_TIMEOUT = 900_000
