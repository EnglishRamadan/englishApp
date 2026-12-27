import { SCENARIOS, LEVELS, CATEGORIES, CEFR, scenarioForToday, freeScenario, coachSystemPrompt, summarySystemPrompt, hintSystemPrompt, classifySystemPrompt, patternsSystemPrompt, exerciseSystemPrompt, listeningScenario, listeningSystemPrompt, vocabScenario, vocabQuizSystemPrompt, shadowScenario, shadowSentencesPrompt, explainWordPrompt, placementSystemPrompt, assessmentSystemPrompt, assessmentReportPrompt, aipmSystemPrompt, capsulesPrompt, visualRules, drillItemsPrompt, drillJudgePrompt } from './prompts.js';
import { renderVisual, makePhotoFinder } from './visuals.js';
import { NEWS_DEFAULT_TOPICS, NEWS_DEFAULT_TOPICS_AR, NEWS_DEFAULT_FEEDS_AR, NEWS_FEED_SUGGESTIONS_AR, NEWS_DEFAULT_ACCOUNTS, NEWS_SOURCES, parseTopics, parseFeeds, loadNews, dedupe, rankNews, timeAgo, bskyFindAccounts, isArabic, newsWords, NEWS_SECTIONS, NEWS_TIERS, findCity, getWeather, weatherInfo } from './news.js';
import { PRAYERS, PRAYER_STATUS, FALLBACK_TIMES, SURAHS, RECITERS, dayKey, keyDate, addDays, dayNameAr, prayerLabel, prayerDue, pendingPrayers, setPrayer, prayerStats, fetchPrayerTimes, surahUrl, quranSecs, quranPos, quranJuz, quranDefaults, quranPlan, quranMark, prayerQuestion, prayerAck, prayerTurnPrompt, quranTurnPrompt, QURAN_QUESTION, readCheckin, logEnglishTurn, logEnglishPatch, logEnglishItem, logWords, logAdhkar, trimLog, dayRow, logSummary } from './worship.js';
import { SOUND_ITEMS, SOUND_GROUPS, SOUND_TRAPS, soundSentence, judgeSound, soundVerdict } from './sounds.js';
import { SB_UNITS, SB_STAGES, SB_PASS, sbUnitById, nextSbUnit, sbScenario } from './sentences.js';
import { PATH, ALL_UNITS, JOB_DEFAULT, unitById, firstUnitOfLevel, nextUnit, PLACEMENT_QUIZ, placementLevel } from './curriculum.js';
import { AIPM, AI_IDEAS, aiUnitById, nextAiUnit, aiIdeaAt } from './aipm.js';
import { adhkarList, periodForNow, PERIOD_AR } from './adhkar.js';
import { blobStore } from './blobstore.js';
import { PROVIDERS, getProvider, providerList, extractJSON, ProviderError, lastUsage } from './providers.js';
import { resolvePrices, emptyUsage, addChatUsage, addSttUsage, addTtsUsage, fmtUSD, fmtLocal, fmtDuration } from './costs.js';
import { store, uid } from './store.js';
import { schedule, dueCards } from './srs.js';
import * as speech from './speech.js';

const VERSION = '2.16.0';
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

function el(tag, attrs = {}, children = []) {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (k === 'class') n.className = v;
    else if (k === 'text') n.textContent = v;
    else if (k === 'html') n.innerHTML = v;
    else if (k.startsWith('on')) n.addEventListener(k.slice(2), v);
    else if (v !== null && v !== undefined && v !== false) n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of [].concat(children)) if (c !== null && c !== undefined) n.append(c.nodeType ? c : document.createTextNode(String(c)));
  return n;
}

let toastTimer;
function toast(msg, ms = 2600) {
  const t = $('#toast');
  t.textContent = msg; t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, ms);
}

function modal({ title, body, actions }) {
  const m = $('#modal');
  $('#modal-title').textContent = title || '';
  const b = $('#modal-body'); b.innerHTML = '';
  if (body) b.append(body.nodeType ? body : el('p', { text: body }));
  const a = $('#modal-actions'); a.innerHTML = '';
  for (const act of actions || [{ label: 'تمام' }]) {
    a.append(el('button', { class: 'btn ' + (act.primary ? 'primary' : act.danger ? 'danger-ghost' : ''), onclick: () => { m.hidden = true; act.onClick?.(); } }, act.label));
  }
  m.hidden = false;
}
function confirmDialog(title, body) {
  return new Promise(res => modal({ title, body, actions: [{ label: 'إلغاء', onClick: () => res(false) }, { label: 'تأكيد', primary: true, onClick: () => res(true) }] }));
}

// ---------- navigation ----------
let currentView = 'home';
function showView(name) {
  if (currentView === 'chat' && name !== 'chat') endCall();
  currentView = name;
  $$('.view').forEach(v => { v.hidden = v.id !== `view-${name}`; });
  $$('#tabbar button').forEach(b => b.classList.toggle('active', b.dataset.nav === name));
  window.scrollTo(0, 0);
  if (name === 'home') renderHome();
  if (name === 'vocab') renderVocab();
  if (name === 'settings') renderSettings();
  if (name === 'costs') renderCosts();
  if (name === 'mistakes') renderMistakes();
  if (name === 'path') renderPath();
  if (name === 'feed') renderFeed();
  if (name === 'news') renderNews();
  if (currentView !== 'feed') stopFeed();
  if (name === 'sound') renderSound(); else stopSound();
  if (name === 'worship') renderWorship();
  if (name === 'unit') renderUnit(openUnitId);
  if (name === 'chat') openChat();
  if (name === 'scenarios') renderScenarios();
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-nav]');
  if (b) showView(b.dataset.nav);
});

// ---------- provider config ----------
function providerCfg(pid = store.settings.provider) {
  const p = getProvider(pid);
  const s = store.settings;
  return {
    apiKey: (s.apiKeys[pid] || '').trim(),
    baseUrl: (s.baseUrls[pid] || p.defaultBase || '').trim(),
    model: (s.models[pid] || p.defaultModel || '').trim(),
  };
}
function providerReady(pid = store.settings.provider) {
  const p = getProvider(pid);
  if (!p.available()) return false;
  const c = providerCfg(pid);
  if (p.needsKey && !c.apiKey && pid !== 'custom') return false;
  if (p.needsModel && !c.model) return false;
  return true;
}
async function ask({ system, messages }) {
  const pid = store.settings.provider;
  const p = getProvider(pid);
  const out = await p.chat({ system, messages }, providerCfg(pid));
  if (lastUsage) recordUsage('chat', lastUsage);
  return out;
}

// ---------- cost accounting ----------
function currentPrices() {
  const pid = store.settings.provider;
  return resolvePrices(store.settings, providerCfg(pid).model, pid);
}
function usageTarget() {
  if (session) { if (!session.usage) session.usage = emptyUsage(); return session.usage; }
  const m = store.misc; for (const k of Object.keys(emptyUsage())) if (m[k] === undefined) m[k] = 0;
  return m;
}
function recordUsage(kind, data) {
  const prices = currentPrices();
  const u = usageTarget();
  if (kind === 'chat') addChatUsage(u, data, prices);
  else if (kind === 'stt') addSttUsage(u, data.seconds, prices);
  else if (kind === 'tts') addTtsUsage(u, data.chars, prices);
  if (session) store.updateSession(session.id, { usage: session.usage }); else store.setSettings({});
}
speech.onUsage((ev) => recordUsage(ev.type, ev));
function errText(e) {
  if (e instanceof ProviderError) return e.message + (e.hint ? ` — ${e.hint}` : '');
  return e?.message || String(e);
}

// ---------- voice engine ----------
const IS_IOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function voiceKey() { const s = store.settings; return (s.voiceKey || s.apiKeys.openai || '').trim(); }
function applyVoiceConfig() {
  const s = store.settings;
  const hasBrowserSR = !!(window.SpeechRecognition || window.webkitSpeechRecognition);
  let useCloud = false;
  if (s.voiceEngine === 'openai') useCloud = true;
  else if (s.voiceEngine === 'auto') useCloud = (IS_IOS || !hasBrowserSR) && !!voiceKey();
  speech.configureCloud(useCloud ? { apiKey: voiceKey(), baseUrl: s.voiceBaseUrl, sttModel: s.sttModel, ttsModel: s.ttsModel, voice: s.ttsVoice } : null);
  speech.setVadOptions({ sensitivity: s.micSensitivity || 'normal', silenceMs: Number(s.silenceMs) || 1100 });
}
let wakeLock = null;
async function keepAwake(on) {
  try {
    if (on && !wakeLock && navigator.wakeLock) { wakeLock = await navigator.wakeLock.request('screen'); wakeLock.addEventListener('release', () => { wakeLock = null; }); }
    if (!on && wakeLock) { await wakeLock.release(); wakeLock = null; }
  } catch {}
}

// ---------- home ----------
function greeting() {
  const h = new Date().getHours();
  const name = store.settings.name ? `يا ${store.settings.name}` : '';
  if (h < 12) return `صباح الخير ${name} ☀️`;
  if (h < 18) return `مساء الخير ${name} 🌤️`;
  return `مساء الخير ${name} 🌙`;
}
function renderHome() {
  const s = store.settings;
  $('#home-greeting').textContent = greeting();
  $('#home-date').textContent = new Date().toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' });
  $('#home-streak').innerHTML = `🔥 <b>${store.streakAlive()}</b>`;
  const sc = todayScenario();
  const scUnit = sc.unitId ? unitById(sc.unitId) : null;
  $('#today-emoji').textContent = sc.emoji;
  $('#today-card .eyebrow').textContent = scUnit ? `📚 ${scUnit.title}` : 'محادثة النهاردة';
  $('#today-title').textContent = `${sc.title} — ${sc.ar}`;
  $('#today-desc').textContent = sc.description;
  renderUnitCard(); renderAiCard(); renderSbCard();
  $('#btn-start-today').onclick = () => startSession(sc);
  $('#btn-pick-scenario').onclick = () => showView('scenarios');
  $('#btn-free').onclick = () => startSession(freeScenario($('#free-topic').value.trim()));
  $('#btn-start-today').textContent = store.practicedToday() ? 'محادثة كمان 💪' : 'ابدأ المحادثة';
  $$('#drive-minutes .chip').forEach(c => { c.classList.toggle('active', (c.dataset.min || '') === String(store.settings.defaultMinutes || '')); c.onclick = () => { store.setSettings({ defaultMinutes: c.dataset.min }); renderHome(); }; });
  $$('#drive-track .chip').forEach(c => { c.classList.toggle('active', c.dataset.track === (store.settings.driveTrack || 'english')); c.onclick = () => { store.setSettings({ driveTrack: c.dataset.track }); renderHome(); }; });
  // adhkar are separate from studying: two buttons, the one for the current time is highlighted
  const nowP = periodForNow();
  for (const p of ['m', 'e']) { const b = $(`#btn-adhkar-${p}`); b.classList.toggle('primary', p === nowP); b.onclick = () => startAdhkar(p); }
  renderWorshipCard();
  const au = store.settings.adhkarAudio || {};
  const src = (p) => au[p]?.kind === 'file' ? 'ملف صوتي' : au[p]?.kind === 'sc' ? 'ساوند كلاود' : au[p]?.kind === 'url' ? 'رابط صوتي' : 'صوت آلي';
  $('#adhkar-card-note').textContent = `منفصلة عن الدراسة، بتتحكم في سرعتها. الصباح: ${src('m')} · المساء: ${src('e')}`;
  $('#feed-card').onclick = () => showView('feed');
  $('#news-card').onclick = () => showView('news');
  $('#sound-card').onclick = () => showView('sound');
  { const sc = store.getExtra('soundCheck'); if (sc) $('#sound-card-sub').textContent = `آخر نتيجة: ${sc.right} من ${sc.done} كلمة اتسمعت صح. اضغط عشان تعيد الاختبار`; }
  $('#btn-drive').onclick = () => startDrive(Number(store.settings.defaultMinutes) || null);
  $('#btn-listen').onclick = () => startListening($('#free-topic').value.trim());
  $('#btn-shadow').onclick = startShadow;
  $('#btn-vocab-voice').onclick = startVocabVoice;

  const active = store.activeSession();
  $('#resume-card').hidden = !active;
  if (active) { $('#resume-title').textContent = `${active.emoji} ${active.title}`; $('#btn-resume').onclick = () => showView('chat'); }

  const done = store.sessions.filter(x => x.endedAt);
  $('#stat-sessions').textContent = done.length;
  const mk = allMistakes();
  $('#mistakes-card').onclick = () => showView('mistakes');
  $('#mistakes-card-sub').textContent = mk.length ? `${mk.length} خطأ متسجّل · أكتر نوع: ${topCategoryLabel(mk)}` : 'اعرف إيه اللي بيتكرر معاك وتمرّن عليه';
  $('#stat-words').textContent = store.vocab.length;
  const due = dueCards(store.vocab).length;
  $('#stat-due').textContent = due;
  $('#stat-due-wrap').classList.toggle('hot', due > 0);
  $('#stat-due-wrap').onclick = () => showView('vocab');
  updateDueBadge();

  const list = $('#history-list'); list.innerHTML = '';
  if (!done.length) list.append(el('div', { class: 'empty', text: 'لسه مفيش محادثات. ابدأ أول واحدة النهاردة 🚀' }));
  for (const sess of done.slice(-10).reverse()) {
    list.append(el('div', { class: 'item', onclick: () => showReport(sess) }, [
      el('div', { class: 'em', text: sess.emoji }),
      el('div', {}, [
        el('div', { class: 't', text: sess.title }),
        el('div', { class: 'd', text: new Date(sess.endedAt).toLocaleDateString('ar-EG') + ` · ${sess.messages.filter(m => m.role === 'user' && !m.hidden).length} رسائل` }),
      ]),
      el('div', { class: 'score', text: sess.report?.score ? `${sess.report.score}/10` : '' }),
    ]));
  }
}
function updateDueBadge() {
  const due = dueCards(store.vocab).length;
  const b = $('#nav-due'); b.hidden = !due; b.textContent = due;
}

// ---------- scenarios ----------
let scenarioFilter = 'all';
function renderScenarios() {
  $$('#scenario-filter .chip').forEach(c => {
    c.classList.toggle('active', c.dataset.level === scenarioFilter);
    c.onclick = () => { scenarioFilter = c.dataset.level; renderScenarios(); };
  });
  const list = $('#scenario-list'); list.innerHTML = '';
  for (const sc of SCENARIOS.filter(s => scenarioFilter === 'all' || s.level === scenarioFilter)) {
    list.append(el('div', { class: 'item', onclick: () => startSession(sc) }, [
      el('div', { class: 'em', text: sc.emoji }),
      el('div', { class: 'grow' }, [
        el('div', { class: 't' }, [sc.title, ' ', el('span', { class: 'tag', text: LEVELS[sc.level].ar })]),
        el('div', { class: 'd', text: sc.ar + ' — ' + sc.description }),
      ]),
    ]));
  }
}

// ---------- curriculum ----------
const LEVEL_FROM_CEFR = { B1: 'intermediate', B2: 'intermediate', C1: 'advanced' };
const PASS_SCORE = 60;
let openUnitId = null;

function learnerJob() { return (store.settings.job || '').trim() || JOB_DEFAULT; }
function currentUnit() {
  const p = store.profile;
  if (!p.level) return null;
  return unitById(p.unitId) || firstUnitOfLevel(p.level);
}
function anyUnit(id) { return unitById(id) || aiUnitById(id); }
function unitItems(u) { return u.scenarios || u.sessions; }
function unitStats(u) {
  const p = store.unitProgress(u.id);
  const items = unitItems(u);
  const done = items.filter(sc => p.done.includes(sc.id)).length;
  const passed = p.assessed != null && p.assessed >= PASS_SCORE;
  return { done, total: items.length, passed, assessed: p.assessed, complete: done >= items.length && passed };
}
function nextScenarioInUnit(u) {
  const p = store.unitProgress(u.id);
  return unitItems(u).find(sc => !p.done.includes(sc.id)) || ((p.assessed == null || p.assessed < PASS_SCORE) ? u.assessment : null);
}
// AI PM track
function currentAiUnit() { return store.profile.aiUnitId ? (aiUnitById(store.profile.aiUnitId) || AIPM[0]) : null; }
function startAiTrack() { store.setProfile({ aiUnitId: AIPM[0].id }); return AIPM[0]; }
function renderAiCard() {
  const u = currentAiUnit();
  $('#btn-ai-open').onclick = () => { pathTrack = 'aipm'; showView('path'); };
  $('#ai-card-n').hidden = !u; $('#ai-card-n').textContent = u ? `${u.n}/${AIPM.length}` : '';
  if (!u) {
    $('#ai-card-title').textContent = 'ذاكر AI PM بالإنجليزي';
    $('#ai-card-sub').textContent = '8 وحدات من "إزاي الموديلات بتشتغل" لحد الاستراتيجية: درس مسموع، اشرحه بكلامك، حالات عملية، أسئلة مقابلات، واختبار يقيس الفهم واللغة.';
    $('#ai-card-progress').hidden = true;
    $('#btn-ai-main').textContent = '🎧 ابدأ أول درس'; $('#btn-ai-main').onclick = () => startSession(startAiTrack().sessions[0]);
    return;
  }
  const st = unitStats(u);
  $('#ai-card-title').textContent = `${u.n}. ${u.title} — ${u.ar}`;
  $('#ai-card-sub').textContent = `${st.done}/${st.total} جلسة` + (st.assessed != null ? ` · اختبار الوحدة ${st.assessed}%` : '') + ` · لغة: ${u.language.title}`;
  $('#ai-card-progress').hidden = false; $('#ai-card-progress i').style.width = `${Math.round(((st.done + (st.passed ? 1 : 0)) / (st.total + 1)) * 100)}%`; $('#ai-card-progress i').style.background = '#7c3aed';
  const next = nextScenarioInUnit(u);
  $('#btn-ai-main').textContent = next ? `${next.emoji} ${next.assessment ? 'اختبار الوحدة' : next.kind === 'lesson' ? 'الدرس' : next.kind === 'explain' ? 'اشرحه بكلامك' : next.kind === 'interview' ? 'أسئلة مقابلة' : next.title}` : 'افتح الوحدة';
  $('#btn-ai-main').onclick = () => next ? startSession(next) : openUnit(u.id);
}
function todayScenario() {
  const u = currentUnit();
  if (u) { const next = nextScenarioInUnit(u); if (next) return next; }
  return scenarioForToday(store.settings.level);
}
function setLevel(level, unitId) {
  store.setProfile({ level, unitId: unitId || firstUnitOfLevel(level).id, placementAt: store.profile.placementAt || Date.now() });
  store.setSettings({ level: LEVEL_FROM_CEFR[level] || 'intermediate' });
}
function maybeAdvanceUnit(unitId) {
  const u = anyUnit(unitId); if (!u) return;
  const st = unitStats(u);
  if (!st.complete) return;
  if (u.track === 'aipm') {
    if (store.profile.aiUnitId !== unitId) return;
    const nx = nextAiUnit(unitId);
    if (nx) { store.setProfile({ aiUnitId: nx.id }); toast(`🎉 خلصت وحدة "${u.title}". الجاية: ${nx.title}`, 5000); }
    else toast('🏆 خلصت مسار AI Product Management كله!', 5000);
    return;
  }
  if (store.profile.unitId !== unitId) return;
  const nx = nextUnit(unitId);
  if (nx) { store.setProfile({ unitId: nx.id, level: nx.level }); store.setSettings({ level: LEVEL_FROM_CEFR[nx.level] }); toast(`🎉 خلصت وحدة "${u.title}". الوحدة الجاية: ${nx.title}`, 5000); }
  else toast('🏆 خلصت المنهج كله! كمّل بالتقييم الأسبوعي والمحادثات الحرة.', 5000);
}
function lastAssessment(kind) { return store.assessments.filter(a => !kind || a.kind === kind).slice(-1)[0] || null; }
function weeklyDue() {
  if (!store.profile.level) return false;
  const last = lastAssessment('weekly');
  return !last || Date.now() - last.at >= 6 * 86400000;
}
function weeklyScenario() {
  return { id: 'weekly', emoji: '📝', title: 'Weekly speaking assessment', ar: 'التقييم الأسبوعي', level: 'intermediate', mode: 'assess', role: 'an IELTS-style speaking examiner', learnerRole: 'the candidate', description: 'Three parts: short questions, a long turn, then a discussion. No corrections during the test; you get bands at the end.' };
}
function placementScenario() {
  return { id: 'placement', emoji: '🎯', title: 'Speaking placement test', ar: 'اختبار كلام لتحديد المستوى', level: 'intermediate', mode: 'placement', role: 'an English examiner', learnerRole: 'yourself', description: 'Eight short questions from B1 to C1. Answer naturally; the examiner decides your level at the end.' };
}
function startWeekly() { startSession(weeklyScenario()); }

function renderUnitCard() {
  const u = currentUnit();
  const prof = store.profile;
  $('#unit-card-level').hidden = !prof.level; $('#unit-card-level').textContent = prof.level || '';
  $('#btn-unit-open').onclick = () => showView('path');
  $('#btn-weekly').hidden = !prof.level;
  $('#btn-weekly').textContent = weeklyDue() ? '📝 التقييم الأسبوعي (مستحق)' : '📝 التقييم الأسبوعي';
  $('#btn-weekly').onclick = startWeekly;
  if (!u) {
    $('#unit-card-eyebrow').textContent = 'منهجك المهني (B1+ → C1)';
    $('#unit-card-title').textContent = 'حدّد مستواك عشان نبدأ المنهج';
    $('#unit-card-sub').textContent = '18 وحدة مفصّلة على شغلك: قواعد، مفردات، سيناريوهات، وتقييم أسبوعي بمعايير IELTS.';
    $('#unit-card-progress').hidden = true;
    $('#btn-unit-main').textContent = 'ابدأ اختبار تحديد المستوى'; $('#btn-unit-main').onclick = startPlacement;
    return;
  }
  const st = unitStats(u);
  const idx = ALL_UNITS.findIndex(x => x.id === u.id) + 1;
  $('#unit-card-eyebrow').textContent = `وحدتك الحالية · ${idx}/${ALL_UNITS.length}`;
  $('#unit-card-title').textContent = `${u.title} — ${u.ar}`;
  $('#unit-card-sub').textContent = `${st.done}/${st.total} سيناريو` + (st.assessed != null ? ` · اختبار الوحدة ${st.assessed}%` : ' · اختبار الوحدة لسه') + ` · قاعدة: ${u.grammar.title}`;
  $('#unit-card-progress').hidden = false; $('#unit-card-progress i').style.width = `${Math.round(((st.done + (st.passed ? 1 : 0)) / (st.total + 1)) * 100)}%`;
  const next = nextScenarioInUnit(u);
  $('#btn-unit-main').textContent = next ? (next.assessment ? '🏁 اختبار الوحدة' : `${next.emoji} ${next.title}`) : 'افتح الوحدة';
  $('#btn-unit-main').onclick = () => next ? startSession(next) : openUnit(u.id);
}

function openUnit(id) { openUnitId = id; showView('unit'); }

let pathTrack = 'english';
function renderPath() {
  $$('#path-tracks .chip').forEach(c => { c.classList.toggle('active', c.dataset.track === pathTrack); c.onclick = () => { pathTrack = c.dataset.track; renderPath(); }; });
  if (pathTrack === 'sb') return renderSbPath();
  if (pathTrack === 'aipm') return renderAiPath();
  const prof = store.profile;
  const cur = currentUnit();
  $('#path-level').hidden = !prof.level; $('#path-level').textContent = prof.level || ''; $('#path-level').classList.remove('ai');
  const st = $('#path-status'); st.innerHTML = '';
  if (!prof.level) {
    st.append(el('div', { class: 'eyebrow', text: 'ابدأ هنا' }), el('p', { text: 'المنهج مبني على CEFR (B1+ → B2 → C1) ومفصّل على شغلك كـ ' + learnerJob() + '. كل وحدة: هدف، قاعدة، مفردات، 4 سيناريوهات، واختبار وحدة. أول خطوة: اختبار تحديد المستوى (15 سؤال + اختبار كلام اختياري).' }),
      el('button', { class: 'btn primary block', onclick: startPlacement }, 'ابدأ اختبار تحديد المستوى'));
  } else {
    const doneUnits = ALL_UNITS.filter(u => unitStats(u).complete).length;
    const lastW = lastAssessment('weekly');
    st.append(el('div', { class: 'eyebrow', text: `مستواك: ${prof.level} · ${doneUnits}/${ALL_UNITS.length} وحدة مكتملة` }),
      el('b', { text: cur ? `الوحدة الحالية: ${cur.title}` : '' }),
      el('div', { class: 'progress' }, [el('i', { style: `width:${Math.round(doneUnits / ALL_UNITS.length * 100)}%` })]),
      el('p', { class: 'muted small', text: lastW ? `آخر تقييم أسبوعي: ${new Date(lastW.at).toLocaleDateString('ar-EG')} · Band ${lastW.overall} (${lastW.cefr})` : 'لسه ما عملتش تقييم أسبوعي.' }),
      el('div', { class: 'row gap wrap' }, [
        el('button', { class: 'btn primary', onclick: startWeekly }, weeklyDue() ? '📝 التقييم الأسبوعي (مستحق)' : '📝 التقييم الأسبوعي'),
        el('button', { class: 'btn', onclick: () => cur && openUnit(cur.id) }, 'افتح الوحدة الحالية'),
        el('button', { class: 'btn small', onclick: startPlacement }, 'إعادة تحديد المستوى'),
      ]));
  }
  const box = $('#path-levels'); box.innerHTML = '';
  for (const lv of PATH) {
    const lvDone = lv.units.filter(u => unitStats(u).complete).length;
    box.append(el('div', { class: 'level-head' }, [el('span', { class: 'dot', style: `background:${lv.color}` }), el('h3', { text: lv.title }), el('span', { class: 'muted', text: `${lvDone}/${lv.units.length}` })]));
    lv.units.forEach((u, i) => {
      const s = unitStats(u);
      const cls = 'unit-row' + (cur?.id === u.id ? ' current' : s.complete ? ' done' : '');
      box.append(el('div', { class: cls, onclick: () => openUnit(u.id) }, [
        el('div', { class: 't' }, [el('span', { class: 'n', text: `${i + 1}.` }), u.title, s.complete ? ' ✅' : cur?.id === u.id ? ' ▶' : '']),
        el('div', { class: 'd', text: `${u.ar} · ${u.grammar.title}` }),
        el('div', { class: 'progress' }, [el('i', { style: `width:${Math.round(((s.done + (s.passed ? 1 : 0)) / (s.total + 1)) * 100)}%; background:${lv.color}` })]),
      ]));
    });
  }
  renderAssessmentList(store.assessments.filter(a => (a.track || 'english') === 'english' && (a.kind !== 'placement' || a.overall)));
}
function renderAiPath() {
  const u = currentAiUnit();
  $('#path-level').hidden = !u; $('#path-level').textContent = u ? `${u.n}/${AIPM.length}` : ''; $('#path-level').classList.add('ai');
  const st = $('#path-status'); st.innerHTML = '';
  const doneUnits = AIPM.filter(x => unitStats(x).complete).length;
  st.append(el('div', { class: 'eyebrow', text: `🤖 AI Product Management · ${doneUnits}/${AIPM.length} وحدة مكتملة` }),
    el('b', { text: u ? `الوحدة الحالية: ${u.title}` : 'مسار موازي: تذاكر مفاهيم AI PM وأنت بتتدرب على الإنجليزي' }),
    el('div', { class: 'progress' }, [el('i', { style: `width:${Math.round(doneUnits / AIPM.length * 100)}%; background:#7c3aed` })]),
    el('p', { class: 'muted small', text: 'كل وحدة: درس مسموع بأسئلة فهم → اشرح المفهوم بكلامك لمدير غير تقني → حالتين عمليتين من شغلك → أسئلة مقابلات AI PM → اختبار وحدة بيقيّم الإنجليزي (Band) والفهم (%).' }),
    el('div', { class: 'row gap wrap' }, [el('button', { class: 'btn primary', onclick: () => { const cu = u || startAiTrack(); const nx = nextScenarioInUnit(cu); nx ? startSession(nx) : openUnit(cu.id); } }, u ? 'كمّل الجلسة الجاية' : '🎧 ابدأ أول درس'), u ? el('button', { class: 'btn', onclick: () => openUnit(u.id) }, 'افتح الوحدة الحالية') : null]));
  const box = $('#path-levels'); box.innerHTML = '';
  AIPM.forEach(x => {
    const s = unitStats(x);
    box.append(el('div', { class: 'unit-row' + (u?.id === x.id ? ' current' : s.complete ? ' done' : ''), onclick: () => openUnit(x.id) }, [
      el('div', { class: 't' }, [el('span', { class: 'n', text: `${x.n}.` }), x.title, s.complete ? ' ✅' : u?.id === x.id ? ' ▶' : '', ' ', el('span', { class: 'tag', text: x.level })]),
      el('div', { class: 'd', text: `${x.ar} · ${x.language.title}` }),
      el('div', { class: 'progress' }, [el('i', { style: `width:${Math.round(((s.done + (s.passed ? 1 : 0)) / (s.total + 1)) * 100)}%; background:#7c3aed` })]),
    ]));
  });
  renderAssessmentList(store.assessments.filter(a => a.track === 'aipm'));
}
function renderAssessmentList(list) {
  const al = $('#path-assessments'); al.innerHTML = '';
  if (!list.length) { al.append(el('div', { class: 'empty', text: 'التقييمات بتظهر هنا بعد أول تقييم أسبوعي أو اختبار وحدة.' })); return; }
  const graded = list.filter(a => a.overall);
  if (graded.length >= 2) al.append(el('div', { class: 'card' }, [el('div', { class: 'eyebrow', text: 'تطور الـ Band (آخر 12 تقييم)' }), el('div', { class: 'trend' }, graded.slice(-12).map(a => el('i', { class: a.kind, style: `height:${Math.max(6, a.overall / 9 * 100)}%`, title: `${a.overall}` })))]));
  for (const a of list.slice().reverse()) {
    const sess = store.sessions.find(x => x.id === a.sessionId);
    al.append(el('div', { class: 'assess-row', onclick: () => sess && showReport(sess) }, [
      el('div', { class: 'em', text: a.kind === 'weekly' ? '📝' : a.kind === 'unit' ? '🏁' : '🎯' }),
      el('div', {}, [el('div', { class: 't', text: a.kind === 'weekly' ? 'تقييم أسبوعي' : a.kind === 'unit' ? `اختبار وحدة: ${anyUnit(a.unitId)?.title || ''}` : 'اختبار تحديد المستوى' }), el('div', { class: 'd', text: new Date(a.at).toLocaleDateString('ar-EG') + (a.unitScore != null ? ` · ${a.unitScore}%` : '') + (a.understanding?.score != null ? ` · فهم ${a.understanding.score}%` : '') })]),
      el('div', { class: 'sc' }, [el('b', { text: a.overall ? String(a.overall) : a.cefr || '' }), el('small', { text: a.overall ? `Band · ${a.cefr}` : '' })]),
    ]));
  }
}

function renderUnit(id) {
  if (sbUnitById(id)) return renderSbUnit(sbUnitById(id));
  if (aiUnitById(id)) return renderAiUnit(aiUnitById(id));
  const u = unitById(id); if (!u) { showView('path'); return; }
  const s = unitStats(u); const p = store.unitProgress(u.id);
  const cur = currentUnit();
  $('#unit-title').textContent = `${u.level} · ${u.title}`; $('#unit-ar').textContent = u.ar;
  const b = $('#unit-body'); b.innerHTML = '';
  b.append(el('div', { class: 'card' }, [
    el('div', { class: 'eyebrow', text: `🎯 الهدف (can-do) · ${s.done}/${s.total} سيناريو · اختبار الوحدة ${s.assessed != null ? s.assessed + '%' : 'لسه'}` }),
    el('div', { class: 'goal' }, [el('div', { class: 'en', text: u.goal }), el('div', { class: 'muted small', text: u.goalAr })]),
    el('div', { class: 'progress' }, [el('i', { style: `width:${Math.round(((s.done + (s.passed ? 1 : 0)) / (s.total + 1)) * 100)}%` })]),
    cur?.id !== u.id ? el('button', { class: 'btn small', style: 'margin-top:10px', onclick: () => { store.setProfile({ unitId: u.id, level: u.level, placementAt: store.profile.placementAt || Date.now() }); store.setSettings({ level: LEVEL_FROM_CEFR[u.level] }); toast('بقت وحدتك الحالية'); renderUnit(u.id); } }, 'اجعلها وحدتي الحالية') : null,
  ]));
  b.append(el('div', { class: 'card' }, [
    el('div', { class: 'eyebrow', text: '📐 القاعدة المستهدفة' }),
    el('b', { text: u.grammar.title, dir: 'ltr', style: 'display:block;text-align:left' }),
    el('p', { class: 'muted small', text: u.grammar.ar }),
    ...u.grammar.examples.map(x => el('div', { class: 'grammar-ex', text: x })),
  ]));
  const known = new Set(store.knownWords().map(w => w.toLowerCase()));
  b.append(el('div', { class: 'card' }, [
    el('div', { class: 'row between' }, [el('div', { class: 'eyebrow', text: `🧠 المفردات (${u.vocab.length})` }), el('button', { class: 'btn small', onclick: () => { const n = store.addVocab(u.vocab.map(v => ({ word: v.word, meaning: v.meaning, example: '' }))); toast(n ? `اتضافت ${n} كلمة للمراجعة` : 'كل الكلمات موجودة بالفعل'); renderUnit(u.id); updateDueBadge(); } }, 'أضف الكل للمراجعة')]),
    el('div', { class: 'vocab-grid' }, u.vocab.map(v => el('span', { class: 'vchip' + (known.has(v.word.toLowerCase()) ? ' saved' : ''), onclick: () => { store.addVocab([{ word: v.word, meaning: v.meaning, example: '' }]); toast('اتحفظت: ' + v.word); renderUnit(u.id); } }, [v.word, el('small', { text: v.meaning })]))),
  ]));
  const sl = el('div');
  sl.append(el('h3', { class: 'section-title', text: 'السيناريوهات' }));
  for (const sc of u.scenarios) {
    const done = p.done.includes(sc.id);
    sl.append(el('div', { class: 'scn-row' + (done ? ' done' : ''), onclick: () => startSession(sc) }, [el('div', { class: 'em', text: sc.emoji }), el('div', {}, [el('div', { class: 't', text: sc.title }), el('div', { class: 'd', text: sc.ar + ' — ' + sc.description })]), el('div', { class: 'chk', text: done ? '✅' : '▶' })]));
  }
  sl.append(el('div', { class: 'scn-row assess', onclick: () => startSession(u.assessment) }, [el('div', { class: 'em', text: '🏁' }), el('div', {}, [el('div', { class: 't', text: u.assessment.title }), el('div', { class: 'd', text: u.assessment.ar + ' — ' + u.assessment.description + (s.done < s.total ? ' (يفضّل تخلص السيناريوهات الأول)' : '') })]), el('div', { class: 'chk', text: s.passed ? '✅' : s.assessed != null ? `${s.assessed}%` : '▶' })]));
  b.append(sl);
}

function renderAiUnit(u) {
  const s = unitStats(u); const p = store.unitProgress(u.id);
  const cur = currentAiUnit();
  $('#unit-title').textContent = `${u.n}. ${u.title}`; $('#unit-ar').textContent = `🤖 AI PM · ${u.ar} · لغة ${u.level}`;
  const b = $('#unit-body'); b.innerHTML = '';
  const pct = Math.round(((s.done + (s.passed ? 1 : 0)) / (s.total + 1)) * 100);
  b.append(el('div', { class: 'card' }, [
    el('div', { class: 'eyebrow', text: `📖 المفهوم · ${s.done}/${s.total} جلسة · اختبار الوحدة ${s.assessed != null ? s.assessed + '%' : 'لسه'}` }),
    el('p', { class: 'muted small', text: u.conceptAr }),
    el('div', { class: 'concept', text: u.concept }),
    el('div', { class: 'progress' }, [el('i', { style: `width:${pct}%; background:#7c3aed` })]),
    el('div', { class: 'row gap wrap', style: 'margin-top:10px' }, [
      el('button', { class: 'btn primary', onclick: () => startSession(u.sessions[0]) }, '🎧 اسمع الدرس'),
      cur?.id !== u.id ? el('button', { class: 'btn small', onclick: () => { store.setProfile({ aiUnitId: u.id }); toast('بقت وحدتك الحالية'); renderAiUnit(u); } }, 'اجعلها وحدتي الحالية') : null,
    ]),
  ]));
  b.append(el('div', { class: 'card' }, [
    el('div', { class: 'eyebrow', text: '🎯 النقاط الأساسية (اللي بيتقاس عليها الفهم)' }),
    el('ol', { class: 'kp' }, u.keyPoints.map(k => el('li', { text: k }))),
    el('div', { class: 'eyebrow', style: 'margin-top:8px', text: '⚠️ أخطاء شائعة في الفهم' }),
    el('ul', { class: 'kp bad' }, u.misconceptions.map(k => el('li', { text: k }))),
  ]));
  const known = new Set(store.knownWords().map(w => w.toLowerCase()));
  b.append(el('div', { class: 'card' }, [
    el('div', { class: 'row between' }, [el('div', { class: 'eyebrow', text: `🧠 مصطلحات المجال (${u.terms.length})` }), el('button', { class: 'btn small', onclick: () => { const n = store.addVocab(u.terms.map(v => ({ word: v.word, meaning: v.meaning, example: '' }))); toast(n ? `اتضاف ${n} مصطلح للمراجعة` : 'كل المصطلحات موجودة'); renderAiUnit(u); updateDueBadge(); } }, 'أضف الكل للمراجعة')]),
    el('div', { class: 'vocab-grid' }, u.terms.map(v => el('span', { class: 'vchip' + (known.has(v.word.toLowerCase()) ? ' saved' : ''), onclick: () => { store.addVocab([{ word: v.word, meaning: v.meaning, example: '' }]); toast('اتحفظ: ' + v.word); renderAiUnit(u); } }, [v.word, el('small', { text: v.meaning })]))),
  ]));
  b.append(el('div', { class: 'card' }, [
    el('div', { class: 'eyebrow', text: '📐 التركيز اللغوي' }),
    el('b', { text: u.language.title, dir: 'ltr', style: 'display:block;text-align:left' }),
    el('p', { class: 'muted small', text: u.language.ar }),
    ...u.language.examples.map(x => el('div', { class: 'grammar-ex', text: x })),
  ]));
  const sl = el('div');
  sl.append(el('h3', { class: 'section-title', text: 'الجلسات (بالترتيب)' }));
  for (const sc of u.sessions) {
    const done = p.done.includes(sc.id);
    sl.append(el('div', { class: 'scn-row' + (done ? ' done' : ''), onclick: () => startSession(sc) }, [el('div', { class: 'em', text: sc.emoji }), el('div', {}, [el('div', { class: 't', text: sc.title }), el('div', { class: 'd', text: sc.ar + ' — ' + sc.description })]), el('div', { class: 'chk', text: done ? '✅' : '▶' })]));
  }
  sl.append(el('div', { class: 'scn-row assess', onclick: () => startSession(u.assessment) }, [el('div', { class: 'em', text: '🏁' }), el('div', {}, [el('div', { class: 't', text: u.assessment.title }), el('div', { class: 'd', text: u.assessment.ar + ' — ' + u.assessment.description })]), el('div', { class: 'chk', text: s.passed ? '✅' : s.assessed != null ? `${s.assessed}%` : '▶' })]));
  b.append(sl);
}

