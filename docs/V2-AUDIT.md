# 聊两句 Web V2.0 升级审计报告（V2-AUDIT）

> 生成自真实代码库与自动化校验脚本，所有统计与测试数据均为实测结果。

## 1. 修改前后数据量对比

| 维度 | V1 基线（main） | V2.0 升级后 | 目标要求 | 达标情况 |
|---|---:|---:|---:|---|
| 独立基础话术（`data/chat-phrases.json`） | 300 | **1020** | ≥ 1,000 | ✅ 达标 |
| 话术分类数 | 21 | **28** | 25～35 | ✅ 达标 |
| 回复情境数（`data/reply-topics.json`） | 46 | **118** | ≥ 100 | ✅ 达标 |
| 回复情境平均候选数 | 4.8 | **10.08** | ≥ 8 | ✅ 达标 |
| 主动开场场景数（`data/openers.json`） | 6 | **15** | ≥ 15 | ✅ 达标 |
| 润色意图数（`data/polish-templates.json`） | 18 | **42** | ≥ 40 | ✅ 达标 |
| 稳定唯一 ID 总数（不含引用重复计数） | 560 | **1,549** | 全局唯一 | ✅ 达标 |

## 2. 数据库实际容量

| 正式运行数据文件 | 实际大小 |
|---|---:|
| `data/settings.json` | 9.8 KB |
| `data/rules.json` | 19.0 KB |
| `data/scoring.json` | 4.9 KB |
| `data/chat-phrases.json` | 854.8 KB |
| `data/reply-topics.json` | 241.2 KB |
| `data/openers.json` | 22.9 KB |
| `data/polish-templates.json` | 177.0 KB |
| **合计（不含测试、文档与报告）** | **1329.5 KB（1.298 MB）** |

满足「正式运行数据文件合计控制在 2 MB 以内」的性能目标。

## 3. 各回复情境候选数量分布（共 118 个情境）

