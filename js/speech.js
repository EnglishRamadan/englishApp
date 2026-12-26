// Speech layer: Web Speech API in the PWA, or the Claude artifact's dictation/tts capabilities.
// Both expose the same small interface so the UI doesn't care which one is active.

let artifactDictation = null;
let artifactTTS = null;

export async function initArtifactSpeech() {
  if (!window.claude?.use) return;
  try { artifactDictation = await window.claude.use('dictation'); } catch { artifactDictation = null; }
  try { artifactTTS = await window.claude.use('tts'); } catch { artifactTTS = null; }
}

const SR = window.SpeechRecognition || window.webkitSpeechRecognition || null;

export function canListen() { return !!artifactDictation || !!cloudCfg || !!SR; }
export function canListenArabic() { return !artifactDictation && (!!cloudCfg || !!SR); }
export function canSpeak() { return !!artifactTTS || !!cloudCfg || ('speechSynthesis' in window); }

// ---- word tracking (for highlighting the word being spoken) ----
// onWord(cb): cb(text, charIndex) while speaking, cb(null) when speech ends.
// Browser voices give real word boundaries; the cloud voice follows the audio clock;
// otherwise the position is estimated from the speaking rate.
let wordCb = null;
export function onWord(cb) { wordCb = cb; }
function emitWord(text, index) { try { wordCb?.(text, index); } catch {} }
function weightMap(text) {
  // pauses after punctuation take longer than a letter
  const w = new Float64Array(text.length + 1); let acc = 0;
  for (let i = 0; i < text.length; i++) { w[i] = acc; const c = text[i]; acc += /[.!?؟]/.test(c) ? 7 : /[,;:،؛]/.test(c) ? 3 : 1; }
  w[text.length] = acc; return w;
}
function indexAtWeight(map, target) { let lo = 0, hi = map.length - 1; while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (map[mid] <= target) lo = mid; else hi = mid - 1; } return lo; }
// follow a progress source (0..1 fraction, or null when unknown → clock estimate)
function trackWords(text, rate, fraction, t0 = performance.now()) {
  const map = weightMap(text); const total = map[map.length - 1] || 1;
  const perSec = 15 * (rate || 1); let last = -1;
  const timer = setInterval(() => {
    const f = fraction?.();
    const w = f != null && isFinite(f) ? f * total : (performance.now() - t0) / 1000 * perSec;
    if (w >= total) return;
    const i = indexAtWeight(map, w);
    if (i !== last) { last = i; emitWord(text, i); }
  }, 70);
  return () => clearInterval(timer);
}

let rec = null;
let listening = false;
export let lastRecError = null;
export function engineName() { return artifactDictation ? 'Claude dictation' : cloudCfg ? 'cloud (' + cloudCfg.baseUrl + ')' : SR ? (window.SpeechRecognition ? 'SpeechRecognition' : 'webkitSpeechRecognition') : 'none'; }

