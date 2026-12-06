// AI provider layer. Every provider exposes:
//   chat({ system, messages }) -> Promise<string>   (messages: [{role:'user'|'assistant', content}])
//   listModels() -> Promise<string[]>
// Adding a new provider = adding one entry to PROVIDERS.

export class ProviderError extends Error {
  constructor(message, { status, hint } = {}) { super(message); this.status = status; this.hint = hint; }
}

const ANTHROPIC_VERSION = '2023-06-01';

// Usage of the most recent chat call: { input, output } tokens (null when the provider reports none).
export let lastUsage = null;
function setUsage(input, output) { lastUsage = { input: Number(input) || 0, output: Number(output) || 0 }; }

async function readError(res) {
  let text = '';
  try { text = await res.text(); } catch {}
  let msg = text;
  try { const j = JSON.parse(text); msg = j.error?.message || j.message || j.error || text; } catch {}
  return typeof msg === 'string' ? msg.slice(0, 400) : JSON.stringify(msg).slice(0, 400);
}

function trimBase(url, fallback) {
  const u = (url || fallback || '').trim().replace(/\/+$/, '');
  return u;
}

async function doFetch(url, init, { provider }) {
  let res;
  try {
    res = await fetch(url, init);
  } catch (e) {
    const isLocal = /localhost|127\.0\.0\.1|192\.168\.|10\.\d+\.|^http:\/\//.test(url);
    const hint = provider === 'ollama' || isLocal
      ? 'تأكد إن Ollama شغال وإنك ضبطت OLLAMA_ORIGINS=* (ومن الموبايل OLLAMA_HOST=0.0.0.0). ولو التطبيق مفتوح على https، المتصفح بيمنع الاتصال بعنوان http.'
      : 'مفيش اتصال بالإنترنت، أو المتصفح منع الطلب (CORS).';
    throw new ProviderError('فشل الاتصال بالخادم: ' + (e.message || e), { hint });
  }
  if (!res.ok) {
    const msg = await readError(res);
    const hints = { 401: 'مفتاح الـ API غلط أو منتهي.', 403: 'المفتاح ملوش صلاحية.', 404: 'اسم الموديل أو العنوان غلط.', 429: 'وصلت لحد الاستخدام، استنى شوية.' };
    throw new ProviderError(`خطأ ${res.status}: ${msg}`, { status: res.status, hint: hints[res.status] });
  }
  return res.json();
}