| 情境 ID | 名称 | 场景类型 | 敏感保护 | 候选数 |
|---|---|---|---|---:|
| `tired` | 疲惫 | `tired` | 否 | 15 |
| `space` | 想静一静 | `space` | 是 | 13 |
| `sleepy` | 犯困 | `tired` | 否 | 9 |
| `bedtime` | 准备睡觉 | `daily` | 否 | 13 |
| `insomnia` | 睡不着 | `tired` | 否 | 12 |
| `tired_insomnia` | 疲惫且失眠 | `tired` | 否 | 9 |
| `woke` | 刚睡醒 | `daily` | 否 | 9 |
| `hungry` | 肚子饿 | `daily` | 否 | 12 |
| `bored` | 无聊 | `bored` | 否 | 13 |
| `busy` | 正在忙 | `daily` | 否 | 14 |
| `offwork` | 刚下班 | `tired` | 否 | 9 |
| `annoyed` | 心烦 | `sad` | 是 | 9 |
| `sad` | 难过 | `sad` | 是 | 15 |
| `sick` | 身体不舒服 | `sick` | 是 | 17 |
| `family_sick` | 家人生病 | `family_sick` | 是 | 13 |
| `angry` | 对方生气 | `angry` | 是 | 14 |
| `homesick` | 想家 | `sad` | 是 | 9 |
| `rain` | 下雨了 | `daily` | 否 | 13 |
| `rain_commute` | 雨天通勤 | `tired` | 否 | 9 |
| `missyou` | 想你了 | `flirt` | 否 | 17 |
| `askmiss` | 问你想对方吗 | `flirt` | 否 | 10 |
| `doing` | 在干嘛 | `daily` | 否 | 12 |
| `otw` | 在路上 | `space` | 是 | 9 |
| `laugh` | 笑了 | `happy` | 否 | 11 |
| `fine` | 没事 | `daily` | 否 | 9 |
| `agree` | 嗯 · 表示同意 | `daily` | 否 | 8 |
| `currently_eating` | 正在吃饭 | `daily` | 否 | 12 |
| `ate` | 已经吃饭 | `daily` | 否 | 12 |
| `ask_you_eat` | 询问是否吃饭 | `daily` | 否 | 12 |
| `ask_you_tired` | 对方问你累不累 | `daily` | 否 | 8 |
| `home` | 已经到家 | `daily` | 否 | 8 |
| `boundary` | 拒绝或表达边界 | `rejection` | 是 | 17 |
| `overtime` | 还在加班 | `tired` | 否 | 12 |
| `hot_weather` | 天气很热 | `daily` | 否 | 8 |
| `cold_weather` | 觉得冷 / 空调太冷 | `daily` | 否 | 9 |
| `power_signal` | 停电或信号不好 | `daily` | 否 | 8 |
| `delivery_ojol` | 等外卖或网约车 | `daily` | 否 | 8 |
| `broke_month_end` | 月底手头紧 / 哭穷 | `daily` | 否 | 8 |
| `prayer_fasting` | 去礼拜或斋月开斋 | `space` | 是 | 8 |
| `shower_brb` | 先去洗澡 / 刚洗完澡 | `daily` | 否 | 8 |
| `overslept` | 睡过头 / 迟到了 | `teasing` | 否 | 8 |
| `lazy_mager` | 懒得动 / 躺平 | `bored` | 否 | 9 |
| `indecisive` | 随便你 / 纠结选不出 | `daily` | 否 | 8 |
| `disbelief` | 质疑 / 真的假的 | `teasing` | 否 | 9 |
| `late_reply_sorry` | 对方道歉回晚了 | `apology` | 是 | 10 |
| `thanks` | 对方道谢 | `happy` | 否 | 8 |
| `compliment_you` | 对方夸奖你 | `happy` | 否 | 9 |
| `send_photo` | 对方发照片 / 问好不好看 | `happy` | 否 | 10 |
| `morning` | 早安问候 | `daily` | 否 | 8 |
| `work_rant` | 吐槽工作 / 老板 / 客户 | `tired` | 否 | 16 |
| `ask_you_where` | 对方问你在哪 / 到家没 | `daily` | 否 | 8 |
| `full_eating` | 吃饱了 | `daily` | 否 | 8 |
| `bargain_success` | 砍价成功 | `achievement` | 否 | 13 |
| `salary_raise` | 涨工资 | `achievement` | 否 | 8 |
| `promotion` | 升职 | `achievement` | 否 | 8 |
| `exam_pass` | 考试通过 | `achievement` | 否 | 8 |
| `got_praised` | 获得表扬 | `achievement` | 否 | 8 |
| `payday` | 发工资 | `happy` | 否 | 8 |
| `task_done` | 完成任务 | `achievement` | 否 | 14 |
| `won_contest` | 比赛获胜 | `achievement` | 否 | 8 |
| `new_job_offer` | 拿到新Offer / 换工作 | `achievement` | 否 | 8 |
| `good_news_general` | 分享好消息 | `happy` | 否 | 14 |
| `first_meet_greet` | 初次打招呼 | `daily` | 否 | 12 |
| `read_no_reply` | 已读不回 | `cooling` | 否 | 9 |
| `slow_reply` | 回复变慢 / 隔很久才回 | `cooling` | 否 | 8 |
| `short_hmm` | 敷衍短回 / 嗯哦哈 | `cooling` | 否 | 10 |
| `cooling_down` | 聊天变冷 / 感觉冷淡 | `cooling` | 否 | 9 |
| `awkward_silence` | 冷场 / 不知道聊什么 | `bored` | 否 | 12 |
| `selfie_share` | 对方发自拍 | `happy` | 否 | 13 |
| `food_photo` | 对方发美食照 | `happy` | 否 | 13 |
| `story_share` | 对方发动态 / 风景照 | `daily` | 否 | 13 |
| `night_shift_work` | 上夜班 / 刚下夜班 | `tired` | 否 | 15 |
| `teasing_you` | 对方调侃你 | `teasing` | 否 | 10 |
| `testing_feelings` | 对方试探你 / 问是不是对谁都这样 | `flirt` | 否 | 14 |
| `why_like_me` | 问你为什么喜欢她 / 夸她哪里好 | `flirt` | 否 | 11 |
| `why_single` | 问你怎么还单身 | `flirt` | 否 | 8 |
| `jealous` | 对方吃醋 | `flirt` | 否 | 11 |
| `reject_date` | 对方拒绝邀约 / 没空见面 | `rejection` | 是 | 9 |
| `after_first_date` | 初次见面之后 | `happy` | 否 | 14 |
| `share_dream` | 分享梦想与未来计划 | `happy` | 否 | 11 |
| `cooking_self` | 自己做饭 / 下厨 | `happy` | 否 | 9 |
| `did_nothing` | 一整天啥也没干 | `bored` | 否 | 8 |
| `gym_workout` | 健身 / 运动 | `happy` | 否 | 8 |
| `shopping_spree` | 逛街 / 买买买 | `happy` | 否 | 9 |
| `coffee_time` | 喝咖啡 / 下午茶 | `daily` | 否 | 11 |
| `pet_share` | 晒宠物 / 聊猫狗 | `happy` | 否 | 9 |
| `music_movie` | 聊音乐 / 看电影追剧 | `daily` | 否 | 10 |
| `travel_plan` | 旅行 / 假期计划 | `happy` | 否 | 12 |
| `haircut_style` | 换发型 / 剪头发 / 穿搭 | `happy` | 否 | 8 |
| `traffic_jam` | 堵车 | `tired` | 否 | 8 |
| `bad_dream` | 做噩梦 | `sad` | 是 | 6 |
| `good_dream` | 做好梦 / 梦到你 | `flirt` | 否 | 9 |
| `weekend_plan` | 周末计划 | `happy` | 否 | 8 |
| `monday_blues` | 周一综合症 | `tired` | 否 | 8 |
| `friday_vibes` | 周五开心 / 快放假了 | `happy` | 否 | 8 |
| `holiday_greeting` | 节日祝福 | `happy` | 否 | 9 |
| `birthday_wish` | 对方过生日 | `happy` | 否 | 8 |
| `apology_received` | 对方诚恳道歉 | `apology` | 是 | 10 |
| `argument_makeup` | 吵架后缓和 / 和好 | `apology` | 是 | 14 |
| `voice_note` | 发语音消息 | `daily` | 否 | 11 |
| `missed_call` | 未接来电 | `daily` | 否 | 8 |
| `phone_call_invite` | 想打电话 / 语音聊天 | `flirt` | 否 | 11 |
| `cant_focus` | 没法专心 / 走神 | `tired` | 否 | 8 |
| `lost_something` | 丢东西 / 找不到东西 | `sad` | 是 | 7 |
| `scared_nervous` | 紧张 / 害怕 / 焦虑 | `sad` | 是 | 7 |
| `lonely_night` | 深夜孤单 / 睡前想找人聊 | `sad` | 是 | 8 |
| `flirt_back` | 对方撩你 / 撒娇 | `flirt` | 否 | 11 |
| `would_you_rather` | 互动小游戏 / 二选一 | `bored` | 否 | 11 |
| `friends_hangout` | 和朋友聚会 | `happy` | 否 | 8 |
| `late_night_snack` | 吃宵夜 | `daily` | 否 | 8 |
| `phone_low_battery` | 手机快没电了 | `daily` | 否 | 9 |
| `study_stress` | 复习考试压力大 | `tired` | 否 | 8 |
| `family_dinner` | 陪家人吃饭 | `daily` | 否 | 9 |
| `moving_house` | 搬家收拾东西 | `tired` | 否 | 8 |
| `car_trouble` | 车坏了 / 半路抛锚 | `tired` | 否 | 8 |
| `concert_event` | 看演唱会 / 演出 | `happy` | 否 | 9 |
| `reading_book` | 正在看书 | `daily` | 否 | 9 |
| `gaming_time` | 正在打游戏 | `happy` | 否 | 9 |

