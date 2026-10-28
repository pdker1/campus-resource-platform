# 项目协作约定

给接手的人或 coding agent：先读这一页，再按[文档地图](docs/README.md)进入细节。

## 上手顺序

1. 读[根 README](README.md) 的「快速开始」「交接现状」，确认能启动、能验证。
2. 读[业务词汇](CONTEXT.md)，统一术语。
3. 读[增量交付流程](docs/workflow.md)，知道任务状态与完成条件。
4. 打开[任务索引](.scratch/README.md)，认领 `planned` 且依赖已完成的任务；没有对应任务先建任务。
5. 提交、合并、发布前读[版本控制与发布追溯](docs/version-control.md)，并取得人工确认。

## 硬规则

- **任务记录**：需求放 `.scratch/<feature>/PRD.md`，任务放 `issues/<NN>-<slug>.md`，用[任务模板](docs/templates/task.md)的十个栏目；中断、阻塞、交接都要更新任务，聊天记录不算持久记录。
- **独立验收**：实现者不能验收自己的变更。优先独立子 agent 实际执行；环境不支持时由非实现者的人执行并写报告。只看总结、只读代码、只给建议都不算通过。
- **完成门禁**：依赖完成、标准逐项有实测、PASS 报告版本一致、剩余与阻塞为“无”、文档同步，再跑完成门禁。完成不等于已提交。
- **数据安全**：只操作隔离账号与临时数据；不清空 MySQL、Redis、真实预约或 `uploads/`；密钥只从 `.local/env.ps1` 读取，报告不写口令。
- **工作区保护**：当前有未提交重构，禁止 `git clean`、`reset --hard`、`checkout -- .`；冲突只能由人解决，agent 发现冲突立即停止。
- **提交与发布**：提交说明关联任务并写原因；AI 变更经人查看 diff 后提交；合入 `master` 走合并请求评审；部署用附注标签并在 `docs/releases/<tag>.md` 记录。

## 环境适配

- 默认 Windows + PowerShell。其他平台需自备 MySQL/Redis 与等价环境变量，脚本不保证直接可用。
- `to-prd`、`to-issues`、`grill-with-docs` 是可选 skill；没有时直接按模板写 Markdown，不阻塞交付。
- 没有子 agent 时，独立验收由人执行并写报告；仍不允许实现者自验。

## Agent skills

### Issue tracker

本地 Markdown：需求与任务在 `.scratch/<feature>/`，不向外部平台发布。详见[任务平台约定](docs/agents/issue-tracker.md)。

### Triage labels

五个默认分诊标签；分诊与执行状态分开记录。详见[标签映射](docs/agents/triage-labels.md)。

### Domain docs

单一图书馆预约上下文：[CONTEXT.md](CONTEXT.md)。规则见[业务文档约定](docs/agents/domain.md)。

## 完成条件

用户可针对具体任务明确授权自动测试验收。此时在任务中记录 `Acceptance: reusable-tests`、`Acceptance-Authorization: user` 和用户原话；报告使用真实执行者身份及 `Method: reusable-tests`，不冒充独立验收。完成门禁识别该例外，其他任务仍按默认独立验收规则执行。

只有同时满足以下条件才能把状态改为 `done`：依赖已完成；全部标准有实测证据；独立验收 PASS；报告、任务与当前被测版本一致；剩余与阻塞均为“无”；文档与索引已同步；完成门禁通过。标记后再次运行门禁。

无法启动验收、环境不可用、用例未覆盖或验收失败时，保留 `in_review` 或 `blocked`，如实记录下一步。
