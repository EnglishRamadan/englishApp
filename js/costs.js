// Cost tracking: default prices per model (USD), resolution with user overrides, and accounting helpers.
// Prices are approximate list prices; the user can override them in settings.

export const CHAT_PRICES = [ // [pattern, $ per 1M input tokens, $ per 1M output tokens]
  [/claude-opus-5-5/, 4, 20], [/claude-opus-5/, 5, 25], [/claude-opus-4/, 5, 25],
  [/claude-sonnet-5-5/, 2, 10], [/claude-sonnet-5/, 2, 10], [/claude-sonnet-4-6/, 3, 15], [/claude-sonnet-4/, 3, 15],
  [/claude-haiku-5-5/, 0.1, 0.5], [/claude-haiku-4/, 1, 5], [/claude-fable|claude-mythos/, 8, 40],
  [/gpt-4\.1-nano/, 0.1, 0.4], [/gpt-4\.1-mini/, 0.4, 1.6], [/gpt-4\.1/, 2, 8],
  [/gpt-4o-mini/, 0.15, 0.6], [/gpt-4o/, 2.5, 10],
  [/gpt-5-nano/, 0.05, 0.4], [/gpt-5-mini/, 0.25, 2], [/gpt-5/, 1.25, 10],
  [/o4-mini|o3-mini/, 1.1, 4.4], [/\bo3\b/, 2, 8],
  [/llama|qwen|gemma|mistral|phi|deepseek-r1:|:\d+b/, 0, 0], // local models
];
export const STT_PRICES = [ // [pattern, $ per minute]
  [/gpt-4o-mini-transcribe/, 0.003], [/gpt-4o-transcribe/, 0.006], [/whisper/, 0.006], [/distil/, 0.002],
];
export const TTS_PRICES = [ // [pattern, $ per 1K characters]
  [/gpt-4o-mini-tts/, 0.017], [/tts-1-hd/, 0.03], [/tts-1/, 0.015],
];

function lookup(table, model, idx) {
  const m = (model || '').toLowerCase();
  for (const row of table) if (row[0].test(m)) return row[idx];
  return null;
}
const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };

// Resolve effective prices: user override first, then the table, then a conservative default.
export function resolvePrices(settings, chatModel, providerId) {
  const o = settings.prices || {};
  const free = providerId === 'ollama' || providerId === 'builtin';
  return {
    chatIn: num(o.chatIn) ?? (free ? 0 : lookup(CHAT_PRICES, chatModel, 1) ?? 1),
    chatOut: num(o.chatOut) ?? (free ? 0 : lookup(CHAT_PRICES, chatModel, 2) ?? 4),
    sttMin: num(o.sttMin) ?? lookup(STT_PRICES, settings.sttModel, 1) ?? 0.006,
    ttsK: num(o.ttsK) ?? lookup(TTS_PRICES, settings.ttsModel, 1) ?? 0.015,
    chatAuto: num(o.chatIn) === null && num(o.chatOut) === null,
  };
}

export function emptyUsage() {
  return { cost: 0, chatCost: 0, sttCost: 0, ttsCost: 0, inputTokens: 0, outputTokens: 0, sttSeconds: 0, ttsChars: 0, calls: 0 };
}

export function addChatUsage(u, tokens, prices) {
  const c = (tokens.input * prices.chatIn + tokens.output * prices.chatOut) / 1e6;
  u.inputTokens += tokens.input; u.outputTokens += tokens.output; u.calls += 1;
  u.chatCost += c; u.cost += c;
  return c;
}
export function addSttUsage(u, seconds, prices) {
  const c = (seconds / 60) * prices.sttMin;
  u.sttSeconds += seconds; u.sttCost += c; u.cost += c;
  return c;
}
export function addTtsUsage(u, chars, prices) {
  const c = (chars / 1000) * prices.ttsK;
  u.ttsChars += chars; u.ttsCost += c; u.cost += c;
  return c;
}

export function fmtUSD(v) {
  if (!v) return '$0.00';
  if (v < 0.01) return '$' + v.toFixed(4);
  if (v < 1) return '$' + v.toFixed(3);
  return '$' + v.toFixed(2);
}
export function fmtLocal(v, settings) {
  const r = num(settings.fxRate);
  if (!r || !v) return '';
  const x = v * r;
  return (x < 1 ? x.toFixed(2) : x < 100 ? x.toFixed(1) : Math.round(x).toString()) + ' ' + (settings.fxLabel || '');
}
export function fmtDuration(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  const m = Math.floor(s / 60);
  return m ? `${m} د ${s % 60} ث` : `${s} ث`;
}
