# 整教室预约现状与迭代计划

核查基线为 `main@ff14e4b`。需求编号沿用 2026-10-29《校园资源服务平台需求规格与第一次 Review 文档》V0.1 第 2.3 节。已确认规则见[整教室预约](../../docs/Requirement/整教室预约/整教室预约-需求文档.md)。下表描述代码覆盖，跨服务历史记录见[首链实施与复验](../../docs/development/M2整室/12.M2整教室预约.md)，本次未重新认证历史部署。

| 编号 | 现有行为和差异 | 主要核查入口 |
|---|---|---|
| R01 | 已校验独立申请资格、学生待改密及教室整借开关，初审须分配教室 | ClassroomService.create、ClassroomBookingService |
| R02 | 已校验七日内未来整点、开放时段及重复提交。用途选填，未收集人数、联系人，未做超容量校验 | ClassroomApplicationForm、CreateClassroomInput、ClassroomRules |
| R03 | 固定两级，申请人回避、两审不同人，终审等待 M1 确认。未做可配置工作流 | ClassroomService.initialApproval / finalApproval |
| R04 | 节点、处理人、时间、可选意见和结果可追溯，重复操作不重复推进 | ClassroomRepository.event、ClassroomServiceTest |
| R05 | 提交后 24 小时与预约开始取早，到点撤销，结果未明先核对。时限未开放配置 | ClassroomRules.deadline、ClassroomTask、ClassroomService.reconcile |
| R06 | M1 裁决个人与整室冲突，丢回执按原单核对。并发与跨服务仍需在交付环境复验 | ClassroomBookingIntegrationTest、verify-classroom-booking-network.cjs |
| R07 | 待审不预占，驳回或到期无预占可退。按来源核对、期满释放。主动撤回不在已确认首链内 | ClassroomService.applyRemote、ClassroomBookingService.change |
| R08 | 本人查询和范围内全部记录已有，缺少仅当前可处理的待办 | ClassroomService.list、ClassroomRepository.list、ClassroomApplicationsView |

## 本轮 M2-001

用户已确认“在新分支实现‘待我审批’，保留原列表，新增服务端筛选和测试”。审批页默认显示全部授权申请。新增只读 `scope=pending`，仅返回当前账号可初审或可终审的记录。按当前教室授权、节点、回避和截止筛选后统计与分页，保持原列表顺序和详情、写入规则。切换回第一页，审批后刷新，旧请求不能覆盖新视图。无需改表或修改 M1。

## 后续建议，待各项确认后分别开分支

1. **R02 申请信息**。先决定人数是否必填、容量取登记数还是可用座位数、联系人是否直接复用账号资料及可见范围。确认后扩展表单和创建契约，采用可空增量迁移兼容旧单，更新幂等内容校验，测人数边界、改容量后复核、旧单回放及信息可见性。
2. **R05 截止配置**。若课程评审需要管理员可配置时限，先约定新旧申请生效规则。保留开始时刻上限，协调 M1 与 workflow 校验及数据库约束，验证临界时刻、重复扫描和迟到回执。
3. **R07 撤回与 R03 流程配置**。按组内结论择需实现。优先评估仅本人在待审阶段撤回，覆盖与终审、超时竞争。已生效撤销和流程级数可配置需另定授权、历史兼容与补偿规则。

每个增量都保留原行为回归，隔离环境检查真实网络占用、冲突和恢复。人工看过差异并验收后提交，受保护的 main 经真人评审和 CI 后再合入。
