# 请求模块组织

client.ts 管理统一业务请求、请求头与错误识别；system.ts 单独处理基础进程探针，其 Actuator 响应不属于业务响应协议。

当前业务请求由account / student / resource / reservation / violation / statistics模块封装，模拟邮件和操作记录共用account请求文件；均使用统一request封装。按对应接口契约填写类型和请求参数，不直接传输持久化实体；不自动重试写操作。
