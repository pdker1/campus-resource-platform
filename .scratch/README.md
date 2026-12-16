# 任务索引

状态、依赖与验收以任务文件为准；这里只做入口，避免两套状态。

| 功能 | 需求 | 任务 |
| --- | --- | --- |
| 文档驱动增量交付 | [流程需求](delivery-workflow/PRD.md) | [DEV-001 建立并验证交付闭环](delivery-workflow/issues/01-delivery-workflow.md) |
| 版本控制与发布追溯 | [规范需求](version-control/PRD.md) | [VCS-001 补齐版本控制与发布追溯规范](version-control/issues/01-version-control-docs.md) |
| 文档精简与交接 | 无独立 PRD（需求见任务目标） | [DOC-001 精简文档并保证可直接交接](docs-handoff/issues/01-docs-handoff.md) |
| 发布到 GitHub | 无独立 PRD（发布操作） | [PUB-001 发布到 GitHub 并完善公开 README](publish/issues/01-publish-github.md) |
| 学生所属系 | [需求与计划](student-department/PRD.md) | [STU-001 录入、保存与右上角展示](student-department/issues/01-student-department.md) |
| 院系下拉选项 | 需求见任务 | [STU-002 按截图提供院系选择](student-department/issues/02-department-options.md) |
| 物业报修 | [M3 需求与迭代计划](maintenance/PRD.md) | [M3-001 上报阅览室故障并查看本人记录](maintenance/issues/01-report-fault.md) |
| 物业派单 | [角色和状态](maintenance/PRD.md) | [M3-002 授予维修权限并派单](maintenance/issues/02-dispatch.md) |
| 维修与验收 | [预约联动决策](maintenance/PRD.md) | [M3-003 维修下架与验收恢复](maintenance/issues/03-room-repair.md) |
| 超时与评价 | [时限和责任](maintenance/PRD.md) | [M3-004 分阶段升级与评价](maintenance/issues/04-escalation.md) |

新建功能：建 `.scratch/<feature>/PRD.md` 与 `issues/<NN>-<slug>.md`，复制[任务模板](../docs/templates/task.md)；小改动可省略 PRD，但要在任务中写明原因。领取 `planned` 且依赖已完成的任务；没有对应任务先建任务，不要直接改代码。

历史能力不回填成已完成独立验收任务；需要补验时另建任务并留下实际证据。