// start listening; callbacks: onPartial(text), onFinal(text), onState('listening'|'idle', reason).
// onAudio(blob, seconds) hands over the recording itself; only the cloud engine has one.
// lang: 'en' (default) or 'ar'; the artifact's dictation is English only.
export async function startListening({ onPartial, onFinal, onState, onError, onAudio, lang = 'en' }) {
  if (listening || cloudListening) return;
  if (!artifactDictation && cloudCfg) return cloudStartListening({ onPartial, onFinal, onState, onError, onAudio, lang });
  if (artifactDictation) {
    const d = artifactDictation;
    if (!d.__wired) {
      d.onPartial(({ text }) => d.__cb?.onPartial?.(text));
      d.onFinal(({ text }) => d.__cb?.onFinal?.(text));
      d.onState(({ state, reason }) => {
        listening = state === 'listening';
        d.__cb?.onState?.(listening ? 'listening' : 'idle', reason);
      });
      d.__wired = true;
    }
    d.__cb = { onPartial, onFinal, onState };
    try {
      await d.start();
    } catch (e) {
      listening = false;
      onState?.('idle', e?.code || 'error');
      if (e?.code === 'not_granted') onError?.('مش مسموح بالميكروفون هنا. اكتب بدل ما تتكلم.');
      else if (e?.code !== 'dismissed') onError?.('تعذّر تشغيل الميكروفون.');
    }
    return;
  }
  if (!SR) { onError?.('المتصفح ده مش بيدعم التعرف على الكلام. جرّب Chrome على أندرويد أو Safari على iOS.'); return; }
  rec = new SR();
  const r = rec; // ignore late events from a recognizer that already ended
  rec.lang = lang === 'ar' ? 'ar-SA' : 'en-US';
  rec.interimResults = true;
  rec.continuous = false;
  rec.maxAlternatives = 1;
  let finalText = '';
  rec.onresult = (ev) => {
    if (r.__ended) return;
    let interim = '';
    for (let i = ev.resultIndex; i < ev.results.length; i++) {
      const r = ev.results[i];
      if (r.isFinal) finalText += r[0].transcript;
      else interim += r[0].transcript;
    }
    onPartial?.((finalText + ' ' + interim).trim());
  };
  let lastError = null;
  rec.onerror = (ev) => {
    lastError = ev.error;
    lastRecError = ev.error;
    if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') onError?.('لازم تسمح للتطبيق باستخدام الميكروفون (اضغط على القفل جنب العنوان → الميكروفون → سماح).');
    else if (ev.error === 'audio-capture') onError?.('مفيش ميكروفون متاح على الجهاز ده.');
    else if (ev.error === 'network') onError?.('خدمة التعرف على الكلام مش قادرة توصل للإنترنت (network). جرّب شبكة تانية أو Chrome على الموبايل.');
    else if (ev.error === 'language-not-supported') onError?.('اللغة الإنجليزية مش مدعومة في محرك الكلام هنا.');
    else if (ev.error === 'no-speech') onError?.('مسمعتش حاجة. تكلم أقرب للميكروفون.');
    else if (ev.error !== 'aborted') onError?.('خطأ في الميكروفون: ' + ev.error);
  };
  rec.onstart = () => { listening = true; onState?.('listening'); };
  rec.onend = () => {
    if (r.__ended) return;
    r.__ended = true;
    listening = false;
    if (rec === r) rec = null;
    const text = finalText.trim();
    if (text) onFinal?.(text);
    onState?.('idle', text ? 'final' : (lastError || 'stopped'));
  };
  try { rec.start(); } catch (e) { listening = false; onError?.('تعذّر تشغيل الميكروفون.'); }
}

export async function stopListening() {
  if (artifactDictation) { try { await artifactDictation.stop(); } catch {} return; }
  if (cloudCfg) { cloudStopListening(); return; }
  try { rec?.stop(); } catch {}
}

export function isListening() { return listening || cloudListening; }

let currentUtterance = null;

function pickVoice(lang = 'en') {
  const voices = speechSynthesis.getVoices() || [];
  const en = voices.filter(v => new RegExp('^' + lang + '[-_]', 'i').test(v.lang));
  const prefer = lang === 'ar' ? ['Maged', 'Majed', 'Google العربية', 'Microsoft Hamed', 'Microsoft Naayf', 'Laila', 'Tarik'] : ['Google US English', 'Samantha', 'Daniel', 'Karen', 'Moira', 'Microsoft Aria', 'Microsoft Jenny'];
  for (const p of prefer) { const v = en.find(x => x.name.includes(p)); if (v) return v; }
  return en.find(v => v.default) || en[0] || null;
}

export async function speak(text, { rate = 0.95, onState, bargeIn = false, lang = 'en' } = {}) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 1900);
  if (!clean) return;
  if (!artifactTTS && cloudCfg) return cloudSpeak(clean, { rate: Math.max(0.7, Math.min(1.5, rate + 0.05)), onState, bargeIn, lang });
  await browserSpeak(clean, { rate, onState, lang });
  return false;
}
// Can this device say Arabic with the browser engine? (cloud engine always can)
export function canSpeakArabic() {
  if (!artifactTTS && cloudCfg) return true;
  if (artifactTTS) return true;
  try { return !!pickVoice('ar'); } catch { return false; }
}

