<template>
  <div class="dispatch" v-loading="busy">
    <section>
      <header>
        <h2>物业派单</h2>
        <el-button type="text" icon="el-icon-refresh" @click="refresh">刷新</el-button>
      </header>
      <el-alert v-if="error" type="error" title="加载失败，请刷新后再操作" :closable="false" />
      <el-empty v-else-if="!orders.length" description="暂无报修工单" />
      <el-alert v-else-if="overdue" type="warning" :title="'有 '+overdue+' 张工单超时，已置顶，请跟进'" :closable="false" show-icon />
      <WorkOrderItem v-for="item in orders" :key="item.orderId" :order="item">
        <div v-if="item.status === 'PENDING'" class="row">
          <el-select v-model="choices[item.orderId]" filterable size="small"
                     :placeholder="staff.length ? '选择维修账号' : '请先授权维修人员'" :disabled="!staff.length">
            <el-option v-for="name in staff" :key="name" :value="name" :label="name" />
          </el-select>
          <el-button size="small" type="primary" :disabled="!choices[item.orderId]"
                     @click="update(item.orderId+'/assign', {username:choices[item.orderId]}, '派单成功')">派单</el-button>
        </div>
        <div v-else-if="item.status !== 'ACCEPTED'" class="row">
          <span>维修账号　{{ item.technician || '账号不可用' }}</span>
          <el-button v-if="item.status === 'ASSIGNED'" size="small"
                     @click="withdraw(item)">撤回派单</el-button>
        </div>
      </WorkOrderItem>
    </section>
    <section>
      <h3>本校维修人员</h3>
      <p>授权后，该账号可查看指派给自己的工单。维修权限不包含管理员权限。</p>
      <form class="row" @submit.prevent="authorize(username, true)">
        <el-input size="small" maxlength="30" v-model.trim="username" placeholder="输入本校已有账号" />
        <el-button size="small" type="primary" native-type="submit" :disabled="!username">授权</el-button>
      </form>
      <div v-for="name in staff" :key="name" class="person">
        <span>{{ name }}</span>
        <el-button type="text" @click="authorize(name, false)">收回权限</el-button>
      </div>
    </section>
  </div>
</template>
<script>
import {get, post} from '../../utils/web';
import WorkOrderItem from '../../components/WorkOrderItem.vue';
const root = 'admin/work-orders';
export default {
  components: { WorkOrderItem },
  data: () => ({ busy:false, error:false, orders:[], staff:[], username:'', choices:{} }),
  computed: {
    overdue() { return this.orders.filter(order => order.escalatedAt).length; }
  },
  created() { this.refresh(); },
  methods: {
    async refresh() {
      this.busy = true;
      try {
        const {data} = await get(root);
        this.orders = data.orders;
        this.staff = data.technicians;
        this.choices = {};
        this.error = false;
      } catch (e) {
        this.error = true;
        this.orders = [];
        this.staff = [];
      } finally { this.busy = false; }
    },
    async update(route, body, message) {
      if (this.busy) return;
      this.busy = true;
      try {
        await post(root+'/'+route, body);
        this.$message.success(message);
        if (body.enabled) this.username = '';
      } catch (e) { /* The shared interceptor shows the server message. */ }
      finally { await this.refresh(); }
    },
    async authorize(username, enabled) {
      if (!username) return;
      const action = enabled ? '授予' : '收回';
      try { await this.$confirm('确认'+action+'账号 '+username+' 的本校维修权限？', '维修授权'); }
      catch (e) { return; }
      await this.update('technicians', {username, enabled}, '已'+action+'维修权限');
    },
    async withdraw(item) {
      try { await this.$confirm('撤回后工单将回到待派单，可重新指派。', '撤回派单'); }
      catch (e) { return; }
      await this.update('dispatch/'+item.dispatchId+'/withdraw', {}, '已撤回派单');
    }
  }
};
</script>
<style scoped>
.dispatch{display:grid;grid-template-columns:minmax(450px,1fr) minmax(320px,35%);align-items:start;gap:22px;color:#203859}
section{background:white;border:1px solid #e3eaf4;border-radius:12px;padding:24px 28px}
header,.row,.person{display:flex;align-items:center;gap:12px}
header,.person{justify-content:space-between}
.row{margin-top:16px;font-size:14px}
form.row{margin-bottom:18px}
.person{border-top:1px solid #e6edf6;padding:6px 0;overflow-wrap:anywhere;font-size:14px}
h2,h3{font-size:18px;margin:0;line-height:36px}
p{font-size:14px;color:#617490;line-height:1.7;margin:12px 0}
</style>
