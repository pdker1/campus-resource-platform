# 数据脚本打包边界

数据库结构的唯一维护源为 scripts/sql/schema.sql。本目录只在明确需要随发布产物携带脚本时使用，不复制一份独立维护的结构，也不放置启动时自动执行的 schema.sql 或 data.sql。

基础数据和样例按数据库设计，由独立脚本手动首次初始化。第一阶段已提供scripts/sql/base-data.sql、sample-data.sql及scripts/initialize-database.ps1；用户授权后已完成本机首次初始化，仍不随应用启动自动执行或覆盖数据。
