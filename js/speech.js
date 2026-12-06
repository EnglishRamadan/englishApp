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

export function canListen() { return !!artifactDictation || !!SR; }
export function canSpeak() { return !!artifactTTS || ('speechSynthesis' in window); }

let rec = null;
let listening = false;
export let lastRecError = null;
export function engineName() { return artifactDictation ? 'Claude dictation' : SR ? (window.SpeechRecognition ? 'SpeechRecognition' : 'webkitSpeechRecognition') : 'none'; }

// start listening; callbacks: onPartial(text), onFinal(text), onState('listening'|'idle', reason)
export async function startListening({ onPartial, onFinal, onState, onError }) {
  if (listening) return;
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
  rec.lang = 'en-US';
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
  try { rec?.stop(); } catch {}
}

export function isListening() { return listening; }

let currentUtterance = null;

function pickVoice() {
  const voices = speechSynthesis.getVoices() || [];
  const en = voices.filter(v => /^en[-_]/i.test(v.lang));
  const prefer = ['Google US English', 'Samantha', 'Daniel', 'Karen', 'Moira', 'Microsoft Aria', 'Microsoft Jenny'];
  for (const p of prefer) { const v = en.find(x => x.name.includes(p)); if (v) return v; }
  return en.find(v => v.default) || en[0] || null;
}

export async function speak(text, { rate = 0.95, onState } = {}) {
  const clean = String(text || '').replace(/\s+/g, ' ').trim().slice(0, 1900);
  if (!clean) return;
  if (artifactTTS) {
    try {
      onState?.('speaking');
      await artifactTTS.speak(clean, { language: 'en', rate });
    } catch (e) {
      // busy / viewer_stopped / not_granted: just fall through
    } finally { onState?.('idle'); }
    return;
  }
  if (!('speechSynthesis' in window)) return;
  return new Promise((resolve) => {
    try { speechSynthesis.cancel(); } catch {}
    const u = new SpeechSynthesisUtterance(clean);
    u.lang = 'en-US';
    u.rate = rate;
    const v = pickVoice();
    if (v) u.voice = v;
    let done = false;
    const finish = () => { if (done) return; done = true; clearTimeout(guard); onState?.('idle'); resolve(); };
    u.onstart = () => onState?.('speaking');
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
  if (artifactTTS) { try { artifactTTS.stop(); } catch {} return; }
  try { speechSynthesis.cancel(); } catch {}
}

// warm the voice list (Chrome loads it async)
if ('speechSynthesis' in window) {
  try { speechSynthesis.getVoices(); speechSynthesis.onvoiceschanged = () => speechSynthesis.getVoices(); } catch {}
}
