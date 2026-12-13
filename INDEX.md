# 项目导航

- [README.md](README.md)：工具用途、安装、上传与计费、本地加载方法。
- [package.json](package.json) / [cordis.patch.yml](cordis.patch.yml)：宿主和 Web 客户端的加载入口。
- [src/index.js](src/index.js)：实时配置字段和宿主服务依赖。
- [src/connection.js](src/connection.js)：API 地址校验和按地址选择凭据。
- [src/tools.js](src/tools.js)：按 Agent 同步工具开关、英文工具说明、模式校验、文件策略和结果呈现。
- [src/deepseek.js](src/deepseek.js)：ASR、OCR、Files / Messages 请求和云文件清理。
- [client.js](client.js)：沿用官方 DSH 设置样式与配置服务的面板；[面板行为回归](test/client.test.js)、[离线界面预览](docs/settings-preview.html)。
- [test/tools.test.js](test/tools.test.js)：Agent 工具可见性、离线工具行为及请求契约回归。
