# 我的 Astro 博客

这是用「星笺 AstroDesk」生成的静态博客源码。日常写作、换主题和更新文章，都可以在 Mac 上的星笺里完成。

## 更新博客

1. 打开星笺，修改站点或文章，在本地预览效果。
2. 把要公开的文章设为「可发布」，确认正文、图片和联系信息。
3. 选择发布目标，核对目标和本次影响后再发布。只有托管平台已配置自动构建时，更新 GitHub 源码才会同时更新线上网站。

如果启用 GitHub 同步，请在星笺里编辑内容。直接修改仓库中由应用管理的文件可能造成同步冲突。源码只包含本次选定的公开内容。请另外保存星笺整站备份，保留草稿和其他未发布资料。

## 托管设置

| 设置项 | 值 |
| --- | --- |
| 框架 | Astro |
| Node.js | 24.22.3（本地构建使用的版本） |
| 安装命令 | `npm install` |
| 构建命令 | `npm run build` |
| 静态输出目录 | `dist` |

在应用中导出网站后，可以将导出目录里的 `dist` 直接用于静态托管。网站需要部署在域名根路径，例如 `https://blog.example.com/`。站点地址确定后，在星笺里填写公开网址并重新构建，即可生成带完整网址的 RSS、站点地图和规范链接。

## 给开发者

- `src/data.json` 包含站点设置与文章。正文使用星笺已清理的 HTML，模板会直接渲染它。请勿写入未经处理的不可信 HTML。
- `public/media/` 保存本次页面引用的图片。
- `src/components/`、`src/pages/` 和 `src/journal.css` 分别保存页面组件、路由与主题样式。
- 可选用 `npm run dev` 在本地调试。若要独立开发，请先另存一份，避免与星笺同步的版本发生冲突。

## 主题适配与许可

四种外部主题都在本地适配过，使用同一套星笺文章、归档和导航，原主题未被作为可执行插件安装。源码与静态发布包中的 `licenses/` 保留上游 MIT 许可。

- [AstroPaper](https://astro.build/themes/details/astropaper/) 由 Sat Naing 制作。星笺基于[原项目](https://github.com/satnaing/astro-paper)的首页、文稿列表、导航与主题配色实现中文适配，改用本机字体，增加暗色切换和星笺归档入口。原版权声明见 `public/licenses/astropaper-MIT.txt`。
- [Blog](https://astro.build/themes/details/blog/) 由 Astro 团队制作。星笺基于[官方示例](https://github.com/withastro/astro/tree/main/examples/blog)的 `src/pages/blog/index.astro` 和 `src/components/Header.astro` 适配大封面、双栏文章列表和导航。排版沿用星笺正文样式，并在没有封面时生成图案。原版权声明见 `public/licenses/astro-MIT.txt`。

- [Fuwari](https://astro.build/themes/details/fuwari/) 星笺适配版沿用 saicaca [原项目](https://github.com/saicaca/fuwari)的横幅、作者侧栏、标签和图文卡片布局。横幅取自有封面的最新文章。原版权声明见 `public/licenses/fuwari-MIT.txt`。
- [AstroNano](https://astro.build/themes/details/astronano/) 星笺适配版基于 Mark Horn [原项目](https://github.com/markhorn-dev/astro-nano)的首页及 ArrowCard 组件实现个人介绍和动态箭头文章列表。原版权声明见 `public/licenses/astronano-MIT.txt`。

依赖项、国际化、内容模型与扩展功能以本适配版为准。更新模板时请保留上游许可文件。
