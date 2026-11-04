# Mapper XML

按 account / resource / reservation / violation / notification / statistics / audit 建立业务子目录。
当前没有业务 Mapper，不创建空 XML。Java Mapper 使用对应业务包及 `@Mapper`，数据库关系采用逻辑关联，禁止生成物理外键。
结构脚本唯一维护源为项目根目录 `scripts/sql/schema.sql`，应用不自动建表或装载种子数据。