export const PROVIDERS = {
  builtin: {
    id: 'builtin', label: 'Claude المدمج (داخل تطبيق Claude)', needsKey: false, needsBase: false, needsModel: false,
    available: () => !!window.__coachSample,
    async chat({ system, messages }) {
      const sample = window.__coachSample;
      if (!sample) throw new ProviderError('Claude المدمج مش متاح هنا. اختار مزوّد تاني من الإعدادات.');
      const input = messages.map((m, i) => ({
        role: m.role,
        content: i === 0 && m.role === 'user' ? `${system}\n\n---\nLEARNER MESSAGE:\n${m.content}` : m.content,
      }));
      if (input[0]?.role !== 'user') input.unshift({ role: 'user', content: system });
      try {
        const out = await sample(input, { cache: false });
        lastUsage = null; // the built-in Claude reports no token counts (and costs nothing extra)
        return out?.text ?? '';
      } catch (e) {
        const code = e?.code || '';
        if (code === 'not_granted') throw new ProviderError('مش مسموح باستخدام Claude المدمج هنا.', { hint: 'اختار مزوّد تاني من الإعدادات.' });
        if (code === 'rate_limited') throw new ProviderError('وصلت لحد الاستخدام مؤقتاً.', { hint: 'استنى دقيقة وجرب تاني.' });
        throw new ProviderError(e?.message || 'خطأ من Claude المدمج');
      }
    },
    async listModels() { return []; },
  },

  anthropic: {
    id: 'anthropic', label: 'Claude (Anthropic API)', needsKey: true, needsBase: false, needsModel: true,
    defaultModel: 'claude-sonnet-5-5',
    suggestedModels: ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5'],
    keyHelp: 'من console.anthropic.com → API Keys',
    available: () => true,
    headers(cfg) {
      return {
        'content-type': 'application/json',
        'x-api-key': cfg.apiKey || '',
        'anthropic-version': ANTHROPIC_VERSION,
        'anthropic-dangerous-direct-browser-access': 'true',
      };
    },
    async chat({ system, messages }, cfg) {
      const body = {
        model: cfg.model || this.defaultModel,
        max_tokens: 2048,
        system,
        messages: messages.map(m => ({ role: m.role, content: m.content })),
      };
      const data = await doFetch('https://api.anthropic.com/v1/messages', {
        method: 'POST', headers: this.headers(cfg), body: JSON.stringify(body),
      }, { provider: 'anthropic' });
      if (data.stop_reason === 'refusal') throw new ProviderError('الموديل رفض الرد على الطلب ده.');
      setUsage((data.usage?.input_tokens || 0) + (data.usage?.cache_read_input_tokens || 0) + (data.usage?.cache_creation_input_tokens || 0), data.usage?.output_tokens);
      return (data.content || []).filter(b => b.type === 'text').map(b => b.text).join('');
    },
    async listModels(cfg) {
      const data = await doFetch('https://api.anthropic.com/v1/models?limit=100', { headers: this.headers(cfg) }, { provider: 'anthropic' });
      return (data.data || []).map(m => m.id);
    },
  },

  openai: {
    id: 'openai', label: 'GPT (OpenAI API)', needsKey: true, needsBase: false, needsModel: true,
    defaultModel: 'gpt-4.1-mini',
    suggestedModels: ['gpt-4.1', 'gpt-4.1-mini', 'gpt-4o', 'gpt-4o-mini'],
    keyHelp: 'من platform.openai.com → API keys',
    base: 'https://api.openai.com/v1',
    available: () => true,
    async chat(args, cfg) { return openAICompatibleChat(args, { ...cfg, baseUrl: this.base }, 'openai'); },
    async listModels(cfg) { return openAICompatibleModels({ ...cfg, baseUrl: this.base }, 'openai'); },
  },

  ollama: {
    id: 'ollama', label: 'Ollama (موديل محلي)', needsKey: false, needsBase: true, needsModel: true,
    defaultBase: 'http://localhost:11434', defaultModel: 'llama3.1',
    suggestedModels: ['llama3.1', 'qwen2.5', 'gemma3', 'mistral'],
    baseHelp: 'على نفس الجهاز: http://localhost:11434 — من الموبايل: http://<IP-الكمبيوتر>:11434',
    available: () => true,
    async chat({ system, messages }, cfg) {
      const base = trimBase(cfg.baseUrl, this.defaultBase);
      const body = {
        model: cfg.model || this.defaultModel,
        stream: false,
        format: 'json',
        options: { temperature: 0.7 },
        messages: [{ role: 'system', content: system }, ...messages.map(m => ({ role: m.role, content: m.content }))],
      };
      const data = await doFetch(`${base}/api/chat`, {
        method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
      }, { provider: 'ollama' });
      setUsage(data.prompt_eval_count, data.eval_count);
      return data.message?.content || '';
    },
    async listModels(cfg) {
      const base = trimBase(cfg.baseUrl, this.defaultBase);
      const data = await doFetch(`${base}/api/tags`, {}, { provider: 'ollama' });
      return (data.models || []).map(m => m.name);
    },
  },

  custom: {
    id: 'custom', label: 'API متوافق مع OpenAI (Groq, OpenRouter, DeepSeek, LM Studio...)', needsKey: true, needsBase: true, needsModel: true,
    defaultBase: 'https://api.groq.com/openai/v1', defaultModel: '',
    suggestedModels: [],
    baseHelp: 'مثال: https://api.groq.com/openai/v1 أو https://openrouter.ai/api/v1 أو http://localhost:1234/v1',
    keyHelp: 'بعض الخدمات المحلية مش محتاجة مفتاح — سيبه فاضي',
    available: () => true,
    async chat(args, cfg) { return openAICompatibleChat(args, { ...cfg, baseUrl: trimBase(cfg.baseUrl, this.defaultBase) }, 'custom'); },
    async listModels(cfg) { return openAICompatibleModels({ ...cfg, baseUrl: trimBase(cfg.baseUrl, this.defaultBase) }, 'custom'); },
  },
};

function oaHeaders(cfg) {
  const h = { 'content-type': 'application/json' };
  if (cfg.apiKey) h['authorization'] = `Bearer ${cfg.apiKey}`;
  return h;
}

async function openAICompatibleChat({ system, messages }, cfg, provider) {
  const body = {
    model: cfg.model,
    messages: [{ role: 'system', content: system }, ...messages.map(m => ({ role: m.role, content: m.content }))],
  };
  // OpenAI only accepts json_object mode when the prompt itself mentions JSON.
  if (provider === 'openai' && /json/i.test(system)) body.response_format = { type: 'json_object' };
  const data = await doFetch(`${cfg.baseUrl}/chat/completions`, {
    method: 'POST', headers: oaHeaders(cfg), body: JSON.stringify(body),
  }, { provider });
  const msg = data.choices?.[0]?.message;
  if (!msg) throw new ProviderError('رد غير متوقع من الخادم.');
  setUsage(data.usage?.prompt_tokens, data.usage?.completion_tokens);
  return typeof msg.content === 'string' ? msg.content : (msg.content || []).map(p => p.text || '').join('');
}

async function openAICompatibleModels(cfg, provider) {
  const data = await doFetch(`${cfg.baseUrl}/models`, { headers: oaHeaders(cfg) }, { provider });
  return (data.data || []).map(m => m.id).sort();
}

export function getProvider(id) {
  return PROVIDERS[id] || PROVIDERS.anthropic;
}

export function providerList() {
  return Object.values(PROVIDERS).filter(p => p.available());
}

// Pull a JSON object out of a model reply that may contain fences or stray text.
export function extractJSON(text) {
  if (!text) return null;
  let t = String(text).trim();
  t = t.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  try { return JSON.parse(t); } catch {}
  const start = t.indexOf('{');
  const end = t.lastIndexOf('}');
  if (start >= 0 && end > start) {
    try { return JSON.parse(t.slice(start, end + 1)); } catch {}
  }
  return null;
}
