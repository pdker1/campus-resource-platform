# 图书馆预约后端

Spring Boot 2.7.18、MyBatis、MySQL8、Redis，JDK8。

完整启动步骤见根目录 README.md。

连接配置使用环境变量：`DB_URL`、`DB_USER`、`DB_PASSWORD`、`REDIS_HOST`、`REDIS_PORT`、`REDIS_DATABASE`、`REDIS_PASSWORD`。`LIBRARY_ADMIN_PASSWORD` 用于首次创建管理员网页账号；`JWT_SECRET` 使用 Base64 编码的随机密钥。

`sql/init-web.sql` 和 `sql/seed-web.sql` 为当前网页版本的建表与示例数据，不执行删库操作。后端启动时补充网页账号、签到表和预约唯一索引。
