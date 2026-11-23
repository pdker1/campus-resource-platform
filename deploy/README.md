# Windows本机部署

## 1. 组成

- 后端：server/target/reservation-server-0.1.0-SNAPSHOT.jar，127.0.0.1:8080。
- 前端：web/dist，由Nginx在127.0.0.1:8081提供；使用同源API代理。
- MySQL与Redis：沿用本机服务，通过后端环境配置连接；本工程不自动改动其数据或配置。

M2 整室和 M3 报修同由 workflow 服务处理，开发端独立运行于 127.0.0.1:8082，Nginx 将 `/api/v1/workflow/` 转发至该服务。首次联调使用[本机隔离环境](local-integration/README.md)，契约与验证见[维修联动](../docs/development/M3报修/08.M3维修联动.md)。

## 2. 操作顺序

先按[项目说明](../README.md)构建并启动后端，再用官方Nginx Windows 1.31.8发行运行。项目根目录执行：

```powershell
./scripts/start-nginx.ps1 -NginxExe 'C:/实际安装目录/nginx.exe'
```

脚本先检查配置再隐藏启动，写入被Git忽略的deploy/runtime目录。路径基于项目根目录prefix，不要求复制前端到Nginx安装目录。基础构建成功后访问 http://127.0.0.1:8081 。

停止或重载时使用同一个Nginx路径、项目prefix及配置文件：

```powershell
& 'C:/实际安装目录/nginx.exe' -p 'D:/实际项目目录/' -c deploy/nginx/nginx.conf -e deploy/runtime/nginx-error.log -s quit
```

需调整目录或端口时同时核对Nginx、后端环境及Vite代理。Nginx Windows用于当前本机demo，不作为大并发交付承诺。

## 3. 代理及响应

`/api/v1/workflow/` 转发至 workflow（M2 和 M3），其他业务 `/api/v1/` 原路径转发至 M1，API 错误保持 JSON 响应。Actuator 健康探针使用其运维协议，业务 API 使用 code / message / data。

入口index.html使用Cache-Control: no-cache重新校验，避免发布后新窗口长期引用旧版哈希资源；前端深层路由仍回落该入口，API不参与此回落。

普通代理连接超时5秒、读取等待60秒；导入读取等待900秒。请求体上限2MiB，后端单文件仍1MiB。导入413统一返回11007；上游不可达时返回503 / 10007。后端已有业务错误响应原样转发，不由Nginx掩盖。

Nginx不缓存业务响应，教室展示的no-store由后续接口实现保留。Authorization与Idempotency-Key按原值转发，不写入访问日志格式。

## 4. 配置与数据

Redis AOF everysec参考位于redis/redis-persistence.conf.example，仅供合并评估，不会被启动脚本执行。启用前先核对本机原配置、数据路径及备份，不能直接覆盖正在运行的服务配置。

M1 完整结构由 [schema.sql](../scripts/sql/schema.sql) 维护，已有库的维修来源升级使用[专用迁移入口](../scripts/migrate-room-maintenance.ps1)。M3 使用自己的业务库及[结构入口](../workflow/src/main/resources/schema.sql)，通过 HTTP 读取身份和写回 M1。

这里的既有 M1 与 Nginx 启动脚本负责启动已配置应用，存储准备按各自初始化或迁移入口执行。新的[隔离联调脚本](local-integration/README.md)会为本轮专用环境准备独立存储及数据。健康探针之外，按对应部署记录核对结构、数据与业务链路结果。
