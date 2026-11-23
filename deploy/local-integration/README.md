# 本机隔离维修联调环境

本环境用于 M3 报修服务经真实 HTTP 联动 M1 预约服务，并提供可手工操作的正式前端。环境数据与凭据保存在被 Git 忽略的 `.run/maintenance-network/`，使用独立 MySQL / Redis 进程和两套业务数据库。

本轮交付范围为 Windows 本机回环网络上的隔离联调，服务和页面供本机访问。跨机器部署、CI 平台接入及正式环境发布沿后续部署任务另行配置与验证。

| 进程或入口 | 地址或名称 |
|---|---|
| 页面与同源 API | http://127.0.0.1:18081/login |
| M1 预约服务 | 127.0.0.1:18080 |
| M3 报修服务 | 127.0.0.1:18082 |
| 独立 MySQL / Redis | 127.0.0.1:13306 / 127.0.0.1:16379 |
| M1 / M3 数据库 | fudan_reservation_integration / fudan_workflow_integration |

## 启动与自动验收

需要 Java 8、Maven、Node.js、MySQL 8 的客户端和服务端、Redis 及 Nginx 可执行文件。项目已有 `.tools/m2` 时沿用该 Maven 缓存，`-Offline` 可离线构建。前端依赖先按[项目说明](../../README.md#2-环境与安装)安装。

项目根目录执行以下命令，按实际安装位置传入服务端路径。脚本自动准备全新的专用库、样例与随机凭据，并构建、启动两个服务和前端代理。`-Verify` 运行真实网络验收，实例随后继续运行，供人工查看。

```powershell
./scripts/start-maintenance-test-env.ps1 `
  -MysqlExe 'C:/Program Files/MySQL/MySQL Server 8.0/bin/mysql.exe' `
  -MysqldExe 'C:/Program Files/MySQL/MySQL Server 8.0/bin/mysqld.exe' `
  -RedisExe 'D:/Program Files/Redis-x64-5.0.14.1/redis-server.exe' `
  -NginxExe './.tools/nginx-1.31.8/nginx.exe' `
  -Offline -Verify
```

已有隔离构建时加 `-SkipBuild`。Java 构建使用 `.run/maintenance-network/build-source/<标识>/<模块>/` 源码副本，制品存入 `.run/maintenance-network/build/<模块>/target/`；前端构建输出到 `.run/maintenance-network/frontend-build/`。这些构建不写入默认 `server/target`、`workflow/target` 或 `web/dist`。

脚本核对实际监听 PID、进程可执行文件、启动时刻与实例归属，Nginx 同时核对控制进程及监听进程关系；专用端口被未登记或身份不符的进程占用时停止并报告。存储准备、网络验收还核对 MySQL 实际数据目录。它为首次空库装载当前结构和样例，后续启动保留该环境数据；已存在但缺少维修表的测试库会提示按[本次迁移](../../scripts/migrate-room-maintenance.ps1)升级。

运行时使用 `.run/maintenance-network/` 中的 Jar 和前端快照，后续源码打包不会替换当前页面资源。运行清单记录两个 Jar 和前端入口的 SHA-256。这里的构建、部署、验收命令可由之后选定的 CI 平台调用，本轮验证范围为本机隔离环境。

## 重跑与停止

```powershell
node scripts/verify-maintenance-network.cjs
node scripts/verify-maintenance-recovery.cjs
node scripts/maintenance-test-env.cjs down
```

网络验收与响应丢失恢复验收分别运行，后者会重启本环境 M3。停止命令先检查全部监听进程归属，再退出该环境的 Nginx 和应用，并关闭独立存储。数据目录继续保留，再次运行启动脚本即可复用。需要使用新的最终构建时，先停止，再运行启动脚本。

每次验收使用独立前缀的学生、管理员、空间和工单，网络及响应丢失恢复结果分别写入 `network-verification.json` 与 `recovery-verification.json`。调度在该专用 M1 实例中关闭，已签到夹具使用当前时间，已有预约取消、通知和资源来源由实际 HTTP 操作产生。已完成的验证结果与升级保留记录见[本轮验证](../../docs/development/08.M3维修联动.md#本轮验证记录)。

## 人工查看

自动验收后，从本机 `.run/maintenance-network/manual-test-accounts.json` 获取专用管理员、学生的登录名和随机密码。它们只属于本次独立测试数据库。该文件同时记录已验证的空间和预约标识，验收空间保留人工停用，便于核对维修验收后人工状态继续生效。

在学生窗口登录，打开可访问的空间详情并填写报修标题和描述，提交后进入“我的报修”。另开管理员窗口登录，从“报修与维修”找到同一工单，依次确认进入维修、提交完工和验收。可选择另一处启用的样例空间建立这条人工操作记录。

| 人工核对点 | 预期结果 |
|---|---|
| 学生提交报修 | 返回稳定工单编号，我的报修可查询该记录 |
| 同室追加工单 | 维修中学生新建被拒绝，管理员仍可追加同室工单，分别保留维修来源 |
| 管理员进入维修 | 工单确认维修中，学生候选隐藏该空间；未结束个人预约取消并释放占用 |
| 查阅已有预约及模拟邮件 | 已签到预约保留签到时刻，通知结束使用；未来预约说明取消及释放，资源取消保持原分类 |
| 提交完工 | 工单待验收，空间继续受维修限制 |
| 验收通过 | 只结束本工单来源，其他维修来源或人工停用继续决定资源可用性 |
| 报修与资源页面刷新 | 工单状态与 M1 当前有效资源状态对应，已取消预约继续保留历史 |

发生结果待核对时，管理员在原工单使用“核对并重试同步”。明确拒绝会保留原因，核对仅查询 M1 已有结果，避免不断重发已拒绝操作。创建请求结果待确认时，学生在原表单使用“核对本次提交”，沿用原创建标识和内容。完整状态及错误约定见[本轮契约](../../docs/development/08.M3维修联动.md#跨进程接口)。

应用日志、存储日志和本次网络检查结果都在 `.run/maintenance-network/`。凭据清单保存在本机忽略目录。原有 8081 本机部署入口按[既有部署说明](../README.md)使用，其代理已增加 `/api/v1/workflow/` 到 8082 的转发。
