# 请求模块组织

client.ts 管理统一业务请求、请求头与错误识别；system.ts 单独处理基础进程探针，其 Actuator 响应不属于业务响应协议。

当前业务请求由account / student / resource / reservation / violation / statistics模块封装，模拟邮件和操作记录共用account请求文件；均使用统一request封装。按对应接口契约填写类型和请求参数，不直接传输持久化实体；不自动重试写操作。

assistant.ts 封装全局悬浮助手：`interpretAssistant` 调用 workflow 助理解释接口（单独45秒超时，仅发送用户文本和最小草稿上下文），`createAssistantGateway` 复用既有业务请求文件完成查询与经确认的写操作。确定性草稿状态机在 `src/utils/assistant.ts`，界面在 `src/components/CampusAgentDrawer.vue`，由 `ApplicationShell.vue` 在学生端和管理端共用壳内挂载。前端不保存也不传递任何模型密钥，只使用当前 Pinia 会话 Bearer；未配置服务端模型时提示不可用且不影响既有页面。设计与验证见[前端大模型助手](../../../docs/design/业务代理/前端大模型助手.md)。
