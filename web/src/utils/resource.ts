export function publicSeatCode(floorLabel: string | null, row: number, column: number): string | null {
  const floor=floorLabel?.match(/^([0-9]+)F$/)?.[1]
  if (!floor || !Number.isInteger(row) || row<1 || row>26 || !Number.isInteger(column) || column<1 || column>99) return null
  const result=`${String.fromCharCode(64+row)}${BigInt(floor).toString()}${String(column).padStart(2,'0')}`
  return result.length<=20?result:null
}
export const hourLabel = (hour: number) => `${String(hour).padStart(2,'0')}:00`
const statusNames: Record<string,string>={ENABLED:'启用',DISABLED:'停用',ARCHIVED:'已注销'}
export const statusLabel = (status: string) => statusNames[status] || status
