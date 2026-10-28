# 本地 Markdown 任务平台

仓库无 remote，需求与任务都放在仓库内，不创建远程 Issue。

- 功能目录 `.scratch/<feature>/`：需求 `PRD.md`，任务 `issues/<NN>-<slug>.md`，索引入口 `.scratch/README.md`。
- 任务 ID 如 `DEV-001`，编号不复用；状态以任务文件为准，索引只链接，不维护第二套状态。
- `Status:` 是分诊标签，`## 状态` 是执行状态，两者不混用；含义见[标签映射](triage-labels.md)。
- 领取：`planned` + `ready-for-agent` + 依赖已完成；已被他人认领先协调，不覆盖其进度。
- 没有 `to-prd`/`to-issues` skill 时，按[任务模板](../templates/task.md)直接写 Markdown；“发布 Issue”即创建文件，“读取 Issue”即读文件与 Comments。
- 拆分用可独立验证的完整增量，记录 AFK/HITL、父需求、覆盖故事与依赖。
- 任务关闭后按[版本控制](../version-control.md)提交与合并；agent 不自行推送、不解决冲突。
