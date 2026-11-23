# 设计文档阅读索引

> 组织方式：保留01—05完整设计文档，按业务模块索引相关章节，不拆分或复制正文。
> 更新日期：2026-11-23。

全项目阅读入口见[项目文档入口](../README.md)。

## 1. 阅读顺序与正文归属

先阅读[需求总览](../Requirement/复旦大学预约系统-需求文档.md)与[公共规则](../Requirement/公共规则/公共规则-需求文档.md)，按需求总览的索引找到模块需求；再用本文定位对应设计。业务规则以已确认需求为依据，设计的最新确认和原型差异查阅05。

| 文档 | 主要维护内容 | 适用任务 |
|---|---|---|
| [01.功能模块梳理](01.功能模块梳理.md) | 模块职责、业务对象、协作及核心流程 | 确定功能归属、受影响模块及业务边界 |
| [02.整体架构设计](02.整体架构设计.md) | 技术栈、技术分层、模块依赖、工程目录与已确认运行参数 | 工程组织、依赖、部署及公共技术实现 |
| [03.数据库设计](03.数据库设计.md) | 字段、约束、索引、逻辑关联、事务及历史策略 | 持久化、并发、删除与业务事实核对 |
| [04.API接口设计](04.API接口设计.md) | 公共契约、权限、DTO、模块接口及错误 | 请求、响应、输入校验、查询和接口联调 |
| [05.设计方案评审结果](05.设计方案评审结果.md) | 评审问题、确认记录、原型差异及实施检查 | 核对设计变更依据和仍需验证的部分 |

本文仅维护阅读路径，不另存字段、阈值、版本或接口定义。修改设计时直接修改所属正文；涉及数据库结构时同步[唯一结构脚本](../../scripts/sql/schema.sql)，不生成分模块重复SQL。

## 2. 共同必读章节

