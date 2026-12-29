# 听读 · Intake

听读是 DeepSeek Harness 的 OCR 和语音转写客户端。调用 `intake` 时，文件直接交给所选服务识别。听读处理分批、轮询和结果导出，不用本地文本层替代 OCR。普通看图仍由当前模型处理，编辑、转换和重算文档可使用 Office。

## 安装与配置

需要 DSH 0.3.0-rc.1 或更高版本。在插件管理中安装 `dsh-intake`，打开「插件 → 听读」。

1. 添加服务商，粘贴 API 地址或选择快捷预设。粘贴已知接口的完整地址时，听读会按路径建议协议并保留网关前缀。每个连接可承担一项或多项能力；同一服务商的不同接口可分别添加。
2. 按接口文档填写模型 ID 和密钥。模型候选可以手动改写。使用兼容网关时，可在高级设置中修改请求路径及鉴权方式。仅支持 HTTPS，本机回环地址可用 HTTP。
3. 分别为「文档识别」和「语音转写」选择默认服务。统一切换识别服务时，不支持的类型会关闭。也可以在高级设置里分别指定图片和文档的服务，或关闭插图、页码。将鼠标放在带虚线的字段名上、用键盘聚焦或轻触可查看解释。
4. 展开模型预览，核对当前工具说明与参数。未选择服务、缺少必要凭据的能力不会提供给模型。全部不可用时，工具和相应提示都不注册。这里检查的是配置，不验证余额、网络或服务权限。

升级旧版本无需重填 DeepSeek 密钥。旧版文档和音频连接分别沿用各自的开关、地址和密钥；只有旧版官方连接可自动沿用 `DEEPSEEK_API_KEY`。新连接的密钥保存在 DSH 凭据服务，按连接、协议和接口地址隔离。更换目标地址后，请核对并配置相应的密钥。不要把密钥写入地址或请求路径。

从 0.4 升级时，图片与文档原先的不同分配会保留。图文问答及 `question` 参数已移除。仅用于问答的连接仍可编辑，但不会自动接收 OCR 文件。

## 千帆 Unlimited-OCR-2 快速接入

