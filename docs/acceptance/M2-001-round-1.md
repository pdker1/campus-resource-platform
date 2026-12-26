# M2-001 独立验收第 1 轮

Task: M2-001
Reviewer: /root/m2_acceptance
Verdict: FAIL
Tested-Version: sha256:9d400afb4876b05f9bde90f6e3d00907a5b98ba1f2fc30eb6a0bbcd7ecb94a11
Date: 2026-12-26 12:35–12:38 UTC+08:00

## 验收范围与环境

[任务](../../.scratch/m2-review/issues/01-pending-reviews.md) · [需求](../../.scratch/m2-review/PRD.md) · [待办契约](../design/M2整室/申请与审批API.md#待我审批) · [复跑入口](../development/M2整室/12.M2整教室预约.md#5-m2-001-待我审批)

检查 `feature/m2-pending-reviews`，基线 `ff14e4b2f7249c2e9827a5233b58f1690f10a089`，加本轮未提交补丁。复核 Git 差异、未跟踪任务和前端测试。按任务约定重算 13 个文件的指纹，结果与上方版本一致。测试副本与工作区逐文件比对，workflow 主源码 42 个、web 源码 86 个及测试 13 个文件完全相同。Edge 所用 JAR 的 12 个 classroom 类与本轮 Maven 编译结果逐字节一致。

Windows、JDK 8u504、Maven 3.9.16、Node 24.14.1、MySQL 8.0.46。校验实例进程、监听端口及数据目录后使用专用库 `127.0.0.1:13306/fudan_workflow_m2_it`。Edge 无头浏览器访问 `http://127.0.0.1:29481`，经本机代理请求 `127.0.0.1:29482` 的真实 workflow。M1 身份和教室资料使用替身。仅使用临时账号和教室。

## 实际执行与结果

在目标仓库根目录执行以下命令。临时脚本为本轮环境专用，复跑须使用新的测试目录和独立数据，仓库内测试及场景见上方复跑入口。

```powershell
$root = Join-Path $env:TEMP 'campus-m2-ff14e4b-review-1798259048'
python -X utf8 "$root/fingerprint.py"
pwsh -NoProfile -File "$root/review-it.ps1"
pwsh -NoProfile -File "$root/review-web.ps1"
pwsh -NoProfile -File "$root/review-ui.ps1"
python -X utf8 scripts/check-doc-links.py
git -c core.whitespace=cr-at-eol diff --check
```

| 标准 | 操作及预期 | 实测证据 | 结论 |
| --- | --- | --- | --- |
| AC-1 | 审批默认全部，切换回第一页，本人和审批视图隔离，旧响应不得覆盖新视图 | Edge 全部 23 条，待办 21 条，切回全部 23 条。默认 API 本人 1 条。Vue 测试中迟到的第 2 页响应未覆盖待办第一页。额外延迟审批响应后，本人页却自动弹出他人详情和成功提示，见下节 | FAIL |
| AC-2 | 初审限显式分配，终审限他人初审，兼任取并集，申请人回避，无权限 403 | `pendingReviewsFilterBothStagesBeforeCountingAndPaging` 验证初审 2、终审 1、另一兼任账号 4、兼任原初审人 2、未显式分配 0，核对具体申请和本人回避。无权限账号 HTTP 403，仅有局部终审权限的服务调用也返回 403 | PASS |
| AC-3 | 排除到期、待核对和已处理单，读取不更新状态，先筛选再分页，审批后回有效页 | MySQL 读到授权全部 5 条、待办 2 条，页长 1 时前两页按创建时间倒序，第 3 页为空。已驳回及进入 CONFIRMING 的申请均不在待办。受控时钟到两条初审单的截止时刻总数依次降至 1 和 0，终审到点为 0，原状态仍分别是 PENDING_INITIAL、PENDING_FINAL。Edge 在第 2 页初审唯一一条后重读第 2 页和第 1 页，显示 20 条，另一终审账号待办增加 1 条 | PASS |
| AC-4 | 原查询、新查询、非法参数、工作流专项、前端测试和构建、需求与接口文档同步 | `Classroom*Test` 34 项通过，含 8 项 MySQL 集成，前端 114 项通过，均无跳过。类型检查、Vite 构建及标准 UI 脚本退出 0。未知 scope HTTP 400，页码 0、页长 101 在服务层返回 400。核对需求 3.1 和 API 的授权、边界、排序与只读行为。报告写入前链接检查 148 个文件、1652 个链接、0 错误，差异空白检查退出 0 | PASS |

## AC-1 失败复现与复验标准

[审批页面](../../web/src/views/ClassroomApplicationsView.vue) 第 87–121 行。切换范围时清空详情，但原来的 `execute()` 异步返回后仍赋值给 `detail` 和 `notice`。复用同一 Vue 页面组件时，浏览器后退可在审批尚未返回时切换到本人视图。

1. 用 Node 在内存中复用 [Vue 页面测试](../../web/tests/classroom-reviews.test.mjs) 的 setup 夹具，让 `actOnApplication` 返回受控 Promise。在待办页发起初审，切换到 `admin-classroom-applications`，再返回 `PENDING_FINAL`。预期 `detail === null`，实际出现旧申请对象，额外测试退出 1。
2. 在内存中复用 Edge 夹具，另换一组临时账号和教室。依次进入“我的整教室申请”“整教室审批”“待我审批”，选择他人的申请并确认初审。用 Playwright 的 `page.route('**/initial-approval')` 拿到 `route.fetch()` 的 HTTP 200 后暂缓转发。执行 `page.goBack()`，等“我的整教室申请”标题显示，再用 `route.fulfill({ response })` 放行。
3. 实际 URL 仍为 `/admin/classroom-applications`，本人卡片 1 条，另弹出他人申请 `M2-2ff2233f-ae83-4a02-af07-b406aabce03e` 的“待终审”详情和成功提示。可见对话框数量断言 `1 !== 0`，补充脚本退出 1。已查看临时截图 `back-edge-error.png`。同一账号仍有审批权，未观察到后端越权。

修复后应重跑成功和失败响应跨路由返回的场景，确认本人页没有旧弹窗、提示或详情回读，仍能加载本人列表，同时保留原审批页内的正常刷新。

## 未覆盖与结论

已查看常规路径的 `qa-desktop.png` 和 `qa-mobile.png`，390 像素宽度下页面与视口等宽。未运行完整真实 M1 占用链路、部署或合并门禁。该范围内未发现 SQL 权限、计数分页和原查询兼容问题。**本轮 FAIL**，原因是 AC-1 的旧审批响应跨页面显示。交由实施者修复并以新候选复验，报告不改变任务状态。