| 任务范围 | 必读设计与规范 |
|---|---|
| 任意模块实现 | [02第3节：分层及职责包](02.整体架构设计.md#3-整体架构与分层)、[第4节：模块依赖](02.整体架构设计.md#4-模块位置职责与依赖)、[第11节：常规技术基线](02.整体架构设计.md#11-常规技术细化基线已确认) |
| 数据读写或结构变更 | [数据库规范](../rules/database-rules.md)、03第2节通用规范 / 第6节逻辑关联 / 第7节历史策略；涉及写入及竞争时再读[第8节事务](03.数据库设计.md#8-事务并发及恢复设计)中对应场景 |
| API设计或实现 | [API规范](../rules/api-rules.md)、[04第2节通用契约](04.API接口设计.md#2-通用接口约定)、[第3节权限及响应对象](04.API接口设计.md#3-权限数据库映射和响应对象)、第11节枚举 |
| 原型对齐或验收 | [原型说明](../../prototype/README.md)、[01第7.3节](01.功能模块梳理.md#73-原型对齐说明)、[05第6节原型差异](05.设计方案评审结果.md#6-原型差异与实施验证边界)及第7节实施检查 |

数据库和API的全局约定应与模块章节一起读取。模块索引不意味着可以跳过权限、锁序、时间顺序、逻辑关联或统一错误要求；文档按模块索引也不改变代码按技术层、层内业务分包的已确认方案。

## 3. 按业务模块阅读

下表的章节范围对应原文，不复制模块详细设计。模块名称和职责保持01中的六个业务模块及管理操作记录支撑划分。

| 模块 | 功能职责 | 数据库章节 | API章节 | 按场景联读 |
|---|---|---|---|---|
| 账号与学生资格 | [01 §3.1](01.功能模块梳理.md#31-账号与学生资格) | 03 §5.1登录账号 / §5.6学生资料；[§8.5密码及恢复](03.数据库设计.md#85-密码恢复码与登录失效的跨存储处理已确认) / §10.2散列及§10.3初始化 | [04 §5](04.API接口设计.md#5-账号与学生资格) | 院系字典读取自习资源；资格停用联读预约取消；找回联读模拟邮件与操作记录 |
| 自习资源 | [01 §3.2](01.功能模块梳理.md#32-自习资源) | 03 §5.2—5.5字典 / §5.7空间 / §5.8座位；§8.2锁序 / §8.3管理变更 | [04 §6](04.API接口设计.md#6-自习资源) | 开放变更、停用和注销联读预约；历史查询联读统计；管理动作联读操作记录 |
| 预约与履约 | [01 §3.3](01.功能模块梳理.md#33-预约与履约) | 03 §5.9预约 / §5.10占用；[§8.1—8.3](03.数据库设计.md#81-预约创建与释放)及§9.1统计来源 | [04 §7](04.API接口设计.md#7-预约与履约) | 身份及院系资格、资源开放、停约判定、超时违约与邮件均需联读；教室展示归属本模块 |
| 违约与停约 | [01 §3.4](01.功能模块梳理.md#34-违约与停约) | 03 §5.11违约 / §5.12处罚 / §5.13依据；[§8.4重算](03.数据库设计.md#84-误判重算)及§8.2锁序 | [04 §8](04.API接口设计.md#8-违约与停约) | 违约来源及原取消联读预约；纠正结果联读统计；撤销留痕联读操作记录 |
| 模拟邮件通知 | [01 §3.5](01.功能模块梳理.md#35-模拟邮件通知) | 03 §5.14邮件；§8.3到期与管理通知 / §8.5.4恢复码发送 | [04 §9.1](04.API接口设计.md#91-模拟邮件) | 账号或预约决定触发事实；恢复码安全判断仍归账号，不按邮件正文做验证 |
| 运营统计 | [01 §3.6](01.功能模块梳理.md#36-运营统计) | [03 §9.1统计来源](03.数据库设计.md#91-统计来源)，以及关联预约 / 违约 / 原资源表；没有独立统计事实表 | [04 §10](04.API接口设计.md#10-运营统计) | 签到后取消、违约撤销和历史资源身份必须联读对应模块 |
| 管理操作记录（公共支撑） | [01 §3.7](01.功能模块梳理.md#37-管理操作记录公共支撑) | 03 §5.15操作记录及§6.1多态对象逻辑关联 | [04 §9.2](04.API接口设计.md#92-管理操作记录) | 按动作联读账号 / 资源 / 违约事务，记录范围不能扩展为全部用户行为 |

院系字典的结构在03第5.2节统一维护，账号与资源共同引用；不在账号章节另写一套字典。模拟邮件、审计及统计由业务事实支撑，不形成各自独立的预约或处罚规则。

## 4. 按跨模块流程阅读

| 工作场景 | 阅读路径 |
|---|---|
| 新增预约及重复提交 | 01 §5.1 → 02 §5.1 → 03 §8.1 / §8.2 → 04 §7.1—7.4；补读账号资格、空间开放及当前停约 |
| 签到、自动延续及未签到超时 | 01 §5.1 / §5.3及第6节 → 02 §5.2 → 03 §8.2 / §8.3 → 04 §7.4 / §7.5；补读违约及邮件 |
| 停用资源或学生资格 | 01 §5.4 → 02 §4.3 / §5.3 → 03 §7 / §8.2 / §8.3 → 04 A12 / R09 / R13；补读取消、通知及审计 |
| 撤销误判与处罚重算 | 01 §5.5 → 03 §5.11—5.13 / §8.2 / §8.4 → 04 §8；补读原预约取消、有效违约统计及审计 |
| 密码修改或邮箱恢复 | 01 §5.6 → 02 §6 → 03 §8.5 / §10.2 → 04 §5.1 / §5.2；补读模拟邮件及重置操作记录 |
| 初始化及本机交付 | 02 §7 / §11 → 03 §6 / §10.1 / §10.3 → 05 §7.3；脚本结构源为scripts/sql，初始化与部署执行仍遵守原有授权边界 |

以下入口用于沿用现有实现扩展或排查上述流程，方法名可在链接文件内定位。回归用例说明已有保护范围，执行条件及命令仍由对应实施文档维护。

### 4.1 新增预约与幂等回放

- 后端从[ReservationServiceImpl](../../server/src/main/java/com/fudan/reservation/service/reservation/impl/ReservationServiceImpl.java)的`create / replay`进入，联读[ReservationDueServiceImpl](../../server/src/main/java/com/fudan/reservation/service/reservation/impl/ReservationDueServiceImpl.java)的`catchUpFor`。重点核对账号资格、空间可用、本人时段冲突、小时占用与幂等键，已提交的到期补齐独立于创建事务。
- 前端入口为[StudySpacesView](../../web/src/views/student/StudySpacesView.vue)的`confirm / submit`及[reservationCreationNotice](../../web/src/utils/reservation.ts)。结果不明时保留原键与原输入，回放按原预约当前状态反馈。契约见[04 §7.3](04.API接口设计.md#73-预约幂等与事务边界)。
- [ReservationIntegrationTest](../../server/src/test/java/com/fudan/reservation/ReservationIntegrationTest.java)中的`idempotencyReplaysOriginalAfterCancellationAndPasswordRestriction`、`concurrentSameKeyReturnsOneCreationAndOneReplay`及`failedNewBookingDoesNotRollbackThirdViolationCatchup`覆盖回放、并发和补齐边界，前端反馈见[reservation.test.mjs](../../web/tests/reservation.test.mjs)。执行见[预约验证](../development/04.预约与履约闭环.md#8-验证)。

### 4.2 签到、连续延续与超时

- 手动签到从[ReservationServiceImpl](../../server/src/main/java/com/fudan/reservation/service/reservation/impl/ReservationServiceImpl.java)的`signIn`进入，到期入口为[ReservationDueTask](../../server/src/main/java/com/fudan/reservation/task/ReservationDueTask.java)及[ReservationDueServiceImpl](../../server/src/main/java/com/fudan/reservation/service/reservation/impl/ReservationDueServiceImpl.java)的`catchUp / catchUpFor`。超时节点联动[ViolationServiceImpl.recordNoShow](../../server/src/main/java/com/fudan/reservation/service/violation/impl/ViolationServiceImpl.java)与[BookingNotificationServiceImpl.send](../../server/src/main/java/com/fudan/reservation/service/notification/impl/BookingNotificationServiceImpl.java)。
- 核对原节点时刻、先连续签到再完成前笔的顺序，以及取消、释放、违约、处罚和通知的同节点事务。前端签到和查询见[ReservationRecordsView](../../web/src/views/ReservationRecordsView.vue)，时间依据见[公共规则 §4](../Requirement/公共规则/公共规则-需求文档.md#4-当前时间与到期顺序)。
- [ReservationIntegrationTest](../../server/src/test/java/com/fudan/reservation/ReservationIntegrationTest.java)中的`signInHasStrictDeadlineHourlyCodesAndPerReservationCooldown`、`consecutiveSameSeatAutomaticallySignsBeforePreviousCompletion`及`failedTimeoutNotificationRollsBackItsWholeNode`覆盖截止、连续延续和通知失败回滚。执行及调度说明见[预约验证](../development/04.预约与履约闭环.md#8-验证)与[后端到期处理](../development/04.预约与履约闭环.md#6-后端到期处理)。

### 4.3 资源或资格停用

- [R09 / R13](04.API接口设计.md#62-空间座位及独立配置)从[ResourceStateServiceImpl](../../server/src/main/java/com/fudan/reservation/service/resource/impl/ResourceStateServiceImpl.java)的`roomStatus / seatStatus → change`进入，A12从[StudentQualificationServiceImpl.disable](../../server/src/main/java/com/fudan/reservation/service/account/impl/StudentQualificationServiceImpl.java)进入，均调用[ReservationCancellationServiceImpl.cancelAll](../../server/src/main/java/com/fudan/reservation/service/reservation/impl/ReservationCancellationServiceImpl.java)取消、释放并通过[BookingNotificationServiceImpl.send](../../server/src/main/java/com/fudan/reservation/service/notification/impl/BookingNotificationServiceImpl.java)写入模拟通知，审计随管理事务提交。前端状态操作共用[ManagementStateDialog](../../web/src/components/ManagementStateDialog.vue)，座位入口见[ResourceRoomDetailView](../../web/src/views/admin/ResourceRoomDetailView.vue)。
- R13恢复座位只恢复资源状态，已取消预约保持取消。停用时包含已签到预约，保留签到事实，通知写失败会连同资源状态、取消和占用释放在同笔管理事务内回滚。资源锁及账号锁的顺序见[03 §8.2](03.数据库设计.md#82-统一锁序与当前读)，联动规则见[管理实施 §3—6](../development/05.管理联动与违约处理.md#3-学生资格停用)。
- [ManagementIntegrationTest](../../server/src/test/java/com/fudan/reservation/ManagementIntegrationTest.java)的`disabledSeatOnlyCancelsItsReservationsAndRestorationDoesNotRestoreHistory`覆盖R13取消范围及恢复，`resourceMailFailureRollsBackAllAffectedStudentsAndResourceState`通过R09验证共用资源事务的通知失败回滚，`concurrentQualificationAndRoomDisableAvoidLockInversionAndDoubleNotifications`覆盖并发联动。执行见[管理联动验证](../development/05.管理联动与违约处理.md#7-验证方式)。

### 4.4 违约撤销与处罚重算

- 从[ViolationReviewServiceImpl.revoke](../../server/src/main/java/com/fudan/reservation/service/violation/impl/ViolationReviewServiceImpl.java)进入，由[ViolationReviewMapper.recalculate](../../server/src/main/java/com/fudan/reservation/mapper/violation/ViolationReviewMapper.java)重算相关原处罚，前端见[ViolationRecordsView.revoke](../../web/src/views/ViolationRecordsView.vue)。联读[03 §8.4](03.数据库设计.md#84-误判重算)和[运营统计口径](../Requirement/运营统计/运营统计-需求文档.md#2-统计范围与口径)，核对原处罚依据、取消及签到事实保留、当前限制与有效违约计数。
- [ManagementIntegrationTest](../../server/src/test/java/com/fudan/reservation/ManagementIntegrationTest.java)中的`revocationRecomputesEveryOriginalWindowAndPreservesBasisAndCancellation`及`revocationAuditFailureRollsBackRevocationAndAllRecalculations`覆盖重算、重复撤销及审计失败回滚，统计事实见[StatisticsIntegrationTest.countsRetainAllFactsAndHourlyIntervalsClipCancellationAndFuture](../../server/src/test/java/com/fudan/reservation/StatisticsIntegrationTest.java)。执行见[管理联动验证](../development/05.管理联动与违约处理.md#7-验证方式)，涉及统计时补读[统计验证](../development/06.运营统计.md#4-验证)。

## 5. 索引维护约定

1. 正文仍分别维护于01—05，索引不替代需求、规范或设计确认记录。
2. 模块职责、章节标题、编号或文档位置发生变化时，同步更新本文及受影响的链接。
3. 一次变更先定位所属模块，再沿第4节检查联动模块，避免仅修改单张表或单个接口。
4. 本次只增加阅读索引；已确认的功能、技术方案、表结构、接口及代码目录组织不因此改变。
