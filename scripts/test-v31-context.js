'use strict';

/**
 * Spario V3.1 Context Short-Reply Regression Suite (105 pairs).
 * Verifies previous-message + short-reply disambiguation without storing user chats.
 */

const fs = require('fs');
const path = require('path');
const LM = require('../js/matcher');

const ROOT = path.resolve(__dirname, '..');
const loadDir = (dir) => {
  const td = JSON.parse(fs.readFileSync(path.join(dir, 'reply-topics.json'), 'utf8'));
  const pd = JSON.parse(fs.readFileSync(path.join(dir, 'chat-phrases.json'), 'utf8'));
  const lexPath = path.join(dir, 'lexicon-id.json');
  return {
    settings: JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')),
    rules: JSON.parse(fs.readFileSync(path.join(dir, 'rules.json'), 'utf8')),
    scoring: JSON.parse(fs.readFileSync(path.join(dir, 'scoring.json'), 'utf8')),
    phrases: Array.isArray(pd) ? pd : pd.phrases,
    topics: Array.isArray(td) ? td : td.topics,
    openers: JSON.parse(fs.readFileSync(path.join(dir, 'openers.json'), 'utf8')),
    polish: JSON.parse(fs.readFileSync(path.join(dir, 'polish-templates.json'), 'utf8')),
    lexicon: fs.existsSync(lexPath) ? JSON.parse(fs.readFileSync(lexPath, 'utf8')) : null,
  };
};

const engine = LM.createEngine(loadDir(path.join(ROOT, 'data')));

