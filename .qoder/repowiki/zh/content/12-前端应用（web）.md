# 前端应用（web）

[Wiki 首页](01-项目总览与运行架构.md)

## 如何从找座页面追到后端？

`web/` 是单一 Vue 3 + TypeScript 工程，同时承载学生端、管理端与匿名教室签到屏。页面和共享工具只做展示与交互前校验；**座位能否创建预约、整室占用是否生效、房间是否因维修下架，最终都由 M1（`server/`）在事务内裁决**。前端把服务端响应信封和错误码当作唯一事实来源，不做自动写重试，也不在本地伪造占用。

## 工程结构与请求分层

| 层次 | 主要位置 | 职责与边界 |
|---|---|---|
| 页面 | [`views/student/`](../../../../web/src/views/student/StudySpacesView.vue)、[`views/admin/`](../../../../web/src/views/admin/DashboardView.vue)、[`views/display/`](../../../../web/src/views/display/RoomDisplayView.vue) 与共享视图 | 渲染筛选、表单、记录与展示屏；通过领域 API 模块取数与提交 |
| 路由与会话 | [`router/index.ts`](../../../../web/src/router/index.ts)、[`stores/session.ts`](../../../../web/src/stores/session.ts)、[`App.vue`](../../../../web/src/App.vue) | 路由守卫控制入口与菜单可见性；会话仅保存在 Pinia 内存 |
| 请求与错误层 | [`api/client.ts`](../../../../web/src/api/client.ts)、[`api/errors.ts`](../../../../web/src/api/errors.ts) | 统一附加 Bearer、校验 `{code, message, data}` 信封、区分确定失败与结果未知 |
| 领域 API | `api/` 下 `account.ts`、`resource.ts`、`reservation.ts`、`classroom.ts`、`workflow.ts`、`access.ts`、`violation.ts`、`statistics.ts`、`student.ts`、`system.ts` | 只拼装请求路径、参数与幂等键，不复制后端业务规则 |
| 共享纯函数与组件 | `utils/`（如 [`permissions.ts`](../../../../web/src/utils/permissions.ts)、[`auth-feedback.ts`](../../../../web/src/utils/auth-feedback.ts)）、`components/`、`composables/useVisiblePolling.ts` | 权限落地页、时段与状态文案、可见性轮询等可单测逻辑 |

## 一次找座请求的完整链路

1. [`StudySpacesView.vue`](../../../../web/src/views/student/StudySpacesView.vue) 先经 [`resource.ts`](../../../../web/src/api/resource.ts) 取字典、可见空间与空间详情；再经 [`reservation.ts`](../../../../web/src/api/reservation.ts) 取预约日历、可选起止整点（`time-options`）、余位（`availability`）、座位图（`seat-map`），并调用 `createReservation(key, data)` 提交。
2. 两条调用都进入 [`client.ts`](../../../../web/src/api/client.ts)：Axios `baseURL` 为 `VITE_API_BASE_URL || '/api/v1'`、超时 `30s`、不携带 Cookie，请求拦截器附加 `Authorization: Bearer <token>`；响应必须是 `{code, message, data}` 信封且 `code === 0`，否则抛出 `ApiError`。
3. 开发环境由 [`vite.config.ts`](../../../../web/vite.config.ts) 在 `127.0.0.1:5173`（`strictPort`）代理：`/api/v1/workflow` 转发到 `DEV_WORKFLOW_PROXY_TARGET`（默认 `http://127.0.0.1:8082`），`/api` 与 `/actuator/health` 转发到 `DEV_PROXY_TARGET`（默认 `http://127.0.0.1:8080`）；生产环境由 Nginx 保持同样的前后端拆分。

~~~mermaid
flowchart LR
  View["StudySpacesView.vue"] --> Res["resource.ts\n字典 / 空间 / 座位"]
  View --> Resv["reservation.ts\n日历 / 时段 / 余位 / 创建"]
  Res --> Client["client.ts\nBearer + 信封校验 + 错误分类"]
  Resv --> Client
  Client --> Proxy["Vite 代理 5173 或 Nginx"]
  Proxy -->|"/api/v1/workflow/**"| Wf["workflow"]
  Proxy -->|"其余 /api/v1/**"| M1["M1 server（最终裁决）"]
  M1 -->|"ApiError（code / status / data）"| Client
  Wf -->|"ApiError"| Client
~~~

## 错误分类、会话失效与未知结果

