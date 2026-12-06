import { SCENARIOS, LEVELS, CATEGORIES, scenarioForToday, freeScenario, coachSystemPrompt, summarySystemPrompt, hintSystemPrompt, classifySystemPrompt, patternsSystemPrompt, exerciseSystemPrompt } from './prompts.js';
import { PROVIDERS, getProvider, providerList, extractJSON, ProviderError, lastUsage } from './providers.js';
import { resolvePrices, emptyUsage, addChatUsage, addSttUsage, addTtsUsage, fmtUSD, fmtLocal, fmtDuration } from './costs.js';
import { store, uid } from './store.js';
import { schedule, dueCards } from './srs.js';
import * as speech from './speech.js';

const VERSION = '1.4.0';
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
  const sc = scenarioForToday(s.level);
  $('#today-emoji').textContent = sc.emoji;
  $('#today-title').textContent = `${sc.title} — ${sc.ar}`;
  $('#today-desc').textContent = sc.description;
  $('#btn-start-today').onclick = () => startSession(sc);
  $('#btn-pick-scenario').onclick = () => showView('scenarios');
  $('#btn-free').onclick = () => startSession(freeScenario($('#free-topic').value.trim()));
  $('#btn-start-today').textContent = store.practicedToday() ? 'محادثة كمان 💪' : 'ابدأ المحادثة';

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

// ---------- chat ----------
let session = null;
let busy = false;

async function startSession(scenario) {
  speech.unlockAudio();
  if (!providerReady()) {
    modal({ title: 'محتاج نضبط الذكاء الاصطناعي الأول', body: 'افتح الإعدادات واختار المزوّد (Claude أو GPT أو Ollama) وحط المفتاح أو عنوان الخادم.', actions: [{ label: 'الإعدادات', primary: true, onClick: () => showView('settings') }] });
    return;
  }
  const active = store.activeSession();
  if (active) {
    const ok = await confirmDialog('في محادثة مفتوحة', 'تحب تقفل المحادثة الحالية وتبدأ واحدة جديدة؟');
    if (!ok) return;
    await endSession(active, { silent: true });
  }
  session = store.addSession({
    id: uid(), scenarioId: scenario.id, scenario, title: scenario.title, emoji: scenario.emoji,
    startedAt: Date.now(), endedAt: null, messages: [], report: null, usage: emptyUsage(),
  });
  showView('chat');
  await sendToCoach('[START]', { hidden: true });
  if (store.settings.callMode && session && speech.canListen()) startCall();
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
  wrap.append(el('div', { class: 'bubble', text: m.text }));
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
  busy = true;
  let resumeCall = false;
  const userMsg = { id: uid(), role: 'user', text, hidden };
  session.messages.push(userMsg);
  store.updateSession(session.id, { messages: session.messages });
  renderMessage(userMsg);
  if (!hidden) store.touchStreak();
  const typing = el('div', { class: 'msg ai' }, [el('div', { class: 'bubble typing' }, [el('i'), el('i'), el('i')])]);
  $('#messages').append(typing); scrollBottom();
  $('#btn-send').disabled = true;
  setStatus('');
  try {
    const system = coachSystemPrompt({ scenario: session.scenario, level: store.settings.level, learnerName: store.settings.name, knownWords: store.knownWords() });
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
    session.messages.push(aiMsg);
    if (vocab.length) store.addVocab(vocab);
    store.updateSession(session.id, { messages: session.messages });
    typing.remove();
    // re-render the user's bubble with its correction
    const old = $(`.msg[data-id="${userMsg.id}"]`); if (old) old.remove();
    renderMessage(userMsg);
    renderMessage(aiMsg);
    scrollBottom();
    updateDueBadge();
    if (callMode) {
      setCallState('🔊 المدرّب بيتكلم…');
      await speech.speak(reply);
      resumeCall = true; // listening restarts in finally, once busy is cleared
    } else if (store.settings.autoSpeak && speech.canSpeak()) {
      speech.speak(reply, { onState: (st) => setStatus(st === 'speaking' ? '🔊 بيتكلم…' : '') });
    }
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
    if (resumeCall && callMode) callListen();
  }
}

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
    if (!silent) showView('home');
    session = null;
    return;
  }
  store.updateSession(sess.id, { endedAt: Date.now() });
  if (silent) { session = null; return; }
  setStatus('بجهّز التقرير…');
  $('#btn-end').disabled = true;
  try {
    const transcript = sess.messages.filter(m => !m.hidden).map(m => `${m.role === 'user' ? 'Learner' : 'Coach'}: ${m.text}`).join('\n');
    const raw = await ask({ system: summarySystemPrompt(store.settings.level), messages: [{ role: 'user', content: 'TRANSCRIPT:\n' + transcript + '\n\nWrite the report JSON now.' }] });
    const report = extractJSON(raw) || { score: null, summary: raw.trim(), strengths: [], mistakes: [], tips: [], phrases: [] };
    store.updateSession(sess.id, { report });
    sess.report = report;
  } catch (e) {
    toast('التقرير متعملش: ' + errText(e), 4000);
  } finally {
    $('#btn-end').disabled = false; setStatus('');
  }
  session = null;
  showReport(store.sessions.find(s => s.id === sess.id));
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
}

