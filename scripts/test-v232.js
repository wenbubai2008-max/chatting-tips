#!/usr/bin/env node
/**
 * V2.3.2 Final Logic Verification Suite
 * - Verifies all 12 independent-test inputs (body meaning, required facts, constraints across ALL batches)
 * - Adds 48 new bilingual natural expressions covering time, negation, shift, meal, missing object, and factual guards
 * - Verifies zero feedback refresh omissions in js/app.js (reply-more, opener-more, polish-more)
 */
const fs = require('fs');
const path = require('path');
const LM = require('../js/matcher.js');

const ROOT = path.resolve(__dirname, '..');
const readJson = p => JSON.parse(fs.readFileSync(path.join(ROOT, p), 'utf8'));

function loadBundle() {
  const td = readJson('data/reply-topics.json');
  const pd = readJson('data/chat-phrases.json');
  return {
    settings: readJson('data/settings.json'),
    rules: readJson('data/rules.json'),
    scoring: readJson('data/scoring.json'),
    topics: Array.isArray(td) ? td : (td.topics || Object.values(td)),
    phrases: Array.isArray(pd) ? pd : (pd.phrases || Object.values(pd)),
    openers: readJson('data/openers.json'),
    polish: readJson('data/polish-templates.json')
  };
}

function collectAllBatches(engine, res, prefs) {
  const seen = new Set();
  const batches = [];
  let guard = 0;
  while (guard++ < 30) {
    const { batch, remaining } = engine.selectDiverseBatch(res.options || [], seen, prefs, {
      isSensitive: res.safety,
      isBoundary: res.isBoundary,
      target: res.targetSweetSpot,
      sceneType: res.topic?.sceneType || 'daily'
    });
    if (!batch.length) break;
    batches.push(batch);
    if (remaining === 0) break;
  }
  return batches;
}

function checkCase(engine, prefs, tc) {
  const res = engine.matchReply(tc.input, prefs);
  const errors = [];

  if (res.status !== 'matched') {
    errors.push(`status=${res.status} (expected matched)`);
    return { input: tc.input, pass: false, errors, topic: null, batch1: [] };
  }
  if (tc.expectTopic && res.topic?.id !== tc.expectTopic) {
    errors.push(`topic=${res.topic?.id} (expected ${tc.expectTopic})`);
  }
  if (tc.expectEventState && res.facts?.eventState !== tc.expectEventState) {
    errors.push(`eventState=${res.facts?.eventState} (expected ${tc.expectEventState})`);
  }
  if (tc.expectRelativeTime && res.facts?.relativeTime !== tc.expectRelativeTime) {
    errors.push(`relativeTime=${res.facts?.relativeTime} (expected ${tc.expectRelativeTime})`);
  }
  if (tc.expectSubject && res.facts?.subject !== tc.expectSubject) {
    errors.push(`subject=${res.facts?.subject} (expected ${tc.expectSubject})`);
  }
  if (tc.expectFact && !res.facts?.facts?.has(tc.expectFact)) {
    errors.push(`missing fact=${tc.expectFact}`);
  }
  if (tc.forbidFact && res.facts?.facts?.has(tc.forbidFact)) {
    errors.push(`forbidden fact=${tc.forbidFact}`);
  }

  const allBatches = collectAllBatches(engine, res, prefs);
  const allOptions = allBatches.flat();
  if (tc.forbidIds) {
    for (const o of allOptions) {
      if (tc.forbidIds.includes(o.id)) {
        errors.push(`forbidden candidate id=${o.id} appeared`);
      }
    }
  }
  if (tc.forbidRe) {
    for (const o of allOptions) {
      const txt = `${o.primary || ''} ${o.secondary || ''}`;
      if (tc.forbidRe.test(txt)) {
        errors.push(`forbidden text in ${o.id}: "${txt.slice(0, 60)}"`);
      }
    }
  }
  if (tc.requireReInBatch1 && allBatches[0]) {
    const combined = allBatches[0].map(o => `${o.primary || ''} ${o.secondary || ''}`).join(' | ');
    if (!tc.requireReInBatch1.test(combined)) {
      errors.push(`batch1 missing expected meaning ${tc.requireReInBatch1}: "${combined.slice(0, 100)}"`);
    }
  }

  return {
    input: tc.input,
    pass: errors.length === 0,
    errors,
    topic: res.topic?.id,
    batch1: (allBatches[0] || []).map(o => o.id)
  };
}