| 服务端返回/异常 | 前端行为 | 依据 |
|---|---|---|
| `401 / 10002`（未认证、过期或凭据版本已推进）、`403 / 11002`（学生资格停用） | `shouldClearSession` 为真：若这期间 Token 未被新登录替换，清空 Pinia 会话并跳转 `/login?reason=expired` | [`errors.ts`](../../../../web/src/api/errors.ts)、[`session.ts`](../../../../web/src/stores/session.ts) |
| `401 / 11001`（登录账号或密码错误） | 仅提示错误，不清除当前窗口已有有效会话 | [`client.ts`](../../../../web/src/api/client.ts) |
| `403 / 10003`（无权限或越出教室范围），且请求路径不是 `/auth/me` | 保留登录态并提示错误，同时后台触发一次 `session.refresh()` 同步最新菜单/权限 | [`client.ts`](../../../../web/src/api/client.ts) |
| 响应带 `resultUncertain: true`，或无 HTTP 状态（网络断开），或 `503` | `isUncertain()` 判为“结果未知”：提示先核对结果，写请求保留原幂等键与待核对内容 | [`auth-feedback.ts`](../../../../web/src/utils/auth-feedback.ts) |
| 请求超时（`ECONNABORTED`） | 提示“请求超时，请先核对操作结果”，不自动重发；CSV 导入单独使用 `900s` 超时 | [`client.ts`](../../../../web/src/api/client.ts) |
| 明确的业务拒绝（如 `13001` 座位已被占、`10004` 不可见空间） | 展示服务端消息、解除待确认状态并丢弃当前 `pending`；不写入任何本地“已占用”状态，可用性由 `15s` 可见性轮询或重新查询刷新 | [`StudySpacesView.vue`](../../../../web/src/views/student/StudySpacesView.vue) |

## 路由守卫与纯内存会话

- **路由分组**：[`router/index.ts`](../../../../web/src/router/index.ts) 把 `/login`、`/account/recovery` 与匿名 `/display/:roomId` 放在无 `requiresAuth` 的入口；`/student/**` 统一要求 `accountType: 'STUDENT'`；`/admin/**` 要求 `ADMIN` 并按页面声明 `permission`（如 `statistics.read`、`resource.read`、`system.settings.manage`）或 `alternative`（`/admin/repairs` 允许 `repair.read` 或 `repair.work`）。
- **守卫顺序**：`beforeEach` 先检查会话是否已认证且账号类型匹配，不匹配直接送回 `/login`（管理端路由附带 `role=admin`）；随后 `await session.refresh()`，失败则中止导航；再放行或按 `canOpenPage(identity, permission, alternative)`、`canReview(identity)` 校验，未授权时落到 `managementLanding(identity)` 选出的首个可访问管理页，默认 `/admin/no-access`。这只是导航层过滤，**接口越权拒绝仍以 [`ManagementAuthorizationInterceptor.java`](../../../../server/src/main/java/com/fudan/reservation/security/ManagementAuthorizationInterceptor.java) 为准**。
- **会话仅存内存**：[`session.ts`](../../../../web/src/stores/session.ts) 只持有 `token`、`identity` 与 `invalidationReason`，明确禁止从 `localStorage`、`sessionStorage` 或共享 Cookie 恢复；浏览器刷新后必须重新登录或走找回/改密流程。`refresh()` 通过 `/auth/me` 更新身份，且仅在请求期间 Token 未变化时覆盖，避免旧响应写回新会话。退出登录与本人改密都会清空会话。
- **权限刷新与 403 恢复**：收到 `10003` 时后台调用 `session.refresh()` 使菜单和跳转目标与最新授权一致，但原始错误仍正常呈现给用户；`/auth/me` 自身失败不递归刷新。

## 幂等提交、轮询与教室展示屏

- **写操作幂等键**：`reservation.ts#createReservation(key, data)` 通过 `Idempotency-Key` 头提交个人预约，`classroom.ts#createClassroomApplication` 与 `workflow.ts#createRepair` 同样显式传入键。[`StudySpacesView.vue`](../../../../web/src/views/student/StudySpacesView.vue) 在确认提交时生成 `pending = { key: crypto.randomUUID(), input }`，随后重试或再次提交都复用同一个 `pending`；结果未知期间页面锁定编辑并保留该键，只有明确拒绝才清除 `pending`。这与 [预约、签到与违约闭环](06-预约、签到与违约闭环.md) 中 `request_key_hash` 幂等回放和“同键换参数返回 `409 / 10005`”的规则配套。
- **可见性轮询**：[`useVisiblePolling.ts`](../../../../web/src/composables/useVisiblePolling.ts) 默认 `15s` 一次，页面不可见（`document.hidden`）时暂停，切回可见立即触发一次；支持按下一整点边界缩短等待，并用 `running` 标志防止重入。找座、预约/违约/报修记录、整室申请与管理概览使用 `15s`；展示屏使用 `30s` 并按北京时间下一整点对齐。
- **匿名教室展示屏**：[`RoomDisplayView.vue`](../../../../web/src/views/display/RoomDisplayView.vue) 对应 `/display/:roomId`，不要求登录，直接调用 `GET /display/rooms/{roomId}`。每次读取前先清空旧码，避免整点切换或失败时继续显示过期签到码；用服务端 `serverTime` 校正时钟并计算 `validUntil`，仅在开放时段展示 6 位当前小时码，否则显示服务端提示文案；失败时只提供“重新加载”。