async function browserSpeak(clean, { rate = 0.95, onState, lang = 'en' } = {}) {
  if (artifactTTS) {
    try {
      onState?.('speaking');
      emitWord(clean, 0);
      const stop = trackWords(clean, rate);
      try { await artifactTTS.speak(clean, { language: lang, rate }); } finally { stop(); }
    } catch (e) {
      // busy / viewer_stopped / not_granted: just fall through
    } finally { emitWord(null); onState?.('idle'); }
    return;
  }
  if (!('speechSynthesis' in window)) return;
  return new Promise((resolve) => {
    try { speechSynthesis.cancel(); } catch {}
    const u = new SpeechSynthesisUtterance(clean);
    u.lang = lang === 'ar' ? 'ar-SA' : 'en-US';
    u.rate = rate;
    const v = pickVoice(lang);
    if (v) u.voice = v;
    let done = false, gotBoundary = false, stopClock = null;
    const finish = () => { if (done) return; done = true; clearTimeout(guard); stopClock?.(); emitWord(null); onState?.('idle'); resolve(); };
    u.onstart = () => {
      onState?.('speaking'); emitWord(clean, 0);
      const t0 = performance.now();
      // voices without boundary events: estimate from the rate
      setTimeout(() => { if (!gotBoundary && !done) stopClock = trackWords(clean, rate, null, t0); }, 600);
    };
    u.onboundary = (e) => { if (e.name && e.name !== 'word') return; gotBoundary = true; if (stopClock) { stopClock(); stopClock = null; } emitWord(clean, e.charIndex || 0); };
    u.onend = finish;
    u.onerror = finish;
    // some Android builds never fire onend: give up after a generous estimate
    const guard = setTimeout(finish, 3000 + clean.length * 90);
    currentUtterance = u;
    try { speechSynthesis.speak(u); } catch (e) { console.warn('tts failed', e); finish(); return; }
    // Safari sometimes needs a kick
    setTimeout(() => { try { if (speechSynthesis.paused) speechSynthesis.resume(); } catch {} }, 100);
  });
}

export function stopSpeaking() {
  emitWord(null);
  if (artifactTTS) { try { artifactTTS.stop(); } catch {} return; }
  if (cloudCfg) cloudStopSpeaking();
  try { speechSynthesis.cancel(); } catch {}
}

// warm the voice list (Chrome loads it async)
if ('speechSynthesis' in window) {
  try { speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = () => speechSynthesis.getVoices(); } catch {}
}

// ======================================================================
// Cloud voice engine (OpenAI-compatible /audio/transcriptions + /audio/speech).
// Used when the browser engine is unavailable or unreliable (iOS home-screen apps),
// or when the user picks it. Records with MediaRecorder, ends the turn on silence
// (simple energy-based voice activity detection), transcribes, and plays TTS
// through one <audio> element that is unlocked on a user gesture.
// ======================================================================

let cloudCfg = null;          // { baseUrl, apiKey, sttModel, ttsModel, voice }
let usageCb = null;           // ({type:'stt', seconds, model} | {type:'tts', chars, model}) => void
let vad = { sensitivity: 'normal', silenceMs: 1100 };
// sensitivity: how loud speech must be relative to room noise. 'low' suits a noisy car.
export function setVadOptions(o) { vad = { ...vad, ...(o || {}) }; }
function vadThreshold(noise) {
  const f = vad.sensitivity === 'low' ? { min: 0.02, mul: 5 } : vad.sensitivity === 'high' ? { min: 0.008, mul: 2.5 } : { min: 0.012, mul: 3.5 };
  return Math.max(f.min, noise * f.mul);
}
export function onUsage(cb) { usageCb = cb; }
let audioEl = null;
let audioCtx = null;
let micStream = null;
let recorder = null;
let vadTimer = null;
let cloudListening = false;

export function configureCloud(cfg) {
  cloudCfg = cfg && cfg.apiKey ? { ...cfg, baseUrl: (cfg.baseUrl || 'https://api.openai.com/v1').replace(/\/+$/, '') } : null;
}
export function usingCloud() { return !artifactDictation && !!cloudCfg; }
export function cloudReady() { return !!cloudCfg; }

