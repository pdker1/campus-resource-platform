import { createRouter, createWebHistory } from 'vue-router'
import { useSessionStore } from '@/stores/session'
import LoginView from '@/views/LoginView.vue'
import ModulePlaceholderView from '@/views/ModulePlaceholderView.vue'
import { canOpenPage, managementLanding } from '@/utils/permissions'
import { canReview } from '@/utils/classroom'

declare module 'vue-router' {
  interface RouteMeta {
    permission?: string
    alternative?: string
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
    { path: '/account/recovery', name: 'recovery', component: () => import('@/views/RecoveryView.vue'), meta: { title: '找回密码' } },
    { path: '/account/password', name: 'password-change', component: () => import('@/views/PasswordChangeView.vue'), meta: { title: '修改密码', requiresAuth: true } },
    { path: '/student', redirect: '/student/rooms' },
    { path: '/student/classroom-applications', name: 'student-classroom-applications', component: () => import('@/views/ClassroomApplicationsView.vue'), meta: { title: '我的整教室申请', requiresAuth: true, accountType: 'STUDENT' } },
    { path: '/admin/classroom-applications', name: 'admin-classroom-applications', component: () => import('@/views/ClassroomApplicationsView.vue'), meta: { title: '我的整教室申请', requiresAuth: true, accountType: 'ADMIN' } },
    { path: '/admin/classroom-reviews', name: 'classroom-reviews', component: () => import('@/views/ClassroomApplicationsView.vue'), meta: { title: '整教室审批', requiresAuth: true, accountType: 'ADMIN' } },
    { path: '/student/account', name: 'student-home', component: () => import('@/views/AccountHomeView.vue'), meta: { title: '我的资料', requiresAuth: true, accountType: 'STUDENT' } },
    { path: '/admin/access', name: 'access-management', component: () => import('@/views/admin/AccessManagementView.vue'), meta: { title: '角色与管理账号', requiresAuth: true, accountType: 'ADMIN', permission: 'access.manage' } },
    { path: '/admin/settings', name: 'system-settings', component: () => import('@/views/admin/SystemSettingsView.vue'), meta: { title: '系统参数', requiresAuth: true, accountType: 'ADMIN', permission: 'system.settings.manage' } },
    { path: '/admin/no-access', name: 'no-management-access', component: ModulePlaceholderView, props: { title: '暂无管理权限', description: '请联系系统管理者分配角色和教室；授权后刷新页面。' }, meta: { title: '暂无管理权限', requiresAuth: true, accountType: 'ADMIN' } },
    { path: '/admin', name: 'admin-home', component: () => import('@/views/admin/DashboardView.vue'), meta: { title: '运营概览', requiresAuth: true, accountType: 'ADMIN', permission: 'statistics.read' } },
    { path: '/student/violations', name: 'student-violations', component: () => import('@/views/ViolationRecordsView.vue'), meta: { title: '我的违约与停约', requiresAuth: true, accountType: 'STUDENT' } },
    { path: '/admin/violations', name: 'admin-violations', component: () => import('@/views/ViolationRecordsView.vue'), meta: { title: '违约与停约管理', requiresAuth: true, accountType: 'ADMIN', permission: 'violation.read' } },
    { path: '/student/reservations', name: 'student-reservations', component: () => import('@/views/ReservationRecordsView.vue'), meta: { title: '我的预约', requiresAuth: true, accountType: 'STUDENT' } },
    { path: '/student/repairs', name: 'student-repairs', component: () => import('@/views/RepairRecordsView.vue'), meta: { title: '我的报修', requiresAuth: true, accountType: 'STUDENT' } },
    { path: '/admin/my-repairs', name: 'admin-my-repairs', component: () => import('@/views/RepairRecordsView.vue'), meta: { title: '我的报修', requiresAuth: true, accountType: 'ADMIN' } },
    { path: '/admin/repairs', name: 'admin-repairs', component: () => import('@/views/RepairRecordsView.vue'), meta: { title: '报修与维修工单', requiresAuth: true, accountType: 'ADMIN', permission: 'repair.read', alternative: 'repair.work' } },
    { path: '/admin/reservations', name: 'admin-reservations', component: () => import('@/views/ReservationRecordsView.vue'), meta: { title: '预约查询', requiresAuth: true, accountType: 'ADMIN', permission: 'reservation.read' } },
    { path: '/admin/students', name: 'admin-students', component: () => import('@/views/admin/StudentsView.vue'), meta: { title: '学生名单', requiresAuth: true, accountType: 'ADMIN', permission: 'student.read' } },
    { path: '/admin/rooms', name: 'admin-rooms', component: () => import('@/views/admin/ResourceRoomsView.vue'), meta: { title: '自习资源', requiresAuth: true, accountType: 'ADMIN', permission: 'resource.read' } },
    { path: '/admin/rooms/:id', name: 'admin-room', component: () => import('@/views/admin/ResourceRoomDetailView.vue'), meta: { title: '空间与座位', requiresAuth: true, accountType: 'ADMIN', permission: 'resource.read' } },
    { path: '/admin/resources/dictionaries', name: 'resource-dictionaries', component: () => import('@/views/admin/ResourceDictionariesView.vue'), meta: { title: '预置资料', requiresAuth: true, accountType: 'ADMIN', permission: 'resource.read' } },
    { path: '/student/rooms', name: 'student-rooms', component: () => import('@/views/student/StudySpacesView.vue'), meta: { title: '探索自习空间', requiresAuth: true, accountType: 'STUDENT' } },
    { path: '/student/rooms/:id', name: 'student-room', component: () => import('@/views/student/StudySpacesView.vue'), meta: { title: '空间详情', requiresAuth: true, accountType: 'STUDENT' } },
    { path: '/admin/mock-emails', name: 'mock-emails', component: () => import('@/views/admin/AccountRecordsView.vue'), meta: { title: '模拟邮件', requiresAuth: true, accountType: 'ADMIN', permission: 'notification.read' } },
    { path: '/admin/operation-logs', name: 'operation-logs', component: () => import('@/views/admin/AccountRecordsView.vue'), meta: { title: '操作记录', requiresAuth: true, accountType: 'ADMIN', permission: 'audit.read' } },
    { path: '/student/login', redirect: { name: 'login' } },
    { path: '/admin/login', redirect: { name: 'login', query: { role: 'admin' } } },
    { path: '/display/:roomId', name: 'display', component: () => import('@/views/display/RoomDisplayView.vue'),
      meta: { title: '教室展示' } },
    { path: '/:pathMatch(.*)*', name: 'not-found', component: ModulePlaceholderView,
      props: { title: '页面不存在', description: '请返回首页，选择已有入口。' }, meta: { title: '页面不存在' } },
  ],
})

router.beforeEach(async (to) => {
  document.title = `${to.meta.title || '自习空间'} · 复旦大学预约系统`
  if (!to.meta.requiresAuth) return true
  const session = useSessionStore()
  if (!session.isAuthenticated || to.meta.accountType && session.identity?.accountType !== to.meta.accountType) {
    return { name: 'login', query: to.meta.accountType === 'ADMIN' ? { role: 'admin' } : {} }
  }
  try { await session.refresh() } catch { return false }
  if (to.name === 'classroom-reviews' && !canReview(session.identity)) return managementLanding(session.identity)
  if (to.meta.permission && !canOpenPage(session.identity, to.meta.permission, to.meta.alternative)) return managementLanding(session.identity)
  return true
})
