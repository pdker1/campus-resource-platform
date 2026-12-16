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
        <WorkOrderItem v-for="order in orders" :key="order.orderId" :order="order">
          <div v-if="order.status === 'VERIFYING'" class="actions">
            <el-button size="small" type="primary" :disabled="acting" @click="change(order,'accept')">验收通过</el-button>
            <el-button size="small" :disabled="acting" @click="change(order,'reject')">退回维修</el-button>
          </div>
          <div v-else-if="order.status === 'ACCEPTED' && !order.stars" class="actions">
            <span>维修评价（选填）</span>
            <el-rate v-model="ratings[order.orderId]" :disabled="acting" aria-label="维修评价" />
            <el-button size="small" type="primary" :disabled="acting || !ratings[order.orderId]"
                       @click="rate(order)">提交评价</el-button>
          </div>
        </WorkOrderItem>
      </div>
      <div v-if="jobs.length" class="jobs">
        <h3>我的维修任务</h3>
        <WorkOrderItem v-for="job in jobs" :key="job.orderId" :order="job">
          <div class="actions">
            <el-button v-if="job.status === 'ASSIGNED'" :disabled="acting" size="small" type="primary"
                       @click="change(job,'start')">开始维修</el-button>
            <el-button v-if="job.status === 'REPAIRING'" :disabled="acting" size="small" type="primary"
                       @click="change(job,'finish')">提交完工</el-button>
          </div>
        </WorkOrderItem>
      </div>
    </section>
  </div>
</template>
<script>
import { get, post } from '../../utils/web';
import WorkOrderItem from '../../components/WorkOrderItem.vue';

export default {
  components: { WorkOrderItem },
  props: { libraries: { type: Array, required: true } },
  data: () => ({
    libraryId: '', roomId: '', rooms: [], description: '', orders: [], jobs: [], ratings: {},
    sending: false, loading: false, acting: false, roomLoading: false, roomError: false, error: ''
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
    async rate(order) {
      const stars = this.ratings[order.orderId];
      if (this.acting || !stars) return;
      try { await this.$confirm('确认给本次维修 '+stars+' 星？提交后无法修改。', order.roomName); }
      catch (e) { return; }
      await this.update(order, 'rating', {stars}, '评价已提交');
    },
    async change(order, action) {
      if (this.acting) return;
      let note = '';
      try {
        if (action === 'finish' || action === 'reject') {
          const result = await this.$prompt(action === 'finish' ? '请填写处理说明' : '请填写退回原因', order.roomName, {
            inputType: 'textarea', inputValidator: v => !!(v && v.trim() && v.length <= 500) || '请填写 1 至 500 字'
          });
          note = result.value;
        } else {
          await this.$confirm(action === 'start' ? '开工将暂停整间阅览室的新预约，已有预约保留。'
            : '确认故障已解决？其他维修或人工停用的座位不会因此开放。', order.roomName);
        }
      } catch (e) { return; }
      await this.update(order, action, {phase:order.phase, note}, '工单状态已更新');
    },
    async update(order, action, body, message) {
      this.acting = true;
      try {
        await post('student/work-orders/'+order.orderId+'/'+action, body);
        this.$message.success(message);
      } catch (e) { /* Reload authoritative state after a conflict or timeout. */ }
      finally { await this.refresh(); this.acting = false; }
    },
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
        const [mine, assigned] = await Promise.all([get('student/work-orders'), get('student/work-orders/assigned')]);
        this.orders = mine.data;
        this.jobs = assigned.data;
      } catch (error) {
        this.jobs = [];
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
.hint{margin:6px 0 0;color:#617490;font-size:13px;line-height:1.6}
header{display:flex;align-items:center;justify-content:space-between;gap:12px}
.jobs{margin-top:24px}
.actions{margin-top:14px;display:flex;align-items:center;flex-wrap:wrap;gap:12px;font-size:14px}
.actions .el-button{width:auto;margin-left:0}
.records{min-height:140px;overflow-wrap:anywhere}
[role=alert]{color:#ad4118}
</style>
