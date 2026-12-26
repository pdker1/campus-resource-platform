# 项目文档入口

[项目 Wiki · 17 页源码导览](../.qoder/repowiki/zh/content/01-项目总览与运行架构.md)　从运行架构进入业务流程、异常排查与验证用例。

**第一次体验** · [启动演示](../README.md#默认启动演示环境)　**准备改代码** · [按任务阅读](#按任务阅读)　**排查异常** · [从现象查源码](#从现象查源码)　**准备汇报** · [课程交付](delivery/README.md)

校园预约系统由两个 Java 服务协作。`server` 维护身份与资源（D）、个人预约（M1）和座位占用。`workflow` 保存整教室审批（M2）和维修工单（M3），通过 HTTP 把占用或维修来源写回 M1。要判断学生此刻能否预约，最后要看 M1 汇总的结果。[工程范围](../README.md#1-工程范围) · [服务与协作](design/架构/服务与协作.md) · [需求总览](Requirement/复旦大学预约系统-需求文档.md)

## 先选运行环境

首次检出先按[工具与依赖说明](../README.md#默认启动演示环境)准备运行环境，在仓库根目录执行 `npm.cmd --prefix web ci` 安装前端依赖。

| 目的 | 从仓库根目录开始 | 怎样确认 |
|---|---|---|
| 看页面，体验学生和管理员操作 | [演示环境](../README.md#默认启动演示环境) · `node scripts/demo.cjs start` | 打开 [28081 登录页](http://127.0.0.1:28081/login)。首次生成的账号在 `.run/campus-demo/accounts.json`。用 `node scripts/demo.cjs stop` 停止，数据保留 |
| 验证审批、维修与个人预约联动 | [18081 隔离联调命令](../deploy/local-integration/README.md#启动与自动验收) | `-Verify` 会写入测试数据。查看 `.run/maintenance-network/network-verification.json`，结束后按[停止步骤](../deploy/local-integration/README.md#重跑与停止)操作 |
| 调试单个模块 | [开发启动](../README.md#3-开发启动) · [工作流配置](../workflow/README.md) | 前端开发端口 5173。M1 默认的 `foundation` 健康检查只表示进程存活，真实登录需 [local 存储配置](../README.md#4-本地存储配置) |

## 从现象查源码

| 现象 | 先查哪里 | 用什么场景验证 |
|---|---|---|
| 学生找不到教室，或看见余位却选不了整段 | [找座页面](../web/src/views/student/StudySpacesView.vue) → [资源请求](../web/src/api/resource.ts) → [预约实现](../server/src/main/java/com/fudan/reservation/service/reservation/impl/ReservationServiceImpl.java) | 先核对院系和筛选范围，再查同一个座位能否覆盖全部小时。[时段回归](development/M1座位/预约提醒与找座查询优化.md) |
| 终审提交后结果未明 | [整室审批](../workflow/src/main/java/com/fudan/workflow/classroom/ClassroomService.java) → [M1 占用判定](../server/src/main/java/com/fudan/reservation/service/resource/ClassroomBookingService.java) | 按原申请编号核对占用及生效时间。终审进入 `CONFIRMING` 时仍需等 M1 确认。[终审与恢复](development/M2整室/12.M2整教室预约.md) |
| 维修验收后教室仍不可约 | [工单处理](../workflow/src/main/java/com/fudan/workflow/RepairService.java) → [维修来源](../server/src/main/java/com/fudan/reservation/service/resource/impl/RoomMaintenanceServiceImpl.java) | 核对该工单的同步结果，再看同室其他维修来源及人工停用。[多来源验收](development/M3报修/08.M3维修联动.md) |
| 同一管理员能操作 A 室，却不能操作 B 室 | [授权范围](../server/src/main/java/com/fudan/reservation/security/AccessGrantResolver.java) → [工作流调用](../workflow/src/main/java/com/fudan/workflow/M1Client.java) | 对照同一账号的操作权限与教室分配，撤权后用已有会话复核。[两教室验收](development/公共层/10.管理角色与教室授权.md) |
| 会话代理提交后没有业务编号 | [会话状态](../plugins/campus-agent/src/conversation.cjs) → [HTTP 回执](../plugins/campus-agent/src/api.cjs) | 检查 `UNKNOWN` 下是否保留原请求和幂等键，重开会话后核对同一笔业务。[回执回归](development/业务代理/会话业务代理.md) |
| Web 助手提示“尚未配置模型服务”或解析不可用 | [workflow 助手服务](../workflow/src/main/java/com/fudan/workflow/assistant/AssistantModelClient.java) → [前端引擎草稿状态](../web/src/utils/assistant.ts) | 检查服务端环境是否配置 `DEEPSEEK_API_KEY`（仅服务端变量，不写入仓库）；确认助手未改动业务而只是解释失败。[前端大模型助手](development/业务代理/前端大模型助手.md) |

## 文档职责

| 目录 | 维护内容与入口 |
|---|---|
| `Requirement/` | 预期业务行为、角色、范围及规则，由[需求总览](Requirement/复旦大学预约系统-需求文档.md#2-功能范围与模块索引)定位模块 |
| `design/` | [设计索引](design/README.md)定位架构、数据库和 API；公共契约和故障责任的归属见[D 决策记录](design/决策/D公共层归属.md)，早期方案对比见[设计评审](design/05.设计方案评审结果.md) |
| `development/` | 从[模块实施索引](development/README.md)进入单个业务专题，查对应代码、验证方法和实测边界 |
| `delivery/` | [课程交付](delivery/README.md)，对照原任务书逐项查验、准备两次评审、五项现场演示及个人论文 |
| `rules/` | [数据库规范](rules/database-rules.md)与[API规范](rules/api-rules.md)，在修改相应设计或实现时读取 |

[M1 结构](../scripts/sql/schema.sql)和[工作流结构](../workflow/src/main/resources/schema.sql)分库维护；正式空库和旧库入口见[数据演进](development/工程交付/数据初始化与版本演进.md)，已有库变更可参考[院系空间迁移](../scripts/sql/migrations/20261105-unify-room-locations.sql)及其[实施说明](development/公共层/院系空间位置对齐.md#3-既有库迁移)。代码和测试用于核实当前实现，阶段记录按其记载时点阅读。发现需求、设计与实现有差异时，先标明差异和受影响范围，再结合本轮任务核实处理。

## 按任务阅读

| 任务 | 阅读入口 |
|---|---|
| 接收新需求，澄清后进入设计、实现与验收 | [开发流程](开发流程.md)，包含按影响选择路径和可复制示例 |
| 理解或扩展某项业务 | [需求任务索引](Requirement/复旦大学预约系统-需求文档.md#4-按任务阅读索引) → [设计模块索引](design/README.md#3-按业务模块阅读) |
| 调整预约、签到、管理取消或违约撤销 | [跨模块流程](design/README.md#4-按跨模块流程阅读)，按对应流程进入服务、页面与回归测试 |
| 调整后端职责或模块协作 | [整体分层](design/架构/服务与协作.md#3-整体架构与分层)与[模块依赖](design/架构/服务与协作.md#4-模块位置职责与依赖) |
| 调整请求、响应、权限或字段校验 | [API规范](rules/api-rules.md) → [公共契约](design/架构/API通用契约.md#2-通用接口约定)及对应模块接口 |
| 调整数据结构、事务或历史保留 | [数据库规范](rules/database-rules.md) → [数据库设计](design/03.数据库设计.md)，写入协作重点核对[锁序](design/M1座位/并发与恢复.md#82-统一锁序与当前读) |
| 调整角色、权限与管理账号教室范围 | [账号需求](Requirement/账号与学生资格/账号与学生资格-需求文档.md#3-管理员身份与管理范围) → [授权契约](design/公共层/账号与管理API.md#53-角色管理账号与教室分配) → [迁移与两教室验收](development/公共层/10.管理角色与教室授权.md) |
| 调整全局预约上限与真实邮件投递 | [全局单笔上限](development/M1座位/09.全局单笔预约上限.md) / [预约邮件真实投递](development/公共层/11.预约邮件真实投递.md)，各专题维护本轮契约、迁移和验证边界 |
| 整教室申请、多级审批与M1时段占用 | [M2需求基线](Requirement/整教室预约/整教室预约-需求文档.md) → [M2首链实施与复验](development/M2整室/12.M2整教室预约.md)，区分需求、存储回归与实际网络／页面结果 |
| 调整 M3 派单、维修、升级、验收与评价 | [评价与工单状态](design/M3报修/工单状态与评价.md) · [故障报修需求](Requirement/故障报修/故障报修-需求文档.md) · [派单增量与复验](development/M3报修/13.M3派单超时与评价.md) → [前期维修联动](development/M3报修/08.M3维修联动.md#跨进程接口) / [本机隔离环境](../deploy/local-integration/README.md) |

会话业务代理从[需求与支持的操作](Requirement/会话业务代理/会话业务代理-需求文档.md)或[DSH 实现及三模块验证](development/业务代理/会话业务代理.md)进入。正式 Web 学生端／管理端的大模型助手另见[需求第 4 节](Requirement/会话业务代理/会话业务代理-需求文档.md#4-web-前端大模型助手增量2026-12-15)、[设计](design/业务代理/前端大模型助手.md)与[实施验证](development/业务代理/前端大模型助手.md)。

课程现场操作从[五项演示](delivery/期末演示.md)开始，本机实验按[项目说明](../README.md)选择环境。维护文档后运行 `python scripts/check-doc-links.py` 核验仓库内 Markdown 的相对链接与锚点，再运行 `python scripts/check-api-coverage.py` 核对 M1 的接口编号、方法及路由。

## 迭代时同步

新任务先查[按影响选择路径](开发流程.md#按影响选择路径)。并行修改前确认[写入和联调资源归属](开发流程.md#并行写入与合并冲突)。交付时按[两轮审查](开发流程.md#两轮代码审查)核对受测版本。文档钩子的触发条件、增量检查范围与独立复核分工见[本轮文档一致性检查](开发流程.md#本轮文档一致性检查)。

- 业务行为或范围变化时，更新所属模块需求与受影响的公共规则，再沿跨模块流程检查联动。
- 接口、数据或职责变化时，更新对应设计正文及实际实现。结构变化同步完整结构源，并在需要支持已有库时提供对应迁移及实施说明。
- 行为或失败边界变化时，核对相关回归覆盖并补充所需测试。相关验证结果保存在对应实施记录，设计决策继续写入现有评审记录。
- 文件位置、方法入口或章节标题变化时，更新受影响的阅读链接。历史结论被替代时，在原文旁链接现行说明。