// Must be called synchronously inside a click/tap handler: iOS only lets audio start from a gesture.
export function unlockAudio() {
  try {
    if (!audioEl) {
      audioEl = new Audio();
      audioEl.setAttribute('playsinline', '');
      audioEl.preload = 'auto';
    }
    // a 0.1s silent wav unlocks playback for later programmatic play() calls
    audioEl.src = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAIA+AAACABAAZGF0YQAAAAA=';
    audioEl.play().catch(() => {});
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC && !audioCtx) audioCtx = new AC();
    if (audioCtx && audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
  } catch {}
}

async function getMic() {
  if (micStream && micStream.getTracks().some(t => t.readyState === 'live')) return micStream;
  micStream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
  return micStream;
}
// Restart button: tear down every piece of audio (recognizer, recorder, mic, playback,
// AudioContext) without transcribing anything, then re-arm playback. Must run inside a tap.
export function hardReset() {
  emitWord(null);
  try { speechSynthesis.cancel(); } catch {}
  if (artifactDictation) { try { artifactDictation.stop(); } catch {} }
  if (artifactTTS) { try { artifactTTS.stop(); } catch {} }
  if (rec) { const r = rec; r.__ended = true; rec = null; try { r.abort(); } catch {} }
  listening = false;
  if (recorder) { recorder.__aborted = true; if (recorder.state !== 'inactive') { try { recorder.stop(); } catch {} } recorder = null; }
  if (vadTimer) { clearInterval(vadTimer); vadTimer = null; }
  cloudListening = false;
  releaseMic();
  try { if (audioEl) { const end = audioEl.onended; audioEl.onpause = null; audioEl.pause(); end?.(); audioEl.onended = audioEl.onerror = null; audioEl.removeAttribute('src'); audioEl.load(); } } catch {} // let a pending speak() resolve now
  audioEl = null;
  try { audioCtx?.close(); } catch {}
  audioCtx = null;
  unlockAudio(); // fresh audio element + AudioContext, created inside the user's tap
}
export function releaseMic() {
  try { micStream?.getTracks().forEach(t => t.stop()); } catch {}
  micStream = null;
}

function pickMime() {
  const c = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus', 'audio/mpeg'];
  for (const m of c) { try { if (window.MediaRecorder?.isTypeSupported?.(m)) return m; } catch {} }
  return '';
}
function extFor(mime) {
  if (/webm/.test(mime)) return 'webm';
  if (/mp4|m4a|aac/.test(mime)) return 'mp4';
  if (/ogg/.test(mime)) return 'ogg';
  if (/mpeg|mp3/.test(mime)) return 'mp3';
  return 'wav';
}

