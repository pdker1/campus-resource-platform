import axios from 'axios'

export interface ProcessHealth { status: string }

/** 运维存活探针不属于业务API，采用Actuator原生响应。 */
export async function checkProcessHealth(): Promise<ProcessHealth> {
  const { data } = await axios.get<unknown>('/actuator/health', { timeout: 5_000 })
  if (typeof data !== 'object' || data === null || !('status' in data) || typeof data.status !== 'string') {
    throw new Error('健康探针响应格式异常')
  }
  return { status: data.status }
}
