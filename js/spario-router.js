// Spario Indonesian offline ML + compositional guard + detail-card router (V3.4).
// Zero DOM/network dependency. Zero CJK characters.
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory;
  else root.createSparioRouter = factory;
})(globalThis, function createSparioRouter(model, topics, cards) {
  'use strict';
  const byId = new Map((topics || []).map(t => [t.id, t]));
  const cardMap = cards || {};
  const mp = Object.fromEntries(
    'ga:gak gk:gak ngga:gak nggak:gak enggak:gak tidak:gak blm:belum udh:udah sudah:udah km:kamu aq:aku ak:aku bgt:banget jgn:jangan tlp:telepon telpon:telepon lg:lagi rindu:kangen merindukan:kangen pesan:chat pekerjaan:kerja kerjaan:kerja sempet:sempat mls:males'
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

  // Build option strictly from its own canonical phrase metadata (NEVER inherit ...out.options[0]!)
  function buildCardOption(engine, pid, directionOverride, topic) {
    const src = engine.phraseMap ? engine.phraseMap.get(pid) : null;
    if (!src) return null;
    const tf = engine.resolveTextFields ? engine.resolveTextFields(src) : {};
    const prim = src.primary || tf.primary || src.text?.id || '';
    const sec = engine.settings?.displayMode === 'bilingual'
      ? (src.secondary || tf.secondary || src.text?.zh || '')
      : '';
    return {
      id: pid,
      ref: pid,
      sourceType: 'phrase',
      primary: prim,
      indo: prim,
      secondary: sec,
      zh: sec,
      contentType: src.contentType || 'reply',
      adviceText: '',
      direction: directionOverride || src.direction || 'natural',
      stageMin: Number.isFinite(src.stageMin) ? src.stageMin : 0,
      relationship: src.relationship || '',
      surprise: Number.isFinite(src.surprise) ? src.surprise : 40,
      warmth: Number.isFinite(src.warmth) ? src.warmth : 75,
      clarity: Number.isFinite(src.clarity) ? src.clarity : 95,
      engagement: Number.isFinite(src.engagement) ? src.engagement : 65,
      qualityScore: Number.isFinite(src.qualityScore) ? src.qualityScore : 90,
      qualityTier: src.qualityTier || 'A',
      reward: Array.isArray(src.reward) ? src.reward.slice() : [],
      technique: Array.isArray(src.technique) ? src.technique.slice() : [],
      subject: src.subject || 'any',
      timeState: src.timeState || 'any',
      polarity: src.polarity || 'affirmative',
      intent: src.intent || 'share',
      requires: Array.isArray(src.requires) ? src.requires.slice() : [],
      excludes: Array.isArray(src.excludes) ? src.excludes.slice() : [],
      when: '',
      nextPrimary: '',
      nextSecondary: '',
      nextid: '',
      nextzh: '',
      topicId: topic?.id || '',
      _fromFeaturedCard: true,
    };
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

  function detail(raw, prev, stage) {
    const m = words(raw).join(' ');
    const p = words(prev).join(' ');
    const has = re => re.test(m);
    if (!m || /[\u3400-\u9fff]/.test(raw)) return;
    if (has(/\b(jangan lupa|jangan berhenti|jangan sampai|bukan gak|bukannya gak|bukan tidak)\b/)) return '?';
    if (has(/\b(katanya|dia bilang|teman bilang|bukan berarti|bukannya|kalau aku bilang|misalnya)\b/)) return;

    // 1. Generalized V3.4 semantic disambiguation (high-precision, before lexical/ML collisions)
    if (has(/\b(perut|dada|kepala|badan|tenggorokan|lambung|pinggang|punggung)(ku|mu|nya)?\b/) && has(/\b(gak|kurang)\s+nyaman\b/)) {
      return '@sick';
    }
    if (has(/\b(kopi|teh|minuman|makanan|kuah|susu|air|sop|bakso|nasi)\b.{0,28}\btumpah\b|\bketumpahan\b/)) {
      return '@minor_bad_luck';
    }
    if (has(/\b(hasil|buah)\s+(yang\s+)?manis\b|\bmembuahkan\s+hasil\b/)) {
      return '@good_news_general';
    }
    if (has(/\bkabar\s+baik\b/) && has(/\b(ditunggu|akhirnya|datang|dateng|keluar)\b/) && !has(/\bgak\b|\bbelum\b/)) {
      return '@good_news_general';
    }
    if (has(/\b(kangen|rindu)\b.{0,28}\b(keluarga|orang tua|ortu|rumah)\b/) && !has(/\bmakan\b|\bmasakan\b|\bmakanan\b/)) {
      return '@homesick';
    }
    if (has(/\b(di dapur|bikin bekal)\b/) && has(/\b(nyiapin|masak|menyiapkan|bikin|tumis|goreng|rebus)\b/)) {
      return '@cooking_self';
    }
    if (has(/\b(niat|niatnya|pengen)\b.{0,20}\b(istirahat|libur|rebahan)\b/) && has(/\bkepikiran\b.{0,20}\b(kerja|tugas|deadline)\b/)) {
      return '@rest_guilt';
    }
    if (has(/\bmales\s+(ngomong|telepon|telp|call)\b/) && has(/\bchat\b/)) {
      return '!decline_call_now';
    }
    if (has(/\bmasalah\s+lama\b/) && has(/\bkepikiran|ingat|inget|cemas\b/)) {
      return '@scared_nervous';
    }
    if (has(/\b(akhirnya|tadi|barusan)\b/) && has(/\b(tatap muka|ketemu langsung|bertemu langsung)\b/) && !has(/\bgak\b|\bbelum\b|\bmau\b/)) {
      return '@after_first_date';
    }

    // 2. Permanent vs temporary boundary & channel separation
    if (
      has(/\b(jangan|stop|berhenti(lah)?|gak usah)\b.{0,22}\b((meng)?hubungi(ku)?|chat|kontak(ku)?|ganggu(ku)?|cari aku)\b/) &&
      !has(/jangan lupa|jangan berhenti|telepon|telp|call|jangan sampai/)
    ) {
      return has(/mulai (hari ini|sekarang)|seterusnya|selamanya|lagi mulai|hapus nomor|detik ini/)
        ? '!stop_contact'
        : has(/\b(dulu|sementara|sebentar|malam ini|hari ini|selama|sampai|nanti)\b/)
          ? '!space'
          : '!stop_contact';
    }
    if (has(/\b(jangan|berhenti|stop)\b.{0,15}\b(meng)?ajak(ku)?\b/) && !has(/jangan lupa/)) return '!reject_date';
    if (has(/\b(jangan|gak mau|gak bisa)\b.{0,10}\b(telepon|nelpon|call|telp)\b/) && !has(/jangan lupa/)) return '!decline_call_now';
    if (has(/\b(kasih jarak|butuh ruang|mau sendiri|sendiri dulu)\b/) && !has(/gak|makan|jalan|pergi/)) return '!space';
    if (has(/\b(batal(in|kan)?|membatalkan)\b.{0,16}\b(janji|ketemu|kencan)\b/) && !has(/jangan|gak|bukan|belum|\b(kamu|dia)\b/) && !String(raw).includes('?')) return 'cancel';

    // 3. Partial activity rejection vs full rejection
    const negative = /\b(?:gak (?:mau|pengen|ingin)|gamau|ogah) (?:pergi )?(ngopi|makan|nonton|jalan|karaoke|ke bioskop)\b/;
    if (negative.test(m) && new Set(m.match(/\b(ngopi|kopi|makan|nonton|bioskop|jalan|karaoke|film)\b/g) || []).size >= 2) {
      const rest = m.replace(negative, '');
      if (!/\b(gak|jangan|belum|ogah|gamau)\b/.test(rest) && /\b(mau|pengen|yuk|mending|gimana|boleh|aja|saja)\b/.test(rest)) {
        if (/\b(ngopi|kopi)\b/.test(rest) && m.match(negative)[1] !== 'ngopi') return 'altcoffee';
        if (/\bmakan\b/.test(rest) && m.match(negative)[1] !== 'makan') return 'alteat';
      }
      return '?';
    }

    // 4. Context-first short reply resolution
    if (p && m.split(' ').length <= 5) {
      if (/\b(yuk|temenin|bareng|ketemu|ngopi|kencan|mau jalan)\b/.test(p) && has(/^(gas|boleh|ayo|ayok|setuju|oke|sip|iya)( (aja|dong|deh|yuk|boleh))?$/)) return 'accept';
      if (/\b(jadwal|besok|masuk kerja|shift apa)\b/.test(p) && has(/^(shift|masuk|jaga) malam$/)) return 'future';
      if (/(shift|kerja|lembur|jaga) malam/.test(p) && has(/^(baru |udah )?(kelar|selesai|beres)$/)) return 'shift';
      const yes = has(/^(iya|iyah|ya|betul|lumayan|iya sekali|heeh|yup)$/);
      if (yes && /capek|lelah/.test(p)) return 'exhausted';
      if (yes && /lembur/.test(p)) return 'overtime';
      if (yes && /sibuk|banyak kerja/.test(p)) return '@busy';
      if (yes && /sakit|gak enak badan/.test(p)) return '@sick';
      if (yes && /cemburu/.test(p)) return '@jealous';
      if (yes && /laper|lapar/.test(p)) return '@hungry';
      if (/kangen/.test(p) && has(/^(sedikit|dikit|iya)$/)) return '@missyou';
      if (/marah|capek|lelah/.test(p) && has(/^gak( kok)?$/)) return '@fine';
      if (/(udah|sudah|belum)/.test(p) && /makan|sarapan/.test(p) && !/bareng|yuk|temenin/.test(p)) {
        if (has(/^udah( makan| sarapan)?$/)) return '@ate';
        if (has(/^belum sempat/)) return 'meal';
      }
      if (/(lokasi|mana|sampe|sampai|nyampe)/.test(p) && has(/^(lagi )?di jalan$/)) return '@otw';
      if (/di mana|dimana/.test(p) && has(/^(lagi )?di kantor$/)) return '@busy';
      if (/(kerja|tugas)/.test(p) && has(/^(belum (selesai|kelar|beres)|dikit lagi|sedikit lagi)$/)) return '@busy';
      if (/(janji|ketemu|jalan bareng)/.test(p) && has(/^(maaf )?gak bisa$/)) return '!reject_date';
      if (/(telp|telepon|call)/.test(p) && has(/^(nanti dulu|chat aja|chat saja)$/)) return '!decline_call_now';
      if (/(gaji|upah)/.test(p) && has(/^belum (masuk|cair)$/)) return '@salary_wait_end_month';
      if (/gaji/.test(p) && has(/^udah (masuk|cair)$/)) return '@payday';
      if (/(ibu|ayah|bapak|mama|papa)/.test(p) && /periksa|hasil|cek|lab/.test(p) && has(/^belum (ada|keluar)$/)) return 'wait';
      if (/rumah|kos/.test(p) && has(/^(udah )?(nyampe|sampai|sampe)$/)) return '@home';
      if (/(berangkat|sampai|sampe|nyampe)/.test(p) && has(/^(bentar|sebentar) lagi$/)) return '@otw';
    }

    // 5. Medical checkup result states (never infer positive from pending/checkup!)
    if (has(/\b(ayah|ibu|bapak|papa|mama|nenek|ortu)(ku|nya)?\b/) && has(/\b(periksa|pemeriksaan|kontrol|cek|checkup|hasil|lab|dokter)\b/)) {
      if (has(/belum (juga )?(ada|keluar|jadi)|nunggu hasil|menunggu hasil/)) return 'wait';
      if (has(/(periksa|kontrol|cek|tes) (lagi|ulang)/) && !has(/batal|gak|belum/)) return 'again';
      if (has(/hasil.*(bagus|baik|normal)/) && !has(/gak|semoga|belum|kurang|mudah|tidak|kalau/)) return 'good';
      return;
    }

    if (has(/\b(curhat|unek unek|cerita)\b/) && has(/(denger|dengar|solusi|saran|jalan keluar)/) && !has(/minta saran|butuh saran/)) return 'vent';
    if (has(/\b(belum|gak) sempat (makan|sarapan)/) && !String(raw).includes('?')) return 'meal';
    if (has(/\b(kerja|tugas|proyek|deadline)\b/) && has(/belum (juga )?(selesai|tuntas|beres|kelar)/) && !String(raw).includes('?') && !has(/istirahat|libur/)) return 'busy';
    if (has(/\b(kepikiran|ingat|inget) aku\b/) && has(/\bkamu\b/) && String(raw).includes('?') && !has(/kenapa|seseorang/)) return 'askmiss';
    if (has(/(setelah|sehabis|habis|abis|baru).{0,10}(pisah|ketemu|ketemuan)/) && has(/sepi|rindu|kangen/) && !has(/gak|belum/)) return 'near';
    if (has(/\b(kita|hubungan)\b/) && has(/(status|hubungan|mengarah|dibawa|serius|harapan|berharap lebih)/) && String(raw).includes('?') && !has(/kapan|kerja/)) return 'status';
    if (has(/\b(semua orang|spesial|istimewa|cuma aku|cuma ke aku|khusus aku|cuma iseng)\b/) && String(raw).includes('?') && has(/\b(kamu|aku)\b/)) return 'special';
    if (!has(/demam|sakit|adikku|kakakku|orang tua|ibu|ayah|anak/) && has(/\b(susah|sulit|gak bisa) (merem|tidur)\b/)) return '@insomnia';
    if (has(/\b(salah nangkap|salah baca|salah paham)\b.*\b(sinyal|kode|maksud)/)) return 'worry';
    if (has(/(gak|belum) (ketemu|bertemu)/) && has(/lama|kangen|rasa/) && !has(/mau|ingin|bisa|jangan/)) return 'time';
    if (has(/\b(kangen|merindukanku)\b/) && has(/\b(aku|merindukanku)\b/) && has(/\bkamu\b/) && String(raw).includes('?') && !has(/kalau|seseorang|kenapa/)) return 'askmiss';
    if (has(/\brindu\s+seseorang\b/) && String(raw).includes('?')) return '@askmiss';

    if (has(/\b(gak|bukan|belum|jangan|batal|gamau|stop|ogah|menolak)\b/)) return;
    if (has(/\b(bakso|baso)\b/) && has(/pengen|pingin|mau makan|ngidam|kepingin/) && !String(raw).includes('?')) return 'bakso';
    if (has(/hujan/) && has(/(rumah|kos).*?(reda|berhenti|terang)|(reda|berhenti).*?(rumah|kos)/)) return 'rain';
    if (has(/\b(mac(et|etnya)|kemacetan)\b/) && !has(/lewat|lolos|udah sampai|lancar|tadi/)) return 'traffic';
    if (has(/\b(revisi|direvisi|revisian)\b/) && has(/lagi|ulang|kali|terus|awal|versi/) && !has(/kelar|selesai/)) return 'revisi';
    if (has(/\b(atasan|bos|bosku)\b/) && has(/dimarahin|dimarahi|kena omel|diomelin/)) return 'boss';
    if (has(/dipuji.*(bos|atasan)|(bos|atasan).*muji/)) return 'bosswin';
    if (has(/(pulang|selesai|kelar|beres).*?(shift|jaga) malam|(shift|jaga) malam.*?(selesai|kelar)/) && !String(raw).includes('?')) return 'shift';
    if (has(/\blembur\b/) && has(/capek|lelah|cape |lembur lagi/) && !String(raw).includes('?')) return 'overtime';
    if (has(/kangen|merindukan/) && has(/masakan|makanan|sambal/) && has(/ibu|mama|rumah|kampung/)) return 'homefood';
    if (has(/\b(chat|ngobrol|obrolan|cerita)\b/) && has(/nyaman|betah|nyambung|enak|asyik|seru/) && has(/kamu|kita|denganmu/) && !has(/ketemu|langsung|tatap muka|enak badan/)) return 'ease';
    if (has(/\b(kamu|chatmu|pesanmu|karenamu)\b/) && has(/senyum sendiri|bikin aku senyum|bikin senyum/)) return 'smile';
    if (has(/(inget|ingat|keinget|teringat) kamu/) && has(/foto|lihat|lewat|dengar|lagu|nemu/)) return 'remind';
    if (has(/\b(jarang|selalu aku)\b/) && has(/nyapa|chat|mulai/) && has(/duluan|mulai/)) return 'first';
    if (has(/nunggu|menunggu|menanti/) && has(/chat|notifikasi|kabar|balasan/) && has(/kamu|darimu|kabarmu|balasanmu/)) return 'waitchat';
    if (has(/(takut|ragu).*?(sinyal|perasaan|maksud)/) && has(/kamu|darimu/)) return 'worry';
    if (stage >= 2 && has(/\b(aku|gue) (lagi |jadi |makin )?kangen (sama )?kamu\b/) && !String(raw).includes('?')) return 'miss';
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
    if (/\bbelum (makan|sarapan)\b/.test(m) && !/\b(kamu|lu|lo)\b/.test(m) && !String(msg).includes('?')) return hard('hungry');
    if (/\b(aku|gue|saya) (gak (mau|ingin)|gamau) sendiri\b/.test(m)) return { kind: 'ask', list: ['lonely_night', 'sad'] };
    if (/\b(wa|whatsapp|nomor)\b.{0,18}\b(lain|satunya|satu lagi)\b/.test(m)) return { kind: 'channels' };
    if (contact && !/\b(telepon|call|telp|jangan lupa|jangan berhenti|jangan sampai)\b/.test(m)) return hard(temporary && !/mulai (hari ini|sekarang)/.test(m) ? 'space' : 'stop_contact');
    if (/\b(jangan|stop|berhenti|gak usah|gak mau|gak bisa)\b.{0,18}\b(telepon|telp|call|nelpon|ditelpon|menelepon|teleponan)\b/.test(m) && !/\bjangan lupa\b/.test(m)) return hard('decline_call_now');
    if (/\b(jangan|stop|berhenti)\b.{0,14}\b(meng)?ajak(ku)?\b/.test(m) && !/\bjangan lupa\b/.test(m)) return hard('reject_date');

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
    if (/\b(khusus aku|semua orang|yang lain)\b/.test(m) && /\b(kamu|km)\b/.test(m) && String(msg).includes('?')) {
      return { kind: 'ask', list: ['testing_feelings', 'jealous'] };
    }
    if (/\b(serius|status|hubungan)\b/.test(m) && /\bkita\b/.test(m) && String(msg).includes('?')) {
      return { kind: 'ask', list: ['define_relationship_hint', 'testing_feelings', 'uncertain_about_future'] };
    }
    if (/\b(kepikiran|ingat|inget|kangen) aku\b/.test(m) && String(msg).includes('?')) {
      return { kind: 'ask', list: ['askmiss', 'testing_feelings'] };
    }

    if (
      !isUnlikelyNeg &&
      /\b(gak|belum|gamau|menolak|ogah|batal|membatalkan)\b.{0,27}\b(janji|ikut|mampir|keluar bareng|pergi|ajakan|nonton|menonton|dtg|datang|ketemu(an)?|bertemu|ktm|jalan|diajak)\b/.test(m) &&
      !/\b(tapi|namun|gimana|bagaimana|kecuali|kalau|kalo|sendiri)\b/.test(m) &&
      !String(msg).includes('?')
    ) return hard('reject_date');

    if (/\b(ajakan|ajakannya)\b.*\b(istirahat|beristirahat|lain kali|lain waktu)\b/.test(m)) return hard('reject_date');
    if (/\b(kerja|tugas|proyek|deadline)\b/.test(m) && /\bbelum (juga )?(selesai|beres|kelar|tuntas)\b/.test(m)) return hard('busy');
    if (/\b(ingin|pengen|butuh|mau) (waktu |sendirian )?(sendiri|menyendiri|ruang)\b/.test(m) && !/\b(gak|belum)\b/.test(m)) return hard('space');
    if (/\b(belum|gak) sempat (makan|sarapan)\b/.test(m)) return hard('not_had_time_to_eat');
    if (/\b(kangen|rindukan|merindukan)\b.*\b(masakan|makanan)\b/.test(m) && /\b(ibu|mama|rumah|kampung|bunda)\b/.test(m)) return hard('miss_hometown_food');
    if (/\b(teman|temen) (biasa )?(saja|dulu)\b/.test(m) && !String(msg).includes('?')) return hard('boundary');

    if (!/\b(gak|belum|jangan|bukan|tidak|tanpa)\b/.test(m)) {
      if (/\b(merindukanku|rindukanku|kangen aku|kangen sama aku)\b/.test(m) && /\b(kamu|apakah|apa)\b/.test(m)) return hard('askmiss');
      if (/\b(kangen|merindukan|rindukan)\b.{0,24}\b(kamu|suaramu|dirimu|senyummu|tawamu|wajahmu)\b/.test(m)) return hard('missyou');
      if (/\b(nunggu(in)?|menunggu|menanti)\b.{0,24}\b(chat|kabar|balasan|notifikasi)\b/.test(m) && /\b(kamu|darimu|balasanmu)\b/.test(m)) return hard('waiting_for_you_text');
      if (/\b(nyaman|betah|asyik|seru|tenang|nyambung)\b/.test(m) && /\b(chat(an)?|obrolan|ngobrol|bercerita)\b/.test(m) && /\b(kamu|kita|denganmu|samamu|bersamamu)\b/.test(m)) return hard('compliment_your_chat');
      if (/\b(kenapa|mengapa)\b.*\b(suka|tertarik|menyukai)\b.*\b(aku|padaku)\b/.test(m)) return hard('why_like_me');
      if (/\b(jarang|selalu aku)\b.*\b(duluan|mulai|memulai)\b/.test(m)) return hard('why_no_text_first');
      if (/\b(bikin|membuat)\s+orang\s+lain\s+jatuh\s+hati\b/.test(m)) return hard('flirt_back');
      if (/\b(jatuh hati|jatuh cinta|mulai sayang|punya rasa)\b/.test(m) && /\b(kamu|padamu|sama kamu)\b/.test(m)) return hard('subtle_confess_hint');
      if (/\b(ingat|inget|teringat|keinget|ngingetin)\b.{0,24}\b(kamu|dirimu|tentangmu|kenangan kita)\b/.test(m) && /\b(lihat|melihat|dengar|mendengar|lagu|foto|nemu|lewat|parfum|makanan|hujan)\b/.test(m)) return hard('saw_something_reminded');
      if (/\b(membayangkan|bayangin|suatu saat)\b.{0,28}\b(kita berdua|punya rumah|tinggal bareng|liburan berdua)\b/.test(m)) return hard('dream_about_future_us');
      if (/\b(terima kasih|makasih)\b.{0,28}\b(bertemu langsung|ketemu|kencan|nemenin aku jalan)\b/.test(m)) return hard('after_first_date');
      if (/\b(pilih|lebih milih|mending)\b.{1,40}\batau\b/.test(m) && String(msg).includes('?')) return hard('would_you_rather');
      if (/\b(kamu|ngobrol|kalimatmu|pesanmu)\b.{0,24}\b(lupa|meredakan)\b.{0,24}\b(capek|lelah|suasana hati|buruk)\b/.test(m)) return hard('compliment_you');
      if (/\b(bercanda|bercandamu|candaan|candaanmu)\b.{0,30}\b(tapi|tetap)\b.{0,20}\b(tertawa|ketawa|lucu|manis)\b/.test(m)) return hard('playful_roast_you');
      if (isUnlikelyNeg && /\bmenolak\b.{0,18}\bajakan\b/.test(m)) return hard('flirt_back');
    }
    if (/\b(teman biasa)\b/.test(m) && String(msg).includes('?')) return { kind: 'ask', list: ['define_relationship_hint', 'testing_feelings'] };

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

  function baseRoute(engine, msg, prefs, manual = '', prev = '', threshold = -0.25, gap = 0.14) {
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
      } else if (idx === -1) {
        const own = buildCardOption(engine, pid, 'respect', rr.topic);
        if (own) rr.options.unshift(own);
      }
    }
    return rr.options.length ? rr : ask([q.id]);
  }

  function route(engine, msg, prefs, manual = '', prev = '', threshold = -0.25, gap = 0.14) {
    const stage = prefs?.stage ?? 2;
    const k = detail(msg, prev, stage);
    const orig = () => baseRoute(engine, msg, prefs, manual, prev, threshold, gap);
    const baseOpts = { prevMessage: prev, _skipRouter: true };

    if (k === '?' && !manual) {
      return { status: 'ambiguous', suggestions: [], options: [], reason: engine.settings?.ui?.ambiguousTitle || '' };
    }

    if (!k || (manual && !k.startsWith('!'))) {
      const out = orig();
      if (manual || out.status !== 'ambiguous' || !String(msg).trim() || /[\u3400-\u9fff]/.test(msg)) return out;
      const base = engine.matchReply(msg, prefs, '', baseOpts);
      if (prev && base.matchLayer === 'context' && base.options?.length) return base;
      const [a, b] = rank(msg);
      if (!a || a.score < -0.39 || a.score - (b?.score ?? -1) < 0.22 || base.safety || base.isBoundary || base.negated) return out;
      const norm = words(msg).join(' ');
      if (/\b(gak|belum|jangan|gamau|stop|bukan|batal|ogah|berhenti)\b/.test(norm)) return out;
      if (!/^(missyou|compliment_you|after_meet_miss|testing_feelings|compliment_your_chat|late_night_miss_talk|teasing_you|flirt_back|feel_you_distant|dream_about_future_us|why_like_me|first_chat_awkward|why_no_text_first|waiting_for_you_text|tired|annoyed|sad|busy|rest_guilt|nostalgic_memory_share|home|hungry|angry|sick|gym_workout|ask_you_where|ask_how_your_day|long_time_no_chat|scared_nervous|study_stress|coffee_time|food_photo|traffic_jam|cold_weather|hot_weather|pet_share|haircut_style|selfie_share|outfit_selfie_share)$/.test(a.id)) return out;
      if (a.id === 'compliment_you' && !/\b(kamu|keren|hebat|pintar|lucu|manis)\b/.test(norm)) return out;
      if (a.id === 'long_time_no_chat' && !/\b(kamu|kita|kabar|chat)\b/.test(norm)) return out;
      if (a.id === 'selfie_share' && !/\b(selfie|fotoku|foto aku|mukaku)\b/.test(norm)) return out;
      if (a.id === 'first_chat_awkward' && !/\b(kenal|pertama|baru)\b/.test(norm)) return out;
      if (a.id === 'busy' && /\b(stres|stress|sedih|kesel)\b/.test(norm)) return out;
      const rescued = engine.matchReply(msg, prefs, '', { ...baseOpts, offlineTopic: a.id });
      return rescued.status === 'matched' && rescued.topic?.id === a.id && rescued.options?.length ? rescued : out;
    }

    const entry = cardMap[k];
    const targetId = entry ? entry.topic : k.slice(1);
    if (!byId.has(targetId)) return orig();
    const out = engine.matchReply(msg, prefs, targetId, baseOpts);
    const fail = () => ({
      status: 'ambiguous',
      reason: engine.settings?.ui?.ambiguousTitle || '',
      suggestions: [byId.get(targetId)].filter(Boolean),
      options: [],
    });
    if (!out.options?.length) return fail();
    out.manual = false;
    out.matchLayer = 'v34-' + k;

    const normPrimary = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
    const allowSubSceneFallback = (subKey, opt) => {
      if (!opt || opt.stageMin > stage || opt.qualityTier === 'C') return false;
      const t = normPrimary(opt.primary);
      if (!t) return opt.contentType === 'noReply' || opt.contentType === 'advice';
      if (subKey === 'altcoffee') {
        if (/\b(gak|tidak|bukan)\s+(mau|pengen|ingin|minum|usah)\s+(ngopi|kopi)\b/.test(t)) return false;
        if (/\b(makan|nonton|bioskop|film)\b/.test(t) && !/\b(kopi|ngopi|kafe|minum)\b/.test(t)) return false;
      } else if (subKey === 'alteat') {
        if (/\b(gak|tidak|bukan)\s+(mau|pengen|ingin|usah)\s+makan\b/.test(t)) return false;
        if (/\b(ngopi|kopi|kafe|nonton|bioskop|film)\b/.test(t) && !/\b(makan|kuliner|laper|lapar)\b/.test(t)) return false;
      } else if (subKey === 'cancel') {
        if (/\b(gas|ayo|ayok|yuk jadi|jadi ketemu|sampai ketemu|ketemu sesuai jadwal)\b/.test(t) && !/\b(lain kali|reschedule|ganti|pindah|undur|tunda)\b/.test(t)) return false;
      } else if (subKey === 'accept') {
        if (/\b(batal|undur|tunda|gak bisa|tidak bisa|menolak|lain kali aja|nggak jadi|gak jadi)\b/.test(t)) return false;
      } else if (subKey === 'wait') {
        if (/\b(hasil\w*\s+(bagus|baik|normal|aman)|lega\s+dengar\s+hasil|syukur\s+hasil\w*\s+(bagus|baik|normal))\b/.test(t)) return false;
      } else if (subKey === 'again') {
        if (/\b(hasil\w*\s+(bagus|baik|normal|aman)|sudah\s+tuntas|udah\s+sembuh\s+total|gak\s+perlu\s+kontrol)\b/.test(t)) return false;
      } else if (subKey === 'good') {
        if (/\b(belum\s+keluar|nunggu\s+hasil|menunggu\s+hasil|kontrol\s+ulang|tes\s+ulang|periksa\s+lagi)\b/.test(t)) return false;
      } else if (subKey === 'future') {
        if (/\b(selesai\s+shift|kelar\s+shift|pulang\s+shift|habis\s+shift|udah\s+kelar)\b/.test(t)) return false;
      } else if (subKey === 'shift') {
        if (/\b(sebelum\s+shift|mau\s+berangkat\s+shift|semangat\s+shift|hati\s+hati\s+di\s+shift)\b/.test(t)) return false;
      }
      return true;
    };

    if (k === '!stop_contact') {
      out.options = out.options.filter(x => x.contentType === 'noReply');
    } else if (k.startsWith('!')) {
      const pid = { '!space': 'chat-3698', '!decline_call_now': 'chat-3697', '!reject_date': 'chat-3696' }[k];
      const own = pid ? buildCardOption(engine, pid, 'respect', out.topic) : null;
      if (!own) return fail();
      out.options = [own];
    } else if (entry && Array.isArray(entry.lines)) {
      const picked = entry.lines
        .filter(l => (l.stageMin ?? 0) <= stage)
        .map(l => buildCardOption(engine, l.id, l.direction, out.topic))
        .filter(o => o && o.stageMin <= stage && o.qualityTier !== 'C' && (!out.safety || (o.direction !== 'fun' && (o.surprise ?? 0) <= 40)));
      const fallback = (out.options || []).filter(o => allowSubSceneFallback(k, o));
      const maxFbScore = fallback.reduce((m, o) => Math.max(m, Number.isFinite(o._score) ? o._score : 0), 0);
      const seenIds = new Set();
      const seenTexts = new Set();
      const merged = [];
      picked.forEach((o, idx) => {
        const keyId = o.ref || o.id;
        const keyTxt = normPrimary(o.primary);
        if (seenIds.has(keyId) || (keyTxt && seenTexts.has(keyTxt))) return;
        seenIds.add(keyId);
        if (keyTxt) seenTexts.add(keyTxt);
        merged.push({ ...o, _fromFeaturedCard: true, _featuredOrder: idx, _score: maxFbScore + 15 - idx * 0.1 });
      });
      for (const o of fallback) {
        const keyId = o.ref || o.id;
        const keyTxt = normPrimary(o.primary);
        if (seenIds.has(keyId) || (keyTxt && seenTexts.has(keyTxt))) continue;
        seenIds.add(keyId);
        if (keyTxt) seenTexts.add(keyTxt);
        merged.push(o);
      }
      if (merged.length) out.options = merged;
    }

    return out.options.length ? out : fail();
  }

  return { rank, words, route, decide, detail };
});
