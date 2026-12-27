# 复旦大学预约系统

项目包括 M1 座位预约、M2 整室申请、M3 物业报修与公共层 D。按任务从[项目文档](docs/README.md)进入，按模块查[实际实现与复验](docs/development/README.md)，课程交付与待本人完成的事项见[课程入口](docs/delivery/README.md)。

## 第一次使用

### 默认启动演示环境

“启动项目”和“停止项目”默认操作本机演示环境。在 Windows 上准备 Java 8 JDK、Maven 3.9.16、Node.js 24.14.1、MySQL 8（客户端与服务端）、Redis（含同目录的 `redis-cli.exe`）和 Nginx。从项目根目录执行，首次检出先运行一次 `npm.cmd --prefix web ci` 安装前端依赖。

```powershell
node scripts/demo.cjs start
```

看到 `Demo ready` 后，打开[学生端](http://127.0.0.1:28081/login)或[管理端](http://127.0.0.1:28081/login?role=admin)。学生账号为 `2024001001`，管理员账号为 `campus_admin`。首次启动生成的密码保存在本机，可用以下命令查看。

```powershell
Get-Content -Raw -Encoding UTF8 .run/campus-demo/accounts.json
```

首次启动只装载 12 间教室、416 个座位和两个演示账号，预约、整室审批和报修记录从空列表开始。重复启动会复用已运行的实例。体验结束后执行：

```powershell
node scripts/demo.cjs stop
```

停止会关闭演示前后端、MySQL 和 Redis，保留账号及使用记录。停止后再次启动会从当前工作区构建前后端。演示数据库和日志位于 `.run/engineering-delivery/environments/demo/`。工具装在其他位置时，可将可执行文件加入 `PATH`，或设置 `DELIVERY_JAVA_EXE`、`DELIVERY_MYSQL_EXE`、`DELIVERY_MYSQLD_EXE`、`DELIVERY_REDIS_EXE`、`DELIVERY_NGINX_EXE`。

#### 智能助手（可选）

登录后的学生端和管理端共用壳右下角提供悬浮抽屉“校园助手”，由大模型理解自然语言、再由前端确定性引擎生成确认卡片；所有写操作必须在卡片上确认，并继续调用原有公开接口。模型配置只放在服务端进程环境：`DEEPSEEK_API_KEY`（启用助手时必填，未配置时助手提示“尚未配置模型服务”，其余功能不受影响），可选 `DEEPSEEK_BASE_URL`、`DEEPSEEK_MODEL`（默认 `deepseek-flash`）、`DEEPSEEK_CONNECT_TIMEOUT_MS`、`DEEPSEEK_READ_TIMEOUT_MS`。`scripts/demo.cjs` 与隔离联调脚本只把这些非空变量转发给 workflow 子进程；密钥不进入前端、构建产物、日志或版本库。行为与验证见[前端大模型助手](docs/development/业务代理/前端大模型助手.md)。

### 联调和单模块开发

需要联调时，按[隔离联调说明](deploy/local-integration/README.md#启动与自动验收)单独启动 `18081` 环境。联调实例使用 `.run/maintenance-network/`，其中的 `-Verify` 会创建测试教室和工单；用 `node scripts/maintenance-test-env.cjs down` 停止联调。调试单个模块见[开发启动](#3-开发启动)。

## 1. 工程范围

新接手先从 [AGENTS.md](AGENTS.md) 了解协作与验收，按 [CLAUDE.md](CLAUDE.md) 查项目规范，再从下表选本次任务的入口。

| 位置 | 负责什么，什么时候读 | 先打开 |
|---|---|---|
| `docs/` | 查已确认的需求、架构取舍、实施与复验、工程规范或课程交付。 | [按任务阅读](docs/README.md#按任务阅读) |
| `web/` | Vue 学生端、管理端和签到屏。排查页面时从路由定位 `src/views/`，再查 `src/api/` 发出的请求，前端回归在 `tests/`。 | [页面路由](web/src/router/index.ts) · [API 入口](web/src/api/README.md) |
| `server/` | M1 座位预约、签到、占用与资源状态，以及 D 的身份、资源、通知和管理审计。改业务时从接口进入 Java 服务和存储，再定位同模块集成测试。 | [应用入口](server/src/main/java/com/fudan/reservation/Application.java) · [M1 接口覆盖检查](scripts/check-api-coverage.py) |
| `workflow/` | 独立 Spring Boot 服务。M2 管整室申请审批，M3 管维修工单，用自己的库记录流程，跨服务调用 M1 核实授权、写回占用或维修来源；另提供 Web 助手的自然语言解释接口（只解析意图，不写业务）。 | [服务说明](workflow/README.md) · [工作流数据库结构](workflow/src/main/resources/schema.sql) |
| `plugins/` | 会话业务代理通过公开 API 操作 M1、M2、M3。修改中文对话或 DSH 接入时从插件说明进入。 | [campus-agent 运行与测试](plugins/campus-agent/README.md) |
| `prototype/` | 早期交互原型及演示资料。对照原始页面时读这里，现行页面实现见 `web/`。 | [原型说明](prototype/README.md) |
| `deploy/` | 查服务怎么接在一起。`nginx/` 放反向代理配置，`redis/` 放持久化配置示例，`local-integration/` 描述隔离联调，`ci/` 放平台工具版本、Maven 配置及候选文件选择规则。 | [本机部署](deploy/README.md) · [华为云部署](deploy/huawei/README.md) · [隔离联调](deploy/local-integration/README.md) · [CI 工具版本](deploy/ci/platform-tools.lock.json) |
| `scripts/` | 启动、迁移和验证的执行入口。`sql/` 放 M1 建表、种子和迁移 SQL，`ci/` 执行自动构建和门禁，`delivery/` 管理两库准备、版本发布与回退。 | [M1 库结构](scripts/sql/schema.sql) · [CI 构建](scripts/ci/build.cjs) · [发布与回退](docs/development/工程交付/02.独立环境发布与回退.md) |
| `.github/` | GitHub 推送和 PR 自动测试、构建与隔离部署。华为云主机拉取经验证的应用制品。 | [Actions 工作流](.github/workflows/campus-delivery.yml) · [CI/CD 接入与验收](deploy/huawei/CICD.md) |
| `.gitea/` | 查哪些 Git 事件触发 CI、哪些作业依赖构建和测试结果。 | [Gitea 流水线定义](.gitea/workflows/delivery-ci.yaml) |
| `.delivery/` | 记录候选输入模式。当前候选从选定的 Git 提交生成逐项输入清单，历史组装保留原基线记录。 | [当前提交的构建与核验](docs/development/工程交付/14.本机Git平台与交付流水线.md#按提交构建当前候选) · [输入模式](.delivery/candidate-inputs.json) · [历史基线](.delivery/business-baseline.json) |

**本机目录**中，`.tools/` 和 `.run/` 由 [.gitignore](.gitignore) 排除，新检出时可以没有这两个目录。

- `.tools/` 放本机工具与依赖缓存，例如 Maven 的 `m2/`、`npm-cache/`、Nginx 发行包和 `delivery-platform/` 下的 Gitea 工具。本机还留有早期生成模型或种子的辅助脚本。复现时按下节构建说明、[CI 工具安装脚本](scripts/ci/install-platform.ps1)或 [Nginx 部署说明](deploy/README.md)准备对应工具。
- `.run/` 保存本机隔离环境的实例状态、日志、制品和验收报告，`deploy/runtime/` 保存开发 Nginx 的运行文件。排查某次运行时先从[实施与验证索引](docs/development/README.md)找到对应测试或脚本，再读该次报告。
- `.git/` 保存当前检出的 Git 元数据。查工作区差异、提交及某文件的演进，用 `git status`、`git log` 和 `git show`。

登录从 `/login` 开始。学生、管理员、指定教室展示使用同一前端；维修和整室审批请求经 Nginx 转到 workflow，身份、最终资源状态和座位可用性由 M1 核实。

| 手上的问题 | 从实现走到验证 |
|---|---|
| 整室终审遇到已有个人预约 | [工作流审批](workflow/src/main/java/com/fudan/workflow/classroom/ClassroomService.java) → [M1 最终占用判定](server/src/main/java/com/fudan/reservation/service/resource/ClassroomBookingService.java) → [冲突集成用例](server/src/test/java/com/fudan/reservation/ClassroomBookingIntegrationTest.java) |
| 管理端报修操作或状态显示有误 | [维修记录页面](web/src/views/RepairRecordsView.vue) → [工单服务](workflow/src/main/java/com/fudan/workflow/RepairService.java) → [前端动作规则用例](web/tests/repair.test.mjs)和[工单用例](workflow/src/test/java/com/fudan/workflow/RepairServiceTest.java) |
| 隔离测试部署已启动，需核实跨模块行为 | [环境及端口说明](docs/development/工程交付/02.独立环境发布与回退.md) → [发布执行器](scripts/delivery/manager.cjs) → [跨模块 HTTP 验证](scripts/delivery/verify-module-network.cjs) |

## 2. 环境与安装

Java 8、Maven 3.9.16、Node 24.14.1，依赖精确版本见server/pom.xml、web/package.json及package-lock.json。

在项目根目录执行：

```powershell
mvn.cmd -f server/pom.xml verify
Set-Location web
npm.cmd ci
npm.cmd run build
npm.cmd test
Set-Location ..
```

若本机npm全局设为离线或配置了不可达代理，需要在自己的可联网环境完成npm ci；不要为本项目覆盖全局配置。本次验证使用项目内.tools缓存，工具和缓存不进入Git。

## 3. 开发启动

分别在两个终端的项目根目录执行：

```powershell
./scripts/start-server.ps1
```

```powershell
./scripts/start-web.ps1
```

打开 http://127.0.0.1:5173 。工作流路由 /api/v1/workflow/ 转至本地 workflow 服务，其余 /api/v1 和 /actuator/health 由 Vite 代理到 M1。完整两服务运行与复验见[隔离联调](deploy/local-integration/README.md)。

默认foundation配置允许在未初始化业务数据库时启动，仅用于基础工程验证；真实登录仍需要数据库和Redis。其GET /actuator/health只表示进程存活，采用Actuator原生`{"status":"UP"}`响应。实际登录联调应按下一节使用local配置，检查MySQL / Redis整体健康状态。探针不计入业务 API，不返回内部组件细节。

## 4. 本地存储配置

正式接入存储前，通过进程环境设置DB_HOST / DB_PORT / DB_NAME / DB_USERNAME / DB_PASSWORD和REDIS_HOST / REDIS_PORT / REDIS_DATABASE / REDIS_PASSWORD。默认库名fudan_reservation，连接UTC时区；实际口令不进入仓库。

```powershell
$env:DB_PASSWORD = '替换为本机数据库口令'
./scripts/start-server.ps1 -Profile local
```

也可将server/src/main/resources/application-local.yml.example复制为同目录application-local.yml，按文件说明配置，实际文件已忽略。启用local配置后，健康探针包含数据库及Redis连接的整体状态；缺失数据库、口令错误或服务不可达时应为DOWN，而不是伪装就绪。

首次准备全新专用数据库时，先核对目标库名和实际数据目录。下例只预览；连接身份、MySQL 可执行文件以及 `DELIVERY_EXPECTED_DATADIR` 由操作者为该环境提供。

```powershell
./scripts/initialize-database.ps1 -DatabaseName delivery_m1_test
```

显式 `-Apply` 才写入。M1 与 workflow 分库，正式种子不创建账号，首个系统管理员由专用 bootstrap 步骤以私有凭据建立；已授权的测试环境可另选 examples。原有数据走有版本与校验和的 upgrade。[数据库入口、历史模型和复验](docs/development/工程交付/数据初始化与版本演进.md)

2026-11-04 的 15 表和管理员／学生样例为早期本机初始化记录。正式库的基础初始化只写入基础种子。28081 演示环境会在首次启动时单独装载 12 间教室和 416 个座位。

## 5. 本机交付入口

2026-11-05按用户要求另行装载了30名独立演示学生及168笔历史预约，供运营统计展示；原账号、资源及预约保留，当前座位不受占用。来源、口径和可选脚本见[统计演示数据](docs/development/M1座位/统计演示数据.md)。这批历史样例不加入首次初始化或应用启动流程。

2026-11-06按官网「院系专业」栏目补齐院系选项，保留既有归属后共48项；数学楼宇名称去掉「模拟」后缀，内部ID与历史关联保留。已有库增量脚本、来源及验证见[院系字典同步](docs/development/公共层/院系字典同步.md)，不重新初始化数据库。

前端构建后，按[部署说明](deploy/README.md)使用Nginx。访问 http://127.0.0.1:8081 ，后端Jar仍独立运行。源码不包含Nginx二进制；本次验证下载的官方发行仅保存在被忽略的.tools目录。

## 6. 基础层使用约定

- 业务返回使用ApiResponse，分页使用PageResult，接口ID在VO中定义为String；没有将所有Long全局转换为字符串，统计计数仍为数值。
- PageQuery用于格式校验，必须由调用接口使用@Valid；业务输入使用DTO且未知写入字段拒绝，Entity不直接作为HTTP输入输出。
- Service采用接口及业务模块内impl实现，Mapper使用对应业务包和@Mapper。当前package-info.java声明模块边界，不提供空业务增删改查实现。
- 后端认证已接入Sa-Token及每Token独立版本绑定，每次受保护请求核对MySQL凭据版本、学生资格及身份范围。无效登录返回401，角色错误返回403，资格停用按11002处理。
- 前端会话只存Pinia内存，刷新即清除；路由守卫只做导航，服务端继续负责真实权限。请求层没有自动重试；预约重试必须由业务调用方复用原Idempotency-Key。
- 明确校验错误不清理当前登录；会话失效或资格停用才清理。提交结果不明保留错误数据供业务处理，不以超时推断事务回滚。
- local配置启动时补齐并每5秒扫描预约节点，业务视图每15秒、教室展示每30秒及整点边界查询；foundation不运行业务调度。所有GET只读，最终业务判断仍由后端完成。

## 7. 验证命令及边界

```powershell
mvn.cmd -f server/pom.xml verify
npm.cmd --prefix web run build
npm.cmd --prefix web test
```

后端基础集成测试覆盖统一错误、分页范围、未知字段、认证边界、结果不明及时间 / ID传输；前端基础测试覆盖响应识别、会话清理条件及结果不明标记。它们不替代预约并发、数据库事务、Redis故障、密码重置和1000条导入等后续业务验收。

2026-11-04已完成：Java8下Maven verify（7项通过）、前端类型检查及生产构建、前端基础测试（3项通过）、Nginx配置检查与8081入口验证。已验证代理可连接后端进程；深层路由可直接访问，未知API返回JSON错误。原临时工程检查页已按用户纠正改为统一登录入口，不保留三个并列入口；健康检查使用/actuator/health，不放在产品登录流程中。Element Plus采用按需引入，当前生产构建无大文件警告。

上述为基础阶段记录；第一阶段进一步验证密码、会话、验证码、真实存储及故障边界，运行方式见[实施说明](docs/development/公共层/01.登录与账号安全.md)。集成测试须显式设置RUN_AUTH_INTEGRATION=true与DB_PASSWORD，使用自动清理的独立测试账号，不改动初始化管理员或学生。

院系空间现已统一绑定校区 / 楼宇 / 楼层，求索实验室归属邯郸，致远自习室归属江湾（模拟位置）；筛选仍仅包含公共及本院系空间。既有库已完成保留ID的增量迁移，详情见[院系空间位置对齐](docs/development/公共层/院系空间位置对齐.md)。
