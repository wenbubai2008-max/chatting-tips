# 数据库维护指南（DATA-GUIDE）

本项目的全部内容与规则都以纯静态 JSON 保存在 `data/` 目录中，无数据库运行库、无云端服务。新增话术、情境或润色模板时，**原则上只需要修改 `data/` 下的 JSON 文件，无需改动 HTML/JS/CSS 核心代码**。

## 1. 数据库文件清单

| 文件 | 作用 | 核心字段 |
|---|---|---|
| `data/settings.json` | 全局配置、界面文案、双语/单语开关、分类定义、首页示例 | `displayMode`, `primaryField`, `secondaryField`, `ui`, `categories`, `directions` |
| `data/rules.json` | 语言规则：口语缩写归一、否定词、疑问/陈述映射、复合情境、正则模式、超短模糊词消歧 | `tokenizer`, `normalizations`, `negations`, `questionSignals`, `compoundRules`, `patternRules`, `ambiguousShortInputs` |
| `data/scoring.json` | 聊天甜区算法参数：权重、阶段甜区、性格修正、场景甜区、方向偏好 | `weights`, `hardFilters`, `stageSweetSpot`, `personalityAdjust`, `sceneSweetSpot` |
| `data/chat-phrases.json` | 独立基础话术库（所有独立话术均在此文件，含甜区属性标注） | `phrases[]`（稳定 ID：`chat-001` 起） |
| `data/reply-topics.json` | 「帮我回复」情境定义与候选列表（可 `ref` 引用基础库，也可内联独立回复） | `id`, `name`, `sceneType`, `safety`, `priority`, `specificity`, `keys`, `options` |
| `data/openers.json` | 「帮我开场」场景与候选列表 | `scenarios[]` |
| `data/polish-templates.json` | 「帮我润色」意图与候选表达 | `intents[]` |

## 2. 如何新增一条基础话术

在 `data/chat-phrases.json` 的 `phrases` 数组末尾追加一条记录（使用尚未占用的顺序 ID，如 `chat-1021`）：

```json
{
  "id": "chat-1021",
  "categoryId": "work_money",
  "category": "职场与省钱",
  "situation": "对方分享砍价省了一半钱",
  "stageMin": 1,
  "relationship": "初识",
  "text": {
    "zh": "我发现跟你逛街，可能比我上班还赚钱。",
    "id": "Kayaknya kalau belanja bareng kamu, hitungannya lebih untung daripada aku lembur deh. 😂"
  },
  "surprise": 72,
  "warmth": 78,
  "clarity": 94,
  "engagement": 90,
  "reward": ["recognition", "joy"],
  "technique": ["exaggeration", "reversal"],
  "direction": "fun",
  "qualityScore": 93,
  "followUp": {
    "expectedReply": "对方笑着说下次带你去",
    "text": {
      "zh": "成交！那我先列好清单，省下来的钱请你喝咖啡。",
      "id": "Deal! Aku siapin daftarnya dari sekarang, sisanya buat traktir kamu kopi."
    }
  }
}
```

## 3. 如何批量增加话术

1. 先运行 `node scripts/generate-catalog.js` 并查阅 `docs/PHRASE-CATALOG.md`，确认现有内容，避免重复。
2. 批量编写标准 JSON 条目追加到 `data/chat-phrases.json`，每条确保 `qualityScore >= 85`、字段齐全且男女通用。
3. 如需让新话术出现在「帮我回复」或「帮我开场」中，在 `data/reply-topics.json` 或 `data/openers.json` 对应情境的 `options` 里添加 `{"ref": "chat-1021"}`（跨场景引用不会重复计入独立话术数量）。

## 4. 如何增加情境和关键词

- **新增回复情境**：在 `data/reply-topics.json` 中追加一个情境对象，明确设置 `id`（英文稳定 ID）、`name`、`sceneType`（对应 `scoring.json` 中的场景类型）、`priority`、`specificity`、`targetRewards`、`keys`、`options`。
- **敏感/安全情境**：涉及生病、家人生病、悲伤、生气、明确拒绝、独处、礼拜等场景，必须设置 `"safety": true` 与较高的 `priority`（88～100），且 `sceneType` 设为敏感类型。
- **关键词原则**：完整语义短语优先于单个宽泛词（例如用 `kangen rumah` 匹配想家，避免仅用单个 `kangen` 抢占）。

## 5. 运行数据校验与自动化测试

```bash
# 1. 结构、ID唯一性、引用完整性、评分范围、重复与近似重复检测、容量统计
node scripts/validate-data.js

# 2. 自动生成话术目录（docs/PHRASE-CATALOG.md）
node scripts/generate-catalog.js

# 3. 运行 300+ 条匹配回归测试、甜区多样性测试、4 种语言配置测试与性能基准
node scripts/test-matcher.js
```
