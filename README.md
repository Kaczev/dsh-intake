# 听读 · Intake

听读给 DeepSeek Harness 补充文字识别、文档解析、图文问答和语音转写。模型只需调用一个 `intake` 工具，不必选择协议或等待后再手动查询。能用本地工具直接读取时，仍可使用原生能力。听读不替代 Office 的编辑、转换、渲染和公式重算，也不要求先加载 Office。

## 安装与配置

需要 DSH 0.3.0-rc.1 或更高版本。在插件管理中安装 `dsh-intake`，打开「插件 → 听读」。

1. 添加服务商，选择预设。每个连接可承担一项或多项能力；同一服务商的不同接口可分别添加。
2. 填写该接口的密钥。使用兼容网关时，可在高级设置中修改地址、路径、模型及鉴权方式。仅支持 HTTPS，本机回环地址可用 HTTP。
3. 勾选要设为默认的能力并保存。也可以直接在默认服务列表中切换或关闭某项能力。将鼠标放在带虚线的字段名上、用键盘聚焦或轻触可查看解释。
4. 展开模型预览，核对当前工具说明与参数。未选择服务、缺少必要凭据的能力不会提供给模型。全部不可用时，工具和相应提示都不注册。这里检查的是配置，不验证余额、网络或服务权限。

升级旧版本无需重填 DeepSeek 密钥。旧版文档和音频连接分别沿用各自的开关、地址和密钥；只有旧版官方连接可自动沿用 `DEEPSEEK_API_KEY`。新连接的密钥保存在 DSH 凭据服务，按连接、协议和接口地址隔离。更换目标地址后，请核对并配置相应的密钥。不要把密钥写入地址或请求路径。

## 选择服务

| 预设 | 适用场景 |
| --- | --- |
| DeepSeek | 图片、PDF、Word、PowerPoint、图文问答和语音转写。音频限 16 位 PCM WAV 或 Ogg Opus、8 MiB、120 秒。 |
| Baidu · General OCR / Accurate OCR / PP-OCR | 图片文字识别。使用 JPEG、PNG、BMP，表单编码后最多 10 MiB。 |
| Qianfan · PaddleOCR-VL / PP-StructureV3 | 图片和 PDF 版面解析。同步 PDF 最多 500 页，每批最多 10 页、50 MiB，逐批请求和计费。加密文档请先自行解密。 |
| Baidu · PaddleOCR-VL (async) | 图片、PDF 和支持的 Office 文档。自动提交、轮询并下载 Markdown；单次任务约等候 5 分钟，超时不要盲目重提。 |
| Mistral OCR | 图片、PDF、Word、PowerPoint 的 Markdown 提取。 |
| OpenAI · Vision | 兼容 Chat Completions 的图片文字提取与多图问答。需要分析文档时，可交给 Office 先渲染所需页。 |
| OpenAI · Whisper / Groq · Whisper | 兼容音频转写接口，支持 MP3、M4A 等，具体取决于服务。 |
| Custom HTTP | 自定义请求、字段映射和可选异步轮询，也可用于本地服务。 |

**百度快速接入**：在[千帆控制台](https://console.bce.baidu.com/qianfan/ais/console/quickAccess)查看调用示例，按实际路径选择预设。`/rest/2.0/ocr/v1/…` 选百度表单 OCR；`/v2/ocr/paddleocr` 选[千帆同步解析](https://cloud.baidu.com/doc/qianfan-api/s/zmwbl4461)；`/rest/2.0/brain/online/v2/paddle-vl-parser/task` 选[百度异步解析](https://cloud.baidu.com/doc/qianfan-api/s/Smwbk778j)，无需另配[查询接口](https://cloud.baidu.com/doc/qianfan-api/s/jmwbk77a9)。使用相应服务的 Bearer API Key，不是旧版 OAuth 的 AK/SK 对。

自定义 HTTP 使用 POST，支持 JSON（文件为 Base64）、URL 编码表单、Multipart 或二进制。JSON 文件字段和 JSON 响应字段可用点号分层，数组可指定下标或按字段依次提取。非二进制请求可附带 `model` 和 `question`。需要轮询时，填写含 `{task_id}` 的同源 GET 查询路径、任务 ID 与状态字段、成功与失败状态。留空查询路径则直接读取响应。专有签名、回调和 WebSocket 不属于此映射协议。

## 工具与隐私

- `path`：本地路径或有序路径数组。图片走文字识别，文档走文档解析，录音走语音转写。混合批次按输入顺序合并，部分失败时保留成功内容。
- `question`：改用图文问答。仅开启图文问答时必填；关闭问答时不显示。OpenAI 兼容视觉可把多张图片合并提问，其余协议逐文件处理。
- `output_path`：将结果写入新的 `.md` 或 `.txt`，包括回答和转写。不会覆盖已有文件。未指定时，超过 16,000 字符的结果优先存入会话并返回预览与取回方式。

只在调用时向选定服务发送文件及所需问题，不发送整段聊天记录。服务商可能按页数、时长或 Token 计费；一次工具调用可包含多次请求。单文件本地上限为 100 MiB，多图联合问答合计上限为 100 MiB；具体接口还可能有更严的限制。不会因失败自动把文件改发另一家服务商。停止本地等待不保证远端任务停止或免收费用。DeepSeek 图文问答创建的临时文件设置一小时过期，问答后尝试删除；其他服务以各自的数据留存规则为准。

## 本地开发

运行 `npm ci --ignore-scripts`、`npm run build` 和 `npm test`。通过 `link:` 加仓库绝对路径加载时，修改客户端或共享定义后须重新构建。`npm pack` 会先构建客户端。测试使用本地样本与模拟响应，不需要付费密钥。
