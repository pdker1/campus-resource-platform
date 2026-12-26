# 账号与管理API

原章节编号保留，便于按 Git 历史对照。

## 5. 账号与学生资格

### 5.1 认证与本人密码

| 编号 | 方法 / 路径 | 权限 / 用途 | 参数 | 成功响应 |
|---|---|---|---|---|
| A01 | POST /auth/sessions | 匿名；按账号类型登录 | B LoginInput | 200 Session |
| A02 | DELETE /auth/sessions/current | 退出本窗口；允许无有效会话时幂等返回 | 无；凭证取请求头 | 200 null |
| A03 | GET /auth/me | 登录用户；查询本人资料 | 无 | 200 Identity |
| A04 | POST /auth/password-changes | 登录用户；主动改密 | B PasswordChangeInput | 200 PasswordResult |
| A05 | POST /auth/password-recovery-codes | 匿名；向登记邮箱模拟发码 | B AccountInput | 200 null；message 使用“如账号存在，验证码已模拟发送至登记邮箱” |
| A06 | POST /auth/password-resets | 匿名；邮箱验证码重置 | B RecoveryInput | 200 PasswordResult，loginRequired=true |

| 输入模型 | 字段 / 必填性 / 校验 |
|---|---|
| AccountInput | accountType:必填 STUDENT / ADMIN；loginName:必填非空字符串，至多32字符，精确区分大小写，不强制数字 |
| LoginInput | AccountInput 全部字段 + password:必填非空字符串、最多64字符；验证实际原密码，不把新密码组合格式要求追溯用于历史密码 |
| PasswordChangeInput | currentPassword:必填非空字符串、最多64字符；newPassword:必填且符合新密码规则；confirmPassword:必填且必须与 newPassword 完全一致 |
| RecoveryInput | AccountInput 全部字段 + code:必填六位数字字符串；newPassword / confirmPassword 同上；不接受客户端传入收件邮箱 |

规则：

- 登录后角色由服务端账号决定，accountType 只选择登录账号命名空间；同账号不同窗口的会话独立。正确密码及学生资格、凭据版本须来自一致账号依据，不能用旧密码绑定新版本。
- 学生及管理员每次登录固定8小时有效，不另设空闲超时、不自动续期；主动改密续接不延长本次登录原到期时刻。到期需重新登录，过期返回401 / 10002；窗口独立、刷新重登和其他既有提前失效规则继续执行。
- 同账号10分钟内失败5次，冷却5分钟；成功或冷却结束清零。A01 对已进入冷却的请求返回429 / 10006，携带剩余秒数。
- A02 对已无有效会话的重复退出也返回200，不重新创建会话；无效凭证不影响其他窗口。
- A04 校验或明确数据库回滚时本次不改密码。正常提交只续接本次原Token，其他旧版本失效；提交已成功但续接失败返回200 / code=0，message=密码已修改，请重新登录，data={passwordChanged:true,loginRequired:true}，不得误报未修改。
- A04 当前密码不正确返回400 / 10001并指出currentPassword字段，不因密码输错使用“会话失效”响应清除当前登录。
- A05 不返回验证码、完整邮箱或是否存在账号的标记；账号存在时按60秒重发间隔，违反间隔返回429。新码发送成功后旧码失效，错误计数按码实例独立。
- A05 仅在新模拟邮件与新码均保存成功后返回发送成功结果并切换当前码、开始新的60秒间隔；明确失败保留原码及原间隔，不延长原有效期。明确失败沿用500 / 10008，必要存储不可用或结果仍不明沿用503 / 10007；结果不明时返回resultUncertain=true，先核实本次发送，不自动重发。账号不存在时仍沿用统一提示，不暴露存在标记。跨存储边界见03第8.5.4节。
- 恢复码5分钟有效，同一码错误5次失效。A06 先完成输入校验，按 03 第8.5节锁账号并原子核验、消费当前码，再提交密码 / 待改密 / 凭据版本 / 自助重置记录。
- A06 明确回滚用500 / 10008，data.codeConsumed=true，本次不改密码，原码不恢复，重新申请仍受原间隔约束。消费未确认成功时不执行改密；提交不明用503 / 10007并返回resultUncertain=true，不自动重新提交。
- 登录安全冷却、恢复码错误及签到错误不产生预约违约。邮箱重置成功不要求学生再次主动改密，不恢复已停用资格。

### 5.2 学生管理

| 编号 | 方法 / 路径 | 权限 / 用途 | 参数 | 成功响应 |
|---|---|---|---|---|
| A07 | GET /admin/students | 管理员；学生名单 | Q P，keyword? 匹配学号或姓名，departmentId? Id，qualificationStatus? ENABLED / DISABLED | 200 Page<Student> |
| A08 | GET /admin/students/{id} | 管理员；学生资料 | 路径 id=student_profile.id | 200 Student |
| A09 | POST /admin/students | 管理员；单个新增 | B StudentCreateInput | 201 Student |
| A10 | POST /admin/student-imports | 管理员；CSV 整批新增 | multipart：file 必填 CSV；initialPassword 必填且符合新密码规则 | 201 {importedCount:整数} |
| A11 | POST /admin/students/{id}/password-resets | 管理员；线下核验后人工重置 | 路径学生 id；B ManualResetInput | 200 {student:Student,loginRequired:true} |
| A12 | PATCH /admin/students/{id}/qualification | 管理员；停用资格 | 路径学生 id；B {qualificationStatus:必填，仅 DISABLED} | 200 Student |

