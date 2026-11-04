# 复旦大学预约系统

前后端基础工程。设计入口为[设计文档索引](docs/design/README.md)，交互参考保留在prototype。

## 1. 工程范围

| 目录 | 内容 |
|---|---|
| web | Vue 3 / TypeScript / Vite，包含路由、内存会话、请求封装、主题及基础连接检查 |
| server | Java 8 / Spring Boot 2.7.18 / MyBatis-Plus / Sa-Token / Redis，包含启动配置、公共响应、异常及认证接入边界 |
| deploy | Windows Nginx配置及Redis持久化配置参考 |
| scripts | 启动脚本；sql/schema.sql仍为唯一结构源，不自动执行 |
| prototype | 已有交互原型，独立于正式工程，不作为后端业务实现 |

本次未实现51个业务接口，不提供模拟登录或伪造预约成功。首页统一进入/login，学生及管理员在同一登录页切换身份；当前仅保留登录模块占位。教室展示不作为首页入口，后续由管理员选择自习室后打开/display/:roomId指定展示窗口。指定展示仍遵循已确认的无需再次登录规则。MinIO已按用户要求从CLAUDE.md移除，工程不引入MinIO、Spring Security、物理外键或自动建表。

## 2. 环境与安装

Java 8、Maven 3.9.16、Node 24.14.1，依赖精确版本见server/pom.xml、web/package.json及package-lock.json。

在项目根目录执行：

```powershell
mvn.cmd -f server/pom.xml verify
Set-Location web
npm.cmd ci
npm.cmd run build
npm.cmd test
Set-Location ..
```

若本机npm全局设为离线或配置了不可达代理，需要在自己的可联网环境完成npm ci；不要为本项目覆盖全局配置。本次验证使用项目内.tools缓存，工具和缓存不进入Git。

## 3. 开发启动

分别在两个终端的项目根目录执行：

```powershell
./scripts/start-server.ps1
```

```powershell
./scripts/start-web.ps1
```

打开 http://127.0.0.1:5173 。前端/api/v1和/actuator/health由Vite代理至127.0.0.1:8080。

默认foundation配置允许在未初始化业务数据库时启动，用于基础工程验证。其GET /actuator/health只表示后端进程存活，采用Actuator原生`{"status":"UP"}`响应，不代表数据库、Redis或业务已就绪。探针不计入51个业务API，不返回内部组件细节。

## 4. 本地存储配置

正式接入存储前，通过进程环境设置DB_HOST / DB_PORT / DB_NAME / DB_USERNAME / DB_PASSWORD和REDIS_HOST / REDIS_PORT / REDIS_DATABASE / REDIS_PASSWORD。默认库名fudan_reservation，连接UTC时区；实际口令不进入仓库。

```powershell
$env:DB_PASSWORD = '替换为本机数据库口令'
./scripts/start-server.ps1 -Profile local
```

也可将server/src/main/resources/application-local.yml.example复制为同目录application-local.yml，按文件说明配置，实际文件已忽略。启用local配置后，健康探针包含数据库及Redis连接的整体状态；缺失数据库、口令错误或服务不可达时应为DOWN，而不是伪装就绪。

本轮没有建库、建表、写入样例或修改Redis持久化。schema.sql、基础数据及样例的手动执行仍需后续安排；禁止把原型LocalStorage直接导入正式系统。

## 5. 本机交付入口

前端构建后，按[部署说明](deploy/README.md)使用Nginx。访问 http://127.0.0.1:8081 ，后端Jar仍独立运行。源码不包含Nginx二进制；本次验证下载的官方发行仅保存在被忽略的.tools目录。

## 6. 基础层使用约定

- 业务返回使用ApiResponse，分页使用PageResult，接口ID在VO中定义为String；没有将所有Long全局转换为字符串，统计计数仍为数值。
- PageQuery用于格式校验，必须由调用接口使用@Valid；业务输入使用DTO且未知写入字段拒绝，Entity不直接作为HTTP输入输出。
- Service采用接口及业务模块内impl实现，Mapper使用对应业务包和@Mapper。当前package-info.java声明模块边界，不提供空业务增删改查实现。
- 后端认证边界已注册学生、管理员、字典及本人受保护路径。没有凭证返回401；账号模块尚未提供AccountAccessVerifier时，有凭证也不能通过完整访问校验。后续该模块必须核对数据库凭据版本、学生资格及身份范围，不能删除这一步变成只检查Token。
- 前端会话只存Pinia内存，刷新即清除；路由守卫只做导航，服务端继续负责真实权限。请求层没有自动重试；预约重试必须由业务调用方复用原Idempotency-Key。
- 明确校验错误不清理当前登录；会话失效或资格停用才清理。提交结果不明保留错误数据供业务处理，不以超时推断事务回滚。
- 扫描5秒、业务视图15秒、教室展示30秒已写为基础配置，尚未注册业务调度或轮询任务；每个具体模块按设计接入后再验证节点与边界行为。

## 7. 验证命令及边界

```powershell
mvn.cmd -f server/pom.xml verify
npm.cmd --prefix web run build
npm.cmd --prefix web test
```

后端基础集成测试覆盖统一错误、分页范围、未知字段、认证边界、结果不明及时间 / ID传输；前端基础测试覆盖响应识别、会话清理条件及结果不明标记。它们不替代预约并发、数据库事务、Redis故障、密码重置和1000条导入等后续业务验收。

2026-11-04已完成：Java8下Maven verify（7项通过）、前端类型检查及生产构建、前端基础测试（3项通过）、Nginx配置检查与8081入口验证。已验证代理可连接后端进程；深层路由可直接访问，未知API返回JSON错误。原临时工程检查页已按用户纠正改为统一登录入口，不保留三个并列入口；健康检查使用/actuator/health，不放在产品登录流程中。Element Plus采用按需引入，当前生产构建无大文件警告。
