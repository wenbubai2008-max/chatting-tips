# Spario · Web V3.2（离线机器学习路由集成版）

一个轻量、零构建、纯静态的本地离线恋爱聊天辅助网页工具（HTML + CSS + JS + JSON）。当前个人版为中文界面 + 印尼语主力回复 + 中文辅助翻译（一键复制仅印尼语），包含 **3,699 条基础话术**、**210 个回复情境**、**24 个开场情境**、**42 个润色情境**、**198 概念 / 1,528 条口语变体的共享印尼语词典（`data/lexicon-id.json`）** 以及 **纯本地离线 TF-IDF + LinearSVC 机器学习路由（`data/spario-model.json` + `js/spario-router.js`）**，在严格保留事实/否定/主体/关系边界硬过滤与上一句上下文消歧的前提下显著降低误判率。

- 线上网页（个人双语版）：`https://wenbubai2008-max.github.io/chatting-tips/`
- 品牌图标：[`assets/spario-logo.svg`](assets/spario-logo.svg) 及 `assets/icons/spario-{16,32,48,180,192,512,1024}.png`
- 隐私原则：本地匹配、无后端服务器、无在线 AI 调用、无用户追踪、不保存或上传原始聊天消息（可选上一句上下文亦仅在当前会话内存中生效，不写入 `localStorage`；增强模型加载失败时界面会给出可见降级提示并回退至基础规则引擎）。

## 核心能力（V2.5.1）

1. **四维事实、时间与结果判断（`js/matcher.js` + `data/rules.json`）**
   - 独立判断主体（`subject`）、事件状态（`eventState`）、结果状态（`resultState`）、相对时间（`relativeTime`）与对话方向（`conversationDirection`），严禁从检查/考试/面试/去医院/疲惫等事件推断未知结果或捏造原因。
2. **复合情境与聊天双方区分**
   - 覆盖 10+ 组高频中印双语复合情境（如“刚到家雨就停了”“刚下夜班累得不想说话”“生病了还要上班”“改了七版最后选择第一版”“想你但又不敢打扰你”等），区分质问对方未接电话与对方道歉未接电话、肯/否定状态及计划/进行/完成状态。
3. **语义去重与三方向甜区推荐（`data/scoring.json`）**
   - 结合关系阶段、性格、本次目的与场景甜区范围，先执行安全与事实硬过滤，再通过轻量表达意图去重输出 3 种不同角度的回复；普通情境三方向多样性达 **98.96%**。
4. **系统建议与可发送话术分离（`contentType`: `reply` / `advice` / `noReply`）**
   - `advice` 与 `noReply` 卡片仅以当前界面语言展示给用户阅读，自动隐藏复制按钮且禁止进入可复制正文。
5. **统一翻译辅助工具与单语言独立构建（`scripts/language.js`）**
   - 一套公共前端 + 单一源数据库（`data/`）+ 独立语言翻译资料（`translations/<lang>/`），支持 JSONL / CSV 增量导出导入、指纹校验、语言纯净度扫描及单语言独立网页 ZIP 构建（`zh-CN`、`id-ID`、`en-US` 及未来 `th-TH` 等）。

## 本地运行与测试

```bash
# 本地启动个人双语版静态网页
python3 -m http.server 8080

# 数据结构与完整性校验（2,040 条基础话术、124 个情境、3.5 MB 告警阈值）
node scripts/validate-data.js

# 运行全套匹配、事实、复合情境与边界回归测试
node scripts/test-matcher.js
node scripts/test-v21.js
node scripts/test-v22.js
node scripts/test-v23.js
node scripts/test-v231.js
node scripts/test-v232.js
node scripts/test-v24.js
node scripts/test-v25.js

# 运行翻译增量模拟与 7 类错误导入阻断测试、规则/语言一致性测试
node scripts/test-localization.js
node scripts/test-parity.js

# 构建单语言独立网页与 ZIP（输出至 dist/，已加入 .gitignore）
node scripts/language.js build --lang zh-CN
node scripts/language.js build --lang id-ID
node scripts/language.js build --lang en-US

# 运行 4 版本 × 18 项 = 72 项真实 Chrome 浏览器自动化测试
node scripts/test-browser.js
```
详见 [V2.5 验收报告](docs/V2.5-REPORT.md)。

## 单语言独立网页下载

每次构建通过后，可在 GitHub 仓库的 **Actions → V2.2 Test & Standalone Language Builds → Artifacts** 下载对应单语言独立发行包：
- `chatting-tips-zh-CN-v2.2.zip`（完整纯中文版）
- `chatting-tips-id-ID-v2.2.zip`（完整纯印尼语版）
- `chatting-tips-en-US-v2.2.zip`（独立英语测试版 `[TEST PACK]`）

## 维护文档索引

- [永久内容创作规范（所有 AI 创作前必读）](docs/CONTENT-STANDARD.md)
- [多语言翻译与单语言构建操作手册（AI & 人工通用）](docs/TRANSLATION-GUIDE.md)
- [V2.2 审核与升级说明](docs/V2.2-AUDIT.md)
- [V2.2 自动化测试与验收报告](docs/V2.2-TEST-REPORT.md)
- [数据库维护指南](docs/DATA-GUIDE.md)
- [聊天甜区与评分说明](docs/SCORING-GUIDE.md)
- [给 AI 的扩充协作规范](docs/AI-CONTRIBUTING.md)
- [自动生成话术目录](docs/PHRASE-CATALOG.md)
