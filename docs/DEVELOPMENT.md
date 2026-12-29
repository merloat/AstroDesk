# 星笺开发指南

构建步骤和依赖版本见 [README](../README.md)。下面的路径从仓库根目录计算。

## 文件布局

- mac/Main.swift 处理 AppKit 菜单、窗口、WKWebView、文件选择、钥匙串和本机进程。编辑界面与预览分开，预览页没有调用原生操作的权限。
- picker.js 负责选择菜单和键盘导航。应用外观可按站点保存，与博客主题分别设置。米黄「麦穗」和浅绿「青竹」的横幅为离线插画。
- app-src.js 与 ui/ 是管理界面，使用 Tiptap 编辑器和 Lucide 图标。打包时才生成 app.js。
- engine/run.mjs 与 engine/data.mjs 读写本机资料库，处理图片、整站备份和导出，在临时目录中离线调用 Astro。
- engine/remote.mjs 包含 GitHub、Cloudflare Pages、DNS 和 SFTP 适配。外部写入由前端二次确认，访问令牌由原生进程临时传入。
- site/ 是输出给用户的 Astro 项目模板。模板中的 src/data.json 仅供演示，构建时会整体替换。公开站点数据包括经过清理的富文本 HTML，独立 Markdown 可在文章菜单导出。
- engine/studio.mjs 管理站点隔离、旧版迁移、主题配色和发布检查。恢复整站会清空连接设置并停用 AI，保留钥匙串中的凭据。备份 JSON 含草稿和图片，未加密。
- engine/catalog.mjs 与 catalog/ 负责 Astro 在线主题目录、详情、筛选和本机缓存。安装包仅含 18 项精选索引。四款适配版保留对应 MIT 许可，原始项目与差异见 site/README.md。公开发行前应核实目录和缩略图使用范围，详见 catalog/SOURCES.md。
- engine/provider.mjs 提供可选的 Chat Completions 接口。默认关闭，无模型权重。密钥按站点和规范化 API 地址隔离，保存到钥匙串需用户选择。服务商密钥经进程标准输入临时传递。服务配置仅保存地址、模型 ID 和开关。查询模型使用 GET /models，生成使用 POST /chat/completions。发送前确认正文节选、是否附带标题和分类，最多 6,000 字符。服务商可能保留请求并按量计费。错误不触发自动重试。
- tests/ 包含本机回归与服务商接口模拟测试。art/ 为原创图标和插画生成程序。现成素材已随源码提供。
- bin/LICENSE 是配套运行时的许可文件。源代码包不含 Node 可执行文件和 node_modules。安装包已经包含二者。

## RC3 的数据约定

- `engine/limits.mjs` 统一正文容量与可见字符计数。`engine/link.mjs` 处理站内路径和 RC2 留下的三斜线文章链接。旧数据读取时在内存中修正，打开站点不会重写原文。
- `engine/data.mjs` 先核对备份内容与预览时的校验值。新站在独立临时目录准备，完成后一次改名。原地恢复先备份，最后切换 studio.json。若中断，下一次引擎请求会按事务记录回退或归档。请保留恢复中的临时目录。
- `engine/publication.mjs` 保存本地站点身份、发布记录与撤下计划。`site-id.txt` 独立于整站 JSON 备份。GitHub 远端清单升级为 AstroDesk/2。旧版清单仅可在确认分支、最近提交与变更范围后认领。`engine/pages.mjs` 区分账户和项目，避免误用旧网址。
- `tests/rc3-*.test.mjs` 覆盖连续输入、中断恢复、取消撤下、身份冲突、静态构建、动图帧数和中文搜索等。远端写入采用模拟接口或隔离的本地服务，实际公开发布需单独验收。

## RC4 的窗口检查

桌面搜索框在输入法完成组词后才应用查询。输入、切换筛选和离开主题页会让旧的页面请求失效。测试中的桥接请求和定时器可手动推进，覆盖乱序返回。另有 Swift 预览路径、设置连续保存、Markdown 图片和归档标签的回归用例。

光标和提示文字的间距需要在前台窗口验证。窗口自测使用模拟数据和模拟钥匙串。若要验证最小尺寸，给下方的 `--selftest` 追加 `--compact`，使用另一份全新的测试目录。检查 `test-result.json` 是否包含 `placeholder offset only` 和 `search fits`，并查看 `search-wheat.png` 及 `search-themes.png`。请确保测试窗口处于前台，避免系统隐藏光标。

## RC5 的读写与恢复

- 页面请求带上当前站点 ID，原生端按站点核对。候选站点完成加载后才切换引擎、资源路径和 active.txt。站点打不开时，备份预览、独立恢复和其他站点列表可以脱离损坏库工作。
- `engine/library.mjs` 使用 Node 24 的 `node:sqlite` 事务为每个站点串行化访问，锁文件 `.astrodesk-write.sqlite` 不存储文章。新建站点和独立恢复在唯一目录内完成。写入与导出校验 `rev`，处理冲突时应先保留未保存稿。旧版不使用此锁。
- 整站备份共用素材完整性检查和解码。新文件写入后执行同步和回读校验。历史版本与连接设置仍不进 JSON 备份。保留完整应用数据目录以便回退。
- `publishTargets` 与最近 30 条 `publishLog` 各自维护。部署轮询前先记录编号与提交清单。`cfVerify` 对原项目和部署编号做只读核验，结果仅更新本机记录。没有编号时不推测成功。
- `site/src/contact.mjs` 同时供编辑界面、引擎和导出网站使用。`tests/rc5-*.test.mjs` 覆盖站点、恢复、发布、写作、服务配置、缓存和链接。自测窗口还可追加 `--foreground-test` 请求在前台检查输入光标。

