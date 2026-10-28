<template>
  <div class="auth-page">
    <section class="auth-story">
      <div class="auth-brand"><img src="/branding/fudan-wordmark-white.png" alt="复旦大学 FUDAN UNIVERSITY" /><span>图书馆座位预约</span></div>
      <img class="auth-seal-watermark" src="/branding/fudan-emblem.svg" alt="" aria-hidden="true" />
      <div class="story-main"><div class="eyebrow">FUDAN UNIVERSITY LIBRARY</div><h1>博学而笃志，<br>切问而近思。</h1><p>在复旦，为每一次求知留一个位置。<br>在线预约，让专注从这里开始。</p><div class="fudan-study-mark"><span class="fudan-study-mark__year">1905</span><span class="fudan-study-mark__line"></span><span>日月光华<br>旦复旦兮</span></div></div>
      <div class="story-footer"><span>复旦大学图书馆</span><span>线上预约 · 实时选座 · 有序入馆</span></div>
    </section>
    <section class="auth-form-area"><div class="auth-card">
      <div class="eyebrow">FUDAN · 学习空间</div><h2>{{ register ? '创建学生账号' : '登录复旦图书馆' }}</h2><p class="auth-description">{{ register ? '注册后即可在线选座和管理预约' : '复旦大学图书馆座位预约系统' }}</p>
      <div class="auth-tabs"><button :class="{active: !register}" @click="switchMode(false)">账号登录</button><button :class="{active: register}" @click="switchMode(true)">学生注册</button></div>
      <el-form ref="form" :model="form" label-position="top" @submit.native.prevent="submit">
        <el-form-item label="账号"><el-input v-model.trim="form.username" placeholder="学号或账号（3–30位字母、数字、下划线）" autocomplete="username" maxlength="30" prefix-icon="el-icon-user" /></el-form-item>
        <el-form-item v-if="register" label="姓名"><el-input v-model.trim="form.name" placeholder="请输入姓名" maxlength="30" autocomplete="name" /></el-form-item>
        <el-form-item v-if="register" label="所属院系"><DepartmentSelect v-model="form.department" /></el-form-item>
        <el-form-item v-if="register" label="学校"><el-select v-model="form.schoolId" placeholder="请选择学校" style="width:100%"><el-option v-for="school in schools" :key="school.schoolId" :label="school.name" :value="school.schoolId" /></el-select></el-form-item>
        <el-form-item label="密码"><el-input v-model="form.password" type="password" show-password :placeholder="register ? '设置8至72位密码' : '请输入密码'" :autocomplete="register ? 'new-password' : 'current-password'" maxlength="72" prefix-icon="el-icon-lock" /></el-form-item>
        <el-form-item v-if="register" label="确认密码"><el-input v-model="confirm" type="password" show-password placeholder="再次输入密码" autocomplete="new-password" maxlength="72" /></el-form-item>
        <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon class="form-error" />
        <el-button type="primary" native-type="submit" :loading="busy" class="auth-submit">{{ register ? '注册账号' : '登录并进入' }} <i class="el-icon-right"></i></el-button>
      </el-form><div class="auth-note"><i class="el-icon-lock"></i> 账号密码登录，无需微信授权</div>
    </div><div class="auth-copyright">复旦大学图书馆 · 博学而笃志，切问而近思</div></section>
  </div>
