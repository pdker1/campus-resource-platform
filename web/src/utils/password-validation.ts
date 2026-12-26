export const characterLength = (value: string) => Array.from(value).length
export function newPasswordError(value: string, confirmation: string): string {
  if (characterLength(value) < 8 || characterLength(value) > 64 || !/[A-Za-z]/.test(value) || !/[0-9]/.test(value)) return '新密码须为8—64个字符，同时包含英文字母和数字'
  if (value !== confirmation) return '两次新密码不一致'
  return ''
}
