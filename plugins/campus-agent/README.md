# 校园会话业务工具

中文 CLI 与官方 DSH 工具共用本地意图适配，按本人 Bearer 调用 M1／M2／M3 公开 API。无需模型密钥，不请求外部模型；支持的说法和业务入口是明确有限的，不承诺任意语句理解。

Node ≥24.9；在独立源码副本或插件目录安装固定依赖：

```powershell
npm --prefix plugins/campus-agent ci --ignore-scripts
# 私有进程环境：CAMPUS_API_BASE_URL=https://<原系统>/api/v1
# CAMPUS_API_TOKEN=<本人登录所得Bearer原值>，不要在聊天、Git、命令参数或YAML写令牌
npm --prefix plugins/campus-agent start
npm --prefix plugins/campus-agent run start:dsh
```

两种入口都可交互输入中文；后者真实装载 Cordis YAML、DSH registry 和 native executor，不挂 LLM。固定官方版本为 Cordis `4.1.0`、DSH `0.2.2-rc.5`，完整解析见 `package-lock.json`。`dsh.bundle` 与 `cordis.patch.yml` 也供相同版本 DSH 主程序安装；官方教程：[工具](https://deepseek-harness.github.io/deepseek-harness/en/develop/basic/tool)、[零密钥执行管道](https://deepseek-harness.github.io/deepseek-harness/en/develop/cordis-tutorial/07-into-the-harness)、[打包安装](https://deepseek-harness.github.io/deepseek-harness/en/develop/basic/publish)。

例如逐句输入：

```text
我要订教室
一个座位
明天9到11点
房间12
座位35
确认
查历史预约
再约预约号123
后天9到10点
确认
申请整间教室 房间12 明天11到17点 用途：研讨
确认
报修 房间13 标题：灯不亮 描述：第二排照明故障
确认
查我的报修
```

管理员／维修员还可说：`审批待办`、`初审通过申请号M2-…`、`终审通过申请号M2-…`、`驳回申请号M2-… 原因：…`、`房间13可派维修员`、`派单工单号M3-… 给45`、`我的维修任务`、`开工工单号M3-…`、`完工工单号M3-…`、`验收通过工单号M3-…`、`评价工单号M3-… 5分 评语：…`。编号必须取自本人的原服务查询，不照抄示例。每项写操作仍要确认，资格与可用操作由原服务判断。

默认会话在项目 `.run/campus-agent/session.json`。不同账号或环境用 `CAMPUS_AGENT_STATE` 指定不同文件；发布副本可显式设置 `CAMPUS_AGENT_STATE_DIR=<私有运行目录/.run/campus-agent>`，文件必须处于其中。会话排他锁保护跨进程写入，异常退出后最多等待5分钟安全期再重试获取锁，不删除仍在使用的锁。退出后可以用同账号、同 API 根地址重新进入；UNKNOWN 只能“重试”，沿原请求核对。它不接受切换环境后重放，也不接受缺绑定旧记录的自动迁移。

验证：

```powershell
npm --prefix plugins/campus-agent test
npm --prefix plugins/campus-agent run test:dsh
# 下列有意创建专属合成账号与资源，仅供显式新test28181：
$env:CAMPUS_API_BASE_URL='http://127.0.0.1:28181/api/v1'
$env:CAMPUS_AGENT_NETWORK_VERIFY='true'
$env:CAMPUS_AGENT_VERIFY_SECRETS='<私有test bootstrapLogin/bootstrapPassword JSON绝对路径>'
node plugins/campus-agent/scripts/verify-network.cjs
```

网络验证不读库／内部接口，保留有标记的专属验收资源；原演示180xx不作为目标。SDK 合成回归与真实业务报告分别写明范围。需求及最终证据见[单一专题](../../docs/development/业务代理/会话业务代理.md)。