</template>
<script>
import DepartmentSelect from './DepartmentSelect.vue';
import { get, post } from '../utils/web';
export default {
  components: { DepartmentSelect },
  data: () => ({ register: false, busy: false, error: '', confirm: '', schools: [], form: { username: '', password: '', name: '', schoolId: '', department: '' } }),
  async created() { try { this.schools = (await get('auth/schools')).data; } catch (error) { this.error = '服务暂不可用，请确认后端已启动'; } },
  methods: {
    switchMode(value) { this.register = value; this.error = ''; this.form.password = ''; this.confirm = ''; },
    async submit() {
      if (this.busy) return;
      this.error = '';
      if (!/^[A-Za-z0-9_]{3,30}$/.test(this.form.username)) { this.error = '账号须为3至30位字母、数字或下划线'; return; }
      if (!this.form.password || (this.register && this.form.password.length < 8)) { this.error = this.register ? '密码至少需要8位' : '请输入密码'; return; }
      if (this.register && (!this.form.name || !this.form.schoolId)) { this.error = '请填写姓名并选择学校'; return; }
      if (this.register && this.confirm !== this.form.password) { this.error = '两次输入的密码不一致'; return; }
      this.busy = true;
      try {
        if (this.register) { await post('auth/register', this.form); this.$message.success('注册成功，请登录'); this.switchMode(false); }
        else {
          const result = await post('auth/login', { username: this.form.username, password: this.form.password });
          localStorage.setItem('token', result.token);
          if (!await this.$store.dispatch('Launch')) throw new Error('加载账号信息失败');
          await this.$router.replace(result.account.role === 'admin' ? '/home' : '/student/reserve');
        }
      } catch (error) { this.error = error.message; } finally { this.busy = false; }
    }
  }
};
</script>
<style scoped>
.auth-page{display:grid;grid-template-columns:48% 52%;min-height:100vh}.auth-story{background:#102a56;color:white;padding:42px 56px;display:flex;flex-direction:column;overflow:hidden}.auth-brand{font-size:18px;font-weight:600;display:flex;align-items:center;gap:12px}.brand-icon{display:grid;place-items:center;background:#477bee;width:42px;height:42px;border-radius:12px;font-size:21px}.story-main{margin:auto 0;padding-top:48px}.eyebrow{letter-spacing:3px;font-size:12px;font-weight:600;color:#7897ce}.story-main h1{font-size:46px;line-height:1.45;margin:22px 0}.story-main p{font-size:17px;color:#b8c8e0;line-height:1.9}.story-footer{font-size:13px;color:#91a8cd;margin-top:30px}.library-art{position:relative;height:215px;margin-top:25px;max-width:440px}.art-window{position:absolute;right:20px;top:0;width:135px;height:130px;display:flex;gap:7px}.art-window i{flex:1;background:linear-gradient(#3863a0,#193c71);border-radius:35px 35px 0 0}.art-desk{position:absolute;left:10px;right:10px;top:135px;height:10px;background:#779ee0;border-radius:3px}.art-desk:after{content:'';position:absolute;left:20px;right:20px;top:10px;height:58px;border-left:8px solid #4f76b0;border-right:8px solid #4f76b0}.art-books{position:absolute;left:30px;top:73px;display:flex;align-items:flex-end;gap:5px;height:62px}.art-books b{display:block;width:21px;height:54px;background:#547fca;border-top:5px solid #759ce0;border-radius:2px}.art-books b:nth-child(2){height:42px;background:#c3a577}.art-books b:nth-child(3){transform:rotate(-12deg);height:58px}.art-books b:nth-child(4){height:45px;background:#7cadd5}.art-books b:nth-child(5){height:50px;background:#dbbd8c}.art-chair{position:absolute;left:45%;top:142px;background:#3462a6;width:68px;height:44px;border-radius:12px 12px 5px 5px}.library-art span{position:absolute;bottom:0;left:26px;letter-spacing:2px;font-size:9px;color:#7190bf}.auth-form-area{display:flex;flex-direction:column;align-items:center;justify-content:center;padding:35px;background:#fff}.auth-card{width:100%;max-width:390px}.auth-card h2{font-size:30px;margin:12px 0;color:#162b49}.auth-description{color:#7b879b;line-height:1.7}.auth-tabs{display:flex;gap:22px;border-bottom:1px solid #e6ebf3;margin:28px 0 24px}.auth-tabs button{border:0;background:transparent;padding:12px 0;color:#8792a6;cursor:pointer;border-bottom:2px solid transparent}.auth-tabs button.active{color:#0e419c;border-color:#0e419c;font-weight:600}.auth-submit{width:100%;height:46px;margin-top:6px}.auth-submit i{margin-left:12px}.auth-note{color:#8995a7;font-size:12px;text-align:center;margin:24px 0}.auth-copyright{color:#a0aaba;font-size:12px;margin-top:30px}.form-error{margin:0 0 15px}.el-form-item{margin-bottom:18px}
@media(max-width:1100px){.auth-story{padding:38px}.story-main h1{font-size:38px}}
.auth-story{position:relative;background:linear-gradient(145deg,#0d2860 0%,#0e419c 70%,#164da5 100%)}.auth-story:after{content:'';position:absolute;left:56px;bottom:100px;width:52px;height:3px;background:#cc1a1a}.auth-brand{position:relative;z-index:1;align-items:flex-start;flex-direction:column;gap:16px}.auth-brand>img{display:block;width:232px;height:73px;object-fit:contain}.auth-brand>span{font-size:13px;letter-spacing:4px;color:#c3d4f0;padding-left:3px}.story-main{position:relative;z-index:1;padding-top:30px}.story-main h1{font-family:'STSong','SimSun',serif;letter-spacing:3px;font-weight:600;font-size:48px;line-height:1.6}.story-main p{font-size:15px;color:#c0d1ee}.story-main .eyebrow{color:#9fbce9;letter-spacing:2.5px}.auth-seal-watermark{position:absolute;width:440px;height:440px;right:-125px;bottom:130px;filter:brightness(0) invert(1);opacity:.055;pointer-events:none}.fudan-study-mark{display:flex;align-items:center;gap:22px;margin-top:52px;color:#a9c2e8}.fudan-study-mark__year{font-family:Georgia,serif;font-size:42px;letter-spacing:3px}.fudan-study-mark__line{height:34px;width:1px;background:#6086bf}.fudan-study-mark>span:last-child{font-family:'STSong','SimSun',serif;font-size:15px;letter-spacing:5px;line-height:1.8}.story-footer{display:flex;flex-direction:column;gap:12px;position:relative;z-index:1;color:#adc6ec;font-size:11px;letter-spacing:1px}.story-footer>span:first-child{font-size:14px;font-family:'STSong','SimSun',serif;letter-spacing:3px}.auth-tabs button.active{color:#0e419c;border-color:#cc1a1a}.auth-submit{background:#0e419c;border-color:#0e419c}.auth-card>.eyebrow{color:#0e419c;font-size:11px}.auth-submit:hover{background:#2457ad;border-color:#2457ad}
</style>
