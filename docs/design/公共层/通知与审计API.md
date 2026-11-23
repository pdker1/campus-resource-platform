# 通知与审计API

原章节编号保留，便于按 Git 历史对照。

## 9. 模拟邮件与管理操作记录

### 9.1 模拟邮件

| 编号 | 方法 / 路径 | 权限 / 用途 | 参数 | 成功响应 |
|---|---|---|---|---|
| N01 | GET /admin/mock-emails | 全校 notification.read；发送记录 | Q P，recipientAccountId?、reservationId?、templateCode? | 200 Page<MailSummary> |
| N02 | GET /admin/mock-emails/{id} | 全校 notification.read；查阅正文 | 路径邮件id | 200 MailDetail |
| N03 | POST /admin/mock-emails/{id}/delivery-retries | 全校notification.manage；明确失败或结果不明的预约邮件重试 | 路径邮件id；JSON reason必填1—200字符、acceptDuplicateRisk可选布尔默认false | 200 MailDetail |

普通预约通知由业务节点生成。默认只保留模拟邮件，显式启用后仅五类新预约通知进入SMTP队列，历史及恢复码不补发；找回验证码的申请是A05，N01 / N02 / N03不参与身份核验，也不提供任意发邮件或学生消息接口。

MailSummary / MailDetail新增平铺字段 `deliveryStatus / deliveryAttemptCount / deliveryAttemptLimit / deliveryNextAttemptAt / deliveryAcceptedAt / deliveryLastErrorCode`。无投递行时状态为MOCK_ONLY，其余为PENDING / SENDING / ACCEPTED / RETRY / FAILED / UNCERTAIN / SUPPRESSED。ACCEPTED表示SMTP最终接收，非已读。受控错误码不包含SMTP原文、凭据或额外收件人数据。

N03仅允许FAILED / UNCERTAIN，后者必须`acceptDuplicateRisk=true`；开关关闭返回503，无投递行404，其他状态或提醒已失效返回409。成功只重新入队及写重试审计，不表示请求内已经送达。DATA回执不明和租约过期不会自动重发，手工操作可能重复收信，详见[通知专题](../../development/公共层/11.预约邮件真实投递.md)。

### 9.2 管理操作记录

| 编号 | 方法 / 路径 | 权限 / 用途 | 参数 | 成功响应 |
|---|---|---|---|---|
| L01 | GET /admin/operation-logs | 全校 audit.read；操作记录 | Q P，operationSource?、actionType?、objectType?、objectId? | 200 Page<OperationLog> |

objectId 筛选须同时给出 objectType；枚举见第11节。不提供客户端新建操作记录、编辑、删除或导出接口；由对应业务事务生成。邮箱自助重置的操作者是经恢复校验的账号本人，source=EMAIL_SELF_SERVICE；管理动作source=ADMIN。主动改密不新增审计，恢复资源不增加未定义的审计动作。

UPDATE_ROOM_RULES沿用既有动作标识，当前仅表示空间开放、关闭时间调整；details中的配置前后值不包含已取消的时长上限。
