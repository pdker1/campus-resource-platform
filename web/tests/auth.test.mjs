import { test } from 'node:test'
import assert from 'node:assert/strict'
import { newPasswordError, characterLength } from '../src/utils/password-validation.ts'

test('密码长度按完整字符计算，不截断非BMP字符', () => {
  assert.equal(characterLength('a1😀'),3)
  assert.equal(newPasswordError('a1'+'😀'.repeat(62),'a1'+'😀'.repeat(62)),'')
  assert.notEqual(newPasswordError('a1'+'😀'.repeat(63),'a1'+'😀'.repeat(63)),'')
})
test('密码组合和确认均校验', () => {
  assert.notEqual(newPasswordError('abcdefgh','abcdefgh'),'')
  assert.notEqual(newPasswordError('12345678','12345678'),'')
  assert.notEqual(newPasswordError('Abcd1234','different'),'')
})
