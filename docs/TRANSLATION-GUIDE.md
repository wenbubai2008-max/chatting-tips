# 多语言翻译与单语言独立网页构建指南（AI & 人工通用操作手册）

本文档说明如何基于「聊两句 Web V2.2」的一套公共程序与单一源数据库（`data/`），零人工同步母版、增量维护多语言翻译，并构建独立单语言网页与 ZIP 发布包。

## 架构原则

- **一套公共程序**：`index.html`、`styles.css`、`js/matcher.js`、`js/app.js` 适用于所有语言版本。
- **一个维护源数据库**：`data/` 继续作为个人中印双语版运行数据库及所有翻译的唯一源头，禁止创建需人工同步的重复母版。
- **多个独立语言翻译资料**：按语言存放在 `translations/<lang>/` 下：
  - `meta.json`：目标语言配置（`primaryField`、`uiLang`、`storageKey`、`isTestPack`、`allowCjkInTranslation` 等）。
  - `messages.jsonl`：UTF-8 JSONL 翻译记录（使用稳定唯一 `key` 和 `sourceHash` 指纹，不使用数组序号）。
  - `rules.json`：该语言专属的匹配规则、口语归一化、否定词、疑问信号与事实提取器（与正文翻译分离维护）。
  - `overrides.json`（可选）：经审核后针对特定条目微调 `surprise` / `warmth` / `direction` 等评分。
  - `topic-keys.json` / `polish-keys.json`（可选）：目标语言专属的话题与润色关键词表。
- **正式发行版本仅含单语言**：构建输出至 `dist/<lang>/` 与 `dist/chatting-tips-<lang>-v2.2.zip`（`dist/` 已加入 `.gitignore`，不提交至 Git 历史，通过 GitHub Actions Artifacts 提供下载）。

---

## 一、如何增加新语言（例如 `th-TH`）

无需修改任何核心前端 JS 代码，按以下步骤即可新增任意语言：

1. 创建语言目录与元数据 `translations/th-TH/meta.json`：
   ```json
   {
     "lang": "th-TH",
     "primaryField": "th",
     "primaryLangTag": "th",
     "uiLang": "th-TH",
     "displayMode": "monolingual",
     "packId": "th-TH-standalone",
     "storageKey": "liaoliangju-th-v2",
     "prefsKey": "liaoliangju-th-prefs-v2",
     "isTestPack": false,
     "allowCjkInTranslation": false
   }
   ```
2. 创建该语言专属匹配规则 `translations/th-TH/rules.json`（可参考 `translations/id-ID/rules.json`，按当地语言整理 `normalizations`、`negations`、`questionSignals`、`patternRules`、`ambiguousShortInputs`、`factExtractors`；泰语可设置 `"tokenizer": "thai"`，引擎已内置 `Intl.Segmenter` 支持）。
3. 导出待翻译包：
   ```bash
   node scripts/language.js export --lang th-TH
   ```

---

## 二、如何提取翻译包（全量 / 增量 / CSV）

- **全量导出 UTF-8 JSONL**（默认，推荐给 AI 批量处理）：
  ```bash
  node scripts/language.js export --lang en-US
  ```
- **增量导出（只导出新增 `new`、原文变化 `source_changed`、待复核 `needs_review` 及空白条目）**：
  ```bash
  node scripts/language.js export --lang en-US --delta
  ```
- **导出 CSV（方便 Excel 打开与人工审核）**：
  ```bash
  node scripts/language.js export --lang en-US --delta --format csv
  ```
- **自定义输出路径**：
  ```bash
  node scripts/language.js export --lang en-US --delta --out /tmp/en-delta.jsonl
  ```

---

## 三、翻译规范与导入回填

### 翻译原则（按 `contentCategory` 区分）

