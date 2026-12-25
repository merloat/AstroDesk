# 版权与第三方组件

[根目录 MIT 许可证](LICENSE)适用于 Merloat 提供的星笺原创部分。下列第三方作品沿用各自的许可。发布修改版前请保留相关声明。

## 博客模板

| 适配来源 | 随附的上游声明 |
| --- | --- |
| [Astro Blog](https://github.com/withastro/astro/tree/main/examples/blog) | [Astro 的 MIT 许可及附带声明](site/public/licenses/astro-MIT.txt) |
| [AstroPaper](https://github.com/satnaing/astro-paper) | [Sat Naing · MIT](site/public/licenses/astropaper-MIT.txt) |
| [Fuwari](https://github.com/saicaca/fuwari) | [saicaca · MIT](site/public/licenses/fuwari-MIT.txt) |
| [AstroNano](https://github.com/markhorn-dev/astro-nano) | [Mark Horn · MIT](site/public/licenses/astronano-MIT.txt) |

星笺适配了版式与导航，使用统一的内容结构。详见[站点说明](site/README.md)。模板在 `public/licenses/` 保留上游声明。公开目录中的其他项目未作为安装包或源码附带。部分主题卡片使用星笺本地构建的示例站点截图。

## 运行时和依赖

- Node.js 可执行文件需要单独取得。`bin/LICENSE` 保留了配套 Node.js 发行版的[许可与第三方声明](bin/LICENSE)。
- Astro、Tiptap、esbuild、hash-wasm、sanitize-html 和 Turndown 的直接依赖版本使用 MIT。Lucide 使用 ISC 并含上游声明，sharp 使用 Apache-2.0。
- [依赖锁文件](package-lock.json)列出具体版本。源码仓库不含 `node_modules`。构建时仅打包需要的模块，并保留前端打包依赖的许可文件。再分发二进制时请核对实际打包组件，尤其是 libvips、Lightning CSS 等的许可、随附声明和相应源码提供要求。

## 服务与素材

站点目录、缩略图、主题名称、商标和第三方服务受相应权利人及服务条款约束。详见[主题目录来源](catalog/SOURCES.md)。本仓库不包含联网获取的目录缓存、付费模板、模型权重或使用者的真实文章。