function main() {
  const bundle = loadBundle();
  const engine = LM.createEngine(bundle);
  const prefs = { stage: 2, personality: 'balanced', goal: 'auto' };

  // 12 core independent-test inputs
  const core12 = [
    {
      input: '我明天不上夜班。',
      expectTopic: 'fine',
      expectEventState: 'planned',
      expectRelativeTime: 'tomorrow',
      expectFact: 'no_night_shift',
      forbidFact: 'day_off',
      forbidRe: /今天休息|什么都不干|翻身|深度节能|硬撑到天亮|凌晨两点|正在上夜班|白班夜班来回切换/i,
      requireReInBatch1: /不用.*夜班|少熬一个夜班|nggak.*shift malam/i
    },
    {
      input: '我今晚不用上夜班。',
      expectTopic: 'fine',
      expectRelativeTime: 'today',
      expectFact: 'no_night_shift',
      forbidFact: 'day_off',
      forbidRe: /今天休息|什么都不干|翻身|深度节能|硬撑到天亮|凌晨两点|正在上夜班/i,
      requireReInBatch1: /不用.*夜班|少熬一个夜班|nggak.*shift malam/i
    },
    {
      input: '明天我上白班，不上夜班。',
      expectTopic: 'busy',
      expectEventState: 'planned',
      expectRelativeTime: 'tomorrow',
      expectFact: 'day_shift',
      forbidFact: 'day_off',
      forbidRe: /今天休息|翻身|深度节能|硬撑到天亮|凌晨两点/i,
      requireReInBatch1: /白班|shift pagi/i
    },
    {
      input: '我明天要上夜班。',
      expectTopic: 'night_shift_work',
      expectEventState: 'planned',
      expectRelativeTime: 'tomorrow',
      forbidIds: ['chat-629', 'chat-631', 'chat-640', 'chat-192', 'chat-627'],
      forbidRe: /凌晨两点|白班夜班来回切换|换完班|今晚夜班辛苦/i,
      requireReInBatch1: /明天.*夜班|besok.*shift malam/i
    },
    {
      input: '我还没下班。',
      expectTopic: 'busy',
      expectFact: 'not_offwork',
      forbidFact: 'overtime',
      forbidIds: ['chat-578', 'rep-overtime-01'],
      forbidRe: /加班|\blembur\b|改稿|\brevisi\b|终于下班|刚下班/i,
      requireReInBatch1: /还没下班|还没忙完|工作模式|belum pulang/i
    },
    {
      input: 'Aku belum pulang kerja.',
      expectTopic: 'busy',
      expectFact: 'not_offwork',
      forbidFact: 'overtime',
      forbidIds: ['chat-578', 'rep-overtime-01'],
      forbidRe: /加班|\blembur\b|改稿|\brevisi\b|终于下班|刚下班/i,
      requireReInBatch1: /belum pulang|还没下班|还没忙完/i
    },
    {
      input: 'Aku nggak mau tidur dulu.',
      expectTopic: 'fine',
      expectFact: 'not_sleep_yet',
      forbidIds: ['chat-456', 'chat-458', 'chat-459', 'chat-465', 'chat-472', 'rep-bed-nat2', 'rep-bed-nat3'],
      forbidRe: /晚安|快去睡|赶紧睡个好觉|安心睡个好觉|selamat tidur|tidur nyenyak/i,
      requireReInBatch1: /不急着睡|不想睡|睡觉计划暂时推迟|belum mau tidur/i
    },
    {
      input: 'Aku belum sarapan.',
      expectTopic: 'hungry',
      expectFact: 'breakfast',
      forbidIds: ['chat-342', 'chat-654'],
      forbidRe: /晚饭|晚餐|makan malam|Indomie|深夜/i,
      requireReInBatch1: /早饭|sarapan/i
    },
    {
      input: 'Aku kangen ibuku.',
      expectTopic: 'homesick',
      expectSubject: 'mother',
      expectFact: 'missing_mom',
      forbidIds: ['chat-681', 'rep-homesick-01', 'chat-237'],
      forbidRe: /一个人在外面|sendirian di luar|爸爸|\bayah\b|\bpapa\b/i,
      requireReInBatch1: /妈妈|\bibu\b/i
    },
    {
      input: 'Aku kangen ayah.',
      expectTopic: 'homesick',
      expectSubject: 'father',
      expectFact: 'missing_dad',
      forbidIds: ['chat-681', 'rep-homesick-01', 'chat-237'],
      forbidRe: /一个人在外面|sendirian di luar|妈妈|\bibu\b|\bmama\b/i,
      requireReInBatch1: /爸爸|\bayah\b/i
    },
    {
      input: '我还没到家。',
      expectTopic: 'otw',
      expectFact: 'not_home',
      forbidIds: ['chat-780', 'chat-108'],
      forbidRe: /骑车|头盔|\bmotor\b|\bhelm\b|已经到家|平安到家就好/i
    },
    {
      input: '终于周五啦明天放假。',
      expectTopic: 'friday_vibes',
      expectFact: 'friday_tomorrow_off',
      forbidRe: /今天休息太舒服|翻身|深度节能/i
    }
  ];

  // 48 additional natural bilingual expressions (time, negation, shift, meal, missing, factual guards)
  const extra48 = [
    // No night shift variations (8)
    { input: '明晚不用上夜班了', expectTopic: 'fine', expectFact: 'no_night_shift', forbidFact: 'day_off', forbidRe: /今天休息|硬撑到天亮/i },
    { input: '这周五不上夜班', expectTopic: 'fine', expectFact: 'no_night_shift', forbidFact: 'day_off', forbidRe: /今天休息|硬撑到天亮/i },
    { input: '今晚取消夜班', expectTopic: 'fine', expectFact: 'no_night_shift', forbidFact: 'day_off', forbidRe: /今天休息|硬撑到天亮/i },
    { input: '我今天没夜班', expectTopic: 'fine', expectFact: 'no_night_shift', forbidFact: 'day_off', forbidRe: /今天休息|硬撑到天亮/i },
    { input: 'Besok malam nggak ada shift malam', expectTopic: 'fine', expectFact: 'no_night_shift', forbidFact: 'day_off', forbidRe: /rebahan seharian|tahan sampai pagi/i },
    { input: 'Malam ini bebas shift malam', expectTopic: 'fine', expectFact: 'no_night_shift', forbidFact: 'day_off', forbidRe: /rebahan seharian|tahan sampai pagi/i },
    { input: 'Shift malam besok dibatalkan', expectTopic: 'fine', expectFact: 'no_night_shift', forbidFact: 'day_off', forbidRe: /rebahan seharian|tahan sampai pagi/i },
    { input: 'Hari ini aku nggak masuk shift malam', expectTopic: 'fine', expectFact: 'no_night_shift', forbidFact: 'day_off', forbidRe: /rebahan seharian|tahan sampai pagi/i },

    // Day shift vs night shift planned (6)
    { input: '明天我上早班，不上夜班', expectTopic: 'busy', expectFact: 'day_shift', forbidRe: /翻身|深度节能|凌晨两点/i },
    { input: 'Besok aku shift pagi, bukan shift malam', expectTopic: 'busy', expectFact: 'day_shift', forbidRe: /rebahan seharian|jam 2 pagi/i },
    { input: '明天晚上要上夜班了', expectTopic: 'night_shift_work', expectEventState: 'planned', forbidIds: ['chat-629', 'chat-631', 'chat-640'] },
    { input: 'Besok aku ada shift malam', expectTopic: 'night_shift_work', expectEventState: 'planned', forbidIds: ['chat-629', 'chat-631', 'chat-640'] },
    { input: '这周白班夜班倒班好累', expectTopic: 'night_shift_work', expectFact: 'shift_rotation' },
    { input: 'Capek banget ganti shift pagi ke malam', expectTopic: 'night_shift_work', expectFact: 'shift_rotation' },

    // Not off work yet vs explicit overtime / revisions (8)
    { input: '我还在公司还没下班', expectTopic: 'busy', forbidIds: ['chat-578', 'rep-overtime-01'], forbidRe: /改稿|\brevisi\b|加班|\blembur\b/i },
    { input: '都快八点了还没下班呢', expectTopic: 'busy', forbidIds: ['chat-578', 'rep-overtime-01'], forbidRe: /改稿|\brevisi\b|加班|\blembur\b/i },
    { input: 'Sekarang aku belum pulang kerja nih', expectTopic: 'busy', forbidIds: ['chat-578', 'rep-overtime-01'], forbidRe: /改稿|\brevisi\b|加班|\blembur\b/i },
    { input: 'Kerjaan belum selesai jadi belum pulang kerja', expectTopic: 'busy', forbidIds: ['chat-578', 'rep-overtime-01'], forbidRe: /改稿|\brevisi\b|加班|\blembur\b/i },
    { input: '今晚公司要求加班', expectTopic: 'overtime', expectFact: 'overtime', forbidIds: ['chat-578'] },
    { input: 'Malam ini aku harus lembur', expectTopic: 'overtime', expectFact: 'overtime', forbidIds: ['chat-578'] },
    { input: '今晚加班反复改了五版稿子', expectTopic: 'overtime', expectFact: 'revisions' },
    { input: 'Lembur terus karena revisi terus dari tadi', expectTopic: 'overtime', expectFact: 'revisions' },

    // Not sleeping yet (6)
    { input: '我先不睡了', expectTopic: 'fine', expectFact: 'not_sleep_yet', forbidRe: /晚安|快去睡|安心睡个好觉/i },
    { input: '现在还不想睡呢', expectTopic: 'fine', expectFact: 'not_sleep_yet', forbidRe: /晚安|快去睡|安心睡个好觉/i },
    { input: '今晚我打算晚点睡', expectTopic: 'fine', expectFact: 'not_sleep_yet', forbidRe: /晚安|快去睡|安心睡个好觉/i },
    { input: 'Aku belum mau tidur nih', expectTopic: 'fine', expectFact: 'not_sleep_yet', forbidRe: /晚安|selamat tidur|tidur nyenyak/i },
    { input: 'Malam ini nggak tidur dulu deh', expectTopic: 'fine', expectFact: 'not_sleep_yet', forbidRe: /晚安|selamat tidur|tidur nyenyak/i },
    { input: 'Aku masih nggak mau tidur sekarang', expectTopic: 'fine', expectFact: 'not_sleep_yet', forbidRe: /晚安|selamat tidur|tidur nyenyak/i },

    // Breakfast vs dinner / supper (6)
    { input: '我还没吃早饭呢', expectTopic: 'hungry', expectFact: 'breakfast', forbidIds: ['chat-342', 'chat-654'] },
    { input: '早上没吃早餐好饿', expectTopic: 'hungry', expectFact: 'breakfast', forbidIds: ['chat-342', 'chat-654'] },
    { input: 'Pagi ini aku belum sarapan nih', expectTopic: 'hungry', expectFact: 'breakfast', forbidIds: ['chat-342', 'chat-654'] },
    { input: 'Aku belum makan pagi hari ini', expectTopic: 'hungry', expectFact: 'breakfast', forbidIds: ['chat-342', 'chat-654'] },
    { input: '早饭还没吃呢你吃了吗', expectFact: 'breakfast', forbidIds: ['chat-342', 'chat-654'] },
    { input: '你吃早饭了吗？', expectTopic: 'ask_you_eat', forbidIds: ['chat-342', 'chat-654'] },

    // Missing mom / dad / long distance (6)
    { input: '今天突然很想妈妈', expectTopic: 'homesick', expectFact: 'missing_mom', forbidIds: ['chat-681', 'rep-homesick-01'], forbidRe: /爸爸|\bayah\b|一个人在外面/i },
    { input: '我好想我爸啊', expectTopic: 'homesick', expectFact: 'missing_dad', forbidIds: ['chat-681', 'rep-homesick-01'], forbidRe: /妈妈|\bibu\b|一个人在外面/i },
    { input: 'Kangen banget sama mama hari ini', expectTopic: 'homesick', expectFact: 'missing_mom', forbidIds: ['chat-681', 'rep-homesick-01'], forbidRe: /爸爸|\bayah\b|一个人在外面/i },
    { input: 'Hari ini tiba-tiba kangen papa', expectTopic: 'homesick', expectFact: 'missing_dad', forbidIds: ['chat-681', 'rep-homesick-01'], forbidRe: /妈妈|\bibu\b|一个人在外面/i },
    { input: '异地一个人在外面好想家', expectTopic: 'homesick', expectFact: 'long_distance' },
    { input: 'Jauh dari rumah jadi kangen keluarga banget', expectTopic: 'homesick', expectFact: 'long_distance' },

    // Not home / motorcycle factual guard (4)
    { input: '现在还没到家在路上', expectTopic: 'otw', expectFact: 'not_home', forbidIds: ['chat-780'], forbidRe: /骑车|头盔|\bmotor\b|\bhelm\b/i },
    { input: 'Aku belum sampai rumah nih masih di jalan', expectTopic: 'otw', expectFact: 'not_home', forbidIds: ['chat-780'], forbidRe: /骑车|头盔|\bmotor\b|\bhelm\b/i },
    { input: '我骑摩托车回家还没到家', expectTopic: 'otw', expectFact: 'motorcycle' },
    { input: 'Lagi naik motor pulang belum sampai rumah', expectTopic: 'otw', expectFact: 'motorcycle' },

    // Friday / tomorrow holiday (4)
    { input: '终于星期五啦，明天放假', expectTopic: 'friday_vibes', expectFact: 'friday_tomorrow_off' },
    { input: 'Akhirnya Jumat juga, besok libur!', expectTopic: 'friday_vibes', expectFact: 'friday_tomorrow_off' },
    { input: '今天周五了明天不用上班放假啦', expectTopic: 'friday_vibes', expectFact: 'friday_tomorrow_off' },
    { input: 'Seneng banget udah Jumat besok libur kerja', expectTopic: 'friday_vibes', expectFact: 'friday_tomorrow_off' }
  ];

  const allCases = [...core12, ...extra48];
  const results = allCases.map(tc => checkCase(engine, prefs, tc));
  const fails = results.filter(r => !r.pass);

  // Check feedback refresh omissions in js/app.js
  const appJs = fs.readFileSync(path.join(ROOT, 'js/app.js'), 'utf8');
  const feedbackErrors = [];
  for (const mode of ['reply-more', 'opener-more', 'polish-more']) {
    const idx = appJs.indexOf(`btn.id === '${mode}'`);
    if (idx < 0) {
      feedbackErrors.push(`Missing handler for ${mode}`);
      continue;
    }
    const block = appJs.slice(idx, idx + 700);
    if (!block.includes('recordRefresh(')) feedbackErrors.push(`${mode} missing recordRefresh`);
    if (!block.includes('getRotationState()')) feedbackErrors.push(`${mode} missing getRotationState`);
    if (!block.includes('recordShown(')) feedbackErrors.push(`${mode} missing recordShown`);
  }

  console.log(`V2.3.2 Tests: ${results.length - fails.length}/${results.length} passed (core: ${core12.length}, extra: ${extra48.length})`);
  console.log(`Feedback refresh checks: ${3 - feedbackErrors.length}/3 modes complete (omissions: ${feedbackErrors.length})`);

  if (fails.length) {
    console.log('\n=== FAILURES ===');
    for (const f of fails) {
      console.log(`- ${f.input} [topic=${f.topic}, batch1=${f.batch1.join(',')}] => ${f.errors.join('; ')}`);
    }
  }
  if (feedbackErrors.length) {
    console.log('\n=== FEEDBACK ERRORS ===');
    for (const e of feedbackErrors) console.log(`- ${e}`);
  }

  if (fails.length || feedbackErrors.length) {
    process.exit(1);
  }
}

main();