## 4. 重复与近似重复检测结果

- 独立话术精确重复数（规范化后主句完全一致）：**0 条**
- 独立话术近似重复数（2-gram Jaccard 相似度 ≥ 0.72）：**0 对**
- 跨场景 `ref` 引用均指向 `data/chat-phrases.json` 中的合法稳定 ID，未计入独立话术数量，0 悬空引用。

## 5. 现有收藏与个人数据兼容性

- 保持 `liaoliangju-id-v1` 与 `liaoliangju-prefs-v1` 本地存储键名向后兼容。
- 原有 300 条基础话术 ID（`chat-001`～`chat-300`）全部保留，旧收藏记录无缝延续。
- 旧分类名「她回得很短」通过 `settings.json` 中的 `legacy` 映射自动迁移为稳定分类 ID `short_reply`（「回得很短」），导入旧版个人备份 JSON 正常合并。

## 6. 所有修改与新增文件清单

- **核心代码**：`index.html`、`js/matcher.js`、`js/app.js`
- **数据与配置**：`data/settings.json`（新增）、`data/rules.json`（新增）、`data/scoring.json`（新增）、`data/chat-phrases.json`（扩充至 1,020 条并全量标注甜区属性）、`data/reply-topics.json`（扩充至 118 个情境）、`data/openers.json`（扩充至 15 个场景）、`data/polish-templates.json`（扩充至 42 类意图）
- **自动化脚本**：`scripts/validate-data.js`、`scripts/generate-catalog.js`、`scripts/test-matcher.js`
- **单语言测试包（仅用于架构验证，不随正式网页加载）**：`tests/fixtures/packs/en-only/*.json`
- **文档与报告**：`README.md`、`docs/DATA-GUIDE.md`、`docs/SCORING-GUIDE.md`、`docs/LOCALIZATION.md`、`docs/AI-CONTRIBUTING.md`、`docs/PHRASE-CATALOG.md`、`docs/V2-AUDIT.md`、`docs/V2-TEST-REPORT.md`

## 7. 尚未解决的问题与已知限制

1. **极少数跨主题复合句**：例如 `"Motor aku mogok di jalan nih"` 中同时包含高优先级安全词 `di jalan`（`otw` 优先级 88）与 `motor mogok`（`car_trouble` 优先级 84），当前安全在途优先于故障场景；`"正在看一本很有意思的书"` 因「看」与「书」中间隔 7 个汉字超出了通用 6 字窗口，触发未命中并引导手动选情境（未对单句硬编码）。
2. **纯前端本地匹配边界**：不接入在线 AI，因此高度自由、无常见情绪/事件锚点的长叙事仍会进入低置信度/未命中引导流程，由用户点选贴近情境或搜索话术库。
3. **泰语等无空格语言**：已在 `js/matcher.js` 预留 `registerTokenizer` 与 `Intl.Segmenter("th")` 分词接口，尚未制作泰语正式数据库。
