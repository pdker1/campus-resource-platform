# 管理端视图

管理员和学生共用/login。当前管理端已实现运营概览、学生、资源、预约、违约、模拟邮件和必要操作记录，沿用产品原型的左侧菜单与顶部工具栏，表单 / 表格使用Element Plus。

- DashboardView：真实今日 / 周 / 月、全校 / 具体空间统计及已发生分小时占用。
- ResourceRoomsView / ResourceRoomDetailView / ResourceDictionariesView：公共及院系空间、座位、开放安排、允许的状态操作；登记资料及字典只读。
- StudentsView：名单查询、资料、新增、CSV整批导入、人工核验重置及资格停用。
- ReservationRecordsView / ViolationRecordsView：全校查询、指定学生限制 / 原处罚依据、误判撤销与重算，不提供管理员任意逐笔取消。
- AccountRecordsView 展示邮件、投递状态和操作记录。启用 SMTP 后，五类新预约通知可真实投递。具有 `notification.manage` 的管理员可为 FAILED 或 UNCERTAIN 的预约邮件填写理由并重试，UNCERTAIN 还需明确接受重复投递的风险。[邮件与审计接口](../../../../docs/design/公共层/通知与审计API.md)

教室码由管理员选择自习室后打开独立/display/:roomId窗口，指定展示接口匿名只读，不增加角色或业务调时。账号安全及状态变更均由真实后端处理，窗口凭证仅保存在内存。各阶段实施及当前验收见[联调验收与交付](../../../../docs/development/工程交付/07.联调验收与交付.md)。
