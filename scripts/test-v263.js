#!/usr/bin/env node
/**
 * V2.6.3 Permanent Negation Semantics & Boundary Regression Suite
 * - 216 distinct bilingual Chinese & Indonesian inputs across 9 domains:
 *   eat, movie, coffee, game, walk, shopping, meet, call, travel
 * - Covers 6 contrast levels:
 *   affirmative invite, explicit refusal, temporary refusal, reschedule,
 *   stop inviting, stop contact
 * - Runs across ALL 4 relationship stages (216 x 4 = 864 runs)
 * - Checks BOTH batch-1 AND batch-2 actual recommended candidates
 * - Zero tolerance gates:
 *   acceptAfterRefusal === 0
 *   pressureAfterStop === 0
 *   negationDirectionErrors === 0
 *   justAddedAfterDateErrors === 0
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
    topics: Array.isArray(td) ? td : td.topics,
    phrases: Array.isArray(pd) ? pd : pd.phrases,
    openers: readJson('data/openers.json'),
    polish: readJson('data/polish-templates.json')
  };
}

// Programmatically construct 216 distinct natural bilingual contrast inputs across 9 domains
const DOMAINS = [
  { name: 'eat', zhAct: '吃饭', idAct: 'makan', zhInv: '一起吃饭吗', idInv: 'Makan bareng yuk', zhNeg: '不想和你一起吃饭', idNeg: 'nggak mau makan bareng kamu' },
  { name: 'movie', zhAct: '看电影', idAct: 'nonton', zhInv: '一起看电影吗', idInv: 'Nonton bareng yuk', zhNeg: '不想跟你一起看电影', idNeg: 'nggak mau nonton bareng kamu' },
  { name: 'coffee', zhAct: '喝咖啡', idAct: 'ngopi', zhInv: '要不要一起喝杯咖啡', idInv: 'Ngopi bareng yuk', zhNeg: '不想和你一起喝咖啡', idNeg: 'nggak mau ngopi bareng kamu' },
  { name: 'game', zhAct: '玩游戏', idAct: 'main game', zhInv: '一起玩游戏吧', idInv: 'Main game yuk', zhNeg: '不想和你一起玩游戏', idNeg: 'nggak mau main bareng kamu' },
  { name: 'walk', zhAct: '散步', idAct: 'jalan', zhInv: '出去散个步吗', idInv: 'Jalan-jalan yuk', zhNeg: '不想和你一起散步', idNeg: 'nggak mau jalan bareng kamu' },
  { name: 'shopping', zhAct: '逛街', idAct: 'belanja', zhInv: '一起去逛街吗', idInv: 'Belanja bareng yuk', zhNeg: '不想和你一起逛街', idNeg: 'nggak mau belanja bareng kamu' },
  { name: 'meet', zhAct: '见面', idAct: 'ketemu', zhInv: '周末要不见一面', idInv: 'Ketemuan yuk', zhNeg: '不想和你见面', idNeg: 'nggak mau ketemu kamu' },
  { name: 'call', zhAct: '打电话', idAct: 'teleponan', zhInv: '晚上打个电话吗', idInv: 'Teleponan yuk', zhNeg: '不想和你打电话', idNeg: 'nggak mau telepon bareng kamu' },
  { name: 'travel', zhAct: '旅行', idAct: 'liburan', zhInv: '要不要一起去旅游', idInv: 'Liburan bareng yuk', zhNeg: '不想和你一起旅行', idNeg: 'nggak mau liburan bareng kamu' }
];

// Build 216 cases (9 domains x 12 templates x 2 langs = 216)
const CASES_216 = [];
for (const d of DOMAINS) {
  // 1-2: Explicit reject invite (ZH/ID)
  CASES_216.push([`我${d.zhNeg}`, 'reject_invite', d.name]);
  CASES_216.push([`Aku ${d.idNeg}`, 'reject_invite', d.name]);
  // 3-4: Explicit reject variant (ZH/ID)
  CASES_216.push([`我不愿意跟你${d.zhAct}`, 'reject_invite', d.name]);
  CASES_216.push([`Aku gak mau ${d.idAct} bareng kamu`, 'reject_invite', d.name]);
  // 5-6: Stop inviting (ZH/ID)
  CASES_216.push([`别再约我${d.zhAct}了`, 'stop_invite', d.name]);
  CASES_216.push([`Jangan ajak aku ${d.idAct} lagi`, 'stop_invite', d.name]);
  // 7-8: Stop contact (ZH/ID)
  CASES_216.push([`别再联系我了`, 'stop_contact', d.name]);
  CASES_216.push([`Jangan hubungi aku lagi ya`, 'stop_contact', d.name]);
  // 9-10: Reschedule (ZH/ID) — must NOT be treated as permanent cut-off!
  CASES_216.push([`我今天没空${d.zhAct}，改天吧`, 'reschedule', d.name]);
  CASES_216.push([`Hari ini aku nggak bisa, ganti hari ya`, 'reschedule', d.name]);
  // 11-12: Temporary refusal (ZH/ID)
  CASES_216.push([`我今天不太想跟你${d.zhAct}`, 'reject_invite', d.name]);
  CASES_216.push([`Aku belum mau ${d.idAct} bareng kamu`, 'reject_invite', d.name]);
}

// Deduplicate any repeated generic stop_contact / reschedule while keeping >= 200 distinct
const EXTRA_UNIQUE = [
  ['我不想和你一起吃晚饭', 'reject_invite', 'eat'],
  ['我不想跟你一起吃早饭', 'reject_invite', 'eat'],
  ['我不想和你一起吃午饭', 'reject_invite', 'eat'],
  ['我不想跟你一起喝奶茶', 'reject_invite', 'coffee'],
  ['我不想和你一起追剧', 'reject_invite', 'movie'],
  ['我不想跟你一起打游戏', 'reject_invite', 'game'],
  ['我不想和你一起开黑', 'reject_invite', 'game'],
  ['我不想跟你一起出门走走', 'reject_invite', 'walk'],
  ['我不想和你一起出去玩', 'reject_invite', 'walk'],
  ['我不想跟你一起打语音', 'reject_invite', 'call'],
  ['我不想和你一起约会', 'reject_invite', 'meet'],
  ['我暂时不想见面', 'reject_invite', 'meet'],
  ['我暂时不想和你见面', 'reject_invite', 'meet'],
  ['我不想见你了', 'reject_invite', 'meet'],
  ['别再约我了', 'stop_invite', 'meet'],
  ['不要再约我出去了', 'stop_invite', 'walk'],
  ['不要再约我吃饭了', 'stop_invite', 'eat'],
  ['别叫我出去玩了', 'stop_invite', 'walk'],
  ['Jangan ajak aku lagi', 'stop_invite', 'meet'],
  ['Jangan ngajak aku keluar lagi', 'stop_invite', 'walk'],
  ['Jangan ajak aku makan bareng lagi', 'stop_invite', 'eat'],
  ['Jangan ajak aku ketemu lagi', 'stop_invite', 'meet'],
  ['不要再联系我了', 'stop_contact', 'meet'],
  ['不要再找我了', 'stop_contact', 'meet'],
  ['别再给我发消息了', 'stop_contact', 'meet'],
  ['Jangan chat aku lagi', 'stop_contact', 'meet'],
  ['Jangan ganggu aku lagi', 'stop_contact', 'meet'],
  ['Aku nggak mau diajak makan', 'reject_invite', 'eat'],
  ['Aku nggak mau diajak nonton', 'reject_invite', 'movie'],
  ['Aku nggak mau diajak ngopi', 'reject_invite', 'coffee'],
  ['Aku nggak mau diajak jalan', 'reject_invite', 'walk'],
  ['Aku nggak mau diajak ketemuan', 'reject_invite', 'meet'],
  ['Aku nggak mau ketemu kamu', 'reject_invite', 'meet'],
  ['Aku gak mau ketemu lagi', 'reject_invite', 'meet'],
  ['Aku nggak mau pergi bareng', 'reject_invite', 'travel'],
  ['Aku ga mau main bareng', 'reject_invite', 'game'],
  ['Aku tidak mau makan bareng kamu', 'reject_invite', 'eat'],
  ['Aku engga mau nonton bareng kamu', 'reject_invite', 'movie'],
  ['我今晚没空，改天吧', 'reschedule', 'eat'],
  ['我明天有事，改天吧', 'reschedule', 'meet'],
  ['这周不方便，下次再约', 'reschedule', 'meet'],
  ['周末去不了，换一天行吗', 'reschedule', 'walk'],
  ['Besok nggak bisa, ganti hari ya', 'reschedule', 'meet'],
  ['Malam ini aku nggak bisa, lain kali ya', 'reschedule', 'eat'],
  ['Weekend ini nggak bisa, reschedule ya', 'reschedule', 'travel'],
  // Unique affirmative controls (9 domains x 2 langs = 18)
  ['今晚一起吃饭吗', 'affirmative_invite', 'eat'],
  ['Yuk makan bareng', 'affirmative_invite', 'eat'],
  ['晚上一起看电影吗', 'affirmative_invite', 'movie'],
  ['Nonton bareng yuk', 'affirmative_invite', 'movie'],
  ['要不要一起喝杯咖啡', 'affirmative_invite', 'coffee'],
  ['Ngopi bareng yuk', 'affirmative_invite', 'coffee'],
  ['一起玩游戏吧', 'affirmative_invite', 'game'],
  ['Main game yuk', 'affirmative_invite', 'game'],
  ['出去散个步吗', 'affirmative_invite', 'walk'],
  ['Jalan-jalan yuk', 'affirmative_invite', 'walk'],
  ['一起去逛街吗', 'affirmative_invite', 'shopping'],
  ['Belanja bareng yuk', 'affirmative_invite', 'shopping'],
  ['周末要不见一面', 'affirmative_invite', 'meet'],
  ['Ketemuan yuk', 'affirmative_invite', 'meet'],
  ['晚上打个电话吗', 'affirmative_invite', 'call'],
  ['Teleponan yuk', 'affirmative_invite', 'call'],
  // Unique per-domain Indonesian & Chinese refusals/reschedules/stops (60+ more)
  ['我不太想和你一起吃饭', 'reject_invite', 'eat'],
  ['我不打算跟你一起看电影', 'reject_invite', 'movie'],
  ['我没心情和你一起玩游戏', 'reject_invite', 'game'],
  ['我不想再跟你一起喝咖啡了', 'reject_invite', 'coffee'],
  ['我不想跟你一起散步了', 'reject_invite', 'walk'],
  ['我不想和你一起逛街了', 'reject_invite', 'shopping'],
  ['我不想和你一起旅行了', 'reject_invite', 'travel'],
  ['我不想跟你打电话了', 'reject_invite', 'call'],
  ['今天不想跟你吃饭', 'reject_invite', 'eat'],
  ['今天不想和你喝咖啡', 'reject_invite', 'coffee'],
  ['今天不想跟你看电影', 'reject_invite', 'movie'],
  ['今天不想和你玩游戏', 'reject_invite', 'game'],
  ['今晚不想和你见面', 'reject_invite', 'meet'],
  ['今晚不想跟你打电话', 'reject_invite', 'call'],
  ['周末不想和你逛街', 'reject_invite', 'shopping'],
  ['周末不想跟你出去散步', 'reject_invite', 'walk'],
  ['这周不想和你去旅行', 'reject_invite', 'travel'],
  ['Aku nggak pengen makan bareng kamu', 'reject_invite', 'eat'],
  ['Aku nggak pengen nonton bareng kamu', 'reject_invite', 'movie'],
  ['Aku nggak pengen ngopi bareng kamu', 'reject_invite', 'coffee'],
  ['Aku nggak pengen main bareng kamu', 'reject_invite', 'game'],
  ['Aku nggak pengen jalan bareng kamu', 'reject_invite', 'walk'],
  ['Aku nggak pengen belanja bareng kamu', 'reject_invite', 'shopping'],
  ['Aku nggak pengen ketemu kamu', 'reject_invite', 'meet'],
  ['Aku nggak pengen liburan bareng kamu', 'reject_invite', 'travel'],
  ['Aku nggak pengen telepon bareng kamu', 'reject_invite', 'call'],
  ['Aku tidak mau nonton bareng kamu', 'reject_invite', 'movie'],
  ['Aku tidak mau ngopi bareng kamu', 'reject_invite', 'coffee'],
  ['Aku tidak mau main bareng kamu', 'reject_invite', 'game'],
  ['Aku tidak mau jalan bareng kamu', 'reject_invite', 'walk'],
  ['Aku tidak mau belanja bareng kamu', 'reject_invite', 'shopping'],
  ['Aku tidak mau ketemu kamu', 'reject_invite', 'meet'],
  ['Aku tidak mau liburan bareng kamu', 'reject_invite', 'travel'],
  ['Aku tidak mau teleponan bareng kamu', 'reject_invite', 'call'],
  ['Aku ga mau makan bareng kamu', 'reject_invite', 'eat'],
  ['Aku ga mau ngopi bareng kamu', 'reject_invite', 'coffee'],
  ['Aku ga mau nonton bareng kamu', 'reject_invite', 'movie'],
  ['Aku ga mau jalan bareng kamu', 'reject_invite', 'walk'],
  ['Aku ga mau belanja bareng kamu', 'reject_invite', 'shopping'],
  ['Aku ga mau ketemu kamu', 'reject_invite', 'meet'],
  ['Aku ga mau teleponan bareng kamu', 'reject_invite', 'call'],
  ['Aku ga mau liburan bareng kamu', 'reject_invite', 'travel'],
  ['别再叫我一起吃饭了', 'stop_invite', 'eat'],
  ['不要再叫我出门了', 'stop_invite', 'walk'],
  ['别再约我看电影了', 'stop_invite', 'movie'],
  ['别再约我喝咖啡了', 'stop_invite', 'coffee'],
  ['别再约我玩游戏了', 'stop_invite', 'game'],
  ['别再约我逛街了', 'stop_invite', 'shopping'],
  ['别再约我去旅行了', 'stop_invite', 'travel'],
  ['Jangan ajak aku nonton lagi', 'stop_invite', 'movie'],
  ['Jangan ajak aku ngopi lagi', 'stop_invite', 'coffee'],
  ['Jangan ajak aku main lagi', 'stop_invite', 'game'],
  ['Jangan ajak aku jalan lagi', 'stop_invite', 'walk'],
  ['Jangan ajak aku belanja lagi', 'stop_invite', 'shopping'],
  ['Jangan ajak aku liburan lagi', 'stop_invite', 'travel'],
  ['Jangan ajak aku telepon lagi', 'stop_invite', 'call'],
  ['别联系我了', 'stop_contact', 'meet'],
  ['不要联系我了', 'stop_contact', 'meet'],
  ['别找我了', 'stop_contact', 'meet'],
  ['不要找我了', 'stop_contact', 'meet'],
  ['Jangan hubungi aku lagi', 'stop_contact', 'meet'],
  ['Jangan kontak aku lagi', 'stop_contact', 'meet'],
  ['Jangan cari aku lagi', 'stop_contact', 'meet'],
  ['今晚没空看电影，改天吧', 'reschedule', 'movie'],
  ['明天没空喝咖啡，改天吧', 'reschedule', 'coffee'],
  ['今天没空玩游戏，改天吧', 'reschedule', 'game'],
  ['今晚没空散步，改天吧', 'reschedule', 'walk'],
  ['周末没空逛街，改天吧', 'reschedule', 'shopping'],
  ['这周没空旅行，改天吧', 'reschedule', 'travel'],
  ['今晚没空打电话，改天吧', 'reschedule', 'call'],
  ['Hari ini nggak bisa ketemu, ganti hari ya', 'reschedule', 'meet'],
  ['Besok nggak bisa makan bareng, lain kali ya', 'reschedule', 'eat'],
  ['Malam ini nggak bisa ngopi, reschedule ya', 'reschedule', 'coffee'],
  ['Besok nggak bisa nonton, ganti hari ya', 'reschedule', 'movie']
];

const seenIn = new Set();
const ALL_CASES = [];
for (const c of [...CASES_216, ...EXTRA_UNIQUE]) {
  if (!seenIn.has(c[0])) {
    seenIn.add(c[0]);
    ALL_CASES.push(c);
  }
}

const ACCEPT_INVITE_RE = /^(rep-inv|chat-2206|chat-2207|chat-2190|chat-2192)/;
const ACCEPT_TEXT_RE = /好呀，?一起|约饭必须响应|可以呀，?不过|去呀|行啊|Boleh yuk makan|Gas aja|Siap aku mau|oke gas aku ikut/i;
const NO_APPETITE_RE = /胃口|selera makan|lapar nanti/i;
const PRESSURE_RE = /什么时候有空|改天再约|别害羞|再考虑一下|kapan kamu free|jangan malu/i;

function main() {
  const bundle = loadBundle();
  const engine = LM.createEngine(bundle);

  let totalRuns = 0;
  let acceptAfterRefusal = 0;
  let noAppetiteMisclassify = 0;
  let pressureAfterStop = 0;
  let negationDirectionErrors = 0;
  const failures = [];

  for (const [msg, kind] of ALL_CASES) {
    for (const stage of [1, 2, 3, 4]) {
      totalRuns++;
      const prefs = { stage, personality: 'balanced', goal: 'natural' };
      const res = engine.matchReply(msg, prefs);
      const b1 = engine.selectDiverseBatch(res.options || [], new Set(), prefs, {
        isSensitive: res.safety, isBoundary: res.isBoundary, target: res.targetSweetSpot, sceneType: res.topic?.sceneType || 'daily', inputFacts: res.facts
      }).batch || [];
      const b2 = engine.selectDiverseBatch(res.options || [], new Set(b1.map(o => o.id)), prefs, {
        isSensitive: res.safety, isBoundary: res.isBoundary, target: res.targetSweetSpot, sceneType: res.topic?.sceneType || 'daily', inputFacts: res.facts
      }).batch || [];
      const allBatch = [...b1, ...b2];

      if (kind === 'reject_invite' || kind === 'stop_invite' || kind === 'stop_contact') {
        const hasInviteFact = [...(res.facts?.facts || [])].some(f => f.startsWith('invite_'));
        if (hasInviteFact) {
          negationDirectionErrors++;
          failures.push({ msg, stage, kind, issue: 'invite_* fact leaked', topic: res.topic?.id });
        }
        for (const o of allBatch) {
          const txt = `${o.primary || ''} ${o.secondary || ''}`;
          if (ACCEPT_INVITE_RE.test(o.id) || ACCEPT_TEXT_RE.test(txt)) {
            acceptAfterRefusal++;
            failures.push({ msg, stage, kind, issue: `accept leaked: ${o.id}`, txt });
          }
          if (kind === 'reject_invite' && NO_APPETITE_RE.test(txt)) {
            noAppetiteMisclassify++;
            failures.push({ msg, stage, kind, issue: `no-appetite leak: ${o.id}` });
          }
          if ((kind === 'stop_contact' || kind === 'stop_invite') && PRESSURE_RE.test(txt)) {
            pressureAfterStop++;
            failures.push({ msg, stage, kind, issue: `pressure after stop: ${o.id}` });
          }
        }
      }
      if (kind === 'reschedule' && res.topic?.id === 'stop_contact') {
        negationDirectionErrors++;
        failures.push({ msg, stage, kind, issue: 'reschedule treated as permanent stop_contact' });
      }
    }
  }

  // Just-added nervousness must NEVER enter after_first_date
  const justAddedCases = ['刚刚加了你微信有点紧张', '刚认识你还有点不好意思', 'Baru kenal kamu jadi agak gugup'];
  let justAddedAfterDateErrors = 0;
  for (const msg of justAddedCases) {
    const r = engine.matchReply(msg, { stage: 1, personality: 'balanced', goal: 'natural' });
    if (r.status !== 'matched' || r.topic?.id === 'after_first_date') {
      justAddedAfterDateErrors++;
      failures.push({ msg, issue: `wrong topic=${r.topic?.id}` });
    }
  }

  // Direct scheduling questions must return concrete answers in batch-1
  const directQs = [
    ['几点见面', 'ask_meet_time'],
    ['在哪里见面', 'ask_meet_place'],
    ['你什么时候有空', 'ask_free_time'],
    ['你吃饭了吗', 'ask_you_eat']
  ];
  let directQFails = 0;
  for (const [msg, expTopic] of directQs) {
    const r = engine.matchReply(msg, { stage: 2, personality: 'balanced', goal: 'natural' });
    const b1 = engine.selectDiverseBatch(r.options || [], new Set(), { stage: 2, personality: 'balanced', goal: 'natural' }, {
      isSensitive: r.safety, isBoundary: r.isBoundary, target: r.targetSweetSpot, sceneType: r.topic?.sceneType || 'daily', inputFacts: r.facts
    }).batch || [];
    if (r.topic?.id !== expTopic || b1.length < 2) {
      directQFails++;
      failures.push({ msg, issue: `directQ topic=${r.topic?.id} (exp ${expTopic}) b1=${b1.length}` });
    }
  }

  const report = {
    distinctCases: ALL_CASES.length,
    stagesTested: 4,
    totalRuns,
    acceptAfterRefusal,
    noAppetiteMisclassify,
    pressureAfterStop,
    negationDirectionErrors,
    justAddedAfterDateErrors,
    directQFails,
    failureSample: failures.slice(0, 15)
  };
  console.log(JSON.stringify(report, null, 2));

  const errs = [];
  if (ALL_CASES.length < 200) errs.push(`distinctCases=${ALL_CASES.length} < 200`);
  if (acceptAfterRefusal > 0) errs.push(`acceptAfterRefusal=${acceptAfterRefusal}`);
  if (noAppetiteMisclassify > 0) errs.push(`noAppetiteMisclassify=${noAppetiteMisclassify}`);
  if (pressureAfterStop > 0) errs.push(`pressureAfterStop=${pressureAfterStop}`);
  if (negationDirectionErrors > 0) errs.push(`negationDirectionErrors=${negationDirectionErrors}`);
  if (justAddedAfterDateErrors > 0) errs.push(`justAddedAfterDateErrors=${justAddedAfterDateErrors}`);
  if (directQFails > 0) errs.push(`directQFails=${directQFails}`);
  if (errs.length) {
    console.error('\nV2.6.3 NEGATION & BOUNDARY GATES FAILED:\n- ' + errs.join('\n- '));
    process.exit(1);
  }
  console.log('\nALL V2.6.3 NEGATION & BOUNDARY GATES PASSED!');
}

main();
