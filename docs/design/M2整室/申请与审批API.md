# 申请与审批 API

申请与审批请求进入 workflow。终审写回由 M1 在当前房间和时段上裁决；请求成功的判定需同时核对工作流与来源状态。

统一前缀为`/api/v1/workflow/classroom-applications`，响应沿用`{code,message,data}`。标识符均为字符串，申请ID为`M2-UUID`，日期时间为UTC `Z`字符串，服务端按北京时间校验未来整点、同日和7自然日；不套M1四小时上限。文字按完整Unicode字符计数，数字或布尔不能冒充字符串字段。

| 方法及路径 | 输入与行为 |
|---|---|
| POST 前缀 | UUID格式`Idempotency-Key`；`{roomId,startAt,endAt,purpose?,attendeeCount?}`，用途可选、最多2000字符，不要求标题。201返回申请；同账号同键同内容回放原记录，异内容409；新建要求独立资格，待改密学生403/11003 |
| GET 前缀 | `scope=mine / review / pending`，默认 mine。pageNo 从 1 开始，pageSize 默认 20、最大 100。mine 仅本人，review 为显式初审房间或系统终审的全校范围，二者保留历史。pending 仅限本人当前可审批的申请 |
| GET `/{id}` | 本人或当前有范围的审批者可读，附处理事件；资格撤销不删除本人历史，无权读取404 |
| POST `/{id}/initial-approval` | 目标教室显式初审权限，申请者回避；无请求体或`{comment?}`，意见可选、最多500字符 |
| POST `/{id}/final-approval` | 当前系统终审权限，与申请人、初审人不同；同样支持可选意见。先保存意图，再经M1当前资格及资源复核 |
| POST `/{id}/rejection` | 仅当前阶段相应审批者可驳回，申请人回避；意见可选，无意见仍保存INITIAL_REJECTED或FINAL_REJECTED稳定结果码 |
| POST `/{id}/withdrawal` | 无请求体。仅申请人可撤回本人未截止的两级待审单。200 返回 `WITHDRAWN`，同人重复调用不重复记录。非本人 404，已过期、核对中或其他终态 409。行锁内核对状态和截止，不向 M1 发起释放 |
| POST `/{id}/sync` | 当前可读该申请的人可发起核对。恢复已保存的同步意图。即使进入时没有待同步意图，也会将已过截止的待审申请置为 EXPIRED，或在已批准时段结束后登记 RELEASED 意图并向 M1 核对、释放占用。其余情况返回现状。只需读当前记录时使用详情 GET |

列表返回`{items,total,pageNo,pageSize}`。申请返回教室及申请人、用途、起止／提交／截止、初审与终审人和时间、可选意见、状态、同步意图、受控错误码、M1有效写入及释放时刻；请求散列与幂等键不输出。完成动作200，跨模块未确认202且code=0；明确REJECTED / EXPIRED返回409及原申请data，读取历史仍为200。GET不触发审批或写回。

### 使用人数和撤回

`attendeeCount` 为正整数。省略与显式 1 共用旧版请求摘要，其他人数参与摘要。同键改人数返回 409。显式 null、字符串、小数、布尔值、超出整数范围或登记容量均返回 400。无法获取容量时拒绝新建。旧单历史人数未知，列表和详情允许该字段为空。创建请求沿用原申请人身份。

撤回例子为 `POST /api/v1/workflow/classroom-applications/{id}/withdrawal`，使用申请人自己的 Bearer 凭据。状态和结果码均为 `WITHDRAWN`，事件保存账号、姓名和操作时间，已有初审事件保留。截止时刻优先落为 `EXPIRED`，即使定时任务尚未执行。本人重试已成功的撤回会读回原结果。撤回不复用驳回或超时事件。

### 待我审批

管理端携带当前登录的 Bearer 凭据调用 `GET /api/v1/workflow/classroom-applications?scope=pending&pageNo=1&pageSize=20`。workflow 从 M1 读取当前身份。无审批权限返回 403/10003，无显式分配的初审员没有初审待办。未知 scope 或越界分页返回 400/10001。成功返回 200，空队列的 data 为 `{"items":[],"total":0,"pageNo":1,"pageSize":20}`。

申请人须与当前账号不同，`deadlineAt` 严格晚于查询时刻，`syncStatus=CONFIRMED`。两种节点按并集查询。

- `PENDING_INITIAL` 要求有 `classroom.review` 且 roomId 在显式分配集合中。全校权限不能替代分配。
- `PENDING_FINAL` 要求有全校 `classroom.final-review` 且初审人已记录并与当前账号不同。

总数和数据页在同一个只读快照中使用相同筛选条件，按创建时间、申请编号倒序。GET 无需幂等键，可重查，无需补偿。审批请求仍以操作时的复核为准。

入口：[控制器](../../../workflow/src/main/java/com/fudan/workflow/classroom/ClassroomController.java)、[状态与事务](../../../workflow/src/main/java/com/fudan/workflow/classroom/ClassroomService.java)、[M1客户端](../../../workflow/src/main/java/com/fudan/workflow/M1Client.java)、[每5秒自动到期与核对](../../../workflow/src/main/java/com/fudan/workflow/classroom/ClassroomTask.java)。到期任务可用`WORKFLOW_CLASSROOM_SCHEDULING_ENABLED=false`在测试上下文关闭，正式隔离实例默认开启；不提供业务调时HTTP接口。

实际调用及状态回读见[跨服务与故障验收](../../development/M2整室/12.M2整教室预约.md#42-正式http与故障恢复)。
