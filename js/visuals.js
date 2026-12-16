// Pictures that go with what the coach says: the model describes ONE small visual in its
// JSON reply ("visual"), and this module draws it with plain DOM (no images needed),
// plus an optional real photo from Wikimedia Commons for concrete words.

export const VISUAL_TYPES = ['scene', 'word', 'flow', 'compare', 'timeline', 'list', 'formula', 'fix'];

const str = (v, max = 40) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const emo = (v) => str(v, 16);
const arr = (v, max) => (Array.isArray(v) ? v : []).filter(Boolean).slice(0, max);
const pct = (v, d = 50) => { const n = Number(v); return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : d; };

// Clean whatever the model sent into a small, safe object (or null).
export function normalizeVisual(v) {
  if (!v || typeof v !== 'object' || !VISUAL_TYPES.includes(v.type)) return null;
  const t = v.type;
  if (t === 'scene') { const e = emo(v.emoji); return e ? { type: t, emoji: e, caption: str(v.caption, 60) } : null; }
  if (t === 'word') { const w = str(v.word, 40); return w ? { type: t, word: w, emoji: emo(v.emoji), ar: str(v.ar, 60), photo: str(v.photo, 40) } : null; }
  if (t === 'flow') { const steps = arr(v.steps, 5).map(s => ({ emoji: emo(s.emoji), label: str(s.label, 24) })).filter(s => s.emoji || s.label); return steps.length >= 2 ? { type: t, title: str(v.title, 40), steps } : null; }
  if (t === 'list') { const items = arr(v.items, 4).map(s => ({ emoji: emo(s.emoji), label: str(s.label, 30) })).filter(s => s.label); return items.length ? { type: t, title: str(v.title, 40), items } : null; }
  if (t === 'formula') { const blocks = arr(v.blocks, 6).map(b => str(b, 30)); return blocks.length ? { type: t, title: str(v.title, 40), blocks, example: str(v.example, 90) } : null; }
  if (t === 'fix') { const right = str(v.right, 140); return right ? { type: t, wrong: str(v.wrong, 140), right, tip: str(v.tip, 90), ar: str(v.ar, 140) } : null; }
  if (t === 'compare') {
    const side = (s) => s && typeof s === 'object' ? { emoji: emo(s.emoji), label: str(s.label, 24), points: arr(s.points, 3).map(p => str(p, 30)) } : null;
    const left = side(v.left), right = side(v.right);
    return left && right && (left.label || left.emoji) && (right.label || right.emoji) ? { type: t, title: str(v.title, 40), left, right } : null;
  }
  if (t === 'timeline') {
    const marks = arr(v.marks, 4).map(m => ({ at: pct(m.at), label: str(m.label, 20), emoji: emo(m.emoji) })).filter(m => m.label || m.emoji);
    const span = v.span && typeof v.span === 'object' ? { from: pct(v.span.from, 0), to: pct(v.span.to, 50), label: str(v.span.label, 24) } : null;
    if (span && span.to < span.from) [span.from, span.to] = [span.to, span.from];
    return marks.length || span ? { type: t, title: str(v.title, 40), marks, span } : null;
  }
  return null;
}

function h(tag, cls, text) { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }

// Draw a visual; `getPhoto(query)` (optional) resolves to { url, page } or null.
export function renderVisual(v, { getPhoto, compact = false } = {}) {
  v = normalizeVisual(v);
  if (!v) return null;
  const box = h('div', `vis vis--${v.type}${compact ? ' compact' : ''}`);
  box.dir = 'ltr';
  if (v.title) box.append(h('div', 'vis-title', v.title));
  if (v.type === 'scene') {
    box.append(h('div', 'vis-emoji', v.emoji));
    if (v.caption) box.append(h('div', 'vis-caption', v.caption));
  } else if (v.type === 'word') {
    const row = h('div', 'vis-word-row');
    if (v.emoji) row.append(h('div', 'vis-emoji', v.emoji));
    const txt = h('div', 'vis-word-txt'); txt.append(h('div', 'vis-word', v.word)); if (v.ar) { const ar = h('div', 'vis-ar', v.ar); ar.dir = 'rtl'; txt.append(ar); }
    row.append(txt); box.append(row);
    if (v.photo && getPhoto) {
      const fig = h('figure', 'vis-photo'); fig.hidden = true; box.append(fig);
      getPhoto(v.photo).then((p) => {
        if (!p?.url) return;
        const img = new Image(); img.alt = v.word; img.decoding = 'async'; img.referrerPolicy = 'no-referrer';
        img.onload = () => { fig.hidden = false; box.classList.add('has-photo'); };
        img.src = p.url; fig.append(img, h('figcaption', '', '📷 Wikimedia Commons'));
      }).catch(() => {});
    }
  } else if (v.type === 'formula') { // sentence pattern: blocks in order, with one example
    const row = h('div', 'vis-formula');
    v.blocks.forEach((b, i) => { const punct = /^[,?.]$/.test(b); if (i && !punct && !/^[,]$/.test(v.blocks[i - 1])) row.append(h('span', 'vis-plus', '+')); row.append(h('span', punct ? 'vis-punct' : `vis-block c${i % 4}`, b)); });
    box.append(row);
    if (v.example) box.append(h('div', 'vis-example', v.example));
  } else if (v.type === 'fix') { // wrong sentence → right sentence
    if (v.wrong) box.append(h('div', 'vis-wrong', '✗ ' + v.wrong));
    box.append(h('div', 'vis-right', '✓ ' + v.right));
    if (v.tip) box.append(h('div', 'vis-tip', '💡 ' + v.tip));
    if (v.ar) { const ar = h('div', 'vis-ar', v.ar); ar.dir = 'rtl'; box.append(ar); }
  } else if (v.type === 'flow') {
    const row = h('div', 'vis-flow');
    v.steps.forEach((s, i) => {
      if (i) row.append(h('div', 'vis-arrow', '→'));
      const st = h('div', 'vis-step'); if (s.emoji) st.append(h('div', 'vis-emoji', s.emoji)); if (s.label) st.append(h('div', 'vis-label', s.label));
      row.append(st);
    });
    box.append(row);
  } else if (v.type === 'list') {
    const grid = h('div', 'vis-list');
    v.items.forEach((s) => { const it = h('div', 'vis-item'); it.append(h('span', 'vis-emoji', s.emoji || '•'), h('span', 'vis-label', s.label)); grid.append(it); });
    box.append(grid);
  } else if (v.type === 'compare') {
    const row = h('div', 'vis-compare');
    for (const [k, s] of [['a', v.left], ['b', v.right]]) {
      const col = h('div', `vis-side ${k}`);
      if (s.emoji) col.append(h('div', 'vis-emoji', s.emoji));
      if (s.label) col.append(h('div', 'vis-label', s.label));
      if (s.points.length) { const ul = h('ul'); s.points.forEach(p => ul.append(h('li', '', p))); col.append(ul); }
      row.append(col);
      if (k === 'a') row.append(h('div', 'vis-vs', 'vs'));
    }
    box.append(row);
  } else if (v.type === 'timeline') {
    const tl = h('div', 'vis-timeline');
    const bar = h('div', 'vis-bar'); tl.append(bar);
    for (const [at, label] of [[2, 'past'], [50, 'now'], [98, 'future']]) { const t = h('div', `vis-tick${at === 50 ? ' now' : ''}`, label); t.style.left = at + '%'; tl.append(t); }
    if (v.span) {
      const sp = h('div', 'vis-span'); sp.style.left = v.span.from + '%'; sp.style.width = Math.max(2, v.span.to - v.span.from) + '%';
      if (v.span.label) sp.append(h('span', 'vis-span-label', v.span.label));
      tl.append(sp);
    }
    v.marks.forEach((m) => {
      const mk = h('div', 'vis-mark'); mk.style.left = Math.max(6, Math.min(94, m.at)) + '%';
      if (m.emoji) mk.append(h('div', 'vis-emoji', m.emoji));
      mk.append(h('div', 'vis-dot'));
      if (m.label) mk.append(h('div', 'vis-label', m.label));
      tl.append(mk);
    });
    box.append(tl);
  }
  return box;
}

// ---- real photos (Wikimedia Commons: free, no key, CORS with origin=*) ----
const photoMem = new Map();
export function makePhotoFinder({ load, save } = {}) {
  let disk = null;
  const cacheGet = (k) => { if (photoMem.has(k)) return photoMem.get(k); disk = disk || (load?.() || {}); return disk[k]; };
  const cacheSet = (k, v) => {
    photoMem.set(k, v); disk = disk || (load?.() || {}); disk[k] = v;
    const keys = Object.keys(disk); if (keys.length > 200) keys.slice(0, keys.length - 200).forEach(x => delete disk[x]);
    try { save?.(disk); } catch {}
  };
  const inflight = new Map();
  return function getPhoto(query) {
    const k = str(query, 40).toLowerCase();
    if (!k) return Promise.resolve(null);
    const hit = cacheGet(k);
    if (hit !== undefined) return Promise.resolve(hit);
    if (!inflight.has(k)) inflight.set(k, fetchPhoto(k).finally(() => inflight.delete(k)));
    return inflight.get(k);
  };
  async function fetchPhoto(k) {
    const u = new URL('https://commons.wikimedia.org/w/api.php');
    Object.entries({ action: 'query', format: 'json', origin: '*', generator: 'search', gsrsearch: `${k} filetype:bitmap`, gsrnamespace: '6', gsrlimit: '6', prop: 'imageinfo', iiprop: 'url|mime', iiurlwidth: '640' }).forEach(([a, b]) => u.searchParams.set(a, b));
    const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 5000);
    try {
      const res = await fetch(u, { signal: ctl.signal });
      if (!res.ok) return null;
      const data = await res.json();
      const pages = Object.values(data?.query?.pages || {}).sort((a, b) => (a.index || 0) - (b.index || 0));
      const pick = pages.map(p => p.imageinfo?.[0]).find(i => i && /image\/(jpeg|png|webp)/.test(i.mime || '') && (i.thumburl || i.url));
      const out = pick ? { url: pick.thumburl || pick.url, page: pick.descriptionurl || '' } : null;
      cacheSet(k, out);
      return out;
    } catch { return null; } // offline or blocked: no photo, the drawing still shows
    finally { clearTimeout(timer); }
  }
}
