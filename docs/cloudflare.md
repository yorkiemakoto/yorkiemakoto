# Echo 公开版

[打开 Yorkie 的数字分身](https://yorkie-echo.echo-public.workers.dev/) · [本机版使用指南](guide.md)

公开站点使用一个 Cloudflare Worker 同时提供静态页面和对话 API。MoonBit 负责前端、路由规则、公开资料检索、提示词和费用预估。JavaScript 负责 D1、签名和网络流。公开站点不依赖本机 Python 进程。

## 启用对话和语音

1. 打开 Cloudflare 的 **Workers & Pages → yorkie-echo → Settings → Variables and Secrets**。
2. 选择 **Add**，类型选 **Secret**，名称填 `DEEPSEEK_API_KEY`，值填公网专用的新密钥。保留已有的 `PRIVACY_KEY`。
3. 点击 **Deploy**，刷新站点。点右上角的说明图标可查看当前模式。发送问题后，默认按句自动播放 Tide 合成音并同步显示字幕。点击输入框左侧的扬声器可切换为流式文字，浏览器会记住这个偏好。暂停、继续和重播在发送按钮旁。

移除该密钥并重新部署可恢复预设问答。没有密钥时，站点按关键词匹配公开回答，不调用模型。状态标记表示已配置密钥，无法验证余额和可用性。参阅 [Workers Secrets](https://developers.cloudflare.com/workers/configuration/secrets/)。

## 公开内容与隐私

- 唯一的资料输入是 [worker/public.json](../worker/public.json)。其中 `soul`、`voice`、`life` 分别定义身份、口吻与经历。`facts` 每项有用竖线分隔的关键词和一段可以直接对外讲的回答。模型模式会挑选至多三条相关回答。
- 整份文件随 GitHub 仓库公开。逐条人工检查再提交。发布脚本会拒绝未知字段、过长内容和一部分常见的敏感信息。不要把私人档案、原始会话或本机生成的人格文件复制进去。
- D1 只有一份公开资料和每日额度数据。请求不写入聊天记录。开启 DeepSeek 后，当前提问、已签名的上一轮问答和相关公开资料会发给模型。自动朗读或点重播时会按需将对应文本片段发送给语音服务。刷新页面会丢弃上一轮上下文。
- 每天按北京时间零点切换计数。用密钥、日期和 IP 计算匿名标识，D1 不写原始 IP。共享出口的用户共用 10 次提问、40 段语音。上一日的计数在新一天有成功请求时清理。全站每天预留最多 300 万微元（¥3），聊天按请求字节和最大输出估算，朗读按文本长度估算。先扣额度再请求，即使中途取消或上游报错也不退回。这是应用侧保护，实际账单取决于[服务价格](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/)和用量。

## 发布

需要 Python 3.9+、MoonBit、Node.js 24+ 和带 Workers、D1 权限的 Cloudflare 账号。在仓库根目录运行。

```sh
npm ci --prefix worker
(cd worker && npx wrangler login)
make test-worker
```

仅在**新账号首次部署**时执行以下两条命令。现有站点已完成初始化。再次初始化会更换签名密钥，导致现有访客计数和上一轮签名失效。

```sh
(cd worker && npx wrangler d1 create yorkie-echo-public --location apac)
python3 -m tools.cloud deploy --initialize
```

后续维护使用以下命令。Wrangler 根据数据库名称生成本机的 `worker/wrangler.jsonc`，不要提交该文件。执行前用 `(cd worker && npx wrangler whoami)` 确认账号。

| 命令 | 用途 |
| --- | --- |
| `make test` | 检查本机版和共享网页代码 |
| `make test-worker` | 构建公开版并在本机测试，不访问线上数据 |
| `make publish-profile` | 只更新已审核的公开资料，下一次请求生效 |
| `make deploy` | 测试、应用 D1 迁移、更新资料和部署 Worker，保留远端密钥 |
| `python3 -m tools.check_public` | 检查 Yorkie 的线上站点。预设模式会发送一个测试问题 |

## GitHub Actions

[Public Echo](../.github/workflows/public.yml) 默认只在相关文件推送到 main 或手动运行时检查线上站点。要启用自动部署，先在 GitHub 仓库 Actions Secrets 配置 `CLOUDFLARE_ACCOUNT_ID` 和仅限目标账号、可部署 Workers 和管理 D1 的 `CLOUDFLARE_API_TOKEN`，然后在 Actions Variables 设置 `ECHO_AUTO_DEPLOY=true`。不要把 DeepSeek 密钥放进 GitHub。
