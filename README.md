# 复旦大学图书馆座位预约系统

> Campus Resource Platform —— 浏览器端的学生选座、预约与签到系统，含管理员工作台。Vue 2 + Spring Boot + MySQL + Redis，账号密码登录，不依赖微信、小程序、短信或邮件服务。

[功能](#功能) · [技术栈](#技术栈) · [架构](#架构) · [快速开始](#快速开始) · [配置](#配置) · [验证](#验证) · [部署](#部署) · [文档](#文档与开发约定)

## 功能

| 角色 | 能力 |
| --- | --- |
| 学生 | 注册登录；实时选座；今天/明天分时段预约；取消本人预约；签到、暂离、返回、结束学习；固定座位自动预约；馆内通知与预约规则；意见反馈；修改资料与密码 |
| 管理员 | 数据工作台；学校信息；图书馆/阅览室/座位布局；维护座位；预约管理；自动预约配置；通知与规则；创建学生账号；信用分调整；反馈处理；账号设置 |

## 技术栈

| 层 | 技术 |
| --- | --- |
| 前端 | Vue 2.6、Vue Router 3、Vuex 3、Element UI 2、ECharts 5、Axios、Less |
| 后端 | Spring Boot 2.7、MyBatis、Druid、BCrypt、JWT（HS512） |
| 数据 | MySQL 8（`library_web`）、Redis（默认第 6 号逻辑库） |
| 构建 | JDK 8 + Maven 3.9；Node 22 + Vue CLI 5 |
| 部署 | Nginx 反向代理；后端可用 Docker 运行 |

## 架构

```mermaid
flowchart LR
  B[浏览器 Vue SPA] -->|/api| G[Nginx 或 Vue 开发代理]
  G --> S[Spring Boot :8080]
  S --> M[(MySQL library_web)]
  S --> R[(Redis db 6)]
  S --> F[上传目录 uploads]
```

前端使用 Hash 路由；开发环境由 Vue CLI 将 `/api` 代理到 `127.0.0.1:8080`，生产环境由 Nginx 去掉 `/api` 前缀后转发。

## 项目结构

```text
Library/
├─ Library-vue/        Vue 网页（学生端 + 管理员端）
├─ Library-Server/     Spring Boot 后端、SQL 初始化脚本、Dockerfile
├─ deploy/             Nginx 反向代理配置
├─ docs/               交付流程、版本控制、模板、验收与发布记录
├─ scripts/            初始化、启停与数据同步脚本
├─ tests/              HTTP 流程验证与交付校验
├─ .scratch/           需求与任务记录
└─ .local/             本机配置与日志（不提交）
```

## 快速开始

平台假设：Windows + PowerShell；`java`、`mvn`、`node`、`mysql` 在 PATH 中。已验证环境：JDK 8、Maven 3.9、Node 22.22、MySQL 8、Redis。

1. 创建 `.local/env.ps1`（目录已被 Git 忽略，不要提交）：

```powershell
$env:DB_PASSWORD = '<MySQL root 密码>'
$env:LIBRARY_ADMIN_PASSWORD = '<首次管理员密码>'
$env:JWT_SECRET = '<随机长字符串，建议 openssl rand -base64 32>'
```

默认连接 `jdbc:mysql://127.0.0.1:3306/library_web`、用户 `root`、Redis `127.0.0.1:6379` 第 6 号库。需要修改时按[配置](#配置)覆盖。

2. 启动：

```powershell
cd <项目目录>
powershell -ExecutionPolicy Bypass -File .\scripts\start.ps1
```

首次启动会创建数据库、执行建表与示例数据、构建后端、安装前端依赖。完成后访问 <http://127.0.0.1:8070/#/login>。

3. 管理员账号 `admin`，首次密码取 `LIBRARY_ADMIN_PASSWORD`；该值只在账号不存在时使用，重启不会覆盖已改密码。学生可在登录页注册，或由管理员创建。

停止与重建：

```powershell
.\scripts\stop.ps1
.\scripts\start.ps1 -Build
```

日志：`.local/server.log`、`server-error.log`、`web.log`、`web-error.log`。

### 手动启动

```powershell
. .\.local\env.ps1
.\scripts\init-local.ps1
cd .\Library-Server; mvn clean package; java -jar .\target\Library-Server-1.0.jar
# 另一个终端
cd .\Library-vue; npm ci --cache ..\.local\npm-cache; npm run serve -- --host 127.0.0.1
```

## 配置

| 变量 | 默认值 | 说明 |
| --- | --- | --- |
| `DB_URL` | `jdbc:mysql://127.0.0.1:3306/library_web?...` | MySQL 连接串 |
| `DB_USER` | `root` | 数据库用户 |
| `DB_PASSWORD` | 空 | 数据库密码，必填 |
| `SERVER_PORT` | `8080` | 后端端口 |
| `REDIS_HOST` / `REDIS_PORT` | `127.0.0.1` / `6379` | Redis 地址 |
| `REDIS_DATABASE` | `6` | Redis 逻辑库 |
| `REDIS_PASSWORD` | 空 | Redis 密码，默认无 |
| `JWT_SECRET` | 随机生成 | 登录令牌签名密钥；生产必须固定 |
| `LIBRARY_ADMIN_PASSWORD` | 空 | 首次创建 `admin` 的密码，也被接口验证脚本使用 |
| `UPLOAD_DIR` | `./uploads` | 上传文件目录 |

改过管理员密码后，`tests/smoke.mjs` 会登录失败：同步更新 `.local/env.ps1` 中的 `LIBRARY_ADMIN_PASSWORD` 即可。

## 验证

| 范围 | 命令 | 说明 |
| --- | --- | --- |
| 接口流程 | `node .\tests\smoke.mjs` | 需服务已启动并加载 env；使用隔离账号，结束自动清理 |
| 前端构建 | `cd Library-vue; npm run build` | 产物 `dist/` |
| 后端构建 | `cd Library-Server; mvn clean package` | 产物 `target/Library-Server-1.0.jar` |
| 交付校验 | `node scripts/delivery.mjs check` | 文档链接、任务字段、验收证据与版本 |

## 接口概览

| 模块 | 代表路径 | 说明 |
| --- | --- | --- |
| 认证 | `/auth/login`、`/auth/register`、`/auth/me`、`/auth/password` | 登录、注册、当前账号、改密、退出 |
| 学生 | `/student/seats`、`/student/reservations`、`/student/attendance` | 选座、预约、签到/暂离/返回/结束 |
| 预约 | `/receive`、`/receive/fast` | 预约记录、固定座位自动预约 |
| 管理 | `/admin/dashboard`、`/admin/users`、`/admin/credit` | 工作台、账号、信用分 |
| 馆舍 | `/school`、`/library`、`/room`、`/seat`、`/table` | 学校、图书馆、阅览室与座位布局 |
| 内容 | `/notification`、`/rule`、`/feedback` | 通知、预约规则、意见反馈 |
| 文件 | `/upload`、`/download/{fileName}` | 素材上传与下载 |

所有业务接口通过 `token` 请求头传递登录令牌；学生接口限定本人与本校数据。

## 部署

前端执行 `npm run build` 生成 `dist/`；Nginx 配置见 [`deploy/nginx.conf`](deploy/nginx.conf)，将 `/api/` 反向代理到后端并去掉前缀。源码使用 Hash 路由，刷新子页面不需要后端回退。

后端镜像见 [`Library-Server/Dockerfile`](Library-Server/Dockerfile)，构建前需先产出 `target/Library-Server-1.0.jar`：

```bash
docker build -t library-server:1.0 Library-Server
docker run -d -p 8080:8080 --name library library-server:1.0
```

部署前请确认 `DB_URL`、`REDIS_*`、`JWT_SECRET` 已注入运行环境，且 `UPLOAD_DIR` 指向持久化目录。

## 数据说明

- `scripts/init-local.ps1` 创建数据库并执行 `init-web.sql`、`seed-web.sql`；不删库、不覆盖已有数据，可重复执行。
- 初始化包含复旦大学资料与五个馆条目：文科馆、江湾馆、理科馆、医科馆、张江服务点。其中文科馆、江湾馆配置 4 个示例阅览室、96 个座位；其余馆由管理员按需配置。
- 自动预约每天 19:00（中国标准时间）尝试预约次日所有开放时段；冲突与闭馆时段跳过，以「我的预约」实际记录为准。
- 已有安装同步主题或馆条目：先加载 env，再运行 `node scripts/apply-fudan-branding.mjs` 或 `node scripts/apply-library-catalog.mjs`，不会清除已有学生与预约。

## 文档与开发约定

运行与部署以本 README 为准；流程、版本控制与验收记录在 [`docs/`](docs/README.md)。

- [`docs/workflow.md`](docs/workflow.md)：需求 → 任务 → 自测 → 固定版本 → 独立验收 → 完成门禁
- [`docs/version-control.md`](docs/version-control.md)：产物范围、提交规范、分支合并、发布标签
- [`AGENTS.md`](AGENTS.md)：协作红线与上手顺序
- [`.scratch/README.md`](.scratch/README.md)：当前需求与任务

## 已知限制

- 本项目是课程/毕业设计的网页端重构版，未做生产级压测与多租户隔离；不要直接用于真实场馆的正式预约。
- 无短信、邮件或微信通知；自动预约只在服务运行时执行。
- 示例数据与馆舍图片仅用于演示；替换为真实数据前请核对学校、馆条目与座位布局。
- 未配置 CI/CD；提交前请在本地执行「验证」中的命令。

如果这个项目对你有帮助，欢迎 Star 或提交 Issue。
