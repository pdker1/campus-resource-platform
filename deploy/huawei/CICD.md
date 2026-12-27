# GitHub Actions 与华为云发布

这条流水线面向 [pdker1/campus-resource-platform](https://github.com/pdker1/campus-resource-platform)，部署分支从业务基线 `ff14e4b` 引出。工作流文件是 [campus-delivery.yml](../../.github/workflows/campus-delivery.yml)，原有 [Windows Gitea 流程](../../.gitea/workflows/delivery-ci.yaml) 保留。最近一次实际验证与未验证项见[部署记录](../../docs/development/工程交付/15.华为云试部署.md#流水线验证)。本方案使用 GitHub Actions 构建，华为云主机负责持久部署，无需同时购买 CodeArts。

## 从提交到发布

| 阶段 | 触发与产物 | 失败处理 |
| --- | --- | --- |
| `verify` | 分支推送、PR 创建、更新、重开或转为待审。检出事件提交，PR 测试 GitHub 生成的合并候选。执行文档、API、部署脚本、DSH 插件、两个 Java 服务、Vue 测试及构建 | 任一步失败即停止，后续作业依赖此作业成功 |
| `deploy-test` | 临时 Ubuntu 主机按上游制品 ID 下载，检查提交号及每个文件的 SHA-256。全新 MySQL 和 Redis、两个后端、Nginx 自动启动，核对版本、鉴权，再跑 M1 至 M3 真实业务 | 返回失败。清理仅限该作业随机生成的 Compose 项目和卷 |
| 华为云测试机 | 启用定时任务后，每三分钟检查指定分支最新 push。核对提交、两个作业、运行批次、制品 ID、压缩包摘要和文件清单，再部署并跑相同 HTTP 验收 | 仓库未授权、制品过期、提交变化、仅重跑部分作业、校验未过均停止。已处理的旧任务不重放 |
| 生产机 | 人工核对已验收的测试环境摘要、目标提交和 Git 标签。两次现场确认后才发布。生产不执行测试数据写入 | 保留失败现场与上一成功版本，人工判断后恢复 |

工作流仅申请仓库内容读取权限，检出不保留认证信息。PR、手动运行和普通测试分支不会取得云主机密钥，也没有生产部署作业。云端结果单独记录，GitHub 绿灯仅表示两项托管作业成功。

构建只上传两份 JAR、编译后的前端和 `manifest.json`，保留 7 天。迁移脚本和容器配置取自同一 Git 提交，基础镜像按摘要固定。两台机使用相同应用文件，分别组装镜像并记录本机镜像 ID。发布前保留制品和日志，评阅期另存脱敏记录。制品过期后先重新验证，已保留的成功版本不接受同 SHA 不同摘要覆盖。

## 仓库管理员一次性设置

1. 在仓库 Actions 设置允许 GitHub 官方的 checkout、upload-artifact、download-artifact。首次向部署分支推送后，到 [Actions](https://github.com/pdker1/campus-resource-platform/actions) 核对事件、SHA 和两个作业，确认私库可用分钟数与制品存储。
2. 在 `main` 设置必须通过 PR、至少一位真人批准、分支保持最新、必需检查 `verify` 与 `deploy-test`，选对应 GitHub Actions 来源。限制绕过和强推。涉及公共层、数据库和跨模块时由对应负责人审查。先在界面核实私库套餐支持情况，缺少保护时不能声称已禁止合并。
3. 在独立验证分支制造一次可逆失败，例如临时让一个现有测试断言失败。保留失败运行、跳过部署、PR 页面阻止合并的截图。还原测试后重新推送，保留通过运行与真人评审。无需真的合并失败的 PR。保留已提交的原始演示基线，勿把其他分支的业务变动一起发布。
4. 验收材料附上分支、提交、事件、运行链接、两个作业结论、制品摘要和时间。华为云另外记录测试机版本读回、生产批准人、标签、部署窗口、回退前后数据。截图隐藏认证信息及内部地址。

## 测试机接入

每台机器先按[部署说明](README.md#从仓库根目录发布)配置 Docker。由部署用户在 `$HOME/campus-control` 保存独立、已审查的控制代码，使用固定的控制版本，禁止让 PR 自动更新它。安装 GitHub CLI，确保用户服务可以从 PATH 调用 `gh`、Git 和 Docker。为该仓库单独提供只读 Contents、Actions 和 Metadata 凭据。优先通过主机密钥管理注入，勿把个人开发令牌、私钥或密码放进仓库或日志。以下命令均由部署用户执行。

先在干净检出中确认 `git rev-parse HEAD` 为人工验收后的完整部署提交号，包含本目录与工作流。默认固定 `feature/huawei-cloud-deploy` 的该提交。首次创建服务配置，重复使用已有的 `service.env` 时省略 configure 命令。

```sh
cd "$HOME/campus-control"
umask 077
python3 -B deploy/huawei/configure.py test
SHA="$(git rev-parse HEAD)"
printf 'CAMPUS_BRANCH=feature/huawei-cloud-deploy\nCAMPUS_PIN_ARGS="--pin %s"\n' "$SHA" > "$HOME/.local/state/campus/test/follow.env"
install -d -m 700 "$HOME/.config/systemd/user"
install -m 600 deploy/huawei/campus-test.service deploy/huawei/campus-test.timer "$HOME/.config/systemd/user/"
systemctl --user daemon-reload
systemctl --user enable --now campus-test.timer
systemctl --user list-timers campus-test.timer
journalctl --user -u campus-test.service --no-pager -n 60
```

需要退出登录后继续运行时，由主机管理员为该部署用户开启 linger。服务读取部署用户的 GitHub CLI 登录或由秘密管理器写入权限 0600 的 `follow.env` 中的 `GH_TOKEN`。不要通过命令行参数传入凭据。先在同一用户下核对仓库、分支、Actions 列表的读取权限。服务不将 GH_TOKEN 环境变量传入发布进程，运行受信代码仍依赖分支审查及主机访问控制。

- 初始部署分支只接收指定提交。分支头变化会停下，适合本次演示。改为长期跟随时，在**已落实人审、限制绕过和两项必需检查**的专用分支上，将 `CAMPUS_BRANCH` 设为该分支并清空 `CAMPUS_PIN_ARGS`。控制器检查分支保护与检查项，真人审查配置还需管理员核验。
- 要验证现场，在控制目录执行 `python3 -B deploy/huawei/release.py test status`。核对 `~/.local/state/campus/test/release.json` 的 `current.commit`、`current.manifest`、`images`，以及 `last-push.json` 的 `run`、`attempt`、`artifact`、`result`。两台主机分别保留自己的记录。
- 故障排查先暂停定时器，查看服务日志和发布状态。停止定时器不会中断已在进行的部署。迁移中断须核实数据库并续跑同一提交。尚未成功的作业可在排除故障后重跑 GitHub 的全部 jobs。首次接入持久机请直接走本流程，勿先对同一个 SHA 手工从源码构建另一套镜像。
- 初次运行与每次重试会保留源码、镜像、日志及两套业务数据。跟踪磁盘用量，至少保留当前及前一成功版本及对应配置备份。测试环境保持独立，禁止把任意 PR 代码交给持有 Docker 权限的用户。

## 生产和回退

生产机单独备份两库与配置。另行获取经组员批准并指向相同提交的 Git 标签。由操作者从已验证测试机的发布记录中取出 `current.commit` 和 `current.manifest`，核对运行、标签与变更窗口。预先设置 `SHA`、`TAG`、`TESTED`，在生产机专用控制目录执行。

```sh
cd "$HOME/campus-control"
python3 -B deploy/huawei/configure.py production  # 仅初次配置
python3 -B deploy/huawei/promote.py production --pin "$SHA" --tag "$TAG" --tested "$TESTED"
python3 -B deploy/huawei/release.py production status
```

`promote.py` 校验上游后要求输入生产标签，随后 `release.py` 再要求完整发布动作与提交号。由真人确认并保留记录。分支头已变化、制品过期或候选版本未经测试均须停止并复核。

回退前确认无迁移中断，测试环境先暂停自动更新。正常回退从 `release.json` 的 `previous` 取出 `commit` 与 `manifest`。激活失败时使用 `current`。必须进入**目标旧版本**保留的检出目录，生产检查该目录中的 Git 标签。下例中 `OLD_SHA`、`OLD_MANIFEST` 为该记录的两个值。

```sh
cd "$HOME/.local/state/campus/production/sources/$OLD_SHA-$OLD_MANIFEST"
python3 -B deploy/huawei/release.py production rollback "$OLD_SHA"
python3 -B deploy/huawei/release.py production status
```

回退不删卷、不反向执行 DDL。核对受影响业务记录、数据兼容性和入口版本。数据库恢复须使用经核验的备份单独安排。

## 本机复验

使用有 Docker Buildx 与 Compose 的干净 Git 检出。每次构建使用一个新的检出，避免混入历史输出。重跑使用同一已生成制品时只执行最后两行。不要把本机复算摘要当作上游签发的证明，GitHub 的部署作业直接读取上游输出。

```sh
SHA="$(git rev-parse HEAD)"
python3 -B deploy/huawei/ci.py build "$SHA"
DIGEST="$(shasum -a 256 .run/ci-release/manifest.json | awk '{ print $1 }')"
python3 -B deploy/huawei/ci.py smoke "$SHA" --manifest "$DIGEST"
```
