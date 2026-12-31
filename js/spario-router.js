// Spario Indonesian offline ML + compositional guard router. No DOM/network dependency. Zero CJK.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.createSparioRouter = factory;
})(globalThis, function createSparioRouter(model, topics) {
  'use strict';
  const byId = new Map((topics || []).map(t => [t.id, t]));
  const mp = Object.fromEntries(
    'ga:gak gk:gak ngga:gak nggak:gak enggak:gak tidak:gak blm:belum udh:udah sudah:udah km:kamu aq:aku ak:aku bgt:banget jgn:jangan tlp:telepon telpon:telepon lg:lagi rindu:kangen merindukan:kangen pesan:chat pekerjaan:kerja kerjaan:kerja sempet:sempat'
      .split(' ')
      .map(x => x.split(':'))
  );
  const stop = new Set('nih sih dong deh tuh banget bgt yah lah'.split(' '));
  const GUARD_PHRASE_ID = {
    family_checkup_pending: 'chat-3692',
    family_checkup_good: 'chat-3693',
    family_checkup_retest: 'chat-3694',
    hungry: 'chat-3695',
    reject_date: 'chat-3696',
    decline_call_now: 'chat-3697',
    space: 'chat-3698',
    boundary: 'chat-3699',
  };

  function words(s) {
    return (
      String(s || '')
        .toLowerCase()
        .replace(/([a-z])\1{2,}/g, '$1')
        .match(/[a-z0-9]+/g) || []
    )
      .filter(x => !stop.has(x))
      .map(x => mp[x] || x);
  }

  function rank(msg) {
    if (!model || !model.classes || !model.features) return [];
    const w = words(msg);
    const fs = [...w];
    for (let j = 0; j < w.length; j++) {
      if (j) fs.push('~' + w[j - 1] + '_' + w[j]);
      if (w[j].length >= 4) {
        const k = '^' + w[j] + '$';
        for (let i = 0; i < k.length - 2; i++) fs.push('#' + k.slice(i, i + 3));
      }
    }
    const counts = new Map();
    let sum = 0;
    const v = new Float64Array(model.classes.length);
    for (const k of fs) counts.set(k, (counts.get(k) || 0) + 1);
    for (const [k, c] of counts) {
      const a = model.features[k];
      if (!Array.isArray(a)) continue;
      const x = c * a[0];
      sum += x * x;
      for (let j = 1; j < a.length; j += 2) v[a[j]] += x * a[j + 1];
    }
    if (!sum) return [];
    const n = 100 * Math.sqrt(sum);
    return model.classes
      .map((id, i) => ({ id, score: v[i] / n + model.bias[i] }))
      .filter(x => byId.has(x.id))
      .sort((a, b) => b.score - a.score)
      .slice(0, 4);
  }

  function decide(msg, res, threshold = -0.25, gap = 0.14) {
    const m = words(msg).join(' ');
    const old = res.topic?.id;
    const layer = res.matchLayer;
    const hard = id => ({ id, kind: 'guard' });
    if (!m || /[\u3400-\u9fff]/.test(msg)) return { id: old, kind: 'original' };

    const isUnlikelyNeg = /\b(kecil kemungkinan|mustahil|gak mungkin|mana mungkin|sulit untuk)\b/.test(m);
    const contact = /\b(jangan|stop|berhenti|berhentilah|gak usah)\b.{0,26}\b((meng)?hubungi(ku)?|kontak(i|ku)?|chat|ganggu(ku)?|mengganggu(ku)?|cari aku)\b/.test(m);
    const temporary = /\b(dulu|sementara|sebentar|malam ini|hari ini|nanti|pas|selama)\b/.test(m);

    if (/\b(bukan|bukannya) (berarti )?(gak|belum)\b/.test(m)) {
      return { kind: 'ask', list: ['date_reschedule', 'testing_feelings', 'busy'] };
    }
    if (/\b(gaji|upah|bonus)\b.*\bbelum (cair|masuk|turun|dibayar)\b/.test(m)) return hard('salary_wait_end_month');
    if (/\bbelum (makan|sarapan)\b/.test(m) && !/\b(kamu|lu|lo)\b/.test(m) && !msg.includes('?')) return hard('hungry');
    if (/\b(aku|gue|saya) (gak (mau|ingin)|gamau) sendiri\b/.test(m)) return { kind: 'ask', list: ['lonely_night', 'sad'] };
    if (/\b(wa|whatsapp|nomor)\b.{0,18}\b(lain|satunya|satu lagi)\b/.test(m)) return { kind: 'channels' };
    if (contact && !/\b(telepon|call|telp)\b/.test(m)) return hard(temporary ? 'space' : 'stop_contact');
    if (/\b(jangan|stop|berhenti|gak usah|gak mau|gak bisa)\b.{0,18}\b(telepon|telp|call|nelpon|ditelpon|menelepon|teleponan)\b/.test(m)) return hard('decline_call_now');
    if (/\b(jangan|stop|berhenti)\b.{0,14}\b(meng)?ajak(ku)?\b/.test(m)) return hard('reject_date');

    const medical = /\b(hasil|pemeriksaan|kontrol|cek|tes|lab|operasi|dokter|rs)\b/.test(m);
    const family = /\b(ibu|bapak|ayah|papa|mama|adik|kakak|ortu|orang tua|nenek|kakek)(ku|nya)?\b/.test(m);
    if (medical && family) {
      if (/\b(belum (juga )?(keluar|ada|diumumkan|jadi)|nunggu|menunggu|nungguin)\b/.test(m)) return hard('family_checkup_pending');
      if (/\b(kontrol|periksa|cek|tes) (ulang|lagi)\b/.test(m)) return hard('family_checkup_retest');
      if (/\bhasil\b/.test(m) && /\b(baik|bagus|aman|normal)\b/.test(m) && !/\b(gak|belum|kurang|semoga)\b/.test(m)) return hard('family_checkup_good');
      return { kind: 'ask', list: ['family_sick', 'family_checkup_pending', 'family_checkup_retest'] };
    }

    if (/\b(gak|belum|gamau|ogah)\b.*\b(nonton|makan|pergi|jalan|ngopi|bioskop)\b.*\b(tapi|namun|mending|gantinya|gimana|bagaimana)\b/.test(m)) {
      return { kind: 'ask', list: ['decline_activity_alt', 'date_plan_changed', 'reject_date'] };
    }
    if (/\b(khusus aku|semua orang|yang lain)\b/.test(m) && /\b(kamu|km)\b/.test(m) && msg.includes('?')) {
      return { kind: 'ask', list: ['testing_feelings', 'jealous'] };
    }
    if (/\b(serius|status|hubungan)\b/.test(m) && /\bkita\b/.test(m) && msg.includes('?')) {
      return { kind: 'ask', list: ['define_relationship_hint', 'testing_feelings', 'uncertain_about_future'] };
    }
    if (/\b(kepikiran|ingat|inget|kangen) aku\b/.test(m) && msg.includes('?')) {
      return { kind: 'ask', list: ['askmiss', 'testing_feelings'] };
    }

    // Do NOT fire reject_date on negated refusals like "kecil kemungkinan aku bisa menolak ajakan"
    if (
      !isUnlikelyNeg &&
      /\b(gak|belum|gamau|menolak|ogah|batal|membatalkan)\b.{0,27}\b(janji|ikut|mampir|keluar bareng|pergi|ajakan|nonton|menonton|dtg|datang|ketemu(an)?|bertemu|ktm|jalan|diajak)\b/.test(m) &&
      !/\b(tapi|namun|gimana|bagaimana|kecuali|kalau|kalo|sendiri)\b/.test(m) &&
      !msg.includes('?')
    ) return hard('reject_date');

    if (/\b(ajakan|ajakannya)\b.*\b(istirahat|beristirahat|lain kali|lain waktu)\b/.test(m)) return hard('reject_date');
    if (/\b(kerja|tugas|proyek|deadline)\b/.test(m) && /\bbelum (juga )?(selesai|beres|kelar|tuntas)\b/.test(m)) return hard('busy');
    if (/\b(ingin|pengen|butuh|mau) (waktu |sendirian )?(sendiri|menyendiri|ruang)\b/.test(m) && !/\b(gak|belum)\b/.test(m)) return hard('space');
    if (/\b(belum|gak) sempat (makan|sarapan)\b/.test(m)) return hard('not_had_time_to_eat');
    if (/\b(kangen|rindukan|merindukan)\b.*\b(masakan|makanan)\b/.test(m) && /\b(ibu|mama|rumah|kampung|bunda)\b/.test(m)) return hard('miss_hometown_food');
    if (/\b(teman|temen) (biasa )?(saja|dulu)\b/.test(m) && !msg.includes('?')) return hard('boundary');

    // Compositional romance guards (high-precision structural patterns)
    if (!/\b(gak|belum|jangan|bukan|tidak|tanpa)\b/.test(m)) {
      if (/\b(merindukanku|rindukanku|kangen aku|kangen sama aku)\b/.test(m) && /\b(kamu|apakah|apa)\b/.test(m)) return hard('askmiss');
      if (/\b(kangen|merindukan|rindukan)\b.{0,24}\b(kamu|suaramu|dirimu|senyummu|tawamu|wajahmu)\b/.test(m)) return hard('missyou');
      if (/\b(nunggu(in)?|menunggu|menanti)\b.{0,24}\b(chat|kabar|balasan|notifikasi)\b/.test(m) && /\b(kamu|darimu|balasanmu)\b/.test(m)) return hard('waiting_for_you_text');
      if (/\b(nyaman|betah|asyik|seru|tenang|nyambung)\b/.test(m) && /\b(chat(an)?|obrolan|ngobrol|bercerita)\b/.test(m) && /\b(kamu|kita|denganmu|samamu|bersamamu)\b/.test(m)) return hard('compliment_your_chat');
      if (/\b(kenapa|mengapa)\b.*\b(suka|tertarik|menyukai)\b.*\b(aku|padaku)\b/.test(m)) return hard('why_like_me');
      if (/\b(jarang|selalu aku)\b.*\b(duluan|mulai|memulai)\b/.test(m)) return hard('why_no_text_first');
      if (/\b(jatuh hati|jatuh cinta|mulai sayang|punya rasa)\b/.test(m) && /\b(kamu|padamu|sama kamu)\b/.test(m)) return hard('subtle_confess_hint');
      if (/\b(ingat|inget|teringat|keinget|ngingetin)\b.{0,24}\b(kamu|dirimu|tentangmu|kenangan kita)\b/.test(m) && /\b(lihat|melihat|dengar|mendengar|lagu|foto|nemu|lewat|parfum|makanan|hujan)\b/.test(m)) return hard('saw_something_reminded');
      if (/\b(membayangkan|bayangin|suatu saat)\b.{0,28}\b(kita berdua|punya rumah|tinggal bareng|liburan berdua)\b/.test(m)) return hard('dream_about_future_us');
      if (/\b(terima kasih|makasih)\b.{0,28}\b(bertemu langsung|ketemu|kencan|nemenin aku jalan)\b/.test(m)) return hard('after_first_date');
      if (/\b(pilih|lebih milih|mending)\b.{1,40}\batau\b/.test(m) && msg.includes('?')) return hard('would_you_rather');
      if (/\b(kamu|ngobrol|kalimatmu|pesanmu)\b.{0,24}\b(lupa|meredakan)\b.{0,24}\b(capek|lelah|suasana hati|buruk)\b/.test(m)) return hard('compliment_you');
      if (/\b(bercanda|bercandamu|candaan|candaanmu)\b.{0,30}\b(tapi|tetap)\b.{0,20}\b(tertawa|ketawa|lucu|manis)\b/.test(m)) return hard('playful_roast_you');
      if (isUnlikelyNeg && /\bmenolak\b.{0,18}\bajakan\b/.test(m)) return hard('flirt_back');
    }
    if (/\b(teman biasa)\b/.test(m) && msg.includes('?')) return { kind: 'ask', list: ['define_relationship_hint', 'testing_feelings'] };

    if (layer === 'context' || res.status === 'ambiguous' || res.status === 'empty') {
      return { id: old, kind: 'original' };
    }

    const preds = rank(msg);
    const a = preds[0];
    const b = preds[1];
    const margin = a ? a.score - (b?.score ?? -1) : 0;
    const uncertain = () => ({
      kind: 'ask',
      list: [...new Set([...preds.slice(0, 2).map(x => x.id), old, preds[2]?.id].filter(Boolean))].slice(0, 3),
    });

    if (!a || a.score < -0.74) return { kind: 'ask', list: [] };
    const agree = a.id === old;
    const confident = a.score >= threshold && margin >= gap;
    const sensitive = /^(stop_contact|boundary|reject_date|space|need_space_not_reject|dont_want_chat_now|decline_call_now)$/;

    if (old === 'stop_contact' || (old === 'reject_date' && layer === 'exact')) return hard(old);
    if (res.safety || res.isBoundary || sensitive.test(a.id) || sensitive.test(old) || res.negated) {
      return agree && layer === 'exact' ? { id: old, kind: 'original' } : uncertain();
    }
    if (agree && (a.score >= threshold - 0.18 || layer === 'exact')) return { id: old, kind: 'original' };
    if (/\b(gak|bukan|belum|jangan|stop|gamau|batal|berhenti|ogah)\b/.test(m)) return uncertain();
    if (confident && a.score >= (layer === 'exact' ? Math.max(threshold, 0.03) : threshold)) {
      return { id: a.id, kind: 'model' };
    }
    return uncertain();
  }

  function route(engine, msg, prefs, manual = '', prev = '', threshold = -0.25, gap = 0.14) {
    const baseOpts = { prevMessage: prev, _skipRouter: true };
    const r = engine.matchReply(msg, prefs, '', baseOpts);
    const q = decide(msg, r, threshold, gap);
    const ask = ids => ({
      status: 'ambiguous',
      options: [],
      reason: engine.settings?.ui?.ambiguousTitle || '',
      suggestions: (ids || []).map(x => byId.get(x)).filter(Boolean),
    });

    if (q.kind === 'guard' && /^(stop_contact|reject_date|decline_call_now|space|boundary)$/.test(q.id)) {
      manual = '';
    }
    if (manual) return engine.matchReply(msg, prefs, manual, baseOpts);
    if (q.kind === 'channels') {
      return {
        status: 'ambiguous',
        reason: engine.settings?.ui?.confirmNumberNotice || 'Konfirmasi dulu nomor mana yang mau dipakai.',
        suggestions: [],
        options: [],
      };
    }
    if (q.kind === 'original') return r;
    if (q.kind === 'ask') return ask(q.list);

    const rr =
      q.kind === 'model'
        ? engine.matchReply(msg, prefs, '', { ...baseOpts, offlineTopic: q.id })
        : engine.matchReply(msg, prefs, q.id, baseOpts);

    if (!rr.options?.length || rr.topic?.id !== q.id) return ask([q.id]);
    rr.manual = false;
    rr.matchLayer = q.kind;

    if (q.id === 'stop_contact') {
      rr.options = rr.options.filter(x => x.contentType === 'noReply');
    } else if (q.kind === 'guard' && GUARD_PHRASE_ID[q.id]) {
      const pid = GUARD_PHRASE_ID[q.id];
      const idx = rr.options.findIndex(x => x.ref === pid || x.id === pid);
      if (idx > 0) {
        const [picked] = rr.options.splice(idx, 1);
        rr.options.unshift(picked);
      } else if (idx === -1 && engine.phraseMap && engine.phraseMap.has(pid)) {
        const p = engine.phraseMap.get(pid);
        rr.options.unshift({
          ...rr.options[0],
          id: pid,
          ref: pid,
          primary: p.primary || p.text?.id || '',
          indo: p.primary || p.text?.id || '',
          secondary: engine.settings?.displayMode === 'bilingual' ? (p.secondary || p.text?.zh || '') : '',
          zh: engine.settings?.displayMode === 'bilingual' ? (p.secondary || p.text?.zh || '') : '',
          contentType: 'reply',
          direction: p.direction || 'respect',
          nextPrimary: '',
          nextSecondary: '',
          nextzh: '',
          nextid: '',
          when: '',
          adviceText: '',
        });
      }
    }
    return rr.options.length ? rr : ask([q.id]);
  }

  return { rank, words, route, decide };
});