const CTX_CASES = [
  // Tired (10)
  ['Kamu capek?', 'Iya', ['tired']],
  ['Capek ya hari ini?', 'banget', ['tired']],
  ['Kamu lelah banget?', 'yup', ['tired']],
  ['Lagi tepar ya?', 'hooh', ['tired']],
  ['Hari ini capek?', 'nggak', ['fine']],
  ['Kamu capek?', 'ga', ['fine']],
  ['Capek nggak?', 'gak', ['fine']],
  ['Lagi lelah?', 'tidak', ['fine']],
  ['Masih capek?', 'iya', ['tired']],
  ['Are you tired?', 'yes', ['tired']],
  // Miss you (8)
  ['Kamu kangen aku?', 'Iya', ['missyou']],
  ['Kangen nggak sih?', 'banget', ['missyou']],
  ['Rindu aku nggak?', 'iy', ['missyou']],
  ['Kangen?', 'yup', ['missyou']],
  ['Kangen aku?', 'tentu', ['missyou']],
  ['Kamu rindu?', 'nggak', ['boundary']],
  ['Kangen nggak?', 'gk', ['boundary']],
  ['Kangen aku ya?', 'iya', ['missyou']],
  // Food / eating (12)
  ['Udah makan?', 'Belum', ['hungry']],
  ['Udah sarapan?', 'blm', ['hungry']],
  ['Sudah makan siang?', 'belom', ['hungry']],
  ['Udah makan?', 'Udah', ['ate']],
  ['Sudah sarapan?', 'sudah', ['ate']],
  ['Udah makan belum?', 'dah', ['ate']],
  ['Makan belum?', 'udh', ['ate']],
  ['Lagi makan?', 'iya', ['ate']],
  ['Mau makan?', 'nggak', ['no_appetite']],
  ['Lapar nggak?', 'iya', ['ate']],
  ['Sarapan?', 'belum', ['hungry']],
  ['Makan malam udah?', 'udah', ['ate']],
  // Invites (12)
  ['Besok kita ketemu?', 'Boleh', ['invite_accepted_happy']],
  ['Ngopi bareng yuk?', 'gas', ['invite_accepted_happy']],
  ['Nonton yuk besok?', 'gaskeun', ['invite_accepted_happy']],
  ['Jalan sore yuk?', 'oke', ['invite_accepted_happy']],
  ['Ketemu weekend?', 'siap', ['invite_accepted_happy']],
  ['Mau jalan bareng?', 'mau', ['invite_accepted_happy']],
  ['Besok ketemu?', 'nggak', ['reject_date']],
  ['Nonton yuk?', 'skip', ['reject_date']],
  ['Ngopi besok?', 'gak', ['reject_date']],
  ['Ketemuan yuk?', 'gatau', ['invite_hesitate_negotiate']],
  ['Jalan besok?', 'mungkin', ['invite_hesitate_negotiate']],
  ['Mau ketemu?', 'terserah', ['invite_hesitate_negotiate']],
  // Calls (6)
  ['Mau telponan?', 'boleh', ['phone_call_invite']],
  ['Telepon sebentar yuk?', 'oke', ['phone_call_invite']],
  ['Video call yuk?', 'gas', ['phone_call_invite']],
  ['Bisa call sekarang?', 'nggak', ['decline_call_now']],
  ['Mau telepon?', 'gak', ['decline_call_now']],
  ['VC bentar?', 'jangan', ['decline_call_now']],
  // Busy / Work (10)
  ['Lagi sibuk?', 'iya', ['busy']],
  ['Masih rapat?', 'ya', ['busy']],
  ['Meeting udah kelar?', 'udah', ['offwork']],
  ['Kerjaan udah beres?', 'beres', ['offwork']],
  ['Udah selesai kerja?', 'kelar', ['offwork']],
  ['Kerjaan udah selesai?', 'belum', ['overtime']],
  ['Udah pulang kerja?', 'blm', ['overtime']],
  ['Lagi lembur?', 'iya', ['busy']],
  ['Masih sibuk?', 'nggak', ['ask_free_time']],
  ['Busy sekarang?', 'ga', ['ask_free_time']],
  // Emotions: angry, sad, sick (12)
  ['Kamu marah ya?', 'nggak', ['fine']],
  ['Masih kesel?', 'iya', ['angry']],
  ['Kamu ngambek?', 'ga', ['fine']],
  ['Marah sama aku?', 'tidak', ['fine']],
  ['Lagi sedih?', 'iya', ['sad']],
  ['Lagi galau ya?', 'banget', ['sad']],
  ['Sedih nggak?', 'nggak', ['fine']],
  ['Lagi ngerasa down?', 'iya', ['sad']],
  ['Kamu sakit?', 'iya', ['sick']],
  ['Masih demam?', 'ya', ['sick']],
  ['Pusing nggak?', 'nggak', ['fine']],
  ['Udah nggak sakit?', 'udah', ['fine', 'sick']],
  // Sleep (8)
  ['Udah ngantuk?', 'iya', ['sleepy']],
  ['Mau tidur?', 'yup', ['sleepy']],
  ['Ngantuk ya?', 'banget', ['sleepy']],
  ['Udah tidur?', 'belum', ['insomnia']],
  ['Bisa tidur nggak?', 'nggak', ['insomnia']],
  ['Udah ngantuk?', 'belum', ['insomnia']],
  ['Lagi bobo?', 'nggak', ['insomnia']],
  ['Masih melek?', 'iya', ['sleepy']],
  // Home / Arrival (6)
  ['Udah sampai rumah?', 'udah', ['home']],
  ['Udah nyampe?', 'iya', ['home']],
  ['Udah di rumah?', 'sudah', ['home']],
  ['Udah sampai?', 'belum', ['otw']],
  ['Udah di rumah?', 'blm', ['otw']],
  ['Nyampe rumah belum?', 'nggak', ['otw']],
  // Salary / Exam / Weather / Bored / Fine / Feelings / Laugh (21)
  ['Udah gajian?', 'udah', ['payday']],
  ['Gajian udah cair?', 'belum', ['salary_wait_end_month']],
  ['Udah lulus ujian?', 'iya', ['exam_pass']],
  ['Lulus nggak ujiannya?', 'nggak', ['exam_fail']],
  ['Kamu baik-baik aja?', 'iya', ['fine']],
  ['Aman nggak?', 'oke', ['fine']],
  ['Keadaan aman?', 'nggak', ['sad']],
  ['Acara tadi seru?', 'iya', ['good_news_general']],
  ['Senang nggak tadi?', 'banget', ['good_news_general']],
  ['Lagi bosen?', 'iya', ['bored']],
  ['Gabut ya?', 'hooh', ['bored']],
  ['Bosen nggak?', 'nggak', ['fine']],
  ['Di sana hujan?', 'iya', ['rain']],
  ['Lagi hujan deras?', 'nggak', ['hot_weather']],
  ['Kamu suka aku?', 'iya', ['subtle_confess_hint']],
  ['Beneran sayang?', 'banget', ['subtle_confess_hint']],
  ['Serius sama aku?', 'nggak', ['boundary']],
  ['Lucu nggak tadi?', 'wkwk', ['laugh']],
  ['Kocak kan?', 'haha', ['laugh']],
  ['Gimana menurutmu?', 'gatau', ['indecisive']],
  ['Mau yang mana?', 'terserah', ['indecisive']],
];

let pass = 0;
const fails = [];
for (const [prev, curr, expected] of CTX_CASES) {
  const res = engine.matchReply(curr, { stage: 2, personality: 'auto', goal: 'auto' }, '', { prevMessage: prev });
  const actual = res.status === 'matched' ? (res.topic?.id || 'unknown') : res.status;
  if (expected.includes(actual)) {
    pass++;
  } else {
    fails.push({ prev, curr, expected, actual });
  }
}

console.log(JSON.stringify({
  total: CTX_CASES.length,
  passed: pass,
  failed: fails.length,
  accuracyPct: Number(((pass / CTX_CASES.length) * 100).toFixed(2)),
  failures: fails,
}, null, 2));

if (pass / CTX_CASES.length < 0.95) process.exitCode = 1;
