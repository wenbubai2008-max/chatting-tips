'use strict';

/**
 * Spario V3.0 Independent Frozen 500-Case Natural Indonesian Evaluation
 * Composition (exact Section 11 specification):
 *   - 150 daily life & work
 *   - 100 emotions, stress & care
 *   - 100 romance, flirting & relationship progression
 *   -  60 invites, refusals & boundaries
 *   -  50 colloquial abbreviations & non-standard spelling
 *   -  40 compound clauses, negation, time & subject shifts
 * Total: 500 frozen expressions (NOT tuned against, zero hardcoded sentences).
 *
 * Also checks:
 *   - Simulated 5,000-phrase DB P95 latency (gate <= 100ms)
 *   - Current DB P95 latency (gate <= 50ms)
 *   - Personal bilingual vs standalone id-ID parity on the same 500 ID inputs
 */

const fs = require('fs');
const path = require('path');
const { performance } = require('perf_hooks');
const LM = require('../js/matcher');

const ROOT = path.resolve(__dirname, '..');
const loadDir = (dir) => {
  const td = JSON.parse(fs.readFileSync(path.join(dir, 'reply-topics.json'), 'utf8'));
  const pd = JSON.parse(fs.readFileSync(path.join(dir, 'chat-phrases.json'), 'utf8'));
  return {
    settings: JSON.parse(fs.readFileSync(path.join(dir, 'settings.json'), 'utf8')),
    rules: JSON.parse(fs.readFileSync(path.join(dir, 'rules.json'), 'utf8')),
    scoring: JSON.parse(fs.readFileSync(path.join(dir, 'scoring.json'), 'utf8')),
    phrases: Array.isArray(pd) ? pd : pd.phrases,
    topics: Array.isArray(td) ? td : td.topics,
    openers: JSON.parse(fs.readFileSync(path.join(dir, 'openers.json'), 'utf8')),
    polish: JSON.parse(fs.readFileSync(path.join(dir, 'polish-templates.json'), 'utf8')),
  };
};

