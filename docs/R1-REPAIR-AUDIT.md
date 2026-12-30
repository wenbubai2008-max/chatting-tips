# 聊两句｜内容质量 R1 最终集中返修报告

- **候选分支**：`content/quality-expansion-r1`
- **返修基线**：`42f5f27`
- **数据库规模**：保持 **2,040 条**独立基础话术（全部稳定 ID 不变，数据结构不变；未修改任何 JS/HTML/CSS/匹配引擎/发布配置，未触碰 `main`）。

---

## 一、全量审核与返修统计

| 项目 | 审核范围 | 实际修改 / 调整数量 |
|---|---|---:|
| 基础话术文本改写（中/印） | 2,040 条 | **108 条**（含点名虚构事实、印尼语本地化、反说教及防重复） |
| 基础话术标签/甜区校准 (`direction`/`surprise`/`stageMin`) | 2,040 条 | **96 条**（零虚增 `qualityScore`） |
| 后续回复 (`followUp`) 改写 | 646 条 | **28 条**（去虚构/去承诺/去中文 emoji/控 35 字内） |
| 回复情境引用关系调整 (`ref`) | 124 个情境 | **移除误挂 11 处**，**补充回迁 3 处**（共 14 处引用调整） |
| 回复情境独立内联候选改写 / 校准 | 409 条内联 | **改写 18 条** + **甜区校准 15 条** |
| 开场场景内联候选改写 | 15 个场景 | **3 条** |
| 润色意图内联候选改写 | 42 个意图 / 379 条 | **40 条** |
| 独立语言包增量同步 (`zh-CN` / `id-ID`) | 6,654 条/语种 | **各 150 条**增量更新，均达 **100%** |

---

## 二、20 组代表性修改前后对比

1. **`chat-1111`（疲惫 · 印尼语柔化 `sok kuat`）**
   - 修改前（ID）：`Capek yang rasanya sampai kosong gitu emang paling berat ya, nggak usah sok kuat, biarin diri sendiri lemes bentar.`
   - 修改后（ID）：`Capek yang rasanya sampai kosong gitu emang paling berat ya, nggak perlu dipaksain kuat terus kok, istirahat dulu aja bentar.`
2. **`chat-1113`（疲惫 · 全局清除 `sok kuat`）**
   - 修改前（ID）：`Seharian udah bertahan di luar aja kamu udah hebat banget, di depanku nggak perlu sok kuat lagi ya.`
   - 修改后（ID）：`Seharian udah berjuang di luar aja kamu udah hebat banget, di depanku nggak perlu maksain diri terus ya, santai aja.`
3. **`chat-1516`（吃醋 · 消除虚构错误与未来承诺）**
   - 修改前（ZH）：`刚才是我没顾及到你的感受，以后这种事我一定提前跟你说清楚。`
   - 修改后（ZH）：`你能直接告诉我心里不舒服，我很珍惜。放心，别人根本比不上你。`
4. **`chat-1693`（`ask_you_where` · 消除虚构“刚进家门”）**
   - 修改前（ZH）：`刚进家门踢掉鞋，整个人瞬间从打工人变回自由身。`
   - 修改后（ZH）：`人在线呢，怎么啦，突然找我是有什么好事要分享吗？`
5. **`chat-1694`（`ask_you_where` · 消除虚构“卡在路上堵车”）**
   - 修改前（ZH）：`正卡在回家的路上，和前车尾灯深情对视呢。`
   - 修改后（ZH）：`在随时能回你消息的地方，怎么，要开启远程查岗模式了？`
6. **`chat-1695`（`ask_you_where` · 消除虚构“安全到家”）**
   - 修改前（ZH）：`安全到家啦，有人惦记着问一句感觉挺暖的。`
   - 修改后（ZH）：`人好好的呢，被你突然问一句在哪，莫名觉得挺暖的。`
7. **`chat-1696`（`ask_you_where` · 消除虚构“着陆沙发”）**
   - 修改前（ZH）：`已成功着陆沙发，目前和抱枕融为一体。`
   - 修改后（ZH）：`定位信号良好，随时待命，说吧，找我有什么指示？`
8. **`chat-1722`（`missed_call` · 消除虚构“手机静音”及近似重复）**
   - 修改前（ZH/ID）：`刚看到未接，手机静音没听见，你现在方便回拨吗。` / `Baru lihat ada missed call nih, HP-ku tadi ke-silent...`
   - 修改后（ZH/ID）：`刚看到你的未接来电，不好意思漏接了，你现在方便回拨吗？` / `Maaf ya tadi kelewat panggilan kamu. Sekarang masih senggang kalau aku telepon balik?`
9. **`chat-1723`（`missed_call` · 消除虚构“刚去倒了杯水”）**
   - 修改前（ZH）：`刚去倒了杯水就完美错过你来电，手机真会挑时间。`
   - 修改后（ZH）：`居然完美错过你的来电，感觉手机是故意跟我作对呢。`