## 反例：刷新页面、连续点击提交或查询后座位刚被占

- **刷新页面后会话消失**：因为会话只在 Pinia 内存中，刷新 `/admin/rooms` 时 `session.isAuthenticated` 为假，守卫直接导航到 `/login?role=admin`，不存在“从本地存储偷偷恢复 Token”的路径。
- **结果未知时重复点击**：第一次提交已带着 `pending.key` 发出但响应丢失，`uncertain` 置真后 `locked` 同时锁住筛选、选座、取消确认与后台刷新，页面保留同一 `pending` 并提示使用「核对本次提交」；再次点击仍以同一 `Idempotency-Key` 和同一请求体重放，不会生成第二把键或中途换座位。只有明确失败才清空 `pending`；即使页面状态丢失，服务端幂等唯一索引仍是最终兜底。
- **查询结果与提交瞬间不一致**：余位和座位图查询只读不锁座，页面上的选中态不会产生数据库占用；若同座在提交前被他人抢占，M1 返回 `13001`，前端展示服务端失败并清空待确认项，不会在本地保留一个虚假的“已预约”；随后 `15s` 轮询或重新查询刷新可用性。筛选与不可约原因见 [为什么座位不可约](04-为什么座位不可约.md)。

## 源码与可复跑验证

- **核心源码**：[`package.json`](../../../../web/package.json) · [`vite.config.ts`](../../../../web/vite.config.ts) · [`main.ts`](../../../../web/src/main.ts) · [`App.vue`](../../../../web/src/App.vue) · [`router/index.ts`](../../../../web/src/router/index.ts) · [`stores/session.ts`](../../../../web/src/stores/session.ts) · [`api/client.ts`](../../../../web/src/api/client.ts) · [`api/errors.ts`](../../../../web/src/api/errors.ts) · [`api/reservation.ts`](../../../../web/src/api/reservation.ts) · [`api/resource.ts`](../../../../web/src/api/resource.ts) · [`api/classroom.ts`](../../../../web/src/api/classroom.ts) · [`api/workflow.ts`](../../../../web/src/api/workflow.ts) · [`StudySpacesView.vue`](../../../../web/src/views/student/StudySpacesView.vue) · [`RoomDisplayView.vue`](../../../../web/src/views/display/RoomDisplayView.vue) · [`useVisiblePolling.ts`](../../../../web/src/composables/useVisiblePolling.ts)
- **验证命令**：
  ~~~powershell
  npm.cmd --prefix web ci
  npm.cmd --prefix web test
  npm.cmd --prefix web run build
  ~~~
  `test` 运行 `node --experimental-strip-types --test tests/*.test.mjs`，共 11 个测试文件、40 条用例（如 [`study-spaces.test.mjs`](../../../../web/tests/study-spaces.test.mjs)、[`transport.test.mjs`](../../../../web/tests/transport.test.mjs)、[`permissions.test.mjs`](../../../../web/tests/permissions.test.mjs)、[`time-options.test.mjs`](../../../../web/tests/time-options.test.mjs)、[`reservation.test.mjs`](../../../../web/tests/reservation.test.mjs)）；`build` 先执行 `vue-tsc --noEmit` 类型检查，再由 Vite 产出静态资源。
- **测试边界**：仓库没有引入 Vitest、jsdom 或浏览器 E2E 框架；`node:test` 覆盖纯工具函数及通过 `vue/compiler-sfc` 编译后的 `StudySpacesView` 交互逻辑（含刷新竞态、断网保留与未知提交锁定）。页面布局、真实浏览器交互和展示屏显示仍需按 `./scripts/start-web.ps1` 启动后人工核验，测试套件不能替代浏览器验收。

---

上一页 [M3 报修工单与跨服务同步](11-M3-报修工单与跨服务同步.md)　|　下一页 [会话业务代理插件（campus-agent）](13-会话业务代理插件（campus-agent）.md)