// ----- placement quiz -----
let quiz = null;
function startPlacement() {
  quiz = { i: 0, correct: { B1: 0, B2: 0, C1: 0 }, locked: false };
  showView('placement');
  renderQuiz();
}
function renderQuiz() {
  const q = PLACEMENT_QUIZ[quiz.i];
  $('#pl-counter').textContent = `${Math.min(quiz.i + 1, PLACEMENT_QUIZ.length)}/${PLACEMENT_QUIZ.length}`;
  $('#pl-progress i').style.width = `${Math.round(quiz.i / PLACEMENT_QUIZ.length * 100)}%`;
  const b = $('#pl-body'); b.innerHTML = '';
  if (!q) return renderQuizResult();
  b.append(el('div', { class: 'card' }, [
    el('div', { class: 'eyebrow', text: `سؤال ${quiz.i + 1} · مستوى ${q.level}` }),
    el('div', { class: 'quiz-q', text: q.q }),
    el('div', { class: 'quiz-opts' }, q.options.map((o, k) => el('button', { class: 'btn', onclick: (e) => answerQuiz(k, e.currentTarget) }, o))),
  ]));
}
function answerQuiz(k, btn) {
  if (quiz.locked) return; quiz.locked = true;
  const q = PLACEMENT_QUIZ[quiz.i];
  const right = k === q.answer;
  if (right) quiz.correct[q.level]++;
  btn.classList.add(right ? 'right' : 'wrong');
  if (!right) $$('#pl-body .quiz-opts .btn')[q.answer].classList.add('right');
  setTimeout(() => { quiz.i++; quiz.locked = false; renderQuiz(); }, right ? 450 : 1200);
}
function renderQuizResult() {
  const level = placementLevel(quiz.correct);
  const total = quiz.correct.B1 + quiz.correct.B2 + quiz.correct.C1;
  store.setProfile({ placementQuiz: { level, correct: quiz.correct, at: Date.now() } });
  const b = $('#pl-body');
  const pick = (lv) => { setLevel(lv); store.setProfile({ placementAt: Date.now() }); toast(`مستواك اتحدد: ${lv}`); showView('path'); };
  b.append(el('div', { class: 'card center' }, [
    el('div', { class: 'eyebrow', text: `جاوبت ${total}/15 صح · B1: ${quiz.correct.B1}/5 · B2: ${quiz.correct.B2}/5 · C1: ${quiz.correct.C1}/5` }),
    el('div', { class: 'result-level', text: level }),
    el('p', { class: 'muted', text: CEFR[level]?.en || '' }),
    el('p', { class: 'muted small', text: 'ده تقدير من القواعد بس. الأدق إنك تعمل اختبار الكلام (8 أسئلة مع المدرّب) وهو اللي يحدد مستواك النهائي.' }),
    el('div', { class: 'row gap wrap', style: 'justify-content:center' }, [
      el('button', { class: 'btn primary', onclick: () => { setLevel(level); startSession(placementScenario()); } }, '🎙️ اختبار الكلام (8 أسئلة)'),
      el('button', { class: 'btn', onclick: () => pick(level) }, `ابدأ من ${level} مباشرة`),
    ]),
    el('div', { class: 'chips', style: 'justify-content:center;margin-top:12px' }, ['B1', 'B2', 'C1'].map(lv => el('button', { class: 'chip' + (lv === level ? ' active' : ''), onclick: () => pick(lv) }, `ابدأ من ${lv}`))),
  ]));
}
function finishPlacement(sess) {
  const pl = sess.placement;
  const level = pl?.level || store.profile.placementQuiz?.level || 'B1';
  setLevel(level, firstUnitOfLevel(level).id);
  store.setProfile({ placementAt: Date.now(), unitId: firstUnitOfLevel(level).id });
  if (pl) store.addAssessment({ id: uid(), at: Date.now(), kind: 'placement', unitId: null, level, bands: { fluency: pl.fluency, lexical: pl.vocabulary, grammar: pl.grammar }, overall: null, cefr: level, unitScore: null, summary: pl.summary || '', strengths: [], improve: [], sessionId: sess.id });
  return { score: null, summary: pl ? `مستواك: ${level}. ${pl.summary || ''}` : `الاختبار اتقطع قبل النهاية، فاتحدد المستوى من اختبار القواعد: ${level}.`, strengths: [], mistakes: [], tips: [`هتبدأ من وحدة "${firstUnitOfLevel(level).title}".`], phrases: [] };
}

async function gradeAssessment(sess) {
  const kind = sess.mode === 'assess' ? 'weekly' : 'unit';
  const unit = sess.unitId ? anyUnit(sess.unitId) : currentUnit();
  const level = unit?.level || store.profile.level || 'B1';
  const transcript = sess.messages.filter(m => !m.hidden).map(m => `${m.role === 'user' ? 'Learner' : 'Examiner'}: ${m.text}`).join('\n');
  const raw = await ask({ system: assessmentReportPrompt({ level, unit: kind === 'unit' ? unit : null, kind }), messages: [{ role: 'user', content: 'TRANSCRIPT:\n' + transcript + '\n\nWrite the assessment report JSON now.' }] });
  const d = extractJSON(raw);
  if (!d?.bands) return { score: null, summary: raw.trim(), strengths: [], mistakes: [], tips: [], phrases: [] };
  const num = (x) => (x === null || x === undefined || x === '' ? null : Number(x));
  const bands = { fluency: num(d.bands.fluency), lexical: num(d.bands.lexical), grammar: num(d.bands.grammar), task: num(d.bands.task) };
  const vals = Object.values(bands).filter(x => x != null);
  const overall = num(d.overall) ?? (vals.length ? Math.round(vals.reduce((a, x) => a + x, 0) / vals.length * 2) / 2 : null);
  const a = { id: uid(), at: Date.now(), kind, track: unit?.track || 'english', unitId: kind === 'unit' ? unit?.id : (unit?.id || null), level, bands, overall, cefr: d.cefr || level, unitScore: num(d.unitScore), understanding: d.understanding || null, summary: d.summary || '', strengths: d.strengths || [], improve: d.improve || [], nextFocus: d.nextFocus || '', sessionId: sess.id };
  store.addAssessment(a);
  sess.assessment = a;
  if (kind === 'unit' && unit) {
    store.setUnitAssessed(unit.id, a.unitScore ?? Math.round((overall || 0) / 9 * 100));
    maybeAdvanceUnit(unit.id);
  }
  return { score: overall ? Math.round(overall / 9 * 10) : null, summary: a.summary + (a.understanding?.feedback ? ' ' + a.understanding.feedback : ''), strengths: a.strengths, mistakes: (a.improve || []).map(x => ({ original: x.example || '', corrected: x.fix || '', note: x.point || '' })), tips: a.nextFocus ? [a.nextFocus] : [], phrases: [] };
}
function bandEl(label, v) { return el('div', { class: 'band' }, [el('b', { text: v == null ? '—' : String(v) }), el('span', { text: label })]); }
function assessmentCard(a) {
  return el('div', { class: 'card' }, [
    el('div', { class: 'eyebrow', text: (a.kind === 'weekly' ? '📝 التقييم الأسبوعي' : '🏁 اختبار الوحدة') + ` · Band ${a.overall ?? '—'} · ${a.cefr}` + (a.unitScore != null ? ` · ${a.unitScore}%` : '') }),
    el('div', { class: 'bands' }, [bandEl('طلاقة', a.bands.fluency), bandEl('مفردات', a.bands.lexical), bandEl('قواعد', a.bands.grammar), bandEl('المهمة', a.bands.task)]),
    a.understanding ? el('div', {}, [el('div', { class: 'eyebrow', style: 'margin-top:8px', text: `🧠 فهم المفهوم: ${a.understanding.score ?? '—'}%` }), el('div', { class: 'understand' }, [
      el('div', { class: 'col' }, [el('b', { text: '✅ Covered' }), ...(a.understanding.covered || []).map(x => el('div', { text: '• ' + x }))]),
      el('div', { class: 'col' }, [el('b', { text: '❌ Missed' }), ...(a.understanding.missed || []).map(x => el('div', { text: '• ' + x })), ...(a.understanding.misconceptions || []).map(x => el('div', { text: '⚠️ ' + x }))]),
    ])]) : null,
    a.kind === 'unit' && a.unitScore != null ? el('p', { class: 'muted small', text: a.unitScore >= PASS_SCORE ? '✅ عدّيت الوحدة.' : `تحتاج ${PASS_SCORE}% عشان تعدّي الوحدة. راجع ${a.track === 'aipm' ? 'المفهوم والنقاط الأساسية' : 'القاعدة والمفردات'} وأعد الاختبار.` }) : null,
  ]);
}

// ---------- chat ----------
let session = null;
let busy = false;

async function startSession(scenario, { drive = false, minutes = null, quiet = false, extra = {}, briefing = true, voice = false } = {}) {
  quranPause();
  speech.unlockAudio();
  if (!providerReady()) {
    modal({ title: 'محتاج نضبط الذكاء الاصطناعي الأول', body: 'افتح الإعدادات واختار المزوّد (Claude أو GPT أو Ollama) وحط المفتاح أو عنوان الخادم.', actions: [{ label: 'الإعدادات', primary: true, onClick: () => showView('settings') }] });
    return;
  }
  const active = store.activeSession();
  if (active) {
    if (!quiet) { const ok = await confirmDialog('في محادثة مفتوحة', 'تحب تقفل المحادثة الحالية وتبدأ واحدة جديدة؟'); if (!ok) return; }
    await endSession(active, { silent: true });
  }
  const mins = minutes ?? (Number(store.settings.defaultMinutes) || null);
  session = store.addSession({
    id: uid(), scenarioId: scenario.id, scenario, title: scenario.title, emoji: scenario.emoji, mode: scenario.mode || 'scenario',
    startedAt: Date.now(), endedAt: null, messages: [], report: null, usage: emptyUsage(),
    plannedMin: mins, focus: weeklyFocus(), unitId: scenario.unitId || null, assessment: !!scenario.assessment, track: scenario.track || null, kind: scenario.kind || null, ...extra,
  });
  showView('chat');
  if (drive) showDrive();
  if (session.mode === 'shadow') { await shadowPrepare(); return; }
  if (session.mode === 'drill') { await drillPrepare({ voice: drive || voice || !!(store.settings.callMode && speech.canListen()) }); return; }
  if (drive && briefing && store.settings.briefing) await speakBriefing();
  await sendToCoach('[START]', { hidden: true });
  if (!session) return;
  if (drive || (store.settings.callMode && speech.canListen())) startCall();
}

// Which error type to focus on: the most frequent category in the last 7 days (or overall).
function weeklyFocus() {
  const all = allMistakes().filter(m => m.category);
  const recent = all.filter(m => m.at >= Date.now() - 7 * 86400000);
  const g = groupByCategory(recent.length >= 2 ? recent : all);
  return g.length && g[0][1].length >= 2 ? g[0][0] : '';
}
const FOCUS_EN = { 'verb-tense': 'verb tenses', 'subject-verb': 'subject-verb agreement', articles: 'articles (a, an, the)', prepositions: 'prepositions', 'word-order': 'word order', vocabulary: 'word choice', spelling: 'spelling', plural: 'singular and plural', questions: 'forming questions', pronouns: 'pronouns', 'missing-words': 'missing words', 'arabic-interference': 'literal translation from Arabic', naturalness: 'natural phrasing', pronunciation: 'pronunciation', other: 'general accuracy' };

// coach prompt + the picture rules (not in tests or quizzes, where a picture could give answers away)
function systemFor(sess) {
  const base = baseSystemFor(sess);
  const noPics = ['vocab', 'placement', 'assess', 'shadow'].includes(sess.mode) || sess.assessment;
  return visualsOn() && !noPics ? base + visualRules({ track: sess.track === 'aipm' ? 'aipm' : 'english' }) : base;
}
function baseSystemFor(sess) {
  const s = store.settings;
  const spoken = callMode && effectiveCorrectionMode() === 'spoken';
  if (sess.mode === 'listen') return listeningSystemPrompt({ level: s.level, topic: sess.scenario.topic, learnerName: s.name });
  if (sess.mode === 'vocab') return vocabQuizSystemPrompt({ level: s.level, words: sess.quizWords || [], learnerName: s.name });
  const turns = sess.messages.filter(m => m.role === 'user' && !m.hidden).length;
  if (sess.mode === 'placement') return placementSystemPrompt({ learnerName: s.name, job: learnerJob(), quizLevel: store.profile.placementQuiz?.level, turns });
  if (sess.mode === 'assess') return assessmentSystemPrompt({ level: store.profile.level || 'B1', learnerName: s.name, job: learnerJob(), unit: currentUnit(), turns });
  let timing = '';
  if (sess.plannedMin) {
    const elapsed = Math.floor((Date.now() - sess.startedAt) / 60000);
    const left = sess.plannedMin - elapsed;
    timing = `the session is planned for ${sess.plannedMin} minutes; ${elapsed} have passed. ` + (left <= 0 ? 'Time is up: say a warm goodbye now, in one or two sentences, and do not ask another question.' : left <= 2 ? 'Start wrapping up naturally.' : 'Keep the conversation going.');
  }
  if (sess.track === 'aipm') {
    const u = aiUnitById(sess.unitId); const sc = sess.scenario;
    if (u) return aipmSystemPrompt({ unit: u, sc, learnerName: s.name, job: learnerJob(), knownWords: store.knownWords(), turns, spokenCorrections: spoken });
  }
  const unit = sess.unitId ? unitById(sess.unitId) : null;
  return coachSystemPrompt({ scenario: sess.scenario, level: s.level, learnerName: s.name, knownWords: store.knownWords(), focus: sess.focus ? FOCUS_EN[sess.focus] : '', timing, spokenCorrections: spoken, unit, job: unit || sess.scenarioId === 'free' ? learnerJob() : '', assessment: !!sess.assessment, turns });
}
function effectiveCorrectionMode() {
  const m = store.settings.correctionMode || 'screen';
  return driveMode && m === 'screen' ? 'spoken' : m;
}

function openChat() {
  session = store.activeSession();
  const box = $('#messages'); box.innerHTML = '';
  $('#hint-box').hidden = true;
  $('#call-bar').hidden = true; $('#btn-call').classList.remove('active');
  if (!session) {
    $('#chat-title').textContent = 'مفيش محادثة مفتوحة';
    $('#chat-sub').textContent = '';
    box.append(el('div', { class: 'empty' }, [
      el('p', { text: 'ابدأ محادثة جديدة من الرئيسية.' }),
      el('button', { class: 'btn primary', 'data-nav': 'home' }, 'الرئيسية'),
    ]));
    $('.composer').hidden = true; $('#btn-end').hidden = true;
    return;
  }
  $('.composer').hidden = false; $('#btn-end').hidden = false;
  $('#chat-title').textContent = `${session.emoji} ${session.title}`;
  $('#chat-sub').textContent = `You: ${session.scenario.learnerRole} · Coach: ${session.scenario.role}`; $('#chat-sub').dir = 'ltr';
  for (const m of session.messages) renderMessage(m);
  scrollBottom();
}

function scrollBottom() {
  const box = $('#messages');
  requestAnimationFrame(() => { box.scrollTop = box.scrollHeight; });
}

function renderMessage(m) {
  if (m.hidden) return;
  const box = $('#messages');
  const wrap = el('div', { class: `msg ${m.role === 'user' ? 'me' : 'ai'}`, 'data-id': m.id });
  if (m.tag) wrap.append(el('div', { class: 'msg-tag', text: m.tag }));
  wrap.append(el('div', { class: 'bubble', text: m.text }));
  if (m.ar && store.settings.showArabic) wrap.append(el('div', { class: 'msg-ar', text: m.ar }));
  if (m.role === 'assistant' && m.visual && visualsOn()) { const v = renderVisual(m.visual, { getPhoto: photoFor(), compact: true }); if (v) wrap.append(v); }
  if (m.role === 'assistant') {
    const tools = el('div', { class: 'bubble-tools' });
    if (speech.canSpeak()) tools.append(el('button', { title: 'اسمع', onclick: () => speech.speak(m.text) }, '🔊'));
    tools.append(el('button', { title: 'ترجم', onclick: () => translate(m) }, '🌐'));
    wrap.append(tools);
    if (m.vocab?.length) {
      const chips = el('div', { class: 'vocab-chips' });
      for (const v of m.vocab) {
        chips.append(el('span', { class: 'vchip saved', onclick: () => modal({ title: v.word, body: el('div', {}, [el('p', { text: v.meaning }), el('p', { class: 'muted small', text: v.example, dir: 'ltr' })]) }) }, `${v.word} · ${v.meaning}`));
      }
      wrap.append(chips);
    }
  } else if (m.correction) {
    const c = m.correction;
    if (!c.hasError) {
      wrap.append(el('div', { class: 'correction ok', text: '✓ جملة سليمة' }));
    } else {
      const box2 = el('div', { class: 'correction' });
      const en = el('div', { class: 'en' });
      if (c.original && c.original !== c.corrected) en.append(el('div', { class: 'orig', text: c.original }));
      en.append(el('div', { class: 'fix', text: c.corrected || '' }));
      box2.append(en);
      if (c.better) box2.append(el('div', { class: 'better en', text: '💡 ' + c.better }));
      if (store.settings.showArabic && c.explanation) box2.append(el('div', { class: 'ar', text: c.explanation }));
      wrap.append(box2);
    }
  }
  box.append(wrap);
}

function apiMessages(sess) {
  return sess.messages.map(m => ({ role: m.role, content: m.role === 'assistant' ? (m.raw || m.text) : m.text }));
}

function setStatus(text, isErr = false) {
  const s = $('#chat-status'); s.textContent = text || ''; s.classList.toggle('err', isErr);
}

async function sendToCoach(text, { hidden = false } = {}) {
  if (!session || busy) return;
  if (session.mode === 'drill') { if (!hidden && session.drill) { store.touchStreak(); dlogTurn(session); await drillTurn(text); } return; }
  busy = true;
  let resumeCall = false, finishAfterReply = false;
  const userMsg = { id: uid(), role: 'user', text, hidden };
  session.messages.push(userMsg);
  store.updateSession(session.id, { messages: session.messages });
  renderMessage(userMsg);
  if (!hidden) { store.touchStreak(); dlogTurn(session); }
  const typing = el('div', { class: 'msg ai' }, [el('div', { class: 'bubble typing' }, [el('i'), el('i'), el('i')])]);
  $('#messages').append(typing); scrollBottom();
  $('#btn-send').disabled = true;
  setStatus('');
  try {
    const system = systemFor(session);
    const raw = await ask({ system, messages: apiMessages(session) });
    const data = extractJSON(raw);
    const reply = (data?.reply || (data ? '' : raw) || '').trim() || '…';
    const correction = data?.correction && !hidden ? {
      hasError: !!data.correction.hasError,
      original: data.correction.original || text,
      corrected: data.correction.corrected || '',
      explanation: data.correction.explanation || '',
      better: data.correction.better || '',
      category: CATEGORIES[data.correction.category] ? data.correction.category : '',
    } : null;
    const vocab = Array.isArray(data?.vocab) ? data.vocab.filter(v => v && v.word).slice(0, 3) : [];
    if (correction) { userMsg.correction = correction; }
    const aiMsg = { id: uid(), role: 'assistant', text: reply, raw: data ? JSON.stringify(data) : raw, vocab };
    if (data?.visual && visualsOn()) aiMsg.visual = data.visual;
    session.messages.push(aiMsg);
    if (vocab.length) store.addVocab(vocab);
    // vocabulary quiz: apply the coach's verdict to spaced repetition
    if (session.mode === 'vocab' && data?.grade?.word && data.grade.result) {
      const card = store.vocab.find(v => v.word.toLowerCase() === String(data.grade.word).toLowerCase());
      if (card) { store.updateVocab(card.id, schedule(card, data.grade.result === 'correct' ? 2 : 0)); session.quizResults = session.quizResults || []; session.quizResults.push(data.grade.result); }
    }
    if (session.mode === 'placement' && data?.placement?.level) session.placement = data.placement;
    const gradedMode = session.mode === 'vocab' || session.mode === 'placement' || session.mode === 'assess' || session.assessment || session.track === 'aipm';
    const finished = (gradedMode && data?.done === true && !hidden) || (session.plannedMin && Date.now() - session.startedAt >= session.plannedMin * 60000 && !hidden);
    store.updateSession(session.id, { messages: session.messages, quizResults: session.quizResults, placement: session.placement });
    typing.remove();
    lastCoachText = reply; $('#drive-coach').textContent = reply; showDriveVisual(aiMsg.visual);
    // re-render the user's bubble with its correction
    const old = $(`.msg[data-id="${userMsg.id}"]`); if (old) old.remove();
    renderMessage(userMsg);
    renderMessage(aiMsg);
    scrollBottom();
    updateDueBadge();
    if (callMode) {
      setCallState('🔊 المدرّب بيتكلم…');
      const interrupted = await speech.speak(reply, { rate: store.settings.ttsRate, bargeIn: !!store.settings.bargeIn });
      if (interrupted) setCallState('👂 سمعتك…');
      if (finished) { finishAfterReply = true; } else resumeCall = true; // listening restarts in finally, once busy is cleared
    } else if (store.settings.autoSpeak && speech.canSpeak()) {
      speech.speak(reply, { rate: store.settings.ttsRate, onState: (st) => setStatus(st === 'speaking' ? '🔊 بيتكلم…' : '') });
    }
    if (finished) finishAfterReply = true;
  } catch (e) {
    typing.remove();
    session.messages.pop(); // drop the unanswered user message so it can be resent
    store.updateSession(session.id, { messages: session.messages });
    const old = $(`.msg[data-id="${userMsg.id}"]`); if (old) old.remove();
    if (!hidden) $('#chat-input').value = text;
    setStatus('⚠️ ' + errText(e), true);
    console.error(e);
    if (callMode) { setCallState('⚠️ حصل خطأ، بسمعك تاني…'); setTimeout(() => { if (callMode) callListen(); }, 1500); }
  } finally {
    busy = false; $('#btn-send').disabled = false;
    if (finishAfterReply) endSession();
    else if (resumeCall && callMode) callListen();
  }
}
let lastCoachText = '';

async function translate(m) {
  try {
    setStatus('بترجم…');
    const raw = await ask({ system: 'Translate the user\'s English text into natural Arabic (Egyptian is fine). Reply with the translation only.', messages: [{ role: 'user', content: m.text }] });
    setStatus('');
    modal({ title: 'الترجمة', body: el('div', {}, [el('p', { class: 'muted small', text: m.text, dir: 'ltr' }), el('p', { text: raw.trim() })]) });
  } catch (e) { setStatus('⚠️ ' + errText(e), true); }
}

async function showHint() {
  if (!session || busy) return;
  const hb = $('#hint-box');
  if (!hb.hidden) { hb.hidden = true; return; }
  hb.hidden = false; hb.textContent = 'بفكر في اقتراحات…';
  try {
    const transcript = session.messages.filter(m => !m.hidden).map(m => `${m.role === 'user' ? 'Learner' : 'Coach'}: ${m.text}`).join('\n') || 'Coach: (conversation just started)';
    const raw = await ask({ system: hintSystemPrompt(store.settings.level), messages: [{ role: 'user', content: transcript + '\n\nSuggest what the learner could say next.' }] });
    const data = extractJSON(raw);
    hb.innerHTML = '';
    hb.append(el('div', { class: 'eyebrow', text: 'ممكن تقول:' }));
    for (const s of data?.suggestions || []) {
      hb.append(el('div', { class: 'h', onclick: () => { $('#chat-input').value = s.en; hb.hidden = true; $('#chat-input').focus(); } }, [s.en, el('small', { text: s.ar || '' })]));
    }
    if (!data?.suggestions?.length) hb.textContent = raw.trim();
  } catch (e) { hb.textContent = '⚠️ ' + errText(e); }
}

async function endSession(sess = session, { silent = false } = {}) {
  if (!sess) return;
  await endCall();
  speech.stopSpeaking();
  const userTurns = sess.messages.filter(m => m.role === 'user' && !m.hidden);
  if (!userTurns.length) {
    store.deleteSession(sess.id);
    hideDrive(); keepAwake(false);
    if (!silent) showView('home');
    session = null;
    return;
  }
  store.updateSession(sess.id, { endedAt: Date.now() });
  if (silent) { session = null; hideDrive(); return; }
  const wasDrive = driveMode;
  const spokenSummary = wasDrive || effectiveCorrectionMode() === 'end';
  setStatus('بجهّز التقرير…'); setDriveState('📋 بجهّز الملخص…');
  $('#btn-end').disabled = true;
  try {
    if (sess.mode === 'vocab') {
      const r = sess.quizResults || []; const ok = r.filter(x => x === 'correct').length;
      sess.report = { score: r.length ? Math.round(ok / r.length * 10) : null, summary: `راجعت ${r.length} كلمة وعرفت ${ok} منها.`, strengths: [], mistakes: [], tips: ok < r.length ? ['الكلمات اللي غلطت فيها هترجعلك بكرة في المراجعة.'] : [], phrases: [] };
    } else if (sess.mode === 'shadow') {
      sess.report = sess.report || { score: null, summary: 'تمرين تكرار.', strengths: [], mistakes: [], tips: [], phrases: [] };
    } else if (sess.mode === 'drill') {
      sess.report = sess.report || (sess.drill ? drillReport(sess) : { score: null, summary: 'تمرين بناء الجملة.', strengths: [], mistakes: [], tips: [], phrases: [] });
      store.updateSession(sess.id, { drill: sess.drill });
    } else if (sess.mode === 'placement') {
      sess.report = finishPlacement(sess);
    } else if (sess.mode === 'assess' || sess.assessment) {
      sess.report = await gradeAssessment(sess);
    } else {
      const transcript = sess.messages.filter(m => !m.hidden).map(m => `${m.role === 'user' ? 'Learner' : 'Coach'}: ${m.text}`).join('\n');
      const raw = await ask({ system: summarySystemPrompt(store.settings.level), messages: [{ role: 'user', content: 'TRANSCRIPT:\n' + transcript + '\n\nWrite the report JSON now.' }] });
      sess.report = extractJSON(raw) || { score: null, summary: raw.trim(), strengths: [], mistakes: [], tips: [], phrases: [] };
    }
    store.updateSession(sess.id, { report: sess.report, assessment: sess.assessment, placement: sess.placement });
    dlogScore(sess);
    if (sess.unitId && !sess.assessment && userTurns.length >= 3) { store.markScenarioDone(sess.unitId, sess.scenarioId); maybeAdvanceUnit(sess.unitId); }
  } catch (e) {
    toast('التقرير متعملش: ' + errText(e), 4000);
  } finally {
    $('#btn-end').disabled = false; setStatus('');
  }
  session = null;
  if (spokenSummary && sess.report && !sess.report.spoken && speech.canSpeak()) {
    setDriveState('🔊 الملخص');
    await speakReport(sess.report);
  }
  hideDrive();
  showReport(store.sessions.find(s => s.id === sess.id));
}

// Reads the end-of-session report aloud (English for the corrections; Arabic too when the voice engine can say it).
async function speakReport(r) {
  const parts = [];
  if (r.score) parts.push(`Session over. Your score is ${r.score} out of 10.`);
  const mk = (r.mistakes || []).slice(0, 4);
  if (mk.length) {
    parts.push(`${mk.length === 1 ? 'One thing' : mk.length + ' things'} to work on.`);
    mk.forEach((m, i) => parts.push(`${i + 1}. Instead of "${m.original}", say "${m.corrected}".`));
  } else parts.push('No major mistakes. Well done!');
  if (r.phrases?.length) parts.push('Phrases to remember: ' + r.phrases.slice(0, 3).join('. ') + '.');
  if (speech.usingCloud() && r.tips?.length) parts.push(r.tips[0]);
  parts.push('Great job today. See you tomorrow!');
  try { await speech.speak(parts.join(' '), { rate: store.settings.ttsRate }); } catch {}
}

function showReport(sess) {
  const r = sess.report;
  const body = $('#report-body'); body.innerHTML = '';
  body.append(el('div', { class: 'card center' }, [
    el('div', { class: 'eyebrow', text: `${sess.emoji} ${sess.title}` }),
    el('div', { class: 'score-big', text: r?.score ? `${r.score}/10` : '—' }),
    el('p', { class: 'muted', text: r?.summary || 'مفيش تقرير للجلسة دي.' }),
    el('p', { class: 'muted small', text: `⏱️ ${fmtDuration((sess.endedAt || Date.now()) - sess.startedAt)} · 💰 ${fmtUSD(sess.usage?.cost || 0)}${fmtLocal(sess.usage?.cost || 0, store.settings) ? ' ≈ ' + fmtLocal(sess.usage?.cost || 0, store.settings) : ''}` }),
  ]));
  if (r?.drill) {
    const nx = r.drill.nextId ? sbUnitById(r.drill.nextId) : null; const same = sbUnitById(r.drill.unitId);
    body.append(el('div', { class: 'card center' }, [
      el('div', { class: 'eyebrow', text: '🧱 بناء الجملة · صح من أول محاولة' }),
      el('div', { class: 'result-level', text: `${r.drill.pct}%` }),
      el('p', { class: 'muted small', text: `${r.drill.right} من ${r.drill.answered} · تعدّي النمط من ${SB_PASS}%${r.drill.passed ? ' ✅' : ''}` }),
      el('div', { class: 'row gap wrap', style: 'justify-content:center' }, [
        nx ? el('button', { class: 'btn primary', onclick: () => startSb(nx) }, `▶ النمط الجاي: ${ltr(nx.title)}`) : null,
        same ? el('button', { class: nx ? 'btn' : 'btn primary', onclick: () => startSb(same) }, '🔁 كرّر النمط ده تاني') : null,
      ]),
    ]));
  }
  if (sess.assessment) body.append(assessmentCard(sess.assessment));
  if (sess.placement) body.append(el('div', { class: 'card center' }, [el('div', { class: 'eyebrow', text: 'نتيجة اختبار الكلام' }), el('div', { class: 'result-level', text: sess.placement.level }), el('div', { class: 'bands' }, [bandEl('طلاقة', sess.placement.fluency), bandEl('مفردات', sess.placement.vocabulary), bandEl('قواعد', sess.placement.grammar), bandEl('المستوى', sess.placement.level)])]));
  if (r?.strengths?.length) body.append(el('div', { class: 'card' }, [el('div', { class: 'eyebrow', text: '✅ نقاط قوة' }), el('ul', { class: 'report-list' }, r.strengths.map(s => el('li', { text: s })))]));
  if (r?.mistakes?.length) body.append(el('div', { class: 'card' }, [el('div', { class: 'eyebrow', text: '✏️ أهم الأخطاء' }), ...r.mistakes.map(m => el('div', { class: 'mistake' }, [
    el('div', { class: 'en' }, [el('span', { class: 'orig', text: m.original || '' }), ' → ', el('span', { class: 'fix', text: m.corrected || '' })]),
    el('div', { class: 'muted small', text: m.note || '' }),
  ]))]));
  if (r?.tips?.length) body.append(el('div', { class: 'card' }, [el('div', { class: 'eyebrow', text: '💡 نصايح' }), el('ul', { class: 'report-list' }, r.tips.map(s => el('li', { text: s })))]));
  if (r?.phrases?.length) body.append(el('div', { class: 'card' }, [el('div', { class: 'eyebrow', text: '🗣️ عبارات تفتكرها' }), el('ul', { class: 'report-list', dir: 'ltr' }, r.phrases.map(s => el('li', { text: s })))]));
  const row = el('div', { class: 'row gap wrap' });
  row.append(el('button', { class: 'btn', onclick: () => { showTranscript(sess); } }, 'عرض المحادثة'));
  row.append(el('button', { class: 'btn danger-ghost', onclick: async () => { if (await confirmDialog('حذف الجلسة', 'متأكد؟')) { store.deleteSession(sess.id); showView('home'); } } }, 'حذف'));
  body.append(row);
  showView('report');
}
function showTranscript(sess) {
  const b = el('div', { dir: 'ltr', style: 'text-align:left' });
  for (const m of sess.messages.filter(x => !x.hidden)) b.append(el('p', {}, [el('b', { text: m.role === 'user' ? 'You: ' : 'Coach: ' }), m.text]));
  modal({ title: sess.title, body: b });
}

// ---------- call mode: hands-free loop (listen -> send -> speak -> listen) ----------
let callMode = false;
let callEmptyRounds = 0;

function setCallState(text, listening = false) {
  const st = $('#call-state');
  st.textContent = text;
  st.classList.toggle('listening', listening);
  setDriveState(text, listening ? 'listening' : /🔊/.test(text) ? 'speaking' : '');
}

// ---------- driving overlay ----------
let driveMode = false;
let driveTimer = null;
// ---- karaoke: bigger text + the spoken word highlighted in the drive overlay ----
const normSpace = (t) => String(t || '').replace(/\s+/g, ' ').trim();
function karaokeBuild(box, text) {
  const D = normSpace(text);
  const wrap = el('span', { class: 'kara' }); const words = []; let pos = 0;
  D.split(' ').forEach((w, k) => { if (!w) return; if (k) wrap.append(' '); const s = el('span', { class: 'w', text: w }); s.__start = pos; words.push(s); wrap.append(s); pos += w.length + 1; });
  box.textContent = ''; box.append(wrap); box.scrollTop = 0;
  return (box.__k = { wrap, D, words, cur: -1 });
}
// map a character index in the spoken text to one in the text on screen
function karaokeMap(S, D, i) {
  if (S === D) return i;
  if (D && S.length > D.length && S.startsWith(D)) { const p = D.length + 1; const n = Math.round((S.length + 1) / p); if (n > 1 && S === Array(n).fill(D).join(' ')) return i % p; } // repeated dhikr
  if (S.endsWith(D)) { const off = S.length - D.length; return i >= off ? i - off : -1; } // "Number 3. <sentence>"
  let off = S.indexOf(D); if (off >= 0) return i >= off && i < off + D.length ? i - off : -1;
  off = D.indexOf(S); if (off >= 0) return off + i;
  return -2;
}
function karaokeWord(spoken, index) {
  const box = $('#drive-coach');
  if (!box || $('#drive').hidden || box.classList.contains('audio-time')) return;
  let k = box.__k && box.contains(box.__k.wrap) ? box.__k : null;
  if (spoken === null) { if (k) { k.wrap.classList.remove('live'); k.words.forEach(w => w.classList.remove('on', 'said')); k.cur = -1; } return; }
  if (!k) { const shown = normSpace(box.textContent); if (!shown && !spoken) return; k = karaokeBuild(box, shown || spoken); }
  let j = karaokeMap(spoken, k.D, index);
  if (j === -2) { if (adhkar) return; k = karaokeBuild(box, spoken); j = index; } // a line that wasn't on screen yet: show it
  k.wrap.classList.add('live');
  if (j < 0) return;
  let cur = 0; for (let n = 0; n < k.words.length; n++) { if (k.words[n].__start <= j) cur = n; else break; }
  if (cur === k.cur) return;
  k.cur = cur;
  k.words.forEach((w, n) => { w.classList.toggle('said', n < cur); w.classList.toggle('on', n === cur); });
  const w = k.words[cur];
  if (w && (w.offsetTop + w.offsetHeight > box.scrollTop + box.clientHeight - 8 || w.offsetTop < box.scrollTop)) box.scrollTo({ top: Math.max(0, w.offsetTop - box.clientHeight / 3), behavior: 'smooth' });
}
// ---- pictures next to what the coach says ----
const visualsOn = () => store.settings.visuals !== false;
let photoFinder = null;
function photoFor() {
  if (store.settings.visualPhotos === false) return null;
  return (photoFinder = photoFinder || makePhotoFinder({ load: () => store.getExtra('photoCache') || {}, save: (c) => store.setExtra('photoCache', c) }));
}
function showDriveVisual(v) {
  const box = $('#drive-visual'); if (!box) return;
  const key = v ? JSON.stringify(v) : '';
  if (key && box.__key === key && !box.hidden) return; // same picture: keep it, no flicker
  box.__key = key;
  box.innerHTML = '';
  const node = v && visualsOn() && store.settings.driveVisuals !== false ? renderVisual(v, { getPhoto: photoFor() }) : null;
  box.hidden = !node;
  if (node) box.append(node);
}
function syncVisualToggle() { const b = $('#drive-pics'); if (b) { b.classList.toggle('off', store.settings.driveVisuals === false); b.hidden = !visualsOn(); } }
function applyDriveFont() { $('#drive').style.setProperty('--drive-font', (store.settings.driveFont || 32) + 'px'); }

function showDrive() {
  driveMode = true;
  applyDriveFont(); showDriveVisual(null); syncVisualToggle();
  $('#drive').hidden = false;
  $('#drive-title').textContent = session ? `${session.emoji} ${session.title}` : '';
  $('#drive-coach').textContent = ''; $('#drive-you').textContent = '';
  setDriveState('🚗 بنجهّز…');
  keepAwake(true);
  clearInterval(driveTimer);
  driveTimer = setInterval(() => {
    if (!session) return;
    const el = Math.floor((Date.now() - session.startedAt) / 1000);
    const mm = String(Math.floor(el / 60)).padStart(2, '0'), ss = String(el % 60).padStart(2, '0');
    $('#drive-timer').textContent = session.plannedMin ? `${mm}:${ss} / ${session.plannedMin}:00` : `${mm}:${ss}`;
  }, 1000);
}
function hideDrive() {
  driveMode = false;
  $('#drive').hidden = true;
  clearInterval(driveTimer); driveTimer = null;
}
function setDriveState(text, cls = '') {
  syncDriveRight();
  const d = $('#drive-state'); if (!d) return;
  d.textContent = text; d.className = 'drive-state ' + cls;
}
// Next session of the AI PM track (starts the track if needed).
function nextAiSession() { const u = currentAiUnit() || startAiTrack(); return nextScenarioInUnit(u) || u.sessions[0]; }
function driveScenario() {
  const tr = store.settings.driveTrack || 'english';
  if (tr === 'sb') return sbScenario(currentSbUnit());
  if (tr === 'aipm') return nextAiSession();
  if (tr === 'mix') { const last = store.sessions.filter(x => x.endedAt).slice(-1)[0]; return last?.track === 'aipm' ? todayScenario() : nextAiSession(); }
  return todayScenario();
}
async function startDrive(minutes) {
  speech.unlockAudio();
  const sc = driveScenario();
  await startSession(sc, { drive: true, minutes, quiet: true });
}

