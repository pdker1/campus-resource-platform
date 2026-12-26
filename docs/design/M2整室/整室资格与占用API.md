# 整室资格与占用API

原章节编号保留，便于按 Git 历史对照。

## M2 申请资格、候选目录及 M1 占用（2026-11-23 增量）

| 编号 | 方法 / 路径 | 权限与输入 | 结果 |
|---|---|---|---|
| C01 | GET /classroom-booking/calendar | 当前账号有独立申请资格 | 200 `{serverTime,availableDates}`，北京时间今日至今日+6日 |
| C02 | GET /classroom-booking/rooms | 同上；不沿用个人预约院系目录 | 200 `Room[]`，仅显式开启整借、启用且无维修来源的空间 |
| C03 | GET /classroom-booking/rooms/{id} | 同上 | 200 当前候选；不符合条件404 |
| C04 | GET /classroom-booking/rooms/{id}/availability | 同上；Q `usageDate/startAt/endAt` 必填 | 200 `{room,available,reason}`；无学生明细，仅预检，不保证终审成功 |
| C05 | GET /admin/classroom-applicants | `classroom.configure`，系统管理员；Q P、keyword? | 200 Page<`{accountId,accountType,loginName,name,eligible,version}`> |
| C06 | PATCH /admin/classroom-applicants/{id} | 同权限；JSON `{eligible,expectedVersion}` 两项必填 | 200 当前资格；版本冲突409 |
| C07 | PATCH /admin/rooms/{id}/classroom-booking | 同权限；JSON `{enabled}` 必填布尔 | 200 Room；注销空间409 |

Identity增加`classroomApplicationEligible`，Room增加`classroomBookingEnabled`，均默认false。申请资格独立于ADMIN/STUDENT及管理角色；授予学生不会增加管理权。C06按当前系统权限、目录串行锁、目标账号锁和版本更新，资格与审计同事务；C07显式设置开关，不改变人工启停、维修来源或既有申请。原有空间默认关闭。`classroom.review`需`resource.read`且自定义角色只能ASSIGNED_ROOMS，其scope连SYSTEM_ADMIN也只投影显式分配房间、allRooms=false；系统管理员其他全校查看、终审和配置权限保留。`classroom.final-review/classroom.configure`为系统保留权限。

M2时间采用北京时间未来整点、同日（结束允许24:00）、开放时间内及今日至+6日；不套用M1单笔上限。C04冲突原因`PERSONAL_RESERVATION/M2_OCCUPANCY`不披露个人订单；目录失效返回404。最终以M1占用事务为准。

学生沿用账号待改密门槛：mustChangePassword=true不得新申请，首次终审生效前再次核对，返回403/11003；本人历史及已合法生效原ID回放保留。个人违约停约不扩展至M2。

整室候选列表与详情返回 `registeredSeatCount`，统计该房间所有未注销座位。内部 PUT ACTIVE 支持正整数 `attendeeCount`，缺省按 1 人。首次写入在教室排他锁内复核登记容量，超限返回 409/14007，workflow 展示 `M1_14007`。已生效的申请按原内容回放，不因后续容量变化失效。1 人保留原摘要，其他人数计入请求摘要。RELEASED 无需人数。

内部`GET/PUT /internal/v1/rooms/{roomId}/classroom-applications/{applicationId}`仅接受`X-Service-Token`，沿用M1_WORKFLOW_SERVICE_TOKEN；普通Bearer不能替代。applicationId为1—64位ASCII字母、数字、下划线或连字符。PUT ACTIVE必填`applicantAccountId/initialReviewerAccountId/finalReviewerAccountId/startAt/endAt/submittedAt/deadlineAt`；D=min(submittedAt+24h,startAt)，三人不同。M1重查申请人当前资格、终审人当前系统权限和空间事实；已完成初审不再重查初审人当前权限。

响应固定200：`{applicationId,roomId,sourceModule:"M2",state,applicantAccountId,initialReviewerAccountId,finalReviewerAccountId,startAt,endAt,submittedAt,deadlineAt,effectiveAt,releasedAt}`。首次激活的M1实际有效写入时刻必须小于D；同ID同规范内容回放原事实，不因回执迟到、随后撤资格或关开关重判。未知GET404，换房/换内容409。RELEASED仅需`{state:"RELEASED"}`，保留终态墓碑，迟到ACTIVE不能重开；`onlyIfNeverActivated:true`在同一房间锁下遇到已有ACTIVE原样回传，供超时/失败核对安全收口。首次释放墓碑的业务及生效字段为null。

M1按房间排他锁仲裁M2，个人新单按同房间共享锁仲裁。任何重叠RESERVED/SIGNED个人预约使整笔终审409/14001，保留原预约、签到、占用、通知和违约；M2冲突409/14002，相邻/别室不挡。M1新单及余位/座位图/时段查询读取独立M2房间时段来源，覆盖其全部现有及后增座位。14003为截止拒绝、14004空间不可整借、403/14005为申请资格失效、14006为时间规则不符。释放只解除本申请来源。跨服务恢复、迁移和验证见[单一实施专题](../../development/M2整室/12.M2整教室预约.md)。
