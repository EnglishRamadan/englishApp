// Worship tracker: the five daily prayers (on time / congregation / mosque) and a Quran
// listening plan that finishes before Ramadan. Pure data and logic; the screens are in app.js.
import { SURAH_DATA } from './qurandata.js';

const pad = (n) => String(n).padStart(2, '0');
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// ---------- dates (local day keys: YYYY-MM-DD) ----------
export function dayKey(d = new Date()) { const x = new Date(d); return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`; }
export function keyDate(key) { const [y, m, d] = String(key).split('-').map(Number); return new Date(y, m - 1, d, 12); }
export function addDays(key, n) { const d = keyDate(key); d.setDate(d.getDate() + n); return dayKey(d); }
export function daysBetween(a, b) { return Math.round((keyDate(b) - keyDate(a)) / 86400000); }
export function dayNameAr(key, today = dayKey()) {
  if (key === today) return 'النهاردة';
  if (key === addDays(today, -1)) return 'امبارح';
  return keyDate(key).toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' });
}

// ---------- prayers ----------
export const PRAYERS = [
  { key: 'fajr', ar: 'الفجر', api: 'Fajr' },
  { key: 'dhuhr', ar: 'الظهر', api: 'Dhuhr' },
  { key: 'asr', ar: 'العصر', api: 'Asr' },
  { key: 'maghrib', ar: 'المغرب', api: 'Maghrib' },
  { key: 'isha', ar: 'العشاء', api: 'Isha' },
];
export const PRAYER_STATUS = { ontime: '✅ في وقتها', late: '⏰ بعد وقتها', missed: '✖️ ما اتصلتش' };
// used until the real times for the user's city are known
export const FALLBACK_TIMES = { fajr: '05:00', dhuhr: '12:15', asr: '15:30', maghrib: '18:00', isha: '19:30' };
const mins = (hhmm) => { const [h, m] = String(hhmm || '').split(':').map(Number); return (h || 0) * 60 + (m || 0); };
export function prayerLabel(key, date) {
  const p = PRAYERS.find(x => x.key === key);
  return key === 'dhuhr' && date && keyDate(date).getDay() === 5 ? 'الجمعة' : (p ? p.ar : key);
}
// has this prayer's time come in?
export function prayerDue(date, key, now = new Date(), times = FALLBACK_TIMES) {
  const today = dayKey(now);
  if (date !== today) return date < today;
  return now.getHours() * 60 + now.getMinutes() >= mins(times?.[key] || FALLBACK_TIMES[key]);
}
// prayers whose time has come and that have no record yet, oldest first
export function pendingPrayers(log, now = new Date(), times = FALLBACK_TIMES, back = 1) {
  const today = dayKey(now); const out = [];
  for (let i = back; i >= 0; i--) {
    const date = addDays(today, -i);
    for (const p of PRAYERS) if (prayerDue(date, p.key, now, times) && !log?.[date]?.[p.key]?.s) out.push({ date, key: p.key });
  }
  return out;
}
// patch: { s, j, m }. s: 'ontime' | 'late' | 'missed' | null (null removes the record)
export function setPrayer(log, date, key, patch) {
  const day = log[date] || (log[date] = {});
  const e = { ...(day[key] || {}), ...patch };
  if (!PRAYER_STATUS[e.s]) { delete day[key]; if (!Object.keys(day).length) delete log[date]; return null; }
  if (e.s === 'missed') { e.j = false; e.m = false; }
  else {
    if (patch.m === true && patch.j === undefined) e.j = true; // in the mosque normally means in congregation
    e.j = !!e.j; e.m = !!e.m;
  }
  day[key] = { s: e.s, j: e.j, m: e.m };
  return day[key];
}
// the last `days` days: one column a day, plus totals over the prayers whose time has come
export function prayerStats(log, now = new Date(), times = FALLBACK_TIMES, days = 7) {
  const today = dayKey(now); const grid = [];
  const t = { due: 0, logged: 0, prayed: 0, ontime: 0, jamaah: 0, mosque: 0 };
  for (let i = days - 1; i >= 0; i--) {
    const date = addDays(today, -i);
    const cells = PRAYERS.map(p => {
      const due = prayerDue(date, p.key, now, times); const e = log?.[date]?.[p.key] || null;
      if (due || e) { t.due++; if (e) { t.logged++; if (e.s !== 'missed') t.prayed++; if (e.s === 'ontime') t.ontime++; if (e.j) t.jamaah++; if (e.m) t.mosque++; } }
      return { key: p.key, due, e };
    });
    grid.push({ date, cells });
  }
  const pct = (n) => (t.due ? Math.round(n / t.due * 100) : 0);
  return { grid, ...t, pctOntime: pct(t.ontime), pctJamaah: pct(t.jamaah), pctMosque: pct(t.mosque) };
}
export async function fetchPrayerTimes(lat, lon, date = dayKey()) {
  const [y, m, d] = date.split('-');
  const res = await fetch(`https://api.aladhan.com/v1/timings/${d}-${m}-${y}?latitude=${lat}&longitude=${lon}`);
  if (!res.ok) throw new Error('HTTP ' + res.status);
  const data = (await res.json()).data;
  const times = {};
  for (const p of PRAYERS) { const v = String(data.timings[p.api] || '').slice(0, 5); if (!/^\d\d:\d\d$/.test(v)) throw new Error('bad times'); times[p.key] = v; }
  return { times, method: data.meta?.method?.name || '' };
}