在「插件 → 听读」添加服务商，按[千帆模型接口文档](https://cloud.baidu.com/doc/qianfan-api/s/umwbk71d8)填写：

| 字段 | 填写内容 |
| --- | --- |
| API 地址 | `https://qianfan.baidubce.com/v2/chat/completions` |
| 接口协议 | 文档识别 · Chat Completions · POST `/chat/completions` |
| 模型 ID | `unlimited-ocr-2` |
| API Key | 有该模型权限的千帆 API Key，只填密钥，不加 `Bearer ` |

保留默认的同步返回、自动识别结果格式，识别指令留空。确认「图片」「文档」已设为默认后保存；如果原来关闭了识别或已选其他连接，可在「文档识别」下拉框切换。先用一张 PNG 或一页 PDF 测试。此接口接收 JPG、PNG、BMP 和 PDF，不直接接收 Word。每次提交一个文件，多文件按输入顺序分别识别。

这个协议不绑定模型名。它把文件放进 `user` 消息的 `image_url`；仅当识别指令非空时才附加文字。自动模式识别 `<PAGE>`、`<BLOCK>`、`<FORK>` 标记，按原页宽高分别换算 0–1000 的插图坐标。普通 Markdown 不必转换。长 PDF 可选择流式返回（SSE），仍是一次请求，不创建异步任务。

[百度异步解析](https://cloud.baidu.com/doc/OCR/s/Tmvp8h1l6?tab=guide)是另一套接口：粘贴 `https://aip.baidubce.com/rest/2.0/brain/online/v2/unlimited-ocr-parser/task`，使用百度文档解析协议，按文档提供有效的 Access Token。不要把令牌拼进地址。听读自动查询并下载 Markdown，不会用千帆 API Key 替换令牌或自动续期。

## 选择服务

| 预设 | 适用场景 |
| --- | --- |
| DeepSeek | 图片、PDF、Word、PowerPoint 和语音转写。音频限 16 位 PCM WAV 或 Ogg Opus、8 MiB、120 秒。 |
| Baidu · General OCR / Accurate OCR / PP-OCR | 图片文字识别。使用 JPEG、PNG、BMP，表单编码后最多 10 MiB。 |
| Qianfan · PaddleOCR-VL / PP-StructureV3 | 图片和 PDF 版面解析。同步 PDF 最多 500 页，每批最多 10 页、50 MiB，逐批请求和计费。加密文档请先自行解密。 |
| Baidu · PaddleOCR-VL (async) | 图片、PDF 和支持的 Office 文档。自动提交、轮询并下载 Markdown；单次任务约等候 5 分钟，超时不要盲目重提。 |
| Mistral OCR | 图片、PDF、Word、PowerPoint 的 Markdown 提取。 |
| Chat Completions · OCR | 文档或图片识别，支持仅文件输入、可选识别指令、同步与 SSE。旧版图片识别连接保留原有请求方式。 |
| OpenAI · Whisper / Groq · Whisper | 兼容音频转写接口，支持 MP3、M4A 等，具体取决于服务。 |
| Custom HTTP | 自定义请求、字段映射和可选异步轮询，也可用于本地服务。 |

**百度快速接入**：在[千帆控制台](https://console.bce.baidu.com/qianfan/ais/console/quickAccess)查看调用示例，按实际路径选择预设。`/rest/2.0/ocr/v1/…` 选百度表单 OCR；`/v2/ocr/paddleocr` 选[千帆同步解析](https://cloud.baidu.com/doc/qianfan-api/s/zmwbl4461)；`/rest/2.0/brain/online/v2/paddle-vl-parser/task` 选[百度异步解析](https://cloud.baidu.com/doc/qianfan-api/s/Smwbk778j)，无需另配[查询接口](https://cloud.baidu.com/doc/qianfan-api/s/jmwbk77a9)。使用相应服务的 Bearer API Key，不是旧版 OAuth 的 AK/SK 对。

自定义 HTTP 使用 POST，支持 JSON（文件为 Base64）、URL 编码表单、Multipart 或二进制。JSON 文件字段和 JSON 响应字段可用点号分层，数组可指定下标或按字段依次提取。非二进制请求可附带 `model`。需要轮询时，填写含 `{task_id}` 的同源 GET 查询路径、任务 ID 与状态字段、成功与失败状态。留空查询路径则直接读取响应。专有签名、回调和 WebSocket 不属于此映射协议。

## 工具与隐私

- `path`：本地路径或有序路径数组。图片和文档走 OCR，录音走语音转写。混合批次按输入顺序合并，部分失败时保留成功内容。
- `output_path`：可选。导出到新的 `.md` 或 `.txt`，不覆盖已有文件。未指定时直接返回短结果，超过 16,000 字符的结果优先存入会话并返回预览与取回方式。

Markdown 导出时，配图保存在同级的同名 `.assets` 目录，用相对路径引用。移动文档时请一起移动该目录。没有指定导出位置时，配图使用临时目录；只读模式不写图。TXT 只保留文字。Whisper 返回与正文匹配的分段时间时会附加时间戳。

插图取决于服务返回的信息。支持内嵌图片、服务同源 HTTPS 图片和百度协议的受信存储地址，不向图片链接发送密钥，不跟随重定向。只有服务明确提供页码、尺寸和可靠位置时，才从 PDF、PNG 或 JPEG 原件裁图，不自行猜测版面。缺图、下载失败或坐标不可用时保留正文。每份输入最多处理 256 个图片引用、单图 12 MiB、合计 64 MiB。

调用时只向选定服务发送所需文件，不发送聊天记录，也不会自动换服务重试。单文件上限为 100 MiB，具体接口可能更低。服务商可能按页数、时长或 Token 计费；一次调用可包含多次请求。重复调用会重新识别，停止本地等待不保证远端任务停止或免收费用。

## 本地开发

运行 `npm ci --ignore-scripts`、`npm run build` 和 `npm test`。通过 `link:` 加仓库绝对路径加载时，修改客户端或共享定义后须重新构建。`npm pack` 会先构建客户端。测试使用本地样本与模拟响应，不需要付费密钥。
