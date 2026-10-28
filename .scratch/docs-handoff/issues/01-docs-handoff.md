# 精简文档并保证可直接交接

Task: DOC-001
Status: ready-for-agent
Type: AFK
Implementer: /root
Parent: 无（文档整理，小改动；需求写在目标与验收标准中）
Stories: 无（非产品功能）

## 目标

把常读文档压缩到“新接手的 coding agent 只读仓库就能开始干活”的程度：入口清楚、同一事实只有一处权威来源、命令与环境假设准确、现有约束不丢。只改文档，不改代码、脚本与测试。

## 状态

done

## 依赖

- 无

## 验收标准

- [x] AC-1：冷读演练通过——验收者只读仓库文档，能独立回答五个问题：怎么启动与验证；当前有哪些任务及状态；改一个后端接口从建任务到合并要走哪些步骤；哪些文件必须提交、哪些绝不能提交；部署后如何从标签回溯到提交与变更清单。无需向实现者提问。
- [x] AC-2：去重后每类事实只有一处权威来源：运行与验证在根 README，生命周期与门禁在 `docs/workflow.md`，产物/提交/分支/标签规则在 `docs/version-control.md`，格式在 `docs/templates/`；入口页只链接不复制命令。
- [x] AC-3：现有约束无删减——十栏目任务模板、独立验收、完成门禁、四类版本控制规则、安全红线（隔离数据、密钥不外泄、禁止 `git clean`/`reset --hard`）仍可逐条找到。
- [x] AC-4：环境与命令准确：Node 版本、端口 8070/8080、jar 名、启动与验证脚本、MySQL/Redis 假设与实际一致；Windows + PowerShell 的平台假设写明。
- [x] AC-5：常读文档（README、AGENTS、CONTEXT、docs/*.md、docs/agents、docs/templates、两份目录说明、任务索引）总行数低于改动前 738 行，且没有靠删除必要约束换取篇幅。
- [x] AC-6：所有本地链接有效，`node scripts/delivery.mjs check` 通过，`node --test tests/delivery.test.mjs` 仍为 21/21；未修改 `scripts/`、`tests/` 与应用代码。

## 已完成

- 已盘点 16 份常读文档（738 行）与重复内容：AGENTS 与 workflow 重复命令，workflow 与 version-control 重复提交顺序，README 与 docs/README 重复基线描述。
- 已核对实际环境与配置：Node v22.22.2、前端端口 8070、后端 8080、jar `Library-Server-1.0.jar`、`vue.config.js` 代理、`start.ps1` 流程与环境变量名。
- 已重写入口：README（功能表、环境变量形状、快速开始、验证、数据、部署、交接现状）、AGENTS（上手顺序、硬规则、环境适配、skills 兼容）、docs/README（阅读顺序、按问题查找、接手自检）。
- 已重写流程与规则：workflow 改为七节；version-control 去掉与 workflow 重复的提交顺序，保留四类规则与现状；issue-tracker 与任务索引精简。
- 已去重：命令归 README，生命周期归 workflow，版本规则归 version-control，格式归 templates；入口页只链接。
- 自测：常读文档 727 行（改前 738），`node scripts/delivery.mjs check` PASS，21 项测试通过。另在 VCS-001 的 Comments 追加一条 `.workbuddy` 观察，不改变其任务契约与内容指纹。
- 第 2 轮独立验收 PASS，但指出首个发布回溯命令会低估范围：`git show --stat` 只反映标签提交本身。已改用 `git log --oneline --stat` 并注明边界，重新生成版本。
- 第 3 轮独立验收 PASS：临时仓库三提交实测 `show --stat` 只列最后一个文件、`log --stat` 覆盖全部；版本 `86763b21…`、检查与测试均通过。

## 剩余

无

## 阻塞

无

## 下一步

无。提交、合并与 `v0.1.0` 标签需项目所有者确认后按规范执行，不属于本任务。

## 被测版本

sha256:86763b212078cead438f3d91ce1614774aff9f9a501609ad143d1a58c506c3d0

## 验收证据

第 3 轮独立验收 PASS：[r3 报告](../../../docs/acceptance/DOC-001/2026-10-28-r3.md)。

## Comments

- 2026-10-28：只改文档，不改代码、脚本与测试；提交、合并、打标签仍待人工确认。
- 2026-10-28：第 1 轮冷读验收 FAIL，指出管理员密码语义、`.workbuddy` 缺口、首版回溯命令、入口页复制命令、门禁示例写死 ID；已逐项修正。[r1](../../../docs/acceptance/DOC-001/2026-10-28-r1.md)
- 2026-10-28：第 2 轮 PASS，但指出首个发布回溯命令低估范围；改用 `git log --stat` 后重验。[r2](../../../docs/acceptance/DOC-001/2026-10-28-r2.md)
- 2026-10-28：r1、r2 的版本已被 r3 取代，报告原样保留，不改写结论。