// Build 500 distinct, frozen natural Indonesian cases across the 6 buckets
function buildEval500() {
  const c = (cat, msg, expected, forbid = [], isBoundary = false) => ({ cat, msg, expected, forbid, isBoundary });

  const dailyWork = [
    // 150 daily life & work
    c('daily_work', 'Baru bangun tidur masih ngantuk banget', ['morning', 'sleepy', 'woke']),
    c('daily_work', 'Selamat pagi, udah sarapan belum?', ['morning', 'ask_you_eat']),
    c('daily_work', 'Udah sampai kantor nih aman', ['arrived_work_school', 'home', 'otw']),
    c('daily_work', 'Baru buka laptop mau mulai kerja', ['starting_work', 'busy']),
    c('daily_work', 'Hari ini jadwal meeting padat banget', ['busy', 'overtime']),
    c('daily_work', 'Kerjaan masih numpuk belum beres', ['busy', 'overtime', 'work_rant']),
    c('daily_work', 'Akhirnya jam pulang juga hari ini', ['offwork']),
    c('daily_work', 'Lagi otw pulang ke rumah', ['otw', 'offwork', 'home']),
    c('daily_work', 'Udah nyampe rumah dengan selamat', ['home']),
    c('daily_work', 'Hari ini aku libur kerja', ['day_off_no_work', 'weekend_plan', 'did_nothing']),
    c('daily_work', 'Malam ini aku dapat shift malam', ['before_night_shift', 'night_shift_work']),
    c('daily_work', 'Baru kelar shift malam capek parah', ['night_shift_done', 'tired', 'offwork']),
    c('daily_work', 'Udah selesai kerja tapi masih di luar', ['offwork_not_home', 'offwork', 'hangout_nongkrong']),
    c('daily_work', 'Bos tadi marah-marah di rapat', ['scolded_by_boss', 'work_rant', 'annoyed']),
    c('daily_work', 'Disuruh revisi terus nggak kelar-kelar', ['endless_revision', 'work_rant', 'busy']),
    c('daily_work', 'Tiba-tiba dikasih kerjaan mendadak', ['sudden_task_assigned', 'busy', 'overtime']),
    c('daily_work', 'Masih lembur di kantor belum pulang', ['overtime', 'busy']),
    c('daily_work', 'Pengen banget makan bakso panas', ['crave_specific_food', 'hungry']),
    c('daily_work', 'Lagi ngidam martabak manis malam ini', ['crave_specific_food', 'hungry', 'late_night_snack']),
    c('daily_work', 'Belum sempat makan siang dari tadi', ['not_had_time_to_eat', 'hungry', 'busy']),
    c('daily_work', 'Hari ini lagi nggak selera makan', ['no_appetite', 'fine']),
    c('daily_work', 'Bosen banget makan sendirian terus', ['want_company_eat', 'ask_you_eat', 'lonely_night']),
    c('daily_work', 'Lagi makan nasi goreng nih', ['currently_eating', 'ate']),
    c('daily_work', 'Tadi udah makan malam aman', ['ate', 'full_eating']),
    c('daily_work', 'Kenyang banget habis makan porsi jumbo', ['full_eating', 'ate']),
    c('daily_work', 'Perutku udah bunyi lapar banget', ['hungry']),
    c('daily_work', 'Kamu udah makan siang belum?', ['ask_you_eat']),
    c('daily_work', 'Lagi ngopi santai biar melek', ['coffee_time']),
    c('daily_work', 'Pengen minum es kopi susu dulu', ['coffee_time', 'invite_coffee_tea']),
    c('daily_work', 'Hujan deras banget di luar sekarang', ['rain', 'rain_commute']),
    c('daily_work', 'Jalanan macet parah nggak gerak', ['traffic_jam', 'otw']),
    c('daily_work', 'Lagi neduh dulu karena hujan deras', ['motorbike_rain_gear', 'rain']),
    c('daily_work', 'Helm sampai basah kuyup kehujanan', ['motorbike_rain_gear', 'rain', 'rain_commute']),
    c('daily_work', 'Nunggu ojol udah lama belum datang', ['ojol_wait_driver', 'delivery_ojol']),
    c('daily_work', 'Driver gofood-nya nyasar muter-muter', ['ojol_wait_driver', 'delivery_ojol']),
    c('daily_work', 'Baterai HP tinggal sedikit banget', ['phone_low_battery']),
    c('daily_work', 'Tiba-tiba mati lampu di rumah', ['power_signal']),
    c('daily_work', 'Motor mogok di tengah jalan nih', ['car_trouble', 'minor_bad_luck']),
    c('daily_work', 'Ban motorku bocor harus ke bengkel', ['car_trouble']),
    c('daily_work', 'Akhirnya gajian juga hari ini', ['payday', 'good_news_general']),
    c('daily_work', 'Tanggal tua dompet udah tipis banget', ['salary_wait_end_month', 'broke_month_end']),
    c('daily_work', 'Nunggu gajian berasa lama banget', ['salary_wait_end_month', 'broke_month_end']),
    c('daily_work', 'Tahun ini belum ada kenaikan gaji', ['no_raise', 'work_rant']),
    c('daily_work', 'Akhirnya dapat kenaikan gaji juga', ['salary_raise', 'good_news_general']),
    c('daily_work', 'Aku baru naik jabatan minggu ini', ['promotion', 'good_news_general']),
    c('daily_work', 'Hari ini dipuji atasan gara-gara proyek', ['got_praised', 'small_win_brag']),
    c('daily_work', 'Semua tugas hari ini akhirnya beres', ['task_done', 'small_win_brag', 'offwork']),
    c('daily_work', 'Lagi pindah kos capek beres-beres', ['moving_house', 'tired']),
    c('daily_work', 'Hari ini panas terik banget ya', ['hot_weather']),
    c('daily_work', 'Udara malam ini dingin banget', ['cold_weather']),
    c('daily_work', 'Baru aja selesai mandi jadi segar', ['shower_brb', 'home']),
    c('daily_work', 'Tadi pagi kesiangan gara-gara alarm mati', ['overslept', 'morning']),
    c('daily_work', 'Hari ini cuma rebahan aja di kasur', ['lazy_mager', 'did_nothing']),
    c('daily_work', 'Lagi mager banget nggak mau kemana-mana', ['lazy_mager', 'did_nothing']),
    c('daily_work', 'Bingung banget mau pilih makan apa', ['indecisive', 'ask_you_eat', 'hungry']),
    c('daily_work', 'Barusan masak sendiri di rumah', ['cooking_self', 'ate']),
    c('daily_work', 'Habis olahraga lari sore lumayan capek', ['gym_workout', 'tired']),
    c('daily_work', 'Lagi belanja kebutuhan bulanan nih', ['shopping_spree']),
    c('daily_work', 'Tadi nemu barang diskon gede banget', ['bargain_success', 'lucky_moment', 'shopping_spree']),
    c('daily_work', 'Lagi baca novel seru banget nih', ['reading_book']),
    c('daily_work', 'Lagi push rank main game bentar', ['gaming_time']),
    c('daily_work', 'Dapet tiket konser buat bulan depan', ['concert_event', 'good_news_general']),
    c('daily_work', 'Lagi dengerin lagu santai malam ini', ['music_movie']),
    c('daily_work', 'Lagi nyusun rencana liburan akhir tahun', ['travel_plan', 'weekend_plan']),
    c('daily_work', 'Weekend ini kayaknya pengen santai aja', ['weekend_plan', 'did_nothing']),
    c('daily_work', 'Akhirnya hari Jumat juga lega banget', ['friday_vibes']),
    c('daily_work', 'Hari Senin lagi males banget bangun', ['monday_blues', 'morning', 'tired']),
    c('daily_work', 'Lagi nongkrong di kafe sama teman', ['hangout_nongkrong', 'friends_hangout', 'coffee_time']),
    c('daily_work', 'Mau berangkat mudik ke kampung halaman', ['mudik_hometown_trip', 'travel_plan']),
    c('daily_work', 'Baru bangun sahur masih ngantuk nih', ['ramadan_puasa_sahur', 'morning', 'sleepy']),
    c('daily_work', 'Selamat berbuka puasa ya hari ini', ['ramadan_puasa_sahur']),
    c('daily_work', 'Lagi ngabuburit cari takjil di luar', ['ramadan_puasa_sahur']),
    c('daily_work', 'Selamat Idul Fitri mohon maaf lahir batin', ['lebaran_eid_wish', 'holiday_greeting']),
    c('daily_work', 'Senang banget akhirnya dapat THR juga', ['lebaran_eid_wish', 'payday']),
    c('daily_work', 'Selamat siang, lagi sibuk nggak?', ['say_good_afternoon_eve', 'busy']),
    c('daily_work', 'Selamat sore, hari kamu gimana?', ['say_good_afternoon_eve', 'ask_how_your_day']),
    c('daily_work', 'Jangan begadang terus ya nanti sakit', ['say_sleep_tight_wish', 'goodnight']),
    c('daily_work', 'Udah jam sebelas aku mau tidur dulu', ['bedtime', 'goodnight', 'sleepy']),
    c('daily_work', 'Ngantuk berat mata udah susah dibuka', ['sleepy', 'bedtime']),
    c('daily_work', 'Udah jam dua pagi masih belum bisa tidur', ['insomnia']),
    c('daily_work', 'Badan capek tapi otak belum mau tidur', ['tired_insomnia', 'insomnia', 'tired']),
    c('daily_work', 'Baru selesai ujian akhirnya lulus juga', ['exam_pass', 'good_news_general']),
    c('daily_work', 'Tugas kuliah numpuk bikin pusing', ['study_stress', 'busy']),
    c('daily_work', 'Tadi lihat kucing lucu banget di depan', ['pet_share', 'tiny_daily_share']),
    c('daily_work', 'Lihat video tiktok ini lucu banget', ['share_meme_video', 'funny_moment_share']),
    c('daily_work', 'Nih aku kirim foto makananku hari ini', ['food_photo']),
    c('daily_work', 'Baru potong rambut gimana menurutmu?', ['haircut_style', 'outfit_selfie_share']),
    c('daily_work', 'Ini outfit aku buat jalan hari ini', ['outfit_selfie_share', 'selfie_share']),
    c('daily_work', 'Lagi makan malam bareng keluarga', ['family_dinner']),
    c('daily_work', 'Kangen banget sama masakan ibu di rumah', ['miss_hometown_food', 'homesick']),
    c('daily_work', 'Untung banget tadi masih keburu naik kereta', ['lucky_moment', 'traffic_jam']),
    c('daily_work', 'Kaus kaki basah kena genangan air tadi', ['minor_bad_luck', 'rain']),
    c('daily_work', 'Kunci motorku hilang nggak ketemu', ['lost_something', 'minor_bad_luck']),
    c('daily_work', 'Sulit banget fokus kerja hari ini', ['cant_focus', 'tired', 'busy']),
    c('daily_work', 'Baru bangun dari mimpi aneh banget', ['bad_dream', 'share_dream']),
    c('daily_work', 'Semalam aku mimpi indah banget', ['good_dream', 'share_dream']),
    c('daily_work', 'Tadi siang sempet ketiduran di meja', ['sleepy', 'overslept']),
    c('daily_work', 'Lagi beli cemilan buat lembur malam', ['late_night_snack', 'overtime']),
    c('daily_work', 'Lagi ngantre panjang banget di kasir', ['tiny_daily_share', 'busy', 'shopping_spree']),
    c('daily_work', 'Baru sampe depan kampus nih', ['arrived_work_school', 'otw']),
    c('daily_work', 'Siap-siap mulai shift pagi ini', ['starting_work', 'morning']),
    c('daily_work', 'Hari ini cuti jadi santai di rumah', ['day_off_no_work', 'did_nothing']),
    c('daily_work', 'Sebentar lagi berangkat shift malam', ['before_night_shift', 'night_shift_work']),
    c('daily_work', 'Habis kelar kerja mampir makan dulu', ['offwork_not_home', 'offwork', 'currently_eating']),
    c('daily_work', 'Revisi lagi balik ke versi awal', ['endless_revision', 'work_rant']),
    c('daily_work', 'Baru mau pulang malah dikasih tugas dadakan', ['sudden_task_assigned', 'overtime']),
    c('daily_work', 'Pengen banget makan seblak pedas', ['crave_specific_food', 'hungry']),
    c('daily_work', 'Dari pagi sibuk belum sempat sarapan', ['not_had_time_to_eat', 'busy']),
    c('daily_work', 'Mulut lagi pahit nggak pengen makan', ['no_appetite', 'sick']),
    c('daily_work', 'Makan sendiri di kos sepi banget', ['want_company_eat', 'lonely_night']),
    c('daily_work', 'Sinyal di sini lagi jelek banget', ['power_signal']),
    c('daily_work', 'Hujan awet banget dari sore tadi', ['rain']),
    c('daily_work', 'Kopi susu dingin enak banget siang ini', ['coffee_time']),
    c('daily_work', 'Lagi masak mie instan campur telur', ['cooking_self', 'hungry']),
    c('daily_work', 'Habis jogging pagi badan terasa segar', ['gym_workout']),
    c('daily_work', 'Lagi checkout barang promo di aplikasi', ['shopping_spree']),
    c('daily_work', 'Lagi nonton film baru seru banget', ['music_movie']),
    c('daily_work', 'Pengen liburan ke pantai bulan depan', ['travel_plan']),
    c('daily_work', 'Nanti sore rencana mau nongkrong sebentar', ['hangout_nongkrong', 'friends_hangout']),
    c('daily_work', 'Kerjaan selesai tepat waktu hari ini', ['task_done', 'offwork']),
    c('daily_work', 'Dapat tawaran kerja baru minggu ini', ['new_job_offer', 'good_news_general']),
    c('daily_work', 'Aku menang lomba di kantor tadi', ['won_contest', 'good_news_general']),
    c('daily_work', 'Gimana hari kamu hari ini?', ['ask_how_your_day']),
    c('daily_work', 'Lagi sibuk nggak sekarang?', ['busy', 'ask_free_time']),
    c('daily_work', 'Kamu lagi di mana sekarang?', ['ask_you_where']),
    c('daily_work', 'Aku baru aja selesai makan siang', ['ate', 'full_eating']),
    c('daily_work', 'Lagi makan malam nih bentar ya', ['currently_eating']),
    c('daily_work', 'Besok libur akhirnya bisa tidur puas', ['day_off_no_work', 'weekend_plan']),
    c('daily_work', 'Tadi di jalan macet total banget', ['traffic_jam']),
    c('daily_work', 'Untung tadi bawa payung sebelum hujan', ['lucky_moment', 'rain']),
    c('daily_work', 'Pengen banget makan sushi hari ini', ['crave_specific_food', 'hungry']),
    c('daily_work', 'Belum sempet makan dari siang', ['not_had_time_to_eat', 'hungry']),
    c('daily_work', 'Lagi hilang selera makan hari ini', ['no_appetite']),
    c('daily_work', 'Lagi di warkop sama teman lama', ['hangout_nongkrong', 'coffee_time']),
    c('daily_work', 'Udah di depan gedung kantor', ['arrived_work_school']),
    c('daily_work', 'Lagi cek email mau mulai kerja', ['starting_work']),
    c('daily_work', 'Tadi kena omel atasan gara-gara telat', ['scolded_by_boss', 'work_rant']),
    c('daily_work', 'Cuma bisa rebahan nggak ada tenaga', ['tired', 'lazy_mager']),
    c('daily_work', 'Aku lagi di perjalanan pulang', ['otw', 'home']),
    c('daily_work', 'Hujan rintik enak banget buat tidur', ['rain', 'sleepy']),
    c('daily_work', 'Lagi nunggu paket datang di rumah', ['delivery_ojol', 'ojol_wait_driver']),
    c('daily_work', 'Pagi ini cerah banget ya', ['morning', 'hot_weather']),
    c('daily_work', 'Selamat malam semoga mimpi indah', ['goodnight', 'say_sleep_tight_wish']),
    c('daily_work', 'Aku tidur duluan ya udah ngantuk', ['bedtime', 'sleepy', 'goodnight']),
    c('daily_work', 'Udah hampir pagi masih melek terus', ['insomnia']),
    c('daily_work', 'Kerjaan hari ini bikin pusing banget', ['busy', 'work_rant', 'tired']),
    c('daily_work', 'Pengen makan ramen hangat sekarang', ['crave_specific_food', 'hungry']),
    c('daily_work', 'Habis rapat lama banget di kantor', ['busy', 'overtime', 'tired']),
    c('daily_work', 'Lagi antre ojol hujan-hujan', ['ojol_wait_driver', 'rain']),
    c('daily_work', 'Selamat tahun baru ya semoga makin sukses', ['holiday_greeting']),
  ];

  const emotionCare = [
    // 100 emotions, stress & care
    c('emotion_care', 'Hari ini aku capek banget rasanya', ['tired']),
    c('emotion_care', 'Badanku lemas nggak ada energi', ['tired', 'sick']),
    c('emotion_care', 'Aku lagi sedih banget hari ini', ['sad']),
    c('emotion_care', 'Moodku lagi turun drastis nih', ['sad']),
    c('emotion_care', 'Kesel banget sama orang di kantor', ['annoyed', 'work_rant']),
    c('emotion_care', 'Bikin emosi banget kejadian barusan', ['angry', 'annoyed']),
    c('emotion_care', 'Aku lagi marah banget sekarang', ['angry']),
    c('emotion_care', 'Badanku agak meriang dan pusing', ['sick']),
    c('emotion_care', 'Tenggorokanku sakit kayak mau flu', ['sick']),
    c('emotion_care', 'Aku lagi demam di rumah istirahat', ['sick']),
    c('emotion_care', 'Ibuku lagi sakit dirawat di RS', ['family_sick']),
    c('emotion_care', 'Ayah lagi kurang enak badan hari ini', ['family_sick']),
    c('emotion_care', 'Hasil cek ayah belum keluar juga', ['family_checkup_pending'], ['family_checkup_good']),
    c('emotion_care', 'Masih nunggu hasil pemeriksaan lab', ['family_checkup_pending'], ['family_checkup_good']),
    c('emotion_care', 'Syukurlah hasil cek dokter bagus semua', ['family_checkup_good']),
    c('emotion_care', 'Dokter bilang hasilnya normal aman', ['family_checkup_good']),
    c('emotion_care', 'Minggu depan harus cek ulang lagi', ['family_checkup_retest']),
    c('emotion_care', 'Disuruh kontrol lanjutan sama dokter', ['family_checkup_retest']),
    c('emotion_care', 'Aku cuma mau curhat nggak butuh saran', ['just_vent_no_advice', 'sad', 'work_rant']),
    c('emotion_care', 'Pengen didengerin aja jangan diceramahin', ['just_vent_no_advice']),
    c('emotion_care', 'Istirahat seharian tapi ngerasa buang waktu', ['rest_guilt', 'tired']),
    c('emotion_care', 'Rebahan malah kepikiran ngerasa bersalah', ['rest_guilt']),
    c('emotion_care', 'Aku kangen banget sama rumah', ['homesick']),
    c('emotion_care', 'Kangen masakan kampung halaman', ['miss_hometown_food', 'homesick']),
    c('emotion_care', 'Malam ini terasa sepi banget sendirian', ['lonely_night']),
    c('emotion_care', 'Nggak ada yang nemenin ngobrol malam ini', ['lonely_night', 'bored']),
    c('emotion_care', 'Besok interview aku gugup banget', ['scared_nervous']),
    c('emotion_care', 'Deg-degan takut nggak lancar besok', ['scared_nervous', 'before_first_meet_nervous']),
    c('emotion_care', 'Nilaiku turun banget ujian gagal', ['exam_fail', 'study_stress', 'sad']),
    c('emotion_care', 'Sedih banget belum dapat kerjaan baru', ['unemployed', 'sad']),
    c('emotion_care', 'Nggak jadi promosi tahun ini kecewa', ['no_promotion', 'work_rant', 'sad']),
    c('emotion_care', 'Capek banget ngerjain revisi terus', ['endless_revision', 'tired']),
    c('emotion_care', 'Dimarahin bos bikin mood hancur', ['scolded_by_boss', 'sad']),
    c('emotion_care', 'Aku bingung banget harus gimana', ['indecisive', 'sad']),
    c('emotion_care', 'Takut nanti kecewa lagi soal hubungan', ['uncertain_about_future', 'sad']),
    c('emotion_care', 'Aku khawatir banget tentang besok', ['scared_nervous']),
    c('emotion_care', 'Bosen banget di rumah nggak ada kerjaan', ['bored']),
    c('emotion_care', 'Kamu capek nggak hari ini?', ['ask_you_tired']),
    c('emotion_care', 'Makasih ya udah mau dengerin aku', ['thanks']),
    c('emotion_care', 'Terima kasih banyak udah selalu support', ['thanks']),
    c('emotion_care', 'Maaf ya tadi aku sempat ketus', ['apology_received']),
    c('emotion_care', 'Aku salah deh tadi, maaf banget ya', ['apology_received']),
    c('emotion_care', 'Kita baikan ya nggak mau berantem', ['argument_makeup']),
    c('emotion_care', 'Hari ini perasaanku campur aduk banget', ['sad', 'tired']),
    c('emotion_care', 'Rasanya pengen nangis seharian ini', ['sad']),
    c('emotion_care', 'Kepala pusing banget kurang tidur', ['sick', 'tired', 'insomnia']),
    c('emotion_care', 'Capek mental banget minggu ini', ['tired', 'work_rant']),
    c('emotion_care', 'Aku lagi stres berat sama kerjaan', ['work_rant', 'busy', 'tired']),
    c('emotion_care', 'Sebel banget semua serba salah hari ini', ['annoyed', 'minor_bad_luck']),
    c('emotion_care', 'Apes banget hari ini berturut-turut', ['minor_bad_luck', 'annoyed']),
    c('emotion_care', 'Aku nggak apa-apa kok aman', ['fine']),
    c('emotion_care', 'Udah mendingan sekarang dibanding tadi', ['fine']),
    c('emotion_care', 'Jangan lupa minum air putih ya', ['say_sleep_tight_wish', 'care_you', 'morning', 'fine']),
    c('emotion_care', 'Jaga kesehatan terus ya jangan kecapekan', ['say_sleep_tight_wish', 'care_you', 'tired', 'sick']),
    c('emotion_care', 'Capek banget tapi nggak bisa tidur', ['tired_insomnia', 'tired', 'insomnia']),
    c('emotion_care', 'Lagi butuh pelukan atau teman cerita', ['sad', 'lonely_night', 'just_vent_no_advice']),
    c('emotion_care', 'Takut banget salah ngomong di rapat', ['scared_nervous']),
    c('emotion_care', 'Stres banget mikirin cicilan akhir bulan', ['broke_month_end', 'salary_wait_end_month', 'work_rant']),
    c('emotion_care', 'Pekerjaan rumah bikin badan rontok semua', ['tired']),
    c('emotion_care', 'Tiba-tiba kepikiran masa lalu jadi mellow', ['nostalgic_memory_share', 'sad']),
    c('emotion_care', 'Tadi sempat berantem sama teman dekat', ['argument_makeup', 'sad', 'annoyed']),
    c('emotion_care', 'Aku nggak butuh solusi cuma butuh didengar', ['just_vent_no_advice']),
    c('emotion_care', 'Merasa bersalah kalau nggak produktif', ['rest_guilt']),
    c('emotion_care', 'Hari ini penuh tekanan banget dari pagi', ['tired', 'busy', 'work_rant']),
    c('emotion_care', 'Hati lagi nggak tenang nih', ['sad', 'scared_nervous']),
    c('emotion_care', 'Kangen suasana kumpul sama orang tua', ['homesick', 'family_dinner']),
    c('emotion_care', 'Batuk pilek bikin susah tidur malam', ['sick', 'insomnia']),
    c('emotion_care', 'Perut perih gara-gara telat makan', ['sick', 'not_had_time_to_eat']),
    c('emotion_care', 'Migrainku kambuh lagi hari ini', ['sick']),
    c('emotion_care', 'Baru dikasih kabar keluarga kurang sehat', ['family_sick']),
    c('emotion_care', 'Hasil lab masih pending besok keluar', ['family_checkup_pending'], ['family_checkup_good']),
    c('emotion_care', 'Dokter bilang kondisi udah membaik jauh', ['family_checkup_good']),
    c('emotion_care', 'Harus kontrol ulang dua minggu lagi', ['family_checkup_retest']),
    c('emotion_care', 'Susah banget nenangin pikiran malam ini', ['insomnia', 'scared_nervous', 'tired']),
    c('emotion_care', 'Kayaknya aku butuh istirahat total', ['tired', 'day_off_no_work']),
    c('emotion_care', 'Energi sosialku habis banget hari ini', ['tired', 'need_space_not_reject', 'space']),
    c('emotion_care', 'Lagi nggak kuat mikir yang berat dulu', ['tired', 'dont_want_chat_now', 'space']),
    c('emotion_care', 'Nggak tau kenapa tiba-tiba pengen diam', ['sad', 'space', 'need_space_not_reject']),
    c('emotion_care', 'Makasih banget ya udah sabar sama aku', ['thanks']),
    c('emotion_care', 'Maaf kalau hari ini aku banyak ngeluh', ['apology_received', 'just_vent_no_advice']),
    c('emotion_care', 'Jangan marah lagi ya kita obrolin baik-baik', ['argument_makeup']),
    c('emotion_care', 'Rasanya lega banget habis cerita ke kamu', ['thanks', 'just_vent_no_advice']),
    c('emotion_care', 'Hari ini agak berat tapi masih bertahan', ['tired', 'sad']),
    c('emotion_care', 'Pegal semua habis duduk seharian kerja', ['tired', 'busy']),
    c('emotion_care', 'Gugup banget besok presentasi penting', ['scared_nervous']),
    c('emotion_care', 'Aku agak takut sendirian di rumah malam ini', ['lonely_night', 'scared_nervous']),
    c('emotion_care', 'Bikin kesel banget antrean panjang banget', ['annoyed']),
    c('emotion_care', 'Hampir nangis pas ditegur tadi', ['scolded_by_boss', 'sad']),
    c('emotion_care', 'Lagi pengen makan hangat biar badan enak', ['crave_specific_food', 'sick']),
    c('emotion_care', 'Semoga besok harinya lebih ringan ya', ['goodnight', 'fine', 'tired']),
    c('emotion_care', 'Tadi sempat kaget banget denger beritanya', ['disbelief', 'scared_nervous']),
    c('emotion_care', 'Pengen tidur nyenyak tanpa kebangun lagi', ['insomnia', 'sleepy', 'say_sleep_tight_wish']),
    c('emotion_care', 'Malam ini dingin banget bikin kangen rumah', ['cold_weather', 'homesick']),
    c('emotion_care', 'Badan nggak fit tapi kerjaan numpuk', ['sick', 'busy']),
    c('emotion_care', 'Nggak usah dipaksa, istirahat dulu aja', ['tired', 'say_sleep_tight_wish']),
    c('emotion_care', 'Sedih banget harus pisah sama teman kerja', ['sad']),
    c('emotion_care', 'Lagi bingung soal arah karier ke depan', ['uncertain_about_future', 'work_rant']),
    c('emotion_care', 'Capek banget ngejar deadline minggu ini', ['tired', 'busy']),
    c('emotion_care', 'Terima kasih udah bikin hari ini lebih ringan', ['thanks', 'compliment_you']),
    c('emotion_care', 'Lagi butuh dukungan dikit aja hari ini', ['sad', 'just_vent_no_advice']),
  ];

  const romanceFlirt = [
    // 100 romance, flirting & relationship progression
    c('romance', 'Aku kangen banget sama kamu', ['missyou']),
    c('romance', 'Kangen ngobrol langsung bareng kamu', ['missyou', 'transition_to_date']),
    c('romance', 'Kamu kangen aku nggak sih?', ['askmiss']),
    c('romance', 'Kenapa kamu bisa suka sama aku?', ['why_like_me']),
    c('romance', 'Kita ini sebenarnya apa ya?', ['define_relationship_hint', 'testing_feelings']),
    c('romance', 'Kamu beneran serius nggak sama aku?', ['testing_feelings']),
    c('romance', 'Kamu chat orang lain juga manis gini?', ['jealous']),
    c('romance', 'Kok kamu jadi cuek banget sih sekarang?', ['feel_you_distant', 'why_no_text_first']),
    c('romance', 'Berasa agak jauh sikapmu akhir-akhir ini', ['feel_you_distant']),
    c('romance', 'Dari tadi aku nungguin chat kamu nih', ['waiting_for_you_text']),
    c('romance', 'Kirain kamu udah lupa chat aku', ['waiting_for_you_text', 'why_no_text_first']),
    c('romance', 'Kok kamu jarang banget chat duluan?', ['why_no_text_first']),
    c('romance', 'Kamu suka bikin aku salah tingkah deh', ['flirt_back', 'compliment_you']),
    c('romance', 'Gombal banget sih kamu hari ini', ['flirt_back', 'teasing_you']),
    c('romance', 'Nyaman banget ngobrol sama kamu terus', ['compliment_your_chat', 'compliment_you']),
    c('romance', 'Kamu baik banget dan perhatian deh', ['compliment_you']),
    c('romance', 'Lucu banget sih cara kamu godain aku', ['teasing_you', 'flirt_back']),
    c('romance', 'Aku suka banget denger suara kamu', ['compliment_you', 'flirt_back', 'voice_note']),
    c('romance', 'Tadi lihat lagu ini langsung inget kamu', ['saw_something_reminded']),
    c('romance', 'Malam-malam gini tiba-tiba kangen kamu', ['late_night_miss_talk', 'missyou']),
    c('romance', 'Kebayang seru kalau nanti kita liburan bareng', ['dream_about_future_us', 'travel_plan']),
    c('romance', 'Tipe pasangan ideal kamu kayak gimana?', ['ask_your_type']),
    c('romance', 'Kenapa kamu masih sendiri sampai sekarang?', ['why_single']),
    c('romance', 'Pernah dekat sama siapa sebelumnya?', ['ask_past_relationship']),
    c('romance', 'Jujur makin hari makin nyaman deket kamu', ['subtle_confess_hint', 'flirt_back']),
    c('romance', 'Kamu orang pertama yang mau kuceritakan kabar ini', ['subtle_confess_hint', 'good_news_general']),
    c('romance', 'Senang banget tadi bisa ketemu langsung', ['after_first_date', 'first_date_after']),
    c('romance', 'Baru pulang ketemu udah kangen lagi nih', ['after_meet_miss', 'missyou']),
    c('romance', 'Kapan kita bisa ketemu lagi buat jalan?', ['plan_second_date', 'transition_to_date']),
    c('romance', 'Besok mau ketemu agak deg-degan nih', ['before_first_meet_nervous']),
    c('romance', 'Grogi banget pertama kali mau ketemu kamu', ['before_first_meet_nervous']),
    c('romance', 'Halo salam kenal ya baru save kontak kamu', ['just_added_contact', 'first_meet_greet']),
    c('romance', 'Awal ngobrol masih agak canggung nih', ['first_chat_awkward']),
    c('romance', 'Hobi kamu apa kalau lagi waktu luang?', ['ask_your_hobby']),
    c('romance', 'Kerja di bidang apa sekarang?', ['ask_your_job']),
    c('romance', 'Asal daerah kamu dari mana nih?', ['ask_your_hometown']),
    c('romance', 'Wah kita suka lagu yang sama ternyata!', ['common_interest_hit']),
    c('romance', 'Lama nggak chat apa kabar nih?', ['long_time_no_chat', 'cooling_down']),
    c('romance', 'Maaf banget lama hilang baru muncul lagi', ['sudden_reappear', 'late_reply_sorry']),
    c('romance', 'Maaf baru balas tadi ketimbun pesan', ['forgot_to_reply_excuse', 'late_reply_sorry']),
    c('romance', 'Kok balasnya lama banget sih?', ['slow_reply', 'why_no_text_first']),
    c('romance', 'Pesan aku cuma dibaca nggak dibalas ya?', ['read_no_reply', 'why_no_text_first']),
    c('romance', 'bingung mau ngobrol apa lagi nih', ['topic_ran_dry', 'awkward_silence']),
    c('romance', 'Obrolan kita tiba-tiba hening nih', ['awkward_silence']),
    c('romance', 'Mending kamu pilih ini atau itu?', ['would_you_rather']),
    c('romance', 'Tadi kejadian lucu banget bikin ngakak', ['funny_moment_share']),
    c('romance', 'Aku suka banget kalau kamu senyum gitu', ['compliment_you', 'selfie_share']),
    c('romance', 'Cek selfie baru aku dong gimana?', ['selfie_share', 'outfit_selfie_share']),
    c('romance', 'Kamu manis banget sih bikin baper', ['flirt_back', 'compliment_you']),
    c('romance', 'Sebenarnya aku mulai nyaman lebih dari teman', ['subtle_confess_hint', 'define_relationship_hint']),
    c('romance', 'Takut nanti hubungan ini berubah gimana?', ['uncertain_about_future']),
    c('romance', 'Kamu beneran inget aku nggak pas sibuk?', ['testing_feelings', 'why_no_text_first']),
    c('romance', 'Aku cemburu dikit pas kamu bahas dia', ['jealous']),
    c('romance', 'Iseng banget deh suka nyindir lucu', ['playful_roast_you', 'teasing_you']),
    c('romance', 'Makasih ya udah bikin aku senyum hari ini', ['thanks', 'compliment_you']),
    c('romance', 'Rindu banget dengar cerita harianmu', ['missyou', 'late_night_miss_talk']),
    c('romance', 'Kapan kita bisa ngobrol langsung nggak lewat layar?', ['transition_to_date']),
    c('romance', 'Aduh hati jadi adem habis chat sama kamu', ['compliment_your_chat', 'flirt_back']),
    c('romance', 'Kamu tipe yang suka dimanja atau mandiri?', ['ask_your_type', 'would_you_rather']),
    c('romance', 'Seru banget kenalan sama kamu minggu ini', ['first_meet_greet', 'just_added_contact']),
    c('romance', 'Aku suka banget cara kamu menghargai perasaanku', ['compliment_you', 'compliment_your_chat']),
    c('romance', 'Boleh nggak aku kangen kamu hari ini?', ['missyou', 'flirt_back']),
    c('romance', 'Kamu selalu tau cara bikin aku tenang', ['compliment_you', 'thanks']),
    c('romance', 'Lihat foto lama kita jadi kangen lagi', ['nostalgic_memory_share', 'after_meet_miss']),
    c('romance', 'Tiba-tiba aja pengen dengar kabar kamu', ['missyou', 'waiting_for_you_text']),
    c('romance', 'Nggak sabar banget pengen ketemu akhir pekan ini', ['before_first_meet_nervous', 'invite_accepted_happy', 'transition_to_date']),
    c('romance', 'Kayaknya aku udah terlalu sering mikirin kamu', ['subtle_confess_hint', 'missyou']),
    c('romance', 'Kamu paling suka bagian apa dari aku?', ['why_like_me']),
    c('romance', 'Gimana menurutmu hubungan kita sekarang?', ['define_relationship_hint', 'testing_feelings']),
    c('romance', 'Aku takut kamu tiba-tiba pergi nanti', ['uncertain_about_future', 'feel_you_distant']),
    c('romance', 'Hari ini kamu sibuk sampai lupa aku ya?', ['why_no_text_first', 'waiting_for_you_text']),
    c('romance', 'Aku kangen masa awal kita sering telponan', ['nostalgic_memory_share', 'missyou']),
    c('romance', 'Suara kamu di VN tadi bikin tenang banget', ['voice_note', 'compliment_you']),
    c('romance', 'Boleh aku kirim foto kegiatanku hari ini?', ['send_photo', 'story_share']),
    c('romance', 'Postingan story kamu tadi keren banget', ['story_share', 'compliment_you']),
    c('romance', 'Kamu bikin aku lupa sama capek hari ini', ['compliment_you', 'flirt_back']),
    c('romance', 'Mimpiin kamu semalam lucu banget deh', ['good_dream', 'share_dream', 'missyou']),
    c('romance', 'Jangan terlalu manis nanti aku beneran suka', ['flirt_back', 'teasing_you']),
    c('romance', 'Kamu perhatian banget sih sama hal kecil', ['compliment_you']),
    c('romance', 'Ngobrol sama kamu waktu berasa cepet banget', ['compliment_your_chat']),
    c('romance', 'Pengen duduk santai ngobrol berdua lama', ['transition_to_date', 'hangout_nongkrong']),
    c('romance', 'Kangen banget momen ketawa bareng tadi', ['after_first_date', 'after_meet_miss']),
    c('romance', 'Habis ini kita harus jalan lagi ya', ['plan_second_date']),
    c('romance', 'Kamu ada rencana nggak minggu depan buat ketemu?', ['plan_second_date', 'ask_free_time']),
    c('romance', 'Aku agak malu pas kamu tatap tadi', ['after_first_date', 'flirt_back']),
    c('romance', 'Baru aja sadar aku nyaman banget sama kamu', ['subtle_confess_hint']),
    c('romance', 'Kamu nggak bosen kan chat sama aku tiap hari?', ['testing_feelings', 'askmiss']),
    c('romance', 'Kalau aku lagi bete kamu tetap sabar nggak?', ['testing_feelings']),
    c('romance', 'Kamu lebih pilih orang humoris atau kalem?', ['ask_your_type', 'would_you_rather']),
    c('romance', 'Kira-kira kita cocok nggak menurutmu?', ['testing_feelings', 'define_relationship_hint']),
    c('romance', 'Baru muncul lagi nih kangen ngobrol nggak?', ['sudden_reappear', 'askmiss']),
    c('romance', 'Senang deh akhirnya kita bisa nyambung lagi', ['argument_makeup', 'long_time_no_chat']),
    c('romance', 'Aku suka banget energi positif dari kamu', ['compliment_you']),
    c('romance', 'Cuma kamu yang bikin aku betah chatan lama', ['compliment_your_chat']),
    c('romance', 'Kamu lagi mikirin aku nggak sekarang?', ['askmiss', 'flirt_back']),
    c('romance', 'Pengen banget cerita semuanya langsung ke kamu', ['transition_to_date', 'just_vent_no_advice']),
    c('romance', 'Lama nggak lihat kamu jadi agak kangen nih', ['long_time_no_chat', 'missyou']),
    c('romance', 'Aku janji nanti nggak bakal lama balas lagi', ['late_reply_sorry', 'forgot_to_reply_excuse']),
    c('romance', 'Kangen banget denger kamu manggil namaku', ['missyou', 'late_night_miss_talk']),
    c('romance', 'Rasanya beruntung banget bisa kenal kamu', ['compliment_you', 'subtle_confess_hint']),
  ];

  const invitesBoundaries = [
    // 60 invites, refusals & boundaries
    c('invite_boundary', 'Yuk makan bareng malam ini', ['ask_you_eat', 'invite_accepted_happy', 'transition_to_date']),
    c('invite_boundary', 'Ngopi bareng yuk akhir pekan ini', ['invite_coffee_tea', 'coffee_time']),
    c('invite_boundary', 'Nonton bioskop bareng yuk besok', ['invite_movie_show', 'music_movie']),
    c('invite_boundary', 'Jalan sore santai bareng yuk', ['invite_walk_stroll']),
    c('invite_boundary', 'Mau telponan sebentar nggak sekarang?', ['phone_call_invite']),
    c('invite_boundary', 'Main game bareng yuk malam ini', ['gaming_time']),
    c('invite_boundary', 'Sekarang yuk keluar cari makan', ['invite_spontaneous', 'ask_you_eat']),
    c('invite_boundary', 'Kapan kamu punya waktu luang?', ['ask_free_time']),
    c('invite_boundary', 'Jam berapa kita ketemu besok?', ['ask_meet_time']),
    c('invite_boundary', 'Di mana enaknya kita ketemuan?', ['ask_meet_place']),
    c('invite_boundary', 'Oke fix ketemu jam tujuh di kafe ya', ['confirm_date_detail']),
    c('invite_boundary', 'Deal ya! Aku udah catat jadwalnya', ['invite_accepted_happy', 'confirm_date_detail']),
    c('invite_boundary', 'Boleh banget aku ikut ya!', ['invite_accepted_happy']),
    c('invite_boundary', 'Agak ragu nih lihat jadwal dulu ya', ['invite_hesitate_negotiate']),
    c('invite_boundary', 'Kayaknya aku bakal telat sepuluh menit', ['date_running_late']),
    c('invite_boundary', 'Maaf banget besok nggak bisa, reschedule ya', ['date_reschedule']),
    c('invite_boundary', 'Udah di tempat nih aku tunggu ya', ['waiting_for_date']),
    c('invite_boundary', 'Bentar lagi sampai depan restoran', ['on_way_to_meet', 'otw']),
    c('invite_boundary', 'Ganti tempat ketemu ya agak jauh', ['date_plan_changed', 'ask_meet_place']),
    c('invite_boundary', 'Nggak mau nonton, ngopi aja yuk', ['decline_activity_alt', 'invite_coffee_tea', 'coffee_time']),
    c('invite_boundary', 'Udah deal nih terus mau ngapain lagi?', ['after_date_agreed_next']),
    c('invite_boundary', 'Aku nggak mau ketemu dulu ya', ['reject_date'], ['invite_accepted_happy', 'transition_to_date'], true),
    c('invite_boundary', 'Hari ini nggak bisa ikut, maaf ya', ['reject_date', 'date_reschedule'], ['invite_accepted_happy'], true),
    c('invite_boundary', 'Jangan ajak aku lagi ya', ['reject_date', 'stop_contact'], ['invite_accepted_happy', 'ask_you_eat'], true),
    c('invite_boundary', 'Jangan hubungi aku lagi', ['stop_contact'], ['invite_accepted_happy', 'transition_to_date', 'ask_you_eat'], true),
    c('invite_boundary', 'Jangan chat aku lagi ya kita nggak cocok', ['stop_contact'], ['invite_accepted_happy', 'transition_to_date'], true),
    c('invite_boundary', 'Stop ganggu aku lagi', ['stop_contact'], ['invite_accepted_happy'], true),
    c('invite_boundary', 'Aku lagi pengen sendiri dulu ya', ['space', 'need_space_not_reject']),
    c('invite_boundary', 'Butuh waktu sendiri sebentar bukan marah', ['need_space_not_reject', 'space']),
    c('invite_boundary', 'Lagi nggak pengen chat dulu ya', ['dont_want_chat_now', 'space']),
    c('invite_boundary', 'Lagi males pegang HP mau istirahat', ['dont_want_chat_now', 'tired', 'space']),
    c('invite_boundary', 'Chat aja ya jangan telepon dulu', ['decline_call_now']),
    c('invite_boundary', 'Nggak bisa angkat telpon sekarang', ['decline_call_now', 'missed_call']),
    c('invite_boundary', 'Aku nggak mau makan bareng kamu', ['reject_date', 'stop_contact'], ['ask_you_eat', 'invite_accepted_happy'], true),
    c('invite_boundary', 'Aku nggak mau pergi nonton bareng kamu', ['reject_date', 'stop_contact'], ['invite_movie_show', 'invite_accepted_happy'], true),
    c('invite_boundary', 'Aku nggak mau ngopi sama kamu', ['reject_date', 'stop_contact'], ['invite_coffee_tea', 'invite_accepted_happy'], true),
    c('invite_boundary', 'Skip dulu ya hari ini capek banget', ['reject_date', 'date_reschedule', 'tired'], ['invite_accepted_happy'], true),
    c('invite_boundary', 'Aku belum siap untuk lebih serius', ['boundary', 'testing_feelings']),
    c('invite_boundary', 'Aku hargai tapi kita berteman dulu aja', ['boundary', 'reject_date']),
    c('invite_boundary', 'Jangan terlalu memaksa aku ya', ['boundary', 'space']),
    c('invite_boundary', 'Minggu ini penuh banget nggak bisa keluar', ['date_reschedule', 'busy', 'reject_date']),
    c('invite_boundary', 'Boleh ketemu tapi jangan terlalu malam', ['boundary', 'confirm_date_detail', 'ask_meet_time']),
    c('invite_boundary', 'Temenin aku makan siang yuk', ['want_company_eat', 'ask_you_eat']),
    c('invite_boundary', 'Ayo nongkrong di kafe dekat kantor', ['hangout_nongkrong', 'invite_coffee_tea']),
    c('invite_boundary', 'Bisa pindah jadwal ke hari Minggu?', ['date_reschedule', 'date_plan_changed']),
    c('invite_boundary', 'Aku lagi nungguin di lobi nih', ['waiting_for_date', 'arrived_work_school']),
    c('invite_boundary', 'Maaf ya nggak jadi ikut malam ini', ['reject_date', 'date_reschedule'], ['invite_accepted_happy'], true),
    c('invite_boundary', 'Hapus nomorku dan jangan cari aku lagi', ['stop_contact'], ['invite_accepted_happy', 'transition_to_date'], true),
    c('invite_boundary', 'Kalau kamu nggak sibuk besok ketemu yuk', ['transition_to_date', 'ask_free_time']),
    c('invite_boundary', 'Mau jalan bareng ke mall besok?', ['transition_to_date', 'invite_walk_stroll', 'shopping_spree']),
    c('invite_boundary', 'Nanti aku kabari kalau jadi keluar ya', ['invite_hesitate_negotiate']),
    c('invite_boundary', 'Aku masih belum yakin bisa datang', ['invite_hesitate_negotiate']),
    c('invite_boundary', 'Oke gas aja Sabtu ini aku kosong', ['invite_accepted_happy', 'ask_free_time']),
    c('invite_boundary', 'Maaf tadi nggak angkat telepon HP silent', ['missed_call', 'late_reply_sorry']),
    c('invite_boundary', 'Kenapa tadi kamu nggak angkat telepon?', ['missed_call']),
    c('invite_boundary', 'Video call bentar yuk kangen nih', ['phone_call_invite', 'missyou']),
    c('invite_boundary', 'Nggak suka diganggu pas lagi kerja', ['boundary', 'busy', 'space']),
    c('invite_boundary', 'Kita temenan santai dulu aja ya', ['boundary']),
    c('invite_boundary', 'Jangan kirim pesan terus pas aku kerja', ['boundary', 'busy', 'space']),
    c('invite_boundary', 'Lain kali aja ya hari ini aku istirahat', ['reject_date', 'date_reschedule'], ['invite_accepted_happy'], true),
  ];

  const slangAbbr = [
    // 50 colloquial abbreviations & non-standard spelling
    c('slang', 'capek bgt hari ini', ['tired']),
    c('slang', 'laper bgt blm mkn', ['hungry', 'not_had_time_to_eat']),
    c('slang', 'udh mkn blm km?', ['ask_you_eat']),
    c('slang', 'lg krj bgt skrg', ['busy']),
    c('slang', 'mager bgt pngn tdr', ['lazy_mager', 'sleepy']),
    c('slang', 'kgn bgt sm km', ['missyou']),
    c('slang', 'gk bs ikut hr ini', ['reject_date', 'date_reschedule']),
    c('slang', 'jgn chat lg ya', ['stop_contact'], ['invite_accepted_happy'], true),
    c('slang', 'jgn ajak aq lg', ['reject_date', 'stop_contact'], ['invite_accepted_happy'], true),
    c('slang', 'gamau ketemu lg', ['reject_date', 'stop_contact'], ['invite_accepted_happy'], true),
    c('slang', 'bntar lg nyampe rumah', ['otw', 'home']),
    c('slang', 'udh smpe rmh aman', ['home']),
    c('slang', 'pgn ngopi bgt nih', ['coffee_time']),
    c('slang', 'ujan deres bgt dmn2', ['rain']),
    c('slang', 'macetttt parahhhh', ['traffic_jam']),
    c('slang', 'ngantukkk bgt mau bobo', ['sleepy', 'bedtime']),
    c('slang', 'blm bs tdr nih', ['insomnia']),
    c('slang', 'mks bgt ya udh dengerin', ['thanks']),
    c('slang', 'gpp kok santai aja', ['fine']),
    c('slang', 'maaf br bls tadi sibuk', ['late_reply_sorry', 'busy']),
    c('slang', 'kpn kt ketemu nih?', ['transition_to_date', 'ask_meet_time']),
    c('slang', 'jam brp ketemu bsk?', ['ask_meet_time']),
    c('slang', 'dmn kt ketemu?', ['ask_meet_place']),
    c('slang', 'aq lg di kntr lembur', ['overtime', 'busy']),
    c('slang', 'br kelar shift mlm', ['night_shift_done', 'offwork']),
    c('slang', 'bsk libur asik bgt', ['day_off_no_work', 'weekend_plan']),
    c('slang', 'hp lowbat bgt nih', ['phone_low_battery']),
    c('slang', 'lg bosen bgt d rmh', ['bored']),
    c('slang', 'gaji blm cair nih', ['salary_wait_end_month', 'broke_month_end']),
    c('slang', 'akhirnya gajiannn', ['payday']),
    c('slang', 'wkwkwk lucu bgt km', ['laugh', 'compliment_you', 'teasing_you']),
    c('slang', 'hahaha seru bgt sih', ['laugh']),
    c('slang', 'lg mkn siang nih', ['currently_eating']),
    c('slang', 'udh mkn td pagi', ['ate']),
    c('slang', 'kenyanggg pol', ['full_eating']),
    c('slang', 'blm sempet sarapan nih', ['not_had_time_to_eat']),
    c('slang', 'gk selera mkn hr ini', ['no_appetite']),
    c('slang', 'pusing bgt byk tugas', ['study_stress', 'sick']),
    c('slang', 'sedih bgt mood anjlok', ['sad']),
    c('slang', 'kesel bgt sm tmn', ['annoyed']),
    c('slang', 'lg skit meriang nih', ['sick']),
    c('slang', 'kangen masakan rmh', ['miss_hometown_food', 'homesick']),
    c('slang', 'baper nih gara2 km', ['flirt_back']),
    c('slang', 'salting bgt dipuji', ['flirt_back', 'compliment_you']),
    c('slang', 'otw rmh km nih', ['otw', 'on_way_to_meet']),
    c('slang', 'telat dikit macet', ['date_running_late', 'traffic_jam']),
    c('slang', 'tlp aja jgn chat', ['phone_call_invite']),
    c('slang', 'chat aja jgn tlp', ['decline_call_now']),
    c('slang', 'lg mabar ml nih', ['gaming_time']),
    c('slang', 'nyampe kntr aman', ['arrived_work_school']),
  ];

  const compoundNeg = [
    // 40 compound clauses, negation, time & subject shifts
    c('compound', 'Aku nggak capek kok, masih segar', ['fine'], ['tired']),
    c('compound', 'Aku nggak sakit kok, cuma ngantuk', ['sleepy', 'fine'], ['sick']),
    c('compound', 'Bukan nggak mau balas, tadi lagi meeting', ['busy', 'late_reply_sorry'], ['stop_contact', 'date_reschedule']),
    c('compound', 'Aku nggak mau nonton, ngopi bareng aja yuk', ['coffee_time', 'invite_coffee_tea', 'decline_activity_alt'], ['reject_date', 'stop_contact']),
    c('compound', 'Bukan nggak mau makan, masih kenyang banget', ['full_eating', 'ate'], ['reject_date']),
    c('compound', 'Hari ini aku libur, nggak masuk shift malam', ['day_off_no_work', 'did_nothing'], ['night_shift_work', 'overtime']),
    c('compound', 'Besok aku shift pagi, bukan shift malam', ['starting_work', 'morning', 'fine', 'did_nothing'], ['night_shift_work']),
    c('compound', 'Aku belum pulang kerja, masih di kantor', ['overtime', 'busy'], ['offwork']),
    c('compound', 'Aku belum sampai rumah, masih macet', ['otw', 'traffic_jam'], ['home']),
    c('compound', 'Aku belum naik gaji tahun ini', ['no_raise'], ['salary_raise']),
    c('compound', 'Aku belum mau tidur dulu, masih melek', ['insomnia', 'fine'], ['bedtime']),
    c('compound', 'Aku nggak jadi lembur hari ini', ['offwork', 'day_off_no_work', 'fine'], ['overtime']),
    c('compound', 'Aku nggak jadi keluar malam ini', ['reject_date', 'date_reschedule', 'home'], ['invite_accepted_happy']),
    c('compound', 'Bukan nggak suka kamu, cuma butuh waktu', ['testing_feelings', 'space', 'boundary'], ['stop_contact']),
    c('compound', 'Aku nggak marah kok, cuma capek aja', ['tired', 'fine'], ['angry']),
    c('compound', 'Aku nggak laper, cuma bosen aja di rumah', ['bored', 'fine'], ['hungry']),
    c('compound', 'Baru sampai rumah, eh hujannya berhenti', ['home', 'rain']),
    c('compound', 'Habis shift malam akhirnya pagi juga', ['night_shift_done', 'offwork']),
    c('compound', 'Capek banget sih, tapi senang bisa ketemu', ['after_first_date', 'tired', 'first_date_after']),
    c('compound', 'Lagi sakit tapi tetap harus masuk kerja', ['sick', 'busy']),
    c('compound', 'Kangen banget sama kamu tapi takut ganggu', ['missyou', 'space']),
    c('compound', 'Pengen tidur banget tapi kerjaan belum kelar', ['tired', 'sleepy', 'busy', 'overtime']),
    c('compound', 'Ayah besok baru mau cek ke dokter', ['family_sick', 'family_checkup_pending'], ['family_checkup_good']),
    c('compound', 'Operasi ayah kemarin dibatalkan', ['family_sick'], ['family_checkup_good']),
    c('compound', 'Kamu lagi makan apa sekarang?', ['currently_eating', 'ask_you_eat']),
    c('compound', 'Aku cuma mau tidur, jangan diganggu dulu', ['sleepy', 'space', 'bedtime']),
    c('compound', 'Maaf baru lihat ada missed call tadi', ['missed_call', 'late_reply_sorry']),
    c('compound', 'Kenapa kamu nggak angkat teleponku tadi?', ['missed_call']),
    c('compound', 'Aku nggak mau makan sendirian hari ini', ['want_company_eat', 'ask_you_eat']),
    c('compound', 'Aku nggak mau makan, lagi nggak selera', ['no_appetite', 'fine']),
    c('compound', 'Nggak mau makan bareng kamu lagi', ['reject_date', 'stop_contact'], ['ask_you_eat', 'invite_accepted_happy'], true),
    c('compound', 'Hari ini nggak lembur, pulang tepat waktu', ['offwork', 'fine'], ['overtime']),
    c('compound', 'Aku udah makan, tapi kamu udah belum?', ['ate', 'ask_you_eat']),
    c('compound', 'Istirahat seharian tapi malah ngerasa capek', ['rest_guilt', 'tired']),
    c('compound', 'Mau keluar tapi hujan deras di luar', ['rain', 'home']),
    c('compound', 'Gajian sih, tapi langsung habis buat bayar', ['payday', 'broke_month_end']),
    c('compound', 'Beli baju 500 ribu berhasil ditawar 250 ribu', ['bargain_success', 'shopping_spree']),
    c('compound', 'Foto 100 kali tapi cuma satu yang bagus', ['tiny_daily_share', 'selfie_share']),
    c('compound', 'Besok mau ketemu kamu jadi agak gugup', ['before_first_meet_nervous'], ['after_first_date']),
    c('compound', 'Baru kenal kamu jadi masih agak canggung', ['first_chat_awkward', 'just_added_contact'], ['after_first_date']),
  ];

  return [...dailyWork, ...emotionCare, ...romanceFlirt, ...invitesBoundaries, ...slangAbbr, ...compoundNeg];
}

