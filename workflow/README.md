# M2 / M3工作流服务

Java 8 / Spring Boot 2.7.18独立进程，默认端口8082。M2整教室申请和M3报修持久化在独立MySQL数据库，`schema.sql`只初始化本服务拥有的申请、审批事件和报修表。M1身份、资源与占用／维修状态均通过HTTP访问。

表内`id`为自增主键，API的`id`对应稳定唯一的`work_order_id`。启动升级会在专用库上取得迁移锁，将本轮初版字符串主键重命名为外部工单号，再补自增主键及同步状态，原编号、内容与幂等关系保留。各步按实际列判断，可在中断后重启继续，重复启动保持已有记录。

## 构建和启动

```powershell
mvn.cmd -f workflow/pom.xml verify
./workflow/start-workflow.ps1
```

脚本使用应用配置的 `WORKFLOW_PORT`，默认 8082。要在本次启动覆盖它，可运行 `./workflow/start-workflow.ps1 -Port 18082`。

当前本机可离线使用项目缓存构建。

```powershell
mvn.cmd -o '-Dmaven.repo.local=D:\project\big_pj\.tools\m2' -f workflow/pom.xml verify
```

启动前准备独立数据库与专用账号，设置进程环境。库名限定为`fudan_workflow`及其下划线后缀，专用账号仅授权该库。应用启动会执行自身建表语句。

| 环境变量 | 默认值/作用 |
|---|---|
| `WORKFLOW_DB_HOST / WORKFLOW_DB_PORT` | `127.0.0.1 / 3306` |
| `WORKFLOW_DB_NAME / WORKFLOW_DB_USERNAME` | `fudan_workflow / workflow` |
| `WORKFLOW_DB_PASSWORD` | 通过外部环境提供 |
| `WORKFLOW_DB_CONNECTION_TIMEOUT_MS` | 数据库连接等待默认10000毫秒，允许1000—60000毫秒；覆盖本机约5秒的首次安全握手 |
| `WORKFLOW_PORT / WORKFLOW_SERVER_ADDRESS` | `8082 / 127.0.0.1` |
| `M1_BASE_URL` | `http://127.0.0.1:8080` |
| `M1_WORKFLOW_SERVICE_TOKEN` | 与M1一致的服务凭证，只供服务端使用 |
| `WORKFLOW_CLASSROOM_SCHEDULING_ENABLED` | M2到期与待同步核对任务，默认true，每5秒扫描；受控测试可关闭 |
| `WORKFLOW_REPAIR_SCHEDULING_ENABLED` | M3待同步核对及新单24小时未完工升级，默认true，每5秒扫描；受控测试可关闭 |
| `DEEPSEEK_API_KEY` | 前端大模型助手解释接口的模型密钥，仅服务端读取；为空时接口返回503/10008 |
| `DEEPSEEK_BASE_URL / DEEPSEEK_MODEL` | `https://api.deepseek.com / deepseek-flash`；模型服务地址仅允许https或本机回环http |
| `DEEPSEEK_CONNECT_TIMEOUT_MS / DEEPSEEK_READ_TIMEOUT_MS` | 连接/读取超时默认`5000 / 30000`毫秒，取值范围见[前端大模型助手设计](../docs/design/业务代理/前端大模型助手.md) |

容器可用`docker build -t reservation-workflow workflow`构建，运行时提供上述环境。健康入口为`GET /actuator/health`，数据库连接参与整体状态。

## M2整教室申请

前缀为`/api/v1/workflow/classroom-applications`：本人申请／列表／详情／待审撤回，以及初审、终审、驳回和结果核对。资格、显式教室初审范围、当前系统终审及资源占用由M1真实HTTP协作；待审不占座，未知结果持久保留PENDING，用同一申请ID核对。M2 表按版本升级，启动时在工作流迁移锁内补齐人数列和撤回约束。旧单人数保留为空，旧客户端省略人数时按 1 人新建。

已确认规则、完整接口、截止与恢复语义、迁移和实际验收集中见[M2实施专题](../docs/development/M2整室/12.M2整教室预约.md)。可用`node workflow/scripts/verify-classroom.cjs`在已识别归属的本机隔离MySQL中复跑工作流测试；该入口使用专用测试库和隔离构建副本，真实跨服务网络另按专题第4节执行。

## M3报修HTTP入口

当前新单使用派单流程：CREATED→ASSIGNED→IN_REPAIR→AWAITING_ACCEPTANCE→ACCEPTED。协调管理员派单，实际指定且当前获权的维修员开工／完工，另一获权协调者验收；原报修人在确认验收后一次评价。原LEGACY工单按四态历史流程收尾，不追填经办人或升级期限。业务基线见[故障报修](../docs/Requirement/故障报修/故障报修-需求文档.md)，本轮契约、迁移和验证集中于[M3增量专题](../docs/development/M3报修/13.M3派单超时与评价.md)。

浏览器请求使用原M1登录的`Authorization: Bearer ...`，每次经M1的`/api/v1/auth/me`重新核验。学生创建前调用M1的本人资源读取接口核对空间存在及院系访问范围，管理账号使用管理资源读取接口。本人可查看本人工单；管理读取要求`repair.read`，创建及协调处理要求`repair.process`，按该项教室范围判断。新单执行使用`repair.work`及实际分派人；没有`repair.read`的执行者只能读自己当前获权教室中实际被分派的单。仅有`ADMIN`账号类型不能放行。角色/教室变更对现有Token下次请求生效，见[管理授权及两教室验收](../docs/development/公共层/10.管理角色与教室授权.md)。

