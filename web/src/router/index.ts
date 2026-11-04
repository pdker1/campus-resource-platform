import { createRouter, createWebHistory } from 'vue-router'
import { useSessionStore } from '@/stores/session'
import LoginView from '@/views/LoginView.vue'
import ModulePlaceholderView from '@/views/ModulePlaceholderView.vue'

declare module 'vue-router' {
  interface RouteMeta {
    title?: string
    requiresAuth?: boolean
    accountType?: 'STUDENT' | 'ADMIN'
  }
}

export const router = createRouter({
  history: createWebHistory(),
  routes: [
    { path: '/', redirect: { name: 'login' } },
    { path: '/login', name: 'login', component: LoginView, meta: { title: '登录' } },
    { path: '/student/login', redirect: { name: 'login' } },
    { path: '/admin/login', redirect: { name: 'login', query: { role: 'admin' } } },
    { path: '/display/:roomId', name: 'display', component: ModulePlaceholderView,
      props: { title: '教室展示', description: '此窗口用于展示管理员选择的自习室签到码；展示功能尚未接入。' }, meta: { title: '教室展示' } },
    { path: '/:pathMatch(.*)*', name: 'not-found', component: ModulePlaceholderView,
      props: { title: '页面不存在', description: '请返回首页，选择已有入口。' }, meta: { title: '页面不存在' } },
  ],
})

router.beforeEach((to) => {
  document.title = `${to.meta.title || '自习空间'} · 复旦大学预约系统`
  if (!to.meta.requiresAuth) return true
  const session = useSessionStore()
  if (!session.isAuthenticated || to.meta.accountType && session.identity?.accountType !== to.meta.accountType) {
    return { name: 'login', query: to.meta.accountType === 'ADMIN' ? { role: 'admin' } : {} }
  }
  return true
})
