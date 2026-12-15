# 知识卡片速查

[Wiki 首页](../content/01-项目总览与运行架构.md) · [项目文档入口](../../../../docs/README.md)

本页把仓库中最常用的模块边界、架构不变量、编码约定与技术栈压缩成速查卡片，详细调用链与验证命令见各 Wiki 页面。

## 模块边界卡（按代码归属）

| 模块 | 源码归属 | 核心职责 | 不应越过的边界 |
|---|---|---|---|
| 公共层 D + M1 座位预约 | [`server/`](../../../../server/pom.xml)（入口 [`Application.java`](../../../../server/src/main/java/com/fudan/reservation/Application.java)） | 账号会话与授权、四级空间与座位、整点预约/签到/到期/违约停约、整室占用来源、维修来源、通知与统计、审计 | 只有 `server` 直连 M1 业务库与 Redis；座位可约性与整室/维修冲突在 M1 事务内最终裁决 |
| M2 整教室申请 + M3 报修工单 | [`workflow/`](../../../../workflow/pom.xml)（入口 [`WorkflowApplication.java`](../../../../workflow/src/main/java/com/fudan/workflow/WorkflowApplication.java)） | 两级审批与 24 小时截止、报修派单/开工/验收/评价；把待同步目标写入独立 workflow 库后经 [`M1Client.java`](../../../../workflow/src/main/java/com/fudan/workflow/M1Client.java) 调 M1 | 独立 MySQL 库，不直连 M1 库或 Redis；跨服务写入以 M1 内部 `/internal/v1/**` 契约为准 |
| 前端应用 | [`web/`](../../../../web/package.json) | 学生端、管理端与教室签到屏；会话只在 Pinia 内存 | 查询结果只用于交互筛选，不为最终占座依据；写操作不自动重试，重试复用原幂等键 |
| 会话业务代理 | [`plugins/campus-agent/`](../../../../plugins/campus-agent/package.json)（入口 [`dsh-plugin.mjs`](../../../../plugins/campus-agent/src/dsh-plugin.mjs)） | 把澄清、确认后的自然语言请求转为本人的公开 API 调用并核对业务编号 | 不持外部 LLM 密钥；不绕过服务端鉴权、事务或幂等键 |
| 脚本、部署与 CI | [`scripts/`](../../../../scripts/demo.cjs)、[`deploy/`](../../../../deploy/README.md) | 默认演示环境、隔离联调环境、数据库升级与备份回退、候选构建与 CI 门禁 | 候选制品只从已提交 Git 树构建；测试部署与生产发布分设门禁 |

## 架构不变量卡

- **M1 是最终裁决者**：个人座位预约、整室批准时段与维修下架都在 `server` 的本地事务中合并校验；前端与 `workflow` 不保存可预约性副本。
- **跨服务先落本地意图**：`workflow` 先在独立库持久化业务单、事件与待同步目标（`status` / `syncStatus` / `pendingTarget`），再调用 M1；回执丢失时保留原单与目标，按原业务标识核对，不重复建单。
- **多来源互不覆盖**：M2 写入 `classroom_booking_source`，M3 按工单写入 `room_maintenance_source`；验收或解除某一来源不会顺带清除其他来源或人工 `DISABLED` 状态。
- **数据库与缓存分工**：M1 业务事实落 MySQL，Redis 只承载 Sa-Token 会话绑定、凭据版本、验证码与频控；外部 SMTP 发送在事务提交后由投递队列异步执行，失败或回执不确定绝不回滚业务事实。
- **通知、统计与审计只读派生**：`mock_email`、统计聚合与 `operation_log` 不反向决定预约有效性或处罚状态；未确认的跨服务同步也不会被统计或审计当作既成事实。
- **统一契约**：M1 响应统一为 `ApiResponse` / `PageResult`，业务 ID 以字符串输出，统计计数保持数值；未知 JSON 写入字段直接拒绝；GET 接口只读。

## 编码与协作约定卡

- 修改前先读 [`AGENTS.md`](../../../../AGENTS.md)、[`CLAUDE.md`](../../../../CLAUDE.md) 与 [`docs/开发流程.md`](../../../../docs/开发流程.md)，需求与验收以 `docs/Requirement` 和专题文档为准。
- 分工前说清第二人能独立交付的结果与验收方法；并行实现前明确集成人、共享数据库/端口与组合验收场景；同一状态机或同一函数由一人负责实现。
- `worktree` 只隔离文件，不隔离端口、数据库或运行状态；出现 Git 冲突交由真人处理，自动合并后仍要复测组合行为。
- 单人实现与多人实现都须经独立分支审查；AI 生成的变更须由用户人工验收后才能提交；远程推送须用户明确指示。
- 用户可见行为、权限政策、公共契约或数据模型取舍在实现前由用户确认；不在使用中的历史交付记录倒推当前规则。
- 禁止把真实口令、恢复码、Token、绝对路径或本机私密配置写入文档、示例或测试夹具。

## 技术栈与入口卡

| 组件 | 版本基线（见各 `pom.xml` / `package.json`） | 常用验证入口 |
|---|---|---|
| M1 + 公共层 | Java 8、Spring Boot 2.7.18、MyBatis-Plus 3.5.18、Sa-Token 1.45.0、MySQL、Redis | `mvn.cmd -f server/pom.xml verify` |
| workflow | Java 8、Spring Boot 2.7.18、`JdbcTemplate`、MySQL | `mvn.cmd -f workflow/pom.xml verify` |
| web | Vue 3.5、TypeScript 5.9、Vite 8、Pinia 3、Vue Router 4、Element Plus 2.14 | `npm.cmd --prefix web test`、`npm.cmd --prefix web run build` |
| campus-agent | Node.js `>=24.9.0`、Cordis 4.1.0、DSH `0.2.2-rc.5` | `npm.cmd --prefix plugins/campus-agent test` |
| 文档一致性 | 链接/锚点/API 覆盖与钩子检查 | `python scripts/check-doc-links.py`、`python scripts/check-api-coverage.py` |

## 相关页面

- 运行环境与首次启动：[首次运行与环境选择](../content/02-首次运行与环境选择.md)
- M1 业务与排障：[M1 座位预约与公共层](../content/03-M1-座位预约与公共层.md)
- 跨服务审批、报修与核对：[M2/M3 工作流服务](../content/08-M2与M3-工作流服务.md)
- 交付门禁与协作：[候选构建、CI 与发布回退](../content/15-候选构建、CI-与发布回退.md)、[开发规范与验证体系](../content/16-开发规范与验证体系.md)
