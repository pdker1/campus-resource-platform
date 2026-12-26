# 预约与签到API

原章节编号保留，便于按 Git 历史对照。

## 7. 预约与履约

### 7.1 查询、座位图和合法选项

| 编号 | 方法 / 路径 | 权限 / 用途 | 参数 | 成功响应 |
|---|---|---|---|---|
| B01 | GET /student/reservation-calendar | 学生；可预约日期 | 无 | 200 Calendar |
| B02 | GET /student/rooms | 学生；有资格资源候选 | Q campusId?、buildingId?、buildingFloorId?、studyRoomId? | 200 Room[] |
| B03 | GET /student/room-availability | 学生；查找完整时段余位 | Q IntervalQuery + campusId? / buildingId? / buildingFloorId? / studyRoomId? / hasPower? | 200 RoomAvailability[] |
| B04 | GET /student/rooms/{id} | 学生；资源详情和规则 | 路径空间id | 200 Room |
| B05 | GET /student/rooms/{id}/seat-map | 学生；完整座位图 | 路径空间id；Q IntervalQuery，hasPower? | 200 SeatMap |
| B06 | GET /student/rooms/{id}/time-options | 学生；合法开始 / 结束小时 | 路径空间id；Q usageDate 必填Date、seatId?、startHour? 整数0—23、hasPower? | 200 TimeOptions |
| B15 | GET /student/room-time-options | 学生；首页筛选范围内合法开始 / 结束小时的并集 | Q usageDate 必填Date、startHour? 整数0—23、hasPower?、campusId?、buildingId?、buildingFloorId?、studyRoomId? | 200 TimeOptions |

IntervalQuery 的 usageDate / startAt / endAt 均必填，分别为 Date / Instant / Instant；后两者必须整点、endAt>startAt，位于同一北京时间使用日，结束可为当天24:00。选择日期与整段可用规则也参与查询，未开放日期或非法时段返回400 / 10001或409 / 13004，不默默改选。

候选资源仅公共与本人院系空间，不返回已注销资源作为新预约候选；未指定位置时两类都可出现，指定校区 / 楼宇 / 楼层时同时筛选公共及本院系空间，院系准入先于位置筛选。名称下拉选项使用 B02；选择ID后条件变化失配即不再返回该项，不回退到其他楼层。B03 / B05 的 hasPower 可选，不传不过滤可约候选；B05 仍完整返回未注销座位及其原始行列，停用或不匹配插座条件的座位标记 UNAVAILABLE，不通过删除元素、压缩或重排坐标改变座位图，不返回占用人的身份。

学生前端从 B02 返回的准入空间生成校区 → 楼宇 → 楼层 → 自习室候选，不直接把完整字典中的其他院系独占位置列为候选；各级允许当前上级范围的「全部」。更换上级清空下级及旧选座，保留独立日期 / 插座条件，首页使用 B15、详情使用 B06 重新校验时段，再通过 B03 / B05 查询对应余位及座位图。位置参数的格式、存在及父子一致性仍由服务端校验，无匹配不自动扩大范围。

B06 没有 startHour 时 endHours=[]，先返回 startHours；有 startHour 时返回该开始下的 endHours。每个开始必须至少有一个合法结束；选了seatId则必须属于本空间。结束选项按当前全局单笔上限裁剪，不跨越座位占用、本人冲突、闭馆或当天24:00；不累计连续或每日时长。无合法候选返回空数组，不返回其他资源的可用时段。

B06 未指定 seatId 时，每个候选起止区间必须在本空间至少有一个符合插座条件的具体座位可以完整覆盖；不能将不同座位各自空闲的小时拼接成一个可选区间。指定 seatId 后仅检查该内部座位，不替换为其他座位。

B15 按 B02 的准入与位置筛选收集教室，批量读取座位、本人及座位占用、整室占用，再按 B06 的规则计算升序去重的时段并集。跨教室的本人冲突仍作用于所有候选座位。集合响应中的 studyRoomId 和 seatId 均为 null，无候选时两个小时数组为空。详情和座位级查询继续使用 B06。首页正常轮询可按上次开始小时一次查询；首次选择或原开始已失效时，最多再查询一次新的开始小时。后台暂时无法连接且日期、范围及身份均未变化时，页面保留上次结果并提示，提交预约仍以服务端当次校验为准。

