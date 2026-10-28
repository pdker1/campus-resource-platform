import Vue from 'vue';
import VueRouter from 'vue-router';
import store from '../store';
import routers from './routers';
Vue.use(VueRouter);
const router = new VueRouter({ routes: [
    { path: '/login', name: 'login', component: () => import('../components/Login.vue'), meta: { public: true } },
    { path: '/student/:tab?', component: () => import('../pages/student/StudentPortal.vue') },
    { path: '/', component: () => import('../components/Index.vue'), children: routers, meta: { admin: true } },
    { path: '*', redirect: '/' }
] });
router.beforeEach(async (to, from, next) => {
    if (to.meta.public) return next();
    if (!localStorage.getItem('token')) return next('/login');
    if (!store.state.account && !await store.dispatch('Launch')) return next('/login');
    if (to.matched.some(route => route.meta.admin) && store.state.account.role !== 'admin') return next('/student/reserve');
    next();
});
export default router;
