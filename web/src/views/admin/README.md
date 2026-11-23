# 管理端视图

管理员和学生共用/login。当前管理端已实现运营概览、学生、资源、预约、违约、模拟邮件和必要操作记录，沿用产品原型的左侧菜单与顶部工具栏，表单 / 表格使用Element Plus。

- DashboardView：真实今日 / 周 / 月、全校 / 具体空间统计及已发生分小时占用。
- ResourceRoomsView / ResourceRoomDetailView / ResourceDictionariesView：公共及院系空间、座位、开放安排、允许的状态操作；登记资料及字典只读。
- StudentsView：名单查询、资料、新增、CSV整批导入、人工核验重置及资格停用。
- ReservationRecordsView / ViolationRecordsView：全校查询、指定学生限制 / 原处罚依据、误判撤销与重算，不提供管理员任意逐笔取消。
- AccountRecordsView：模拟邮件列表 / 正文和必要操作记录；不提供真实邮件、重试、审计修改或导出。

教室码由管理员选择自习室后打开独立/display/:roomId窗口，指定展示接口匿名只读，不增加角色或业务调时。账号安全及状态变更均由真实后端处理，窗口凭证仅保存在内存。各阶段实施及当前验收见[联调验收与交付](../../../../docs/development/工程交付/07.联调验收与交付.md)。