### 7.2 本人记录与预约动作

| 编号 | 方法 / 路径 | 权限 / 用途 | 参数 | 成功响应 |
|---|---|---|---|---|
| B07 | GET /student/reservations | 学生；本人待履约 / 历史 | Q P，scope? UPCOMING / HISTORY / ALL，默认ALL，usageDate? Date | 200 Page<Reservation> |
| B08 | GET /student/reservations/{id} | 学生；本人预约详情 | 路径预约id | 200 Reservation |
| B09 | POST /student/reservations | 学生；创建预约 | 必填 Idempotency-Key；B ReservationCreateInput | 首次201 Reservation；回放200 Reservation |
| B10 | POST /student/reservations/{id}/cancellations | 学生；本人主动取消 | 路径预约id；无B | 200 Reservation |
| B11 | POST /student/reservations/{id}/sign-ins | 学生；输入教室码签到 | 路径预约id；B {code:必填六位数字字符串} | 200 Reservation |
| B12 | GET /admin/reservations | 管理员；全校或资源预约查询 | Q P，keyword?（至多100字符），studyRoomId?、seatId?、studentId?、usageDate?、status? | 200 Page<AdminReservation> |
| B13 | GET /admin/reservations/{id} | 管理员；具体预约结果 | 路径预约id | 200 AdminReservation |

scope 是查询分组，UPCOMING=RESERVED / SIGNED，HISTORY=COMPLETED / CANCELLED，ALL 不筛状态；不新增数据库状态。记录排序按第2.3节。已发生签到始终由signedAt保留，不能只按当前status判签到是否发生过。

B12的keyword对学生姓名 / 学号 / 座位号分别做包含匹配，对预约内部ID做精确匹配；字段间OR，与其他筛选AND，必须在数据库筛选全部符合条件记录后分页，不能仅搜索当前页。学号及座位号仍精确区分大小写；不将多个字段拼接后跨字段匹配。关键词可解析为合法Id时才比较预约ID，其余文本匹配正常执行；查询参数绑定，包含匹配中的通配符按字面处理。不新增预约展示编号或数据库字段。

ReservationCreateInput：seatId 必填Id，usageDate 必填Date，startAt / endAt 必填Instant；studentId 从认证学生资料取得，studyRoomId 从座位关联取得，均不接受客户端写入。服务端同时校验当前资格、待改密、停约、院系、当前全局单笔上限、完整时段可用、日期窗口、未来整点、同日及开放区间、本人跨空间冲突；不校验连续或每日累计配额。超过当前单笔上限返回409 / 13009及data.maxSingleHours。

### 7.3 预约幂等与事务边界

1. 本稿将 Idempotency-Key 规范为带连字符的UUID文本，解析后统一小写形式；同学生隔离。原始键不增加数据库列，UTF-8规范键的SHA-256结果写 request_key_hash。
2. 有效内容规范化为固定顺序数组 [当前studentId, seatId, usageDate, startAt, endAt] 的紧凑JSON；ID为规范十进制字符串，Instant统一毫秒UTC形式。其UTF-8 SHA-256写 request_payload_hash；同一时刻的合法格式差异不产生第二个请求。
3. 先认证和限定本人数据范围，再查幂等键。同键同内容回放原预约的当前记录，取消后也不重新分配；同键不同内容返回409 / 10005。不因当前待改密或停约把已提交记录回放变成新预约。
4. 新创建先按原节点顺序独立提交相关到期补齐；再另开创建事务当前读复核。发现未补齐旧占用先退出、释放锁，再补齐后重试，复用原键。失败创建不回滚已提交到期事实。
5. 主预约及全部小时占用原子提交；座位+小时、学生+小时唯一约束共同防冲突。同学生锁及统一资源锁序继续保护资格、状态、开放、取消和到期处理，不因删除连续时长校验而取消并发保护。
6. 幂等键随预约历史保留，不新增短期TTL或每日配额；初次提交前不保留座位。网络结果不明时用原键重试，不生成新键冒充同一提交。

### 7.4 时间与履约规则

