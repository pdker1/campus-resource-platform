<template>
  <div class="work-orders">
    <section class="panel">
      <h3>上报故障</h3>
      <el-form label-position="top" :disabled="sending" @submit.native.prevent="submit">
        <el-form-item label="图书馆" required>
          <el-select v-model="libraryId" placeholder="请选择图书馆" @change="loadRooms">
            <el-option v-for="lib in libraries" :key="lib.libraryId" :label="lib.name" :value="lib.libraryId" />
          </el-select>
        </el-form-item>
        <el-form-item label="阅览室" required>
          <el-select v-model="roomId" :disabled="!rooms.length" :placeholder="roomHint">
            <el-option v-for="room in rooms" :key="room.roomId" :label="room.name" :value="room.roomId" />
          </el-select>
          <el-button v-if="roomError" type="text" @click="loadRooms">重新加载阅览室</el-button>
        </el-form-item>
        <el-form-item label="故障描述" required>
          <el-input v-model="description" type="textarea" :rows="5" maxlength="500" show-word-limit
                    placeholder="请说明具体位置和故障现象，例如靠窗第三排的灯不亮。" />
          <p class="hint">请勿填写姓名、手机号等个人信息。</p>
        </el-form-item>
        <el-button type="primary" native-type="submit" :disabled="!canSend" :loading="sending">提交报修</el-button>
      </el-form>
    </section>
    <section class="panel history">
      <header>
        <h3>我的报修</h3>
        <el-button type="text" icon="el-icon-refresh" :disabled="loading || sending" @click="refresh">刷新</el-button>
      </header>
      <p v-if="error" role="alert">{{ error }}</p>
      <div v-loading="loading" class="records" aria-live="polite">
        <el-empty v-if="!loading && !error && !orders.length" description="暂无报修记录" :image-size="100" />
        <article v-for="order in orders" :key="order.orderId">
          <header>
            <strong>{{ order.libraryName }} · {{ order.roomName }}</strong>
            <el-tag size="small" type="warning">{{ order.status === 'PENDING' ? '待派单' : order.status }}</el-tag>
          </header>
          <p class="description">{{ order.description }}</p>
          <p class="meta">提交时间　{{ new Date(order.createdAt).toLocaleString('zh-CN', { hour12: false }) }}</p>
          <p class="meta">工单编号　{{ order.orderId }}</p>
        </article>
      </div>
    </section>
  </div>
</template>
<script>
import { get, post } from '../../utils/web';

export default {
  props: { libraries: { type: Array, required: true } },
  data: () => ({
    libraryId: '', roomId: '', rooms: [], description: '', orders: [],
    sending: false, loading: false, roomLoading: false, roomError: false, error: ''
  }),
  computed: {
    canSend() { return Boolean(this.roomId && this.description.trim() && !this.sending && !this.loading); },
    roomHint() {
      if (!this.libraryId) return '请先选择图书馆';
      if (this.roomLoading) return '正在加载阅览室';
      if (this.roomError) return '加载失败';
      return this.rooms.length ? '请选择阅览室' : '该馆暂无阅览室，请切换图书馆';
    }
  },
  created() { this.refresh(); },
  methods: {
    async loadRooms() {
      const libraryId = this.libraryId;
      this.roomId = '';
      this.rooms = [];
      this.roomError = false;
      this.roomLoading = true;
      try {
        const result = await get('student/rooms', { libraryId });
        if (libraryId === this.libraryId) this.rooms = result.data;
      } catch (error) {
        if (libraryId === this.libraryId) this.roomError = true;
      } finally {
        if (libraryId === this.libraryId) this.roomLoading = false;
      }
    },
    async refresh() {
      this.loading = true;
      this.error = '';
      try {
        this.orders = (await get('student/work-orders')).data;
      } catch (error) {
        this.error = '记录加载失败，请刷新后核对工单。';
      } finally { this.loading = false; }
    },
    async submit() {
      if (!this.canSend) return;
      this.sending = true;
      try {
        const { data } = await post('student/work-orders', { roomId: this.roomId, description: this.description.trim() });
        this.description = '';
        this.$message.success('报修已提交，工单编号 ' + data.orderId);
        await this.refresh();
      } catch (error) {
        if (!error.code || error.code === 'ECONNABORTED') this.error = '提交结果未确认，请先刷新记录再决定是否重试。';
      } finally { this.sending = false; }
    }
  }
};
</script>
<style scoped>
.work-orders{display:grid;grid-template-columns:minmax(340px,2fr) minmax(390px,3fr);gap:24px;align-items:start}
.panel{background:white;border:1px solid #e3eaf4;border-radius:12px;padding:26px 28px;color:#203859;min-width:0}
h3{font-size:18px;margin:0;line-height:36px}
.el-form{margin-top:18px}
.el-select,.el-button--primary{width:100%}
.hint,.meta{margin:6px 0 0;color:#617490;font-size:13px;line-height:1.6}
header{display:flex;align-items:center;justify-content:space-between;gap:12px}
.el-tag{flex-shrink:0}
.records{min-height:140px;overflow-wrap:anywhere}
article{border-top:1px solid #e6edf6;padding:22px 0}
article:last-child{padding-bottom:0}
.description{white-space:pre-wrap;line-height:1.7;color:#40536d;font-size:15px;margin:12px 0}
[role=alert]{color:#ad4118}
</style>
