[![GPL-3.0 License](https://img.shields.io/badge/License-GPL%203.0-blue.svg)](https://opensource.org/licenses/GPL-3.0)
[![GitHub Stars](https://img.shields.io/github/stars/dqqql/DaggerHeart-CharacterSheet?style=social)](https://github.com/dqqql/DaggerHeart-CharacterSheet/stargazers)
[![GitHub Forks](https://img.shields.io/github/forks/dqqql/DaggerHeart-CharacterSheet?style=social)](https://github.com/dqqql/DaggerHeart-CharacterSheet/network/members)

# DaggerHeart 角色卡生成器

**✨ 轻松创建和管理你的DaggerHeart角色卡！**

这是一个基于Critical Role《DaggerHeart》系统参考文档（SRD）的角色卡生成工具。旨在帮助玩家和游戏主持人（GM）快速、便捷地创建、编辑和管理DaggerHeart角色，让你的桌面角色扮演体验更加流畅。

## 🚀 快速开始

### 🌐 在线访问

[打开在线车卡器](https://dhsheet.top/) · [反馈问题](https://github.com/dqqql/DaggerHeart-CharacterSheet/issues)

角色保存在当前浏览器。清理站点数据前请导出角色 JSON。导出的独立 HTML 可以离线打开。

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

