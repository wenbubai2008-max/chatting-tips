# 聊两句 · 中印尼双语聊天助手

一个手机和电脑都能使用的静态中印尼双语聊天工具（零构建、零后端，纯静态 HTML + CSS + JS + JSON）。

## 打开页面

通过 GitHub Pages（`https://wenbubai2008-max.github.io/chatting-tips/`）或任意本地静态服务器（如 `python3 -m http.server`）打开仓库根目录的 `index.html`。页面会读取 `data/*.json`，请勿直接双击本地 HTML 文件。

## 当前功能

### 1. 💬 聊天（首页默认）
- **帮我回复**：粘贴或输入对方发来的消息（支持印尼语口语/缩写和中文），本地匹配后每次推荐 3 条不同风格的印尼语回复，支持一键复制、收藏、查看「怎么接」及「换一组」。优先识别否定词、需要空间（想静一静）、拒绝/边界、正忙、在路上等安全情境，并对「Udah / Iya」等简短模糊回复提供上文确认。
- **帮我开场**：不用打字，直接选择 6 个场景（刚刚认识、久未联系、日常聊天、回复动态、想约见面、随便来一句）立即获得适配当前关系阶段的开场白。
- **帮我润色**：输入自己原本想说的短句（如「你在干嘛？」「周末有空吗？」），在保留原意和时间的前提下给出自然、轻松、有趣、走心等不同说法。
- **聊天偏好设置**：支持配置「关系阶段」（刚认识 / 正在追求 / 相互暧昧 / 已经恋爱）、「对方性格」（不了解 / 慢热 / 活泼 / 理性 / 感性）与「本次目的」（自动推荐 / 逗对方开心 / 表达关心 / 拉近关系）。关系和性格本机长期保存，本次目的在清空或切换模式后自动回到「自动推荐」。

### 2. 📚 话术库
- 保留按场景和关系阶段筛选、中印尼双语搜索、常用标签、「有后续」筛选、随机一句、新增自建话术与个人备份导入导出。

### 3. ♡ 收藏
- 统一管理推荐收藏（回复/开场/润色）、话术库收藏与自建话术，保存在当前浏览器 `localStorage`（兼容旧版 `liaoliangju-id-v1` 备份格式），不上传服务器。

## 目录与代码结构

- `index.html`：页面结构（移动端底部 3 导航 + 底部抽屉偏好面板；桌面端顶部 3 导航 + 680px 居中聊天栏 + 双栏话术库）
- `styles.css`：响应样式表
- `js/matcher.js`：纯本地匹配、否定词/安全边界优先规则、阶段过滤与性格/目的排序算法（无界面依赖，可在 Node.js 中直接单测）
- `js/app.js`：界面交互、状态管理与本地存储
- `data/chat-phrases.json`：公共话术库（`schemaVersion: 1`，稳定 ID `chat-xxx`）
- `data/reply-topics.json`：帮我回复情境词表与候选（引用 `ref` 或独立 `optionId: "rep-..."`）
- `data/openers.json`：帮我开场 6 个场景配置（引用 `ref` 或独立 `optionId: "open-..."`）
- `data/polish-templates.json`：帮我润色常用短句模板（独立 `optionId: "pol-..."`）

## 给 AI 的内容增补规则

请保持 JSON 合法、所有 ID 全局唯一，修改后通过 PR 提交：

1. **增补公共话术**：修改 `data/chat-phrases.json`
   - 在 `phrases` 数组末尾新增，使用未占用的稳定 ID（如 `chat-261`）。
   - 必填字段：`id`、`category`（须在顶层 `categories` 中）、`situation`、`relationship`（`初识` / `熟悉` / `暧昧`）、`text.zh`、`text.id`；`followUp` 可选。
2. **增补「帮我回复」**：修改 `data/reply-topics.json`
   - 可在已有情境中补充 `keys` 或 `options`，或新增情境对象（须有唯一 `id`、`name`、`keys`、`options`；涉及需要空间/拒绝/开车/不适等情境请标注 `"safety": true` 与较高的 `priority`）。
   - 复用话术库时填 `{"level": 1..4, "tone": "...", "ref": "chat-xxx"}`；新增独立回复时**必须**分配全局唯一的稳定编号 `optionId`（如 `"rep-tired-06"`），并填写 `id`（印尼语）与 `zh`（中文）。
   - `level` 含义：`1` 刚认识、`2` 正在追求、`3` 相互暧昧、`4` 已经恋爱。
3. **增补「帮我开场」**：修改 `data/openers.json`
   - 在对应 `scenarios[].options` 中补充 `ref`（指向 `chat-phrases.json`）或带唯一 `optionId`（如 `"open-new-03"`）的独立开场白。
4. **增补「帮我润色」**：修改 `data/polish-templates.json`
   - 在对应 `intents[].options` 中补充或新增意图，确保保留原句意图与时间，每条使用唯一 `optionId`（如 `"pol-doing-06"`）并标注合适的 `level` 与 `tone`。