// ---------- adhkar player (Arabic TTS in the driving overlay) ----------
let adhkar = null; // { paused, skip, stop, rate }
function setAdhkarUI(on) {
  if (on) showDriveVisual(null);
  $('#adhkar-actions').hidden = !on; $('#drive-main-actions').hidden = on;
  $('#drive-coach').classList.toggle('ar', on); $('#drive-you').classList.toggle('ar', on);
  $('#drive-coach').dir = on ? 'rtl' : 'ltr'; $('#drive-you').dir = on ? 'rtl' : 'ltr';
}
function adhkarChunks(item, full) {
  // repeated short dhikr are spoken in groups of up to 10 in one TTS request
  const n = item.count > 10 && !full ? 10 : item.count;
  const groups = [];
  for (let left = n; left > 0; left -= 10) groups.push(Math.min(10, left));
  return { n, groups };
}
async function playAdhkar(period) {
  if (adhkar) return false;
  speech.unlockAudio();
  const au = (store.settings.adhkarAudio || {})[period];
  if (au?.kind) return playAdhkarAudio(period, au);
  const items = adhkarList(period);
  adhkar = { paused: false, skip: false, stop: false, rate: Number(store.settings.adhkarRate) || 1 };
  showDrive(); setAdhkarUI(true); keepAwake(true);
  $('#drive-title').textContent = `🤲 ${PERIOD_AR[period]}`;
  $('#drive-timer').textContent = '';
  const canAr = speech.canSpeakArabic();
  if (!canAr) toast('الجهاز ده مفيش فيه صوت عربي: هتظهر الأذكار على الشاشة بس. فعّل المحرك السحابي من الإعدادات عشان تتقري بالصوت.', 6000);
  let finished = false; let reached = 0;
  try {
    for (let i = 0; i < items.length && !adhkar.stop; i++) {
      const it = items[i]; reached = i + 1;
      const { n, groups } = adhkarChunks(it, store.settings.adhkarFull);
      adhkar.skip = false;
      let doneReps = 0;
      $('#drive-coach').textContent = it.text;
      for (const g of groups) {
        if (adhkar.skip || adhkar.stop) break;
        setDriveState(`${i + 1}/${items.length} · ${it.title}${n > 1 ? ` · ×${n}` : ''}`, 'speaking');
        $('#drive-you').textContent = n > 1 ? `التكرار ${doneReps + 1}–${doneReps + g} من ${n}${it.count > n ? ` (أكمل إلى ${it.count})` : ''}` : (it.note || '');
        while (adhkar.paused && !adhkar.stop && !adhkar.skip) await new Promise(r => setTimeout(r, 200));
        if (adhkar.skip || adhkar.stop) break;
        const text = Array(g).fill(it.text).join(' ');
        if (canAr) { try { await speech.speak(text, { rate: adhkar.rate, lang: 'ar' }); } catch {} }
        else await new Promise(r => setTimeout(r, Math.min(8000, 1500 + text.length * 40)));
        if (!adhkar.paused) doneReps += g;
      }
      if (!adhkar.stop && !adhkar.skip && it.count > n) { $('#drive-you').textContent = `أكمل بنفسك إلى ${it.count} مرة`; }
    }
    finished = !adhkar.stop;
  } finally {
    adhkar = null;
    setAdhkarUI(false);
    hideDrive(); keepAwake(false);
    dlogAdhkar(period, finished, finished ? '' : `${reached}/${items.length}`); wsRefresh();
    if (finished) toast('✅ تمت الأذكار، تقبّل الله');
  }
  return true;
}
// ----- recorded adhkar: local file / direct URL (speed control) or SoundCloud embed -----
let adhkarAudioEl = null;
const fmtTime = (s) => { s = Math.max(0, Math.floor(s || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
async function playAdhkarAudio(period, au) {
  adhkar = { paused: false, skip: false, stop: false, rate: Number(store.settings.adhkarRate) || 1, audio: au.kind !== 'sc' };
  showDrive(); setAdhkarUI(true); keepAwake(true);
  $('#drive-title').textContent = `🤲 ${PERIOD_AR[period]} · ${au.name || (au.kind === 'sc' ? 'SoundCloud' : 'تسجيل')}`;
  $('#drive-timer').textContent = '';
  $('#adhkar-back').hidden = au.kind === 'sc'; $('#adhkar-next').textContent = au.kind === 'sc' ? '⏭ تخطي' : '⏩ 30 ث';
  $('#adhkar-slower').disabled = $('#adhkar-faster').disabled = au.kind === 'sc';
  let finished = false;
  try {
    if (au.kind === 'sc') finished = await playSoundCloud(au.url);
    else {
      let src = au.url;
      if (au.kind === 'file') { const blob = await blobStore.get(`adhkar-${period}`); if (!blob) throw new Error('الملف مش موجود على الجهاز. ارفعه تاني من الإعدادات.'); src = URL.createObjectURL(blob); }
      finished = await playAudioFile(src, PERIOD_AR[period]);
      if (au.kind === 'file') URL.revokeObjectURL(src);
    }
  } catch (e) { toast('تشغيل التسجيل فشل: ' + (e?.message || e), 5000); }
  finally {
    adhkar = null; setAdhkarUI(false); $('#adhkar-embed').hidden = true; $('#adhkar-embed').innerHTML = '';
    $('#adhkar-back').hidden = true; $('#adhkar-next').textContent = '⏭ التالي'; $('#adhkar-slower').disabled = $('#adhkar-faster').disabled = false;
    $('#drive-coach').classList.remove('audio-time');
    hideDrive(); keepAwake(false);
    dlogAdhkar(period, finished); wsRefresh();
    if (finished) toast('✅ تمت الأذكار، تقبّل الله');
  }
  return true;
}
function playAudioFile(src, title) {
  return new Promise((resolve) => {
    const a = adhkarAudioEl || (adhkarAudioEl = new Audio());
    a.src = src; a.playbackRate = adhkar.rate; a.preservesPitch = true; a.preload = 'auto';
    $('#drive-coach').textContent = '0:00'; $('#drive-coach').classList.add('audio-time');
    const tick = () => { if (!adhkar) return; $('#drive-coach').textContent = `${fmtTime(a.currentTime)} / ${fmtTime(a.duration)}`; $('#drive-you').textContent = `السرعة ×${adhkar.rate.toFixed(2)}${adhkar.paused ? ' · متوقف' : ''}`; };
    const end = (ok) => { a.ontimeupdate = a.onended = a.onerror = null; try { a.pause(); } catch {} clearInterval(iv); try { navigator.mediaSession?.setActionHandler('play', null); navigator.mediaSession?.setActionHandler('pause', null); } catch {} resolve(ok); };
    a.ontimeupdate = tick; a.onended = () => end(true); a.onerror = () => { toast('الملف الصوتي مش بيشتغل.'); end(false); };
    const iv = setInterval(() => {
      if (!adhkar) return;
      if (adhkar.stop) return end(false);
      if (adhkar.skip) { adhkar.skip = false; a.currentTime = Math.min((a.duration || 0) - 1, a.currentTime + 30); }
      if (adhkar.back) { adhkar.back = false; a.currentTime = Math.max(0, a.currentTime - 15); }
      if (a.playbackRate !== adhkar.rate) a.playbackRate = adhkar.rate;
      if (adhkar.paused && !a.paused) a.pause();
      if (!adhkar.paused && a.paused && !a.ended) a.play().catch(() => {});
      tick();
    }, 250);
    setDriveState(`🎵 ${title}`, 'speaking');
    try {
      if ('mediaSession' in navigator) {
        navigator.mediaSession.metadata = new MediaMetadata({ title, artist: 'English Coach' });
        navigator.mediaSession.setActionHandler('play', () => { if (adhkar) adhkar.paused = false; });
        navigator.mediaSession.setActionHandler('pause', () => { if (adhkar) adhkar.paused = true; });
        navigator.mediaSession.setActionHandler('seekbackward', () => { if (adhkar) adhkar.back = true; });
        navigator.mediaSession.setActionHandler('seekforward', () => { if (adhkar) adhkar.skip = true; });
      }
    } catch {}
    a.play().catch(() => { toast('اضغط ▶️ استمرار عشان يبدأ الصوت'); if (adhkar) { adhkar.paused = true; $('#adhkar-pause').textContent = '▶️ استمرار'; } });
  });
}
function loadScript(src) { return new Promise((res, rej) => { if (document.querySelector(`script[src="${src}"]`)) return res(); const s = el('script', { src }); s.onload = res; s.onerror = () => rej(new Error('تعذر تحميل مشغّل ساوند كلاود')); document.head.append(s); }); }
async function playSoundCloud(url) {
  const box = $('#adhkar-embed'); box.hidden = false; box.innerHTML = '';
  $('#drive-coach').textContent = ''; $('#drive-you').textContent = 'اضغط ▶ في المشغّل لو ما بدأش لوحده. السرعة مش متاحة في ساوند كلاود.';
  setDriveState('🎵 ساوند كلاود', 'speaking');
  const frame = el('iframe', { src: `https://w.soundcloud.com/player/?url=${encodeURIComponent(url)}&auto_play=true&hide_related=true&show_comments=false&show_user=false&visual=false&color=%232563eb`, allow: 'autoplay', scrolling: 'no' });
  box.append(frame);
  let widget = null;
  try { await loadScript('https://w.soundcloud.com/player/api.js'); widget = window.SC?.Widget?.(frame); } catch {}
  return new Promise((resolve) => {
    let done = false;
    const end = (ok) => { if (done) return; done = true; clearInterval(iv); try { widget?.pause(); } catch {} resolve(ok); };
    if (widget) {
      try {
        widget.bind(window.SC.Widget.Events.FINISH, () => end(true));
        widget.bind(window.SC.Widget.Events.PLAY_PROGRESS, (e) => { if (adhkar) $('#drive-coach').textContent = fmtTime((e.currentPosition || 0) / 1000); });
      } catch {}
    }
    const iv = setInterval(() => {
      if (!adhkar) return end(false);
      if (adhkar.stop || adhkar.skip) return end(adhkar.skip);
      if (widget) { try { if (adhkar.paused) widget.pause(); else widget.isPaused?.((p) => { if (p && adhkar && !adhkar.paused && adhkar.userPaused) widget.play(); }); } catch {} }
    }, 300);
  });
}
function renderAdhkarAudioFields() {
  const box = $('#adhkar-audio-fields'); if (!box) return; box.innerHTML = '';
  const cfg = store.settings.adhkarAudio || { m: null, e: null };
  for (const p of ['m', 'e']) {
    const cur = cfg[p];
    const status = el('span', { class: 'st', text: cur ? (cur.kind === 'file' ? `📁 ${cur.name || 'ملف'}${cur.size ? ` (${(cur.size / 1048576).toFixed(1)} MB)` : ''}` : cur.kind === 'sc' ? `☁️ ساوند كلاود: ${cur.url}` : `🔗 ${cur.url}`) : 'مفيش تسجيل: هتتقري بالصوت الآلي' });
    // iOS: a display:none input inside a <label> and a bare accept="audio/*" both make Files grey out mp3s, so use a real button + explicit extensions
    const fileInput = el('input', { type: 'file', accept: 'audio/*,.mp3,.m4a,.aac,.wav,.ogg,.opus', class: 'vhidden', 'aria-label': 'ملف الأذكار' });
    fileInput.onchange = async (e) => {
      const f = e.target.files[0]; if (!f) return;
      const ext = (f.name.split('.').pop() || '').toLowerCase();
      const mime = f.type || ({ mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', wav: 'audio/wav', ogg: 'audio/ogg', opus: 'audio/ogg' }[ext] || 'audio/mpeg');
      try { await blobStore.put(`adhkar-${p}`, f.type ? f : new Blob([f], { type: mime })); store.setSettings({ adhkarAudio: { ...cfg, [p]: { kind: 'file', name: f.name, size: f.size } } }); toast('اتخزن على جهازك ✅'); }
      catch (err) { toast('مقدرتش أخزن الملف: ' + (err?.message || err), 4000); }
      renderAdhkarAudioFields();
    };
    const linkBtn = el('button', { class: 'btn small', onclick: () => {
      const inp = el('input', { class: 'input', dir: 'ltr', placeholder: 'https://soundcloud.com/… أو رابط mp3 مباشر', value: cur && cur.kind !== 'file' ? cur.url : '' });
      modal({ title: `رابط ${PERIOD_AR[p]}`, body: el('div', {}, [inp, el('p', { class: 'muted small', text: 'رابط ساوند كلاود بيتشغل في مشغّلهم جوه التطبيق (بدون تحكم في السرعة). الرابط المباشر لملف mp3 بيتشغل بتحكم كامل.' })]), actions: [{ label: 'إلغاء' }, { label: 'حفظ', primary: true, onClick: () => {
        const url = inp.value.trim(); if (!url) return;
        const sc = /soundcloud\.com/i.test(url);
        store.setSettings({ adhkarAudio: { ...store.settings.adhkarAudio, [p]: { kind: sc ? 'sc' : 'url', url, name: sc ? 'SoundCloud' : url.split('/').pop() } } });
        renderAdhkarAudioFields();
      } }] });
    } }, '🔗 رابط');
    const clearBtn = cur ? el('button', { class: 'btn small danger-ghost', onclick: async () => { if (cur.kind === 'file') { try { await blobStore.del(`adhkar-${p}`); } catch {} } store.setSettings({ adhkarAudio: { ...store.settings.adhkarAudio, [p]: null } }); renderAdhkarAudioFields(); } }, 'حذف') : null;
    box.append(el('div', { class: 'audio-row' }, [el('b', { text: PERIOD_AR[p], style: 'min-width:90px' }), status]),
      el('div', { class: 'audio-row' }, [el('button', { class: 'btn small', onclick: () => fileInput.click() }, '📁 اختار ملف'), fileInput, linkBtn, clearBtn]));
  }
  box.append(el('p', { class: 'muted small', text: 'لو الملف جايلك على تيليجرام أو واتساب: افتحه هناك → مشاركة → «حفظ في الملفات» (Save to Files)، وبعدين من هنا اضغط «اختار ملف» → «تصفّح» (Browse) واختاره. أي صيغة صوت بتنفع (mp3, m4a…).' }));
}

function bindAdhkar() {
  const bump = (d) => { if (!adhkar) return; adhkar.rate = Math.max(0.6, Math.min(2, +(adhkar.rate + d).toFixed(2))); store.setSettings({ adhkarRate: adhkar.rate }); toast(`السرعة ×${adhkar.rate.toFixed(2)}`, 1200); if (!adhkar.audio) speech.stopSpeaking(); };
  $('#adhkar-slower').onclick = () => bump(-0.1);
  $('#adhkar-faster').onclick = () => bump(0.1);
  $('#adhkar-next').onclick = () => { if (!adhkar) return; adhkar.skip = true; if (!adhkar.audio) { adhkar.paused = false; speech.stopSpeaking(); } };
  $('#adhkar-back').onclick = () => { if (adhkar) adhkar.back = true; };
  $('#adhkar-pause').onclick = (e) => { if (!adhkar) return; adhkar.paused = !adhkar.paused; adhkar.userPaused = adhkar.paused; e.currentTarget.textContent = adhkar.paused ? '▶️ استمرار' : '⏸ إيقاف'; if (adhkar.paused) { if (!adhkar.audio) speech.stopSpeaking(); setDriveState('⏸ متوقف'); } else if (adhkar.audio) setDriveState('🎵 الأذكار', 'speaking'); };
  $('#adhkar-stop').onclick = () => { if (!adhkar) return; adhkar.stop = true; adhkar.paused = false; speech.stopSpeaking(); };
}

// A short spoken briefing before the first coach line (what to focus on today).
async function speakBriefing() {
  const parts = [];
  const name = store.settings.name ? `, ${store.settings.name}` : '';
  parts.push(`Hello${name}. Starting your driving session.`);
  const last = store.sessions.filter(x => x.endedAt && x.report).slice(-1)[0];
  if (last?.report?.score) parts.push(`Last time you scored ${last.report.score} out of 10.`);
  if (session?.focus) parts.push(`Today we focus on ${FOCUS_EN[session.focus] || session.focus}.`);
  const due = dueCards(store.vocab).length;
  if (due) parts.push(`You have ${due} words to review. Say "review words" any time.`);
  parts.push(session?.track === 'aipm' ? `Today's AI product session: ${session.scenario.title}. Let's go.` : `Today's scenario: ${session.scenario.title}. Let's go.`);
  setDriveState('🔊 إحاطة اليوم', 'speaking');
  try { await speech.speak(parts.join(' '), { rate: store.settings.ttsRate }); } catch {}
}

let lastSpeechAt = 0;
let callPaused = false;

async function autoEndForSilence() {
  const sess = session;
  await endCall();
  if (!sess) return;
  setDriveState('🔇 سكوت طويل، بنقفل…');
  try { await speech.speak('I have not heard you for a while, so I will end the session now.', { rate: store.settings.ttsRate }); } catch {}
  endSession(sess);
}

// Voice commands handled by the app itself (never sent to the coach). Returns true when handled.
const NUM_WORDS = { five: 5, ten: 10, fifteen: 15, twenty: 20, thirty: 30, forty: 40, 'forty five': 45, sixty: 60 };
async function handleVoiceCommand(raw) {
  const t = String(raw || '').toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!t) return false;
  const say = async (txt) => { setCallState('🔊 المدرّب بيتكلم…'); $('#drive-coach').textContent = txt; try { await speech.speak(txt, { rate: store.settings.ttsRate }); } catch {} };
  const resume = () => { if (callMode) callListen(); };
  let m;
  if (callPaused) {
    if (/^(ok |okay |coach )?(continue|resume|go on|i'm back|i am back|let's continue|lets continue)$/.test(t)) { callPaused = false; await say('Welcome back. Go on.'); resume(); return true; }
    return false;
  }
  if (session?.mode === 'drill' && !DRILL_VOICE_OK.test(t)) return false; // in a drill almost everything said is an answer
  if (/^(coach )?(end call|end the call|end session|end the session|stop|stop the session|hang up|finish|that's enough|thats enough|goodbye coach|bye coach)$/.test(t)) {
    const sess = session; await endCall(); await say('Okay, ending the session.'); if (sess) endSession(sess); return true;
  }
  if (/^(repeat|repeat that|say that again|say it again|again|pardon|sorry what|what did you say)$/.test(t)) {
    if (lastCoachText) await say(lastCoachText); resume(); return true;
  }
  if (/^(slower|slow down|speak slower|too fast)$/.test(t)) { store.setSettings({ ttsRate: Math.max(0.7, +(store.settings.ttsRate - 0.1).toFixed(2)) }); await say('Okay, slower.'); resume(); return true; }
  if (/^(faster|speed up|speak faster|too slow)$/.test(t)) { store.setSettings({ ttsRate: Math.min(1.3, +(store.settings.ttsRate + 0.1).toFixed(2)) }); await say('Okay, faster.'); resume(); return true; }
  if (/^(pause|wait|hold on|one moment|give me a minute)$/.test(t)) { callPaused = true; await say('Paused. Say "continue" when you are ready.'); resume(); return true; }
  if (/^(help|what can i say|commands)$/.test(t)) { await say('You can say: repeat, slower, faster, translate, what does a word mean, new topic, AI lesson, English practice, sentence practice, review words, tell me a story, repeat after me, pause, a number of minutes, or end call.'); resume(); return true; }
  if ((m = t.match(/^(?:what does|what's|what is) (.+?) (?:mean|means)$/)) || (m = t.match(/^(?:meaning of|define|explain) (.+)$/))) {
    const word = m[1].replace(/^(the word |the phrase )/, '').trim();
    setCallState('💭 بشرح…');
    try {
      const data = extractJSON(await ask({ system: explainWordPrompt(), messages: [{ role: 'user', content: word }] }));
      const txt = `${word}: ${data?.en || ''}` + (speech.usingCloud() && data?.ar ? ` بالعربي: ${data.ar}` : '');
      showDriveVisual({ type: 'word', word, emoji: data?.emoji || '', ar: data?.ar || '', photo: data?.photo || '' });
      $('#drive-coach').textContent = txt; await say(txt);
    } catch (e) { await say('Sorry, I could not look that up.'); }
    resume(); return true;
  }
  if (/^(translate|translation|translate that|in arabic|what does that mean in arabic)$/.test(t)) {
    if (!lastCoachText) { resume(); return true; }
    setCallState('💭 بترجم…');
    try {
      const ar = (await ask({ system: 'Translate the user\'s English text into natural Arabic (Egyptian is fine). Reply with the translation only.', messages: [{ role: 'user', content: lastCoachText }] })).trim();
      $('#drive-coach').textContent = ar; toast(ar, 6000);
      if (speech.usingCloud()) await say(ar); else await say('The translation is on the screen.');
    } catch { await say('Sorry, translation failed.'); }
    resume(); return true;
  }
  if ((m = t.match(/^(?:set |give me |let's do |lets do |make it |i have )?(\d+|five|ten|fifteen|twenty|thirty|forty five|forty|sixty) minutes?$/))) {
    const n = NUM_WORDS[m[1]] || parseInt(m[1], 10);
    if (session && n > 0) { session.plannedMin = n; session.startedAt = Math.min(session.startedAt, Date.now()); store.updateSession(session.id, { plannedMin: n }); await say(`Okay, ${n} minutes.`); } 
    resume(); return true;
  }
  if (/^(new topic|change topic|change the topic|next topic|another topic|something else|new scenario)$/.test(t)) {
    await say('Okay, new topic.'); await switchSession(randomScenario()); return true;
  }
  if (/^(ai lesson|ai session|next ai session|ai product management|product management|ai track|next lesson|continue the ai track)$/.test(t)) {
    const sc = nextAiSession(); await say(`Okay. ${sc.title}.`); await switchSession(sc); return true;
  }
  if (/^(english practice|english lesson|english track|back to english|english scenario)$/.test(t)) {
    const sc = todayScenario(); await say(`Okay. ${sc.title}.`); await switchSession(sc); return true;
  }
  if (/^(sentence practice|sentence builder|sentence drill|sentence building|build sentences|practice sentences)$/.test(t)) {
    const u = currentSbUnit(); await say(`Okay. Sentence practice: ${u.title}.`); await switchSession(sbScenario(u)); return true;
  }
  if (/^(review words|review my words|vocabulary review|review vocabulary|let's review words|lets review words)$/.test(t)) {
    const due = dueCards(store.vocab).slice(0, 10);
    if (!due.length) { await say('You have no words to review right now.'); resume(); return true; }
    await say(`Okay, let's review ${due.length} words.`); await switchSession(vocabScenario(due.length), { quizWords: due.map(w => ({ word: w.word, meaning: w.meaning, example: w.example })) }); return true;
  }
  if (/^(tell me a story|listening|listening practice|a story|story time|story)$/.test(t)) { await say('Okay, listen carefully.'); await switchSession(listeningScenario('')); return true; }
  if (/^(repeat after me|shadowing|pronunciation practice|practice pronunciation)$/.test(t)) { await say('Okay, repeat after me.'); await switchSession(shadowScenario()); return true; }
  return false;
}
function randomScenario() {
  const pool = SCENARIOS.filter(x => x.id !== session?.scenarioId && (x.level === store.settings.level || Math.random() < 0.3));
  return pool[Math.floor(Math.random() * pool.length)] || SCENARIOS[0];
}
// End the current session quietly and start another one in the same (call / drive) setting.
async function switchSession(scenario, extra = {}, minutes = null) {
  const wasDrive = driveMode;
  const prev = session;
  callMode = false; callPaused = false;
  await speech.stopListening();
  if (prev) { const turns = prev.messages.filter(m => m.role === 'user' && !m.hidden).length; store.updateSession(prev.id, { endedAt: Date.now() }); if (!turns) store.deleteSession(prev.id); }
  session = null;
  $('#call-bar').hidden = true; $('#btn-call').classList.remove('active');
  await startSession(scenario, { drive: wasDrive, quiet: true, extra, minutes: minutes ?? prev?.plannedMin ?? null, briefing: false, voice: true });
  if (session && !callMode && !wasDrive) startCall();
}

function startCall() {
  if (!session || callMode) return;
  speech.unlockAudio();
  if (!speech.canListen()) {
    modal({ title: 'الميكروفون مش متاح هنا', body: IS_IOS ? 'على iPhone لازم تفعّل المحرك السحابي: الإعدادات ← الصوت ← "سحابي (OpenAI)" وحط مفتاح OpenAI.' : 'المتصفح ده مش بيدعم التعرف على الكلام. جرّب Chrome أو فعّل المحرك السحابي من الإعدادات.', actions: [{ label: 'إغلاق' }, { label: 'الإعدادات', primary: true, onClick: () => showView('settings') }] });
    return;
  }
  keepAwake(true);
  callMode = true; callEmptyRounds = 0; callPaused = false; lastSpeechAt = Date.now();
  $('#call-bar').hidden = false;
  $('#btn-call').classList.add('active');
  $('#call-transcript').textContent = '';
  speech.stopSpeaking();
  // if the coach just spoke and we are idle, start listening right away; if a reply is in flight, the loop resumes after it
  if (!busy) callListen();
  else setCallState('⏳ مستني رد المدرّب…');
}

// 🔄 Restart: close every piece of audio (mic, recognizer, playback, audio engine) and start
// listening again in the SAME session, from the same point: nothing in the conversation is lost.
let restarting = false;
function restartSession() {
  if (!session || restarting) return;
  restarting = true;
  callMode = false; callPaused = false;
  speech.hardReset(); // runs inside the tap, so iOS lets the new audio start
  setCallState('🔄 ريستارت…');
  $('#drive-you').textContent = ''; $('#call-transcript').textContent = '';
  setTimeout(async () => {
    try {
      const t0 = Date.now();
      while (busy && Date.now() - t0 < 15000) await new Promise(r => setTimeout(r, 200)); // a reply in flight finishes first
      if (!session) return;
      if (lastCoachText) { // say the last line again so you know where you stopped
        busy = true; setCallState('🔊 كمّلنا من نفس النقطة');
        $('#drive-coach').textContent = lastCoachText;
        try { await speech.speak(lastCoachText, { rate: store.settings.ttsRate }); } catch {}
        busy = false;
      }
      if (session) startCall();
    } finally { restarting = false; }
  }, 500);
}

async function endCall(reason) {
  if (!callMode) return;
  callMode = false;
  $('#call-bar').hidden = true;
  $('#btn-call').classList.remove('active');
  speech.stopSpeaking();
  await speech.stopListening();
  speech.releaseMic();
  callPaused = false;
  if (!driveMode) keepAwake(false);
  setStatus(reason || '');
}
// Resume listening when the app comes back (after a phone call or switching apps).
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && callMode && !busy && !speech.isListening()) setTimeout(() => { if (callMode && !busy && !speech.isListening()) callListen(); }, 600);
});

async function callListen() {
  if (!callMode || busy || speech.isListening()) return;
  $('#call-transcript').textContent = '';
  setCallState('🎙️ بسمعك… اتكلم', true);
  let gotFinal = false;
  if (callPaused) setCallState('⏸️ متوقف مؤقتاً — قول "continue"', true);
  await speech.startListening({
    onPartial: (t) => { $('#call-transcript').textContent = t; $('#drive-you').textContent = t; },
    onFinal: async (t) => {
      gotFinal = true; callEmptyRounds = 0; lastSpeechAt = Date.now();
      $('#call-transcript').textContent = t; $('#drive-you').textContent = t;
      if (await handleVoiceCommand(t)) return;
      if (callPaused) { setTimeout(() => callListen(), 300); return; }
      if (session?.mode === 'shadow') { shadowTurn(t); return; }
      setCallState('💭 المدرّب بيفكر…');
      sendToCoach(t);
    },
    onState: (st, why) => {
      $('#btn-mic').classList.toggle('listening', st === 'listening');
      if (st === 'idle' && callMode && !gotFinal && !busy) {
        // silence or a dropped recognizer: listen again after a short pause
        callEmptyRounds++;
        const idleMin = Number(store.settings.idleEndMin);
        if (idleMin > 0 && Date.now() - lastSpeechAt > idleMin * 60000 * (callPaused ? 3 : 1)) { autoEndForSilence(); return; }
        if (why === 'not_granted' || why === 'not-allowed' || why === 'service-not-allowed' || why === 'audio-capture') { endCall('⚠️ الميكروفون مش متاح: ' + why); setCallState('⚠️ الميكروفون وقف (' + why + '). اضغط 🔄 ريستارت'); $('#call-bar').hidden = false; return; }
        const fatal = why === 'network' || why === 'language-not-supported';
        if (fatal && callEmptyRounds >= 3) { endCall(); setCallState('⚠️ خطأ متكرر من محرك الكلام: ' + why); $('#call-bar').hidden = false; return; }
        setCallState(callEmptyRounds >= 3 ? '🤫 مش سامعك… قرّب من الميكروفون (' + why + ')' : '… لحظة (' + why + ')');
        setTimeout(() => { if (callMode && !busy && !speech.isListening()) callListen(); }, fatal ? 1500 : 600);
      }
    },
    onError: (msg) => { $('#call-transcript').textContent = '⚠️ ' + msg; },
  });
}

// ---------- sentence builder (one pattern at a time: cue → answer → correction → repeat) ----------
function sbState() { const s = store.getExtra('sb') || {}; return { current: s.current || null, units: s.units || {}, pm: { n: Number(s.pm?.n) || 0 } }; }
// What the drill sentences talk about: ideas of the AI product management course, one per round, or everyday sentences.
const sbTopic = () => (store.settings.sbTopic === 'general' ? 'general' : 'aipm');
function sbIdea() { const n = sbState().pm.n % AI_IDEAS.length; const idea = aiIdeaAt(n); const u = aiUnitById(idea.unitId); return { ...idea, n, concept: u.concept.replace(/\s+/g, ' ').slice(0, 2200), terms: u.terms.slice(0, 10) }; }
function currentSbUnit() { const s = sbState(); return sbUnitById(s.current) || SB_UNITS.find(u => !s.units[u.id]?.passedAt) || SB_UNITS[0]; }
function sbPassedCount() { const s = sbState(); return SB_UNITS.filter(u => s.units[u.id]?.passedAt).length; }
const ltr = (t) => `\u2066${t}\u2069`; // keeps an English title in its own order inside Arabic text
const sbFormula = (u) => ({ type: 'formula', title: u.title, blocks: u.blocks, example: u.example });
function startSb(unit = currentSbUnit(), opts = {}) { return startSession(sbScenario(unit), opts); }
function renderSbCard() {
  const u = currentSbUnit(); const st = sbState().units[u.id]; const passed = sbPassedCount();
  $('#sb-card-n').textContent = `${u.n}/${SB_UNITS.length}`;
  $('#sb-card-title').textContent = ltr(`${u.n}. ${u.title}`);
  $('#sb-card-sub').textContent = `${u.ar}${st?.runs ? ` · آخر نتيجة ${st.last}% (محتاج ${SB_PASS}% عشان تعدّي)` : ' · نمط واحد في المرة: اسمع، كوّن الجملة، واتصحّح وكرّر'}`;
  const pm = sbTopic() === 'aipm'; const idea = pm ? sbIdea() : null;
  $$('#sb-topic .chip').forEach(c => { c.classList.toggle('active', c.dataset.topic === sbTopic()); c.onclick = () => { store.setSettings({ sbTopic: c.dataset.topic }); renderSbCard(); }; });
  $('#sb-card-idea').hidden = !pm;
  if (pm) { const box = $('#sb-card-idea'); box.innerHTML = ''; box.append(el('div', { text: `💡 فكرة الجولة الجاية (${idea.n + 1}/${AI_IDEAS.length}) من «${idea.unitAr}»:` }), el('div', { dir: 'ltr', style: 'text-align:left;margin-top:2px', text: idea.point })); }
  $('#sb-card-progress i').style.width = `${Math.round(passed / SB_UNITS.length * 100)}%`;
  $('#btn-sb-main').textContent = st?.runs ? '🧱 كمّل التمرين' : '🧱 ابدأ التمرين';
  $('#btn-sb-main').onclick = () => startSb(u);
  $('#btn-sb-open').onclick = () => { pathTrack = 'sb'; showView('path'); };
}
function renderSbPath() {
  const cur = currentSbUnit(); const s = sbState(); const passed = sbPassedCount();
  $('#path-level').hidden = false; $('#path-level').textContent = `${cur.n}/${SB_UNITS.length}`; $('#path-level').classList.remove('ai');
  const st = $('#path-status'); st.innerHTML = '';
  st.append(el('div', { class: 'eyebrow', text: `🧱 بناء الجملة · ${passed}/${SB_UNITS.length} نمط اتقنته` }),
    el('b', { text: `النمط الحالي: ${ltr(cur.title)}` }),
    el('div', { class: 'progress' }, [el('i', { style: `width:${Math.round(passed / SB_UNITS.length * 100)}%; background:#d97706` })]),
    el('p', { class: 'muted small', text: sbTopic() === 'aipm' ? `🤖 الجمل دلوقتي عن AI Product Management: كل جولة بتشرح فكرة واحدة من المنهج (${sbIdea().n + 1}/${AI_IDEAS.length}) وكل الجمل اللي بتكوّنها عنها. تقدر ترجّعها جمل عامة من كارت الكورس في الرئيسية.` : '💬 الجمل دلوقتي عامة. تقدر تخليها عن AI Product Management من كارت الكورس في الرئيسية.' }),
    el('p', { class: 'muted small', text: `كورس لحاجة واحدة بس: إزاي تكوّن الجملة صح. كل تمرين نمط واحد: تكرّر جمل نموذجية، تحوّل (نفي / سؤال / زمن)، تكوّن الجملة من إشارة، ترتّب كلمات، وتعمل جملتك. كل غلطة بتتصحح وتكرر الصح مرتين، والجملة بترجعلك تاني في نفس التمرين. تعدّي النمط لما تجيب ${SB_PASS}% من أول محاولة.` }),
    el('div', { class: 'row gap wrap' }, [el('button', { class: 'btn primary', onclick: () => startSb(cur) }, '🧱 ابدأ التمرين'), el('button', { class: 'btn', onclick: () => openUnit(cur.id) }, 'افتح النمط الحالي')]));
  const box = $('#path-levels'); box.innerHTML = '';
  let stage = 0;
  SB_UNITS.forEach(x => {
    if (x.stage !== stage) { stage = x.stage; box.append(el('h3', { class: 'section-title', text: `${stage}. ${SB_STAGES[stage]}` })); }
    const p = s.units[x.id];
    box.append(el('div', { class: 'unit-row' + (cur.id === x.id ? ' current' : p?.passedAt ? ' done' : ''), onclick: () => openUnit(x.id) }, [
      el('div', { class: 't' }, [el('span', { class: 'n', text: `${x.n}.` }), x.title, p?.passedAt ? ' ✅' : cur.id === x.id ? ' ▶' : '', p?.runs ? el('span', { class: 'tag', text: `${p.best}%` }) : null]),
      el('div', { class: 'd', text: x.ar }),
      el('div', { class: 'progress' }, [el('i', { style: `width:${p?.passedAt ? 100 : Math.min(95, p?.best || 0)}%; background:#d97706` })]),
    ]));
  });
  $('#path-assessments').innerHTML = '';
}
function renderSbUnit(u) {
  const p = sbState().units[u.id]; const cur = currentSbUnit();
  $('#unit-title').textContent = ltr(`${u.n}. ${u.title}`); $('#unit-ar').textContent = `🧱 بناء الجملة · ${u.ar}`;
  const b = $('#unit-body'); b.innerHTML = '';
  b.append(el('div', { class: 'card' }, [
    el('div', { class: 'eyebrow', text: `📐 النمط · ${p?.runs ? `${p.runs} تمرين · أحسن نتيجة ${p.best}%${p.passedAt ? ' ✅' : ''}` : 'لسه مبدأتش'}` }),
    renderVisual(sbFormula(u), { compact: true }),
    el('p', { class: 'muted', style: 'margin-top:10px', text: u.why }),
    el('div', { class: 'row gap wrap', style: 'margin-top:10px' }, [
      el('button', { class: 'btn primary', onclick: () => startSb(u) }, '🧱 ابدأ التمرين'),
      el('button', { class: 'btn', onclick: () => startSb(u, { drive: true, quiet: true }) }, '🚗 في وضع السواقة'),
      cur.id !== u.id ? el('button', { class: 'btn small', onclick: () => { const s = sbState(); s.current = u.id; store.setExtra('sb', s); toast('بقى النمط الحالي'); renderSbUnit(u); } }, 'اجعله النمط الحالي') : null,
    ]),
  ]));
  b.append(el('div', { class: 'card' }, [el('div', { class: 'eyebrow', text: '✅ أمثلة' }), ...u.examples.map(x => el('div', { class: 'sb-ex' }, [el('div', { class: 'en', dir: 'ltr', text: x.en }), el('div', { class: 'muted small', text: x.ar }), speech.canSpeak() ? el('button', { class: 'btn small', onclick: () => speech.speak(x.en) }, '🔊') : null]))]));
  b.append(el('div', { class: 'card' }, [el('div', { class: 'eyebrow', text: '⚠️ أخطاء شائعة عند العرب' }), ...u.pitfalls.map(x => el('div', { class: 'mistake' }, [el('div', { class: 'en' }, [el('span', { class: 'orig', text: x.x }), ' → ', el('span', { class: 'fix', text: x.v })])]))]));
}

// compare what was said with a target sentence, ignoring punctuation, case and contractions
const canon = (t) => norm(String(t || '').replace(/[’‘`]/g, "'")).replace(/\bcan't\b/g, 'can not').replace(/\bcannot\b/g, 'can not').replace(/\bwon't\b/g, 'will not').replace(/n't\b/g, ' not').replace(/\bi'm\b/g, 'i am').replace(/'re\b/g, ' are').replace(/'ll\b/g, ' will').replace(/'ve\b/g, ' have').replace(/\b(it|he|she|that|there|what|where|who|here)'s\b/g, '$1 is').replace(/\s+/g, ' ').trim();
const sameSentence = (a, b) => !!canon(a) && canon(a) === canon(b);
const DRILL_LABEL = { repeat: '🔁 كرّر', transform: '🔧 حوّل', tell: '🗣️ كوّن الجملة', order: '🧩 رتّب', free: '✍️ جملتك' };
const DRILL_VOICE_OK = /^(coach )?(end call|end the call|end session|end the session|stop the session|hang up|goodbye coach|bye coach|repeat that|say that again|say it again|pardon|what did you say|slower|slow down|speak slower|too fast|faster|speed up|speak faster|too slow|pause|hold on|one moment|give me a minute|continue|resume|help|what can i say|commands|translate|translation|translate that|in arabic|new topic|english practice|ai lesson|review words|sentence practice|sentence builder|sentence drill)$/;

async function drillSpeak(text, slow = false) {
  const rate = slow ? Math.min(store.settings.ttsRate, 0.9) : store.settings.ttsRate;
  if (callMode) { try { await speech.speak(text, { rate }); } catch {} }
  else if (store.settings.autoSpeak && speech.canSpeak()) { speech.stopSpeaking(); speech.speak(text, { rate }).catch(() => {}); }
}
async function drillPrepare({ voice = false } = {}) {
  const sess = session;
  const unit = sbUnitById(sess.scenario.sbUnitId) || currentSbUnit();
  busy = true;
  setCallState('💭 بجهّز التمرين…');
  const typing = el('div', { class: 'msg ai' }, [el('div', { class: 'bubble typing' }, [el('i'), el('i'), el('i')])]);
  $('#messages').append(typing);
  try {
    const st = sbState();
    const review = SB_UNITS.filter(u => st.units[u.id]?.passedAt && u.id !== unit.id).sort(() => Math.random() - 0.5).slice(0, 2);
    const topic = sbTopic() === 'aipm' ? sbIdea() : null;
    const data = extractJSON(await ask({ system: drillItemsPrompt({ unit, level: store.settings.level, job: learnerJob(), review, topic }), messages: [{ role: 'user', content: 'Write the items now.' }] }));
    const seen = new Set();
    const items = (Array.isArray(data?.items) ? data.items : []).map(x => ({ type: DRILL_LABEL[x?.type] ? x.type : 'transform', say: normSpace(x?.say), answer: normSpace(x?.answer), ar: normSpace(x?.ar) }))
      .filter(x => x.answer && (x.type === 'repeat' || x.say) && !seen.has(canon(x.answer)) && seen.add(canon(x.answer))).slice(0, 14);
    if (items.length < 6) throw new Error('رد غير متوقع من الموديل');
    if (session !== sess) return;
    const idea = topic ? normSpace(data?.idea).slice(0, 420) : ''; const ideaAr = topic ? normSpace(data?.ideaAr).slice(0, 420) : '';
    sess.drill = { unitId: unit.id, items, queue: items.map((_, i) => i), phase: 'answer', target: '', tries: 0, reps: 0, first: {}, returns: {}, topic: topic ? { unitId: topic.unitId, unit: topic.unit, point: topic.point, n: topic.n } : null, idea };
    store.updateSession(sess.id, { drill: sess.drill });
    const introText = `Pattern ${unit.n}: ${unit.title}. ${unit.intro}${topic ? ` Today's product idea, from the unit ${topic.unit}. ${idea || topic.point} Now let's build sentences about it.` : ''}`;
    const intro = { id: uid(), role: 'assistant', text: introText, visual: sbFormula(unit), ar: unit.why + (topic ? ` 💡 فكرة الجولة: ${ideaAr || topic.point}` : '') };
    sess.messages.push(intro); typing.remove(); renderMessage(intro); scrollBottom();
    lastCoachText = introText; $('#drive-coach').textContent = introText; showDriveVisual(sbFormula(unit));
    if (voice) startCall(); // busy is still true, so listening starts after the first cue
    setCallState('🔊 المدرّب بيتكلم…');
    await drillSpeak(introText);
    busy = false;
    if (session === sess) await drillAsk();
  } catch (e) {
    typing.remove(); busy = false;
    setStatus('⚠️ ' + errText(e), true); setDriveState('⚠️ ' + errText(e));
    if (session === sess) { store.deleteSession(sess.id); session = null; hideDrive(); keepAwake(false); }
  }
}
async function drillAsk(prefix = '') {
  const sess = session; if (!sess?.drill) return;
  const d = sess.drill;
  const timeUp = driveMode && sess.plannedMin && Date.now() - sess.startedAt >= sess.plannedMin * 60000; // the clock only rules while driving
  if (!d.queue.length || timeUp) return drillFinish(prefix);
  const idx = d.queue[0]; const it = d.items[idx]; const unit = sbUnitById(d.unitId);
  const seq = drillSeq;
  d.phase = 'answer'; d.target = ''; d.tries = 0; d.reps = 0;
  syncDriveRight();
  const cue = it.type === 'repeat' ? `Repeat: ${it.answer}` : it.say;
  const left = new Set(d.queue).size; const pos = d.items.length - left + 1;
  const msg = { id: uid(), role: 'assistant', text: cue, tag: `${DRILL_LABEL[it.type]} · ${pos}/${d.items.length}${d.returns[idx] ? ' · رجعتلك تاني' : ''}`, ar: it.type === 'repeat' || it.type === 'tell' ? it.ar : '' };
  sess.messages.push(msg); renderMessage(msg); scrollBottom();
  store.updateSession(sess.id, { messages: sess.messages, drill: d });
  lastCoachText = cue; $('#drive-coach').textContent = cue; showDriveVisual(sbFormula(unit));
  $('#drive-title').textContent = `🧱 ${pos}/${d.items.length} · ${DRILL_LABEL[it.type]}`;
  $('#drive-you').textContent = msg.ar || '';
  busy = true; setCallState('🔊 اسمع وجاوب…');
  await drillSpeak(`${prefix} ${cue}`.trim(), it.type === 'repeat');
  busy = false;
  if (seq !== drillSeq) return;
  if (callMode && session === sess) callListen();
}
// ✅ "I said it right" (drive screen): the speech engine misheard a correct answer.
// Counts the sentence as right on the first try, drops its correction, and moves on.
// Pressed late, after the drill already moved to the next sentence, it fixes the one just missed.
let drillSeq = 0;      // bumped by the button: a turn in flight then gives up instead of also moving on
let drillInTurn = false;
function syncDriveRight() { const b = $('#drive-right'); if (b) b.hidden = !(session?.mode === 'drill' && session.drill); }
function drillClearMiss(sess, msgId) {
  const m = msgId && sess.messages.find(x => x.id === msgId);
  if (!m) return;
  m.correction = { hasError: false }; m.counted = true;
  const old = $(`.msg[data-id="${m.id}"]`); if (!old) return;
  renderMessage(m); // appended at the end: move it back to where the old bubble was
  const fresh = $$(`.msg[data-id="${m.id}"]`).pop();
  if (fresh && fresh !== old) old.replaceWith(fresh);
}
async function drillCountRight() {
  const sess = session; const d = sess?.drill;
  if (!d || !d.queue.length || restarting || d.counting) return;
  const cur = d.queue[0];
  const mark = (idx) => { if (d.first[idx] !== true) d.overrides = (d.overrides || 0) + 1; d.first[idx] = true; };
  if (d.phase === 'answer' && !drillInTurn && d.lastMiss && d.lastMiss.idx !== cur) { // the sentence before this one
    mark(d.lastMiss.idx);
    d.queue = d.queue.filter(i => i !== d.lastMiss.idx); delete d.returns[d.lastMiss.idx];
    drillClearMiss(sess, d.lastMiss.msgId); d.lastMiss = null;
    store.updateSession(sess.id, { messages: sess.messages, drill: d });
    toast('✅ الجملة اللي فاتت اتحسبت صح');
    return;
  }
  d.counting = true;
  try {
    speech.unlockAudio();
    const seq = ++drillSeq;
    await speech.stopListening();
    const t0 = Date.now();
    do { speech.stopSpeaking(); await new Promise(r => setTimeout(r, 120)); } while (busy && Date.now() - t0 < 8000); // a turn in flight lets go first
    if (session !== sess || seq !== drillSeq || d.queue[0] !== cur) return;
    mark(cur);
    const lastUser = [...sess.messages].reverse().find(m => m.role === 'user');
    drillClearMiss(sess, d.lastMiss?.idx === cur ? d.lastMiss.msgId : (drillInTurn || d.phase === 'repeat') ? lastUser?.id : null);
    d.lastMiss = null; drillInTurn = false;
    d.queue.shift(); d.phase = 'answer'; d.target = '';
    store.updateSession(sess.id, { messages: sess.messages, drill: d });
    setCallState('✅ اتحسبت صح');
  } finally { d.counting = false; }
  busy = false;
  return drillAsk('Okay, counted as correct.');
}
async function drillJudge(unit, it, heard) {
  try {
    const data = extractJSON(await ask({ system: drillJudgePrompt({ unit, topic: session?.drill?.topic || null }), messages: [{ role: 'user', content: `ITEM TYPE: ${it.type}\nINSTRUCTION: ${it.say || 'Repeat the sentence.'}\nMODEL ANSWER: ${it.answer}\nLEARNER SAID: ${heard}` }] }));
    if (data && typeof data.ok === 'boolean') {
      const corrected = normSpace(data.corrected) || it.answer;
      if (!data.ok && sameSentence(corrected, heard)) return { ok: true };
      return { ok: data.ok, corrected, tip: normSpace(data.tip).slice(0, 120), ar: normSpace(data.ar), category: data.category };
    }
  } catch (e) { console.warn('drill judge failed', e); }
  return wordDiff(canon(it.answer), canon(heard)).score >= 0.9 ? { ok: true } : { ok: false, corrected: it.answer, tip: '', ar: '', category: '' };
}
async function drillTurn(heard) {
  const sess = session; if (!sess?.drill || busy) return;
  const d = sess.drill; if (!d.queue.length) return;
  const idx = d.queue[0]; const it = d.items[idx]; const unit = sbUnitById(d.unitId);
  const seq = drillSeq; drillInTurn = true;
  busy = true; setCallState('💭 بصحّح…');
  speech.stopSpeaking();
  const userMsg = { id: uid(), role: 'user', text: heard };
  sess.messages.push(userMsg); renderMessage(userMsg); scrollBottom();
  const giveUp = /^(skip|next|pass|i don't know|i do not know|i dont know|no idea|tell me|tell me the answer)$/.test(norm(heard.replace(/[’‘`]/g, "'")));
  const requeue = () => { d.queue.shift(); d.returns[idx] = (d.returns[idx] || 0) + 1; if (d.returns[idx] <= 2) d.queue.splice(Math.min(3, d.queue.length), 0, idx); };
  let feedback, visual = null, advance = false;
  if (d.phase === 'answer') {
    let v;
    if (giveUp) v = { ok: false, corrected: it.answer, tip: '', ar: '', skipped: true };
    else if (sameSentence(heard, it.answer)) v = { ok: true };
    else if (it.type === 'repeat') { const { score, missed } = wordDiff(canon(it.answer), canon(heard)); v = score >= 0.85 ? { ok: true } : { ok: false, corrected: it.answer, tip: missed.length ? `Watch: ${missed.slice(0, 3).join(', ')}.` : '', ar: missed.length ? `الكلمات اللي اختلفت: ${missed.join('، ')}` : '', category: 'pronunciation' }; }
    else v = await drillJudge(unit, it, heard);
    if (session !== sess || seq !== drillSeq) { busy = false; return; }
    if (d.lastMiss && d.lastMiss.idx !== idx) d.lastMiss = null; // a new sentence was answered: the earlier miss is settled
    if (d.first[idx] === undefined) d.first[idx] = !!v.ok;
    if (v.ok) {
      userMsg.correction = { hasError: false };
      feedback = ['Correct!', 'Exactly.', 'Well done.', 'Perfect.', 'That\'s right.'][Math.floor(Math.random() * 5)];
      d.queue.shift(); advance = true;
    } else {
      d.phase = 'repeat'; d.target = v.corrected || it.answer; d.tries = 0; d.reps = 0;
      if (!v.skipped) d.lastMiss = { idx, msgId: userMsg.id };
      if (!v.skipped) userMsg.correction = { hasError: true, original: heard, corrected: d.target, explanation: v.ar || '', better: '', category: CATEGORIES[v.category] ? v.category : '' };
      const tip = v.tip ? v.tip.replace(/[.!\s]*$/, '. ') : '';
      feedback = `${v.skipped ? 'No problem.' : 'Not quite.'} ${tip}Say: ${d.target}`;
      visual = { type: 'fix', wrong: v.skipped ? '' : heard, right: d.target, tip: v.tip || '', ar: v.ar || '' };
    }
  } else { // repeat the corrected sentence until it is right twice
    const ok = !giveUp && wordDiff(canon(d.target), canon(heard)).score >= 0.85;
    if (ok && ++d.reps < 2) feedback = `Good. Once more: ${d.target}`;
    else if (ok) { feedback = 'Good.'; requeue(); advance = true; }
    else if (!giveUp && ++d.tries < 3) feedback = `Listen again: ${d.target}`;
    else { feedback = 'Okay, we will come back to this one.'; requeue(); advance = true; }
    if (!advance) visual = { type: 'fix', wrong: '', right: d.target, tip: ok ? 'Once more' : '', ar: '' };
  }
  const old = $(`.msg[data-id="${userMsg.id}"]`); if (old) old.remove(); renderMessage(userMsg);
  const aiMsg = { id: uid(), role: 'assistant', text: feedback }; // in the chat the correction sits under the learner's bubble; the fix card is for the drive screen
  sess.messages.push(aiMsg); renderMessage(aiMsg); scrollBottom();
  store.updateSession(sess.id, { messages: sess.messages, drill: d });
  drillInTurn = false;
  if (advance) { busy = false; return drillAsk(feedback); }
  lastCoachText = feedback; $('#drive-coach').textContent = feedback; showDriveVisual(visual || sbFormula(unit));
  setCallState('🔊 اسمع وكرّر…');
  await drillSpeak(feedback, true);
  busy = false;
  if (seq !== drillSeq) return;
  if (callMode && session === sess) callListen();
}
// Result of a drill session (also when it is ended early); saves progress once.
function drillReport(sess) {
  const d = sess.drill; const unit = sbUnitById(d.unitId) || SB_UNITS[0];
  const answered = Object.keys(d.first).length; const right = Object.values(d.first).filter(Boolean).length;
  const pct = answered ? Math.round(right / answered * 100) : 0;
  const complete = !d.queue.length || answered >= Math.min(8, d.items.length);
  const passed = complete && pct >= SB_PASS;
  const next = nextSbUnit(unit.id);
  if (!d.saved && answered >= 3) {
    d.saved = true;
    const st = sbState(); const u = st.units[unit.id] || { runs: 0, best: 0 };
    u.runs++; u.last = pct; u.best = Math.max(u.best || 0, pct); if (passed && !u.passedAt) u.passedAt = Date.now();
    st.units[unit.id] = u;
    if (d.topic && complete) st.pm.n = (d.topic.n + 1) % AI_IDEAS.length; // the next round moves on to the next idea
    const cur = currentSbUnit();
    if (passed && cur.id === unit.id && next) st.current = next.id; else if (!st.current) st.current = cur.id;
    store.setExtra('sb', st);
  }
  const mistakes = sess.messages.filter(m => m.correction?.hasError).slice(0, 6).map(m => ({ original: m.correction.original, corrected: m.correction.corrected, note: m.correction.explanation }));
  return {
    score: Math.round(pct / 10), summary: `نمط ${ltr(unit.title)}: جاوبت ${right} من ${answered} صح من أول محاولة (${pct}%)${d.overrides ? `، منهم ${d.overrides} حسبتهم إنت صح بالزر` : ''}. ${passed ? (next ? `عدّيت النمط ✅ والجاي: ${ltr(next.title)}.` : 'خلّصت الكورس كله ✅') : complete ? `محتاج ${SB_PASS}% عشان تعدّي، فهنكرر النمط ده تاني.` : 'التمرين مخلصش، كمّله المرة الجاية.'}`,
    strengths: d.topic ? [`💡 فكرة الجولة من ${ltr(d.topic.unit)}: ${ltr(d.idea || d.topic.point)}`] : [], mistakes, tips: passed ? ['كرّر الجمل اللي غلطت فيها بصوت عالي مرتين قبل ما تبدأ النمط الجاي.'] : ['التكرار هو الحل: اعمل نفس التمرين تاني، الجمل هتتغير بس النمط واحد.'],
    phrases: d.items.filter(x => x.type === 'repeat').slice(0, 3).map(x => x.answer), drill: { unitId: unit.id, pct, passed, answered, right, nextId: passed && next ? next.id : null },
  };
}
async function drillFinish(prefix = '') {
  const sess = session; if (!sess?.drill) return;
  sess.report = drillReport(sess);
  const r = sess.report.drill; const next = r.nextId ? sbUnitById(r.nextId) : null;
  const left = sess.plannedMin ? sess.plannedMin - (Date.now() - sess.startedAt) / 60000 : null; // null = no time limit
  const goOn = callMode && driveMode && (left === null || left >= 3); // still driving: another round right away (the next pattern, or the same one again)
  const recap = sess.report.mistakes.slice(0, 3).map(m => `Remember: ${m.corrected}`).join(' ');
  const text = `${prefix} You got ${r.right} out of ${r.answered} right on the first try. ${r.passed ? (next ? `This pattern is done. Next: ${next.title}.` : 'You have finished the whole course. Well done!') : `We will practise this pattern again${goOn ? ' now' : ' next time'}.`} ${recap}`.replace(/\s+/g, ' ').trim();
  sess.report.spoken = true;
  store.updateSession(sess.id, { report: sess.report, drill: sess.drill }); dlogScore(sess);
  const msg = { id: uid(), role: 'assistant', text }; sess.messages.push(msg); renderMessage(msg); scrollBottom();
  store.updateSession(sess.id, { messages: sess.messages });
  lastCoachText = text; $('#drive-coach').textContent = text; showDriveVisual(null);
  busy = true; setCallState('🔊 النتيجة'); await drillSpeak(text); busy = false;
  if (session !== sess) return;
  if (goOn && callMode) return switchSession(sbScenario(currentSbUnit()), {}, left === null ? null : Math.max(3, Math.round(left)));
  endSession(sess);
}

// ---------- shadowing (repeat after me) ----------
async function shadowPrepare() {
  const sess = session;
  busy = true;
  setCallState('💭 بجهّز الجمل…'); setDriveState('💭 بجهّز الجمل…');
  const typing = el('div', { class: 'msg ai' }, [el('div', { class: 'bubble typing' }, [el('i'), el('i'), el('i')])]);
  $('#messages').append(typing);
  try {
    const data = extractJSON(await ask({ system: shadowSentencesPrompt(store.settings.level, sess.focus ? FOCUS_EN[sess.focus] : ''), messages: [{ role: 'user', content: 'Write the sentences now.' }] }));
    const list = (data?.sentences || []).map(x => String(x).trim()).filter(Boolean).slice(0, 8);
    if (list.length < 3) throw new Error('رد غير متوقع من الموديل');
    sess.shadow = { sentences: list, index: 0, attempt: 0, perfect: 0 };
    store.updateSession(sess.id, { shadow: sess.shadow });
    const intro = { id: uid(), role: 'assistant', text: `Repeat after me. ${list.length} sentences. Listen, then say each one back.` };
    sess.messages.push(intro); renderMessage(intro); typing.remove();
    busy = false;
    if (!speech.canListen()) { toast('التمرين ده محتاج ميكروفون.', 3000); return; }
    startCall();
    await shadowSay();
  } catch (e) {
    typing.remove(); busy = false;
    setStatus('⚠️ ' + errText(e), true); setDriveState('⚠️ ' + errText(e));
    store.deleteSession(sess.id); session = null; hideDrive();
  }
}
async function shadowSay(repeatOnly = false) {
  if (!session?.shadow || !callMode) return;
  const sh = session.shadow;
  if (sh.index >= sh.sentences.length) return shadowFinish();
  const target = sh.sentences[sh.index];
  busy = true;
  lastCoachText = target; $('#drive-coach').textContent = target;
  setCallState('🔊 اسمع وكرّر…');
  try { await speech.speak((repeatOnly ? 'Listen again. ' : sh.attempt ? '' : `Number ${sh.index + 1}. `) + target, { rate: Math.min(store.settings.ttsRate, 0.95) }); } catch {}
  busy = false;
  if (callMode) callListen();
}
function wordDiff(target, heard) {
  const a = norm(target).split(' ').filter(Boolean), b = norm(heard).split(' ').filter(Boolean);
  // longest common subsequence to find which target words were heard
  const dp = Array.from({ length: a.length + 1 }, () => new Array(b.length + 1).fill(0));
  for (let i = a.length - 1; i >= 0; i--) for (let j = b.length - 1; j >= 0; j--) dp[i][j] = a[i] === b[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
  const missed = []; let i = 0, j = 0;
  while (i < a.length && j < b.length) { if (a[i] === b[j]) { i++; j++; } else if (dp[i + 1][j] >= dp[i][j + 1]) { missed.push(a[i]); i++; } else j++; }
  while (i < a.length) missed.push(a[i++]);
  return { score: a.length ? dp[0][0] / a.length : 0, missed };
}
async function shadowTurn(heard) {
  if (!session?.shadow) return;
  const sh = session.shadow;
  const target = sh.sentences[sh.index];
  const { score, missed } = wordDiff(target, heard);
  const ok = score >= 0.9;
  const userMsg = { id: uid(), role: 'user', text: heard, correction: ok ? { hasError: false } : { hasError: true, original: heard, corrected: target, explanation: missed.length ? `الكلمات اللي اختلفت: ${missed.join('، ')}` : 'الجملة مختلفة شوية', better: '', category: 'pronunciation' } };
  session.messages.push(userMsg); renderMessage(userMsg); scrollBottom();
  busy = true;
  let feedback;
  if (ok) { sh.perfect++; feedback = ['Great!', 'Perfect.', 'Nice.', 'Excellent.'][sh.index % 4]; sh.index++; sh.attempt = 0; }
  else if (sh.attempt === 0) { feedback = `Almost. ${missed.length ? 'Watch the word' + (missed.length > 1 ? 's' : '') + ': ' + missed.slice(0, 3).join(', ') + '.' : ''} Try once more.`; sh.attempt = 1; }
  else { feedback = `Okay, let's move on. The sentence was: ${target}`; sh.index++; sh.attempt = 0; }
  const aiMsg = { id: uid(), role: 'assistant', text: feedback }; session.messages.push(aiMsg); renderMessage(aiMsg);
  store.updateSession(session.id, { messages: session.messages, shadow: sh });
  setCallState('🔊 المدرّب بيتكلم…'); $('#drive-coach').textContent = feedback;
  try { await speech.speak(feedback, { rate: store.settings.ttsRate }); } catch {}
  busy = false;
  if (!callMode) return;
  if (sh.index >= sh.sentences.length) return shadowFinish();
  await shadowSay(sh.attempt === 1);
}
async function shadowFinish() {
  const sess = session; if (!sess) return;
  const sh = sess.shadow;
  sess.report = { score: Math.round(sh.perfect / sh.sentences.length * 10), summary: `كرّرت ${sh.sentences.length} جملة، ${sh.perfect} منهم مظبوطة من أول مرة.`, strengths: [], mistakes: sess.messages.filter(m => m.correction?.hasError).slice(0, 5).map(m => ({ original: m.correction.original, corrected: m.correction.corrected, note: m.correction.explanation })), tips: sh.perfect < sh.sentences.length ? ['ركّز على الكلمات اللي اختلفت واعمل التمرين تاني بكرة.'] : ['ممتاز! جرّب مستوى أصعب.'], phrases: sh.sentences.slice(0, 3) };
  store.updateSession(sess.id, { report: sess.report }); dlogScore(sess);
  busy = true;
  try { await speech.speak(`Well done. ${sh.perfect} out of ${sh.sentences.length} were perfect on the first try.`, { rate: store.settings.ttsRate }); } catch {}
  busy = false;
  endSession(sess);
}

// ---------- voice exercises (entry points) ----------
function startVocabVoice() {
  const due = dueCards(store.vocab).slice(0, 10);
  if (!due.length) { toast('مفيش كلمات مستحقة للمراجعة دلوقتي 🎉'); return; }
  if (!speech.canListen()) { startCall(); return; }
  startSession(vocabScenario(due.length), { extra: { quizWords: due.map(w => ({ word: w.word, meaning: w.meaning, example: w.example })) } }).then(() => { if (session && !callMode) startCall(); });
}
function startListening(topic) {
  startSession({ ...listeningScenario(topic), topic }).then(() => { if (session && !callMode && speech.canListen()) startCall(); });
}
function startShadow() {
  if (!speech.canListen()) { startCall(); return; }
  startSession(shadowScenario());
}

// mic
let micState = 'idle';
async function toggleMic() {
  if (busy) return;
  speech.unlockAudio();
  if (micState === 'listening' || speech.isListening()) { await speech.stopListening(); return; }
  if (!speech.canListen()) { startCall(); return; } // shows the explanation modal
  speech.stopSpeaking();
  const input = $('#chat-input');
  const before = input.value.trim();
  await speech.startListening({
    onPartial: (t) => { input.value = (before ? before + ' ' : '') + t; },
    onFinal: (t) => {
      const full = ((before ? before + ' ' : '') + t).trim();
      input.value = full;
      if (store.settings.autoSend && full) { input.value = ''; sendToCoach(full); }
    },
    onState: (st) => {
      micState = st;
      $('#btn-mic').classList.toggle('listening', st === 'listening');
      setStatus(st === 'listening' ? '🎙️ بسمعك… اضغط تاني لما تخلص' : '');
    },
    onError: (msg) => setStatus('⚠️ ' + msg, true),
  });
}

function bindChat() {
  const input = $('#chat-input');
  const send = () => { const t = input.value.trim(); if (!t) return; speech.unlockAudio(); input.value = ''; input.style.height = 'auto'; sendToCoach(t); };
  $('#btn-send').onclick = send;
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
  input.addEventListener('input', () => { input.style.height = 'auto'; input.style.height = Math.min(input.scrollHeight, 120) + 'px'; });
  $('#btn-mic').onclick = toggleMic;
  $('#btn-hint').onclick = showHint;
  $('#btn-call').onclick = () => (callMode ? endCall() : startCall());
  $('#btn-call-end').onclick = () => endCall();
  $('#btn-call-restart').onclick = restartSession;
  $('#drive-restart').onclick = restartSession;
  $('#drive-right').onclick = drillCountRight;
  $('#check-skip').onclick = () => { if (!wsCheck) return; wsCheck.jump = true; speech.stopSpeaking(); wsCheck.cancel?.(); };
  $('#check-next').onclick = () => { if (!wsCheck) return; wsCheck.next = true; speech.stopSpeaking(); wsCheck.cancel?.(); };
  $('#check-stop').onclick = () => { if (!wsCheck) return; wsCheck.stop = true; speech.stopSpeaking(); wsCheck.cancel?.(); };
  $('#drive-end').onclick = async () => { const sess = session; await endCall(); if (sess) endSession(sess); else hideDrive(); };
  $('#drive-repeat').onclick = async () => { if (!lastCoachText || busy) return; speech.unlockAudio(); await speech.stopListening(); busy = true; try { await speech.speak(lastCoachText, { rate: store.settings.ttsRate }); } catch {} busy = false; if (callMode) callListen(); };
  $('#btn-end').onclick = async () => { if (session && await confirmDialog('إنهاء المحادثة', 'هنعمل تقرير سريع عن الجلسة. نقفل؟')) endSession(); };
}

// ---------- vocab ----------
let reviewQueue = [];
let reviewFlipped = false;
function renderVocab() {
  $('#vocab-count').textContent = store.vocab.length;
  $('#btn-vocab-voice-2').onclick = startVocabVoice;
  $('#btn-vocab-voice-2').hidden = !dueCards(store.vocab).length;
  reviewQueue = dueCards(store.vocab);
  renderReviewCard();
  renderVocabList();
  updateDueBadge();
}
function renderReviewCard() {
  const area = $('#review-area'); area.innerHTML = '';
  if (!store.vocab.length) { area.append(el('div', { class: 'empty', text: 'الكلمات الجديدة من محادثاتك هتتجمع هنا وهتراجعها بنظام التكرار المتباعد.' })); return; }
  if (!reviewQueue.length) {
    const next = store.vocab.slice().sort((a, b) => a.due - b.due)[0];
    const when = next ? new Date(next.due).toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'short' }) : '';
    area.append(el('div', { class: 'card center' }, [el('div', { text: '🎉 مفيش مراجعة مستحقة دلوقتي' }), el('div', { class: 'muted small', text: next ? `المراجعة الجاية: ${when}` : '' })]));
    return;
  }
  const card = reviewQueue[0];
  const c = el('div', { class: 'review-card', onclick: () => { reviewFlipped = !reviewFlipped; renderReviewCard(); } });
  c.append(el('div', { class: 'eyebrow', text: `مستحق: ${reviewQueue.length} · اضغط عشان تقلب` }));
  c.append(el('div', { class: 'w', text: card.word }));
  if (reviewFlipped) {
    c.append(el('div', { class: 'm', text: card.meaning }));
    if (card.example) c.append(el('div', { class: 'ex', text: card.example }));
  } else c.append(el('div', { class: 'muted', text: '؟' }));
  area.append(c);
  const row = el('div', { class: 'grade-row' });
  const grades = [['نسيت', 0], ['صعبة', 1], ['عرفتها', 2], ['سهلة', 3]];
  for (const [label, g] of grades) {
    row.append(el('button', { class: 'btn' + (g === 2 ? ' primary' : ''), onclick: () => {
      const updated = schedule(card, g); store.updateVocab(card.id, updated);
      { const log = dlog(); logWords(log, dayKey()); dlogSave(log); }
      reviewQueue.shift(); if (g === 0) reviewQueue.push(updated); reviewFlipped = false;
      renderReviewCard(); updateDueBadge();
    } }, label));
  }
  area.append(row);
  if (speech.canSpeak()) area.append(el('button', { class: 'btn small block', style: 'margin-top:8px', onclick: () => speech.speak(card.word + '. ' + (card.example || '')) }, '🔊 اسمع الكلمة'));
}
function renderVocabList() {
  const q = $('#vocab-search').value.trim().toLowerCase();
  const list = $('#vocab-list'); list.innerHTML = '';
  const items = store.vocab.filter(v => !q || v.word.toLowerCase().includes(q) || v.meaning.includes(q)).sort((a, b) => b.addedAt - a.addedAt);
  if (!items.length) { list.append(el('div', { class: 'empty', text: 'مفيش كلمات.' })); return; }
  for (const v of items) {
    list.append(el('div', { class: 'vocab-row' }, [
      el('div', {}, [el('div', { class: 'w', text: v.word }), el('div', { class: 'm', text: v.meaning })]),
      el('button', { class: 'del', title: 'حذف', onclick: () => { store.deleteVocab(v.id); renderVocab(); } }, '🗑️'),
    ]));
  }
}

// ---------- recurring mistakes ----------
function allMistakes() {
  const out = [];
  for (const sess of store.sessions) {
    for (const m of sess.messages || []) {
      const c = m.correction;
      if (m.role !== 'user' || m.hidden || !c || !c.hasError) continue;
      if (!c.corrected || c.corrected.trim().toLowerCase() === (c.original || m.text).trim().toLowerCase()) continue;
      out.push({ id: m.id, sessionId: sess.id, at: sess.startedAt, original: c.original || m.text, corrected: c.corrected, explanation: c.explanation || '', better: c.better || '', category: c.category || '' });
    }
  }
  return out.sort((a, b) => b.at - a.at);
}
function groupByCategory(list) {
  const g = {};
  for (const m of list) { const k = m.category || 'other'; (g[k] = g[k] || []).push(m); }
  return Object.entries(g).sort((a, b) => b[1].length - a[1].length);
}
function topCategoryLabel(list) {
  const g = groupByCategory(list.filter(m => m.category));
  return g.length ? CATEGORIES[g[0][0]] : 'لسه بيتصنّف';
}
function setMkStatus(t, err = false) { const e = $('#mk-status'); e.textContent = t || ''; e.classList.toggle('err', err); }

function renderMistakes() {
  const all = allMistakes();
  const userTurns = store.sessions.reduce((n, s) => n + (s.messages || []).filter(m => m.role === 'user' && !m.hidden).length, 0);
  $('#mk-total').textContent = all.length;
  $('#mk-rate').textContent = userTurns ? Math.round(all.length / userTurns * 100) + '%' : '0%';
  const weekAgo = Date.now() - 7 * 86400000;
  const recentTurns = store.sessions.filter(s => s.startedAt >= weekAgo).reduce((n, s) => n + (s.messages || []).filter(m => m.role === 'user' && !m.hidden).length, 0);
  const recentErr = all.filter(m => m.at >= weekAgo).length;
  const oldTurns = userTurns - recentTurns, oldErr = all.length - recentErr;
  if (recentTurns && oldTurns) {
    const r1 = recentErr / recentTurns, r0 = oldErr / oldTurns;
    const d = Math.round((r1 - r0) * 100);
    $('#mk-trend').textContent = d <= -3 ? `تحسّن ${-d}%` : d >= 3 ? `زيادة ${d}%` : 'ثابت';
    $('#mk-trend').style.color = d <= -3 ? 'var(--accent)' : d >= 3 ? 'var(--danger)' : '';
  } else { $('#mk-trend').textContent = recentTurns ? `${recentErr} خطأ` : '—'; $('#mk-trend').style.color = ''; }

  const unclassified = all.filter(m => !m.category);
  const cb = $('#btn-classify');
  cb.hidden = !unclassified.length;
  cb.textContent = `🏷️ صنّف الأخطاء القديمة (${unclassified.length})`;
  cb.onclick = () => classifyOld(unclassified);
  $('#btn-analyze').onclick = () => analyzePatterns(all);
  $('#btn-drill').onclick = () => makeDrill(all);
  $('#btn-analyze').disabled = $('#btn-drill').disabled = all.length < 3;
  setMkStatus(all.length < 3 ? 'اعمل كام محادثة الأول عشان يكون في أخطاء كفاية للتحليل.' : '');

  renderAnalysis(store.getExtra('mistakesAnalysis'));
  if (!$('#mk-drill').dataset.keep) $('#mk-drill').innerHTML = '';

  const wrap = $('#mk-categories'); wrap.innerHTML = '';
  if (!all.length) { wrap.append(el('div', { class: 'empty', text: 'مفيش أخطاء متسجّلة لسه. كل تصحيح في المحادثات بيتجمّع هنا تلقائياً.' })); return; }
  const groups = groupByCategory(all);
  const max = groups[0][1].length;
  for (const [k, items] of groups) {
    const card = el('div', { class: 'cat' });
    const head = el('div', { class: 'cat-head', onclick: () => card.classList.toggle('open') }, [
      el('span', { class: 't', text: (k === 'other' && items.some(m => !m.category)) ? 'غير مصنّف / أخرى' : CATEGORIES[k] || k }),
      el('span', { class: 'n', text: items.length }),
    ]);
    card.append(head);
    card.append(el('div', { class: 'bar' }, [el('i', { style: `width:${Math.round(items.length / max * 100)}%;background:var(--primary)` })]));
    const ex = el('div', { class: 'cat-examples' });
    for (const m of items.slice(0, 12)) {
      ex.append(el('div', { class: 'ex-item' }, [
        el('div', { class: 'en' }, [el('span', { class: 'orig', text: m.original }), ' → ', el('span', { class: 'fix', text: m.corrected })]),
        m.explanation ? el('div', { class: 'ar', text: m.explanation }) : null,
      ]));
    }
    if (items.length > 12) ex.append(el('div', { class: 'muted small', text: `و ${items.length - 12} كمان…` }));
    card.append(ex);
    wrap.append(card);
  }
}

function renderAnalysis(a) {
  const box = $('#mk-analysis'); box.innerHTML = '';
  if (!a) return;
  const card = el('div', { class: 'card' });
  card.append(el('div', { class: 'eyebrow', text: '🔍 تحليل الأنماط · ' + new Date(a.at).toLocaleDateString('ar-EG') }));
  for (const p of a.patterns || []) card.append(el('div', { class: 'pattern' }, [el('b', { text: p.title }), el('div', { text: p.rule }), p.tip ? el('div', { class: 'tip', text: '💡 ' + p.tip }) : null]));
  if (a.focus) card.append(el('p', {}, [el('b', { text: 'ركّز الأسبوع ده على: ' }), a.focus]));
  box.append(card);
}

function mistakesPayload(all) {
  const groups = groupByCategory(all);
  return groups.map(([k, items]) => `${k} (${items.length}):\n` + items.slice(0, 8).map(m => `- "${m.original}" -> "${m.corrected}"`).join('\n')).join('\n\n');
}

async function classifyOld(items) {
  const btn = $('#btn-classify'); btn.disabled = true; setMkStatus('بصنّف…');
  try {
    const batch = items.slice(0, 60);
    const raw = await ask({ system: classifySystemPrompt(), messages: [{ role: 'user', content: JSON.stringify(batch.map(m => ({ id: m.id, original: m.original, corrected: m.corrected }))) }] });
    const data = extractJSON(raw);
    let n = 0;
    for (const it of data?.items || []) {
      if (!CATEGORIES[it.category]) continue;
      const m = batch.find(x => x.id === it.id); if (!m) continue;
      const sess = store.sessions.find(s => s.id === m.sessionId);
      const msg = sess?.messages.find(x => x.id === m.id);
      if (msg?.correction) { msg.correction.category = it.category; n++; store.updateSession(sess.id, { messages: sess.messages }); }
    }
    renderMistakes();
    setMkStatus(`اتصنّف ${n} خطأ ✅`);
  } catch (e) { setMkStatus('⚠️ ' + errText(e), true); }
  finally { btn.disabled = false; }
}

async function analyzePatterns(all) {
  const btn = $('#btn-analyze'); btn.disabled = true; setMkStatus('بحلّل أخطاءك…');
  try {
    const raw = await ask({ system: patternsSystemPrompt(store.settings.level), messages: [{ role: 'user', content: 'MISTAKES BY TYPE:\n' + mistakesPayload(all) + '\n\nWrite the diagnosis JSON now.' }] });
    const data = extractJSON(raw);
    if (!data?.patterns) throw new Error('رد غير متوقع من الموديل');
    const a = { at: Date.now(), patterns: data.patterns.slice(0, 3), focus: data.focus || '' };
    store.setExtra('mistakesAnalysis', a);
    renderAnalysis(a); setMkStatus('');
  } catch (e) { setMkStatus('⚠️ ' + errText(e), true); }
  finally { btn.disabled = false; }
}

const norm = (t) => String(t || '').toLowerCase().replace(/[^a-z0-9' ]+/g, ' ').replace(/\s+/g, ' ').trim();

async function makeDrill(all) {
  const btn = $('#btn-drill'); btn.disabled = true; setMkStatus('بجهّز التمرين…');
  const box = $('#mk-drill'); box.innerHTML = ''; box.dataset.keep = '1';
  try {
    const raw = await ask({ system: exerciseSystemPrompt(store.settings.level), messages: [{ role: 'user', content: 'MISTAKES BY TYPE:\n' + mistakesPayload(all) + '\n\nWrite the drill JSON now.' }] });
    const data = extractJSON(raw);
    const items = (data?.items || []).filter(i => i.wrong && i.correct).slice(0, 5);
    if (!items.length) throw new Error('رد غير متوقع من الموديل');
    const card = el('div', { class: 'card' });
    card.append(el('div', { class: 'eyebrow', text: '✏️ صحّح الجمل دي (كل جملة فيها خطأ واحد)' }));
    let score = 0, answered = 0;
    const scoreLine = el('p', { class: 'muted small', text: '' });
    for (const it of items) {
      const item = el('div', { class: 'drill-item' });
      const input = el('input', { class: 'input', dir: 'ltr', placeholder: 'اكتب الجملة الصح…' });
      const res = el('div', { class: 'res' });
      const check = () => {
        if (res.dataset.done) return;
        const ok = norm(input.value) === norm(it.correct);
        res.dataset.done = '1'; answered++; if (ok) score++;
        res.className = 'res ' + (ok ? 'ok' : 'bad');
        res.innerHTML = '';
        res.append(ok ? '✅ صح!' : '❌ الصح: ', ok ? '' : el('span', { dir: 'ltr', style: 'font-weight:700', text: it.correct }));
        if (it.explanation) res.append(el('div', { class: 'muted small', text: it.explanation }));
        scoreLine.textContent = `النتيجة: ${score} / ${answered}` + (answered === items.length ? (score === items.length ? ' 🎉 ممتاز!' : ' — راجع الشرح وجرّب تاني بكرة') : '');
      };
      input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); check(); } });
      item.append(
        el('div', { class: 'wrong', text: it.wrong }),
        el('div', { class: 'hint', text: `${CATEGORIES[it.category] || ''}${it.hint ? ' · ' + it.hint : ''}` }),
        el('div', { class: 'row gap' }, [input, el('button', { class: 'btn small', onclick: check }, 'تحقق')]),
        res,
      );
      card.append(item);
    }
    card.append(scoreLine);
    card.append(el('button', { class: 'btn small', onclick: () => makeDrill(all) }, '🔄 تمرين جديد'));
    box.append(card);
    setMkStatus('');
  } catch (e) { setMkStatus('⚠️ ' + errText(e), true); }
  finally { btn.disabled = false; }
}

// ---------- costs ----------
function renderCosts() {
  const s = store.settings;
  const now = Date.now();
  const dayStart = new Date(); dayStart.setHours(0, 0, 0, 0);
  const monthStart = new Date(dayStart); monthStart.setDate(1);
  const weekStart = dayStart.getTime() - 6 * 86400000;
  const sessions = store.sessions.filter(x => x.usage && x.usage.cost >= 0);
  const at = (x) => x.endedAt || x.startedAt;
  const sum = (list, k = 'cost') => list.reduce((a, x) => a + (x.usage?.[k] || 0), 0);
  const total = sum(sessions) + (store.misc.cost || 0);
  const today = sum(sessions.filter(x => at(x) >= dayStart.getTime()));
  const week = sum(sessions.filter(x => at(x) >= weekStart));
  const month = sum(sessions.filter(x => at(x) >= monthStart.getTime()));
  $('#cost-total-pill').textContent = fmtUSD(total);
  $('#cost-today').textContent = fmtUSD(today);
  $('#cost-week').textContent = fmtUSD(week);
  $('#cost-month').textContent = fmtUSD(month);

  const chat = sum(sessions, 'chatCost') + (store.misc.chatCost || 0);
  const stt = sum(sessions, 'sttCost') + (store.misc.sttCost || 0);
  const tts = sum(sessions, 'ttsCost') + (store.misc.ttsCost || 0);
  const b = $('#cost-breakdown'); b.innerHTML = '';
  b.append(el('div', { class: 'eyebrow', text: 'الإجمالي: ' + fmtUSD(total) + (fmtLocal(total, s) ? ' ≈ ' + fmtLocal(total, s) : '') }));
  const pct = (v) => total ? (v / total * 100) : 0;
  b.append(el('div', { class: 'bar' }, [
    el('i', { style: `width:${pct(chat)}%;background:#2563eb` }),
    el('i', { style: `width:${pct(stt)}%;background:#10b981` }),
    el('i', { style: `width:${pct(tts)}%;background:#f59e0b` }),
  ]));
  b.append(el('div', { class: 'legend' }, [
    el('span', {}, [el('i', { style: 'background:#2563eb' }), `المحادثة ${fmtUSD(chat)}`]),
    el('span', {}, [el('i', { style: 'background:#10b981' }), `تحويل الكلام ${fmtUSD(stt)}`]),
    el('span', {}, [el('i', { style: 'background:#f59e0b' }), `النطق ${fmtUSD(tts)}`]),
  ]));
  const tokIn = sum(sessions, 'inputTokens') + (store.misc.inputTokens || 0);
  const tokOut = sum(sessions, 'outputTokens') + (store.misc.outputTokens || 0);
  const mins = (sum(sessions, 'sttSeconds') + (store.misc.sttSeconds || 0)) / 60;
  b.append(el('p', { class: 'muted small', text: `${sessions.length} مكالمة · ${Math.round(tokIn / 1000)}K توكن إدخال · ${Math.round(tokOut / 1000)}K إخراج · ${mins.toFixed(1)} دقيقة كلام` }));
  if (store.misc.cost) b.append(el('p', { class: 'muted small', text: `خارج المكالمات (اختبارات/ترجمة): ${fmtUSD(store.misc.cost)}` }));

  const pr = currentPrices();
  const pid = store.settings.provider;
  $('#cost-prices').innerHTML = '';
  $('#cost-prices').append(el('div', { dir: 'ltr', style: 'text-align:left' }, [
    el('div', { text: `${providerCfg(pid).model || getProvider(pid).label}: $${pr.chatIn} / 1M in · $${pr.chatOut} / 1M out${pr.chatAuto ? '' : ' (معدّل يدوياً)'}` }),
    el('div', { text: `${s.sttModel || 'stt'}: $${pr.sttMin} / minute` }),
    el('div', { text: `${s.ttsModel || 'tts'}: $${pr.ttsK} / 1K chars` }),
  ]));

  const list = $('#cost-list'); list.innerHTML = '';
  if (!sessions.length) list.append(el('div', { class: 'empty', text: 'مفيش مكالمات لسه.' }));
  for (const x of sessions.slice().sort((a, c) => at(c) - at(a))) {
    const u = x.usage;
    const parts = [`${fmtDuration((x.endedAt || now) - x.startedAt)}`, `${x.messages.filter(m => m.role === 'user' && !m.hidden).length} رسائل`];
    if (u.inputTokens || u.outputTokens) parts.push(`${((u.inputTokens + u.outputTokens) / 1000).toFixed(1)}K توكن`);
    if (u.sttSeconds) parts.push(`${(u.sttSeconds / 60).toFixed(1)} د صوت`);
    if (u.ttsChars) parts.push(`${Math.round(u.ttsChars / 100) / 10}K حرف نطق`);
    list.append(el('div', { class: 'cost-row', onclick: () => showReport(x) }, [
      el('div', { class: 'em', text: x.emoji }),
      el('div', {}, [
        el('div', { class: 't', text: x.title + (x.endedAt ? '' : ' · مفتوحة') }),
        el('div', { class: 'd', text: new Date(at(x)).toLocaleString('ar-EG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + ' · ' + parts.join(' · ') }),
      ]),
      el('div', { class: 'c' }, [el('b', { text: fmtUSD(u.cost) }), el('small', { text: fmtLocal(u.cost, s) })]),
    ]));
  }
}

// ---------- settings ----------
function renderSettings() {
  const s = store.settings;
  const sel = $('#s-provider'); sel.innerHTML = '';
  for (const p of providerList()) sel.append(el('option', { value: p.id, text: p.label }));
  if (!PROVIDERS[s.provider]?.available()) s.provider = providerList()[0].id;
  sel.value = s.provider;
  const p = getProvider(s.provider);
  const cfg = providerCfg(s.provider);
  $('#f-key').hidden = !p.needsKey; $('#f-base').hidden = !p.needsBase; $('#f-model').hidden = !p.needsModel;
  $('#s-key').value = cfg.apiKey; $('#s-key-help').textContent = p.keyHelp || '';
  $('#s-base').value = cfg.baseUrl; $('#s-base-help').textContent = p.baseHelp || '';
  $('#s-model').value = cfg.model;
  const dl = $('#model-list'); dl.innerHTML = '';
  for (const m of p.suggestedModels || []) dl.append(el('option', { value: m }));
  $('#s-provider-note').textContent = s.provider === 'builtin'
    ? 'بيستخدم Claude من حساب تطبيق Claude اللي فاتح فيه الصفحة — مش محتاج مفتاح.'
    : s.provider === 'ollama' ? 'الموديل بيشتغل على جهازك مجاناً. شغّل Ollama بـ: OLLAMA_ORIGINS=* OLLAMA_HOST=0.0.0.0 ollama serve'
    : '';
  $('#btn-models').hidden = !p.needsModel;
  $('#test-result').textContent = '';
  $('#s-name').value = s.name; $('#s-level').value = s.level;
  $('#s-job').value = s.job || ''; $('#s-job').placeholder = JOB_DEFAULT;
  const prof = store.profile;
  $('#s-placement-note').textContent = prof.level ? `مستواك في المنهج: ${prof.level} (اتحدد ${new Date(prof.placementAt).toLocaleDateString('ar-EG')}). تقدر تعيد اختبار تحديد المستوى من صفحة المنهج.` : 'لسه ما حددتش مستواك في المنهج: افتح صفحة المنهج وابدأ اختبار تحديد المستوى.';
  $('#s-autospeak').checked = s.autoSpeak; $('#s-autosend').checked = s.autoSend; $('#s-showar').checked = s.showArabic;
  $('#s-callmode').checked = !!s.callMode;
  $('#s-correction').value = s.correctionMode || 'screen';
  $('#s-idle').value = String(s.idleEndMin ?? 2);
  $('#s-sens').value = s.micSensitivity || 'normal';
  $('#s-silence').value = String(s.silenceMs || 1100);
  $('#s-rate').value = s.ttsRate || 0.95; $('#s-rate-val').textContent = `×${Number(s.ttsRate || 0.95).toFixed(2)}`;
  $('#s-briefing').checked = s.briefing !== false;
  $('#s-visuals').checked = s.visuals !== false; $('#s-visual-photos').checked = s.visualPhotos !== false;
  $('#s-adhkar-rate').value = s.adhkarRate || 1; $('#s-adhkar-rate-val').textContent = `×${Number(s.adhkarRate || 1).toFixed(2)}`;
  $('#s-adhkar-full').checked = !!s.adhkarFull;
  $('#s-adhkar-note').textContent = speech.canSpeakArabic() ? 'الصوت العربي متاح على الجهاز ده.' : '⚠️ مفيش صوت عربي في المتصفح ده. فعّل المحرك السحابي (OpenAI) من قسم الصوت عشان الأذكار تتقري.';
  $('#s-yt-key').value = s.ytKey || ''; $('#s-yt-topics').value = s.ytTopics || '';
  renderAdhkarAudioFields();
  $('#s-bargein').checked = !!s.bargeIn;
  $('#app-version').textContent = VERSION;
  $('#mic-log').textContent = '';
  $('#s-voice-engine').value = s.voiceEngine || 'auto';
  $('#s-voice-key').value = s.voiceKey || ''; $('#s-voice-base').value = s.voiceBaseUrl || '';
  $('#s-stt-model').value = s.sttModel || 'gpt-4o-mini-transcribe'; $('#s-tts-model').value = s.ttsModel || 'gpt-4o-mini-tts';
  $('#s-tts-voice').value = s.ttsVoice || 'alloy';
  $('#voice-cloud-fields').hidden = s.voiceEngine === 'browser';
  applyVoiceConfig();
  $('#s-voice-note').textContent = speech.usingCloud()
    ? 'المحرك السحابي شغال: التسجيل بيتبعت لـ OpenAI (تكلفة بسيطة لكل دقيقة).'
    : (IS_IOS ? '⚠️ على iPhone محرك المتصفح مش بيشتغل جوه التطبيق المثبّت. اختار "سحابي" وحط مفتاح OpenAI.' : 'محرك المتصفح شغال (مجاني).');
  $('#tts-test-result').textContent = '';
  const pz = s.prices || {};
  $('#s-p-in').value = pz.chatIn ?? ''; $('#s-p-out').value = pz.chatOut ?? ''; $('#s-p-stt').value = pz.sttMin ?? ''; $('#s-p-tts').value = pz.ttsK ?? '';
  $('#s-fx').value = s.fxRate ?? ''; $('#s-fx-label').value = s.fxLabel ?? '';
  const pr = currentPrices();
  $('#s-prices-now').textContent = `دلوقتي: محادثة $${pr.chatIn}/$${pr.chatOut} لكل مليون توكن · كلام $${pr.sttMin}/دقيقة · نطق $${pr.ttsK}/1000 حرف`;
  const env = [];
  env.push(window.__coachSample ? 'بيشتغل داخل تطبيق Claude (Claude المدمج متاح).' : 'بيشتغل كتطبيق ويب مستقل (PWA).');
  env.push(speech.canListen() ? 'الميكروفون: مدعوم.' : 'الميكروفون: المتصفح ده مش بيدعم التعرف على الكلام (جرّب Chrome).');
  env.push(speech.canSpeak() ? 'النطق: مدعوم.' : 'النطق: غير مدعوم.');
  $('#env-note').textContent = env.join(' ');
}
function bindSettings() {
  $('#s-provider').onchange = (e) => { store.setSettings({ provider: e.target.value }); renderSettings(); };
  $('#s-key').oninput = (e) => { const k = { ...store.settings.apiKeys, [store.settings.provider]: e.target.value }; store.setSettings({ apiKeys: k }); };
  $('#s-base').oninput = (e) => { const b = { ...store.settings.baseUrls, [store.settings.provider]: e.target.value }; store.setSettings({ baseUrls: b }); };
  $('#s-model').oninput = (e) => { const m = { ...store.settings.models, [store.settings.provider]: e.target.value }; store.setSettings({ models: m }); };
  $('#s-name').oninput = (e) => store.setSettings({ name: e.target.value.trim() });
  $('#s-level').onchange = (e) => store.setSettings({ level: e.target.value });
  $('#s-job').oninput = (e) => store.setSettings({ job: e.target.value.trim() });
  $('#s-autospeak').onchange = (e) => store.setSettings({ autoSpeak: e.target.checked });
  $('#s-autosend').onchange = (e) => store.setSettings({ autoSend: e.target.checked });
  $('#s-callmode').onchange = (e) => store.setSettings({ callMode: e.target.checked });
  $('#s-correction').onchange = (e) => store.setSettings({ correctionMode: e.target.value });
  $('#s-idle').onchange = (e) => store.setSettings({ idleEndMin: Number(e.target.value) });
  $('#s-sens').onchange = (e) => { store.setSettings({ micSensitivity: e.target.value }); applyVoiceConfig(); };
  $('#s-silence').onchange = (e) => { store.setSettings({ silenceMs: Number(e.target.value) }); applyVoiceConfig(); };
  $('#s-rate').oninput = (e) => { store.setSettings({ ttsRate: Number(e.target.value) }); $('#s-rate-val').textContent = `×${Number(e.target.value).toFixed(2)}`; };
  $('#s-briefing').onchange = (e) => store.setSettings({ briefing: e.target.checked });
  $('#s-visuals').onchange = (e) => store.setSettings({ visuals: e.target.checked });
  $('#s-visual-photos').onchange = (e) => store.setSettings({ visualPhotos: e.target.checked });
  $('#s-adhkar-rate').oninput = (e) => { store.setSettings({ adhkarRate: Number(e.target.value) }); $('#s-adhkar-rate-val').textContent = `×${Number(e.target.value).toFixed(2)}`; };
  $('#s-adhkar-full').onchange = (e) => store.setSettings({ adhkarFull: e.target.checked });
  $('#s-yt-key').oninput = (e) => store.setSettings({ ytKey: e.target.value.trim() });
  $('#s-yt-reset').onclick = async () => { if (await confirmDialog('مسح تفضيلات الفيد', 'هيتمسح اللي الفيد اتعلمه من ❤️ و"مش مهتم" ومدة المشاهدة. المواضيع والمفتاح هيفضلوا.')) { store.setExtra('ytPrefs', null); store.setExtra('ytRecs', null); shorts.items = []; toast('اتمسحت التفضيلات'); } };
  $('#s-yt-topics').oninput = (e) => { store.setSettings({ ytTopics: e.target.value }); shorts.items = []; };
  $('#s-bargein').onchange = (e) => store.setSettings({ bargeIn: e.target.checked });
  $('#s-voice-engine').onchange = (e) => { store.setSettings({ voiceEngine: e.target.value }); renderSettings(); };
  $('#s-voice-key').oninput = (e) => { store.setSettings({ voiceKey: e.target.value.trim() }); applyVoiceConfig(); };
  $('#s-voice-base').oninput = (e) => { store.setSettings({ voiceBaseUrl: e.target.value.trim() }); applyVoiceConfig(); };
  $('#s-stt-model').oninput = (e) => { store.setSettings({ sttModel: e.target.value.trim() }); applyVoiceConfig(); };
  $('#s-tts-model').oninput = (e) => { store.setSettings({ ttsModel: e.target.value.trim() }); applyVoiceConfig(); };
  $('#s-tts-voice').onchange = (e) => { store.setSettings({ ttsVoice: e.target.value }); applyVoiceConfig(); };
  const setPrice = (k) => (e) => { store.setSettings({ prices: { ...(store.settings.prices || {}), [k]: e.target.value.trim() } }); const pr = currentPrices(); $('#s-prices-now').textContent = `دلوقتي: محادثة $${pr.chatIn}/$${pr.chatOut} لكل مليون توكن · كلام $${pr.sttMin}/دقيقة · نطق $${pr.ttsK}/1000 حرف`; };
  $('#s-p-in').oninput = setPrice('chatIn'); $('#s-p-out').oninput = setPrice('chatOut'); $('#s-p-stt').oninput = setPrice('sttMin'); $('#s-p-tts').oninput = setPrice('ttsK');
  $('#s-fx').oninput = (e) => store.setSettings({ fxRate: e.target.value.trim() });
  $('#s-fx-label').oninput = (e) => store.setSettings({ fxLabel: e.target.value.trim() });
  $('#btn-tts-test').onclick = async () => {
    speech.unlockAudio(); applyVoiceConfig();
    const r = $('#tts-test-result'); r.textContent = 'بيحمّل الصوت…';
    try { await speech.speak('Hello! Your English coach is ready. Let us practise together.', { onState: (st) => { if (st === 'speaking') r.textContent = '🔊 بيتكلم…'; } }); r.textContent = '✅ تمام'; }
    catch (e) { r.textContent = '⚠️ ' + (e?.message || e); }
  };
  $('#s-showar').onchange = (e) => store.setSettings({ showArabic: e.target.checked });
  $('#btn-models').onclick = async () => {
    const btn = $('#btn-models'); btn.disabled = true; $('#test-result').textContent = 'بحمّل…';
    try {
      const p = getProvider(store.settings.provider);
      const models = await p.listModels(providerCfg());
      const dl = $('#model-list'); dl.innerHTML = '';
      for (const m of models) dl.append(el('option', { value: m }));
      $('#test-result').textContent = models.length ? `اتحمّل ${models.length} موديل — اكتب في الخانة عشان تختار` : 'مفيش موديلات';
      if (models.length && !$('#s-model').value) { $('#s-model').value = models[0]; $('#s-model').dispatchEvent(new Event('input')); }
      // show a picker too (datalist UX is weak on mobile)
      if (models.length) {
        const b = el('div', { class: 'list', style: 'max-height:50vh;overflow:auto' });
        for (const m of models) b.append(el('div', { class: 'item', dir: 'ltr', onclick: () => { $('#s-model').value = m; $('#s-model').dispatchEvent(new Event('input')); $('#modal').hidden = true; } }, m));
        modal({ title: 'اختار الموديل', body: b, actions: [{ label: 'إغلاق' }] });
      }
    } catch (e) { $('#test-result').textContent = '⚠️ ' + errText(e); }
    finally { btn.disabled = false; }
  };
  $('#btn-test').onclick = async () => {
    const btn = $('#btn-test'); btn.disabled = true; $('#test-result').textContent = 'بجرّب…';
    try {
      const t0 = Date.now();
      const out = await ask({ system: 'Reply with exactly: OK', messages: [{ role: 'user', content: 'ping' }] });
      $('#test-result').textContent = `✅ شغال (${Date.now() - t0}ms): ${String(out).trim().slice(0, 40)}`;
    } catch (e) { $('#test-result').textContent = '⚠️ ' + errText(e); }
    finally { btn.disabled = false; }
  };
  $('#btn-export').onclick = async () => {
    const json = store.exportJSON();
    try { await navigator.clipboard.writeText(json); $('#data-status').textContent = 'اتنسخت نسخة JSON للحافظة. الصقها في ملف واحتفظ بيه.'; }
    catch { $('#data-status').textContent = 'النسخ مش متاح هنا.'; }
    try {
      const a = el('a', { href: URL.createObjectURL(new Blob([json], { type: 'application/json' })), download: `english-coach-backup-${new Date().toISOString().slice(0, 10)}.json` });
      document.body.append(a); a.click(); a.remove();
    } catch {}
  };
  $('#file-import').onchange = async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { store.importJSON(await f.text()); $('#data-status').textContent = 'تم الاستيراد ✅'; renderSettings(); }
    catch { $('#data-status').textContent = 'الملف مش صالح.'; }
    e.target.value = '';
  };
  $('#btn-reset').onclick = async () => { if (await confirmDialog('مسح كل البيانات', 'هيتمسح كل المحادثات والكلمات والإعدادات. متأكد؟')) { store.reset(); renderSettings(); toast('اتمسح كل حاجة'); } };
  $('#vocab-search').oninput = renderVocabList;
  $('#btn-mic-test').onclick = async () => {
    speech.unlockAudio(); applyVoiceConfig();
    const log = $('#mic-log');
    const lines = [];
    const add = (t) => { lines.push(new Date().toLocaleTimeString('en-GB') + ' ' + t); log.textContent = lines.join('\n'); };
    add(`engine: ${speech.engineName()} · secure: ${window.isSecureContext} · ua: ${navigator.userAgent.slice(0, 80)}`);
    try {
      const perm = navigator.permissions && await navigator.permissions.query({ name: 'microphone' });
      if (perm) add('mic permission: ' + perm.state);
    } catch {}
    add('start() — اتكلم دلوقتي بالإنجليزي لمدة ثانيتين');
    await speech.startListening({
      onPartial: (t) => add('partial: ' + t),
      onFinal: (t) => add('✅ final: ' + t),
      onState: (st, why) => add('state: ' + st + (why ? ' (' + why + ')' : '')),
      onError: (m) => add('❌ ' + m),
    });
  };
}

function showUpdateToast() {
  const t = $('#toast');
  t.innerHTML = ''; t.append('🆕 في نسخة جديدة من التطبيق. ', el('b', { text: 'اضغط هنا للتحديث', style: 'text-decoration:underline;cursor:pointer' }));
  t.hidden = false; clearTimeout(toastTimer);
  t.onclick = () => { t.onclick = null; location.reload(); };
}

// ---------- feed (vertical swipe: AI capsules + YouTube shorts) ----------
let feedTab = 'capsules';
let feedObserver = null;
let feedSpeakToken = 0;
// ---------- sound check: S and T ----------
// Answers "is it my pronunciation or the app?": the learner reads short carrier sentences,
// sees what the speech engine heard, and can play the recording back.
const snd = { on: false, state: 'intro', order: [], i: 0, results: {}, listening: false, working: false, note: '', token: 0, player: null };
const sndItem = () => SOUND_ITEMS.find(x => x.id === snd.order[snd.i]);
function sndFree(r) { if (r?.url) { try { URL.revokeObjectURL(r.url); } catch {} } }
function sndPlay(url) {
  try { snd.player?.pause(); } catch {}
  speech.stopSpeaking();
  snd.player = new Audio(url); snd.player.setAttribute('playsinline', '');
  snd.player.play().catch(() => toast('مش قادر أشغّل التسجيل'));
}
function stopSound() {
  if (!snd.on) return;
  snd.on = false; snd.token++;
  try { snd.player?.pause(); } catch {}
  speech.stopSpeaking(); speech.stopListening(); speech.releaseMic();
  snd.listening = snd.working = false; snd.note = '';
}
function renderSound() {
  snd.on = true;
  const box = $('#sound-body'); box.innerHTML = '';
  box.append(snd.state === 'run' ? sndStep() : snd.state === 'done' ? sndReport() : sndIntro());
}
function sndIntro() {
  const last = store.getExtra('soundCheck');
  return el('div', { class: 'card snd-card' }, [
    el('b', { text: 'الغلط في الـ S والـ T من نطقك ولا من التطبيق؟' }),
    el('ul', { class: 'snd-list' }, [
      el('li', { text: `هتقرا ${SOUND_ITEMS.length} جملة قصيرة. كل جملة فيها كلمة واحدة بتختبر مكان معيّن للحرف: أول الكلمة، آخرها، وجنب حروف تانية.` }),
      el('li', { text: 'بعد كل جملة هتشوف التطبيق سمع إيه' + (speech.keepsAudio() ? '، وتقدر تسمع تسجيلك وتقارنه بالنطق الصح.' : '.') }),
      el('li', { text: 'اعمله في مكان هادي وبميكروفون الموبايل نفسه من غير بلوتوث، وبسرعتك العادية من غير ما تضغط على الحروف.' }),
    ]),
    last ? el('div', { class: 'muted small', text: `آخر نتيجة: ${last.right} من ${last.done} · ${new Date(last.at).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' })}` }) : null,
    speech.canListen()
      ? el('button', { class: 'btn primary block', id: 'snd-start', onclick: () => sndStart() }, 'ابدأ الاختبار (حوالي ٣ دقايق)')
      : el('div', { class: 'muted', text: 'الميكروفون مش متاح هنا. فعّل الصوت السحابي من الإعدادات، أو افتح التطبيق من متصفح بيدعم التعرف على الكلام.' }),
  ]);
}
function sndStart(ids) {
  quranPause();
  speech.unlockAudio();
  for (const id of ids || Object.keys(snd.results)) { sndFree(snd.results[id]); delete snd.results[id]; }
  snd.order = ids || SOUND_ITEMS.map(x => x.id);
  snd.i = 0; snd.state = 'run'; snd.note = ''; snd.listening = snd.working = false;
  renderSound(); window.scrollTo(0, 0);
}
function sndStep() {
  const item = sndItem(), r = snd.results[item.id];
  const last = snd.i === snd.order.length - 1;
  const card = el('div', { class: 'card snd-card' }, [
    el('div', { class: 'snd-head' }, [el('span', { class: 'tag', text: SOUND_GROUPS[item.group].label }), el('span', { class: 'muted small', text: `${snd.i + 1} / ${snd.order.length}` })]),
    el('div', { class: 'progress' }, [el('i', { style: `width:${Math.round(snd.i / snd.order.length * 100)}%` })]),
    el('div', { class: 'muted small', text: 'اقرا الجملة دي بصوتك العادي:' }),
    el('div', { class: 'snd-say', dir: 'ltr' }, ['The word is ', el('b', { text: item.word }), '.']),
    el('div', { class: 'snd-row' }, [
      el('button', { class: 'btn', id: 'snd-hear', disabled: snd.listening || snd.working, onclick: () => { speech.unlockAudio(); speech.speak(soundSentence(item), { rate: 0.85 }).catch(() => {}); } }, '🔊 النطق الصح'),
      el('button', { class: 'btn mic ' + (snd.listening ? 'listening' : r ? '' : 'primary'), id: 'snd-rec', disabled: snd.working, onclick: sndRecord }, snd.listening ? '⏹️ خلصت' : r ? '🔁 سجّل تاني' : '🎙️ سجّل'),
    ]),
    el('div', { class: 'snd-status muted small', id: 'snd-status', text: snd.note }),
  ]);
  if (r && !snd.listening) card.append(sndResult(item, r));
  card.append(el('div', { class: 'snd-row' }, [
    snd.i > 0 ? el('button', { class: 'btn ghost', disabled: snd.listening || snd.working, onclick: () => sndGo(-1) }, '→ السابق') : null,
    el('button', { class: 'btn ' + (r ? 'primary' : 'ghost'), id: 'snd-next', disabled: snd.listening || snd.working, onclick: () => sndGo(1) }, r ? (last ? 'النتيجة' : 'التالي ←') : (last ? 'تخطّي للنتيجة' : 'تخطّي')),
  ]));
  return card;
}
function sndResult(item, r, brief = false) {
  const box = el('div', { class: 'snd-res ' + (r.ok ? 'ok' : 'bad') });
  if (r.empty) box.append(el('b', { text: '❌ الكلمة ما اتسمعتش' }), el('div', { class: 'small', text: r.text ? `اللي وصل للتطبيق: «${r.text}»` : 'ما وصلش أي كلام.' }));
  else if (r.ok && !r.near) box.append(el('b', {}, ['✅ اتسمعت صح: ', el('span', { dir: 'ltr', text: item.word })]));
  else if (r.ok) box.append(el('b', { text: '✅ الحرف اتسمع صح' }), el('div', { class: 'small' }, ['الكلمة اتسمعت «', el('span', { dir: 'ltr', text: r.heard }), '» بدل «', el('span', { dir: 'ltr', text: item.word }), '»، والفرق مش في الـ S ولا الـ T.']));
  else box.append(el('b', {}, ['❌ التطبيق سمع: ', el('span', { dir: 'ltr', text: r.heard })]), el('div', { class: 'small', text: SOUND_TRAPS[r.trap] || '' }));
  if (r.second) box.append(el('div', { class: 'small' }, r.second.ok
    ? ['موديل أدق سمعها صح، يبقى الغلط هنا من الموديل الحالي مش منك.']
    : ['موديل أدق سمعها «', el('span', { dir: 'ltr', text: r.second.heard || '—' }), '» برضه، يبقى غالباً من النطق أو الميكروفون.']));
  if (!r.ok && !brief) box.append(el('div', { class: 'small snd-tip', text: '💡 ' + SOUND_GROUPS[item.group].tip }));
  if (r.url) box.append(el('button', { class: 'btn small', onclick: () => sndPlay(r.url) }, '▶️ اسمع تسجيلك'));
  return box;
}
function sndGo(step) {
  snd.token++; snd.note = '';
  try { snd.player?.pause(); } catch {}
  speech.stopSpeaking();
  snd.i += step;
  if (snd.i >= snd.order.length) {
    snd.i = snd.order.length - 1; snd.state = 'done';
    speech.releaseMic();
    const v = soundVerdict(snd.results);
    if (v.done) store.setExtra('soundCheck', { at: Date.now(), done: v.done, right: v.right, kind: v.kind, weak: v.weak });
    if (v.done) { const log = dlog(); logEnglishItem(log, { id: 'snd-' + Date.now(), at: Date.now(), title: 'فحص نطق S و T', emoji: '🔬', kind: 'نطق', note: `${v.right}/${v.done} كلمة` }); dlogSave(log); }
  }
  renderSound(); window.scrollTo(0, 0);
}
async function sndRecord() {
  if (snd.working) return;
  if (snd.listening) { speech.stopListening(); return; }
  const item = sndItem(), token = ++snd.token, take = { blob: null, secs: 0 };
  const mine = () => token === snd.token && snd.on;
  let got = false;
  speech.unlockAudio(); speech.stopSpeaking();
  try { snd.player?.pause(); } catch {}
  await speech.startListening({
    onPartial: (t) => { const s = $('#snd-status'); if (mine() && s) s.textContent = t; },
    onAudio: (blob, secs) => { take.blob = blob; take.secs = secs; if (mine()) { snd.listening = false; snd.working = true; snd.note = '… بحوّل الكلام لنص'; renderSound(); } },
    onFinal: (t) => { got = true; if (mine()) sndJudge(item, t, take, token); },
    onState: (st, reason) => {
      if (!mine()) return;
      if (st === 'listening') { snd.listening = true; snd.note = '🎙️ بسمعك… اقرا الجملة'; renderSound(); return; }
      setTimeout(() => {
        if (!mine() || got) return;
        snd.listening = snd.working = false;
        if (!/^⚠️/.test(snd.note)) snd.note = reason === 'not-allowed' ? '⚠️ الميكروفون مش مسموح بيه.' : 'مسمعتش حاجة. قرّب من الميكروفون وجرّب تاني.';
        renderSound();
      }, 350);
    },
    onError: (msg) => { if (mine()) { snd.note = '⚠️ ' + msg; const s = $('#snd-status'); if (s) s.textContent = snd.note; } },
  });
}
async function sndJudge(item, text, take, token) {
  const prev = snd.results[item.id];
  sndFree(prev);
  const r = { ...judgeSound(item, text), text, tries: (prev?.tries || 0) + 1, url: take.blob ? URL.createObjectURL(take.blob) : '', second: null, mic: speech.micLabel() };
  snd.results[item.id] = r;
  snd.listening = snd.working = false; snd.note = '';
  const model = !r.ok && take.blob ? speech.secondOpinionModel() : null;
  if (model) {
    snd.working = true; snd.note = '… بسأل موديل أدق عن نفس التسجيل'; renderSound();
    try { const t2 = await speech.transcribeAgain(take.blob, model, take.secs); r.second = { ...judgeSound(item, t2), text: t2 }; } catch {}
    if (token !== snd.token || !snd.on) return;
    snd.working = false; snd.note = '';
  }
  renderSound();
}
function sndReport() {
  const v = soundVerdict(snd.results);
  const names = v.weak.map(k => SOUND_GROUPS[k].label).join('، ');
  const head = { none: 'ما سجّلتش أي كلمة', good: 'التطبيق بيسمع الـ S والـ T منك صح', engine: 'الغلط من موديل تحويل الكلام، مش من نطقك', th: 'الـ S والـ T سليمين، والمشكلة في صوت TH', mic: 'التطبيق مش سامعك كويس، ومش بسبب حرف معيّن', mixed: 'في أماكن معيّنة للحرف محتاجة تمرين' }[v.kind];
  const why = {
    none: 'ارجع وسجّل الكلمات عشان تطلع نتيجة.',
    good: 'في مكان هادي أغلب الكلمات اتسمعت صح. لو الغلط بيظهر في الجلسات فالسبب غالباً من الظروف: دوشة العربية، ميكروفون البلوتوث، أو إن الكلمة جت وسط جملة سريعة.',
    engine: 'أغلب الكلمات اللي اتسمعت غلط، موديل أدق سمعها صح من نفس التسجيل. غيّر «موديل التعرف على الكلام» في الإعدادات إلى gpt-4o-transcribe، وهو أغلى من الحالي.',
    th: 'كلمات الـ S والـ T اتسمعت صح، واللي وقعت هي كلمات الـ TH اللي بتتنطق S أو T. ده نطق مش مشكلة في الموديل، وهو أشهر غلط عند اللي لغتهم الأولى عربي.',
    mic: 'أغلب الغلط من غير نمط ثابت، وده بيحصل لما الصوت واصل ضعيف أو مكتوم. جرّب تاني بميكروفون الموبايل نفسه في مكان هادي قبل ما تحكم على نطقك.',
    mixed: `الغلط متركّز في: ${names || 'كلمات متفرقة'}. الباقي اتسمع صح.`,
  }[v.kind];
  const mic = Object.values(snd.results).map(r => r.mic).find(Boolean) || '';
  const card = el('div', { class: 'card snd-card' }, [
    el('div', { class: 'snd-score' }, [el('b', { text: `${v.right} / ${v.done}` }), el('span', { class: 'muted small', text: 'كلمة اتسمعت صح' })]),
    el('b', { class: 'snd-verdict', id: 'snd-verdict', text: head }),
    el('div', { text: why }),
    v.engine && v.kind !== 'engine' ? el('div', { class: 'small', text: `في ${v.engine} من الكلمات الغلط موديل أدق سمعها صح. لو ده بيتكرر، غيّر «موديل التعرف على الكلام» في الإعدادات إلى gpt-4o-transcribe.` }) : null,
    mic ? el('div', { class: 'small muted' }, ['الميكروفون المستخدم: ', el('span', { dir: 'ltr', text: mic }), /airpods|bluetooth|hands.?free|headset|buds|car/i.test(mic) ? '. ميكروفون البلوتوث بيضعّف الترددات العالية اللي فيها صوت الـ S والـ T، فجرّب بميكروفون الموبايل.' : '']) : null,
    el('div', { class: 'small muted', text: 'الاختبار بيقيس اللي التطبيق سمعه، مش تقييم نطق كامل: الموديل ساعات بيكمّل الكلمة من عنده. اسمع تسجيلك وقارنه بالنطق الصح للتأكد.' }),
  ]);
  for (const [key, meta] of Object.entries(SOUND_GROUPS)) {
    const g = v.groups[key]; if (!g) continue;
    const sec = el('div', { class: 'snd-group' }, [el('div', { class: 'snd-head' }, [el('b', { text: meta.label }), el('span', { class: 'tag ' + (g.right === g.total ? 'ok' : 'bad'), text: `${g.right}/${g.total}` })])]);
    for (const m of g.misses) {
      const item = SOUND_ITEMS.find(x => x.word === m.word), r = snd.results[item.id];
      sec.append(el('div', { class: 'snd-miss small' }, [
        el('span', { dir: 'ltr', text: m.word }), ' ← ', m.heard ? el('b', { dir: 'ltr', text: m.heard }) : 'ما اتسمعتش',
        m.trap && m.trap !== 'other' ? el('span', { class: 'muted', text: `(${SOUND_TRAPS[m.trap]})` }) : null,
        m.second?.ok ? el('span', { class: 'muted', text: '· الموديل الأدق سمعها صح' }) : null,
        r?.url ? el('button', { class: 'btn small', onclick: () => sndPlay(r.url) }, '▶️') : null,
        el('button', { class: 'btn small', onclick: () => { speech.unlockAudio(); speech.speak(soundSentence(item), { rate: 0.85 }).catch(() => {}); } }, '🔊'),
      ]));
    }
    if (g.misses.length) sec.append(el('div', { class: 'small snd-tip', text: '💡 ' + meta.tip }));
    card.append(sec);
  }
  const missed = SOUND_ITEMS.filter(x => snd.results[x.id] && !snd.results[x.id].ok).map(x => x.id);
  card.append(el('div', { class: 'snd-row' }, [
    missed.length && missed.length < v.done ? el('button', { class: 'btn primary', id: 'snd-redo', onclick: () => sndStart(missed) }, 'أعد الكلمات الغلط بس') : null,
    el('button', { class: 'btn', id: 'snd-again', onclick: () => sndStart() }, 'أعد الاختبار كله'),
  ]));
  return card;
}

// ---------- worship: the five prayers and the Quran listening plan ----------
let wsTab = 'prayer', wsDate = null, wsCheck = null;
const wsMem = { key: '', times: null, method: '', loading: false, failAt: 0 };
const wsSleep = (ms) => new Promise(r => setTimeout(r, ms));
const fmtMin = (m) => (m >= 90 ? `${Math.floor(m / 60)} س ${Math.round(m % 60)} د` : `${Math.max(0, Math.round(m))} دقيقة`);
function wsState() { const w = store.getExtra('worship') || {}; return { prayers: w.prayers || {}, quran: quranDefaults(w.quran), asked: w.asked || {} }; }
function wsSave(w) { store.setExtra('worship', w); }
// today's prayer times for the city chosen on the weather tab; rough clock times until then
function wsTimes() {
  const p = wxPlace(); if (!p) return FALLBACK_TIMES;
  const key = `${dayKey()}|${p.lat}|${p.lon}`;
  if (wsMem.key === key && wsMem.times) return wsMem.times;
  const c = store.getExtra('prayerTimes');
  if (c?.key === key && c.times) { Object.assign(wsMem, { key, times: c.times, method: c.method || '' }); return c.times; }
  if (!wsMem.loading && Date.now() - wsMem.failAt > 60000) {
    wsMem.loading = true;
    fetchPrayerTimes(p.lat, p.lon).then((r) => {
      Object.assign(wsMem, { key, times: r.times, method: r.method }); store.setExtra('prayerTimes', { key, times: r.times, method: r.method });
      if (currentView === 'worship') renderWorship(); else if (currentView === 'home') renderWorshipCard();
    }).catch(() => { wsMem.failAt = Date.now(); }).finally(() => { wsMem.loading = false; });
  }
  return c?.times || FALLBACK_TIMES; // yesterday's times are closer than the rough ones
}
const wsTimesReal = () => { const p = wxPlace(); return !!p && !!wsMem.times && wsMem.key === `${dayKey()}|${p.lat}|${p.lon}`; };
function wsRefresh() { if (currentView === 'worship') { const y = window.scrollY; renderWorship(); window.scrollTo(0, y); } else if (currentView === 'home') renderWorshipCard(); }

function renderWorshipCard() {
  const w = wsState(); const now = new Date(); const today = dayKey(now); const times = wsTimes();
  const dots = $('#ws-card-dots'); dots.innerHTML = '';
  for (const p of PRAYERS) {
    const e = w.prayers[today]?.[p.key]; const due = prayerDue(today, p.key, now, times);
    dots.append(el('span', { class: 'ws-dot ' + (e ? e.s : due ? 'none' : 'future') }, [el('i', { text: e?.m ? '🕌' : e?.j ? '👥' : '' }), prayerLabel(p.key, today)]));
  }
  const plan = quranPlan(w.quran, now);
  $('#ws-card-quran').textContent = plan.finished ? '📖 ختمت الختمة ✅'
    : `📖 الختمة ${plan.pct}% · ورد النهاردة ${fmtMin(plan.goalMin)} (سمعت ${fmtMin(plan.todayMin)}) · ${plan.overdue ? 'رمضان دخل' : `فاضل ${plan.daysLeft} يوم على رمضان`}`;
  $('#ws-card-progress i').style.width = `${plan.pct}%`;
  const playing = !!qAudio && !qAudio.paused;
  $('#btn-ws-play').textContent = playing ? '⏸ وقّف التلاوة' : `▶️ كمّل: ${SURAHS[w.quran.pos.s - 1].ar}`;
  $('#btn-ws-play').onclick = () => { if (qAudio && !qAudio.paused) quranPause(); else quranLoad(true); };
  $('#btn-ws-prayer').onclick = () => { wsTab = 'prayer'; wsDate = null; showView('worship'); };
  $('#btn-ws-quran').onclick = () => { wsTab = 'quran'; showView('worship'); };
  $('#btn-ws-log').onclick = () => { wsTab = 'log'; wsOpen = today; showView('worship'); };
  dlogBackfill();
  const row = dayRow({ date: today, log: dlog(), prayers: w.prayers, quran: w.quran, now, times });
  const mark = (a) => (a?.done ? '✅' : a ? '◐' : '—');
  $('#ws-card-day').textContent = `🤲 أذكار الصباح ${mark(row.adhkar.m)} · المساء ${mark(row.adhkar.e)} · 🗣️ إنجليزي ${lgMin(row.enMin, row.en.length > 0)}`;
}
function renderWorship() {
  $$('#ws-tabs .chip').forEach(c => { c.classList.toggle('active', c.dataset.ws === wsTab); c.onclick = () => { wsTab = c.dataset.ws; renderWorship(); window.scrollTo(0, 0); }; });
  const box = $('#ws-body'); box.innerHTML = '';
  box.append(wsTab === 'quran' ? wsQuranTab() : wsTab === 'log' ? wsLogTab() : wsPrayerTab());
}

// ----- prayers -----
function wsPrayerTab() {
  const w = wsState(); const now = new Date(); const today = dayKey(now); const date = wsDate && wsDate <= today ? wsDate : today; const times = wsTimes();
  const set = (key, patch) => { const x = wsState(); setPrayer(x.prayers, date, key, patch); wsSave(x); wsRefresh(); };
  const wrap = el('div', { class: 'ws-wrap' });
  wrap.append(el('div', { class: 'ws-datenav' }, [
    el('button', { class: 'btn icon', 'aria-label': 'اليوم السابق', onclick: () => { wsDate = addDays(date, -1); renderWorship(); } }, '→'),
    el('b', { class: 'grow', id: 'ws-date', text: dayNameAr(date, today) }),
    el('button', { class: 'btn icon', 'aria-label': 'اليوم التالي', disabled: date >= today, onclick: () => { wsDate = addDays(date, 1); renderWorship(); } }, '←'),
  ]));
  const chip = (label, cls, on, onclick, disabled) => el('button', { class: `chip ${cls}${on ? ' active' : ''}`, disabled, onclick }, label);
  for (const p of PRAYERS) {
    const e = w.prayers[date]?.[p.key] || null; const due = prayerDue(date, p.key, now, times); const off = !e || e.s === 'missed';
    wrap.append(el('div', { class: 'card ws-prayer ' + (e ? e.s : ''), 'data-prayer': p.key }, [
      el('div', { class: 'row between' }, [el('b', { text: prayerLabel(p.key, date) }), el('span', { class: 'muted small', text: date !== today ? '' : `${wsTimesReal() ? times[p.key] : ''}${due ? '' : ' · لسه ما دخلش وقتها'}` })]),
      el('div', { class: 'ws-chips' }, Object.entries(PRAYER_STATUS).map(([s, label]) => chip(label, 's-' + s, e?.s === s, () => set(p.key, { s: e?.s === s ? null : s })))),
      el('div', { class: 'ws-chips' }, [chip('👥 جماعة', 's-j', !!e?.j, () => set(p.key, { j: !e.j }), off), chip('🕌 في المسجد', 's-m', !!e?.m, () => set(p.key, e.m ? { m: false } : { m: true }), off)]),
    ]));
  }
  if (!wsTimesReal()) wrap.append(el('div', { class: 'card' }, [
    el('div', { class: 'muted small', text: wxPlace() ? 'مواقيت الصلاة لسه ما اتحمّلتش، فالتطبيق ماشي على مواقيت تقريبية.' : 'التطبيق ماشي على مواقيت تقريبية. حدّد مدينتك عشان يعرف وقت كل صلاة بالظبط.' }),
    el('button', { class: 'btn', style: 'margin-top:8px', onclick: () => modal({ title: 'مدينتك', body: wxPicker(true, () => { wsMem.key = ''; wsRefresh(); }), actions: [{ label: 'إغلاق' }] }) }, '📍 حدّد المدينة'),
  ]));
  else wrap.append(el('div', { class: 'muted small ws-note', text: `المواقيت: ${wxPlace().name}${wsMem.method ? ' · ' + wsMem.method : ''}` }));

  const st = prayerStats(w.prayers, now, times, 7);
  const grid = el('div', { class: 'ws-grid' });
  grid.append(el('span'), ...st.grid.map(d => el('button', { class: 'ws-day' + (d.date === date ? ' on' : ''), onclick: () => { wsDate = d.date; renderWorship(); window.scrollTo(0, 0); } }, keyDate(d.date).toLocaleDateString('ar-EG', { weekday: 'short' }))));
  PRAYERS.forEach((p, i) => grid.append(el('span', { class: 'small', text: p.ar }), ...st.grid.map(d => { const c = d.cells[i]; return el('i', { class: 'ws-cell ' + (c.e ? c.e.s : c.due ? 'none' : 'future'), text: c.e?.m ? '🕌' : c.e?.j ? '👥' : '' }); })));
  wrap.append(el('div', { class: 'card' }, [
    el('div', { class: 'eyebrow', text: '📊 آخر 7 أيام' }), grid,
    el('div', { class: 'ws-legend small muted' }, [el('i', { class: 'ws-cell ontime' }), 'في وقتها', el('i', { class: 'ws-cell late' }), 'بعد وقتها', el('i', { class: 'ws-cell missed' }), 'ما اتصلتش', el('i', { class: 'ws-cell none' }), 'مش متسجلة']),
    el('div', { class: 'stats', style: 'margin-top:10px' }, [['في وقتها', st.pctOntime], ['جماعة', st.pctJamaah], ['في المسجد', st.pctMosque]].map(([t, v]) => el('div', { class: 'stat' }, [el('b', { text: `${v}%` }), el('span', { text: t })]))),
    el('div', { class: 'muted small', style: 'margin-top:6px', text: `النسب من ${st.due} صلاة دخل وقتها في الأيام دي، متسجل منها ${st.logged}.` }),
  ]));
  wrap.append(el('div', { class: 'card' }, [
    el('label', { class: 'row gap', style: 'align-items:flex-start' }, [el('input', { type: 'checkbox', id: 'ws-check-on', checked: store.settings.worshipCheck !== false, onchange: (ev) => store.setSettings({ worshipCheck: ev.target.checked }) }), el('span', { text: 'اسألني بالصوت عن الصلاة والقرآن مع بداية أذكار الصباح والمساء' })]),
    el('button', { class: 'btn', id: 'ws-check-now', style: 'margin-top:10px', onclick: () => worshipCheckin(null, true) }, '🎙️ سجّل بالصوت دلوقتي'),
  ]));
  return wrap;
}

// ----- the day log and its table: prayers, Quran, adhkar and English, day by day -----
let wsRange = 7, wsOpen = null;
function dlog() { return store.getExtra('dayLog') || {}; }
function dlogSave(log) { store.setExtra('dayLog', trimLog(log)); }
const enKind = (s) => (s.mode === 'drill' ? 'بناء الجملة' : s.mode === 'vocab' ? 'مراجعة كلمات' : s.mode === 'shadow' ? 'كرّر ورايا' : s.mode === 'placement' ? 'تحديد المستوى' : (s.mode === 'assess' || s.assessment) ? 'تقييم' : s.track === 'aipm' ? 'AI PM' : s.kind === 'news' ? 'خبر' : s.scenarioId === 'listening' || s.mode === 'listening' ? 'استماع' : 'محادثة');
const enHead = (s) => ({ id: s.id, at: s.startedAt, title: s.scenario?.ar || s.title || 'محادثة', emoji: s.emoji || '💬', kind: enKind(s) });
function dlogTurn(sess) { try { if (!sess) return; const log = dlog(); logEnglishTurn(log, enHead(sess)); dlogSave(log); } catch {} }
function dlogScore(sess) { try { const sc = sess?.report?.score; if (sc == null || !isFinite(Number(sc))) return; const log = dlog(); if (logEnglishPatch(log, enHead(sess), { score: Number(sc) })) dlogSave(log); } catch {} }
function dlogAdhkar(period, done, part = '') { try { const log = dlog(); logAdhkar(log, dayKey(), period, { at: Date.now(), done, part }); dlogSave(log); } catch {} }
// sessions finished before the log existed
function dlogBackfill() {
  if (store.getExtra('dayLogInit')) return;
  const log = dlog();
  for (const s of store.sessions) {
    const turns = (s.messages || []).filter(m => m.role === 'user' && !m.hidden).length;
    if (!s.endedAt || !turns) continue;
    logEnglishItem(log, { ...enHead(s), ms: Math.min(Math.max(0, s.endedAt - s.startedAt), 45 * 60000), turns, ...(s.report?.score != null && isFinite(Number(s.report.score)) ? { score: Number(s.report.score) } : {}) });
  }
  dlogSave(log); store.setExtra('dayLogInit', true);
}
const lgMin = (m, has) => (m >= 0.5 ? `${Math.round(m)} د` : has ? '‹1 د' : '—');
const lgClock = (at) => new Date(at).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' });
const lgAdhkarCls = (a) => (a?.done ? 'done' : a ? 'part' : 'none');
function wsLogTab() {
  dlogBackfill();
  const w = wsState(); const log = dlog(); const now = new Date(); const today = dayKey(now); const times = wsTimes();
  const rows = [...Array(wsRange)].map((_, i) => dayRow({ date: addDays(today, -i), log, prayers: w.prayers, quran: w.quran, now, times }));
  while (rows.length > 7 && !rows[rows.length - 1].any) rows.pop(); // no empty tail before the first recorded day
  const used = rows.slice(); while (used.length > 1 && !used[used.length - 1].any) used.pop(); // the summary starts at the first recorded day
  const sum = logSummary(used);
  const wrap = el('div', { class: 'ws-wrap' });
  wrap.append(el('div', { class: 'chips', id: 'lg-range', style: 'margin-bottom:12px' }, [[7, 'آخر 7 أيام'], [30, 'آخر 30 يوم'], [90, 'آخر 90 يوم']].map(([n, t]) => el('button', { class: 'chip' + (wsRange === n ? ' active' : ''), onclick: () => { wsRange = n; renderWorship(); } }, t))));
  const stat = (icon, big, small) => el('div', { class: 'stat' }, [el('span', { text: icon }), el('b', { text: big }), el('span', { text: small })]);
  wrap.append(el('div', { class: 'card' }, [
    el('div', { class: 'eyebrow', text: `📊 ملخص ${used.length === 1 ? 'النهاردة' : used.length === 2 ? 'آخر يومين' : `آخر ${used.length} ${used.length > 10 ? 'يوم' : 'أيام'}`}` }),
    el('div', { class: 'lg-sum', id: 'lg-sum' }, [
      stat('🕌 الصلاة', `${sum.logged}/${sum.due}`, `${sum.pctOntime}% في وقتها · ${sum.jamaah} جماعة · ${sum.mosque} مسجد`),
      stat('📖 القرآن', fmtMin(sum.quranMin), `${sum.quranDays} يوم سماع`),
      stat('🤲 الأذكار', `${sum.adhkar}/${sum.adhkarOf}`, 'صباح ومساء'),
      stat('🗣️ الإنجليزي', fmtMin(sum.enMin), `${sum.enDays} يوم مذاكرة${sum.words ? ` · ${sum.words} كلمة` : ''}`),
    ]),
  ]));
  const table = el('div', { class: 'lg-table', id: 'lg-table' });
  table.append(el('div', { class: 'lg-row lg-head' }, ['اليوم', 'الصلاة', 'قرآن', 'أذكار', 'إنجليزي'].map(t => el('span', { text: t }))));
  for (const r of rows) {
    const d = keyDate(r.date);
    table.append(el('button', { class: 'lg-row' + (wsOpen === r.date ? ' open' : ''), 'data-day': r.date, 'aria-expanded': wsOpen === r.date ? 'true' : 'false', onclick: () => { wsOpen = wsOpen === r.date ? null : r.date; wsRefresh(); } }, [
      el('span', { class: 'lg-day' }, [el('b', { text: r.date === today ? 'النهاردة' : d.toLocaleDateString('ar-EG', { weekday: 'long' }) }), el('small', { dir: 'ltr', text: `${d.getDate()}/${d.getMonth() + 1}` })]),
      el('span', { class: 'lg-prayers' }, r.cells.map(c => el('i', { class: 'lg-p ' + (c.e ? c.e.s : c.due ? 'none' : 'future') }))),
      el('span', { class: 'lg-num' + (r.quranOk ? ' ok' : ''), text: lgMin(r.quranMin, false) }),
      el('span', { class: 'lg-adhkar' }, [el('i', { class: 'lg-a ' + lgAdhkarCls(r.adhkar.m), text: 'ص' }), el('i', { class: 'lg-a ' + lgAdhkarCls(r.adhkar.e), text: 'م' })]),
      el('span', { class: 'lg-num' + (r.en.length ? ' ok' : ''), text: lgMin(r.enMin, r.en.length > 0) }),
    ]));
    if (wsOpen === r.date) table.append(wsLogDetail(r, today));
  }
  wrap.append(el('div', { class: 'card' }, [
    el('div', { class: 'eyebrow', text: '📋 جدول المتابعة' }), table,
    el('div', { class: 'ws-legend small muted' }, [el('i', { class: 'ws-cell ontime' }), 'في وقتها / تم', el('i', { class: 'ws-cell late' }), 'بعد وقتها / ما كملش', el('i', { class: 'ws-cell missed' }), 'ما اتصلتش', el('i', { class: 'ws-cell none' }), 'مش متسجل']),
    el('div', { class: 'muted small', style: 'margin-top:8px', text: 'دوس على أي يوم عشان تشوف تفاصيله. المربعات الخمسة هي الصلوات من الفجر للعشاء، و«ص» و«م» أذكار الصباح والمساء.' }),
  ]));
  wrap.append(el('div', { class: 'muted small ws-note', text: 'كل حاجة بتتسجل لوحدها: الصلاة من صفحتها أو بالصوت، القرآن من المشغّل، الأذكار لما تشغّلها، والإنجليزي مع كل جلسة. وقت الإنجليزي هو وقت الكلام الفعلي في الجلسة.' }));
  return wrap;
}
function wsLogDetail(r, today) {
  const box = el('div', { class: 'lg-detail', 'data-detail': r.date });
  const line = (icon, nodes) => el('div', { class: 'lg-line' }, [el('span', { class: 'lg-ico', text: icon }), el('div', { class: 'grow' }, nodes)]);
  // prayers
  const pr = r.cells.filter(c => c.e || c.due).map(c => el('div', { class: 'small' }, [el('b', { text: prayerLabel(c.key, r.date) + ': ' }), c.e ? `${PRAYER_STATUS[c.e.s]}${c.e.s === 'missed' ? '' : c.e.m ? (c.e.j ? ' · 👥 جماعة · 🕌 المسجد' : ' · 🕌 المسجد') : c.e.j ? ' · 👥 جماعة' : ' · لوحدك'}` : 'مش متسجلة']));
  box.append(line('🕌', [...(pr.length ? pr : [el('div', { class: 'small muted', text: 'لسه ما دخلش وقت أي صلاة.' })]), el('button', { class: 'btn small', style: 'margin-top:6px', onclick: () => { wsTab = 'prayer'; wsDate = r.date; renderWorship(); window.scrollTo(0, 0); } }, '✏️ سجّل أو عدّل')]));
  // Quran
  box.append(line('📖', [el('div', { class: 'small', text: r.quranMin >= 0.5 ? `سمعت ${fmtMin(r.quranMin)}${r.quranGoalMin != null ? ` من ورد ${fmtMin(r.quranGoalMin)}${r.quranOk ? ' ✅' : ''}` : ''}.` : `مفيش سماع متسجل${r.quranGoalMin != null ? ` (الورد ${fmtMin(r.quranGoalMin)})` : ''}.` })]));
  // adhkar: recorded when played in the app, or marked by hand
  const toggle = (p, label) => { const a = r.adhkar[p]; return el('button', { class: 'chip s-j' + (a?.done ? ' active' : ''), 'data-adhkar': p, onclick: () => { const log = dlog(); logAdhkar(log, r.date, p, a?.done ? null : { at: Date.now(), done: true, manual: true }); dlogSave(log); wsRefresh(); } }, label); };
  const said = (a) => (!a ? 'ما اتسجلتش' : a.done ? (a.manual ? '✅ سجّلتها بإيدك' : `✅ ${lgClock(a.at)}`) : `ما كملتش${a.part ? ` (وقفت عند ${a.part})` : ''}`);
  box.append(line('🤲', [
    el('div', { class: 'small', text: `الصباح: ${said(r.adhkar.m)} · المساء: ${said(r.adhkar.e)}` }),
    el('div', { class: 'ws-chips', style: 'margin-top:6px' }, [toggle('m', '☀️ قلت أذكار الصباح'), toggle('e', '🌙 قلت أذكار المساء')]),
  ]));
  // English
  const en = r.en.map(x => el('div', { class: 'small' }, [el('span', { text: `${x.emoji || '💬'} ` }), el('b', { dir: 'auto', text: x.title }), ` · ${x.kind}${x.ms >= 30000 ? ` · ${lgMin(x.ms / 60000, true)}` : ''}${x.note ? ` · ${x.note}` : ''}${x.score != null ? ` · ${x.score}/10` : ''}`]));
  if (r.words) en.push(el('div', { class: 'small', text: `🧠 راجعت ${r.words} كلمة بالكروت` }));
  box.append(line('🗣️', en.length ? en : [el('div', { class: 'small muted', text: 'مفيش مذاكرة إنجليزي متسجلة.' })]));
  return box;
}

// ----- Quran: plan -----
function wsPlanNodes(q, plan) {
  const at = SURAHS[plan.at.s - 1]; const end = SURAHS[plan.goalEnd.s - 1];
  const deadline = keyDate(plan.deadline).toLocaleDateString('ar-EG', { day: 'numeric', month: 'long' });
  if (plan.finished) return [
    el('div', { class: 'eyebrow', text: '📖 ختمة السماع' }), el('b', { class: 'ws-big', text: '✅ ختمت القرآن سماع' }), el('div', { class: 'muted', text: 'تقبّل الله.' }),
    el('button', { class: 'btn', style: 'margin-top:10px', onclick: async () => { if (!await confirmDialog('ختمة جديدة', 'هنبدأ من سورة الفاتحة ونحسب الخطة من النهاردة.')) return; const w = wsState(); quranMark(w.quran, { s: 1, f: 0 }, new Date(), 'set'); wsSave(w); quranPause(); qp.ready = false; if (qAudio) qAudio.dataset.url = ''; wsRefresh(); } }, '🔁 ابدأ ختمة جديدة'),
  ];
  const share = plan.day.goal ? Math.min(100, Math.round(plan.todayDone / plan.day.goal * 100)) : 100;
  return [
    el('div', { class: 'eyebrow', text: '📖 ختمة سماع قبل رمضان' }),
    el('div', { class: 'row between' }, [el('b', { class: 'ws-big', text: `${plan.pct}%` }), el('span', { class: 'muted small', text: `الجزء ${quranJuz(plan.at)} · سورة ${at.ar}` })]),
    el('div', { class: 'progress' }, [el('i', { style: `width:${plan.pct}%` })]),
    el('div', { class: 'small', style: 'margin-top:8px', text: plan.overdue ? `رمضان دخل وفاضل ${fmtMin(plan.leftMin)} سماع. كمّل على مهلك.` : `فاضل ${fmtMin(plan.leftMin)} سماع على ${plan.daysLeft} يوم (لحد ${deadline}).` }),
    el('div', { class: 'ws-today' }, [
      el('div', { class: 'row between' }, [el('b', { text: `ورد النهاردة: ${fmtMin(plan.goalMin)}` }), el('span', { class: 'small', text: share >= 100 ? '✅ خلص' : `فاضل ${fmtMin(plan.todayLeftMin)}` })]),
      el('div', { class: 'progress' }, [el('i', { style: `width:${share}%; background:#d97706` })]),
      el('div', { class: 'muted small', style: 'margin-top:6px', text: `سمعت النهاردة ${fmtMin(plan.todayMin)}. الورد بيخلص عند سورة ${end.ar}${plan.goalEnd.f > 0.03 && plan.goalEnd.f < 0.97 ? ` (${Math.round(plan.goalEnd.f * 100)}% منها)` : ''}.` }),
    ]),
    el('div', { class: 'muted small', text: `الوقت محسوب بسرعة ×${Number(q.rate).toFixed(2)} مع القارئ المختار. لو فاتك يوم، الباقي بيتوزع على الأيام اللي بعده.` }),
  ];
}

// ----- Quran: player -----
let qAudio = null; const qp = { saveAt: 0, ready: false };
function quranPause() { try { qAudio?.pause(); } catch {} }
function quranEl() {
  if (qAudio) return qAudio;
  const a = qAudio = new Audio(); a.preload = 'metadata'; a.setAttribute('playsinline', ''); a.preservesPitch = true;
  a.addEventListener('loadedmetadata', () => {
    const w = wsState(); const q = w.quran;
    if (isFinite(a.duration) && a.duration > 0) {
      const ref = SURAHS[q.pos.s - 1].secs;
      const r = a.duration / ref; // how much slower or faster this reciter is than the reference recording
      if (ref > 120 && r > 0.5 && r < 2.5) { q.ratio = q.ratioOf === q.reciter ? q.ratio * 0.7 + r * 0.3 : r; q.ratioOf = q.reciter; }
      const t = q.pos.seekF ? q.pos.f * a.duration : q.pos.t;
      if (t > 1 && t < a.duration - 2) { try { a.currentTime = t; } catch {} }
      if (q.pos.seekF) { delete q.pos.seekF; q.pos.t = t; }
      wsSave(w);
    }
    a.playbackRate = q.rate; qp.ready = true; quranUI();
  });
  a.addEventListener('timeupdate', () => { if (Date.now() - qp.saveAt > 4000) quranSavePos(); quranUI(true); });
  a.addEventListener('pause', () => { quranSavePos(); quranUI(); if (currentView === 'home') renderWorshipCard(); });
  a.addEventListener('play', () => { quranUI(); if (currentView === 'home') renderWorshipCard(); });
  a.addEventListener('ended', () => { const w = wsState(); const s = w.quran.pos.s; quranMark(w.quran, { s, f: 1, t: 0 }); wsSave(w); quranGo(s + 1, true); });
  a.addEventListener('error', () => { if (a.dataset.url) toast('التلاوة مش بتحمّل. اتأكد من النت أو جرّب قارئ تاني.', 4000); quranUI(); });
  return a;
}
function quranLoad(play) {
  const q = wsState().quran; const a = quranEl(); const url = surahUrl(q.reciter, q.pos.s);
  if (a.dataset.url !== url) { qp.ready = false; a.dataset.url = url; a.src = url; a.load(); }
  a.playbackRate = q.rate;
  if (play) {
    try { speech.stopSpeaking(); } catch {}
    quranSession();
    a.play().catch(() => toast('اضغط ▶️ تاني عشان يبدأ الصوت'));
  }
}
function quranSavePos() {
  const a = qAudio; if (!a || !qp.ready || !isFinite(a.duration) || !a.duration) return;
  const w = wsState(); const q = w.quran;
  if (surahUrl(q.reciter, q.pos.s) !== a.dataset.url) return; // the position was changed somewhere else
  qp.saveAt = Date.now();
  quranMark(q, { s: q.pos.s, f: a.currentTime / a.duration, t: a.currentTime });
  wsSave(w);
  const box = $('#q-plan'); if (box && currentView === 'worship') box.replaceChildren(...wsPlanNodes(q, quranPlan(q)));
}
// move the player to the start of a surah (past the last one = the khatma is done)
function quranGo(s, play) {
  const w = wsState();
  if (s > 114) { quranMark(w.quran, { s: 114, f: 1, t: 0 }); wsSave(w); toast('✅ ختمت القرآن. تقبّل الله', 5000); wsRefresh(); return; }
  quranMark(w.quran, { s: Math.max(1, s), f: 0, t: 0 }); wsSave(w);
  if (qAudio && qAudio.dataset.url === surahUrl(w.quran.reciter, w.quran.pos.s)) { try { qAudio.currentTime = 0; } catch {} } // same surah: back to its start
  else qp.ready = false;
  quranLoad(play); wsRefresh();
}
function quranSession() {
  try {
    if (!('mediaSession' in navigator)) return;
    const q = wsState().quran; const s = SURAHS[q.pos.s - 1];
    navigator.mediaSession.metadata = new MediaMetadata({ title: `سورة ${s.ar}`, artist: (RECITERS.find(r => r.id === q.reciter) || RECITERS[0]).name, album: 'القرآن الكريم' });
    const on = (k, f) => { try { navigator.mediaSession.setActionHandler(k, f); } catch {} };
    on('play', () => quranLoad(true)); on('pause', quranPause);
    on('nexttrack', () => quranGo(wsState().quran.pos.s + 1, true)); on('previoustrack', () => quranGo(wsState().quran.pos.s - 1, true));
    on('seekbackward', () => { if (qAudio) qAudio.currentTime = Math.max(0, qAudio.currentTime - 15); }); on('seekforward', () => { if (qAudio) qAudio.currentTime = Math.min((qAudio.duration || 0) - 1, qAudio.currentTime + 30); });
  } catch {}
}
function quranUI(light = false) {
  const a = qAudio; const play = $('#q-play'); if (!play || !a) return;
  play.textContent = a.paused ? '▶️' : '⏸';
  const dur = isFinite(a.duration) ? a.duration : 0;
  $('#q-time').textContent = `${fmtTime(a.currentTime)} / ${fmtTime(dur)}`;
  const seek = $('#q-seek'); if (seek && !seek.matches(':active')) seek.value = dur ? Math.round(a.currentTime / dur * 1000) : 0;
  if (!light) $('#q-title').textContent = `${wsState().quran.pos.s}. سورة ${SURAHS[wsState().quran.pos.s - 1].ar}`;
}
function wsPlayerCard(q, plan) {
  const cur = SURAHS[q.pos.s - 1]; const a = qAudio; const live = !!a && a.dataset.url === surahUrl(q.reciter, q.pos.s) && qp.ready;
  const off = Math.abs(quranSecs(q.pos) - plan.done) > 300; // the player is somewhere else than the plan
  const jump = (d) => { const x = quranEl(); if (!qp.ready) return; x.currentTime = Math.min(Math.max(0, x.currentTime + d), Math.max(0, (x.duration || 0) - 1)); quranUI(); };
  const sel = (id, opts, value, onchange) => { const s = el('select', { class: 'input', id, onchange: (ev) => onchange(ev.target.value) }, opts.map(([v, t]) => el('option', { value: v, selected: String(v) === String(value) }, t))); return s; };
  return el('div', { class: 'card q-player' }, [
    el('div', { class: 'eyebrow', text: '🎧 المشغّل' }),
    el('b', { id: 'q-title', class: 'ws-big', text: `${cur.n}. سورة ${cur.ar}` }),
    el('input', { type: 'range', id: 'q-seek', min: 0, max: 1000, value: live && a.duration ? Math.round(a.currentTime / a.duration * 1000) : Math.round((q.pos.f || 0) * 1000), 'aria-label': 'موضع التلاوة', oninput: (ev) => { const x = quranEl(); if (qp.ready && x.duration) { x.currentTime = ev.target.value / 1000 * x.duration; quranUI(true); } } }),
    el('div', { class: 'muted small', id: 'q-time', dir: 'ltr', text: live ? `${fmtTime(a.currentTime)} / ${fmtTime(a.duration)}` : `${fmtTime(q.pos.t)} / ${fmtTime(cur.secs * (q.ratio || 1))}` }),
    el('div', { class: 'q-controls', dir: 'ltr' }, [
      el('button', { class: 'btn icon', 'aria-label': 'السورة السابقة', onclick: () => quranGo(wsState().quran.pos.s - 1, !!qAudio && !qAudio.paused) }, '⏮'),
      el('button', { class: 'btn icon', 'aria-label': 'ارجع 15 ثانية', onclick: () => jump(-15) }, '⏪'),
      el('button', { class: 'btn primary q-play', id: 'q-play', 'aria-label': 'تشغيل أو إيقاف', onclick: () => { if (qAudio && !qAudio.paused) quranPause(); else quranLoad(true); } }, a && !a.paused ? '⏸' : '▶️'),
      el('button', { class: 'btn icon', 'aria-label': 'قدّم 30 ثانية', onclick: () => jump(30) }, '⏩'),
      el('button', { class: 'btn icon', 'aria-label': 'السورة التالية', onclick: () => quranGo(wsState().quran.pos.s + 1, !!qAudio && !qAudio.paused) }, '⏭'),
    ]),
    el('div', { class: 'chips', id: 'q-rates', style: 'flex-wrap:wrap;overflow:visible;margin:10px 0 0' }, [0.75, 1, 1.25, 1.5, 1.75, 2].map(r => el('button', { class: 'chip' + (Number(q.rate) === r ? ' active' : ''), onclick: () => { const w = wsState(); w.quran.rate = r; wsSave(w); if (qAudio) qAudio.playbackRate = r; wsRefresh(); } }, `×${r}`))),
    off ? el('button', { class: 'btn', id: 'q-back', style: 'margin-top:10px', onclick: () => { const w = wsState(); const p = quranPos(w.quran.max); const playing = !!qAudio && !qAudio.paused; w.quran.pos = { s: p.s, f: p.f, t: 0, seekF: true }; wsSave(w); qp.ready = false; if (qAudio) qAudio.dataset.url = ''; quranLoad(playing); wsRefresh(); } }, `↩️ ارجع لموضع الختمة (سورة ${SURAHS[plan.at.s - 1].ar})`) : null,
    el('div', { class: 'q-fields' }, [
      el('label', { class: 'field' }, [el('span', { text: 'القارئ' }), sel('q-reciter', RECITERS.map(r => [r.id, r.name]), q.reciter, (v) => { const w = wsState(); const playing = !!qAudio && !qAudio.paused; if (qAudio && qp.ready && qAudio.duration) w.quran.pos.f = qAudio.currentTime / qAudio.duration; w.quran.reciter = v; w.quran.pos.seekF = true; wsSave(w); quranLoad(playing); wsRefresh(); })]),
      el('label', { class: 'field' }, [el('span', { text: 'اسمع سورة تانية' }), sel('q-surah', SURAHS.map(s => [s.n, `${s.n}. ${s.ar}`]), q.pos.s, (v) => quranGo(Number(v), !!qAudio && !qAudio.paused))]),
    ]),
    el('div', { class: 'muted small', text: 'الخطة بتتقدم لما تكمّل السماع من موضع الختمة. لو سمعت سورة تانية برّه الترتيب، موضع الختمة بيفضل زي ما هو.' }),
  ]);
}
function wsQuranTab() {
  const w = wsState(); const q = w.quran; const plan = quranPlan(q); const k = (Number(q.ratio) || 1) / (Number(q.rate) || 1) / 60;
  const wrap = el('div', { class: 'ws-wrap' });
  wrap.append(el('div', { class: 'card', id: 'q-plan' }, wsPlanNodes(q, plan)));
  wrap.append(wsPlayerCard(q, plan));
  const pick = el('select', { class: 'input', id: 'q-mark' }, SURAHS.map(s => el('option', { value: s.n, selected: s.n === plan.at.s }, `${s.n}. ${s.ar}`)));
  const mark = (mode) => { const x = wsState(); const n = Number(pick.value); if (mode === 'heard' && quranSecs({ s: n, f: 0 }) <= x.quran.max) { toast('السورة دي قبل موضع الختمة الحالي. استخدم «تعديل الموضع» لو عايز ترجع.', 4000); return; } quranPause(); quranMark(x.quran, { s: n, f: 0 }, new Date(), mode); wsSave(x); qp.ready = false; if (qAudio) qAudio.dataset.url = ''; toast(mode === 'heard' ? '✅ اتحسبت من سماع النهاردة' : '✅ الموضع اتعدّل'); wsRefresh(); };
  wrap.append(el('div', { class: 'card' }, [
    el('div', { class: 'eyebrow', text: '✍️ سمعت برّه التطبيق؟' }),
    el('label', { class: 'field' }, [el('span', { text: 'أنا واصل لأول سورة' }), pick]),
    el('div', { class: 'row gap wrap', style: 'margin-top:8px' }, [el('button', { class: 'btn primary', id: 'q-heard', onclick: () => mark('heard') }, 'سمعتها النهاردة'), el('button', { class: 'btn', id: 'q-set', onclick: () => mark('set') }, 'تعديل الموضع بس')]),
    el('div', { class: 'muted small', style: 'margin-top:6px', text: '«سمعتها النهاردة» بتحسب اللي فات من ورد النهاردة. «تعديل الموضع بس» بتصحّح مكانك من غير ما تتحسب سماع، زي لو كنت بادئ الختمة قبل التطبيق.' }),
  ]));
  const days = [...Array(7)].map((_, i) => addDays(plan.today, i - 6));
  wrap.append(el('div', { class: 'card' }, [
    el('div', { class: 'eyebrow', text: '📊 سماع آخر 7 أيام (بالدقايق)' }),
    el('div', { class: 'q-week' }, days.map(d => { const m = (q.log?.[d] || 0) * k; return el('div', { class: 'q-bar' }, [el('small', { text: m >= 1 ? String(Math.round(m)) : '' }), el('i', { style: `height:${Math.max(3, Math.min(100, Math.round(m / Math.max(1, plan.goalMin) * 100)))}%` + (m >= plan.goalMin * 0.98 ? ';background:var(--accent)' : '') }), el('span', { text: keyDate(d).toLocaleDateString('ar-EG', { weekday: 'short' }) })]); })),
  ]));
  wrap.append(el('div', { class: 'card' }, [
    el('div', { class: 'eyebrow', text: '⚙️ الخطة' }),
    el('label', { class: 'field' }, [el('span', { text: 'أول يوم رمضان (الخطة بتخلص اليوم اللي قبله)' }), el('input', { type: 'date', class: 'input', id: 'q-ramadan', value: plan.ramadan, onchange: (ev) => { if (!/^\d{4}-\d\d-\d\d$/.test(ev.target.value)) return; const x = wsState(); x.quran.ramadan = ev.target.value; x.quran.day = null; wsSave(x); wsRefresh(); } })]),
    el('div', { class: 'muted small', style: 'margin-top:6px', text: 'التاريخ المحطوط حسب الحساب الفلكي (8 فبراير 2027)، وبداية رمضان الفعلية بتتحدد برؤية الهلال. عدّله لو اتغيّر.' }),
    el('button', { class: 'btn danger-ghost', style: 'margin-top:8px', onclick: async () => { if (!await confirmDialog('ختمة جديدة', 'هنرجع لسورة الفاتحة ونحسب الخطة من النهاردة. سجل الأيام اللي فاتت هيفضل.')) return; const x = wsState(); quranPause(); quranMark(x.quran, { s: 1, f: 0 }, new Date(), 'set'); wsSave(x); qp.ready = false; if (qAudio) qAudio.dataset.url = ''; wsRefresh(); } }, '🔁 ابدأ الختمة من الأول'),
  ]));
  return wrap;
}

// ----- the spoken check-in before the adhkar -----
function setCheckUI(on) {
  $('#check-actions').hidden = !on; $('#drive-main-actions').hidden = on;
  $('#drive .drive-hint').style.visibility = on ? 'hidden' : '';
  if (on) { $('#adhkar-actions').hidden = true; showDriveVisual(null); }
  for (const id of ['#drive-coach', '#drive-you']) { $(id).classList.toggle('ar', on); $(id).dir = on ? 'rtl' : 'ltr'; }
}
function wsListen(ck) {
  return new Promise((resolve) => {
    let over = false;
    const end = (t) => { if (over) return; over = true; clearTimeout(guard); ck.cancel = null; resolve(t || ''); };
    const guard = setTimeout(() => { speech.stopListening(); end(''); }, 45000);
    ck.cancel = () => { speech.stopListening(); end(''); };
    setDriveState('🎙️ بسمعك… اتكلم', 'listening');
    Promise.resolve(speech.startListening({ lang: 'ar', onPartial: (t) => { $('#drive-you').textContent = t; }, onFinal: (t) => end(t), onState: (st) => { if (st === 'idle') setTimeout(() => end(''), 400); }, onError: (msg) => { $('#drive-you').textContent = '⚠️ ' + msg; } })).catch(() => end(''));
  });
}
// Asks, ONE prayer at a time, about the prayers whose time has come and are not recorded (yesterday and
// today). The Quran question comes only after the last prayer, or when the user presses the move button.
// Returns 'ok', 'skip' (nothing to ask / not possible) or 'stop'.
async function worshipCheckin(period, manual = false) {
  if (wsCheck || adhkar || session) return 'skip';
  if (!manual && store.settings.worshipCheck === false) return 'skip';
  const now = new Date(); const today = dayKey(now);
  let w = wsState();
  const pending = pendingPrayers(w.prayers, now, wsTimes(), 1);
  const plan0 = quranPlan(w.quran, now);
  const askQuran = !plan0.finished && (manual || !w.asked[`q-${today}`]);
  if (!pending.length && !askQuran) { if (manual) toast('كل الصلوات اللي دخل وقتها متسجلة ✅'); return 'skip'; }
  if (!providerReady() || !speech.canListenArabic()) {
    if (manual) toast('التسجيل بالصوت محتاج مفتاح الموديل ومحرك كلام بيفهم عربي (الصوت السحابي أو متصفح بيدعمه).', 5000);
    else if (pending.length) toast(`🕌 فاضل ${pending.length} صلاة مش متسجلة. سجّلها من «عبادتي».`, 4000);
    return 'skip';
  }
  speech.unlockAudio(); quranPause();
  // stop = end everything · jump = leave this part (prayers → Quran → adhkar) · next = leave this prayer
  const ck = wsCheck = { stop: false, jump: false, next: false, cancel: null };
  showDrive(); setCheckUI(true); keepAwake(true);
  $('#drive-timer').textContent = '';
  const canAr = speech.canSpeakArabic();
  const sayIt = async (text) => {
    $('#drive-coach').textContent = text; $('#drive-you').textContent = ''; setDriveState('🔊 اسمع…', 'speaking');
    if (canAr) { try { await speech.speak(text, { lang: 'ar', rate: 1 }); } catch {} } else await wsSleep(Math.min(6000, 1200 + text.length * 45));
  };
  const setPart = (part, title) => {
    ck.jump = false; ck.next = false;
    $('#drive-title').textContent = title; $('#check-next').hidden = part !== 'prayers';
    $('#check-skip').textContent = part === 'prayers' && askQuran ? '📖 انتقل للقرآن' : period ? '⏭ ابدأ الأذكار' : '⏭ تخطّي';
  };
  const readAnswer = async (system, talk, note = '') => readCheckin(extractJSON(await ask({ system, messages: [{ role: 'user', content: `CONVERSATION SO FAR:\n${talk.join('\n')}\n\n${note}Reply with the JSON now.` }] })), pending);
  let carry = period === 'e' ? 'مساء الخير.' : period === 'm' ? 'صباح الخير.' : ''; // said right before the next question
  let abort = false; // no answer twice in a row, or the model failed: no more questions
  try {
    // 1) the prayers, one by one
    for (let i = 0; i < pending.length && !ck.stop && !ck.jump && !abort; i++) {
      const p = pending[i];
      if (wsState().prayers[p.date]?.[p.key]) continue; // an earlier answer already covered it
      setPart('prayers', `🕌 الصلاة ${i + 1} من ${pending.length}`);
      const q = prayerQuestion(p, today); const system = prayerTurnPrompt({ pending, current: p, today });
      let line = `${carry} ${q}`.trim(); carry = '';
      const talk = []; let silent = 0; let tries = 0;
      while (true) {
        await sayIt(line); if (ck.stop || ck.jump || ck.next) break;
        const heard = normSpace(await wsListen(ck)); if (ck.stop || ck.jump || ck.next) break;
        if (!heard) { if (++silent >= 2) { abort = true; break; } line = `مسمعتكش. ${q}`; continue; }
        silent = 0; tries++; $('#drive-you').textContent = heard; talk.push(`Coach: ${line}`, `User: ${heard}`);
        setDriveState('💭 بسجّل…');
        let r;
        try { r = await readAnswer(system, talk, tries >= 3 ? 'This is the last attempt for this prayer: record it with what you have (an unknown detail is false), or leave it out if the status itself is unknown. ' : ''); }
        catch (e) { toast('⚠️ ' + errText(e), 4000); abort = true; break; }
        if (ck.stop) break;
        w = wsState();
        for (const x of r.prayers) setPrayer(w.prayers, x.date, x.key, { s: x.s, j: x.j, m: x.m });
        wsSave(w);
        const e = w.prayers[p.date]?.[p.key];
        if (e) { carry = r.prayers.length > 1 ? `سجّلت ${r.prayers.length === 2 ? 'صلاتين' : r.prayers.length + ' صلوات'} زي ما قلت.` : prayerAck(p, e); break; }
        if (r.move) { ck.jump = true; break; }
        if (r.skip || tries >= 3) { carry = `هنسيب ${prayerLabel(p.key, p.date)} دلوقتي.`; break; }
        line = r.say || `مفهمتش. ${q}`;
      }
    }
    // 2) Quran heard outside the app: only after the prayers, or when the user pressed the move button
    if (askQuran && !ck.stop && !abort) {
      setPart('quran', '📖 القرآن');
      let line = `${carry} ${QURAN_QUESTION}`.trim(); carry = '';
      const system = quranTurnPrompt({ at: SURAHS[plan0.at.s - 1] }); const talk = []; let silent = 0;
      for (let turn = 0; turn < 3; turn++) {
        await sayIt(line); if (ck.stop || ck.jump) break;
        const heard = normSpace(await wsListen(ck)); if (ck.stop || ck.jump) break;
        if (!heard) { if (++silent >= 2) break; line = `مسمعتكش. ${QURAN_QUESTION}`; turn--; continue; }
        silent = 0; $('#drive-you').textContent = heard; talk.push(`Coach: ${line}`, `User: ${heard}`);
        setDriveState('💭 بسجّل…');
        let r;
        try { r = await readAnswer(system, talk); } catch (e) { toast('⚠️ ' + errText(e), 4000); break; }
        if (ck.stop) break;
        w = wsState(); const before = w.quran.max;
        if (r.surah) quranMark(w.quran, r.finished ? (r.surah < 114 ? { s: r.surah + 1, f: 0 } : { s: 114, f: 1 }) : { s: r.surah, f: 0 }, new Date(), 'heard');
        if (r.quranAnswered) w.asked = { [`q-${today}`]: true };
        wsSave(w);
        if (r.surah) carry = w.quran.max > before ? `سجّلت إنك وصلت سورة ${SURAHS[r.surah - 1].ar}.` : `سورة ${SURAHS[r.surah - 1].ar} قبل موضعك في الختمة، فسبت الموضع زي ما هو.`;
        if (r.done || !r.say || r.surah) break;
        line = r.say;
      }
    }
    if (!ck.stop && !ck.jump) {
      const plan = quranPlan(wsState().quran);
      const ward = plan.finished ? '' : plan.todayLeftMin < 1 ? 'خلصت ورد القرآن النهاردة.' : `ورد القرآن النهاردة ${fmtMin(plan.goalMin)}، وموضعك سورة ${SURAHS[plan.at.s - 1].ar}.`;
      await sayIt(`${carry || 'تمام.'} ${ward}${period ? ' نبدأ الأذكار.' : ''}`.replace(/\s+/g, ' ').trim());
    }
  } finally {
    wsCheck = null;
    try { speech.stopSpeaking(); await speech.stopListening(); } catch {}
    speech.releaseMic(); // the adhkar should not play through the phone-call audio route
    setCheckUI(false);
    if (ck.stop || !period) { hideDrive(); keepAwake(false); }
    wsRefresh();
  }
  return ck.stop ? 'stop' : 'ok';
}
// Adhkar buttons: the check-in first (when there is something to ask), then the adhkar.
async function startAdhkar(period) {
  if (adhkar || wsCheck) return;
  speech.unlockAudio(); quranPause();
  const au = (store.settings.adhkarAudio || {})[period];
  if (au?.kind && au.kind !== 'sc') { // let iOS start the recording later without another tap
    const a = adhkarAudioEl || (adhkarAudioEl = new Audio());
    try { a.src = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA='; a.play().catch(() => {}); } catch {}
  }
  if (await worshipCheckin(period) === 'stop') return;
  return playAdhkar(period);
}

function stopFeed() { feedSpeakToken++; speech.stopSpeaking(); stopShorts(); }
function renderFeed() {
  $$('#feed-tabs .chip').forEach(c => { c.classList.toggle('active', c.dataset.feed === feedTab); c.onclick = () => { feedTab = c.dataset.feed; stopFeed(); renderFeed(); }; });
  $('#feed-autoplay').classList.toggle('active', store.settings.feedAutoplay !== false);
  $('#feed-autoplay').onclick = () => { store.setSettings({ feedAutoplay: store.settings.feedAutoplay === false }); $('#feed-autoplay').classList.toggle('active', store.settings.feedAutoplay !== false); if (store.settings.feedAutoplay === false) speech.stopSpeaking(); };
  $('#feed-topics').hidden = feedTab !== 'shorts';
  if (feedTab === 'capsules') renderCapsules(); else renderShorts();
}
function observeFeed(onVisible) {
  feedObserver?.disconnect();
  feedObserver = new IntersectionObserver((entries) => { for (const en of entries) if (en.isIntersecting && en.intersectionRatio > 0.6) onVisible(en.target); }, { root: $('#feed'), threshold: [0.6] });
  $$('#feed .fcard').forEach(c => feedObserver.observe(c));
}
const KIND_AR = { idiom: 'تعبير', phrase: 'عبارة', mistake: 'خطأ شائع', word: 'كلمة', aipm: 'AI PM', challenge: 'تحدي' };
function capsuleCard(c, i, total) {
  const saved = c.save && store.knownWords().some(w => w.toLowerCase() === c.save.toLowerCase());
  const card = el('div', { class: `fcard ${c.kind || 'phrase'}`, 'data-i': i }, [
    el('div', { class: 'idx', text: `${i + 1}/${total}` }),
    el('div', { class: 'kind', text: `${c.kind || ''} · ${KIND_AR[c.kind] || ''}` }),
    el('div', { class: 'title', text: c.title || '' }),
    el('div', { class: 'en', text: c.en || '' }),
    c.example ? el('div', { class: 'ex', text: c.example }) : null,
    el('div', { class: 'ar', text: c.ar || '' }),
    el('div', { class: 'tools' }, [
      el('button', { onclick: () => speakCapsule(c, true) }, '🔊'),
      c.save ? el('button', { class: saved ? 'on' : '', onclick: (e) => { store.addVocab([{ word: c.save, meaning: c.ar, example: c.example || '' }]); e.currentTarget.classList.add('on'); toast('اتحفظت: ' + c.save); updateDueBadge(); } }, saved ? '✓ محفوظة' : '💾 احفظ') : null,
      c.kind === 'challenge' ? el('button', { onclick: () => startSession(freeScenario(c.en)) }, '🎙️ جرّبها') : null,
    ]),
  ]);
  return card;
}
async function speakCapsule(c, force = false) {
  if (!force && store.settings.feedAutoplay === false) return;
  const token = ++feedSpeakToken;
  speech.stopSpeaking();
  const text = [c.title, c.en, c.example].filter(Boolean).join('. ');
  try { if (token === feedSpeakToken) await speech.speak(text, { rate: store.settings.ttsRate }); } catch {}
}
async function renderCapsules() {
  const box = $('#feed'); box.innerHTML = ''; box.classList.remove('shorts-mode');
  const cards = store.getExtra('feedCards') || [];
  if (!cards.length) { box.append(el('div', { class: 'fcard info' }, [el('div', { class: 'title', text: 'Capsules' }), el('p', { text: 'كروت قصيرة بتتولد ليك على مستواك وشغلك وأخطائك: تعبيرات، عبارات، أخطاء شائعة، كلمات، ومعلومة AI PM. اسحب لفوق للكارت الجاي، واللي يعجبك احفظه.' }), el('button', { class: 'btn primary', onclick: () => loadCapsules() }, '✨ ولّد 10 كروت')])); return; }
  cards.forEach((c, i) => box.append(capsuleCard(c, i, cards.length)));
  box.append(el('div', { class: 'fcard info' }, [el('div', { class: 'title', text: 'More?' }), el('button', { class: 'btn primary', onclick: () => loadCapsules() }, '✨ 10 كروت جديدة')]));
  observeFeed((cardEl) => { const i = Number(cardEl.dataset.i); if (!Number.isNaN(i) && cards[i]) speakCapsule(cards[i]); });
}
async function loadCapsules() {
  if (!providerReady()) { modal({ title: 'محتاج مزوّد الذكاء الاصطناعي', body: 'اضبط المزوّد من الإعدادات الأول.', actions: [{ label: 'الإعدادات', primary: true, onClick: () => showView('settings') }] }); return; }
  const box = $('#feed'); box.innerHTML = ''; box.append(el('div', { class: 'fcard info' }, [el('div', { class: 'title', text: '…' }), el('p', { text: 'بيولّد الكروت…' })]));
  try {
    const seen = store.getExtra('feedSeen') || [];
    const unit = currentUnit(); const ai = currentAiUnit();
    const raw = await ask({ system: capsulesPrompt({ level: store.settings.level, job: learnerJob(), focus: weeklyFocus() ? FOCUS_EN[weeklyFocus()] : '', knownWords: store.knownWords(), unitTitle: unit?.title, aiTopic: ai?.title, seen }), messages: [{ role: 'user', content: 'Make the 10 cards now.' }] });
    const data = extractJSON(raw);
    const cards = (data?.cards || []).filter(c => c && c.en).slice(0, 10);
    if (!cards.length) throw new Error('empty');
    store.setExtra('feedCards', cards);
    store.setExtra('feedSeen', [...seen, ...cards.map(c => c.title)].slice(-80));
    renderCapsules();
  } catch (e) { box.innerHTML = ''; box.append(el('div', { class: 'fcard info' }, [el('div', { class: 'title', text: '⚠️' }), el('p', { text: errText(e) }), el('button', { class: 'btn', onclick: () => loadCapsules() }, 'حاول تاني')])); }
}
// ---------- news timeline (a Twitter-like page of posts that match your interests) ----------
const news = { posts: [], cursors: {}, extra: [], tab: 'foryou', loading: false, key: '', at: 0, errors: [], seen: new Set(), shown: 0 };
const NEWS_TTL = 20 * 60000;
const SRC_ICON = { bsky: '🦋', hn: '🟧', devto: '👩‍💻', rss: '📡', web: '🌐' };
const NEWS_LANGS = { ar: 'عربي', both: 'عربي + English', en: 'English' };
const NEWS_LANG_SHORT = { ar: 'ع', both: 'ع+E', en: 'EN' };
function newsLang() { return NEWS_LANGS[store.settings.newsLang] ? store.settings.newsLang : 'ar'; }
function newsPrefs() { const p = store.getExtra('newsPrefs') || {}; return { authors: p.authors || {}, keywords: p.keywords || {}, liked: p.liked || [], hidden: p.hidden || [], muted: p.muted || [], saved: p.saved || [] }; }
function saveNewsPrefs(p) {
  p.keywords = Object.fromEntries(Object.entries(p.keywords).filter(x => x[1]).sort((a, b) => Math.abs(b[1]) - Math.abs(a[1])).slice(0, 80));
  p.authors = Object.fromEntries(Object.entries(p.authors).filter(x => x[1].score).sort((a, b) => Math.abs(b[1].score) - Math.abs(a[1].score)).slice(0, 80));
  p.liked = p.liked.slice(-200); p.hidden = p.hidden.slice(-400); p.saved = p.saved.slice(-100);
  store.setExtra('newsPrefs', p);
}
function newsBump(post, authorDelta, kwDelta) {
  const p = newsPrefs();
  const a = p.authors[post.authorKey] || { name: post.author, score: 0 }; a.name = post.author; a.score = Math.round((a.score + authorDelta) * 10) / 10; p.authors[post.authorKey] = a;
  if (kwDelta) newsWords(`${post.text} ${post.link?.title || ''}`).slice(0, 12).forEach(w => { p.keywords[w] = Math.round(((p.keywords[w] || 0) + kwDelta) * 10) / 10; });
  saveNewsPrefs(p);
}
function newsTopicList() { return newsLang() === 'ar' ? [] : parseTopics(store.settings.newsTopics ?? NEWS_DEFAULT_TOPICS); }
function newsTopicListAr() { return newsLang() === 'en' ? [] : parseTopics(store.settings.newsTopicsAr ?? NEWS_DEFAULT_TOPICS_AR); }
// the default accounts post in English, so they are skipped while the page is Arabic only
function newsAccounts() { const a = store.getExtra('newsAccounts'); return Array.isArray(a) ? a : newsLang() === 'ar' ? [] : NEWS_DEFAULT_ACCOUNTS; }
function newsFeedList() { return [...new Set([...parseFeeds(store.settings.newsFeeds), ...(newsLang() === 'en' ? [] : parseFeeds(store.settings.newsFeedsAr ?? NEWS_DEFAULT_FEEDS_AR))])]; }
// every section is on by default; a section added in a later version is on too, until you switch it off
function newsSectionKeys() {
  const all = Object.keys(NEWS_SECTIONS); const v = store.settings.newsSections;
  if (!Array.isArray(v)) return all;
  const seen = store.settings.newsSectionsSeen || ['football', 'politics'];
  return all.filter(k => v.includes(k) || !seen.includes(k));
}
// sections resolved for the current language: [{ label, queries: [{ q, lang }], feeds }]
function newsSectionList() {
  const langs = newsLang() === 'both' ? ['ar', 'en'] : [newsLang()];
  const obj = (x, key) => typeof x === 'string' ? { [key]: x } : x;
  return newsSectionKeys().map(k => { const sec = NEWS_SECTIONS[k]; return { label: sec.label, boost: sec.boost || 0,
    queries: langs.flatMap(l => sec[l].queries.map(q => ({ ...obj(q, 'q'), lang: l }))),
    feeds: [...(sec.always?.feeds || []).map(f => ({ ...obj(f, 'url'), anyLang: true })), ...langs.flatMap(l => sec[l].feeds.map(f => obj(f, 'url')))] }; });
}
const newsLangOk = (x) => x.anyLang || newsLang() === 'both' || (x.lang || 'en') === newsLang();
const newsLangExact = (x) => newsLang() === 'both' || (x.lang || 'en') === newsLang();
// What you liked most becomes an extra search, so the page drifts toward your taste.
function newsExtraQueries(topics, arabic = false) {
  if (!topics.length) return [];
  const used = new Set(newsWords(topics.join(' ')));
  return Object.entries(newsPrefs().keywords).filter(([w, s]) => s >= 6 && !used.has(w) && isArabic(w) === arabic).sort((a, b) => b[1] - a[1]).slice(0, 2).map(x => x[0]);
}
function newsKey() { return JSON.stringify([newsLang(), newsTopicList(), newsTopicListAr(), newsAccounts().map(a => a.handle), newsFeedList(), newsSectionKeys()]); }

function renderNews() {
  const topics = [...newsTopicListAr(), ...newsTopicList()];
  const lb = $('#news-lang'); lb.textContent = NEWS_LANG_SHORT[newsLang()];
  lb.onclick = () => { const order = ['ar', 'both', 'en']; const next = order[(order.indexOf(newsLang()) + 1) % 3]; store.setSettings({ newsLang: next }); news.tab = 'foryou'; news.shown = 0; toast('لغة الأخبار: ' + NEWS_LANGS[next], 1500); renderNews(); };
  const tabs = $('#news-tabs'); tabs.innerHTML = '';
  const tab = (id, label) => tabs.append(el('button', { class: 'chip' + (news.tab === id ? ' active' : ''), onclick: () => { news.tab = id; news.sub = ''; news.shown = 0; renderNews(); window.scrollTo(0, 0); } }, label));
  const secs = newsSectionKeys().map(k => NEWS_SECTIONS[k].label);
  if (news.tab.startsWith('t:') && ![...topics, ...secs].includes(news.tab.slice(2))) news.tab = 'foryou';
  tab('foryou', '✨ ليك'); tab('weather', '🌤️ الجو'); secs.forEach(t => tab('t:' + t, t)); tab('following', '👥 بتابعهم'); topics.forEach(t => tab('t:' + t, t)); tab('saved', '🔖 المحفوظ');
  $('#news-refresh').onclick = () => newsLoad();
  $('#news-settings').onclick = () => newsInterests();
  const key = newsKey();
  if (news.key !== key) { // first visit (or interests changed): show the last copy at once, then refresh
    const c = store.getExtra('newsCache');
    if (c?.key === key && Array.isArray(c.posts)) { news.posts = c.posts; news.at = c.at; news.key = key; news.seen = new Set(); dedupe(news.posts, news.seen); news.cursors = {}; }
    else { news.posts = []; news.at = 0; news.key = key; }
  }
  newsDraw();
  if (!news.loading && Date.now() - news.at > NEWS_TTL) newsLoad();
}
async function newsLoad(more = false) {
  if (news.loading) return;
  if (more && !Object.keys(news.cursors).length) return;
  news.loading = true;
  const key = newsKey(); const topics = newsTopicList(); const topicsAr = newsTopicListAr();
  if (!more) { news.extra = newsExtraQueries(topics); news.extraAr = newsExtraQueries(topicsAr, true); }
  newsStatus(more ? '' : '⏳ بجيب آخر الأخبار…');
  try {
    const r = await loadNews({ topics, topicsAr: [...topicsAr, ...(news.extraAr || [])], accounts: newsAccounts(), feeds: newsFeedList(), extra: news.extra, sections: newsSectionList(), cursors: more ? news.cursors : null });
    if (key !== newsKey()) return; // interests changed while loading
    const p = newsPrefs(); const hidden = new Set(p.hidden), muted = new Set(p.muted);
    if (!more && !r.posts.length && news.posts.length) { news.errors = r.errors; newsStatus('⚠️ مفيش اتصال بالمصادر دلوقتي — دي آخر نسخة محفوظة.'); return; }
    if (!more) news.seen = new Set();
    const fresh = rankNews(dedupe(r.posts.filter(newsLangOk), news.seen).filter(x => !hidden.has(x.id) && !muted.has(x.authorKey)), { prefs: p, words: newsWords, topicWords: new Set(newsWords([...topics, ...topicsAr].join(' '))), boostWords: new Set(newsSectionKeys().flatMap(k => NEWS_SECTIONS[k].words || [])) });
    if (more) news.posts.push(...fresh); else { news.posts = fresh; news.shown = 0; news.at = Date.now(); }
    news.cursors = r.cursors; news.errors = r.errors;
    store.setExtra('newsCache', { key, at: news.at, posts: news.posts.slice(0, 120) });
    newsStatus(!news.posts.length ? (r.errors.length ? '⚠️ المصادر مش بترد دلوقتي. جرّب 🔄 كمان شوية.' : 'مفيش أخبار للمواضيع دي. جرّب مواضيع تانية من ⚙️') : r.errors.length ? `⚠️ ${r.errors.length} من ${r.asked} مصدر ما ردّش، والباقي ظاهر.` : '');
  } catch (e) { newsStatus('⚠️ ' + errText(e)); }
  finally { news.loading = false; if (currentView === 'news') newsDraw(); }
}
function newsStatus(t) { const s = $('#news-status'); s.textContent = t || ''; s.hidden = !t; }
function newsVisible() {
  const p = newsPrefs();
  if (news.tab === 'saved') return p.saved.slice().reverse();
  const hidden = new Set(p.hidden), muted = new Set(p.muted);
  const all = news.posts.filter(x => !hidden.has(x.id) && !muted.has(x.authorKey));
  if (news.tab === 'following') return all.filter(x => x.following).sort((a, b) => b.at - a.at);
  if (news.tab.startsWith('t:')) return all.filter(x => x.topic === news.tab.slice(2) && (!news.sub || x.tier === news.sub));
  return all.filter(newsLangExact); // "for you" keeps to your language; the global English platforms stay in their section
}
function newsDraw() {
  const box = $('#news-list');
  box.innerHTML = '';
  if (news.tab === 'weather') { $('#news-status').hidden = true; drawWeather(box); return; }
  const list = newsVisible();
  if (news.tab === 'foryou') box.append(weatherStrip());
  const sec = news.tab.startsWith('t:') ? Object.values(NEWS_SECTIONS).find(x => x.label === news.tab.slice(2) && x.always) : null;
  if (sec) { // a section with levels: all / global / regional / local
    const row = el('div', { class: 'chips news-sub' });
    [['', 'الكل'], ...Object.entries(NEWS_TIERS)].forEach(([k, v]) => row.append(el('button', { class: 'chip' + ((news.sub || '') === k ? ' active' : ''), onclick: () => { news.sub = k; news.shown = 0; newsDraw(); } }, v)));
    box.append(row);
  }
  if (!list.length) {
    if (news.loading) for (let i = 0; i < 4; i++) box.append(el('div', { class: 'news-post skeleton' }, [el('div', { class: 'news-av' }), el('div', { class: 'grow' }, [el('i'), el('i'), el('i')])]));
    else box.append(el('div', { class: 'empty', text: news.tab === 'saved' ? 'لسه محفظتش حاجة. دوس 🔖 على أي خبر.' : news.tab === 'following' ? 'مفيش بوستات من الحسابات اللي بتابعها. ضيف حسابات من ⚙️' : 'مفيش أخبار هنا دلوقتي.' }));
    return;
  }
  news.shown = Math.max(news.shown, 25);
  const p = newsPrefs();
  list.slice(0, news.shown).forEach(x => box.append(newsCard(x, p)));
  const canMore = news.tab !== 'saved' && Object.keys(news.cursors).length > 0;
  if (news.shown < list.length || canMore) box.append(el('button', { class: 'news-tail btn', onclick: newsMore }, news.loading ? '⏳ بحمّل أكتر…' : 'اعرض أكتر'));
  else if (news.tab !== 'saved') box.append(el('div', { class: 'news-tail muted small', text: '✓ وصلت لآخر الأخبار' }));
}
// more posts: first the ones already loaded, then the next page of every source
function newsMore() {
  if (news.shown < newsVisible().length) { news.shown += 25; const y = window.scrollY; newsDraw(); window.scrollTo(0, y); }
  else if (!news.loading && news.tab !== 'saved') newsLoad(true);
}
window.addEventListener('scroll', () => { // only a real scroll asks for more, so a short list never loops
  if (currentView === 'news' && !news.loading && window.innerHeight + window.scrollY > document.documentElement.scrollHeight - 700) newsMore();
}, { passive: true });
function newsCard(x, p = newsPrefs()) {
  const liked = p.liked.includes(x.id); const saved = p.saved.some(s => s.id === x.id);
  const open = (url) => { newsBump(x, 0.5, 0.3); window.open(url, '_blank', 'noopener'); };
  const ar = (x.lang || (isArabic(x.text) ? 'ar' : 'en')) === 'ar';
  const ph = () => el('div', { class: 'news-av ph', text: SRC_ICON[x.src] || '📰' });
  const av = x.avatar ? el('img', { class: 'news-av', src: x.avatar, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : ph();
  if (x.avatar) av.addEventListener('error', () => av.replaceWith(ph()), { once: true });
  const body = el('div', { class: 'grow news-body' });
  body.append(el('div', { class: 'news-head' }, [
    el('b', { text: x.author, dir: 'auto' }),
    x.handle ? el('span', { class: 'muted', dir: 'ltr', text: (x.src === 'bsky' ? '@' : '') + x.handle }) : null,
    el('span', { class: 'muted', text: '· ' + timeAgo(x.at) }),
    x.tier ? el('span', { class: 'news-tier', text: NEWS_TIERS[x.tier] || '' }) : null,
    el('span', { class: 'news-src', title: NEWS_SOURCES[x.src], text: SRC_ICON[x.src] || '' }),
  ]));
  if (x.text) body.append(el('div', { class: 'news-text', dir: 'auto', text: x.text }));
  if (x.image) body.append(el('img', { class: 'news-img', src: x.image, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer', onclick: () => open(x.url) }));
  if (x.link) {
    const title = x.link.title && x.link.title !== x.text ? x.link.title : '';
    body.append(el('div', { class: 'news-link', onclick: () => open(x.link.url) }, [
      x.link.thumb ? el('img', { src: x.link.thumb, alt: '', loading: 'lazy', referrerpolicy: 'no-referrer' }) : null,
      el('div', { class: 'news-link-txt', dir: 'auto' }, [title ? el('b', { text: title }) : null, x.link.desc ? el('span', { text: x.link.desc }) : null, el('small', { class: 'muted', text: '🔗 ' + x.link.host })]),
    ]));
  }
  const wrap = el('article', { class: 'news-post' + (ar ? ' rtl' : ''), 'data-id': x.id }, [av, body]);
  const likeBtn = el('button', { title: 'عجبني', class: liked ? 'on' : '', onclick: () => {
    const q = newsPrefs(); const was = q.liked.includes(x.id);
    q.liked = was ? q.liked.filter(i => i !== x.id) : [...q.liked, x.id]; saveNewsPrefs(q); newsBump(x, was ? -3 : 3, was ? -2 : 2);
    likeBtn.classList.toggle('on', !was); likeBtn.firstChild.textContent = !was ? '❤️' : '🤍'; if (!was) toast('هيجيلك أكتر من النوع ده', 1500);
  } }, [el('span', { text: liked ? '❤️' : '🤍' }), x.likes ? el('small', { text: fmtCount(x.likes) }) : null]);
  const saveBtn = el('button', { title: 'احفظ', class: saved ? 'on' : '', onclick: () => {
    const q = newsPrefs(); const was = q.saved.some(s => s.id === x.id);
    q.saved = was ? q.saved.filter(s => s.id !== x.id) : [...q.saved, x]; saveNewsPrefs(q); if (!was) newsBump(x, 1, 1);
    saveBtn.classList.toggle('on', !was); toast(was ? 'اتشال من المحفوظ' : '🔖 اتحفظ', 1200); if (was && news.tab === 'saved') newsDraw();
  } }, '🔖');
  body.append(el('div', { class: 'news-actions' }, [
    el('button', { class: 'talk', title: 'ناقش الخبر مع المدرّب', onclick: () => { newsBump(x, 1, 0.5); startSession(newsScenario(x)); } }, [el('span', { text: '💬' }), el('small', { text: 'ناقش' })]),
    el('button', { title: 'ترجمة وكلمات', onclick: () => newsExplain(x) }, [el('span', { text: '🌐' }), el('small', { text: ar ? 'بالإنجليزي' : 'اشرح' })]),
    speech.canSpeak() ? el('button', { title: 'اسمع', onclick: () => { if (ar && !speech.canSpeakArabic()) { toast('مفيش صوت عربي في المتصفح ده. فعّل المحرك السحابي من الإعدادات.', 3000); return; } speech.stopSpeaking(); speech.speak(x.text, ar ? { lang: 'ar', rate: 1 } : { rate: store.settings.ttsRate }).catch(() => {}); } }, '🔊') : null,
    likeBtn, saveBtn,
    el('button', { title: 'مش مهتم', onclick: () => newsHide(x, wrap) }, '🚫'),
    el('button', { title: 'افتح المصدر', onclick: () => open(x.url) }, '↗'),
  ]));
  return wrap;
}
const fmtCount = (n) => n >= 1000 ? (n / 1000).toFixed(n >= 10000 ? 0 : 1).replace(/\.0$/, '') + 'k' : String(n);
function newsHide(x, node) {
  const hide = (mute) => {
    const q = newsPrefs(); if (!q.hidden.includes(x.id)) q.hidden.push(x.id);
    if (mute && !q.muted.includes(x.authorKey)) q.muted.push(x.authorKey);
    saveNewsPrefs(q); newsBump(x, mute ? -5 : -1.5, -1);
    if (mute) newsDraw(); else node.remove();
    toast(mute ? `مش هتشوف ${x.author} تاني` : 'تمام، هيقل النوع ده', 1800);
  };
  modal({ title: 'مش مهتم', body: 'تحب تخفي الخبر ده بس، ولا تكتم المصدر كله؟', actions: [{ label: 'إلغاء' }, { label: `اكتم ${x.author}`.slice(0, 28), danger: true, onClick: () => hide(true) }, { label: 'اخفي الخبر', primary: true, onClick: () => hide(false) }] });
}
// ---- weather: a strip on top of "for you" + its own tab ----
const wx = { key: '', data: null, loading: false, error: '' };
function wxPlace() { const p = store.getExtra('newsWeather'); return p && typeof p.lat === 'number' ? p : null; }
// keep wx in step with the chosen place: cached reading first, then a fresh one when it is older than 30 minutes
function wxSync() {
  const p = wxPlace(); if (!p) return;
  const key = `${p.lat},${p.lon}`;
  if (wx.key !== key) { const c = store.getExtra('newsWeatherCache'); wx.key = key; wx.data = c?.key === key ? c.data : null; wx.error = ''; }
  if (!wx.loading && !wx.error && (!wx.data || Date.now() - wx.data.at > 30 * 60000)) wxLoad();
}
async function wxLoad() {
  const p = wxPlace(); if (!p || wx.loading) return;
  const key = `${p.lat},${p.lon}`;
  wx.loading = true; wx.error = '';
  try { const d = await getWeather(p.lat, p.lon); if (wx.key === key) { wx.data = d; store.setExtra('newsWeatherCache', { key, data: d }); } }
  catch (e) { wx.error = /429|limit/i.test(String(e.message)) ? 'خدمة الطقس مشغولة دلوقتي، جرّب كمان شوية.' : errText(e); }
  finally { wx.loading = false; if (currentView === 'news' && (news.tab === 'weather' || news.tab === 'foryou')) newsDraw(); }
}
function weatherStrip() {
  const p = wxPlace();
  const go = () => { news.tab = 'weather'; renderNews(); window.scrollTo(0, 0); };
  if (!p) return el('div', { class: 'wx-strip', onclick: go }, [el('span', { text: '🌤️' }), el('span', { class: 'grow', text: 'اختار مدينتك عشان تشوف حالة الجو' }), el('span', { text: '←' })]);
  wxSync();
  if (!wx.data) return el('div', { class: 'wx-strip', onclick: go }, [el('span', { text: '🌤️' }), el('span', { class: 'grow', text: wx.error || `${p.name}: بجيب حالة الجو…` })]);
  const n = wx.data.now, i = weatherInfo(n.code, n.day), t = wx.data.days[0] || {};
  return el('div', { class: 'wx-strip', onclick: go }, [el('span', { class: 'ic', text: i.icon }), el('b', { text: `${n.temp}°` }), el('span', { class: 'grow', text: `${p.name} · ${i.ar}` }), el('span', { class: 'muted', dir: 'ltr', text: t.max != null ? `${t.max}° / ${t.min}°` : '' }), el('span', { text: '←' })]);
}
function wxHour(t) { const h = Number(String(t).slice(11, 13)); return `${h % 12 || 12} ${h < 12 ? 'ص' : 'م'}`; }
function wxDay(d, i) { return i === 0 ? 'النهارده' : i === 1 ? 'بكرة' : new Date(d + 'T12:00:00').toLocaleDateString('ar-EG', { weekday: 'long' }); }
function drawWeather(box) {
  const p = wxPlace();
  if (!p) { box.append(el('div', { class: 'wx-wrap' }, [el('div', { class: 'card' }, [el('div', { class: 'eyebrow', text: '🌤️ حالة الجو' }), el('p', { text: 'اختار مدينتك مرة واحدة، وهتلاقي حالة الجو هنا وفوق أخبارك.' }), wxPicker()])])); return; }
  wxSync();
  const wrap = el('div', { class: 'wx-wrap' }); box.append(wrap);
  const head = el('div', { class: 'row between', style: 'align-items:center' }, [el('b', { style: 'font-size:18px', text: '📍 ' + p.name }), el('div', { class: 'row gap' }, [el('button', { class: 'btn small', onclick: () => { wxLoad(); newsDraw(); } }, '🔄'), el('button', { class: 'btn small', onclick: () => modal({ title: 'غيّر المدينة', body: wxPicker(true), actions: [{ label: 'إلغاء' }] }) }, 'غيّر المدينة')])]);
  if (!wx.data) { wrap.append(el('div', { class: 'card' }, [head, el('p', { class: 'muted', text: wx.error ? '⚠️ ' + wx.error : '⏳ بجيب حالة الجو…' })])); return; }
  const n = wx.data.now, i = weatherInfo(n.code, n.day), today = wx.data.days[0] || {};
  wrap.append(el('div', { class: 'card wx-now' }, [head,
    el('div', { class: 'wx-big' }, [el('span', { class: 'ic', text: i.icon }), el('span', { class: 't', dir: 'ltr', text: `${n.temp}°` }), el('div', { class: 'grow' }, [el('b', { text: i.ar }), el('div', { class: 'muted small', dir: 'ltr', style: 'text-align:right', text: i.en })])]),
    el('div', { class: 'wx-facts' }, [wxFact('الإحساس', `${n.feels}°`), wxFact('العظمى / الصغرى', today.max != null ? `${today.max}° / ${today.min}°` : '—'), wxFact('الرطوبة', `${n.humidity}%`), wxFact('الرياح', `${n.wind} كم/س`), wxFact('احتمال المطر', today.rain != null ? `${today.rain}%` : '—')]),
    wx.error ? el('p', { class: 'muted small', text: '⚠️ ' + wx.error + ' (دي آخر قراءة محفوظة)' }) : null,
    el('button', { class: 'btn primary', style: 'margin-top:10px', onclick: () => startSession(weatherScenario(p, wx.data)) }, '💬 اتكلم عن الجو بالإنجليزي'),
  ]));
  wrap.append(el('div', { class: 'card' }, [el('div', { class: 'eyebrow', text: 'الساعات الجاية' }), el('div', { class: 'wx-hours', dir: 'rtl' }, wx.data.hours.filter((_, k) => k % 2 === 0).slice(0, 12).map(h => el('div', { class: 'wx-hour' }, [el('small', { text: wxHour(h.time) }), el('span', { class: 'ic', text: weatherInfo(h.code, (() => { const x = Number(String(h.time).slice(11, 13)); return x >= 6 && x < 18; })()).icon }), el('b', { dir: 'ltr', text: `${h.temp}°` }), el('small', { class: 'muted', text: h.rain ? `💧${h.rain}%` : ' ' })])))]));
  wrap.append(el('div', { class: 'card' }, [el('div', { class: 'eyebrow', text: 'الأيام الجاية' }), ...wx.data.days.map((d, k) => { const w = weatherInfo(d.code); return el('div', { class: 'wx-day' }, [el('span', { class: 'd', text: wxDay(d.date, k) }), el('span', { class: 'ic', text: w.icon }), el('span', { class: 'grow muted small', text: w.ar + (d.rain ? ` · 💧${d.rain}%` : '') }), el('b', { dir: 'ltr', text: `${d.max}° / ${d.min}°` })]); })]));
  wrap.append(el('p', { class: 'muted small center', text: 'البيانات من Open-Meteo · بتتحدث كل نص ساعة' }));
}
const wxFact = (k, v) => el('div', {}, [el('small', { class: 'muted', text: k }), el('b', { dir: 'ltr', text: v })]);
function wxPicker(inModal = false, onPick = null) {
  const q = el('input', { class: 'input grow', placeholder: 'اسم المدينة: القاهرة، الرياض، Dubai…' });
  const out = el('div', { class: 'news-results' });
  const pick = (c) => { store.setExtra('newsWeather', { name: c.name, lat: Math.round(c.lat * 100) / 100, lon: Math.round(c.lon * 100) / 100 }); wx.key = ''; if (inModal) $('#modal').hidden = true; if (onPick) onPick(); else newsDraw(); };
  const find = async () => {
    const term = q.value.trim(); if (!term) return; out.textContent = '⏳';
    try { const found = await findCity(term); out.innerHTML = ''; if (!found.length) out.textContent = 'مفيش مدينة بالاسم ده.'; found.forEach(c => out.append(el('button', { class: 'btn', style: 'text-align:start', onclick: () => pick(c) }, `${c.name}${c.where ? ' — ' + c.where : ''}`))); }
    catch (e) { out.textContent = '⚠️ ' + errText(e); }
  };
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter') find(); });
  const here = el('button', { class: 'btn', onclick: () => {
    if (!navigator.geolocation) { toast('المتصفح ده مش بيدعم تحديد الموقع'); return; }
    here.textContent = '⏳ بحدد موقعك…';
    navigator.geolocation.getCurrentPosition((pos) => pick({ name: 'موقعي', lat: pos.coords.latitude, lon: pos.coords.longitude }), () => { here.textContent = '📍 استخدم موقعي'; toast('مقدرتش أوصل للموقع. اكتب اسم المدينة.', 3000); }, { timeout: 10000, maximumAge: 600000 });
  } }, '📍 استخدم موقعي');
  return el('div', { class: 'news-form' }, [el('div', { class: 'row gap' }, [q, el('button', { class: 'btn', onclick: find }, '🔍')]), out, here]);
}
function weatherScenario(p, d) {
  const n = d.now, i = weatherInfo(n.code, n.day), t = d.days[0] || {}, m = d.days[1];
  const facts = `now ${n.temp}°C (feels like ${n.feels}°C), ${i.en.toLowerCase()}, humidity ${n.humidity}%, wind ${n.wind} km/h; today's high ${t.max}°C and low ${t.min}°C, chance of rain ${t.rain ?? 0}%` + (m ? `; tomorrow: ${weatherInfo(m.code).en.toLowerCase()}, ${m.max}°C / ${m.min}°C` : '');
  return { id: 'weather', emoji: '🌤️', title: 'Small talk: the weather today', ar: 'دردشة عن الجو', level: store.settings.level, kind: 'news',
    role: 'a friendly colleague making small talk before a meeting', learnerRole: 'yourself',
    description: `Small talk about the weather and plans for the day. REAL WEATHER where the learner is: ${facts}. Open with a natural remark about today's weather, ask what it is like outside, what they will wear or do, and about tomorrow. Teach natural weather phrases when they fit (for example "it's boiling", "a bit chilly", "it looks like rain", "it's pouring").` };
}
function newsScenario(x) {
  const short = normSpace(x.link?.title || x.text).slice(0, 60);
  const post = normSpace(`${x.text}${x.link?.title && x.link.title !== x.text ? ' — ' + x.link.title : ''}${x.link?.desc ? ' — ' + x.link.desc : ''}`).slice(0, 900);
  if (isArabic(x.text)) return { id: 'news', emoji: '📰', title: 'News: an Arabic story, told in English', ar: 'احكي الخبر بالإنجليزي', level: store.settings.level, kind: 'news',
    role: 'a friendly colleague who does not read Arabic and wants to hear about this news', learnerRole: 'yourself',
    description: `The learner has just read a news post in Arabic and practises telling it in English. You speak ONLY English. Start by saying you heard there is news about the topic (name the topic in English in one short sentence) and ask the learner to tell you what happened. Then ask follow-up questions: why it matters, what they think, how it affects their work. When the learner lacks an English word for something in the post, give it. Do not invent facts beyond the post. THE POST (Arabic, by ${x.author}): "${post}"` };
  return { id: 'news', emoji: '📰', title: `News: ${short}`, ar: 'ناقش الخبر', level: store.settings.level, kind: 'news',
    role: 'a friendly colleague who has read the same news post', learnerRole: 'yourself',
    description: `A conversation about one news post. Start by saying in one simple sentence what the post is about, then ask the learner what they think. Later ask how it relates to their work, and whether they agree. Explain any hard word from the post in simple English when it helps. Do not invent facts beyond the post. THE POST (by ${x.author}): "${post}"` };
}
// Arabic translation + the same idea in easier English + words worth saving
async function newsExplain(x) {
  if (!providerReady()) { toast('اضبط مزوّد الذكاء الاصطناعي من الإعدادات الأول', 3000); return; }
  const text = normSpace(`${x.text}${x.link?.title && x.link.title !== x.text ? '. ' + x.link.title : ''}${x.link?.desc ? '. ' + x.link.desc : ''}`).slice(0, 900);
  const arPost = isArabic(text);
  const body = el('div', {}, [el('p', { class: 'muted small', dir: 'auto', style: 'text-align:start', text }), el('p', { class: 'muted', text: '⏳ بشرح…' })]);
  modal({ title: arPost ? 'الخبر بالإنجليزي' : 'شرح الخبر', body });
  try {
    const lv = LEVELS[store.settings.level] || LEVELS.intermediate;
    const data = extractJSON(await ask({ system: arPost ? `You help an Arabic-speaking English learner (level: ${lv.en}) learn how to talk about an Arabic news post in English. Reply ONLY with JSON: {"ar": "<a natural English version of the post, as a journalist would write it>", "simple": "<how the learner could tell this news to a colleague in 1-2 short, easy English sentences>", "words": [{"word": "<useful English word or phrase needed to talk about this news>", "meaning": "<its Arabic meaning, using the wording of the post>", "example": "<short English example sentence>"}]} with 2 to 4 words that are worth learning at this level.` : `You help an Arabic-speaking English learner (level: ${lv.en}) read a news post. Reply ONLY with JSON: {"ar": "<natural Arabic translation (Egyptian is fine)>", "simple": "<the same idea in 1-2 short, easy English sentences>", "words": [{"word": "<useful word or phrase from the post, base form>", "meaning": "<Arabic meaning>", "example": "<short English example sentence>"}]} with 2 to 4 words that are worth learning at this level.`, messages: [{ role: 'user', content: text }] }));
    if (!data?.ar) throw new Error('رد غير متوقع من الموديل');
    newsBump(x, 0.5, 0.3);
    body.lastChild.remove();
    body.append(el('p', { dir: 'auto', style: 'text-align:start', text: data.ar }));
    if (data.simple) body.append(el('div', { class: 'eyebrow', text: arPost ? '🗣️ قولها كده لزميلك' : '🪶 بإنجليزي أبسط' }), el('p', { dir: 'ltr', style: 'text-align:left', text: String(data.simple) }));
    const words = (Array.isArray(data.words) ? data.words : []).filter(w => w?.word && w?.meaning).slice(0, 4);
    if (words.length) {
      body.append(el('div', { class: 'eyebrow', text: '🧠 كلمات تستاهل (دوس عشان تحفظها)' }));
      const chips = el('div', { class: 'vocab-chips' });
      words.forEach(w => { const c = el('span', { class: 'vchip', onclick: () => { store.addVocab([{ word: String(w.word), meaning: String(w.meaning), example: String(w.example || '') }]); c.classList.add('saved'); updateDueBadge(); toast('اتحفظت في بنك الكلمات', 1200); } }, `${w.word} · ${w.meaning}`); chips.append(c); });
      body.append(chips);
    }
  } catch (e) { body.lastChild.textContent = '⚠️ ' + errText(e); }
}
// ⚙️ interests: topics, accounts to follow, optional RSS feeds
function newsInterests() {
  let accounts = newsAccounts().slice(); const accounts0 = JSON.stringify(accounts);
  let lang = newsLang();
  const langBox = el('div', { class: 'chips', style: 'margin:0;padding:0' });
  const drawLang = () => { langBox.innerHTML = ''; Object.entries(NEWS_LANGS).forEach(([k, v]) => langBox.append(el('button', { class: 'chip' + (lang === k ? ' active' : ''), onclick: () => { lang = k; drawLang(); } }, v))); };
  drawLang();
  let secs = newsSectionKeys();
  const secBox = el('div', { class: 'chips', style: 'margin:0;padding:0' });
  const drawSecs = () => { secBox.innerHTML = ''; Object.entries(NEWS_SECTIONS).forEach(([k, v]) => secBox.append(el('button', { class: 'chip' + (secs.includes(k) ? ' active' : ''), onclick: () => { secs = secs.includes(k) ? secs.filter(z => z !== k) : [...secs, k]; drawSecs(); } }, v.label))); };
  drawSecs();
  const topicsAr = el('input', { class: 'input', dir: 'rtl', value: store.settings.newsTopicsAr ?? NEWS_DEFAULT_TOPICS_AR, placeholder: NEWS_DEFAULT_TOPICS_AR });
  const feedsAr = el('textarea', { class: 'input', dir: 'ltr', rows: '3', placeholder: 'https://aitnews.com/feed/' }); feedsAr.value = store.settings.newsFeedsAr ?? NEWS_DEFAULT_FEEDS_AR;
  const topics = el('input', { class: 'input', dir: 'ltr', value: store.settings.newsTopics ?? NEWS_DEFAULT_TOPICS, placeholder: NEWS_DEFAULT_TOPICS });
  const feeds = el('textarea', { class: 'input', dir: 'ltr', rows: '2', placeholder: 'https://example.com/feed/' }); feeds.value = store.settings.newsFeeds || '';
  const accBox = el('div', { class: 'news-accounts' });
  const drawAcc = () => { accBox.innerHTML = ''; accounts.forEach(a => accBox.append(el('span', { class: 'chip', dir: 'ltr' }, [a.name || a.handle, el('b', { class: 'x', onclick: () => { accounts = accounts.filter(z => z.handle !== a.handle); drawAcc(); } }, ' ✕')]))); if (!accounts.length) accBox.append(el('span', { class: 'muted small', text: 'مش متابع حد.' })); };
  drawAcc();
  const q = el('input', { class: 'input grow', dir: 'ltr', placeholder: 'اسم حساب: openai, lenny, reuters…' });
  const results = el('div', { class: 'news-results' });
  const find = async () => {
    const term = q.value.trim(); if (!term) return;
    results.textContent = '⏳';
    try {
      const found = await bskyFindAccounts(term); results.innerHTML = '';
      if (!found.length) results.textContent = 'مفيش نتايج.';
      found.forEach(a => results.append(el('div', { class: 'news-result' }, [a.avatar ? el('img', { class: 'news-av', src: a.avatar, alt: '', referrerpolicy: 'no-referrer' }) : el('div', { class: 'news-av ph', text: '🦋' }), el('div', { class: 'grow', dir: 'ltr', style: 'text-align:left;min-width:0' }, [el('b', { text: a.name }), el('div', { class: 'muted small', text: '@' + a.handle })]), el('button', { class: 'btn small', onclick: (e) => { if (!accounts.some(z => z.handle === a.handle)) accounts.push({ handle: a.handle, name: a.name }); drawAcc(); e.target.textContent = '✓'; } }, accounts.some(z => z.handle === a.handle) ? '✓' : 'تابع')])));
    } catch (e) { results.textContent = '⚠️ ' + errText(e); }
  };
  q.addEventListener('keydown', (e) => { if (e.key === 'Enter') find(); });
  const body = el('div', { class: 'news-form' }, [
    el('label', { class: 'eyebrow', text: 'لغة الأخبار' }), langBox,
    el('label', { class: 'eyebrow', text: 'أقسام جاهزة' }), secBox,
    el('label', { class: 'eyebrow', text: 'مواضيعك بالعربي (بينهم فاصلة)' }), topicsAr,
    el('label', { class: 'eyebrow', text: '📡 مواقع عربية بتابعها (رابط RSS في كل سطر)' }), feedsAr,
    el('div', { class: 'news-accounts' }, [el('span', { class: 'muted small', text: 'ضيف بضغطة:' }), ...NEWS_FEED_SUGGESTIONS_AR.map(f => el('button', { class: 'chip', onclick: (e) => { if (!feedsAr.value.includes(f.url)) feedsAr.value = (feedsAr.value.trim() + '\n' + f.url).trim(); e.target.classList.add('active'); } }, '+ ' + f.name))]),
    el('label', { class: 'eyebrow', text: 'مواضيعك بالإنجليزي (بينهم فاصلة)' }), topics,
    el('label', { class: 'eyebrow', text: '👥 حسابات بتابعها (على Bluesky)' }), accBox,
    el('div', { class: 'row gap' }, [q, el('button', { class: 'btn', onclick: find }, '🔍')]), results,
    el('label', { class: 'eyebrow', text: '📡 روابط RSS لمواقع تانية (اختياري، رابط في كل سطر)' }), feeds,
    el('p', { class: 'muted small', text: 'عايز فريق معيّن؟ اكتب اسمه في المواضيع (مثلاً: الأهلي، ليفربول). المصادر: بحث الأخبار العربية بالموضوع، مواقع RSS، Bluesky (شبه تويتر ومفتوح)، Hacker News، و DEV. تويتر (X) وفيسبوك مش مدعومين: X بياخد فلوس على القراءة ومحتاج سيرفر، وفيسبوك مالوش طريقة رسمية لقراءة الفيد.' }),
  ]);
  modal({ title: '⚙️ اهتماماتي', body, actions: [
    { label: 'مسح التفضيلات', danger: true, onClick: () => { const p = newsPrefs(); store.setExtra('newsPrefs', { saved: p.saved }); toast('اتمسح اللي الصفحة اتعلمته (المحفوظ فضل)'); newsLoad(); } },
    { label: 'إلغاء' },
    { label: 'حفظ وتحديث', primary: true, onClick: () => { store.setSettings({ newsLang: lang, newsSections: secs, newsSectionsSeen: Object.keys(NEWS_SECTIONS), newsTopics: topics.value, newsFeeds: feeds.value, newsTopicsAr: topicsAr.value, newsFeedsAr: feedsAr.value }); if (JSON.stringify(accounts) !== accounts0) store.setExtra('newsAccounts', accounts); news.tab = 'foryou'; renderNews(); } },
  ] });
}

// ---------- shorts: one persistent YouTube player + swipe + local preference engine ----------
// YouTube's API has no "recommended for me" endpoint, so preferences live on-device:
// topics (settings) + ❤️ / 🚫 + watch time → channel & keyword scores → blended searches.
const STOP_WORDS = new Set('the a an and or of to in on for with your you this that is are be how what why when from at by it its as can do we our not all more learn learning english video videos shorts short tips tip day one new best top vs about into these those will just have make like really every ever should could would than then there their them they which while most much many some such very only also part episode full know need want stop using used speak speaking lesson lessons'.split(' '));
function titleWords(t) { return [...new Set(String(t).toLowerCase().replace(/[^a-z0-9\s]/g, ' ').split(/\s+/).filter(w => w.length >= 4 && !STOP_WORDS.has(w)))]; }
function ytPrefs() { const p = store.getExtra('ytPrefs') || {}; return { channels: p.channels || {}, keywords: p.keywords || {}, liked: p.liked || [], blocked: p.blocked || [], watched: p.watched || {} }; }
function savePrefs(p) {
  // keep the store small: top 60 keywords, 60 channels, 300 watched
  p.keywords = Object.fromEntries(Object.entries(p.keywords).sort((a, b) => b[1] - a[1]).slice(0, 60));
  p.channels = Object.fromEntries(Object.entries(p.channels).sort((a, b) => Math.abs(b[1].score) - Math.abs(a[1].score)).slice(0, 60));
  p.watched = Object.fromEntries(Object.entries(p.watched).sort((a, b) => b[1] - a[1]).slice(0, 300));
  p.liked = p.liked.slice(-100);
  store.setExtra('ytPrefs', p);
}
function bumpPrefs(v, chDelta, kwDelta) {
  const p = ytPrefs();
  if (v.channelId) { const c = p.channels[v.channelId] || { title: v.channel, score: 0 }; c.title = v.channel || c.title; c.score = Math.round((c.score + chDelta) * 10) / 10; p.channels[v.channelId] = c; }
  if (kwDelta) titleWords(v.title).forEach(w => { p.keywords[w] = Math.round(((p.keywords[w] || 0) + kwDelta) * 10) / 10; });
  savePrefs(p);
}
function scoreVideo(v, p) {
  let s = (p.channels[v.channelId]?.score || 0) + titleWords(v.title).reduce((a, w) => a + (p.keywords[w] || 0), 0) * 0.5;
  if (v.src === 'channel') s += 1; // comes from a channel you liked
  return s + Math.random() * 1.5; // a little variety every time
}
async function ytSearch(params, token) {
  const u = new URL('https://www.googleapis.com/youtube/v3/search');
  Object.entries({ part: 'snippet', type: 'video', videoDuration: 'short', videoEmbeddable: 'true', maxResults: '15', relevanceLanguage: 'en', safeSearch: 'strict', key: store.settings.ytKey, ...params }).forEach(([k, v]) => { if (v) u.searchParams.set(k, v); });
  if (token) u.searchParams.set('pageToken', token);
  const res = await fetch(u);
  if (!res.ok) throw new Error(`YouTube ${res.status}: ${(await res.text()).slice(0, 160)}`);
  const data = await res.json();
  return { next: data.nextPageToken || '', items: (data.items || []).filter(x => x.id?.videoId).map(x => ({ id: x.id.videoId, title: (x.snippet?.title || '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"'), channel: x.snippet?.channelTitle || '', channelId: x.snippet?.channelId || '', thumb: x.snippet?.thumbnails?.high?.url || x.snippet?.thumbnails?.medium?.url || '' })) };
}
// Which searches make up "my recommendations" today
function recQueries() {
  const p = ytPrefs();
  const topics = (store.settings.ytTopics || '').split(',').map(t => t.trim()).filter(Boolean);
  const day = Math.floor(Date.now() / 86400000);
  const qs = [];
  if (topics.length) { qs.push({ q: topics[day % topics.length] + ' #shorts', src: 'topic' }); if (topics.length > 1) qs.push({ q: topics[(day + 1) % topics.length] + ' #shorts', src: 'topic' }); }
  else qs.push({ q: 'learn english #shorts', src: 'topic' }, { q: 'business english phrases #shorts', src: 'topic' });
  const kws = Object.entries(p.keywords).filter(([, s]) => s >= 2).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([w]) => w);
  if (kws.length) qs.push({ q: kws.slice(0, 2).join(' ') + ' english #shorts', src: 'keyword' });
  const chans = Object.entries(p.channels).filter(([id, c]) => c.score >= 3 && !p.blocked.includes(id)).sort((a, b) => b[1].score - a[1].score).slice(0, 2);
  chans.forEach(([id]) => qs.push({ channelId: id, q: '#shorts', src: 'channel', order: 'date' }));
  return qs.slice(0, 5);
}
let shorts = { mode: 'recs', q: '', items: [], i: -1, player: null, ready: false, started: false, loadingMore: false, queries: [], tokens: {}, token: 0, tick: null, maxSeen: 0 };
function renderShorts() {
  const box = $('#feed'); box.innerHTML = ''; box.classList.add('shorts-mode');
  const s = store.settings;
  const q = $('#feed-query');
  $('#feed-recs').classList.toggle('active', shorts.mode === 'recs');
  $('#feed-recs').onclick = () => { shorts.mode = 'recs'; q.value = ''; shorts.items = []; renderShorts(); };
  $('#feed-search').onclick = () => { if (q.value.trim()) { shorts.mode = 'search'; shorts.items = []; renderShorts(); } };
  q.onkeydown = (e) => { if (e.key === 'Enter') $('#feed-search').onclick(); };
  if (!s.ytKey) {
    box.append(el('div', { class: 'fcard info' }, [el('div', { class: 'title', text: 'YouTube Shorts' }),
      el('p', { text: 'عشان الفيد يجيب فيديوهات قصيرة على ذوقك، محتاج مفتاح YouTube Data API (مجاني):' }),
      el('ol', { style: 'padding-inline-start:18px;font-size:14px' }, ['افتح console.cloud.google.com وأنشئ مشروع.', 'من APIs & Services فعّل "YouTube Data API v3".', 'من Credentials اعمل API key وانسخه.', 'الصقه في الإعدادات → الفيد، واكتب مواضيعك.'].map(t => el('li', { text: t }))),
      el('button', { class: 'btn primary', onclick: () => showView('settings') }, 'الإعدادات')]));
    return;
  }
  if (shorts.items.length) return mountShorts();
  loadShortsQueue();
}
async function loadShortsQueue() {
  const box = $('#feed'); box.innerHTML = '';
  box.append(el('div', { class: 'fcard info' }, [el('div', { class: 'title', text: '…' }), el('p', { text: shorts.mode === 'recs' ? 'بيجهّز ترشيحاتك…' : 'بيدوّر…' })]));
  const token = ++shorts.token;
  try {
    const p = ytPrefs();
    shorts.queries = shorts.mode === 'search' ? [{ q: $('#feed-query').value.trim() + ' #shorts', src: 'search' }] : recQueries();
    shorts.tokens = {};
    const cacheKey = JSON.stringify([store.settings.ytTopics || '', Math.floor(Date.now() / 86400000)]);
    const cache = store.getExtra('ytRecs');
    let items;
    if (shorts.mode === 'recs' && cache && cache.key === cacheKey && Date.now() - cache.at < 3 * 3600e3 && cache.items?.length) { items = cache.items; shorts.tokens = cache.tokens || {}; }
    else {
      const results = await Promise.allSettled(shorts.queries.map(x => ytSearch({ q: x.q, channelId: x.channelId, order: x.order }).then(r => ({ ...r, src: x.src, q: x.q }))));
      if (token !== shorts.token) return;
      const ok = results.filter(r => r.status === 'fulfilled').map(r => r.value);
      if (!ok.length) throw results[0].reason || new Error('empty');
      items = []; ok.forEach(r => { shorts.tokens[r.q + (r.src || '')] = r.next; r.items.forEach(v => items.push({ ...v, src: r.src })); });
      if (shorts.mode === 'recs') store.setExtra('ytRecs', { key: cacheKey, at: Date.now(), items, tokens: shorts.tokens });
    }
    shorts.items = rankShorts(items, p);
    shorts.i = -1; shorts.maxSeen = 0; shorts.extraTried = false;
    if (!shorts.items.length) { box.innerHTML = ''; box.append(el('div', { class: 'fcard info' }, [el('p', { text: 'مفيش فيديوهات جديدة دلوقتي. غيّر المواضيع من الإعدادات أو ابحث عن حاجة.' })])); return; }
    mountShorts();
  } catch (e) { if (token !== shorts.token) return; box.innerHTML = ''; box.append(el('div', { class: 'fcard info' }, [el('div', { class: 'title', text: '⚠️' }), el('p', { text: errText(e) }), el('button', { class: 'btn', onclick: () => loadShortsQueue() }, 'حاول تاني')])); }
}
function rankShorts(items, p) {
  const seen = new Set(); const out = [];
  const recent = Date.now() - 14 * 86400e3;
  for (const v of items) { if (seen.has(v.id) || p.blocked.includes(v.channelId) || (p.watched[v.id] || 0) > recent) continue; seen.add(v.id); out.push({ ...v, score: scoreVideo(v, p) }); }
  out.sort((a, b) => b.score - a.score);
  // don't let one channel take over: at most 2 in a row
  const spread = []; let run = 0;
  while (out.length) { let k = 0; if (spread.length && run >= 2) { const j = out.findIndex(v => v.channelId !== spread[spread.length - 1].channelId); if (j > 0) k = j; } const v = out.splice(k, 1)[0]; run = spread.length && spread[spread.length - 1].channelId === v.channelId ? run + 1 : 1; spread.push(v); }
  return spread;
}
async function loadMoreShorts() {
  if (shorts.loadingMore) return; shorts.loadingMore = true;
  try {
    const p = ytPrefs(); const fresh = [];
    for (const x of shorts.queries) { const key = x.q + (x.src || ''); const t = shorts.tokens[key]; if (!t) continue; try { const r = await ytSearch({ q: x.q, channelId: x.channelId, order: x.order }, t); shorts.tokens[key] = r.next; r.items.forEach(v => fresh.push({ ...v, src: x.src })); } catch {} }
    if (!fresh.length && !shorts.extraTried) {
      shorts.extraTried = true;
      const topics = (store.settings.ytTopics || '').split(',').map(t => t.trim()).filter(Boolean).map(t => t + ' #shorts').filter(q => !shorts.queries.some(x => x.q === q));
      const kws = Object.entries(p.keywords).filter(([, sc]) => sc >= 2).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([w]) => w + ' english #shorts');
      const extra = [...topics, ...kws].slice(0, 4).map(q => ({ q, src: 'topic' }));
      for (const x of extra) { try { const r = await ytSearch({ q: x.q }); shorts.queries.push(x); shorts.tokens[x.q + x.src] = r.next; r.items.forEach(v => fresh.push({ ...v, src: x.src })); } catch {} }
    }
    const have = new Set(shorts.items.map(v => v.id));
    const more = rankShorts(fresh.filter(v => !have.has(v.id)), p);
    if (more.length) { shorts.items.push(...more); updateShortsInfo(); }
    if (shorts.mode === 'recs') { const c = store.getExtra('ytRecs'); if (c) store.setExtra('ytRecs', { ...c, items: shorts.items.map(({ score, ...v }) => v), tokens: shorts.tokens }); }
  } finally { shorts.loadingMore = false; }
}
let ytApiPromise = null;
function loadYtApi() {
  if (window.YT?.Player) return Promise.resolve();
  if (!ytApiPromise) ytApiPromise = new Promise((res, rej) => { window.onYouTubeIframeAPIReady = () => res(); loadScript('https://www.youtube.com/iframe_api').catch(() => rej(new Error('تعذر تحميل مشغّل يوتيوب'))); setTimeout(() => rej(new Error('مشغّل يوتيوب بطيء في التحميل')), 15000); });
  return ytApiPromise;
}
function mountShorts() {
  const box = $('#feed'); box.innerHTML = '';
  const wrap = el('div', { class: 'shorts' }, [
    el('div', { class: 'yt-host' }, [el('div', { id: 'yt-player' })]),
    el('div', { class: 'shorts-progress' }, [el('i')]),
    el('div', { class: 'shorts-gest', id: 'shorts-gest' }),
    el('div', { class: 'shorts-info', id: 'shorts-info' }),
    el('div', { class: 'shorts-side' }, [
      el('button', { id: 'shorts-like', title: 'عجبني' }, '🤍'),
      el('button', { id: 'shorts-block', title: 'مش مهتم' }, '🚫'),
      el('button', { id: 'shorts-next', title: 'الجاي' }, '⏭'),
    ]),
    el('div', { class: 'shorts-start', id: 'shorts-start' }, [el('button', { class: 'btn primary big' }, '▶ ابدأ'), el('small', { text: 'ضغطة واحدة بس، وبعدين الفيديوهات بتشتغل لوحدها. اسحب لفوق للجاي، ولتحت للسابق.' })]),
    el('div', { class: 'shorts-paused', id: 'shorts-paused', hidden: true, text: '⏸' }),
  ]);
  box.append(wrap);
  const like = $('#shorts-like'), block = $('#shorts-block');
  like.onclick = (e) => { e.stopPropagation(); const v = shorts.items[shorts.i]; if (!v) return; const p = ytPrefs(); if (p.liked.includes(v.id)) { p.liked = p.liked.filter(x => x !== v.id); savePrefs(p); bumpPrefs(v, -3, -2); like.textContent = '🤍'; } else { p.liked.push(v.id); savePrefs(p); bumpPrefs(v, 3, 2); like.textContent = '❤️'; toast('هيجيلك أكتر من ' + (v.channel || 'ده')); } };
  block.onclick = (e) => { e.stopPropagation(); const v = shorts.items[shorts.i]; if (!v) return; const p = ytPrefs(); if (v.channelId && !p.blocked.includes(v.channelId)) p.blocked.push(v.channelId); savePrefs(p); shorts.items = shorts.items.filter((x, k) => k <= shorts.i || x.channelId !== v.channelId); toast('مش هتشوف ' + (v.channel || 'القناة دي') + ' تاني'); shortsGo(shorts.i + 1, true); };
  $('#shorts-next').onclick = (e) => { e.stopPropagation(); shortsGo(shorts.i + 1, true); };
  $('#shorts-start').onclick = () => { shorts.started = true; $('#shorts-start').hidden = true; if (shorts.ready) shorts.player.playVideo(); };
  // gestures: swipe up/down, tap = play/pause, wheel + arrows on desktop
  const g = $('#shorts-gest'); let t0 = null;
  g.addEventListener('touchstart', (e) => { const t = e.touches[0]; t0 = { x: t.clientX, y: t.clientY, at: Date.now() }; }, { passive: true });
  g.addEventListener('touchend', (e) => { if (!t0) return; const t = e.changedTouches[0]; const dx = t.clientX - t0.x, dy = t.clientY - t0.y; t0 = null; if (Math.abs(dy) > 50 && Math.abs(dy) > Math.abs(dx)) shortsGo(shorts.i + (dy < 0 ? 1 : -1), true); else if (Math.abs(dx) < 10 && Math.abs(dy) < 10) shortsToggle(); });
  let wheelAt = 0; g.addEventListener('wheel', (e) => { e.preventDefault(); if (Math.abs(e.deltaY) < 20 || Date.now() - wheelAt < 500) return; wheelAt = Date.now(); shortsGo(shorts.i + (e.deltaY > 0 ? 1 : -1), true); }, { passive: false });
  g.addEventListener('click', () => { if (!('ontouchstart' in window)) shortsToggle(); });
  g.addEventListener('dblclick', () => like.onclick(new Event('click')));
  shorts.ready = false; shorts.started = false;
  loadYtApi().then(() => {
    if (!document.getElementById('yt-player')) return;
    const first = shorts.items[Math.max(0, shorts.i)] || shorts.items[0];
    shorts.i = Math.max(0, shorts.i); shorts.startedAt = Date.now(); updateShortsInfo();
    shorts.player = new window.YT.Player('yt-player', {
      host: 'https://www.youtube-nocookie.com', videoId: first.id, width: '100%', height: '100%',
      playerVars: { autoplay: 1, playsinline: 1, controls: 0, rel: 0, modestbranding: 1, fs: 0, iv_load_policy: 3, disablekb: 1, loop: 0, origin: location.origin },
      events: {
        onReady: () => { shorts.ready = true; if (shorts.started) shorts.player.playVideo(); },
        onStateChange: (ev) => { const S = window.YT.PlayerState; if (ev.data === S.ENDED) shortsGo(shorts.i + 1, false); else if (ev.data === S.PLAYING) { shorts.started = true; $('#shorts-start').hidden = true; $('#shorts-paused').hidden = true; } else if (ev.data === S.PAUSED && shorts.started) $('#shorts-paused').hidden = false; },
        onError: () => shortsGo(shorts.i + 1, false),
      },
    });
  }).catch(e => { box.innerHTML = ''; box.append(el('div', { class: 'fcard info' }, [el('div', { class: 'title', text: '⚠️' }), el('p', { text: errText(e) })])); });
  clearInterval(shorts.tick);
  shorts.tick = setInterval(() => { const pl = shorts.player; if (!pl?.getDuration || !document.querySelector('.shorts-progress i')) return; const d = pl.getDuration() || 0; const c = pl.getCurrentTime?.() || 0; $('.shorts-progress i').style.width = d ? Math.min(100, c / d * 100) + '%' : '0%'; }, 500);
}
function shortsToggle() { const pl = shorts.player; if (!pl?.getPlayerState) return; if (!shorts.started) { $('#shorts-start').onclick(); return; } const S = window.YT.PlayerState; if (pl.getPlayerState() === S.PLAYING) pl.pauseVideo(); else pl.playVideo(); }
function recordWatch() {
  const v = shorts.items[shorts.i]; const pl = shorts.player; if (!v || !pl?.getCurrentTime) return;
  const d = pl.getDuration?.() || 0, c = pl.getCurrentTime() || 0;
  const p = ytPrefs(); p.watched[v.id] = Date.now(); savePrefs(p);
  if (!shorts.started) return;
  if (d && c / d >= 0.6) bumpPrefs(v, 1, 0.5); else if (c < 4 && d && c / d < 0.15 && (Date.now() - shorts.startedAt) > 1500) bumpPrefs(v, -0.5, 0);
}
function shortsGo(i, byUser) {
  if (!shorts.items.length) return;
  if (i < 0) return;
  if (i >= shorts.items.length) { loadMoreShorts().then(() => { if (shorts.i + 1 < shorts.items.length) shortsGo(shorts.i + 1, byUser); else toast('خلصت الفيديوهات الجديدة النهارده. جرّب بحث أو زوّد مواضيع من الإعدادات.'); }); return; }
  recordWatch();
  shorts.i = i; shorts.startedAt = Date.now();
  shorts.maxSeen = Math.max(shorts.maxSeen, i);
  updateShortsInfo();
  if (shorts.player?.loadVideoById) shorts.player.loadVideoById(shorts.items[i].id);
  if (i >= shorts.items.length - 4) loadMoreShorts();
}
function updateShortsInfo() {
  const v = shorts.items[shorts.i]; const info = $('#shorts-info'); if (!info || !v) return;
  const p = ytPrefs();
  info.innerHTML = ''; info.append(el('div', { class: 'idx', text: `${shorts.i + 1}/${shorts.items.length}` + (shorts.mode === 'recs' ? ' · ✨ ترشيحاتك' : ' · 🔍 بحث') }), el('div', { class: 't', text: v.title }), el('small', { text: (v.channel || '') + (v.src === 'channel' ? ' · قناة بتحبها' : v.src === 'keyword' ? ' · على ذوقك' : '') }));
  const like = $('#shorts-like'); if (like) like.textContent = p.liked.includes(v.id) ? '❤️' : '🤍';
}
function stopShorts() {
  if (shorts.player) { try { recordWatch(); shorts.player.destroy(); } catch {} }
  shorts.player = null; shorts.ready = false; shorts.started = false; clearInterval(shorts.tick);
  $('#feed').classList.remove('shorts-mode');
}

// ---------- boot ----------
async function boot() {
  bindChat(); bindSettings(); bindAdhkar();
  speech.onWord(karaokeWord);
  const bumpFont = (d) => { const v = Math.max(22, Math.min(52, (store.settings.driveFont || 32) + d)); store.setSettings({ driveFont: v }); applyDriveFont(); };
  $('#drive-font-down').onclick = () => bumpFont(-4);
  $('#drive-font-up').onclick = () => bumpFont(4);
  $('#drive-pics').onclick = () => { const on = store.settings.driveVisuals === false; store.setSettings({ driveVisuals: on }); syncVisualToggle(); if (!on) showDriveVisual(null); else { const last = session?.messages.filter(m => m.role === 'assistant').slice(-1)[0]; showDriveVisual(last?.visual || (session?.drill ? sbFormula(sbUnitById(session.drill.unitId) || SB_UNITS[0]) : null)); } toast(on ? '🖼️ الرسومات ظاهرة' : 'الرسومات مخفية', 1200); };
  showView('home');
  // service worker (ignored inside sandboxed viewers)
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' });
      // tell the user when a newer version has been installed behind the current page
      reg.addEventListener('updatefound', () => {
        const w = reg.installing; if (!w) return;
        w.addEventListener('statechange', () => { if (w.state === 'installed' && navigator.serviceWorker.controller) showUpdateToast(); });
      });
      reg.update().catch(() => {});
      document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().catch(() => {}); });
    } catch (e) { console.info('SW not registered:', e?.message); }
  }
  // Claude artifact capabilities (resolve later, or null)
  if (window.claude?.use) {
    try {
      const sample = await window.claude.use('sample');
      if (sample) {
        window.__coachSample = sample;
        if (!store.settings.onboarded) { store.setSettings({ provider: 'builtin', onboarded: true }); }
        if (currentView === 'settings') renderSettings();
      }
    } catch {}
    await speech.initArtifactSpeech();
  }
  applyVoiceConfig();
  if (!store.settings.onboarded) {
    store.setSettings({ onboarded: true });
    if (!providerReady()) modal({ title: 'أهلاً بيك في English Coach 👋', body: 'هتعمل محادثة يومية بالإنجليزي والمدرّب يصححلك ويحفظلك الكلمات الجديدة. الخطوة الأولى: اختار مزوّد الذكاء الاصطناعي من الإعدادات.', actions: [{ label: 'بعدين' }, { label: 'الإعدادات', primary: true, onClick: () => showView('settings') }] });
  }
}
boot();
