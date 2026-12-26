# 会话业务代理插件（campus-agent）

[Wiki 首页](01-项目总览与运行架构.md)

## 会话代理怎样避免把含糊的请求变成预约？

[`plugins/campus-agent/`](../../../../plugins/campus-agent/package.json) 是挂在 DSH 会话运行时的业务代理插件：它把用户的一句自然语言先**澄清为明确条件**，经**预览确认**后才调用公开业务 API，并在响应丢失或缺少业务编号时把结果标为 `UNKNOWN`、保留原幂等键等待核对。插件自身不实现权限、事务或排座规则，只持当前登录用户的 Bearer 调 M1 / workflow 公开接口，因此**最终权限校验与服务端事务仍由 [`server/`](../../../../server/pom.xml) 与 [`workflow/`](../../../../workflow/pom.xml) 负责**。

## 入口、运行形态与文件分工

| 文件 | 职责 |
|---|---|
| [`dsh-plugin.mjs`](../../../../plugins/campus-agent/src/dsh-plugin.mjs) | DSH 入口：导出 `name = 'campus-agent'`、`inject = ['tools']`，在 `apply(ctx, config)` 中创建 `PublicApi` 与 `PrivateStore`，用 `defineTool` 注册工具 `campus_chat({ text })`；首次调用才惰性加锁，同一进程内调用通过 promise 链串行执行 |
| [`cordis.patch.yml`](../../../../plugins/campus-agent/cordis.patch.yml) | 包内 `dsh.bundle.patch` 声明，把插件加入 DSH 组合配置 |
| [`dsh-runtime.mjs`](../../../../plugins/campus-agent/src/dsh-runtime.mjs) | 用真实 Cordis `Context` + Loader 加载系统提示、工具、原生执行器与插件，供 `scripts/verify-dsh.mjs` 与 `scripts/dsh-cli.mjs` 使用；不调用任何外部模型 |
| [`cli.cjs`](../../../../plugins/campus-agent/cli.cjs) | 独立命令行入口，用 readline 驱动同一 `Conversation` 适配层，无需 DSH SDK |
| [`conversation.cjs`](../../../../plugins/campus-agent/src/conversation.cjs) | 澄清、整点时段解析、身份绑定、预览确认、`COLLECTING → READY → UNKNOWN` 状态机与重放口令 |
| [`api.cjs`](../../../../plugins/campus-agent/src/api.cjs) | `PublicApi`：校验基址与 Token、限制允许路径、按操作拼装请求并分类确定失败/结果未知 |
| [`store.cjs`](../../../../plugins/campus-agent/src/store.cjs) | `PrivateStore`：`proper-lockfile` 排他锁、原子写状态文件、校验目录边界，不持久化 Token |

运行依赖声明在 [`package.json`](../../../../plugins/campus-agent/package.json)：Node.js `>=24.9.0`、DSH `0.2.2-rc.5`、Cordis `4.1.0`、`proper-lockfile` `4.1.2`。所需环境变量为 `CAMPUS_API_BASE_URL`、`CAMPUS_API_TOKEN`、`CAMPUS_AGENT_STATE`（或 `CAMPUS_AGENT_STATE_DIR`）；插件不保存外部 LLM 密钥。

## 澄清、确认与提交状态机

~~~mermaid
stateDiagram-v2
  [*] --> COLLECTING: 收到文本（先拒空、超长与凭据样式文本）
  COLLECTING --> COLLECTING: 缺日期/整点/空间/座位、用途或审批动作→追问或给出候选
  COLLECTING --> READY: 条件完整→生成预览与 UUID 幂等键并落盘
  READY --> COLLECTING: 修改条件→清空旧 args 与 key 后重新解析
  READY --> UNKNOWN: 用户确认→先把 UNKNOWN 与 key/args 写入存储，再发 HTTP
  UNKNOWN --> [*]: 明确成功→记录 last、清空 pending
  UNKNOWN --> UNKNOWN: 结果未知或重放遇 401/403→保留原 key/args
  UNKNOWN --> [*]: 明确业务拒绝→清空 pending，记录错误信息
