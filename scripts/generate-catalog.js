#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const settings = JSON.parse(fs.readFileSync(path.join(root, 'data/settings.json'), 'utf8'));
const phrasesDoc = JSON.parse(fs.readFileSync(path.join(root, 'data/chat-phrases.json'), 'utf8'));
const phrases = phrasesDoc.phrases || [];

const catMap = new Map((settings.categories || []).map(c => [c.id, c.label]));
const byCat = new Map();
const byTech = new Map();
const byReward = new Map();

for (const p of phrases) {
  const catLabel = catMap.get(p.categoryId) || p.category || p.categoryId;
  if (!byCat.has(catLabel)) byCat.set(catLabel, []);
  byCat.get(catLabel).push(p);

  for (const t of (p.technique || [])) {
    if (!byTech.has(t)) byTech.set(t, []);
    byTech.get(t).push(p);
  }
  for (const r of (p.reward || [])) {
    if (!byReward.has(r)) byReward.set(r, []);
    byReward.get(r).push(p);
  }
}

const lines = [];
lines.push('# 聊两句 · 自动生成话术目录');
lines.push('');
lines.push(`> 由 \`scripts/generate-catalog.js\` 根据 \`data/chat-phrases.json\` 自动生成，请勿手工维护两套数据。`);
lines.push('');
lines.push(`- 独立话术总数：**${phrases.length}** 条`);
lines.push(`- 分类总数：**${byCat.size}** 类`);
lines.push('');

lines.push('## 一、按聊天技巧索引');
lines.push('');
lines.push('| 技巧标签 | 话术数 | 示例 ID |');
lines.push('|---|---:|---|');
for (const [tech, list] of [...byTech.entries()].sort((a, b) => b[1].length - a[1].length)) {
  lines.push(`| \`${tech}\` | ${list.length} | ${list.slice(0, 6).map(p => p.id).join(', ')} |`);
}
lines.push('');

lines.push('## 二、按心理需求索引');
lines.push('');
lines.push('| 心理需求标签 | 话术数 | 示例 ID |');
lines.push('|---|---:|---|');
for (const [rew, list] of [...byReward.entries()].sort((a, b) => b[1].length - a[1].length)) {
  lines.push(`| \`${rew}\` | ${list.length} | ${list.slice(0, 6).map(p => p.id).join(', ')} |`);
}
lines.push('');

lines.push('## 三、按场景分类完整清单');
lines.push('');
for (const [catLabel, list] of byCat.entries()) {
  lines.push(`### ${catLabel}（${list.length} 条）`);
  lines.push('');
  lines.push('| ID | 阶段 | 方向 | 情境 | 印尼语 | 中文 | 技巧 / 心理需求 |');
  lines.push('|---|---|---|---|---|---|---|');
  for (const p of list) {
    const clean = s => String(s || '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
    lines.push(`| ${p.id} | S${p.stageMin} | ${p.direction} | ${clean(p.situation)} | ${clean(p.text.id)} | ${clean(p.text.zh)} | \`${(p.technique || []).join(',')}\` / \`${(p.reward || []).join(',')}\` |`);
  }
  lines.push('');
}

const outPath = path.join(root, 'docs', 'PHRASE-CATALOG.md');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, lines.join('\n'), 'utf8');
console.log(`Generated ${outPath} with ${phrases.length} phrases.`);
