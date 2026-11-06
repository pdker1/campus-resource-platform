# 复旦大学预约系统

正式工程已完成基础搭建，并按阶段开发登录安全、自习资源、学生管理、预约履约、管理联动及运营统计。设计入口为[设计文档索引](docs/design/README.md)，交互参考保留在prototype。实施范围见[登录模块](docs/development/01.登录与账号安全.md)、[自习资源基础](docs/development/02.自习资源基础.md)、[学生管理基础](docs/development/03.学生管理基础.md)、[预约与履约闭环](docs/development/04.预约与履约闭环.md)、[管理联动与违约处理](docs/development/05.管理联动与违约处理.md)和[运营统计](docs/development/06.运营统计.md)。

当前联调、检查脚本、演示顺序及运行边界见[第七阶段：联调验收与交付](docs/development/07.联调验收与交付.md)。

正式前端已按既有产品原型默认A版恢复学生顶部导航、插画首页、座位图及管理端左侧菜单 / 资源卡片，保留真实接口。页面入口及对齐记录见[界面原型对齐](docs/development/界面原型对齐.md)。

## 1. 工程范围

| 目录 | 内容 |
|---|---|
| web | Vue 3 / TypeScript / Vite，包含登录安全、学生管理、资源、选座预约、签到及指定教室展示 |
| server | Java 8 / Spring Boot 2.7.18 / MyBatis-Plus / Sa-Token / Redis，包含公共基础层及前六阶段51个接口 |
| deploy | Windows Nginx配置及Redis持久化配置参考 |
| scripts | 启动脚本；sql/schema.sql仍为唯一结构源，不自动执行 |
| prototype | 已有交互原型，独立于正式工程，不作为后端业务实现 |

首页统一进入/login，学生及管理员在同一登录页切换身份。登录真实访问MySQL和Redis，密码使用PBKDF2-HMAC-SHA256；每窗口内存保存凭证，刷新后重新登录。当前完成账号与学生资格、自习资源、预约与履约、全部违约停约接口及N01 / N02 / L01，共51个接口，包含T01 / T02运营统计。已接入预约提醒、到期释放、超时违约及停约生成；已完成资格停用、资源状态取消联动及违约查阅 / 撤销重算；运营统计已接入真实预约事实，支持今日 / 本周 / 本月、全校 / 指定自习室及已发生分小时占用；不把预约占用视为实际在座率。教室展示不作为首页入口，由管理员在空间详情打开/display/:roomId指定展示窗口。工程不引入MinIO、Spring Security、物理外键或自动建表。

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

打开 http://127.0.0.1:5173 。前端/api/v1和/actuator/health由Vite代理至127.0.0.1:8080。

默认foundation配置允许在未初始化业务数据库时启动，仅用于基础工程验证；真实登录仍需要数据库和Redis。其GET /actuator/health只表示进程存活，采用Actuator原生`{"status":"UP"}`响应。实际登录联调应按下一节使用local配置，检查MySQL / Redis整体健康状态。探针不计入51个业务API，不返回内部组件细节。

## 4. 本地存储配置

正式接入存储前，通过进程环境设置DB_HOST / DB_PORT / DB_NAME / DB_USERNAME / DB_PASSWORD和REDIS_HOST / REDIS_PORT / REDIS_DATABASE / REDIS_PASSWORD。默认库名fudan_reservation，连接UTC时区；实际口令不进入仓库。

```powershell
$env:DB_PASSWORD = '替换为本机数据库口令'
./scripts/start-server.ps1 -Profile local
```

也可将server/src/main/resources/application-local.yml.example复制为同目录application-local.yml，按文件说明配置，实际文件已忽略。启用local配置后，健康探针包含数据库及Redis连接的整体状态；缺失数据库、口令错误或服务不可达时应为DOWN，而不是伪装就绪。

首次初始化必须在明确授权后手动执行，目标固定为fudan_reservation；脚本检测到任何已有表即拒绝，不覆盖密码或其他资料：

```powershell
$env:DB_PASSWORD = '替换为本机数据库口令'
./scripts/initialize-database.ps1 -IncludeSamples
```

2026-11-04已获用户明确授权并完成本机首次初始化：15张基线表、既定管理员、3个院系及2名学生样例。没有预约 / 违约历史，未修改Redis持久化。现有本机无需再次执行初始化脚本；禁止把原型LocalStorage直接导入正式系统。

2026-11-05再次获授权，使用独立scripts/load-resource-samples.ps1及resource-sample-data.sql向空资源表装载原型已有的2校区、3楼宇、10条楼层位置、12空间与416座位，未修改已有账号或密码。资源表非空时脚本拒绝重复装载，不覆盖已有数据。

| 身份 | 登录账号 | 初始密码 |
|---|---|---|
| 管理员 | admin | fudan123 |
| 学生样例 | 2024001001 / 2024001002 | fudan123 |

学生样例初始或人工重置密码须改密后才能新增预约，已履约预约仍按原规则处理。以上为明确的模拟初始化凭据，数据库连接口令仍通过外部配置提供，不写入仓库。

## 5. 本机交付入口

2026-11-05按用户要求另行装载了30名独立演示学生及168笔历史预约，供运营统计展示；原账号、资源及预约保留，当前座位不受占用。来源、口径和可选脚本见[统计演示数据](docs/development/统计演示数据.md)。这批历史样例不加入首次初始化或应用启动流程。

2026-11-06按官网「院系专业」栏目补齐院系选项，保留既有归属后共48项；数学楼宇名称去掉「模拟」后缀，内部ID与历史关联保留。已有库增量脚本、来源及验证见[院系字典同步](docs/development/院系字典同步.md)，不重新初始化数据库。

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

上述为基础阶段记录；第一阶段进一步验证密码、会话、验证码、真实存储及故障边界，运行方式见[实施说明](docs/development/01.登录与账号安全.md)。集成测试须显式设置RUN_AUTH_INTEGRATION=true与DB_PASSWORD，使用自动清理的独立测试账号，不改动初始化管理员或学生。

院系空间现已统一绑定校区 / 楼宇 / 楼层，求索实验室归属邯郸，致远自习室归属江湾（模拟位置）；筛选仍仅包含公共及本院系空间。既有库已完成保留ID的增量迁移，详情见[院系空间位置对齐](docs/development/院系空间位置对齐.md)。