10. **`chat-1725`（`missed_call` · 消除虚构“刚忙完一抬头”）**
    - 修改前（ZH）：`刚忙完一抬头就看到你来电，差点以为有大新闻，现在打过去行吗。`
    - 修改后（ZH）：`一看到你的未接就马上来找你了，现在方便吗，我打给你？`
11. **`chat-1763`（`family_sick` · 消除虚构“两头跑”）**
    - 修改前（ZH）：`家里人一病心里那根弦就一直绷着，辛苦你两头跑了。`
    - 修改后（ZH）：`家里人不舒服时心里那根弦最容易绷着，你也要多顾好自己。`
12. **`chat-148`（`boundary` · 消除“下次你来挑地方”越界施压）**
    - 修改前（ZH）：`好，我尊重你的意思。那下次你来挑地方，我们各付各的。`
    - 修改后（ZH）：`好，我完全尊重你的意思，按你觉得舒服的方式来就好。`
13. **`chat-767`（`reject_date` · 消除“改天白天再约”继续邀约）**
    - 修改前（ZH）：`确实太晚了，出门不方便也不安全，就在家舒舒服服待着吧，改天白天再约。`
    - 修改后（ZH）：`确实太晚了，出门不方便也不安全，就在家舒舒服服待着吧。`
14. **`chat-1556`（`night_shift_done` · 打破 3 条全劝睡觉，注入克制意外感）**
    - 修改前（ZH）：`恭喜顺利通关这一夜，现在床位才是你的头号大事。`
    - 修改后（ZH）：`好，那今天聊天的工作也给你放假。`（`fun`, `surprise: 42`）
15. **`chat-456`（`bedtime` · 打破 3 条全劝睡觉，改为温柔收尾）**
    - 修改前（ZH）：`时间不早啦，今天跟你聊得挺开心的，你早点休息，晚安。`
    - 修改后（ZH）：`今天跟你聊得挺开心的，先把今天收个尾，晚安。`
16. **`chat-1157`（`ask_you_eat` · 消除虚构“刚吃完饭”）**
    - 修改前（ZH）：`刚解决完没多久，感觉整个人活过来了，你那边吃了吗？`
    - 修改后（ZH）：`谢谢问起呀，吃饭这事不敢马虎，你那边今天吃得怎么样？`
17. **`chat-1631`（宵夜 · 消除印尼语企业公文腔 `uang kompensasi`）**
    - 修改前（ID）：`Yang dimakan tengah malam tuh bukan kalori, tapi uang kompensasi capek seharian.`
    - 修改后（ID）：`Yang dimakan tengah malam tuh bukan kalori, tapi hadiah buat capek seharian.`
18. **`chat-1751`（心烦 · 消除印尼语带刺词 `baperan`）**
    - 修改前（ID）：`Ketemu hal nyebelin kayak gitu siapa pun pasti kesel sih, bukan kamu yang baperan.`
    - 修改后（ID）：`Ketemu hal nyebelin kayak gitu siapa pun pasti kesel sih, wajar banget kok kalau kamu jadi kesel.`
19. **`chat-1020`（纪念日 · 消除印尼语书面/商务腔 `perpanjang kontrak`）**
    - 修改前（ID）：`Selamat hari jadi kita! Udah sejauh ini bareng, dari pihakku niat perpanjang kontraknya seratus persen nih, kamu setuju lanjut jadi partner-ku?`
    - 修改后（ID）：`Happy anniversary buat kita! Udah sejauh ini bareng, aku sih seratus persen masih mau lanjut terus sama kamu, kamu masih mau sama aku kan?`
20. **`chat-2032`（`home` · 消除过早结束聊天的“咱改天接着聊”）**
    - 修改前（ZH）：`到家就把外面的疲惫都关门外吧，你先去忙自己的，咱改天接着聊。`
    - 修改后（ZH）：`到家就把外面的事都关门外吧，今晚终于可以按自己的节奏来了。`

> 另有 3 处关键跨情境误挂清理：`chat-495`（养宠物）移出 `home`、仅留 `pet_share`；`chat-500`（刚洗澡）移出 `home`、仅留 `shower_brb`；`chat-641`（夜班早安）移出 `home` 与 `shower_brb`、迁回 `night_shift_done`。

---

## 三、实机推荐结果测试报告（2,032 组）

在临时测试环境调用真实 `js/matcher.js`（`createEngine` + `matchReply` + `selectDiverseBatch`，验证首批 3 条 + 换一组）：
- **测试规模**：124 回复情境 ×（2 中文 + 2 印尼语）× 4 阶段 = **1,984 组** + 12 条复合表达 × 4 阶段 = **48 组**，总计 **2,032 组**。
- **验收指标对比（返修前 → 返修后）**：
  - 失效引用：**0**
  - 双语缺失：**0**
  - 精确重复 / 近似重复（≥ 0.72）：**0 / 0**
  - 已发现明显事实冲突：**0**
  - 明确拒绝/边界情境继续追求或施压：7 → **0**
  - 首批 3 条全劝睡觉 / 全劝吃饭：5 → **0**
  - 普通情境首批 3 条实质不同达标率：74.56% → **97.38%（1,562 / 1,604，≥ 95% 达标）**
  - 现有全部 12 项 CI 回归与单语言构建（`validate-data`、`test-matcher`、`v21`~`v24`、`test-localization`、`test-parity`、`build/validate zh-CN & id-ID`）：**100% 通过**。