| `contentCategory` | 处理方式 |
|---|---|
| `ui_text` | 界面按钮、标题、分类、提示文字：简洁、准确、符合目标语言软件习惯。 |
| `natural_colloquial_phrase` | 普通聊天话术：自然口语表达，像真人发消息，禁止书面腔或机翻腔。 |
| `transcreate_humor_or_flirt` | 幽默、反转、轻松调侃、暧昧：保留原意与分寸感，进行本地化改写（Transcreation）。 |
| `system_advice` | 系统建议与停止回复提示：仅供用户阅读，客观温和，不作为可发送消息。 |
| `localized_example` | 示例输入与热门搜索词：替换为当地真实常见说法。 |

### 严禁修改的字段

- 禁止翻译或改动：`key`、`recordId`、`fieldType`、`sourceHash`、`targetLang`、算法枚举、评分数值、JSON 字段名称。
- 每条记录必须结合 `context`（分类、关系阶段、方向、场景）进行翻译。
- 完成后将 `translation` 填入目标语言文本，并将 `status` 设为 `"done"`（如需人工复核可设为 `"needs_review"`）。

### 导入翻译包

```bash
node scripts/language.js import --lang id-ID --file translations/id-ID/translated.jsonl
# 也支持 CSV 导入：
node scripts/language.js import --lang id-ID --file translations/id-ID/translated.csv
```

导入器自带**原子校验门禁**，遇到以下任一异常会自动阻止导入且绝不破坏原有数据：
- 遗漏或未知的 `key` / ID
- 导入文件内重复 `key`
- 过期翻译（`sourceHash` 与当前源数据库原文指纹不一致）
- 空白翻译
- 非法 JSONL / CSV 数据结构
- 非中文目标语言混入中文字符

---

## 四、源数据库新增或修改话术后的增量更新

当 `data/` 中新增、修改或删除话术后：

1. 查看目标语言翻译进度与变更统计：
   ```bash
   node scripts/language.js status --lang id-ID
   ```
2. 仅导出增量变更（未变动条目不会被重复处理；已删除条目自动标记为 `deleted` 保留历史，不销毁人工翻译）：
   ```bash
   node scripts/language.js export --lang id-ID --delta
   ```
3. 翻译增量文件并导入：
   ```bash
   node scripts/language.js import --lang id-ID --file translations/id-ID/export-delta.jsonl
   ```

---

## 五、如何检查翻译遗漏与语言纯净度

```bash
node scripts/language.js validate --lang id-ID
```

也可直接扫描任意单语言数据目录：
```bash
node scripts/language.js validate --lang id-ID --data-dir dist/id-ID/data
```

验收标准（非中文语言包）：
- 未经明确许可的中文字符数 = `0`
- 用户可见未翻译字段 = `0`
- 空白正文 = `0`
- 错误引用 (`ref`) = `0`
- 重复 ID = `0`

---

## 六、如何生成单语言独立网页并下载构建结果

### 本地一键构建

```bash
# 完整纯中文版
node scripts/language.js build --lang zh-CN

# 完整纯印尼语版
node scripts/language.js build --lang id-ID

# 独立英语测试版（明确标记 [TEST PACK]）
node scripts/language.js build --lang en-US
```

构建产物生成在：
- `dist/<lang>/`（独立静态网页目录，可直接部署到任意静态托管或本地 HTTP 服务打开）
- `dist/chatting-tips-<lang>-v2.2.zip`（独立发布压缩包，不含测试脚本、源母版、Git 历史或其他语言数据）

> **注意**：正式构建缺失任意一条翻译时将直接失败并精确列出缺失的 `key` / `recordId` / `fieldType`，严禁自动回退中文假装构建成功。

### 从 GitHub Actions 下载构建结果

仓库已配置自动化工作流 [`.github/workflows/build-and-test.yml`](../.github/workflows/build-and-test.yml)。每次推送或 PR 合并后，可在 GitHub 仓库的 **Actions → V2.2 Test & Standalone Language Builds → Artifacts** 页面直接下载：
- `chatting-tips-zh-CN-v2.2`
- `chatting-tips-id-ID-v2.2`
- `chatting-tips-en-US-v2.2`
