import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { Id } from '@/types/api'

export interface SessionIdentity {
  accountId: Id
  accountType: 'STUDENT' | 'ADMIN'
  loginName: string
  mustChangePassword: boolean
}

export const useSessionStore = defineStore('session', () => {
  // 仅窗口内存；不使用localStorage、sessionStorage或共享Cookie恢复凭证。
  const token = ref<string | null>(null)
  const identity = ref<SessionIdentity | null>(null)
  const isAuthenticated = computed(() => Boolean(token.value && identity.value))

  function establish(nextToken: string, nextIdentity: SessionIdentity) {
    token.value = nextToken
    identity.value = nextIdentity
  }

  function clear() {
    token.value = null
    identity.value = null
  }

  return { token, identity, isAuthenticated, establish, clear }
})