// ---------- Quran ----------
export const SURAHS = SURAH_DATA.map(([ar, en, ayahs, secs, page], i) => ({ n: i + 1, ar, en, ayahs, secs, page }));
const STARTS = []; { let acc = 0; for (const s of SURAHS) { STARTS.push(acc); acc += s.secs; } STARTS.push(acc); }
export const QURAN_SECS = STARTS[114]; // length of the whole reference recitation
export const RAMADAN_DEFAULT = '2027-02-08'; // 1 Ramadan 1448 by calculation; the real day follows the moon sighting
const CDN = 'https://cdn.mp3quran.net/audio/';
export const RECITERS = [
  { id: 'afasy', name: 'مشاري العفاسي', base: CDN + 'mishary-alafasy/r1/' },
  { id: 'husary', name: 'محمود خليل الحصري', base: CDN + 'mahmoud-husary/r1/' },
  { id: 'minshawi', name: 'محمد صديق المنشاوي', base: CDN + 'muhammad-minshawi/r1/' },
  { id: 'maher', name: 'ماهر المعيقلي', base: CDN + 'maher-muaiqly/r1/' },
  { id: 'sudais', name: 'عبدالرحمن السديس', base: CDN + 'abdulrahman-sudais/r1/' },
  { id: 'dosari', name: 'ياسر الدوسري', base: CDN + 'yasser-dosari/r1/' },
  { id: 'basit', name: 'عبدالباسط عبدالصمد', base: CDN + 'abdulbasit-abdulsamad/r3/' },
];
export function surahUrl(reciterId, n) { const r = RECITERS.find(x => x.id === reciterId) || RECITERS[0]; return `${r.base}${String(n).padStart(3, '0')}.mp3`; }
// A position is { s: surah 1..114, f: fraction of that surah 0..1 }. Its weight is seconds of the reference recitation.
export function quranSecs(pos) { const s = clamp(Math.round(pos?.s) || 1, 1, 114); return STARTS[s - 1] + clamp(Number(pos?.f) || 0, 0, 1) * SURAHS[s - 1].secs; }
export function quranPos(secs) {
  const w = clamp(Number(secs) || 0, 0, QURAN_SECS);
  if (w >= QURAN_SECS) return { s: 114, f: 1 };
  let s = 1; while (s < 114 && STARTS[s] <= w) s++;
  return { s, f: (w - STARTS[s - 1]) / SURAHS[s - 1].secs };
}
export function quranPage(pos) {
  const s = clamp(Math.round(pos?.s) || 1, 1, 114); const start = SURAHS[s - 1].page; const next = s < 114 ? SURAHS[s].page : 605;
  return clamp(Math.floor(start + (Number(pos?.f) || 0) * Math.max(1, next - start)), 1, 604);
}
export function quranJuz(pos) { const p = quranPage(pos); return p < 2 ? 1 : clamp(Math.floor((p - 2) / 20) + 1, 1, 30); }
export function quranDefaults(q = {}) {
  return { pos: { s: 1, f: 0, t: 0 }, max: 0, reciter: 'afasy', rate: 1, ramadan: RAMADAN_DEFAULT, ratio: 1, log: {}, day: null, doneAt: 0, ...q };
}
const dayGoal = (q, today) => { const ram = /^\d{4}-\d\d-\d\d$/.test(q.ramadan) ? q.ramadan : RAMADAN_DEFAULT; const daysLeft = Math.max(1, daysBetween(today, addDays(ram, -1)) + 1); return { ram, daysLeft, goal: Math.max(0, QURAN_SECS - (q.max || 0)) / daysLeft }; };
// The plan: what is left, spread evenly over the days up to the day before Ramadan. The
// day's share is fixed when the day starts, so it does not shrink while you listen.
export function quranPlan(q, now = new Date()) {
  const today = dayKey(now); const { ram, daysLeft, goal } = dayGoal(q, today);
  const done = clamp(q.max || 0, 0, QURAN_SECS); const left = QURAN_SECS - done;
  const day = q.day?.key === today ? q.day : { key: today, start: done, goal };
  const k = (Number(q.ratio) || 1) / (Number(q.rate) || 1) / 60; // reference seconds → real minutes with this reciter and speed
  const todayDone = Math.max(0, done - day.start);
  return {
    today, ramadan: ram, deadline: addDays(ram, -1), daysLeft, overdue: today > addDays(ram, -1), finished: left < 1,
    done, left, pct: Math.round(done / QURAN_SECS * 1000) / 10, day, todayDone,
    goalMin: day.goal * k, todayMin: todayDone * k, leftMin: left * k, totalMin: QURAN_SECS * k,
    todayLeftMin: Math.max(0, day.goal - todayDone) * k, goalEnd: quranPos(Math.min(QURAN_SECS, day.start + day.goal)),
    at: quranPos(done),
  };
}
// Record where the listener is. Listening that runs on from the furthest point moves the plan
// forward; jumping elsewhere (another surah, an old one) only moves the player.
// mode 'heard': the listener reached this point outside the app today. mode 'set': fix the position without counting it.
export function quranMark(q, pos, now = new Date(), mode = 'play') {
  const today = dayKey(now); const before = clamp(q.max || 0, 0, QURAN_SECS);
  if (q.day?.key !== today) q.day = { key: today, start: before, goal: dayGoal(q, today).goal };
  const w = quranSecs(pos);
  if (mode === 'play') q.pos = { s: clamp(Math.round(pos.s) || 1, 1, 114), f: clamp(Number(pos.f) || 0, 0, 1), t: Math.max(0, Number(pos.t) || 0) };
  let gain = 0;
  if (mode === 'play') { if (w > before && w - before <= 240) { q.max = w; gain = w - before; } }
  else if (mode === 'heard') { if (w > before) { q.max = w; gain = w - before; } }
  else { q.max = w; q.day = { key: today, start: w, goal: dayGoal(q, today).goal }; }
  if (mode !== 'play') { const p = quranPos(q.max); q.pos = { s: p.s, f: p.f, t: 0, seekF: true }; }
  if (gain > 0) { q.log = q.log || {}; q.log[today] = (q.log[today] || 0) + gain; }
  if (q.max >= QURAN_SECS - 1) { if (!q.doneAt) q.doneAt = now.getTime(); } else q.doneAt = 0;
  q.goals = q.goals || {}; q.goals[today] = q.day.goal; // the day's share, kept for the daily table
  return gain;
}

