'use strict';
/**
 * Deterministic multi-signal quality-tier auditor for ALL canonical phrases (S/A/B/C).
 * Evaluates naturalness, conciseness, specificity, preachiness/AI-tone, and safety.
 * Preserves ALL stable IDs and user history. Does NOT delete any phrase.
 */
const fs = require('fs');
const path = require('path');

const pdPath = path.join(__dirname, '..', 'data', 'chat-phrases.json');
const pd = JSON.parse(fs.readFileSync(pdPath, 'utf8'));

// Multi-signal linguistic checks (NOT just length!)
const aiStiffRe = /\b(tetaplah semangat|percayalah bahwa|segala sesuatu terjadi|jangan pernah menyerah|pada akhirnya semua|sebagai seseorang yang|kedengarannya hari ini berat sekali|aku mengerti perasaanmu sepenuhnya|di balik setiap kesulitan)\b/i;
const preachyRe = /\b(seharusnya kamu|kamu wajib harus|cobalah untuk selalu|jangan terlalu memikirkan|mulai sekarang kamu harus|kamu harus belajar menerima)\b/i;
const templateGenericRe = /^(semoga harimu lancar|semoga semuanya baik-baik saja|ikut senang dengarnya|jangan sedih ya|tetap semangat ya|aku di sini kok|hati-hati ya|selamat istirahat ya)\.?$/i;
const concreteDetailRe = /\b(bakso|kuah|sambal|kopi|teh|lembur|revisi|final|shift|macet|hujan|jendela|bos|kantor|laptop|deadline|gaji|dompet|helm|motor|ojol|kasur|selimut|bantal|alarm|mata|pundak|laper|perut|sahur|puasa|kucing|lagu|foto|galeri|rambut|baju|film|game|mabar|dokter|lab|kontrol|kangen|senyum|tawa|suara|notif|chat|layar)\b/i;
const contrastiveRe = /\b(tapi|malah|ternyata|bukan|padahal|ujungnya|kalau bisa|untung|minimal|kirain|pantes|jangan-jangan|mending|daripada)\b/i;

const counts = { S: 0, A: 0, B: 0, C: 0 };
const samples = { S: [], A: [], B: [], C: [] };

for (const p of pd.phrases) {
  const idText = String(p.text?.id || '').trim();
  const wc = idText.split(/\s+/).filter(Boolean).length;
  const num = /^chat-(\d+)$/.test(p.id) ? Number(p.id.slice(5)) : 0;

  let score = 0;
  const ct = p.contentType || 'reply';
  if (ct === 'noReply' || ct === 'advice') {
    p.qualityTier = 'A';
    counts.A++;
    continue;
  }

  // Penalties (AI tone, preachiness, generic filler, excessive verbosity)
  if (aiStiffRe.test(idText)) score -= 35;
  if (preachyRe.test(idText)) score -= 25;
  if (templateGenericRe.test(idText)) score -= 20;
  if (wc > 24) score -= 18;
  else if (wc > 19) score -= 8;
  if (wc < 3 && !/^(iy[ae]|gas|oke|sip|boleh|sama)/i.test(idText)) score -= 12;

  // Positive signals (curated native phrases, concrete detail, wit/contrast, optimal WhatsApp length)
  if (num >= 3692 && num <= 3798) score += 28; // audited V3.2 guard & V3.3 Indonesian-native set
  if (concreteDetailRe.test(idText)) score += 14;
  if (contrastiveRe.test(idText)) score += 10;
  if (wc >= 5 && wc <= 14) score += 12;
  else if (wc >= 3 && wc <= 17) score += 6;
  if ((p.surprise || 0) >= 60 && (p.clarity || 0) >= 85) score += 8;
  if ((p.qualityScore || 0) >= 90) score += 10;
  else if ((p.qualityScore || 0) >= 82) score += 4;
  else if ((p.qualityScore || 0) < 65) score -= 12;

  // Assign strict tier (no inflating ordinary lines to S!)
  let tier = 'B';
  if (score >= 42) tier = 'S';
  else if (score >= 16) tier = 'A';
  else if (score <= -15) tier = 'C';

  p.qualityTier = tier;
  counts[tier]++;
  if (samples[tier].length < 4) samples[tier].push({ id: p.id, wc, score, text: idText });
}

fs.writeFileSync(pdPath, JSON.stringify(pd) + '\n', 'utf8');
console.log('Total audited phrases:', pd.phrases.length);
console.log('Quality tier distribution:', JSON.stringify(counts));
console.log('Samples:', JSON.stringify(samples, null, 2));