### 真实失败与未达标案例（如实保留，未隐藏）
1. **`Maaf tadi nggak angkat telepon`** → 返回 `UNMATCHED`（引擎/规则侧未覆盖印尼语“没接电话道歉”句式）。
2. **`我刚到家雨就停了`** → 仅匹配 `home`（`已经到家`），丢失“雨停了”细节（单主题匹配局限）。
3. **短输入与歧义词（阶段 2）**：`iya`、`嗯嗯`、`哦哦` 被归为 `ambiguous`（设计如此）；`main game yuk` 被路由至 `gaming_time` 而非 `would_you_rather`。
4. **普通情境首批 3 条差异度未满 3 方向（42 / 1,604，占比 2.62%）**：集中于 `work_rant`（阶段 2–4 中 `selectDiverseBatch` 仍因 `heartfelt` 得分高而排出 `natural + heartfelt + heartfelt`）及少数 `safety: true` 情境（如 `tired_insomnia`、`car_trouble` 按安全模式走 `understanding`/`accompany`/`support`）。

---

## 四、中印双语质量审核结果

- 全库 2,040 条基础话术、646 条 `followUp`、379 条润色候选及 409 条内联候选均完成印尼语 WhatsApp 口语复核：
  - 全局清除全部 **6 处**带说教/偏硬感的 `sok kuat`（`chat-1111`/`1113`/`1955`/`1961`、`chat-2007` followUp、`pol-tired-05`）。
  - 清理新增批次（Batch 4）全部 **32 处**残留 emoji，使 `chat-1021`~`chat-2040` 风格一致。
  - 消除 `uang kompensasi`、`baperan`、`perpanjang kontrak`、`apakah`、`secara virtual`、`makan dengan benar` 等书面语与直译腔共 **66 处**。
  - 核查全库 `sayang` 用法，零阶段亲密越界。
  - `zh-CN` 与 `id-ID` 单语言包均达到 **6,654 / 6,654（100%）**，构建扫描 **0 中文泄漏、0 空白、0 断链**。

---

## 五、无法通过内容解决、必须由匹配引擎解决的问题独立清单

以下问题属于 `js/matcher.js` 与 `data/rules.json` 引擎/规则层能力边界，**无法仅靠话术内容解决**，建议后续由「软件开发维护对话框」评估排期：

1. **印尼语未接来电道歉漏匹配**：输入 `Maaf tadi nggak angkat telepon` 当前返回 `UNMATCHED`，需在 `rules.json` / `missed_call` 规则中补充印尼语 `nggak angkat telepon` / `tidak angkat telepon` 命中规则并区分“对方道歉没接你电话”与“对方问你怎么没接电话”双向意图。
2. **复合双事件句丢失次事件**：输入 `我刚到家雨就停了` 仅命中 `home`，完全丢失 `rain` 信息；`刚下夜班累得不想说话` 仅命中 `night_shift_done`，未识别“不想说话”的免打扰子信号。需引擎层扩展 `compoundRules` 或多标签加权机制。
3. **单主题内双向主语未拆分**：`missed_call` 同时承接“你怎么没接电话（我漏接）”与“不好意思刚没接到（对方漏接）”两类相反主语输入，当前引擎未按施事/受事拆分，导致内容只能优先服务最常见方向（我漏接），建议引擎在 `rules.json` 拆分为 `missed_call_me` 与 `missed_call_them` 或增加主语方向过滤器。
4. **普通场景 `funInSpot` 与低甜区 (`tired` / `cooling`) 的结构性冲突**：`js/matcher.js` 第 901–904 行强制 `fun` 槽位先筛选 `surprise ∈ [target.lo, target.hi]`，而 `tired` 甜区上限仅 45、`stage 1` 上限仅 50，导致稍活泼的幽默句（`surprise` 52–60）在 `work_rant` 等场景被跳过、退化为两条 `heartfelt`。建议引擎允许 `fun` 槽位在非敏感场景放宽 `+8~10` 的甜区容差。
5. **同义短语路由重叠**：`main game yuk` 同时命中 `gaming_time` 与 `would_you_rather` 时被固定路由到 `gaming_time`，需引擎规则区分“一起玩电子游戏”与“聊天二选一互动游戏”。
6. **数据体积软告警阈值**：`scripts/validate-data.js` 原设 `2 MB` 软告警阈值是按 1,020 条库体量设定，2,040 条时原始 JSON 为 `2.63 MB`（压缩包仍仅 ~350–370 KB），后续合入 `main` 时可由开发侧评估调整阈值。
