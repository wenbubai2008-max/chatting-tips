#!/usr/bin/env node
'use strict';

const fs = require('fs');
const path = require('path');

const dataDir = process.argv[2] ? path.resolve(process.argv[2]) : path.resolve(__dirname, '..', 'data');

function readJson(file) {
  return JSON.parse(fs.readFileSync(path.join(dataDir, file), 'utf8'));
}

function normForDup(s) {
  return String(s || '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function bigrams(s) {
  const clean = normForDup(s).replace(/\s+/g, '');
  const set = new Set();
  for (let i = 0; i < clean.length - 1; i++) {
    set.add(clean.slice(i, i + 2));
  }
  return set;
}

function jaccard(a, b) {
  if (!a.size || !b.size) return 0;
  let inter = 0;
  for (const x of a) if (b.has(x)) inter++;
  return inter / (a.size + b.size - inter);
}

function run() {
  const settings = readJson('settings.json');
  const rules = readJson('rules.json');
  const scoring = readJson('scoring.json');
  const phrasesDoc = readJson('chat-phrases.json');
  const topics = readJson('reply-topics.json');
  const openers = readJson('openers.json');
  const polish = readJson('polish-templates.json');

  const errors = [];
  const warnings = [];

  const validRewards = new Set(scoring.rewardTags || []);
  const validTechniques = new Set(scoring.techniqueTags || []);
  const validDirections = new Set(Object.keys(settings.directions || {}));
  const validCatIds = new Set((settings.categories || []).map(c => c.id));

  const phrases = phrasesDoc.phrases || [];
  const phraseIds = new Set();
  const allStableIds = new Set();

  // 1. Validate phrases
  for (const p of phrases) {
    if (!p.id || typeof p.id !== 'string') errors.push('Phrase missing id');
    else if (phraseIds.has(p.id)) errors.push(`Duplicate phrase ID: ${p.id}`);
    else { phraseIds.add(p.id); allStableIds.add(p.id); }

    if (!p.categoryId || !validCatIds.has(p.categoryId)) {
      errors.push(`Phrase ${p.id}: invalid categoryId "${p.categoryId}"`);
    }
    if (!p.situation) errors.push(`Phrase ${p.id}: missing situation`);
    if (!p.text || !p.text[settings.primaryField || 'id']) {
      errors.push(`Phrase ${p.id}: missing primary text`);
    }
    for (const metric of ['surprise', 'warmth', 'clarity', 'engagement']) {
      const v = p[metric];
      if (typeof v !== 'number' || v < 0 || v > 100) {
        errors.push(`Phrase ${p.id}: invalid ${metric}=${v}`);
      }
    }
    if (typeof p.qualityScore !== 'number' || p.qualityScore < 85 || p.qualityScore > 100) {
      errors.push(`Phrase ${p.id}: qualityScore ${p.qualityScore} out of [85, 100]`);
    }
    if (!Array.isArray(p.reward) || !p.reward.length || p.reward.some(r => !validRewards.has(r))) {
      errors.push(`Phrase ${p.id}: invalid reward ${JSON.stringify(p.reward)}`);
    }
    if (!Array.isArray(p.technique) || !p.technique.length || p.technique.some(t => !validTechniques.has(t))) {
      errors.push(`Phrase ${p.id}: invalid technique ${JSON.stringify(p.technique)}`);
    }
    if (!validDirections.has(p.direction)) {
      errors.push(`Phrase ${p.id}: invalid direction "${p.direction}"`);
    }
  }

  // 2. Validate reply-topics
  const topicIds = new Set();
  let topicOptTotal = 0;
  let topicsUnder6 = 0;
  for (const tp of topics) {
    if (!tp.id || topicIds.has(tp.id)) errors.push(`Invalid or duplicate topic id: ${tp.id}`);
    else topicIds.add(tp.id);
    if (!tp.name || !Array.isArray(tp.keys) || !tp.keys.length) errors.push(`Topic ${tp.id}: missing name or keys`);
    const opts = tp.options || [];
    topicOptTotal += opts.length;
    if (opts.length < 6) topicsUnder6++;
    for (const o of opts) {
      if (o.ref) {
        if (!phraseIds.has(o.ref)) errors.push(`Topic ${tp.id}: missing ref ${o.ref}`);
      } else {
        if (!o.optionId) errors.push(`Topic ${tp.id}: inline option missing optionId`);
        else if (allStableIds.has(o.optionId)) errors.push(`Duplicate stable ID: ${o.optionId}`);
        else allStableIds.add(o.optionId);
      }
    }
  }

  // 3. Validate openers
  let openerMin = Infinity;
  for (const sc of (openers.scenarios || [])) {
    if (sc.randomPool) continue;
    const opts = sc.options || [];
    if (opts.length < openerMin) openerMin = opts.length;
    for (const o of opts) {
      if (o.ref) {
        if (!phraseIds.has(o.ref)) errors.push(`Opener ${sc.id}: missing ref ${o.ref}`);
      } else if (o.optionId) {
        if (allStableIds.has(o.optionId)) errors.push(`Duplicate stable ID: ${o.optionId}`);
        else allStableIds.add(o.optionId);
      }
    }
  }

  // 4. Validate polish
  let polishMin = Infinity;
  for (const it of (polish.intents || [])) {
    const opts = it.options || [];
    if (opts.length < polishMin) polishMin = opts.length;
    for (const o of opts) {
      if (o.ref) {
        if (!phraseIds.has(o.ref)) errors.push(`Polish ${it.id}: missing ref ${o.ref}`);
      } else if (o.optionId) {
        if (allStableIds.has(o.optionId)) errors.push(`Duplicate stable ID: ${o.optionId}`);
        else allStableIds.add(o.optionId);
      }
    }
  }

  // 5. Exact & Near-duplicate detection on independent phrases
  const primaryField = settings.primaryField || 'id';
  const exactMap = new Map();
  const exactDuplicates = [];
  const bgList = [];

  for (const p of phrases) {
    const text = p.text[primaryField] || '';
    const norm = normForDup(text);
    if (exactMap.has(norm)) {
      exactDuplicates.push({ a: exactMap.get(norm), b: p.id, text });
    } else {
      exactMap.set(norm, p.id);
    }
    bgList.push({ id: p.id, text, zh: p.text.zh || '', bg: bigrams(text) });
  }

  const nearDuplicates = [];
  for (let i = 0; i < bgList.length; i++) {
    for (let j = i + 1; j < bgList.length; j++) {
      const sim = jaccard(bgList[i].bg, bgList[j].bg);
      if (sim >= 0.72) {
        nearDuplicates.push({
          a: bgList[i].id,
          b: bgList[j].id,
          similarity: Number(sim.toFixed(3)),
          textA: bgList[i].text,
          textB: bgList[j].text
        });
      }
    }
  }

  // 6. Capacity statistics
  const dataFiles = ['settings.json', 'rules.json', 'scoring.json', 'chat-phrases.json', 'reply-topics.json', 'openers.json', 'polish-templates.json'];
  const fileSizes = {};
  let totalBytes = 0;
  for (const f of dataFiles) {
    const sz = fs.statSync(path.join(dataDir, f)).size;
    fileSizes[f] = sz;
    totalBytes += sz;
  }

  if (exactDuplicates.length > 0) {
    errors.push(`Found ${exactDuplicates.length} exact duplicate phrases`);
  }
  if (totalBytes > 3.5 * 1024 * 1024) {
    warnings.push(`Total data size ${(totalBytes / 1024 / 1024).toFixed(2)} MB exceeds 3.5 MB target`);
  }

  const report = {
    dataDir,
    counts: {
      independentPhrases: phrases.length,
      categories: (settings.categories || []).length,
      replyTopics: topics.length,
      avgCandidatesPerTopic: Number((topicOptTotal / Math.max(1, topics.length)).toFixed(2)),
      topicsUnder6Candidates: topicsUnder6,
      openerScenarios: (openers.scenarios || []).length,
      minOpenerCandidates: openerMin === Infinity ? 0 : openerMin,
      polishIntents: (polish.intents || []).length,
      minPolishCandidates: polishMin === Infinity ? 0 : polishMin,
      totalUniqueStableIds: allStableIds.size
    },
    capacity: {
      totalBytes,
      totalKB: Number((totalBytes / 1024).toFixed(1)),
      totalMB: Number((totalBytes / 1024 / 1024).toFixed(3)),
      files: fileSizes
    },
    duplicates: {
      exactCount: exactDuplicates.length,
      exact: exactDuplicates.slice(0, 20),
      nearCount: nearDuplicates.length,
      nearSample: nearDuplicates.slice(0, 30)
    },
    errors,
    warnings
  };

  console.log(JSON.stringify(report, null, 2));
  if (errors.length) {
    console.error(`\nVALIDATION FAILED with ${errors.length} error(s).`);
    process.exit(1);
  }
  console.log('\nVALIDATION PASSED!');
}

run();
