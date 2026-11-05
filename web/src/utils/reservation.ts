import type { Reservation } from '../types/reservation'

export function hourInstant(date: string, hour: number): string {
  // 北京时间固定UTC+8；24:00归属该使用日的结束边界。
  return new Date(Date.parse(`${date}T00:00:00+08:00`)+hour*3_600_000).toISOString()
}
export function beijingTime(value: string): string {
  return new Intl.DateTimeFormat('zh-CN',{timeZone:'Asia/Shanghai',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}).format(new Date(value))
}
export const reservationStatus=(status:string)=>({RESERVED:'待签到',SIGNED:'已签到',COMPLETED:'已完成',CANCELLED:'已取消'}[status] || status)
export const cancellationReason=(reason:string | null)=>reason?({STUDENT:'学生主动取消',NO_SHOW:'未签到超时',RESOURCE_DISABLED:'资源停用或注销',QUALIFICATION_DISABLED:'学生资格停用'}[reason] || reason):'—'
export function actionWindow(row:{status:string;startAt:string},now:number) {
  const start=Date.parse(row.startAt)
  return {cancel:['RESERVED','SIGNED'].includes(row.status)&&now<start,sign:row.status==='RESERVED'&&now>=start-900_000&&now<start+900_000}
}


/** 幂等核对返回原预约的当前状态，HTTP成功不代表仍持有座位。 */
export function reservationCreationNotice(row: Pick<Reservation,'status'|'roomName'|'seatCode'|'startAt'|'endAt'|'cancelReason'>): {title:string;message:string;type:'success'|'info'} {
  const details=`${row.roomName} · ${row.seatCode}\n${beijingTime(row.startAt)} → ${beijingTime(row.endAt)}`
  if(row.status==='CANCELLED')return {title:'原预约已取消',type:'info',message:`${details}\n取消原因：${cancellationReason(row.cancelReason)}。\n本次核对未重新保留座位，请重新选择并预约。`}
  if(row.status==='COMPLETED')return {title:'原预约已完成',type:'info',message:`${details}\n原预约已结束，本次核对未重复创建预约。`}
  if(row.status==='SIGNED')return {title:'预约已签到',type:'success',message:`${details}\n已签到，请按预约时段使用座位，无需重复签到。`}
  return {title:'预约成功',type:'success',message:`${details}\n请在签到窗口内完成签到，可在「我的预约」中查看。`}
}