// ---------- the spoken check-in before the adhkar ----------
const pendingLabel = (p, today) => `${prayerLabel(p.key, p.date)} ${p.date === today ? 'النهاردة' : 'امبارح'}`;
// One question per prayer; the app decides the order, the model only reads the answer.
export function prayerQuestion(p, today) { return `${pendingLabel(p, today)}: صليتها في وقتها؟ جماعة؟ وفي المسجد؟`; }
export function prayerAck(p, e) {
  const where = e.s === 'missed' ? '' : e.m ? (e.j ? '، جماعة في المسجد' : '، في المسجد لوحدك') : e.j ? '، جماعة برّه المسجد' : '، لوحدك';
  return `سجّلت ${prayerLabel(p.key, p.date)}: ${{ ontime: 'في وقتها', late: 'بعد وقتها', missed: 'ما اتصلتش' }[e.s]}${where}.`;
}
export const QURAN_QUESTION = 'سمعت قرآن برّه التطبيق من آخر مرة؟ لو آه، وصلت لحد سورة إيه؟';
export function prayerTurnPrompt({ pending, current, today }) {
  const others = pending.filter(p => p !== current);
  return `You help a Muslim user keep his own prayer record by voice, in Egyptian Arabic, right before his adhkar, often while he is driving. The app asks about ONE prayer at a time and you only turn his spoken answer into a record. You are a neutral record keeper: never preach, never judge, and never comment on a late or missed prayer.

THE PRAYER BEING ASKED ABOUT NOW: ${current.date} ${current.key} = ${pendingLabel(current, today)}
OTHER PRAYERS NOT RECORDED YET (the app asks about each of them later, on its own):
${others.length ? others.map(p => `- ${p.date} ${p.key} = ${pendingLabel(p, today)}`).join('\n') : '(none)'}

A record needs "status": "ontime" (prayed inside its time), "late" (prayed after its time ended) or "missed" (not prayed). When it was prayed it also needs "jamaah" (true = in congregation, false = alone) and "mosque" (true = in the mosque, false = anywhere else).
HOW TO READ HIS ANSWER:
- "آه", "تمام", "في وقتها", "الحمد لله" mean ontime. "متأخر", "بعد وقتها", "قضاء" mean late. "لأ", "ما صليتهاش", "فاتتني" mean missed.
- "في المسجد" alone means mosque true, jamaah true and, unless he says it was late, ontime. "جماعة" without a place means jamaah true, mosque false.
- "في البيت", "في الشغل" or "لوحدي" means mosque false, and jamaah false unless he says he prayed with others.
- If he prayed it but did not say whether it was in congregation or where, do NOT record it yet: put in "say" one short question in Egyptian Arabic asking only for the missing part, naming the prayer.
- If his answer is not understandable, put in "say" a short request to repeat, naming the prayer.
- Record one of the OTHER prayers only when he clearly speaks about it by name or says something that covers it ("كلهم", "كل صلوات امبارح", "والباقي زيها"). Never guess the other prayers from an answer about this one.
- If he says he has not prayed it YET and will pray it, or that he does not want to answer now, set "skip" to true and record nothing for it.
- Set "move" to true only when he clearly asks to leave the prayers and go on (to the Quran or the adhkar).
The text comes from speech recognition and may misspell words: use common sense.

You receive what was said about this prayer so far. Reply ONLY with JSON:
{"prayers": [{"date": "YYYY-MM-DD", "prayer": "fajr|dhuhr|asr|maghrib|isha", "status": "ontime|late|missed", "jamaah": true, "mosque": true}], "skip": false, "move": false, "say": ""}
"prayers" holds only what is clear, only for prayers listed above. "say" stays empty when the prayer asked about is recorded, skipped, or he asked to move on.`;
}
export function quranTurnPrompt({ at }) {
  return `You help a Muslim user keep his own record of Quran listening by voice, in Egyptian Arabic, right before his adhkar, often while he is driving. You are a warm, neutral record keeper: never preach or judge. Every line you say is one short sentence.

He was asked whether he listened to Quran outside the app since last time and which surah he reached. In his plan he is now at surah ${at.n} (${at.ar}).
If he names a surah, put its number (1-114) in "quranSurah", and set "quranFinished" to true if he finished that surah, false if he is at its start or inside it. If he says he listened but names no surah, ask ONCE which surah he reached. Set "quranAnswered" to true as soon as he has answered the question, whatever the answer. The text comes from speech recognition and may misspell surah names: use common sense.

You receive the whole conversation so far. Reply ONLY with JSON:
{"quranSurah": null, "quranFinished": false, "quranAnswered": false, "say": "", "done": false}
"say" is your next question in Egyptian Arabic, only when something is still missing. Never ask the same thing more than twice. When nothing is left to ask, set "done" to true and leave "say" empty.`;
}
// keep only well-formed records for prayers that were actually asked about
export function readCheckin(data, pending) {
  const ok = new Set(pending.map(p => `${p.date}|${p.key}`)); const seen = new Set();
  const prayers = (Array.isArray(data?.prayers) ? data.prayers : []).map(x => ({ date: String(x?.date || ''), key: String(x?.prayer || '').toLowerCase(), s: String(x?.status || '').toLowerCase(), j: x?.jamaah === true, m: x?.mosque === true }))
    .filter(x => ok.has(`${x.date}|${x.key}`) && PRAYER_STATUS[x.s] && !seen.has(`${x.date}|${x.key}`) && seen.add(`${x.date}|${x.key}`));
  const n = Math.round(Number(data?.quranSurah));
  return { prayers, surah: n >= 1 && n <= 114 ? n : null, finished: data?.quranFinished === true, quranAnswered: data?.quranAnswered === true || (n >= 1 && n <= 114), say: String(data?.say || '').replace(/\s+/g, ' ').trim().slice(0, 300), done: data?.done === true, skip: data?.skip === true, move: data?.move === true };
}