async function cloudStartListening({ onPartial, onFinal, onState, onError, onAudio, lang = 'en' }) {
  if (cloudListening) return;
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) { onError?.('المتصفح ده مش بيدعم تسجيل الصوت.'); onState?.('idle', 'audio-capture'); return; }
  let stream;
  try { stream = await getMic(); }
  catch (e) {
    const denied = /NotAllowed|Permission|denied/i.test(e?.name + e?.message);
    onError?.(denied ? 'لازم تسمح للتطبيق باستخدام الميكروفون من إعدادات iOS → Safari (أو اسم التطبيق) → الميكروفون.' : 'مش قادر أفتح الميكروفون: ' + (e?.message || e));
    onState?.('idle', denied ? 'not-allowed' : 'audio-capture');
    return;
  }
  const mime = pickMime();
  let rec;
  try { rec = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream); }
  catch (e) { onError?.('تعذّر بدء التسجيل: ' + (e?.message || e)); onState?.('idle', 'audio-capture'); return; }
  recorder = rec;
  const chunks = [];
  rec.ondataavailable = (ev) => { if (ev.data && ev.data.size) chunks.push(ev.data); };

  // --- voice activity detection ---
  let analyser = null, src = null, data = null;
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC && !audioCtx) audioCtx = new AC();
    if (audioCtx?.state === 'suspended') await audioCtx.resume().catch(() => {});
    if (audioCtx) {
      src = audioCtx.createMediaStreamSource(stream);
      analyser = audioCtx.createAnalyser();
      analyser.fftSize = 1024;
      src.connect(analyser);
      data = new Float32Array(analyser.fftSize);
    }
  } catch {}
  const startedAt = Date.now();
  let speechStarted = 0, lastVoice = 0, noise = 0.004, manualStop = false;
  const SILENCE_MS = Math.max(500, Number(vad.silenceMs) || 1100), NO_SPEECH_MS = 8000, MAX_MS = 30000;

  const finish = async () => {
    clearInterval(vadTimer); vadTimer = null;
    try { src?.disconnect(); } catch {}
    cloudListening = false;
    if (rec.__aborted) return; // hard reset: drop the recording silently
    const dur = Date.now() - startedAt;
    const blob = new Blob(chunks, { type: rec.mimeType || mime || 'audio/webm' });
    const hadSpeech = speechStarted > 0 || (manualStop && dur > 600);
    if (!hadSpeech || blob.size < 800) { onState?.('idle', 'no-speech'); return; }
    try { onAudio?.(blob, dur / 1000); } catch {}
    onPartial?.('… بحوّل الكلام لنص');
    try {
      const text = await transcribe(blob, extFor(blob.type), null, lang);
      try { usageCb?.({ type: 'stt', seconds: dur / 1000, model: cloudCfg.sttModel || 'gpt-4o-mini-transcribe' }); } catch {}
      if (text) { onFinal?.(text); onState?.('idle', 'final'); }
      else onState?.('idle', 'no-speech');
    } catch (e) {
      onError?.('خطأ في تحويل الكلام لنص: ' + (e?.message || e));
      onState?.('idle', 'network');
    }
  };
  rec.onstop = finish;
  rec.onerror = (ev) => { onError?.('خطأ في التسجيل: ' + (ev?.error?.message || ev?.error || 'unknown')); };

  rec.start(250);
  cloudListening = true;
  onState?.('listening');
  rec.__stop = (manual) => { manualStop = !!manual; if (rec.state !== 'inactive') { try { rec.stop(); } catch {} } };

  vadTimer = setInterval(() => {
    const now = Date.now();
    if (!analyser) { // no analyser available: rely on timeouts only
      if (now - startedAt > 6000) { speechStarted = startedAt; rec.__stop(false); }
      return;
    }
    analyser.getFloatTimeDomainData(data);
    let sum = 0; for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
    const rms = Math.sqrt(sum / data.length);
    if (!speechStarted) noise = noise * 0.95 + rms * 0.05; // adapt to room noise before speech
    const threshold = vadThreshold(noise);
    if (rms > threshold) {
      if (!speechStarted) speechStarted = now;
      lastVoice = now;
      onPartial?.('🎙️ ' + '▮'.repeat(Math.min(12, Math.round(rms * 120))));
    }
    if (speechStarted && now - lastVoice > SILENCE_MS) rec.__stop(false);
    else if (!speechStarted && now - startedAt > NO_SPEECH_MS) rec.__stop(false);
    else if (now - startedAt > MAX_MS) rec.__stop(false);
  }, 60);
}

// Sound check helpers: can a recording be kept, which microphone is open, and a second
// transcription of the same recording by a stronger model (OpenAI only).
export function keepsAudio() { return !artifactDictation && !!cloudCfg; }
export function micLabel() { try { return micStream?.getAudioTracks?.()[0]?.label || ''; } catch { return ''; } }
export function secondOpinionModel() {
  if (artifactDictation || !cloudCfg || !/api\.openai\.com/.test(cloudCfg.baseUrl)) return null;
  const strong = 'gpt-4o-transcribe';
  return (cloudCfg.sttModel || 'gpt-4o-mini-transcribe') === strong ? null : strong;
}
export async function transcribeAgain(blob, model, seconds = 0) {
  const text = await transcribe(blob, extFor(blob.type), model);
  try { usageCb?.({ type: 'stt', seconds, model }); } catch {}
  return text;
}

async function transcribe(blob, ext, model, lang = 'en') {
  const fd = new FormData();
  fd.append('file', blob, `speech.${ext}`);
  fd.append('model', model || cloudCfg.sttModel || 'gpt-4o-mini-transcribe');
  fd.append('language', lang === 'ar' ? 'ar' : 'en');
  fd.append('response_format', 'json');
  fd.append('prompt', lang === 'ar' ? 'متابعة الصلاة والقرآن: الفجر، الظهر، العصر، المغرب، العشاء، جماعة، في المسجد، في وقتها، سورة.' : 'An English learner practising conversation.');
  const res = await fetch(`${cloudCfg.baseUrl}/audio/transcriptions`, { method: 'POST', headers: { authorization: `Bearer ${cloudCfg.apiKey}` }, body: fd });
  if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
  const j = await res.json();
  return (j.text || '').trim();
}