## 调试

本地测试运行真实 Astro 静态构建。远端测试使用合成响应和本机隔离 SFTP，无需令牌。loopback.test.mjs 仅在 127.0.0.1 使用临时端口和虚构数据，需允许本机回环连接。测试版窗口可以通过下列方式运行，使用独立临时目录。请勿将已有资料库作为自测目录。

```sh
ASTRODESK_QA=true bash package.sh "../build/WindowTest.app"
TEST_ROOT="$(mktemp -d)"
ASTRODESK_ROOT="$TEST_ROOT" ../build/WindowTest.app/Contents/MacOS/AstroDesk --selftest
cat "$TEST_ROOT/test-result.json"
```

正式构建不包含可运行的界面测试脚本。默认资料库位于 `~/Library/Application Support/AstroDesk2/main/`，每个新站点在同级目录独立保存。老版通过站点列表复制导入，不迁移历史版本、凭据和发布记录。连接设置保存在本机，令牌可选存入 macOS 钥匙串。请勿将真实资料库、SSH 密钥或测试令牌放入源码仓库。

## RC8 的检查范围

- `engine/storage.mjs` 在备份与导出前检查实际目录。预览轮换只清理能核对内容摘要的生成物或空目录。首次初始化在 `engine/library.mjs` 分阶段完成，保留无法确认来源的站点。
- `engine/automatic.mjs` 按文件标识缓存核验结果。定时检查只复核最近备份，全量核验逐份调用，可中止。导入应急稿先核对缺图和内容摘要，确认后再保存副本。
- `engine/url-check.mjs` 仅供用户确认后的单个公开 HTTPS 首页或文章检查，校验域名和解析地址，固定解析结果，不带发布凭据，不跟随重定向。自测窗口禁止联网。
- `engine/diagnostics.mjs` 只接受固定错误分类、状态和版本号。页面与引擎使用同一渲染函数，导出时再次比对预览，使用新建文件夹。
- `tests/rc8-*.test.mjs` 使用临时站点、模拟外部接口和本机 OpenSSH 检查文章、故障恢复、发布清单与确认步骤。窗口自测可将合成站点名设为 `RC8-Check`，执行输入、冲突、取消、粘贴与首发路径。不要在真实站点上启动自测。
- 搜索框在聚焦前后保持相同提示间距，键入内容没有缩进。无论窗口是否处于系统前台，自测都会读取两次提示样式并核对图标间距。系统前台焦点由另一项条件断言记录。

## 分发应用安装包前

2.0.1 在 GitHub 发布，采用本机临时签名，未经 Apple 公证。正式构建时请勿开启 ASTRODESK_QA。生产环境部署与全新 Mac 首装仍需独立验证。需要确认第三方内容展示授权与隐私说明，复核各服务的接口规则，使用独立账户测试计费、凭据变更和部署回滚，再用 Developer ID 签名，进行 Apple 公证与干净环境安装验证。请勿把本地临时签名包作为公证后的公开发行版。

## 资料和设计参考

- [Astro 主题目录](https://astro.build/themes/)、[Apple 生成式 AI 设计指导](https://developer.apple.com/design/human-interface-guidelines/generative-ai)
- [DeepSeek](https://api-docs.deepseek.com/)、[通义百炼](https://help.aliyun.com/zh/model-studio/compatibility-of-openai-with-dashscope)、[OpenAI Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create)

- [Apple Human Interface Guidelines](https://developer.apple.com/design/human-interface-guidelines/designing-for-macos)、[材料](https://developer.apple.com/design/human-interface-guidelines/materials)、[侧边栏](https://developer.apple.com/design/human-interface-guidelines/sidebars)、[按钮](https://developer.apple.com/design/human-interface-guidelines/buttons)
- [GitHub 上的 frontend-design 公开设计参考](https://github.com/anthropics/skills/blob/main/skills/frontend-design/SKILL.md)
- [Astro](https://docs.astro.build/zh-cn/getting-started/)、[Tiptap](https://tiptap.dev/docs/editor/getting-started/overview)、[Lucide](https://lucide.dev/)
- [Cloudflare Pages Direct Upload](https://developers.cloudflare.com/pages/get-started/direct-upload/)、[自定义域名](https://developers.cloudflare.com/pages/configuration/custom-domains/)、[GitHub Repositories REST API](https://docs.github.com/en/rest/repos/repos)

支持内置主题与专用站点结构，暂不导入任意第三方 Astro 仓库或主题。Cloudflare 直接上传使用 Pages 资产接口，第三方接口与策略会变化，升级时应复核。首次真实发布前请在独立项目复验。
