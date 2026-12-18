[![GPL-3.0 License](https://img.shields.io/badge/License-GPL%203.0-blue.svg)](https://opensource.org/licenses/GPL-3.0)
[![GitHub Stars](https://img.shields.io/github/stars/dqqql/DaggerHeart-CharacterSheet?style=social)](https://github.com/dqqql/DaggerHeart-CharacterSheet/stargazers)
[![GitHub Forks](https://img.shields.io/github/forks/dqqql/DaggerHeart-CharacterSheet?style=social)](https://github.com/dqqql/DaggerHeart-CharacterSheet/network/members)

# DaggerHeart 角色卡生成器

支持《匕首之心》SRD 和《共赴明日：罗德岛旅记》。可在同一浏览器中切换规则，分别管理角色、装备和卡牌。

## 🚀 快速开始

### 🌐 在线访问

[打开在线车卡器](https://dhsheet.top/) · [反馈问题](https://github.com/dqqql/DaggerHeart-CharacterSheet/issues)

### 存档与恢复

- 角色保存在当前浏览器的当前站点，正式站、预览站和本地开发地址互不共享。每套规则各有 30 个正常存档名额，回收站保留 7 天。实际可用空间受浏览器配额影响。
- 换设备、清理浏览器或回退版本前，在「导出」里逐个保存角色 JSON，并另存自定义卡包和原始图片。P10 的 SRD 角色与旧版分开保存，旧文件请用旧版打开并照着重新建卡。新版备份在目标设备选择相同规则，从「存档」导入 JSON 或角色 HTML，先用新建副本核对角色与图片。覆盖只用于明确要替换的当前角色。
- [卡包管理](https://dhsheet.top/card-manager)支持粘贴 [PbDH 市场](https://daggerheart.cn/pbdh/market)详情链接或导入 JSON、.pbres。官方卡图 ZIP 在首页单独管理。已有角色持有的卡牌副本可独立改写。

### 打印、分享与投递

| 目的 | 操作 |
| --- | --- |
| 分享 SRD 角色的部分页面 | 在「导出」打开预览，选页后导出 PDF。手机可直接下载 PDF，桌面可在打印窗口选择另存为 PDF。 |
| 离线查看和恢复 | 下载独立 HTML。**即使没有选中私人页，HTML 和 JSON 仍包含完整角色数据。** |
| 发送到房间 | SRD 使用匕首港，罗德岛使用 ZOOT。匕首港按房间内的角色名匹配，重新发送会覆盖生命、压力、希望、护甲消耗和金币。 |

房间投递不会自动同步。浏览器存储与代码版本彼此独立，切换代码版本不会撤销已完成的数据迁移。

## 本地开发

使用 Node.js 22 和仓库指定的 pnpm 10.33.0。

```powershell
git clone https://github.com/dqqql/DaggerHeart-CharacterSheet.git
Set-Location DaggerHeart-CharacterSheet
corepack pnpm install --frozen-lockfile
corepack pnpm dev
```

运行 `corepack pnpm exec tsc --noEmit` 和 `corepack pnpm test:run` 检查类型及测试。
`corepack pnpm build` 在 `out/` 生成静态网站，使用根路径和无扩展名路由。GitHub Actions 只检查代码和构建，站点由 Cloudflare Pages 发布。

生产构建检查首页和卡包管理页的根路径、分享地址、入口文件、打印底图、字体和公告索引。部署前请用静态服务验证 `/card-manager` 直达和刷新。规则扩展见[架构说明](docs/architecture/rulesets.md)。

## 来源与许可

SRD 界面、职业模板和伙伴打印页参考或改编自 [AlchemiZhou/dhsheet 固定版本](https://github.com/AlchemiZhou/dhsheet/tree/967ffff613335f435fc4980eba05ef8f223ece6d)，上游代码采用 GPL-3.0。[霞鹜文楷字体许可](public/print-templates/FONT-LICENSE.txt)随网站一同提供。

本项目基于 [RidRisR 的原项目](https://github.com/RidRisR/DaggerHeart-CharacterSheet) 继续开发。

## 🤝 贡献者

*   [▲ RidRisR](https://github.com/RidRisR) (项目发起人 & 主要开发者)
*   [▣ PolearmMaster](https://github.com/PolearmMaster) (翻译及校对)
*   [▣ 末楔](https://github.com/CissyOliviaCat) (翻译及校对)
*   [▣ 里予](https://github.com/LiyuNodream) (翻译及校对)
*   [▣ 一得](https://github.com/Milkyomeda) (翻译及校对)

我们欢迎任何形式的贡献，包括但不限于提交Bug报告、功能建议、代码改进或文档编写。

## 📝 许可证

本项目遵循 [GPL-3.0 许可证](https://opensource.org/licenses/GPL-3.0) 开源。详情请参见许可证文件。

## ⚖️ 法律声明与版权信息

© 2024 Darrington Press.

Daggerheart系统参考文档（System Reference Document, SRD）及其所有文本内容是Critical Role Productions, LLC.的专属财产。
本工具部分内容参考了 [Daggerheart SRD v1.0](https://darringtonpress.com/daggerheart) 中的公开信息。

