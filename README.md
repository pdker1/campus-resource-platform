# 复旦大学预约系统

项目包括 M1 座位预约、M2 整室申请、M3 物业报修与公共层 D。按任务从[项目文档](docs/README.md)进入，按模块查[实际实现与复验](docs/development/README.md)，课程交付与待本人完成的事项见[课程入口](docs/delivery/README.md)。

## 1. 工程范围

| 目录 | 当前职责 |
|---|---|
| [web](web/) | 学生端、管理端、教室签到屏，同源调用两项后端服务 |
| [server](server/) | M1 预约、房间状态与小时占用，以及身份、资源、通知和管理审计。M1 公开接口与实现按[覆盖检查](scripts/check-api-coverage.py)核对 |
| [workflow](workflow/README.md) | M2 申请审批、M3 维修与派单，独立数据库、跨服务回执核对和超时处理 |
| [deploy](deploy/README.md) / [scripts](scripts/) | 本机开发、隔离联调和[独立测试部署与人工发布](docs/development/工程交付/02.独立环境发布与回退.md) |
| [prototype](prototype/README.md) | 早期交互设计与演示资料 |

登录从 `/login` 开始。学生、管理员、指定教室展示使用同一前端；维修和整室审批请求经 Nginx 转到 workflow，身份、最终资源状态和座位可用性由 M1 核实。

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

2026-11-04 的 15 表和管理员／学生样例为早期本机初始化记录。2026-11-05 装入的 12 间、416 座演示资源属于该历史实例，不是当前新环境自动装载的数据。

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