// Watches the open microphone while TTS plays; resolves true if the viewer starts talking over it.
function watchForBargeIn(stop) {
  if (!micStream || !audioCtx || !micStream.getTracks().some(t => t.readyState === 'live')) return null;
  let src, analyser, data, timer, noise = 0.01, frames = 0, done = false;
  try {
    src = audioCtx.createMediaStreamSource(micStream);
    analyser = audioCtx.createAnalyser(); analyser.fftSize = 1024; src.connect(analyser);
    data = new Float32Array(analyser.fftSize);
  } catch { return null; }
  const t0 = Date.now();
  timer = setInterval(() => {
    if (done) return;
    analyser.getFloatTimeDomainData(data);
    let sum = 0; for (let i = 0; i < data.length; i++) sum += data[i] * data[i];
    const rms = Math.sqrt(sum / data.length);
    if (Date.now() - t0 < 700) { noise = Math.max(noise, rms); return; } // learn the echo level while the voice starts
    noise = noise * 0.98 + rms * 0.02;
    const threshold = Math.max(0.035, noise * 4);
    frames = rms > threshold ? frames + 1 : 0;
    if (frames >= 5) { done = true; stop(); }
  }, 60);
  return () => { done = true; clearInterval(timer); try { src.disconnect(); } catch {} };
}

async function cloudSpeak(text, { rate = 1, onState, bargeIn = false , lang = 'en'} = {}) {
  if (!audioEl) unlockAudio();
  onState?.('speaking');
  let interrupted = false;
  try {
    const res = await fetch(`${cloudCfg.baseUrl}/audio/speech`, {
      method: 'POST',
      headers: { authorization: `Bearer ${cloudCfg.apiKey}`, 'content-type': 'application/json' },
      body: JSON.stringify({ model: cloudCfg.ttsModel || 'gpt-4o-mini-tts', voice: cloudCfg.voice || 'alloy', input: text, response_format: 'mp3', speed: rate, ...(lang === 'ar' && /gpt-4o/.test(cloudCfg.ttsModel || 'gpt-4o-mini-tts') ? { instructions: 'Recite in clear, calm Modern Standard Arabic with correct pronunciation, in a reverent tone.' } : {}) }),
    });
    if (!res.ok) throw new Error(`${res.status} ${(await res.text()).slice(0, 200)}`);
    try { usageCb?.({ type: 'tts', chars: text.length, model: cloudCfg.ttsModel || 'gpt-4o-mini-tts' }); } catch {}
    const url = URL.createObjectURL(await res.blob());
    await new Promise((resolve) => {
      let done = false, stopWatch = null, stopTrack = null;
      const end = () => { if (done) return; done = true; clearTimeout(guard); stopWatch?.(); stopTrack?.(); emitWord(null); URL.revokeObjectURL(url); resolve(); };
      emitWord(text, 0);
      stopTrack = trackWords(text, rate, () => (audioEl.duration > 0 && isFinite(audioEl.duration) ? audioEl.currentTime / audioEl.duration : null));
      audioEl.onended = end; audioEl.onerror = end; audioEl.onpause = () => { if (audioEl.ended || audioEl.currentTime === 0) end(); };
      audioEl.src = url;
      audioEl.play().catch(end);
      if (bargeIn) stopWatch = watchForBargeIn(() => { interrupted = true; try { audioEl.pause(); } catch {} end(); });
      const guard = setTimeout(end, 5000 + text.length * 90);
    });
  } catch (e) {
    console.warn('cloud tts failed, falling back to browser voice', e);
    if ('speechSynthesis' in window) await browserSpeak(text, { rate, onState, lang });
  } finally { onState?.('idle'); }
  return interrupted;
}

function cloudStopListening() {
  if (recorder && recorder.state !== 'inactive') recorder.__stop?.(true);
}
function cloudStopSpeaking() {
  try { if (audioEl) { audioEl.pause(); audioEl.currentTime = 0; } } catch {}
}