~~~

1. **输入前置拒绝与身份绑定**：空文本、超过 `2500` 字符或含 `Bearer …`、`密码/令牌/token: …` 等凭据样式的文本在落盘前即被拒绝。打开会话时调用 `api.me()`，把当前 API 基址、`accountType`、`accountId`、`loginName` 绑定到状态文件；若存储中的绑定与当前环境/账号不一致，或读到缺少绑定的旧状态，直接拒绝继续；用户问“我的身份/我是谁”时只返回当前公开授权摘要。
2. **澄清缺项，不擅自补默认值**：仅说“订教室/预约教室”而没区分整间与单个座位时先追问；缺日期或起止时间时要求明确“北京时间”的日期与整点区间，**不提供默认日期或时段**；缺空间或座位时基于公开的余位、空间或座位图接口给出候选。整教室申请只能从本人可申请的目录中选；用户说“再约/再订/同席”时先通过公开接口读本人原预约，复用原 `studyRoomId` 与 `seatId`，但仍要求给出新的日期与整点区间。
3. **整点与日期严格解析**：日期只接受字面量 `YYYY-MM-DD`，或按 `calendar().serverTime` 对应的中国日期解析“今天/明天/后天/大后天”；时间只接受整点（如 `9`、`9点`、`09:00`），并按 `dateT00:00:00+08:00` 加整点小时数换算时刻。“下午/晚上”按语境加 12；“大概/大约/左右/或者/还是/约”等不确定措辞、额外时钟证据、`:30`、结束不晚于开始、跨度超过 24 小时均拒绝。用途文本“用途：…”按原文保留，不改写。
4. **READY 预览与确认**：条件齐全后先生成可读预览和 `crypto.randomUUID()` 幂等键并持久化为 `READY`；用户此时若改动任一条件，旧的 `args` 与 `key` 立即作废并回到澄清。确认口令为“确认/确认提交/是的/提交”等；重复确认且没有待提交项时只复述 `last` 结果，**不会创建第二笔业务**；取消、重新开始、放弃只丢弃本地草稿，对整教室申请与报修单不支持口语化的撤销/撤回。
5. **允许的写操作**：

| 业务类型 | 调用路径 | 关键参数 | 备注 |
|---|---|---|---|
| 个人座位预约 `seat` | `POST /student/reservations` | `seatId`、`usageDate`、`startAt`、`endAt` | 使用生成的 `Idempotency-Key`；遵守 M1 自身规则 |
| 整教室申请 `classroom` | `POST /workflow/classroom-applications` | `roomId`、`startAt`、`endAt`、`purpose` | 只能选本人可申请的教室；时间规则按 M2，不额外套用 M1 的单笔时长上限 |
| 报修新建 `repair` | `POST /workflow/repairs` | `roomId`、`title`、`description` | 与其他写操作一样先确认再提交 |
| 申请审批动作 `classroom-action` | `POST /workflow/classroom-applications/{id}/{initial-approval\|final-approval\|rejection\|sync}` | 申请编号与按动作所需说明 | 仅 `sync` 不带正文；口语“初审通过/终审通过/驳回申请/核对申请”映射到此 |
| 报修处理动作 `repair-action` | `POST /workflow/repairs/{id}/{assignment\|start\|completion\|acceptance\|sync\|evaluation}` | 工单编号、维修员或评价分值与说明 | 派单/改派、开工、完工、验收通过、核对报修、评价；确认前先按记录返回的 `allowedActions` 校验 |

读取类请求（本人预约、申请、报修、管理员/被派单范围列表、单条详情与可派维修员）直接查询公开 API，不生成幂等键，也不改变状态。

## 回执分类、UNKNOWN 与私有状态存储

