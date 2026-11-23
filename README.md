# 听读 · Intake · 0.1.0

听读给 DeepSeek Harness 增加两个工具。默认都开启，只在调用时才把指定文件发给配置的 API。

需要 DSH 0.2.2-rc.5 或更新版本。

## 安装

在 DeepSeek Harness 的插件管理中安装：

```text
dsh-intake@0.1.0
```

启用后打开「插件 → 听读」，分别设置音频转写和文档读取。

## API 地址和密钥

打开「插件 → 听读」，分别展开「音频转写」或「文档读取」配置连接。文档读取的 OCR 和图文问答共用文档连接。

- **DeepSeek 官方 API**：使用 `https://api.deepseek.com`。两个工具可以各填一把 API Key；没填时可沿用 DSH 的 `DEEPSEEK_API_KEY`。
- **自定义 API 地址**：先保存基础地址，再为这个工具保存 API Key。地址可带网关路径前缀，但不要附 `/v1` 或具体接口。仅支持 HTTPS；本机回环地址可用 HTTP。音频网关需要支持 DeepSeek ASR，文档网关则需要支持所用的 OCR、Files 和 Anthropic Messages 接口。

密钥保存在 DSH 凭据服务，不写进插件配置。即使两个工具用了同一地址，各自保存的密钥也不共享；自定义地址不会继承官方密钥。未独立设置地址的工具继续沿用上一版的地址及其旧密钥，显式设置地址后不再沿用旧密钥。选择可信网关：音频或文档、密钥，以及图文问答的问题都会发到对应地址。

| 工具 | 用途 |
| --- | --- |
| `intake_transcribe_audio` | 把 16 位 PCM WAV 或 Ogg Opus 转成文字，并返回时长。上限为 8 MiB 和 120 秒。MP3、M4A 等格式需先转码。 |
| `intake_read_document` | 读取 PDF、Word、PowerPoint 或图片。默认只识别文字；如果问题的答案在图表、照片或示意图里，可切换到图文问答。 |

文字模式返回按页预览，也可导出为新的 `.md` 或 `.txt`，不会覆盖已有文件。导出保留服务端实际识别的各页；达到服务端输出上限的页会标为不完整。图文问答只传入所需问题，不传整段聊天记录。DeepSeek 不保证能裁出每张图；工具在问答结束后尝试删除临时云文件，创建时已指定一小时有效期。

ASR 按时长收费，OCR 和文件解析按页收费，图文问答还会消耗模型 Token。详见 [DeepSeek 价格表](https://api-docs.deepseek.com/zh-cn/quick_start/pricing/#ocr-pricing)。当前版本只提供手动触发的工具，不接管微信或 QQ 语音消息。

## 本地开发

需要 DSH 0.2.2-rc.5 或兼容版本。在此仓库运行 `npm ci --ignore-scripts`，然后在 DSH 插件管理器中添加 `link:` 加上仓库的绝对路径；在「插件 → 听读」分别设置两个开关。运行 `npm test` 可在不调用付费接口的情况下验证工具。
