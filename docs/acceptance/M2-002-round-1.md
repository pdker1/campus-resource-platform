# M2-002 独立验收第 1 轮

Task: M2-002
Reviewer: /root/m2_acceptance
Verdict: PASS
Tested-Version: sha256:19189e7825685c48b7256a70e8176545f3d56e79024f4cd4a2fd575e5295e425
Date: 2026-12-26 13:16–13:21 UTC+08:00

## 验收范围与环境

[任务与七项标准](../../.scratch/m2-pj/issues/02-integration.md) · [需求与确认范围](../../.scratch/m2-pj/PRD.md) · [仓库复验步骤](../development/M2整室/12.M2整教室预约.md#6-m2-002-人数上限撤回与真实占用)

独立审查分支 `feature/m2-pj-integration`，基线 `9515a0ce2dc5e50ef55e83082f94d44f897159c5` 加未提交变更。检查 Git 差异、未跟踪任务和迁移。按候选脚本核对 35 个文件，指纹与本轮候选一致。测试副本与工作区比对，server 源码及测试 265 个文件、workflow 56 个、Web 源码 86 个、前端测试 13 个和网络脚本完全一致。运行包内 M1 的 220 个类和 workflow 的 46 个类与构建目录逐字节一致，迁移内容匹配。独立构建的 58 个前端文件在服务目录中均有相同内容。

环境为 Windows、JDK 8、Maven 3.9.16、Node 24.14.1、MySQL 8.0.46、Edge 无头浏览器。只使用 `http://127.0.0.1:18081` 隔离联调环境、测试账号和临时教室。真实 M1、workflow 和数据库参与业务请求。工作流专项使用专库 `fudan_workflow_m2_it`，迁移使用独立的 `fudan_workflow_m2_upgrade_ind` 与 `fudan_workflow_m2_fresh_ind`。未操作演示或线上数据。

## 实际命令

从目标仓库根目录调用本机专用夹具。网络恢复脚本在 Edge 完成后启动，工作流专项与变异验证串行。复跑请按上方仓库步骤准备新账号、临时数据库及副本。

```powershell
$r = Join-Path $env:TEMP 'm2-pj-1798260743'
python -X utf8 "$r/candidate.py"
pwsh -NoProfile -File "$r/edge.ps1"
pwsh -NoProfile -File "$r/network.ps1"
pwsh -NoProfile -File "$r/upgrade.ps1"
pwsh -NoProfile -File "$r/web.ps1"
pwsh -NoProfile -File "$r/suite.ps1"
$m = (Get-Content -Raw -Encoding utf8 "$r/mutate.ps1").Replace('$ind-mutant','$indMutant')
& ([scriptblock]::Create($m))
git -c core.whitespace=cr-at-eol diff --check
python -X utf8 scripts/check-doc-links.py
```

临时变异脚本的变量名包含连字符，PowerShell 预检报解析错误。只在内存中更正该变量名，保留原断言、专库检查及目录。变异仅发生在隔离副本。另用 Node 载入真实 Vue 表单的 setup，替换请求以模拟明确失败和结果不明，核对重新提交的请求标识。

## 实际结果

| 标准 | 操作和预期 | 实测结果与证据 | 结论 |
| --- | --- | --- | --- |
| AC-1 | 三个不同账号跟踪同一申请，按授权和节点转移待办，历史可查 | 申请 `M2-ff2dc2f7-40f9-4f51-9441-79d8a51bea44` 初审前只在已分配教室的初审人待办，初审后仅在终审待办，终审后退出并保留在 review。其他教室初审、本人初审及无审批权查询均为 403 | PASS |
| AC-2 | 批准占满整室，保护个人预约，驳回后恢复可用 | 同室 10–12 时可用座位 0，座位图全部 OCCUPIED，唯一有效来源 M2。10–11 时个人提交 409/14002，同室 12–13 时与别室 10–11 时成功。另一笔 8–9 时驳回后个人下单 RESERVED，原批准来源仍为 1。既有个人预约与新整室申请重叠时保留个人单 | PASS |
| AC-3 | 真实并发仅一个占用者，先后两类写入故障可恢复 | 个人对终审、终审对终审各仅一个重叠占用者。丢弃 1 次 M1 成功回执，重启 workflow 后仍为待核对，原单恢复后有效来源 1 条。写入前注入 503 时 CONFIRMING 且有效来源 0，恢复后原单有效来源 1 条 | PASS |
| AC-4 | 精确截止时超时，破坏比较条件应被测试检出 | 受控时钟到截止时先落 EXPIRED，无撤回事件。仅在副本把待办的 `deadline_at>?` 改为 `deadline_at>=?`。存储测试第 166 行报 `expected: <1> but was: <2>`，1 项失败。未改副本重跑同一用例 1 项通过，无跳过。专题第 6 节包含操作和预期 | PASS |
| AC-5 | 只允许本人撤回未到期的两级待审单，重复调用不新增事件，和终审互斥 | 网络测试两级撤回均无 M1 来源，非本人 404，已批准 409。存储测试核对待终审撤回保留初审意见及 SUBMITTED、INITIAL_REVIEW、WITHDRAWN 三条事件，重试无重复。到期优先超时，核对中 409。终审与撤回并发只得一个 200 和一个 409，结论事件仅 1 个，M1 来源与胜出状态一致 | PASS |
| AC-6 | 页面与接口核实人数上限和默认值，变更人数区分请求，容量缩减后终审不占用 | Edge 真实登录，2 座教室默认 1，填 3 提示超限，填 2 提交 201。HTTP 省略等于 1，同键改 2 返回 409。0、负数、小数、字符串、null、布尔值、整数溢出和超限均为 400。Vue 补测明确失败后改人数换新键，503 后锁定表单并沿用原键重试。3 座注销 1 座后原 3 人申请终审 REJECTED、M1_14007，有效来源 0 | PASS |
| AC-7 | 旧单可查、原键回放，重复升级无损，文档和前端同步 | 基线旧库插入历史单和事件，首次升级执行新迁移，第二次 steps 为空，status 兼容，结构与候选空库相等。旧单 M2-legacy 保留 PENDING_INITIAL、NULL 人数、原摘要和 CREATE。存储测试用旧摘要回放原 ID，审批后仍不倒填人数。前端 118 项、工作流 39 项（含 10 项 MySQL）均通过，无跳过。类型、构建、链接、空白检查通过 | PASS |

## 复核证据与审查结论

- 运行 `node scripts/verify-classroom-booking-network.cjs --recovery` 的本轮报告生成于 `2026-12-26T05:20:47.837Z`，15 组通过。恢复证据为 `droppedCommittedResponses=1`、`pendingSurvivedRestart=true`、`sourceRows=1`、`preWriteFailureRemainedUnoccupied=true`、`serviceRecoverySourceRows=1`。原始日志在临时环境的 `ind-net.log`、`ind-it.log`、`ind-web.log`、`ind-mutation.log` 和 `ind-retest.log`。
- 已查看本轮 `limit.png`、`withdraw.png` 和 `result.png`。取消撤回后可再次确认。重新登录时 390 像素宽度下无横向溢出，显示“已撤回”、2 人和撤回时间，撤回按钮消失。
- 核对[业务规则](../Requirement/整教室预约/整教室预约-需求文档.md#32-使用人数与本人撤回m2-0022026-12-26-增量)、[申请与撤回](../design/M2整室/申请与审批API.md#使用人数和撤回)及 [M1 容量契约](../design/M2整室/整室资格与占用API.md)。申请行锁内判断撤回，首次取得占用在教室锁内复核容量。旧请求摘要、历史人数和迁移策略与实测相符。未发现阻断本次交付的授权、一致性或回归问题。

## 未覆盖与结论

**本轮 PASS**，仅针对上述候选和七项标准。未复验生产发布、外部网络、多人会话申请或批准后取消。M1 专项 33 项通过为实施者已有日志，本轮独立证据来自真实 M1 联动，不将该专项计为本人重跑。人工验收、提交、合并和发布另行处理。