| 请求 | 输入/结果 |
|---|---|
| `POST /api/v1/workflow/repairs` | UUID格式`Idempotency-Key`，JSON `{roomId,title,description}`；标题1—120字符、说明1—2000字符；创建或同键同内容回放返回201及原工单 |
| `GET /api/v1/workflow/repairs` | `scope=mine/managed/assigned/escalated`及`pageNo / pageSize`，默认1/20，最大100；返回`items,total,pageNo,pageSize` |
| `GET /api/v1/workflow/repairs/{id}` | 本人或管理员读取详情 |
| `POST /api/v1/workflow/repairs/{id}/assignment` | 当前教室协调者指定`assigneeAccountId`，只允许开工前派单或改派，不写M1或重置截止 |
| `POST /api/v1/workflow/repairs/{id}/start` | 新单由实际指定维修员进入维修，写M1的`IN_REPAIR`；旧单沿原处理权限 |
| `POST /api/v1/workflow/repairs/{id}/completion` | 新单由指定维修员提交完工待验收，M1维修限制继续保留 |
| `POST /api/v1/workflow/repairs/{id}/acceptance` | 当前教室协调者验收，不能是本单维修员；通过HTTP写M1的`ACCEPTED` |
| `POST /api/v1/workflow/repairs/{id}/sync` | 管理员核对并重试持久化的待同步动作 |
| `POST /api/v1/workflow/repairs/{id}/evaluation` | 原报修人提交`rating`1—5整数及可选`comment`，已确认验收后仅一次，同内容重放 |

使用统一`{code,message,data}`响应。动作完成返回200，M1响应失败或未确认时返回202、`code=0`，工单的`syncStatus=PENDING`并给出`pendingTarget / lastSyncError`。已确认的资源/工单业务拒绝返回409和工单数据，持久化为`syncStatus=REJECTED`并保持原业务状态，核对只GET读取，防止持续重发已拒绝指令。若M1已有目标状态或`ACCEPTED`，核对会清理原意图。先提交本地待同步意图，再执行网络调用；网络失败保留原工单编号及目标，重启后可继续核对。

M3使用`X-Service-Token`调用M1的`GET / PUT /internal/v1/rooms/{roomId}/maintenance-orders/{workOrderId}`，PUT内容为`{state:"IN_REPAIR"|"ACCEPTED"}`。核对已达到目标时直接确认，缺失或尚未达到时复用原编号PUT。M1的`ACCEPTED`终态优先，迟到请求不会重开工单。`lastSyncedAt / maintenanceBlocked / effectiveResourceStatus`是最近一次M1核对快照，其他工单或手动资源操作后的最新可用性继续以M1为准。

单元测试覆盖待同步先落库、HTTP失败核对重试、完工保持维修、终态防重开、本人权限及创建幂等。真实HTTP、独立数据库重启持久化与跨模块业务验收由隔离联调检查完成。

## 前端大模型助手解释接口

前提是浏览器已登录M1，请求使用 `Authorization: Bearer ...`，每次经M1 `/api/v1/auth/me` 核验。接口只做自然语言意图解析，不调用业务API、不读写数据库，也不接收令牌或幂等键。

| 请求 | 输入/结果 |
|---|---|
| `POST /api/v1/workflow/assistant/interpretations` | JSON `{text, context?}`，`text` 原始长度≤2500且去空白后非空，`context` 可选、去空白后≤2000字符的最小草稿上下文（仅 `kind/phase/action/rebook/fields`，`kind` 含 `seat/reservation-cancel/classroom/repair/classroom-action/repair-action`，`fields` 仅 16 个已知字段，含 `campus/building/floor` 位置引用与 `hasPower` 布尔插座条件，`roomId/campus/building/floor` 按安全引用校验（1—80 字符，拒绝控制字符及危险符号）；未知键、非法结构、内部参数、候选列表、座位图快照与凭据样式返回 `400 / 10001`）；严格拒绝请求体未知字段与凭据样式输入，返回 `{intent, action?, scope?, fields?, clear?, clarification?}` 白名单结果；未知模型意图归一为 `clarify`；模型未配置、异常或解析失败返回 `503 / 10008` |

发送给模型的内容只有当前北京时间、M1核验的账号类型、最小草稿上下文与用户文本；提示词和输出均按白名单约束，管理员账号不开放学生端个人座位查询、预约、同席再约与取消预约（提示词与前端均按角色拒绝并引导至预约管理或整教室／维修能力），学生端查座与个人座位预约支持 `hasPower` 插座筛选（`true` 有插座、`false` 无插座，仅这两个意图接受且须为布尔值，同席再约不支持），`cancel_reservation` 仅允许 `fields.id`（未给编号时不填，由前端列出可取消预约），`clear` 支持 `hasPower` 与 `floor`，`floor` 用于查座、个人座位预约、整室申请与可借教室查询并由前端按服务端 `floorLabel` 归一化匹配（如 `1F` 匹配“1楼／一楼／1层／1F”且不误匹配其他楼层），数值输出超出32位整数范围直接丢弃而不截断；教室名称引用与 `campus/building/floor` 位置引用仅允许查座／个人座位预约／整室申请（位置引用另含可借整间教室查询，同席再约沿用原教室），前端按服务端返回的教室位置元数据与楼层、插座条件筛选候选且无匹配时不回退全量或其他条件，候选编号/楼层确定性选择与教室座位图快照只在前端生成并重新调用既有公开只读接口校验；报修与维修员查询只接受编号。日志只记录HTTP状态、异常类名或固定提示文字，不记录用户文本、密钥或会话令牌。完整契约、安全约束与前端状态机见[前端大模型助手设计](../docs/design/业务代理/前端大模型助手.md)和[实施与验证](../docs/development/业务代理/前端大模型助手.md)。
