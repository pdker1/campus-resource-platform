# 违约与统计API

原章节编号保留，便于按 Git 历史对照。

## 8. 违约与停约

| 编号 | 方法 / 路径 | 权限 / 用途 | 参数 | 成功响应 |
|---|---|---|---|---|
| V01 | GET /student/violations | 学生；本人违约及撤销结果 | Q P，revoked?:布尔 | 200 Page<Violation> |
| V02 | GET /student/reservation-restriction | 学生；当前新增预约限制 | 无 | 200 Restriction |
| V03 | GET /student/reservation-suspensions | 学生；本人停约触发与依据 | Q P | 200 Page<Suspension> |
| V04 | GET /admin/violations | 管理员；核对违约 | Q P，studentId?、revoked?:布尔 | 200 Page<AdminViolation> |
| V05 | GET /admin/students/{id}/reservation-restriction | 管理员；指定学生当前限制 | 路径学生id | 200 Restriction |
| V06 | GET /admin/students/{id}/reservation-suspensions | 管理员；核对全部处罚及依据 | 路径学生id；Q P | 200 Page<Suspension> |
| V07 | POST /admin/violations/{id}/revocations | 管理员；撤销误判 | 路径违约id；B {reason:必填非空≤500} | 200 Violation |

revoked 未传不过滤，true表示revokedAt非空。违约不能直接新增 / 编辑 / 删除；每笔未签到取消预约最多一条。处罚也没有人工新增 / 编辑接口。

每次新增违约在原触发T按(T−30×24小时,T]计未撤销记录，达到3条形成从T起7天处罚；各次独立，恢复取仍有效处罚最晚截止，已有预约不取消。V07 按每次原触发窗口重算全部受影响处罚，原组成依据保留；不足3条失效，其余仍保留。撤销不恢复取消预约，也不抹去原签到 / 取消统计。

重复撤销返回已有撤销记录，不覆盖第一次的操作者、原因和时间，不重复审计；不同请求不能借撤销修改已有原因。isValid表示处罚依据是否有效，不等同当前未到期；当前停约由服务器时间计算。

## 10. 运营统计

| 编号 | 方法 / 路径 | 权限 / 用途 | 参数 | 成功响应 |
|---|---|---|---|---|
| T01 | GET /admin/statistics/summary | 管理员；概览指标 | Q period?:TODAY / WEEK / MONTH，默认TODAY；studyRoomId?:Id | 200 StatisticsSummary |
| T02 | GET /admin/statistics/hourly-occupancy | 管理员；已发生分小时占用 | 与T01相同 | 200 HourlyOccupancy |

StatisticsSummary：
- period、studyRoomId（null表示全校）、startDate / endDate：按北京时间求出的含首尾日期范围。
- reservationCount：使用日期范围内全部已创建预约，含取消和未来预约。
- signedCount：signedAt非空，每笔计一次，含自动签到及签到后取消。
- validViolationCount：原预约使用日期范围内未撤销违约。
- cancelledCount：全部取消；cancellationsByReason 为 [{cancelReason, count}]，依次返回 STUDENT / NO_SHOW / RESOURCE_DISABLED / QUALIFICATION_DISABLED 四项；count 为非负整数。
- occupiedSeatHours：非负数，按已发生保留时间累计，单位座位·小时，不是实际在座或百分比利用率。

HourlyOccupancy：
- period、studyRoomId、startDate、endDate 与汇总一致。
- items:[{hour:0—23整数,occupiedSeatHours:非负数}]，24个桶，按hour升序；所选范围各日同一北京时间小时累计，无发生值为0。

TODAY 为今日，WEEK 为周一至周日，MONTH 为自然月，全部按 usageDate 归属，不按 createdAt 的UTC日期统计。占用从startAt计至endAt、cancelledAt（如有）和当前时间最早者，负区间计0，未来计0；10:00—12:00于10:15超时取消为0.25座位·小时。不增加未来计划图、百分比占用率、其他维度或人工写统计接口。