| 输入模型 | 字段 / 必填性 / 校验 |
|---|---|
| StudentCreateInput | loginName:必填非空≤32、精确判重；name:必填非空≤50；departmentId:必填已有院系Id；email:必填≤254且符合基本邮箱格式；initialPassword:必填新密码规则 |
| ManualResetInput | identityVerified:必填且为true；reason:必填非空≤500；temporaryPassword:必填新密码规则 |

CSV 首行及顺序固定为“学号,姓名,所属院系,邮箱”，密码不在文件中；UTF-8，可接受 BOM，按 CSV 引号规则解析。院系名称映射预置 department.id。空白必填、长度、已有和文件内学号重复、邮箱及院系校验与单个新增一致，任意错误整批拒绝；错误 data.fieldErrors 返回 rowNo、field、message。并发唯一冲突也整批回滚，不返回部分导入成功。

文件大小最多 1 MiB（1048576 字节），包括表头及编码字节；按 CSV 解析后的数据记录统计，最多 1000 条，不计表头。任一上限超出即返回413 / 11007，整批不导入；这不是系统总学生数上限。

导入multipart总请求最多2MiB（2097152字节），包含边界、文件及其他字段，超限同样返回413 / 11007。该技术容量不放宽单文件1MiB或1000条记录上限；已确认的代理及导入专用超时见02第11.3节，网络超时不代表事务已经回滚。

学生基本资料登记后只读；本稿不提供普通 PATCH 学生资料。新增和人工重置使学生 mustChangePassword=true，邮箱自助重置为false。A11 人工核验声明、原因及管理员操作者随重置记录提交，不回传临时密码。A12 同事务停用、推进凭据版本并取消全部未结束预约，含已签到；释放、模拟邮件及审计按既有边界处理，不记违约；重复停用回放现有结果，不提供资格恢复或删除。

### 5.3 角色、管理账号与教室分配

以下均要求系统专有 `access.manage`。保留ADMIN/STUDENT账号类型，角色不是可由登录请求自报的新账号类型；系统角色不可编辑，不允许修改自己分配或编辑绑定给自己的角色。

| 编号 | 方法 / 路径 | 权限 / 用途 | 参数 | 成功响应 |
|---|---|---|---|---|
| A13 | GET /admin/access/permissions | 系统管理；能力目录 | 无 | 200 Permission[] |
| A14 | GET /admin/access/roles | 系统管理；角色列表 | 无 | 200 ManagementRole[] |
| A15 | POST /admin/access/roles | 系统管理；新建角色 | B ManagementRoleInput | 201 ManagementRole |
| A16 | PUT /admin/access/roles/{id} | 系统管理；更新自定义角色 | 路径角色id；B ManagementRoleInput含expectedVersion | 200 ManagementRole |
| A17 | GET /admin/access/accounts | 系统管理；管理账号列表 | Q P | 200 Page<ManagementAccount> |
| A18 | POST /admin/access/accounts | 系统管理；创建管理账号及分配 | B ManagementAccountInput | 201 ManagementAccount |
| A19 | PUT /admin/access/accounts/{id}/grants | 系统管理；整体替换角色/教室分配 | 路径管理账号id；B ManagementGrantInput含expectedVersion | 200 ManagementAccount |

- Permission={key,label,reserved,roomScoped}；ManagementRole={id,code,name,scopeType,builtin,version,permissions}；ManagementAccount={id,loginName,email,roleIds,roomIds,version}。不返回密码或散列。
- ManagementRoleInput 的 name 必填，1–50 字符。scopeType 必填，取 ALL_ROOMS 或 ASSIGNED_ROOMS。permissions 必填，最多 30 个目录中的非保留项。`resource.manage`、`repair.process`、`repair.work`、`classroom.review` 仅可用于 ASSIGNED_ROOMS。resource.manage、repair.work、classroom.review、repair.read、reservation.read、statistics.read 需要 resource.read，repair.process 需要 repair.read，student.manage 需要 student.read，violation.manage 需要 violation.read，violation.read 需要 student.read。更新时 expectedVersion 必填，为非负十进制字符串。最多 100 个角色。
- ManagementGrantInput：roleIds/roomIds必填Id数组，分别最多20/500项；空角色代表无管理能力。新分配教室须存在且未注销，已分配后注销的教室可保留或移除。expectedVersion更新时必填64位小写十六进制集合指纹，来自当前ManagementAccount。
- ManagementAccountInput：GrantInput的roleIds/roomIds + loginName必填1—32 ASCII字母数字下划线点连字符、email必填邮箱最多254字符、initialPassword遵循8—64字符字母数字密码规则；不接收accountType、自己指定的权限或学生id。
- 未授权403；不存在404；参数400；名称空间内账号重复、版本过时409。角色与账号授权修改同事务写MANAGE_ACCESS审计，不含密码。无结果确认的创建请求先刷新核对，前端不自动重复创建。
- 角色变更/撤权对现有Token下一次M1或M3业务请求生效；前端导航及权限拒绝后刷新Identity。迁移、组合授权及两教室验收见[授权专题](../../development/公共层/10.管理角色与教室授权.md)。