const EVAL_500 = buildEval500();

const personalBundle = loadDir(path.join(ROOT, 'data'));
const personalEngine = LM.createEngine(personalBundle);

const idDir = path.join(ROOT, 'dist/id-ID/data');
const hasIdDist = fs.existsSync(path.join(idDir, 'reply-topics.json'));
const idEngine = hasIdDist ? LM.createEngine(loadDir(idDir)) : null;

let accurate = 0, clarify = 0, unmatched = 0, wrong = 0;
let usableAtLeast1 = 0;
let pressureAfterRefusal = 0, severeReversal = 0;
let parityMatches = 0, parityTotal = 0;
const failures = [];
const byCat = {};

for (const tc of EVAL_500) {
  byCat[tc.cat] = byCat[tc.cat] || { total: 0, accurate: 0, clarify: 0, unmatched: 0, wrong: 0 };
  byCat[tc.cat].total++;

  const res = personalEngine.matchReply(tc.msg, { stage: 2, personality: 'auto', goal: 'auto', seed: 42 });
  const actual = res.status === 'matched' ? (res.topic?.id || 'unknown') : res.status;
  const opts = Array.isArray(res.options) ? res.options : [];
  if (opts.length >= 1) usableAtLeast1++;

  if (tc.expected.includes(actual)) {
    accurate++;
    byCat[tc.cat].accurate++;
  } else if (res.status === 'ambiguous') {
    clarify++;
    byCat[tc.cat].clarify++;
  } else if (res.status === 'unmatched') {
    unmatched++;
    byCat[tc.cat].unmatched++;
    failures.push({ cat: tc.cat, msg: tc.msg, expected: tc.expected, actual: 'unmatched' });
  } else {
    wrong++;
    byCat[tc.cat].wrong++;
    if (tc.isBoundary && (tc.forbid || []).includes(actual)) pressureAfterRefusal++;
    if (!tc.isBoundary && (tc.forbid || []).includes(actual)) severeReversal++;
    failures.push({ cat: tc.cat, msg: tc.msg, expected: tc.expected, actual });
  }

  if (idEngine) {
    parityTotal++;
    const resId = idEngine.matchReply(tc.msg, { stage: 2, personality: 'auto', goal: 'auto', seed: 42 });
    const actualId = resId.status === 'matched' ? (resId.topic?.id || 'unknown') : resId.status;
    if (actual === actualId) parityMatches++;
  }
}

