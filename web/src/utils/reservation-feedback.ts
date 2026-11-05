import { ElMessageBox } from 'element-plus'
import 'element-plus/es/components/message-box/style/css'
import 'element-plus/es/components/button/style/css'

export function showReservationSuccess(title: string, message: string): void {
  // 关闭结果提示不属于业务失败，也不能触发再次提交。
  void ElMessageBox.alert(message, title, {
    type: 'success',
    confirmButtonText: '知道了',
    closeOnClickModal: false,
    customClass: 'reservation-success-dialog',
  }).catch(() => {})
}
