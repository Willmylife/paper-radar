# Paper Radar — 学术期刊与论文盯盘

面向全学科研究者、工程师与技术求职者的 **零构建 Chrome / Edge Manifest V3 浏览器扩展**。无论你关注具身智能、大模型、计算机视觉、生物医学，还是任意交叉学科期刊，都可以在侧边栏或全屏三栏工作台一站式盯盘。

---

## 核心功能

- **5 套开箱即用领域预设包 + 首次引导**：支持「具身智能与机器人 / 大模型与 NLP / 计算机视觉与多模态 / 生物医学与生命科学 / 空白自定义」一键切换，保留已有 LLM Key 与外观设置。
- **任意期刊实时搜索订阅**：在设置中输入期刊名或 ISSN（如 `Nature`、`TPAMI`、`TACL`），通过 **OpenAlex + Crossref** 双引擎实时检索并一键加入订阅；支持自定义 RSS / Atom 与 16 个常用 arXiv 学科分类。
- **自定义专题分桶 & Top-10 简报**：每个专题自动对应左侧一个分桶（支持自由新增、编辑关键词或切换为空白纯期刊模式）；默认每桶精选 Top 2（总计 ≤ 10 篇），未读角标上限 10 篇，告别信息过载。
- **常驻搜索框 + 主动「全网搜」**：输入关键词即时过滤本地列表；点击「全网搜」（或在本地 0 命中时按回车 / Shift+Enter）可主动从 arXiv 与 OpenAlex 在线检索并入库。
- **暖白阅读器 & 全屏三栏工作台**：参考 Claude / Readwise Reader 的暖纸感双色主题（浅色 `#faf8f4` / 深色 `#1c1b18`，全单色线性 SVG 图标）。侧边栏采用杂志横线单列流；点击右上角全屏图标可在宽屏（`≥1024px`）开启「左导航栏 + 中间信息流 + 右侧 720px 沉浸阅读区」三栏桌面工作台。
- **高效阅读交互**：支持按推荐度 / 最新发表 / 开源 Star 排序、一键「全部已读」、一键复制 `BibTeX` / `Markdown` 引用、设置修改后即时重算本地评分、已订阅期刊同步健康徽章，以及阅读器快捷键（`j/k` 切换、`s` 收藏、`e` 已读、`o` 打开 PDF、`/` 搜索、`Esc` 退出）。
- **3 套 AI 阅读视角 & 4 点速读卡**：支持 DeepSeek、Qwen、OpenAI 及本地 Ollama。
  - **3 套视角切换**：支持「求职 / 工程落地」「科研读论文」「行业趋势速扫」，AI 速读卡与 Markdown 导出会自动适配对应维度的分析重点。
  - **AI 简报**：为当前必看 Top 10 一键批量生成中文标题 (`aiTitleZh`)、人话速览 (`aiOneLiner`) 与行动标签（`值得复现` / `面试谈资` / `了解即可`），逐条自动保存，支持随时取消。
- **脱敏配置分享**：支持一键导出不含任何 API Key 的 JSON 配置文件，分享给实验室同门或团队成员直接导入复用。

---

## 架构亮点

- **Zero-Build MV3 ES Modules**：纯原生 HTML / CSS / ES Modules，无需构建即可直接加载，严格遵守 MV3 CSP（零内联脚本与内联事件）。
- **双引擎容错抓取**：后台 Service Worker (`src/background/sw.js`) 负责定时同步，arXiv 3.5 秒严格串行限流与 35 秒超时降级 `rss.arxiv.org`，期刊 RSS / OpenAlex 异常时自动降级 Crossref 并由 Semantic Scholar 补全缺失摘要。
- **Service Worker 与 UI 职责隔离**：耗时的 LLM 批量精排与速读仅在 UI 页面 (`src/shared/ai.js`) 中执行，彻底规避 MV3 Service Worker 30 秒空闲终止问题。
- **并发安全存储**：采用 `navigator.locks` 串行化读写，论文库 (`papersById`) 与阅读/收藏/笔记 (`userStateById`) 分键隔离；侧边栏与全屏工作台通过 `chrome.storage.onChanged` 实时同步。

---

## 3 步安装使用（Chrome / Edge）

1. 打开扩展管理页面：Chrome 访问 `chrome://extensions/`，Edge 访问 `edge://extensions/`。
2. 开启右上角的 **「开发人员模式」（Developer mode）**。
3. 点击 **「加载已解压的扩展程序」（Load unpacked）**，选择 `paper-radar-extension` 目录即可。

---

## 本地 Ollama CORS 配置指南

若使用本地 Ollama（如 `http://localhost:11434/v1`），请设置环境变量 `OLLAMA_ORIGINS="chrome-extension://*"` 后重启 Ollama：

- **Windows (PowerShell)**：
  ```powershell
  $env:OLLAMA_ORIGINS="chrome-extension://*"
  ollama serve
  ```
- **macOS / Linux**：
  ```bash
  OLLAMA_ORIGINS="chrome-extension://*" ollama serve
  ```

---

## 本地测试

```bash
npm test
```
