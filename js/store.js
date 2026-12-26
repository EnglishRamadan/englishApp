// Persistence: localStorage-backed JSON store (settings, sessions, vocabulary, streak).
const KEY = 'coach.v1';

const DEFAULTS = {
  settings: {
    provider: 'anthropic',
    apiKeys: {},          // per provider
    baseUrls: {},         // per provider
    models: {},           // per provider
    level: 'intermediate',
    name: '',
    autoSpeak: true,
    autoSend: true,
    callMode: false,
    worshipCheck: true, // ask about prayers and Quran by voice when the adhkar start
    sbTopic: 'aipm', // what the sentence-builder drills talk about: 'aipm' (AI product management ideas) or 'general'
    voiceEngine: 'auto',   // auto | browser | openai
    voiceKey: '',
    voiceBaseUrl: '',
    sttModel: 'gpt-4o-mini-transcribe',
    ttsModel: 'gpt-4o-mini-tts',
    ttsVoice: 'alloy',
    // driving / hands-free
    correctionMode: 'screen', // screen | spoken | end
    idleEndMin: 2,
    micSensitivity: 'normal', // low | normal | high
    silenceMs: 1100,
    bargeIn: false,
    briefing: true,
    ttsRate: 0.95,
    defaultMinutes: '',
    driveTrack: 'english',   // english | aipm | mix
    adhkarRate: 1.0,
    adhkarFull: false,
    adhkarAudio: { m: null, e: null }, // per period: { kind: 'file'|'url'|'sc', url, name, size }
    ytKey: '', ytTopics: '', feedAutoplay: true, newsFeeds: '', driveFont: 32, visuals: true, visualPhotos: true, driveVisuals: true,
    prices: { chatIn: '', chatOut: '', sttMin: '', ttsK: '' }, // per 1M tokens / per minute / per 1K chars; empty = auto by model
    fxRate: '', fxLabel: 'ج.م',
    showArabic: true,
    onboarded: false,
    job: '',               // the learner's job, used to personalise the curriculum (empty = default)
  },
  profile: { level: null, placementAt: null, placementQuiz: null, unitId: null, aiUnitId: null, unitProgress: {} }, // curriculum progress: unitProgress[unitId] = {done:[scenarioId], assessed:<0-100>}
  assessments: [], // {id, at, kind:'weekly'|'unit'|'placement', unitId, level, bands:{...}, overall, cefr, summary, strengths:[], improve:[], sessionId}
  sessions: [],   // {id, scenarioId, title, emoji, startedAt, endedAt, messages:[], report}
  vocab: [],      // {id, word, meaning, example, addedAt, due, interval, reps, ease, lapses}
  streak: { current: 0, best: 0, lastDay: null },
  misc: { cost: 0, inputTokens: 0, outputTokens: 0, sttSeconds: 0, ttsChars: 0 }, // usage outside any session (tests, translations)
  extra: {},      // small named blobs (e.g. the last mistakes analysis)
};

let state = load();

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return structuredClone(DEFAULTS);
    const parsed = JSON.parse(raw);
    return {
      ...structuredClone(DEFAULTS),
      ...parsed,
      settings: { ...DEFAULTS.settings, ...(parsed.settings || {}) },
      profile: { ...DEFAULTS.profile, ...(parsed.profile || {}) },
    };
  } catch {
    return structuredClone(DEFAULTS);
  }
}

export function save() {
  try {
    // keep storage bounded
    if (state.sessions.length > 80) state.sessions = state.sessions.slice(-80);
    localStorage.setItem(KEY, JSON.stringify(state));
  } catch (e) {
    console.warn('save failed', e);
  }
}

export const store = {
  get settings() { return state.settings; },
  setSettings(patch) { Object.assign(state.settings, patch); save(); },

  get sessions() { return state.sessions; },
  addSession(s) { state.sessions.push(s); save(); return s; },
  updateSession(id, patch) {
    const s = state.sessions.find(x => x.id === id);
    if (s) { Object.assign(s, patch); save(); }
    return s;
  },
  deleteSession(id) { state.sessions = state.sessions.filter(s => s.id !== id); save(); },
  activeSession() { return state.sessions.find(s => !s.endedAt) || null; },

  get vocab() { return state.vocab; },
  addVocab(items) {
    let added = 0;
    for (const it of items) {
      const w = (it.word || '').trim();
      if (!w) continue;
      if (state.vocab.some(v => v.word.toLowerCase() === w.toLowerCase())) continue;
      state.vocab.push({
        id: uid(), word: w, meaning: it.meaning || '', example: it.example || '',
        addedAt: Date.now(), due: Date.now(), interval: 0, reps: 0, ease: 2.5, lapses: 0,
      });
      added++;
    }
    if (added) save();
    return added;
  },
  updateVocab(id, patch) {
    const v = state.vocab.find(x => x.id === id);
    if (v) { Object.assign(v, patch); save(); }
  },
  deleteVocab(id) { state.vocab = state.vocab.filter(v => v.id !== id); save(); },
  knownWords() { return state.vocab.map(v => v.word); },

  get profile() { return state.profile; },
  setProfile(patch) { Object.assign(state.profile, patch); save(); },
  unitProgress(unitId) { return (state.profile.unitProgress || {})[unitId] || { done: [], assessed: null }; },
  _ensureUnit(unitId) { const up = state.profile.unitProgress || (state.profile.unitProgress = {}); return up[unitId] || (up[unitId] = { done: [], assessed: null }); },
  markScenarioDone(unitId, scenarioId) { const p = this._ensureUnit(unitId); if (!p.done.includes(scenarioId)) p.done.push(scenarioId); save(); },
  setUnitAssessed(unitId, score) { this._ensureUnit(unitId).assessed = score; save(); },
  get assessments() { return state.assessments; },
  addAssessment(a) { state.assessments.push(a); if (state.assessments.length > 100) state.assessments = state.assessments.slice(-100); save(); return a; },

  get misc() { return state.misc; },
  getExtra(k) { return (state.extra || {})[k]; },
  setExtra(k, v) { state.extra = state.extra || {}; state.extra[k] = v; save(); },
  get streak() { return state.streak; },
  touchStreak() {
    const today = dayKey(new Date());
    const st = state.streak;
    if (st.lastDay === today) return st;
    const yesterday = dayKey(new Date(Date.now() - 86400000));
    st.current = st.lastDay === yesterday ? st.current + 1 : 1;
    st.best = Math.max(st.best, st.current);
    st.lastDay = today;
    save();
    return st;
  },
  streakAlive() {
    const st = state.streak;
    const today = dayKey(new Date());
    const yesterday = dayKey(new Date(Date.now() - 86400000));
    return st.lastDay === today || st.lastDay === yesterday ? st.current : 0;
  },
  practicedToday() { return state.streak.lastDay === dayKey(new Date()); },

  exportJSON() { return JSON.stringify(state, null, 2); },
  importJSON(text) {
    const parsed = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object') throw new Error('bad file');
    state = { ...structuredClone(DEFAULTS), ...parsed, settings: { ...DEFAULTS.settings, ...(parsed.settings || {}) }, profile: { ...DEFAULTS.profile, ...(parsed.profile || {}) } };
    save();
  },
  reset() { state = structuredClone(DEFAULTS); save(); },
};

export function dayKey(d) {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}
