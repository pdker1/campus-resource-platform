# 派单候选API

原章节编号保留，便于按 Git 历史对照。

## M3 维修执行授权与派单候选（2026-11-23 增量）

| 编号 | 方法 / 路径 | 权限与输入 | 结果 |
|---|---|---|---|
| R14 | GET /admin/rooms/{id}/repair-assignees | `repair.process`且当前目标教室范围；Q P，keyword?最多100字符、按账号名文字筛选 | 200 Page<`{accountId,name}`>，只含当前可派维修员 |
| R15 | GET /admin/rooms/{id}/repair-assignees/{accountId} | 同权限；派单提交前重新核对指定人 | 200 `{accountId,name}`；不存在、失去执行权或不在该房间范围统一404 |

维修人员沿用ADMIN账号及现有角色/教室分配；新增`repair.work`显式执行权限，角色只能ASSIGNED_ROOMS且须同时有resource.read，不隐含repair.read或repair.process。SYSTEM_ADMIN的隐式能力专门排除repair.work，只有另外分配实际执行角色与教室才可作为维修员；其全校协调处理权继续保留。`repair.escalation.read`为仅系统角色隐式拥有、不可授予自定义角色的只读升级队列能力，不带执行权；队列操作仍按原repair.process等权限判断。

R14/R15验证当前操作者和房间范围，再用一条集合谓词核对候选当前ADMIN身份、显式执行角色及目标教室分配；多角色只返回同账号一次，不按遍历逐人读授权。候选name为现有账号名，不返回邮箱、角色、密码或全校账号清单；分页先过滤再计数，未知或已注销房间分别404、409/12003，维修中和人工停用房间仍可派人处理。撤执行角色、权限或房间后，现用会话和下一次候选核对立即失效；本片不新增全ADMIN停用体系。

候选是当前事实，不是长期保证。workflow须在派单决定时以原操作者Bearer调用R15重核，并在维修动作核当前repair.work及该工单实际指派人；仅有教室执行权限不能读取同室所有工单。原repair.read管理范围保留，work-only仅能读实际分派给自己的单。内部M3来源协议和已生效M2处理不变，服务密钥不交浏览器。