- **客户端约束（[`api.cjs`](../../../../plugins/campus-agent/src/api.cjs)）**：基址只允许 `http/https`，禁止内嵌凭据、查询串或片段；明文 `http` 仅允许回环地址（`127.0.0.1`、`localhost`、`[::1]`），路径只允许为空、`/`、`/api/v1` 或 `/api/v1/`，并规范化为 `origin + /api/v1`；Token 必填且禁止换行。请求带 `15s` 超时、`redirect: 'error'`，路径白名单限定为 `/student`、`/classroom-booking`、`/workflow`、`/admin/rooms`、`/auth/me` 前缀；对象编号只接受 `[A-Za-z0-9_-]{1,64}`；写请求才附加 `Idempotency-Key`。
- **结果分类**：

| 响应/异常 | 判定 |
|---|---|
| 非 GET 请求遇到网络失败、超时、JSON 解析失败或响应信封不合法 | `uncertain = true`（结果未知） |
| 非 GET 请求返回非 2xx，或 HTTP 成功但 `code !== 0`，且 HTTP 状态 `>=500` 或 `408` | `uncertain = true` |
| 明确的业务拒绝（如 `403 / 10003`、参数校验失败等 `4xx`） | 确定失败（`uncertain` 不存在），清空 `pending` 并记录 `last = error.data` |
| HTTP `200/201/202` 且 `code === 0`，但 `data.id` 缺失、非字符串或为空白 | **仍判为 `uncertain = true`**（写操作已到达服务端却拿不到业务编号） |
| GET 请求失败 | 不是写结果，不进入 `UNKNOWN` 重放流程 |

- **先落 UNKNOWN 再发送**：提交前先把 `pending.phase = 'UNKNOWN'` 连同原 `args`、原 `key` 原子写入状态文件，再发出 HTTP 请求。成功时写入精简后的 `state.last` 并删除 `pending`；若返回记录 `syncStatus === 'PENDING'`，成功消息会提示跨模块同步仍待确认。进入 `UNKNOWN` 后，只有精确的“重试 / 核对 / 重试原操作 / 确认重试”才以**完全相同的 `key` 与 `args`** 重放一次，其他文本被拒绝且不得改动待核对内容，即使重放遇到 `401/403` 也继续保留 `UNKNOWN`。
- **私有状态文件（[`store.cjs`](../../../../plugins/campus-agent/src/store.cjs)）**：默认路径为 `CAMPUS_AGENT_STATE`，否则位于 `CAMPUS_AGENT_STATE_DIR`（默认仓库下 `.run/campus-agent/`）的 `session.json`；目录必须包含 `.run` 段且状态文件必须位于其中。使用 `proper-lockfile`（`retries: 0`、`stale: 300000`、`update: 10000`）实现跨进程排他，只有持锁者能读写；旧状态不存在按 `{}` 处理，其他读取错误直接失败而不覆盖原文件；保存时先写同目录 `<file>.<uuid>.tmp`（权限 `0600`）再原子重命名。文件中不保存 Bearer 或 Token。

## 反例：HTTP 返回成功却缺少业务编号，或想换账号重试

- **触发条件**：提交整教室申请或报修时，服务端已创建记录，但代理收到的响应是 HTTP `200/201/202`、`code === 0` 却缺少 `data.id`（或 `id` 为空串），或者连接在响应前中断。
- **代码行为与保留事实**：
  1. `api.cjs` 不会把“HTTP 成功”当成业务成功，而是返回带 `uncertain: true` 的失败；`conversation.cjs` 在发起请求前已落盘的 `UNKNOWN` 状态保持原 `key`、原请求体不变；
  2. 用户再来一句“帮我再提交一次”不会被当成新单；只有精确重放口令才会用同一幂等键重试原请求，由服务端幂等记录回放或确认结果；若用户改口要换账号、换 API 环境或另造新键，身份绑定检查与状态机都会阻止；
  3. 过程里若用户输入形如 `Bearer xxx` 或“密码：…”的内容，会在解析前被拒绝，既不会写入 `session.json`，也不会被带入任何请求；
  4. 全部状态与锁都在 `.run/campus-agent/` 之下；即使 CLI 与 DSH 两个进程同时操作，也由 `proper-lockfile` 的排他锁保证同一时刻只有一个持有者，重开后可凭持久化的 `UNKNOWN` 与 `key` 继续核对。

## 源码与可复跑验证

