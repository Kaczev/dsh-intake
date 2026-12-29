# 项目导航

- [README.md](README.md)：工具用途、安装、上传与计费、本地加载方法。
- [package.json](package.json) / [cordis.patch.yml](cordis.patch.yml)：宿主和 Web 客户端的加载入口。
- [src/index.js](src/index.js)：实时配置字段和宿主服务依赖。
- [src/shared.js](src/shared.js)：宿主与设置页共用的预设、配置校验、凭据引用与动态工具定义。
- [src/runtime.js](src/runtime.js)：读取凭据、过滤可用能力、按协议分派请求与拆分 PDF；[回归测试](test/runtime.test.js)。
- [src/connection.js](src/connection.js)：旧版 DeepSeek 地址和凭据规则。
- [src/tools.js](src/tools.js)：动态注册、批次路由、文件策略和结果呈现。
- [src/adapters.js](src/adapters.js)：百度、千帆、视觉、语音、Mistral 和通用 HTTP 协议；[协议测试](test/adapters.test.js)。
- [src/baidu-task.js](src/baidu-task.js)：百度异步文档解析的提交、查询和下载。
- [src/deepseek.js](src/deepseek.js)：ASR、OCR、Files / Messages 请求和云文件清理。
- [client.js](client.js)：正式设置页；[构建脚本](build.mjs)内联共享定义；[面板行为回归](test/client.test.js)。
- [多服务交互原型](docs/intake-preview.html) / [旧版原型](docs/settings-preview.html)：仅供设计对比，均不随插件安装。
- [test/tools.test.js](test/tools.test.js)：Agent 工具可见性、离线工具行为及请求契约回归。
