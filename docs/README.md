# 文档地图

## 新接手阅读顺序

| 顺序 | 文档 | 读完能做什么 |
| --- | --- | --- |
| 1 | [根 README](../README.md) | 启动、验证、部署，知道仓库现状 |
| 2 | [协作约定](../AGENTS.md) | 知道红线与上手顺序 |
| 3 | [业务词汇](../CONTEXT.md) | 用统一术语描述需求与缺陷 |
| 4 | [增量交付流程](workflow.md) | 建任务、固定版本、独立验收、过门禁 |
| 5 | [版本控制与发布](version-control.md) | 判断哪些产物入库、怎么提交合并、怎么打标签 |
| 6 | [任务索引](../.scratch/README.md) | 找到当前要做的事 |

## 按问题查找

| 想知道 | 看 |
| --- | --- |
| 怎么启动、构建、验证、部署 | [根 README](../README.md) |
| 当前有哪些任务、做到哪一步 | [任务索引](../.scratch/README.md) 与任务文件 |
| 如何复核物业报修的迭代和预约联动 | [M3 课程评审与现场演示](m3-review.md) |
| 任务怎么写、验收报告怎么写 | [流程](workflow.md) · [任务模板](templates/task.md) · [验收模板](templates/acceptance.md) |
| 哪些文件必须提交、提交说明怎么写 | [版本控制](version-control.md) · [合并请求模板](templates/merge-request.md) |
| 部署版本怎么标记、怎么回溯 | [版本控制](version-control.md) · [发布记录模板](templates/release.md) · [发布记录](releases/README.md) |
| 分诊标签与执行状态的区别 | [标签映射](agents/triage-labels.md) |
| 历史验收结论与版本清单 | [验收记录说明](acceptance/README.md) |
| 业务术语的准确含义 | [业务词汇](../CONTEXT.md) |

## 接手自检

按[根 README](../README.md) 的「接手时先跑三条自检命令」执行；预期为 PASS、`sha256:...`、交付测试全部通过。任一失败，先读对应任务与报告，不要直接改实现或删除记录。

## 分工原则

- 同一事实只写一处：运行命令在 README，生命周期在 workflow，版本规则在 version-control，格式在 templates；入口页只链接，不复制段落。
- 改规则时同步改入口页与相关任务，避免留下两套说法；冲突时以更具体的文档为准并修正另一处。
- 历史记录（PRD、任务、验收、发布）只追加不重写；结论变了另开新记录，旧记录保留。
