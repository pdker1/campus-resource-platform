import { defineStore } from 'pinia'
import { computed, ref } from 'vue'
import type { Identity } from '@/types/account'

export const useSessionStore = defineStore('session', () => {
  // 仅窗口内存；不使用localStorage、sessionStorage或共享Cookie恢复凭证。
  const token = ref<string | null>(null)
  const identity = ref<Identity | null>(null)
  const invalidationReason = ref<'logout' | 'expired' | null>(null)
  const isAuthenticated = computed(() => Boolean(token.value && identity.value))

  function establish(nextToken: string, nextIdentity: Identity) {
    token.value = nextToken
    identity.value = nextIdentity
    invalidationReason.value = null
  }

  function clear(reason: 'logout' | 'expired' = 'logout') {
    invalidationReason.value = reason
    token.value = null
    identity.value = null
  }

  return { token, identity, invalidationReason, isAuthenticated, establish, clear }
})
