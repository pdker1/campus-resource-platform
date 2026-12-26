# 本机隔离联调环境

本环境用于 M2 整教室审批、M3 维修工单与 M1 预约服务的真实 HTTP 联动，以及预约上限、管理授权和本机 SMTP 投递验收。正式前端可在本机操作。环境数据与凭据保存在被 Git 忽略的 `.run/` 目录，使用独立 MySQL / Redis 进程和两套业务数据库。

本轮交付范围为 Windows 本机回环网络上的隔离联调，服务和页面供本机访问。跨机器部署、CI 平台接入及正式环境发布沿后续部署任务另行配置与验证。

| 进程或入口 | 地址或名称 |
|---|---|
| 页面与同源 API | http://127.0.0.1:18081/login |
| M1 预约服务 | 127.0.0.1:18080 |
| M2 整教室审批 / M3 报修工作流 | 127.0.0.1:18082 |
| 独立 MySQL / Redis | 127.0.0.1:13306 / 127.0.0.1:16379 |
| M1 / 工作流数据库 | fudan_reservation_integration / fudan_workflow_integration |
| 本机测试 SMTP / 收件页面 | 127.0.0.1:12525 / http://127.0.0.1:18025/ |

## 启动与自动验收

需要 Java 8、Maven、Node.js、MySQL 8 的客户端和服务端、Redis 及 Nginx 可执行文件。项目已有 `.tools/m2` 时沿用该 Maven 缓存，`-Offline` 可离线构建。前端依赖先按[项目说明](../../README.md#2-环境与安装)安装。

项目根目录执行以下命令，按实际安装位置传入服务端路径。脚本自动准备全新的专用库、样例与随机凭据，并构建、启动两个服务和前端代理。`-Verify` 运行真实网络验收，实例随后继续运行，供人工查看。

```powershell
./scripts/start-maintenance-test-env.ps1 `
  -MysqlExe 'C:/Program Files/MySQL/MySQL Server 8.0/bin/mysql.exe' `
  -MysqldExe 'C:/Program Files/MySQL/MySQL Server 8.0/bin/mysqld.exe' `
  -RedisExe 'D:/Program Files/Redis-x64-5.0.14.1/redis-server.exe' `
  -NginxExe 'C:/实际安装目录/nginx.exe' `
  -Verify
```

已备齐 Maven 依赖时可加 `-Offline`。已有隔离构建时可加 `-SkipBuild`。已有运行实例需加载新制品时加 `-Refresh`，只重启清单中归属正确的应用和前端，保留数据库及 Redis。Java 构建使用 `.run/maintenance-network/build-source/<标识>/<模块>/` 源码副本，制品存入 `.run/maintenance-network/build/<模块>/target/`；前端构建输出到 `.run/maintenance-network/frontend-build/`。这些构建不写入默认 `server/target`、`workflow/target` 或 `web/dist`。

只有前端变化时，可先按该隔离输出路径构建，再运行`node scripts/maintenance-test-env.cjs frontend-refresh`。此入口核实本环境Nginx归属，复制新资源后原子替换入口，保留打开窗口仍可能使用的旧指纹资源；不重启M1、M3或存储。浏览器中正在进行的人工验收应先结束，再刷新页面使用新版本。

脚本核对实际监听 PID、进程可执行文件、启动时刻与实例归属，Nginx 同时核对控制进程及监听进程关系；专用端口被未登记或身份不符的进程占用时停止并报告。存储准备、网络验收还核对 MySQL 实际数据目录。它为首次空库装载当前结构和样例，后续启动保留该环境数据；已存在但缺少维修表的测试库会提示按[本次迁移](../../scripts/migrate-room-maintenance.ps1)升级。已初始化的专用 M1 库会按顺序执行管理授权、预约上限和邮件队列的独立迁移；不会重放样例或覆盖已调整参数、撤销的授权。

运行时使用 `.run/maintenance-network/` 中的 Jar 和前端快照，后续源码打包不会替换当前页面资源。运行清单记录两个 Jar 和前端入口的 SHA-256。这里的构建、部署、验收命令可由之后选定的 CI 平台调用，本轮验证范围为本机隔离环境。

## Web 校园助手（可选）

登录后的学生端和管理端页面右下角提供“校园助手”悬浮抽屉，意图解析由 workflow 的 `/api/v1/workflow/assistant/interpretations` 调用官方 DeepSeek；所有写操作必须在确认卡片上确认后复用原有公开接口。`scripts/maintenance-test-env.cjs` 沿用 `assistantEnvironment()`，只把父进程非空的 `DEEPSEEK_API_KEY / DEEPSEEK_BASE_URL / DEEPSEEK_MODEL / DEEPSEEK_CONNECT_TIMEOUT_MS / DEEPSEEK_READ_TIMEOUT_MS` 传给隔离 workflow，不传给 M1；未配置 Key 时助手提示“尚未配置模型服务”，不影响现有业务页面。配置与安全边界见[前端大模型助手](../../docs/development/业务代理/前端大模型助手.md)。

## 重跑与停止

```powershell
node scripts/verify-maintenance-network.cjs
node scripts/verify-maintenance-recovery.cjs
node scripts/maintenance-test-env.cjs down
```

网络验收与响应丢失恢复验收分别运行，后者会重启本环境 M3。停止命令先检查全部监听进程归属，再退出该环境的 Nginx 和应用，并关闭独立存储。数据目录继续保留，再次运行启动脚本即可复用。需要使用新的最终构建时，先停止，再运行启动脚本。

每次验收使用独立前缀的学生、管理员、空间和工单，网络及响应丢失恢复结果分别写入 `network-verification.json` 与 `recovery-verification.json`。调度在该专用 M1 实例中关闭，已签到夹具使用当前时间，已有预约取消、通知和资源来源由实际 HTTP 操作产生。已完成的验证结果与升级保留记录见[本轮验证](../../docs/development/M3报修/08.M3维修联动.md#本轮验证记录)。

## 人工查看

已有完整隔离实例、只需更新工作流制品时，将新构建放入 `.run/maintenance-network/build/workflow/target/` 后运行 `node scripts/maintenance-test-env.cjs workflow-refresh`。该命令先核实监听和数据库目录归属，再替换工作流 Jar、更新运行清单并检查该进程健康状态。

要复验派单、双角色开工与验收、一次评价及验收回执丢失恢复，在上述命令结束后单独运行 `node scripts/verify-repair-lifecycle-network.cjs --recovery`。该命令在回环端口 18084 模拟回执丢失并重启隔离工作流，恢复直连后再进行页面操作。报告在 `.run/maintenance-network/repair-lifecycle-network-verification.json`，本轮专用报修人、协调人员、维修员及 A / B 教室在 `.run/repair-lifecycle-manual-accounts.json`。24 小时升级使用 `node workflow/scripts/verify-repairs.cjs` 的受控时钟与真实数据库用例核对。

基础网络验收的 `.run/maintenance-network/manual-test-accounts.json` 保存专用登录信息和 roomId，对应的两个预约号在同目录 `network-verification.json` 的 `fixture.signedReservationId`、`fixture.futureReservationId`。该教室最后保留人工停用，可用于核对维修验收后人工状态仍生效。

演示完整生命周期时，使用[生命周期验证](../../scripts/verify-repair-lifecycle-network.cjs)生成的 `.run/repair-lifecycle-manual-accounts.json`，选择 `rooms.A` 和同一文件的 `actors.reporter`、`actors.coordinator`、`actors.worker`。三个账号分别在独立浏览器会话登录。报修人在 A 教室新建工单，协调人员按同一工单号指派该维修员，维修员开工并提交完工。协调人员验收后，报修人评价并刷新 A 教室，核对座位恢复可约。

| 人工核对点 | 预期结果 |
|---|---|
| 学生提交报修 | 返回稳定工单编号，我的报修可查询该记录 |
| 同室追加工单 | 维修中学生新建被拒绝，管理员仍可追加同室工单，分别保留维修来源 |
| 协调人员派单，指定人员开工 | 派单后座位仍可约。确认进入维修后，学生候选隐藏该空间，未结束个人预约取消并释放占用 |
| 查阅已有预约及模拟邮件 | 已签到预约保留签到时刻，通知结束使用；未来预约说明取消及释放，资源取消保持原分类 |
| 提交完工 | 工单待验收，空间继续受维修限制 |
| 验收通过 | 只结束本工单来源，其他维修来源或人工停用继续决定资源可用性 |
| 超时及评价 | 系统管理员可查已升级且尚未完工的工单；成功验收后原报修人可提交评价，刷新后评分和意见仍可见 |
| 报修与资源页面刷新 | 工单状态与 M1 当前有效资源状态对应，已取消预约继续保留历史 |

发生结果待核对时，获授权的用户在原工单使用“核对并重试同步”。明确拒绝会保留原因，核对仅查询 M1 已有结果。创建请求结果待确认时，报修人在原表单使用“核对本次提交”，沿用原创建标识和内容。旧工单保留原处理方式和维修来源，联动语义见[维修写回契约](../../docs/development/M3报修/08.M3维修联动.md#跨进程接口)。

应用日志、存储日志和本次网络检查结果都在 `.run/maintenance-network/`。凭据清单保存在本机忽略目录。原有 8081 本机部署入口按[既有部署说明](../README.md)使用，其代理已增加 `/api/v1/workflow/` 到 8082 的转发。

## 预约邮件实际收件与故障复验

普通应用默认关闭真实 SMTP。本隔离启动脚本仅对自己的 M1 实例打开预约邮件，并固定连接本机 `127.0.0.1:12525`。收件器只接受 `example.invalid` 测试地址，保存 EML 和索引，不转发到任何外部服务器；网页 `http://127.0.0.1:18025/` 可直接核对收件。找回码及账号通知仍只形成站内审计记录。

该演示 M1 关闭业务到期扫描，保留供人工操作的夹具；通过真实 HTTP 停用资源或资格，仍会触发取消并自动投递邮件。下面的邮件专项另启 Spring 测试实例，使用独立业务时钟，让后台扫描与投递线程自动处理同一笔预约的 −15 / +10 / +15 分钟三个节点。

```powershell
node scripts/verify-booking-email.cjs
node scripts/verify-booking-email-network.cjs
```

执行前按上面的启动命令配置 MySQL / Java 可执行路径；直接运行 Node 时沿用 `INTEGRATION_MYSQL_EXE`、`INTEGRATION_JAVA_EXE` 环境变量。两个命令依次运行。前者在专用 `fudan_reservation_email_it` 库和独立 Redis 前缀下，核对自动生成的三封 EML、释放的座位和一笔违约；另用显式投递测试重试、失效抑制和 SMTP 故障。后者通过真实 M1 HTTP 取消独立预约、丢弃本机 SMTP 最终确认、实际重启 M1 并核对 UNCERTAIN 持久化，再显式接受重复风险重试。故障只针对当次随机收件人前缀，结束后恢复正常接收。

验证结果分别写入 `email-verification.json`、`smtp-network-verification.json`，收件证据在 `mailbox/index.json` 和对应 EML。`smtp-test-accounts.json` 提供后者的专用账号及邮件标识，用于登录管理邮件页面复核。SMTP 已接收与本机实际收到分别核对，均不代表学生已读。详细状态语义见[预约邮件真实投递](../../docs/development/公共层/11.预约邮件真实投递.md)。

## 参数、权限及人工样例

```powershell
node scripts/verify-stage3-policy-access.cjs
```

该命令在同一隔离实例通过真实 HTTP 验证四小时边界、调高调低与原单重放、学生条件与教室范围取交集、运营只读、直接访问 M3 的处理范围及现有会话重新分配教室后立即生效。结束时恢复全局上限为4，保留两处启用公共空间与专用账号。去敏报告在 `.run/maintenance-network/stage3-policy-access-verification.json`；系统管理员、学生、运营只读、教室管理员的随机凭据及 A / B 教室标识仅在 `.run/stage3-manual-accounts.json`，历史每次运行按前缀归档到 `.run/maintenance-network/stage3-runs/`。

系统管理员从管理工作台可打开「系统参数」与「角色与管理账号」。教室管理员最终仅分配 A，具有全校维修读取能力但只能处理 A；运营账号可读两处空间和统计，修改及敏感邮件记录均被拒绝。样例中的长预约用于核对调低上限后原单继续保留，不表示允许按当前上限再次新建同样长的预约。具体页面与拒绝条件见[预约上限](../../docs/development/M1座位/09.全局单笔预约上限.md)和[管理授权](../../docs/development/公共层/10.管理角色与教室授权.md)。

最终刷新与运行状态分别记录在 `.run/maintenance-network/stage3-data-preservation.json`、`stage3-runtime-verification.json`：前者核对原有23张表的全部行保持不变，后者核对监听归属、健康状态及构建 / 运行快照 / 实际页面入口的哈希一致。它们是本机验证结果，不代表外部平台或生产邮箱已经配置。

## 整教室预约与既有隔离库升级

已有上述隔离实例时，使用相同的可执行文件参数运行 `scripts/start-maintenance-test-env.ps1 -Refresh -Offline`。该命令从当前源码构建前后端，核实监听进程与专用目录的归属，复用现有 MySQL、Redis 和本机收件目录，再刷新应用进程。M1 启动前运行 `scripts/migrate-classroom-booking.ps1 -Apply`，工作流启动时补建 M2 申请表。已有教室的整室借用开关默认关闭，管理员须逐间开启并单独授予账号申请资格。

```powershell
node scripts/verify-classroom-booking-network.cjs --recovery
```

此命令会建立本轮专用角色、申请和 A / B 教室，核对 HTTP 审批、个人占用保护及回执丢失后的恢复。故障段临时使用 `127.0.0.1:18084` 并重启本隔离工作流，结束后恢复直连。请等命令结束后再进行页面操作。去敏报告位于 `.run/maintenance-network/m2-network-verification.json`。本机人工账号、房间和申请标识保存在 `.run/m2-manual-accounts.json`。

系统管理员从「角色与管理账号」设置申请资格，在教室详情设置整室借用开关。申请者从「整教室申请」提交并查看本人记录。已分配该教室的初审者与另一系统终审者分别从「整教室审批」处理申请。批准后可用学生账号查看个人预约，核对批准时段及相邻时段的座位可用性。