- 含当天最多3日；00:00—08:00只开放当天及次日，每日08:00开放第三日。今天只能预约尚未开始的整点，如10:05最早11:00。
- 单笔遵守当前全局上限，连续及每日累计仍不限，不要求相邻预约之间留出间隔；同一学生全系统有效预约不得时间重叠。整点、同日完成及空间开放区间仍须满足。已有长单及原幂等回放保留。
- B10 仅开始前可取消，含已提前签到；开始后拒绝主动取消及提前结束。已取消重复请求返回原取消记录，保留已发生签到。
- B11 窗口为[startAt−15分钟,startAt+15分钟)，且教室开放、资源和预约有效。成功重复签到返回原signedAt，不因重复请求改写时间或重复发记录。
- 当前小时六位教室码校验独立于邮箱码；同学生同预约错误5次暂停60秒，成功或冷却结束清零，不延长截止，不影响其他学生或其他预约。
- 同学生同座位正常相接后笔由后端在开始时自动签到，不提供前端自动签到接口；换座或前笔异常按独立窗口人工签到。
- +10分钟未签到提醒，+15分钟未签到取消整笔、释放、一次违约及必要停约，由后端时间任务处理，无前端“记违约 / 释放 / 改时间”接口。
- 所有GET无业务副作用，不写违约、通知或占用，不靠访问页面驱动任务。查询展示可能存在调度和轮询延迟，命令必须按真实时刻和已确认的独立补齐边界判断，不增加宽限。
- “再次预约”通过B08取原资源、重新选择日期及时段后调用B09，无直接复制旧预约的接口；原座位注销不可按同号新座位替换。

### 7.5 教室展示

| 编号 | 方法 / 路径 | 权限 / 用途 | 参数 | 成功响应 |
|---|---|---|---|---|
| B14 | GET /display/rooms/{id} | 匿名；指定教室签到屏 | 路径空间id；无其他业务参数 | 200 Display |

空间在开放区间内、人工状态为启用且无生效的维修限制时，返回当前小时码，北京时间每小时整点更新。已知空间遇闭馆、停用、注销或维修限制时，均返回 HTTP 200、顶层 `code=0`、`data.code=null` 和「已闭门，不可预约」。不存在的 ID 返回 404。响应使用 `Cache-Control: no-store`。匿名读取仅限指定教室的展示数据。[展示与签到条件](../../Requirement/预约与履约/预约与履约-需求文档.md#7-教室签到凭证展示)

演示沿用管理员“打开教室展示”入口，在独立窗口展示指定房间，学生在自身签到窗口输入该码；不增加新用户角色、调时工具、定位或设备绑定。

## 全局系统预约参数（2026-11-23 增量）

| 编号 | 方法与路径 | 权限与输入 | 结果 |
|---|---|---|---|
| S01 | GET /admin/system/reservation-policy | `system.settings.manage`，仅系统管理员 | 200 `{maxSingleHours,version,updatedAt}` |
| S02 | PATCH /admin/system/reservation-policy | 同权限；JSON `{maxSingleHours,expectedVersion}`，两项必填 | 200 当前参数；版本冲突 409 / 10005 |

`maxSingleHours` 为 1—24 整数，缺失、null、小数或越界返回400 / 10001。`expectedVersion` 为非负十进制字符串，不能超过有符号 BIGINT；GET 的 `version` 同样为字符串。未知写入字段拒绝。参数缺失时返回503 / 10007，查询不自动插入默认行。

更新先锁定唯一 GLOBAL 参数行，核对版本，在同事务内变更数值、推进版本及写入 `UPDATE_SYSTEM_SETTINGS / SYSTEM_SETTINGS` 审计，记录安全的前后值。相同版本及相同数值不生成重复变更；过期版本不覆盖新值。新预约先取得该行共享锁，参数更新取得排他锁，按获得锁的顺序决定新单采用的上限。预约事务仍执行既有资源、账号、占用及到期规则；幂等命中回放原结果，不因上限缩短而截断或拒绝已有单。

参数由独立全局 `reservation_policy` 保存，默认4来自显式初始化或增量迁移。不是 R08 空间开放字段；迁移、管理页面及验证见[全局单笔预约上限](../../development/M1座位/09.全局单笔预约上限.md)。
