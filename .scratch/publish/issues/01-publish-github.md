# 发布到 GitHub 并完善公开 README

Task: PUB-001
Status: ready-for-agent
Type: AFK
Implementer: /root
Parent: 无（发布操作，需求写在目标与验收标准中）
Stories: 无（非产品功能）

## 目标

把当前仓库的网页端源码、配置与文档发布到 `https://github.com/pdker1/campus-resource-platform`，并用一份面向外部读者的 README 说明项目、运行方式、配置、验证、部署与边界；发布内容不得包含本机配置、构建产物或密钥。

## 状态

in_review

## 依赖

- 无

## 验收标准

- [ ] AC-1：远端 `main` 指向本次发布提交，提交树与本地待发布文件逐项一致；使用快进推送，没有强制覆盖远端历史。
- [ ] AC-2：README 覆盖项目简介、功能、技术栈、架构、项目结构、快速开始、配置、验证、接口概览、部署、数据说明与已知限制；所有本地链接有效，命令与配置项和代码一致。
- [ ] AC-3：远端树不含 `.local/`、`node_modules/`、`target/`、`dist/`、`uploads/`、`.workbuddy/`、`.env*`；对真实口令、JWT 密钥与常见令牌模式扫描无命中。
- [ ] AC-4：`node scripts/delivery.mjs check` 通过，`node --test tests/delivery.test.mjs` 全部通过（当前 22 项）；文档链接有效。
- [ ] AC-5：远端仓库可访问，默认分支为 `main`，首页能读到 README；提交说明写明来源、基线性质与覆盖范围。

## 已完成

- 已确认远端只有初始化提交 `fa92a15`（`.gitignore` 与两行 README），可在其后快进追加，无需强推。
- 已确认 GCM 登录账号 `pengzhanyi` 对仓库有读写权限。
- 已用临时索引统计待发布文件 242 个，未被忽略的构建产物、依赖、`.local` 均为 0。
- 已对真实口令、JWT 密钥与令牌模式做脱敏扫描，命中仅为 `mysql.exe`、`com.mysql` 等子串，无真实泄漏。
- 已重写 README，补充 `.gitignore` 的 `.workbuddy/` 与 `.env*` 缺口。
- 2026-10-28：按用户要求删除 README 的「致谢与声明」并重新发布；验收标准同步去掉该章节，测试项数改为当前 22 项。

## 剩余

- 独立复核远端提交、README 与密钥扫描；按结论修复或如实记录。

## 阻塞

无

## 下一步

独立 agent 读取远端树与 README，复核 AC-1 至 AC-5 并写报告。

## 被测版本

sha256:dca3bfe2ec7aaffad7723cc53918d823fb47f347e108e72d129b6df9321d22f5

## 验收证据

尚未验收。
