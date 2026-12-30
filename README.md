# 聊两句 · Web V2.0

一个轻量、零构建、纯静态的聊天辅助网页工具（HTML + CSS + JS + JSON）。当前个人版为中印尼双语对照，底层已升级为**单语言可替换数据架构**：整体替换 `data/` 目录即可生成其他国家/地区的单语言独立版本，无需修改核心代码。

- 线上网页：`https://wenbubai2008-max.github.io/chatting-tips/`
- 隐私原则：本地匹配、无后端服务器、无在线 AI 调用、无用户追踪、不保存或上传原始聊天消息。

## V2.0 核心能力

1. **精准本地匹配（`js/matcher.js` + `data/rules.json`）**
   - 完整语义短语与具体场景优先、否定词/疑问句/复合句识别、口语缩写与金额/砍价模式识别、超短模糊回复（`iya / udah / 嗯 / 哦`）上文消歧。
2. **聊天甜区推荐算法（`data/scoring.json`）**
   - 结合关系阶段、性格、本次目的与当前场景甜区范围，优先执行安全与分寸硬过滤，再按 5 维权重（场景 30% / 心理需求 25% / 甜区匹配 20% / 关系性格目的 15% / 互动潜力 10%）选出 3 种不同思路的回复（普通场景：`自然一点 / 有趣一点 / 走心一点`；敏感场景自动切换为安抚或尊重边界方向）。
3. **千条级高质量双语话术库（`data/`）**
   - **1,020 条**独立双语话术（28 分类）、**118 个**回复情境、**15 个**主动开场场景、**42 类**润色意图，正式数据总容量 **1.30 MB**。
4. **单语言可替换架构（`data/settings.json`）**
   - 界面文案、分类、方向标签、规则与评分参数全部数据化；单语模式自动隐藏翻译区并复制主语言。

## 本地运行与测试

```bash
# 本地启动静态网页
python3 -m http.server 8080

# 运行数据校验（结构、ID唯一性、引用完整性、评分范围、重复/近似重复、容量）
node scripts/validate-data.js

# 自动生成可查阅的话术目录（docs/PHRASE-CATALOG.md）
node scripts/generate-catalog.js

# 运行 342 条自动化匹配回归测试、4 种语言配置测试与 1k/10k 性能基准
node scripts/test-matcher.js
```

## 维护文档索引

- [数据库维护指南](docs/DATA-GUIDE.md)
- [聊天甜区与评分说明](docs/SCORING-GUIDE.md)
- [单语言独立发行与本地化指南](docs/LOCALIZATION.md)
- [给 AI 的扩充协作规范](docs/AI-CONTRIBUTING.md)
- [自动生成话术目录](docs/PHRASE-CATALOG.md)
- [V2.0 审计报告](docs/V2-AUDIT.md)
- [V2.0 回归测试报告](docs/V2-TEST-REPORT.md)