- **核心源码**：[`dsh-plugin.mjs`](../../../../plugins/campus-agent/src/dsh-plugin.mjs) · [`dsh-runtime.mjs`](../../../../plugins/campus-agent/src/dsh-runtime.mjs) · [`conversation.cjs`](../../../../plugins/campus-agent/src/conversation.cjs) · [`api.cjs`](../../../../plugins/campus-agent/src/api.cjs) · [`store.cjs`](../../../../plugins/campus-agent/src/store.cjs) · [`cli.cjs`](../../../../plugins/campus-agent/cli.cjs) · [`cordis.patch.yml`](../../../../plugins/campus-agent/cordis.patch.yml) · [`README.md`](../../../../plugins/campus-agent/README.md)
- **单元测试与 DSH 冒烟**：
  ~~~powershell
  npm.cmd --prefix plugins/campus-agent ci --ignore-scripts
  npm.cmd --prefix plugins/campus-agent test
  npm.cmd --prefix plugins/campus-agent run test:dsh
  ~~~
  `test` 运行 `node --test test/*.test.cjs`，共 3 个文件、26 条用例：[`api.test.cjs`](../../../../plugins/campus-agent/test/api.test.cjs)（4 条：创建/动作必须带业务编号、基址与路径约束、确定拒绝与未知结果的分类、真实 HTTP 丢回执后的同键重放）、[`conversation.test.cjs`](../../../../plugins/campus-agent/test/conversation.test.cjs)（21 条：歧义追问、预览确认与重复确认、再约、整点/歧义时间/用途原样、缺编号进入 `UNKNOWN` 重放、M2 规则、报修动作、绑定与凭据拒绝等）、[`store.test.cjs`](../../../../plugins/campus-agent/test/store.test.cjs)（1 条：双进程互斥与 `UNKNOWN` + 幂等键跨重启保留）。`test:dsh` 运行 [`scripts/verify-dsh.mjs`](../../../../plugins/campus-agent/scripts/verify-dsh.mjs)，在本地合成回环服务上走真实 Cordis/DSH 工具链路，共 6 项检查，不需要模型或网络密钥。
- **需显式开启的联调脚本（会写入测试数据，不要在演示库随手执行）**：
  - 代理全链路网络验证：[`scripts/verify-network.cjs`](../../../../plugins/campus-agent/scripts/verify-network.cjs) 需 `CAMPUS_AGENT_NETWORK_VERIFY=true`、基址精确为 `http://127.0.0.1:28181`（可带 `/api/v1`）及 `CAMPUS_AGENT_VERIFY_SECRETS`，会通过公开 HTTP 管理接口创建带标记的临时账号/教室/角色并做 M1/M2/M3 回执丢失、重启重放与完整报修链，报告落在 `.run/campus-agent/network-<marker>/verification.json`。
  - M1 生命周期与定时行为验证：根目录 [`scripts/verify-agent-m1-lifecycle.cjs`](../../../../scripts/verify-agent-m1-lifecycle.cjs) 需 `RUN_AGENT_M1_INTEGRATION=true`、专用 MySQL/Redis 端口、`DB_NAME` 与 `DELIVERY_EXPECTED_DATADIR` 等环境，运行 `AgentLifecycleIntegrationTest`（3 条测试）并输出至 `.run/campus-agent/m1-verification/`。
  - CI 在 [`scripts/ci/build.cjs`](../../../../scripts/ci/build.cjs) 中接入 `campus-agent` 安装、单测与 DSH 冒烟，并由 [`scripts/ci/agent-network.cjs`](../../../../scripts/ci/agent-network.cjs) 用不可变候选副本执行网络验证。
- **需求与设计背景**：[`会话业务代理-需求文档.md`](../../../../docs/Requirement/会话业务代理/会话业务代理-需求文档.md) · [`会话业务代理.md`](../../../../docs/development/业务代理/会话业务代理.md)。

---

上一页 [前端应用（web）](12-前端应用（web）.md)　|　下一页 [数据库结构与数据演进](14-数据库结构与数据演进.md)
