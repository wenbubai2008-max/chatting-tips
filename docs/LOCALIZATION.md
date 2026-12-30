# 单语言独立发行与本地化指南（LOCALIZATION）

本项目采用**「一套通用核心程序 + 整体替换 `data/` 目录」**的单语言独立发行架构。不开发运行时多语言切换页面，不需要同时加载多个国家的数据。

## 1. 替换成其他国家/地区版本的步骤

假设你要制作**纯英文版**、**纯印尼语版**或**纯泰语版**：

1. 复制本仓库作为一个新的独立发行项目，**无需修改 `index.html`、`styles.css`、`js/matcher.js`、`js/app.js`**。
2. 替换 `data/` 目录下的 7 个 JSON 文件：
   - `data/settings.json`：设置 `"displayMode": "monolingual"`、`"primaryField": "en"`（或 `"id"` / `"th"`）、`"secondaryField": null`、`"primaryLangTag": "en"`，并将 `ui`、`stages`、`personalities`、`goals`、`directions`、`categories`、`samples`、`hotTags` 翻译为目标语言。
   - `data/rules.json`：配置该语言的 `tokenizer`（英文/印尼语用 `"whitespace"`，泰语用 `"thai"`，混合用 `"auto"`）、口语缩写 `normalizations`、否定词 `negations`、提问特征 `questionSignals`、超短模糊词 `ambiguousShortInputs`。
   - `data/scoring.json`：可直接复用默认甜区参数，或按当地文化微调。
   - `data/chat-phrases.json`、`data/reply-topics.json`、`data/openers.json`、`data/polish-templates.json`：替换为当地自然口语内容（正文只需保留一个语言字段，例如 `text: { "en": "..." }`）。

## 2. 单语言模式自动行为

当 `settings.json` 中 `displayMode` 为 `"monolingual"` 或 `secondaryField` 为 `null` 时：
- 卡片自动只显示主句，隐藏副语言译文区，不留空行；
- 复制按钮自动读取 `ui.copyButton` 并复制主句 `primary`（不再写死「复制印尼语」）；
- 新增自建话术弹窗自动隐藏辅助译文输入框。

## 3. 泰语等无空格语言的分词扩展接口

`js/matcher.js` 已预留通用分词接口：
- 内置 `whitespace`、`cjk`、`thai`（自动调用 `Intl.Segmenter('th', { granularity: 'word' })` 并兼容无空格子串匹配）和 `auto`。
- 如需接入自定义分词器，可在加载 `matcher.js` 后调用：
  ```js
  window.LiaoMatcher.registerTokenizer('custom-th', text => mySegment(text));
  ```
  并在 `data/rules.json` 中设置 `"tokenizer": "custom-th"`。

## 4. 验证四套语言配置

仓库内置了最小英文单语言测试包（`tests/fixtures/packs/en-only/`），运行 `node scripts/test-matcher.js` 会自动在不改动任何核心代码的前提下，依次测试：
- A. 当前中印双语个人版（`data/`）
- B. 纯中文单语测试版
- C. 纯印尼语单语测试版
- D. 纯英语单语测试版
