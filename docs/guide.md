# Echo OS · 个人数字生命

本机运行的中文对话与记忆服务。后端使用 Python 3.9+ 标准库和 SQLite，前端使用 MoonBit 编译为浏览器 ES 模块。运行前请安装 MoonBit SDK，无需安装 npm 包。

[体验公开版](https://yorkie-echo.echo-public.workers.dev/) · [Cloudflare 部署和资料更新](cloudflare.md)

## Run locally

Install Python 3.9+ and the [MoonBit SDK](https://www.moonbitlang.com/download/), then run the commands below. The launcher builds the browser client before starting the local server. Open [Echo](http://127.0.0.1:8765), then choose **记住一件事** to add your first memory. You can search locally without a key. For conversation and speech, enter your own DeepSeek API key in **模型设置**.

A new installation starts with an empty archive. Only add material you are comfortable sharing with the model when cloud processing is enabled. Keep this server on your own machine.

## 启动

仓库提供数字人、语音和记忆系统的代码。首次运行从空档案开始。私人记忆、个人对话和密钥均不随代码发布。请在自己的电脑上运行，避免把含有导出、导入和设置功能的本机服务直接开放到公网。

```sh
git clone https://github.com/yorkiemakoto/yorkiemakoto.git
cd yorkiemakoto
python3 server.py
```

启动器会依次从 PATH、`MOON_HOME/bin` 或默认的 `~/.moon/bin` 查找 `moon`。本项目已在 MoonBit 1.0.0-rc2 上验证。前端源码修改后运行 `make web`，刷新页面即可。

打开 [意识终端](http://127.0.0.1:8765)。在「模型设置」输入 DeepSeek API key 和模型名，立即生效。也可在启动前设置环境变量（以下为 zsh）。

```sh
read -rs 'DEEPSEEK_API_KEY?DeepSeek API key: '
export DEEPSEEK_API_KEY
export DEEPSEEK_MODEL=deepseek-flash
python3 server.py --port 8765
```

网页输入的 key 随服务进程退出而清除。没有 key 时，聊天框提供本地原文检索，结果带来源。需要连接其他兼容接口时，启动前设置 `LIFE_MODEL_URL` 为完整的 chat completions URL、`DEEPSEEK_MODEL` 和对应密钥。

## 使用

- 在意识终端聊天。发送后，你的提问会留在回复上方，直到发送下一问。当前标签页在内存中保留上一轮完整问答，方便接一句「后来呢」。刷新即清空。服务不写入新聊天记录，旧数据库中的历史不会通过接口展示。
- 在数字人或两侧粒子带上移动鼠标，视线会跟随光标，快速划过会留下短暂的光迹。按住左键可以聚拢粒子，拖动可带着它们移动，松手时从落点向外扩散光波。按住约 0.75 秒时效果最强。拖出画面再松手可取消。触屏支持轻触和横向拖动，竖向滑动及双指缩放留给浏览器。
- 默认用 DeepSeek 的暗潮（Tide）男声朗读。首句合成时显示「正在思考」，开口后按短句显示字幕并高亮正在说的字词。句间等待较长时保留上一句并显示「准备下一句」。结束后可阅读完整回复。
- 点「暂停」可以定住声音与字幕，点「继续」从原处播放。按 Esc 或点方形停止键可打断，输入下一问并发送也能直接接话。点「朗读开」关闭自动朗读，改为阅读流式文字。语音失败时仍可阅读回复。本地检索只显示文字。
- 浏览器仅在内存中缓存本轮最多 120 秒的合成音频。重播会复用已有片段，未合成或超出缓存容量的部分需要再次请求。发送下一问或离开页面会清空缓存。TTS 按字符单独计费。[DeepSeek 官方语音计费说明](https://api-docs.deepseek.com/zh-cn/guides/tts/)
- 选择「记住一件事」，或通过回形针导入 UTF-8 TXT / Markdown。可记录作者、标题、原文链接和处理范围。每段原文立即可检索。
- 有 key 时，后台整理允许云处理的材料并生成带引文的候选记忆。刷新「记忆档案」后确认或驳回候选。任务遇到网络错误会退避重试，重启后继续。仅本地材料只参与本地检索。
- 在记忆详情查看逐字证据、纠正或撤回。撤回保留修订历史。只有显式投递的材料才能进入长期记忆。
- 「模型设置」可下载或导入 ZIP。包含来源、事件、处理队列及可重建的画像。导入会校验引用、顺序和 SHA-256，并拒绝合并分歧的历史。ZIP 同时包含三份人格文档与可核对依据的提炼结果。
- 私人资料默认存放在 `~/.local/share/echo-life/`。可设置 `LIFE_DATA_DIR` 使用其他目录。演示时可选择独立的空目录，避免载入已有档案。可在资料来源里按标题或原文链接搜索。需要在别处使用这些材料时，先导出档案。
- 服务仅监听本机。聊天时当前问题、当前页上一轮有效的云模型问答及选中的云端可用记忆会发送至模型；默认端点为 DeepSeek。密钥不写入档案。

## Yorkie Agent

菜单中的「我的人格」和数据目录下的 `agent/main/` 展示同一份派生视图。SOUL.md 记录有上下文的判断和取舍，VOICE.md 收录逐字校验的本人表达，LIFE.md 记录经历和近期自述。纠正原始记忆、确认候选或撤回材料后会重建这些视图。直接编辑派生文件会被重建覆盖，请通过记忆详情修订输入。

`backend/agent.py` 负责角色约定、人格提炼和可读文档。提炼从每篇生效自述中选代表片段，给最近更新的片段优先级，在长度预算内由模型归纳；每条归纳绑定原始记忆和版本。参考文章、待确认条目和已撤回内容不参与人格生成。仅本地自述可出现在本地文档中，云端使用单独过滤后的版本。离线或等待模型时先保留原话；连接成功后后台更新综合画像。

对话默认载入这三份人格内容；相关的细节按话题检索，无命中时允许纯聊天。上一轮离线检索内容不会传给云端；生效记忆变化后也会丢弃旧的对话上下文。模型输出直接作为台词显示。

## 目录与开发

| 目录 | 用途 |
| --- | --- |
| `backend/` | Python 服务、模型和语音适配、记忆事件与人格提炼 |
| `web/src/` | MoonBit 应用状态、对话流、档案、语音队列、字幕和三维粒子运动 |
| `web/browser/` | 浏览器接口，连接 DOM、Fetch、Web Audio、WebGL 和 Canvas |
| `web/shaders/` | 粒子着色器和共用的指针交互计算 |
| `web/public/` | 页面骨架、样式、图标、三维扫描与署名 |
| `web/tests/` | 在 Node.js 中验证编译后的 ES 模块和浏览器适配代码 |
| `tests/` | 使用临时数据库和模拟服务的 Python 集成测试 |
| `tools/` | 前端构建和资料导入 |
| `assets/` | GitHub 主页素材 |

`python3 server.py` 调用 `tools/build_web.py` 进行增量编译，只把指定资源组装到 `web/dist/`。修改源码请编辑 `web/src/`、`web/browser/`、`web/public/` 或 `web/shaders/`。`web/_build/` 和 `web/dist/` 均为本地生成目录。单独托管静态文件无法提供对话、语音和记忆 API。

## 验证

在仓库根目录执行 `make test`。测试需要 Node.js 18+、Python 和 MoonBit SDK，无需模型密钥。也可以分别执行以下命令。

```sh
python3 -m tools.build_web
(cd web && moon test --target js)
node --test web/tests/*.test.mjs
python3 -m unittest -v
```

MoonBit 测试覆盖跨包流式数据、字幕分界、音节脉冲、减少动态效果和档案转义。Node.js 测试覆盖语音同步、暂停重播、打断、指针交互、粒子运动和口型。Python 测试覆盖本机服务、档案修订和恢复、资料隔离与来源校验。

后续分身与虚拟世界设计见 [设计说明](design.md)。

## 数字人形象

默认化身采用 Infinite-Realities 的 Lee Perry-Smith 三维扫描。此版本将表面按水平截线采样为粒子，并实时计算光照与视角。主页动画由同一模型和粒子渲染器生成。[模型来源](https://github.com/mrdoob/three.js/tree/dev/examples/models/gltf/LeePerrySmith) · [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) · [原始署名](../web/public/PORTRAIT-LICENSE.txt)

待机时，每颗粒子按自己的节奏起跳，落回后会改变下一跳的方向和高度。相邻粒子沿脸部表面一起起伏，轮廓和肩部的亮点可以飞得更远，眼睛和唇线附近的动作更轻。思考时额头的起伏增强，说话时波纹随重音从嘴边向外扩散。页面隐藏时暂停绘制。

每段语音按 20 毫秒分析响度、频段能量和停顿。脸部动作、声波和字幕共用 Web Audio 的播放时钟。嘴型和字词时点均为估算，专有名词、数字和中英文混读时可能有偏差。浏览器支持 WebGL 时使用 GPU 渲染，否则使用 Canvas 2D。系统启用「减少动态效果」时保留静态头像、状态和字幕。

## 可选的知乎导入

导入前通过环境变量 `LIFE_ZHIHU_PROFILE` 指定作者主页网址。旧档案可以继续使用已记录的主页。导入的正文会标记为允许云处理，请先确认你有权使用并愿意发送给所选模型。

浏览器核实并展开的知乎回答和文章可以 JSON Lines 格式经标准输入投递给 `python3 -m tools.import_answers`。每行提供作者主页 `author`、标题 `title`、原文链接 `url` 和正文 `text`。程序按作品类型和 ID 去重，遇到同 ID 不同正文会报告冲突。
