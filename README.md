<p align="center">
  <img src="ui/art/icon.png" width="86" alt="星笺图标">
</p>

<h1 align="center">星笺 · AstroDesk</h1>

<p align="center">在 Mac 上写文章、选主题、预览并发布自己的 Astro 博客。</p>
<p align="center">macOS 14+　·　Apple Silicon　·　中文界面　·　<a href="LICENSE">MIT</a></p>

![青竹配色的文章列表和站点预览入口](docs/images/home.webp)

星笺是一款本地优先的桌面博客管理器。直接在可视化编辑器中写作，星笺会把文章和图片整理成静态网站。没有域名、服务器或 AI 账号，也能在本机写完并预览第一篇文章。

**当前版本为 2.0.1 RC6。** [查阅本版更新](docs/RC6.md) · [上版更新](docs/RC5.md) · [备份恢复和撤下文章](docs/RC3.md)。本机试用版未经 Apple 公证。

## 从草稿到发布

第一次使用，可以先在「新手指南」完成不需要账号的建站演练。选好主题、写完第一篇文章，再将想保留的内容另存为草稿。

1. 在「网站设置」填写博客名称和作者。点左上角站点名称，可以创建另一份独立资料库。
2. 点「写文章」，插入图片，编辑标题、摘要和标签。内容自动保存到本机，可对比历史版本或单篇导出 Markdown。
3. 在「外观主题」中用自己的文章预览电脑和手机效果。应用的阅读配色和读者看到的博客主题可以分别选择。
4. 把准备公开的文章设为「可发布」，检查缺图、链接和待补充的内容。发布前对照本机清单查看待新增、更新和撤下的网址。在「发布与连接」预览发布版，或直接导出静态网页与 Astro 源码。

| 麦穗 · 写作界面 | 深色 · 可选的 AI 服务 |
| --- | --- |
| ![米黄色文章编辑器](docs/images/editor.webp) | ![选择 AI 服务商](docs/images/ai.webp) |

## 外观和发布方式

- 5 种应用外观，支持跟随系统、浅色、深色、麦穗和青竹。9 款博客主题可离线使用，其中 4 款为开源主题的星笺适配版。
- 手动刷新 [Astro 主题目录](https://astro.build/themes/) 后可搜索、收藏或查看演示。仅已适配主题支持直接套用。星笺不自动安装第三方代码，也不直接接管任意已有的 Astro 仓库。
- 可同步源码到 GitHub、直接部署到 Cloudflare Pages，或通过 SFTP 上传静态网页。支持 Pages 自定义域名和 DNS 设置。建议第一次使用空白的测试仓库或独立站点。仓库若已配置自动部署，推送可能直接触发发布。

## 从源码构建

需要 Apple 芯片 Mac、macOS 14 或更新版本、Xcode Command Line Tools 和 npm。验证版本为 Node.js 24.22.3。建议使用 [Node.js 官方 macOS arm64 发行包](https://nodejs.org/dist/v24.22.3/) 中的独立可执行文件，并按发行包提供的校验值核对下载。这个文件会随应用一起打包。

```sh
# 将配套的 RC6 源码 ZIP 解压后，进入解压目录
cd AstroDesk

# 如果当前 node 是官方 arm64 独立发行版
node -p "process.version + ' ' + process.arch"
cp -n "$(node -p 'process.execPath')" bin/node
export PATH="$PWD/bin:$PATH"

npm ci --ignore-scripts --no-fund --no-audit
npm test
bash package.sh
```

请确认输出为 `v24.22.3 arm64`，并使用匹配的 Node 许可。依赖 Homebrew 外部动态库的可执行文件可能只在构建机器上可用。也可从解压的官方归档直接复制 `bin/node`。

构建脚本默认在仓库旁的 `build/` 目录生成 `星笺 2.app`，同名文件会保留。可传入新的输出路径。构建采用本机临时签名。常规使用时无需后台运行开发服务器。

## 数据和隐私

- 「恢复中心」可找回应急稿或查看冲突副本。「素材体检」支持检查、修复和确认隔离损坏图片。新备份附内容校验值。
- 从星笺菜单打开「版本与更新」。自动检查默认关闭，开启后每天最多读取一次公开 GitHub 发行信息，不自动安装。

- 资料库保存在 `~/Library/Application Support/AstroDesk2/`。整站 JSON 备份含未发布内容和图片，未加密，不含访问令牌和历史版本。请勿上传私人备份。RC6 会在生成前校验图片，写入后回读。完整回退还需保留退出应用后的资料库文件夹副本。请勿让旧版与 RC6 同时编辑同一个站点。
- GitHub、Cloudflare 和 AI 密钥可仅在当前会话使用，或由你选择存入 macOS 钥匙串。AI 默认关闭，无内置模型。支持 DeepSeek、通义百炼、OpenAI 和兼容 Chat Completions 的接口。
- 只有确认后，写作助手才会把指定正文节选发送给所选服务商。标题和已有分类可选。服务商可能留存请求并收费。生成的建议可逐项采用或撤销。
- 发布前请核实站点资料、公开文章和目标地址。测试使用合成数据及本机回环服务，未覆盖真实付费账号或生产环境部署。

## 参与开发

欢迎提交问题与改进。反馈时请说明 macOS 版本、芯片、星笺版本和复现步骤。截图中请遮住密钥、账号、域名及未发布内容。

[源码结构与窗口自测](docs/DEVELOPMENT.md) · [站点模板](site/README.md) · [目录数据来源](catalog/SOURCES.md) · [第三方许可](THIRD_PARTY_NOTICES.md)

## 许可证

Copyright © 2026 Merloat. 星笺原创部分采用 [MIT License](LICENSE)。第三方组件与适配主题保留各自的许可和版权声明。星笺是独立的社区项目。
