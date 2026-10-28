# 分诊标签

| skill 角色 | 本地 `Status:` 值 | 含义 |
| --- | --- | --- |
| needs-triage | needs-triage | 需要评估 |
| needs-info | needs-info | 等待需求信息 |
| ready-for-agent | ready-for-agent | 需求清楚，可交 agent 实施 |
| ready-for-human | ready-for-human | 必须有人参与实施 |
| wontfix | wontfix | 不实施 |

分诊不是完成状态。开发状态使用 `planned`、`in_progress`、`in_review`、`blocked`、`done`、`cancelled`；含义与转换见增量交付流程。HITL 不等于阻塞，AFK 也不能免除独立验收。