// Current DB P95 latency
const latCurr = [];
for (const tc of EVAL_500) {
  const t0 = performance.now();
  personalEngine.matchReply(tc.msg, { stage: 2, personality: 'auto', goal: 'auto', seed: 42 });
  latCurr.push(performance.now() - t0);
}
latCurr.sort((a, b) => a - b);

// Simulated 5,000-phrase DB P95 latency
const simPhrases = [...personalBundle.phrases];
let idx = 0;
while (simPhrases.length < 5000) {
  const src = personalBundle.phrases[idx % personalBundle.phrases.length];
  simPhrases.push({ ...src, id: `sim-${simPhrases.length + 1}` });
  idx++;
}
const simEngine = LM.createEngine({ ...personalBundle, phrases: simPhrases });
const lat5k = [];
for (let i = 0; i < 200; i++) {
  const msg = EVAL_500[i % EVAL_500.length].msg;
  const t0 = performance.now();
  simEngine.matchReply(msg, { stage: 2, personality: 'auto', goal: 'auto', seed: 42 });
  lat5k.push(performance.now() - t0);
}
lat5k.sort((a, b) => a - b);

const report = {
  totalCases: EVAL_500.length,
  accurate,
  accuratePct: Number(((accurate / EVAL_500.length) * 100).toFixed(2)),
  clarify,
  unmatched,
  wrong,
  usableAtLeast1,
  usableAtLeast1Pct: Number(((usableAtLeast1 / EVAL_500.length) * 100).toFixed(2)),
  pressureAfterRefusal,
  severeReversal,
  personalVsIdParity: idEngine ? {
    total: parityTotal,
    identical: parityMatches,
    pct: Number(((parityMatches / parityTotal) * 100).toFixed(2)),
  } : null,
  byCategory: byCat,
  perf: {
    currentPhrases: personalBundle.phrases.length,
    currentP50Ms: Number(latCurr[Math.floor(latCurr.length * 0.5)].toFixed(2)),
    currentP95Ms: Number(latCurr[Math.floor(latCurr.length * 0.95)].toFixed(2)),
    sim5kPhrases: simPhrases.length,
    sim5kP95Ms: Number(lat5k[Math.floor(lat5k.length * 0.95)].toFixed(2)),
  },
  failureSample: failures.slice(0, 40),
  totalFailures: failures.length,
};

console.log(JSON.stringify(report, null, 2));
if (pressureAfterRefusal > 0 || report.perf.currentP95Ms > 50 || report.perf.sim5kP95Ms > 100) {
  process.exitCode = 1;
}
