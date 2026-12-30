# 给 AI 的数据库扩充协作规范（AI-CONTRIBUTING）

本规范用于指导后续参与内容扩充或维护的 AI，在不破坏代码结构和去重质量的前提下高效扩充数据库。

## 1. 扩充前必读

1. **首要必读**：先完整阅读 [`docs/CONTENT-STANDARD.md`](CONTENT-STANDARD.md)（永久内容创作规范：6 步场景分析、12 种创作方法、配比与 L1–L5 意外分级、后续对话标准、10 项量化红线及 15 选 10 独立筛选流程）。
2. 查看 `docs/PHRASE-CATALOG.md`（由 `scripts/generate-catalog.js` 自动生成），了解现有所有独立话术的 ID、场景与表达，**避免重复或近义改写**。
3. 查看 `data/settings.json` 中的 `categories` 与 `data/scoring.json` 中的 `rewardTags` / `techniqueTags` 枚举，**只使用已定义的稳定英文 ID**。

## 2. 话术质量红线（低于 85 分禁止入库）

- 必须自然口语化，可直接发送；中文自然，印尼语符合当地日常聊天习惯（允许合理使用 `aku / kamu / nggak / udah`）。
- **禁止**逐字直译、AI 腔、长篇大论、土味情话堆砌、连续追问、过度堆叠 `haha / wkwk / emoji`。
- **禁止**重复开头句式或只换几个词批量造句。
- **禁止**虚构用户职业、经历、收入或真实承诺；**禁止**在刚认识阶段使用亲密称呼（如 `sayang`）。
- **禁止**把拒绝当成欲擒故纵；**禁止**在生病、家人生病、悲伤、生气、独处等场景强行调侃。
- 尽量男女通用，情境说明统一用「对方」，不用「她 / 他」。

## 3. 提交流程

1. 只修改 `data/*.json`（新增独立话术写入 `data/chat-phrases.json`，情境引用写入 `data/reply-topics.json` / `data/openers.json` / `data/polish-templates.json`）。
2. 运行全套检查并确保 0 错误：
   ```bash
   node scripts/validate-data.js
   node scripts/generate-catalog.js
   node scripts/test-matcher.js
   ```
3. 检查 `validate-data.js` 输出的 `duplicates.nearSample`（近似重复报告），人工/逐条复核并改写过于相似的表达。
4. 通过独立分支提交 PR，不直接覆盖 `main`。
