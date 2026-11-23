# 空间与座位API

原章节编号保留，便于按 Git 历史对照。

## 6. 自习资源

### 6.1 预置字典

| 编号 | 方法 / 路径 | 权限 | 查询参数 | 成功响应 |
|---|---|---|---|---|
| R01 | GET /dictionaries/campuses | 学生 / 管理员 | 无 | 200 Campus[] |
| R02 | GET /dictionaries/buildings | 学生 / 管理员 | campusId?:已有Id | 200 Building[] |
| R03 | GET /dictionaries/floors | 学生 / 管理员 | buildingId?:已有Id | 200 Floor[] |
| R04 | GET /dictionaries/departments | 学生 / 管理员 | 无 | 200 Department[] |

字典只读，不提供新增、编辑、删除、批量维护接口。学生读取字典不授予院系专属资源访问资格。

### 6.2 空间、座位及独立配置

| 编号 | 方法 / 路径 | 权限 / 用途 | 参数 | 成功响应 |
|---|---|---|---|---|
| R05 | GET /admin/rooms | 管理员；资源列表 | Q P，keyword? 匹配空间名称，roomType?，campusId?，buildingId?，buildingFloorId?，departmentId?，resourceStatus? | 200 Page<Room> |
| R06 | GET /admin/rooms/{id} | 管理员；空间资料 | 路径空间id | 200 Room |
| R07 | POST /admin/rooms | 管理员；登记空间 | B RoomCreateInput | 201 Room |
| R08 | PATCH /admin/rooms/{id}/reservation-policy | 管理员；修改本空间每日开放安排 | 路径空间id；B PolicyInput | 200 Room |
| R09 | PATCH /admin/rooms/{id}/status | 管理员；停用 / 恢复 / 注销 | 路径空间id；B ResourceStatusInput | 200 Room |
| R10 | GET /admin/rooms/{id}/seats | 管理员；座位管理及完整行列 | 路径空间id；Q resourceStatus? | 200 Seat[] |
| R11 | POST /admin/rooms/{id}/seats | 管理员；登记新座位 | 路径空间id；B SeatCreateInput | 201 Seat |
| R12 | GET /admin/seats/{id} | 管理员；指定座位资料及历史身份 | 路径内部座位id | 200 Seat |
| R13 | PATCH /admin/seats/{id}/status | 管理员；停用 / 恢复 / 注销座位 | 路径内部座位id；B ResourceStatusInput | 200 Seat |

上表枚举沿用第11节；ID均为Id类型。多个位置筛选必须实际属于同一逻辑层级，不把无匹配解释成其他楼层。

R05 的 `campusId / buildingId / buildingFloorId` 均为可选 Id，未传表示不增加该级限制；「全部」不作为字符串值提交。三个参数不要求全部同时出现：仅传校区查询该校区所有楼宇及楼层，仅传楼宇查询该楼宇所有楼层；若同时传入上、下级则必须属于同一位置链。Service 校验所传 ID 的存在及位置归属，不一致按既有参数错误处理。名称、类型、院系、位置和状态条件取交集，`items / total` 必须基于同一组筛选条件，并在筛选后分页；不允许仅在当前页由前端过滤。

前端管理查询仅在所选 `roomType=DEPARTMENT` 时显示、提交 `departmentId`；切换为 `PUBLIC` 或全部类型时清空该隐藏条件，位置条件独立保留。上级位置改变清空下级；条件变化后清空旧结果并提示待查询，点击「查询」从第 1 页载入新结果。上述前端联动不替代服务端校验，也不新增空间归属、编辑或权限能力。

| 输入模型 | 字段 / 必填性 / 校验 |
|---|---|
| RoomCreateInput | name:必填非空≤100；roomType:必填 PUBLIC / DEPARTMENT；locationDescription:必填非空≤200；buildingFloorId必填，两类空间均选择楼层；departmentId仅DEPARTMENT必填，PUBLIC不填写；openHour / closeHour 必填满足Hour规则 |
| PolicyInput | openHour / closeHour 均可选，至少一项；未传保持原值，与原值合并后满足Hour范围及openHour<closeHour |
| ResourceStatusInput | resourceStatus:必填 ENABLED / DISABLED / ARCHIVED |
| SeatCreateInput | rowNo / columnNo:必填正整数，不超过数据库 INT UNSIGNED 容量；公共空间进一步限定 rowNo 为1—26、columnNo 为1—99，使用已预置数字楼层生成编号；hasPower:必填布尔；院系空间 seatCode:必填非空≤20，精确判重；公共空间 seatCode 不由客户端覆盖 |

PUBLIC和DEPARTMENT均必须有buildingFloorId；PUBLIC的departmentId=null，DEPARTMENT必须有departmentId。不根据位置说明推导楼层。服务端校验楼层→楼宇→校区及院系存在性；B02 / B03位置条件同时约束公共及本院系空间，不绕过院系准入。

名称、位置、归属、座位号、行列及插座登记后只读，不能借配置或状态接口修改。R08 只接受每日开放、关闭时间；新开放区间排除任一未结束预约时返回409 / 12002，包含已签到预约，不自动取消、不自动截短。不保留时长上限参数或默认值，传入已删除字段按未知写入字段返回400 / 10001。

R09 / R13 停用可恢复；注销永久不可恢复。注销空间覆盖下属座位。停用或注销取消全部受影响未结束预约、释放并模拟通知，不记学生违约；同一状态重复设置返回现有结果，避免重复通知或操作记录。恢复资源不恢复取消单，也不扩大既定审计范围。

已注销对象不因历史保留而可继续登记子资源或恢复。R11 使用新内部ID；未注销座位（含停用）的 code及行列不得重复，注销后允许复用。历史继续指向旧id，公开查询和再次预约不得按相同code替换为新座位。
