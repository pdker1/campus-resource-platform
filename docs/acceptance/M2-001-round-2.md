# M2-001 独立验收第 2 轮

Task: M2-001
Reviewer: /root/m2_acceptance
Verdict: PASS
Tested-Version: sha256:8b047f9213ccc8581760c8cf99c026f006dc588e7a46bc0ffc1ccf5fa20adf85
Date: 2026-12-26 12:41–12:42 UTC+08:00

## 验收范围与环境

[任务](../../.scratch/m2-review/issues/01-pending-reviews.md) · [需求](../../.scratch/m2-review/PRD.md) · [第 1 轮报告](M2-001-round-1.md) · [复跑入口](../development/M2整室/12.M2整教室预约.md#5-m2-001-待我审批)

分支 `feature/m2-pending-reviews`，基线 `ff14e4b2f7249c2e9827a5233b58f1690f10a089` 加未提交补丁。检查差异及新增文件，实测前后均按任务约定重算 13 个文件的指纹，与本轮候选一致。本次独立重跑全部四项标准。

Windows、JDK 8u504、Maven 3.9.16、Node 24.14.1、MySQL 8.0.46。前端副本的 86 个源码文件和 13 个测试文件与候选相同。两轮工作流测试副本的 55 个源码及测试文件与候选一致。浏览器连接的 JAR 对应主源码 42 个文件，12 个 classroom 类与本轮 Maven 编译结果逐字节一致。

脚本校验进程、端口和数据目录后访问隔离库 `127.0.0.1:13306/fudan_workflow_m2_it`。Edge 访问 `http://127.0.0.1:29481`，代理连接 `127.0.0.1:29482` 的真实 workflow。M1 的身份和教室资料使用 HTTP 替身。两组浏览器场景各用新账号和教室，保留既有数据。

## 实际执行与结果

在目标仓库根目录执行。以下临时脚本只适用于本轮夹具。复跑可按上方仓库专题使用独立数据执行同一测试集与浏览器场景。

```powershell
$root = Join-Path $env:TEMP 'campus-m2-ff14e4b-review-1798259048'
python -X utf8 "$root/fingerprint.py"
pwsh -NoProfile -File "$root/review2-it.ps1"
pwsh -NoProfile -File "$root/review2-web.ps1"
pwsh -NoProfile -File "$root/review2-ui.ps1"
python -X utf8 scripts/check-doc-links.py
git -c core.whitespace=cr-at-eol diff --check
```

| 标准 | 操作和预期 | 实际证据 | 结论 |
| --- | --- | --- | --- |
| AC-1 | 默认全部，切换回第一页，旧响应不影响新范围或本人页 | Edge 默认“全部申请”23 条，切至“待我审批”21 条，审批后切回仍为 23 条。Vue 用例延迟全部第 2 页请求，待办仍在第 1 页，重进审批恢复全部。后退时分别延迟 HTTP 200 和 409，本人列表均为 1 条，无旧弹窗和提示 | PASS |
| AC-2 | 仅允许分配教室初审和他人初审后的终审，兼任合并，申请人回避，无权 403 | 真实 MySQL 的 `pendingReviewsFilterBothStagesBeforeCountingAndPaging` 核对申请编号。初审 2 条，终审 1 条，另一兼任人 4 条，原初审人兼任时 2 条，全校初审权限无分配 0 条。申请人在两阶段均被排除。无权账号实测 HTTP 403，局部终审授权也未通过服务校验 | PASS |
| AC-3 | 排除到期、待核对和已处理，读取不改状态，按筛选结果计数分页，审批后处理空末页 | MySQL 全部 5、待办 2，页长 1 时按创建时间倒序读两页，第 3 页为空。已驳回和 CONFIRMING 单不在待办。截止时初审计数依次变为 1 和 0，终审为 0，原单仍为 PENDING_INITIAL、PENDING_FINAL。Edge 初审第 2 页唯一一条后依次查询第 2 页和第 1 页，显示 20 条，另一账号终审待办增加 1 条 | PASS |
| AC-4 | 验证新旧查询、非法参数、工作流专项、前端测试与构建，同步需求和 API | HTTP 默认本人 1 条，review 23 条，pending 21 条，未知 scope 400。服务测试页码 0 和页长 101 均为 400。工作流 34 项通过，含 8 项真实 MySQL，前端 116 项通过，均无跳过。类型检查、Vite 构建、链接与空白检查均退出 0。核对[需求第 3.1 节](../Requirement/整教室预约/整教室预约-需求文档.md#31-审批列表m2-r082026-12-26-增量)与[待办接口](../design/M2整室/申请与审批API.md#待我审批)，授权、时限、排序与只读条件一致 | PASS |

## 第 1 轮失败项复验

[审批页面](../../web/src/views/ClassroomApplicationsView.vue) 在切换范围时清除忙碌状态并立即加载新列表，审批成功、失败、详情回读及收尾都校验请求是否仍属于当前视图。[页面测试](../../web/tests/classroom-reviews.test.mjs) 新增的“审批成功回执迟到时不覆盖本人申请页”和“审批失败回执迟到时不覆盖本人申请页”均独立运行通过。

1. **真实成功响应**。进入本人页、审批页、待我审批，确认初审。在 Edge 中用 Playwright 暂缓向页面交付初审 HTTP 200，浏览器后退至本人页再放行。本人卡片 1 条，审批弹窗 0，成功提示 0。请求记录以 `scope=mine&pageNo=1&pageSize=20` 结束，未回读旧详情。
2. **真实失败响应**。用 Node 在内存中复用浏览器夹具，换用另一组临时账号和教室。拦截初审请求，先通过另一请求驳回同一申请，随后将原初审请求送到 workflow，确认得到 HTTP 409。后退并等本人页显示 1 条后再放行 409。本人页仍为 1 条，弹窗、成功与错误提示均为 0，放行后没有追加请求，脚本退出 0。

查看临时截图 `qa2-desktop.png`、`qa2-mobile.png` 和 `qa2-back.png`。390 像素宽度下页面与视口等宽，后退后只有本人卡片和申请入口。第 1 轮问题已关闭。

## 未覆盖与结论

**本轮 PASS**。未复验真实 M1 终审占用、外部部署或合并门禁。结论仅针对上述本地候选和任务范围，人工审阅与提交另行处理。