function startCall() {
  if (!session || callMode) return;
  speech.unlockAudio();
  if (!speech.canListen()) {
    modal({ title: 'الميكروفون مش متاح هنا', body: IS_IOS ? 'على iPhone لازم تفعّل المحرك السحابي: الإعدادات ← الصوت ← "سحابي (OpenAI)" وحط مفتاح OpenAI.' : 'المتصفح ده مش بيدعم التعرف على الكلام. جرّب Chrome أو فعّل المحرك السحابي من الإعدادات.', actions: [{ label: 'إغلاق' }, { label: 'الإعدادات', primary: true, onClick: () => showView('settings') }] });
    return;
  }
  keepAwake(true);
  callMode = true; callEmptyRounds = 0;
  $('#call-bar').hidden = false;
  $('#btn-call').classList.add('active');
  $('#call-transcript').textContent = '';
  speech.stopSpeaking();
  // if the coach just spoke and we are idle, start listening right away; if a reply is in flight, the loop resumes after it
  if (!busy) callListen();
  else setCallState('⏳ مستني رد المدرّب…');
}

async function endCall(reason) {
  if (!callMode) return;
  callMode = false;
  $('#call-bar').hidden = true;
  $('#btn-call').classList.remove('active');
  speech.stopSpeaking();
  await speech.stopListening();
  speech.releaseMic();
  keepAwake(false);
  setStatus(reason || '');
}

async function callListen() {
  if (!callMode || busy || speech.isListening()) return;
  $('#call-transcript').textContent = '';
  setCallState('🎙️ بسمعك… اتكلم', true);
  let gotFinal = false;
  await speech.startListening({
    onPartial: (t) => { $('#call-transcript').textContent = t; },
    onFinal: (t) => {
      gotFinal = true; callEmptyRounds = 0;
      $('#call-transcript').textContent = t;
      setCallState('💭 المدرّب بيفكر…');
      sendToCoach(t);
    },
    onState: (st, why) => {
      $('#btn-mic').classList.toggle('listening', st === 'listening');
      if (st === 'idle' && callMode && !gotFinal && !busy) {
        // silence or a dropped recognizer: listen again after a short pause
        callEmptyRounds++;
        if (why === 'not_granted' || why === 'not-allowed' || why === 'service-not-allowed' || why === 'audio-capture') { endCall('⚠️ الميكروفون مش متاح: ' + why); setCallState('⚠️ الميكروفون مش متاح (' + why + ')'); return; }
        const fatal = why === 'network' || why === 'language-not-supported';
        if (fatal && callEmptyRounds >= 3) { endCall(); setCallState('⚠️ خطأ متكرر من محرك الكلام: ' + why); $('#call-bar').hidden = false; return; }
        setCallState(callEmptyRounds >= 3 ? '🤫 مش سامعك… قرّب من الميكروفون (' + why + ')' : '… لحظة (' + why + ')');
        setTimeout(() => { if (callMode && !busy && !speech.isListening()) callListen(); }, fatal ? 1500 : 600);
      }
    },
    onError: (msg) => { $('#call-transcript').textContent = '⚠️ ' + msg; },
  });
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
  $('#btn-end').onclick = async () => { if (session && await confirmDialog('إنهاء المحادثة', 'هنعمل تقرير سريع عن الجلسة. نقفل؟')) endSession(); };
}

// ---------- vocab ----------
let reviewQueue = [];
let reviewFlipped = false;
function renderVocab() {
  $('#vocab-count').textContent = store.vocab.length;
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
  $('#s-autospeak').checked = s.autoSpeak; $('#s-autosend').checked = s.autoSend; $('#s-showar').checked = s.showArabic;
  $('#s-callmode').checked = !!s.callMode;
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
  $('#s-autospeak').onchange = (e) => store.setSettings({ autoSpeak: e.target.checked });
  $('#s-autosend').onchange = (e) => store.setSettings({ autoSend: e.target.checked });
  $('#s-callmode').onchange = (e) => store.setSettings({ callMode: e.target.checked });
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

// ---------- boot ----------
async function boot() {
  bindChat(); bindSettings();
  showView('home');
  // service worker (ignored inside sandboxed viewers)
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    try { await navigator.serviceWorker.register('./sw.js'); } catch (e) { console.info('SW not registered:', e?.message); }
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