// ---------- the day log: what was done each day besides prayers and Quran (English study, adhkar) ----------
// log[date] = { en: [{id, at, title, emoji, kind, ms, last, turns, score, note}], adhkar: {m: {at, done, part, manual}, e: {…}}, words: n }
const TURN_GAP = 5 * 60000; // a longer pause between two answers is not counted as study time
const logOf = (log, date) => log[date] || (log[date] = {});
// one spoken or typed answer in an English session: adds the time since the previous one
export function logEnglishTurn(log, s, now = Date.now()) {
  const list = logOf(log, dayKey(s.at)).en || (logOf(log, dayKey(s.at)).en = []);
  let e = list.find(x => x.id === s.id);
  if (!e) { e = { id: s.id, at: s.at, title: s.title, emoji: s.emoji, kind: s.kind, ms: 0, last: s.at, turns: 0 }; list.push(e); }
  e.ms += clamp(now - e.last, 0, TURN_GAP); e.last = now; e.turns++;
  return e;
}
export function logEnglishPatch(log, s, patch) {
  const e = (log[dayKey(s.at)]?.en || []).find(x => x.id === s.id); if (!e) return false;
  for (const [k, v] of Object.entries(patch)) if (v !== undefined && v !== null) e[k] = v;
  return true;
}
// a finished activity that is not a conversation (a sound check, an old session)
export function logEnglishItem(log, item) {
  const list = logOf(log, dayKey(item.at)).en || (logOf(log, dayKey(item.at)).en = []);
  if (list.some(x => x.id === item.id)) return false;
  list.push({ ms: 0, turns: 0, ...item }); list.sort((a, b) => a.at - b.at); return true;
}
export function logWords(log, date, n = 1) { const d = logOf(log, date); d.words = (d.words || 0) + n; }
// rec = {at, done, part, manual}, or null to clear. A finished round is never replaced by an unfinished one.
export function logAdhkar(log, date, period, rec) {
  const d = logOf(log, date); const a = d.adhkar || (d.adhkar = {});
  if (!rec) { delete a[period]; return; }
  if (a[period]?.done && !rec.done) return;
  a[period] = rec;
}
export function trimLog(log, keep = 400) { const keys = Object.keys(log).sort(); for (const k of keys.slice(0, Math.max(0, keys.length - keep))) delete log[k]; return log; }
// everything about one day, ready for the table
export function dayRow({ date, log, prayers, quran, now = new Date(), times = FALLBACK_TIMES }) {
  const d = log[date] || {}; const q = quranDefaults(quran);
  const k = (Number(q.ratio) || 1) / (Number(q.rate) || 1) / 60;
  const cells = PRAYERS.map(p => ({ key: p.key, e: prayers[date]?.[p.key] || null, due: prayerDue(date, p.key, now, times) }));
  const done = cells.filter(c => c.e && c.e.s !== 'missed');
  const goal = q.goals?.[date] ?? (q.day?.key === date ? q.day.goal : null); const heard = q.log?.[date] || 0;
  const en = d.en || []; const adhkar = { m: d.adhkar?.m || null, e: d.adhkar?.e || null };
  return {
    date, cells, due: cells.filter(c => c.due).length, logged: cells.filter(c => c.e).length, prayed: done.length,
    ontime: done.filter(c => c.e.s === 'ontime').length, jamaah: done.filter(c => c.e.j).length, mosque: done.filter(c => c.e.m).length,
    quranMin: heard * k, quranGoalMin: goal == null ? null : goal * k, quranOk: goal > 0 && heard >= goal * 0.98,
    adhkar, en, enMin: en.reduce((n, x) => n + (x.ms || 0), 0) / 60000, words: d.words || 0,
    any: cells.some(c => c.e) || heard > 0 || !!adhkar.m || !!adhkar.e || en.length > 0 || !!d.words,
  };
}
export function logSummary(rows) {
  const sum = (f) => rows.reduce((n, r) => n + f(r), 0);
  const due = sum(r => r.due); const ontime = sum(r => r.ontime);
  return {
    days: rows.length, due, logged: sum(r => r.logged), ontime, pctOntime: due ? Math.round(ontime / due * 100) : 0, jamaah: sum(r => r.jamaah), mosque: sum(r => r.mosque),
    quranMin: sum(r => r.quranMin), quranDays: rows.filter(r => r.quranMin >= 1).length,
    adhkar: sum(r => (r.adhkar.m?.done ? 1 : 0) + (r.adhkar.e?.done ? 1 : 0)), adhkarOf: rows.length * 2,
    enMin: sum(r => r.enMin), enDays: rows.filter(r => r.en.length || r.words).length, words: sum(r => r.words),
  };
}
