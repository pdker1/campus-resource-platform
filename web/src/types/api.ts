export interface ApiResponse<T> {
  code: number
  message: string
  data: T
}

/** 数据库BIGINT身份字段按字符串传输，统计计数仍使用number。 */
export type Id = string

export interface PageResult<T> {
  items: T[]
  total: number
  pageNo: number
  pageSize: number
}

export interface FieldError {
  field: string
  message: string
  rowNo?: number
}

export interface ErrorData {
  fieldErrors?: FieldError[]
  retryAfterSeconds?: number
  codeConsumed?: boolean
  resultUncertain?: boolean
}
