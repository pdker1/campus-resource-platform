# 图书馆网页端

学生与管理员共用本目录中的 Vue 应用。运行步骤见项目根目录 README.md。

开发：`npm run serve -- --host 127.0.0.1`，默认端口8070。

构建：`npm run build`，产物目录 `dist/`。

开发代理默认将 `/api` 转发至 `http://127.0.0.1:8080`，可通过 `API_TARGET` 环境变量调整。生产部署配置 `/api` 反向代理，或在构建时设置 `VUE_APP_API_BASE`。
