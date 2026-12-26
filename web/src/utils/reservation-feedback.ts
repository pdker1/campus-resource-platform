import { ElMessageBox } from 'element-plus'
import 'element-plus/es/components/message-box/style/css'
import 'element-plus/es/components/button/style/css'

export function showReservationSuccess(title: string, message: string): void {
  showReservationNotice(title, message)
}

export function showReservationNotice(title: string, message: string, type: 'success' | 'info' = 'success'): void {
  // 关闭结果提示不属于业务失败，也不能触发再次提交。
  void ElMessageBox.alert(message, title, {
    type,
    confirmButtonText: '知道了',
    closeOnClickModal: false,
    customClass: 'reservation-success-dialog',
  }).catch(() => {})
}
