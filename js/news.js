// News timeline ("my news"): posts that match your interests, from open sources that a browser may
// read directly (no server, no key): Bluesky (search + accounts you follow), Hacker News, DEV, and
// optional RSS feeds through the rss2json bridge. X (Twitter) and Facebook are not here: X's API is
// paid and cannot be called from a browser, and Facebook has no API for reading a feed.
export const NEWS_DEFAULT_TOPICS = 'artificial intelligence, product management, startups';
export const NEWS_DEFAULT_ACCOUNTS = [
  { handle: 'techcrunch.com', name: 'TechCrunch' },
  { handle: 'theverge.com', name: 'The Verge' },
  { handle: 'technologyreview.com', name: 'MIT Technology Review' },
  { handle: 'emollick.bsky.social', name: 'Ethan Mollick' },
  { handle: 'simonwillison.net', name: 'Simon Willison' },
];
export const NEWS_SOURCES = { bsky: 'Bluesky', hn: 'Hacker News', devto: 'DEV', rss: 'RSS' };
const BSKY = 'https://public.api.bsky.app/xrpc/';
const BSKY_SEARCH = 'https://api.bsky.app/xrpc/'; // post search is not served by the public host
const BAD_LABELS = new Set(['porn', 'sexual', 'nudity', 'graphic-media', 'gore', '!hide', '!warn', 'spam']);
const DEV_TAGS = { 'artificial intelligence': 'ai', 'machine learning': 'machinelearning', 'product management': 'product', startups: 'startup', 'large language models': 'llm', programming: 'programming', design: 'design', 'ux design': 'ux', leadership: 'leadership', career: 'career', productivity: 'productivity' };

export function parseTopics(s) { return [...new Set(String(s || '').split(/[,،\n]+/).map(x => x.trim().toLowerCase()).filter(x => x.length >= 2))].slice(0, 8); }
export function parseFeeds(s) { return [...new Set(String(s || '').split(/\s+/).map(x => x.trim()).filter(x => /^https?:\/\/\S+\.\S+/.test(x)))].slice(0, 8); }

async function getJSON(url, ms = 12000) {
  const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally { clearTimeout(t); }
}
const clean = (t, max = 600) => String(t || '').replace(/<[^>]+>/g, ' ').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#0?39;|&#x27;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&nbsp;/g, ' ').replace(/&#x2F;/g, '/').replace(/[ \t]+/g, ' ').replace(/\s*\n\s*/g, '\n').trim().slice(0, max);
const host = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const noTrack = (u) => { try { const x = new URL(u); [...x.searchParams.keys()].filter(k => /^utm_|^ref$|^fbclid$/.test(k)).forEach(k => x.searchParams.delete(k)); return x.toString(); } catch { return u || ''; } };

// ---- Bluesky ----
function bskyPost(p, extra = {}) {
  if (!p?.record?.text && !p?.embed) return null;
  const labels = [...(p.labels || []), ...(p.author?.labels || [])].map(l => l.val);
  if (labels.some(v => BAD_LABELS.has(v))) return null;
  const langs = p.record.langs || [];
  if (langs.length && !langs.some(l => /^en/i.test(l))) return null;
  const e = p.embed || {}; const ext = e.external || e.media?.external;
  const imgs = e.images || e.media?.images || [];
  const rkey = String(p.uri || '').split('/').pop();
  return {
    id: 'bsky:' + p.uri, src: 'bsky', author: p.author?.displayName || p.author?.handle || '', handle: p.author?.handle || '', authorKey: 'bsky:' + (p.author?.did || p.author?.handle), avatar: p.author?.avatar || '',
    text: clean(p.record.text, 800), url: `https://bsky.app/profile/${p.author?.handle}/post/${rkey}`,
    link: ext ? { url: noTrack(ext.uri), title: clean(ext.title, 160), desc: clean(ext.description, 220), thumb: ext.thumb || '', host: host(ext.uri) } : null,
    image: imgs[0]?.thumb || '', at: Date.parse(p.record.createdAt || p.indexedAt) || Date.now(),
    likes: p.likeCount || 0, replies: p.replyCount || 0, reposts: p.repostCount || 0, ...extra,
  };
}
export async function bskySearch(topic, { cursor = '', days = 4 } = {}) {
  const u = new URL(BSKY_SEARCH + 'app.bsky.feed.searchPosts');
  u.searchParams.set('q', topic); u.searchParams.set('limit', '25'); u.searchParams.set('sort', 'top'); u.searchParams.set('lang', 'en');
  u.searchParams.set('since', new Date(Date.now() - days * 864e5).toISOString());
  if (cursor) u.searchParams.set('cursor', cursor);
  const d = await getJSON(u);
  return { cursor: d.cursor || '', posts: (d.posts || []).filter(p => !p.record?.reply).map(p => bskyPost(p, { topic })).filter(Boolean) };
}
export async function bskyAuthor(handle, { cursor = '' } = {}) {
  const u = new URL(BSKY + 'app.bsky.feed.getAuthorFeed');
  u.searchParams.set('actor', handle); u.searchParams.set('limit', '15'); u.searchParams.set('filter', 'posts_no_replies');
  if (cursor) u.searchParams.set('cursor', cursor);
  const d = await getJSON(u);
  return { cursor: d.cursor || '', posts: (d.feed || []).filter(f => !f.reason).map(f => bskyPost(f.post, { following: true })).filter(Boolean) };
}
export async function bskyFindAccounts(q) {
  const u = new URL(BSKY + 'app.bsky.actor.searchActors'); u.searchParams.set('q', q); u.searchParams.set('limit', '8');
  const d = await getJSON(u);
  return (d.actors || []).map(a => ({ handle: a.handle, name: a.displayName || a.handle, avatar: a.avatar || '', bio: clean(a.description, 120) }));
}

// ---- Hacker News (Algolia search) ----
export async function hnSearch(topic, { page = 0, days = 7 } = {}) {
  const u = new URL('https://hn.algolia.com/api/v1/search');
  u.searchParams.set('query', /\s/.test(topic) ? `"${topic}"` : topic); u.searchParams.set('advancedSyntax', 'true');
  u.searchParams.set('tags', 'story'); u.searchParams.set('hitsPerPage', '15'); u.searchParams.set('page', String(page));
  u.searchParams.set('numericFilters', `created_at_i>${Math.floor(Date.now() / 1000 - days * 86400)},points>20`);
  const d = await getJSON(u);
  return {
    cursor: page + 1 < (d.nbPages || 0) ? String(page + 1) : '',
    posts: (d.hits || []).filter(h => h.title).map(h => {
      const hn = `https://news.ycombinator.com/item?id=${h.objectID}`;
      return { id: 'hn:' + h.objectID, src: 'hn', author: 'Hacker News', handle: h.author || '', authorKey: 'hn', avatar: '', text: clean(h.title, 300), url: hn,
        link: h.url ? { url: h.url, title: '', desc: clean(h.story_text, 200), thumb: '', host: host(h.url) } : (h.story_text ? { url: hn, title: '', desc: clean(h.story_text, 220), thumb: '', host: 'news.ycombinator.com' } : null),
        image: '', at: (h.created_at_i || 0) * 1000, likes: h.points || 0, replies: h.num_comments || 0, reposts: 0, topic };
    }),
  };
}

// ---- DEV community ----
export async function devtoTop(topic) {
  const tag = DEV_TAGS[topic] || (/^[a-z0-9]+$/.test(topic) ? topic : ''); if (!tag) return { cursor: '', posts: [] };
  const d = await getJSON(`https://dev.to/api/articles?tag=${encodeURIComponent(tag)}&top=7&per_page=10`);
  return { cursor: '', posts: (Array.isArray(d) ? d : []).map(a => ({ id: 'devto:' + a.id, src: 'devto', author: a.user?.name || 'DEV', handle: a.user?.username || '', authorKey: 'devto:' + (a.user?.username || ''), avatar: a.user?.profile_image_90 || '', text: clean(a.title, 300), url: a.url,
    link: { url: a.url, title: '', desc: clean(a.description, 220), thumb: a.cover_image || a.social_image || '', host: 'dev.to' }, image: '', at: Date.parse(a.published_at) || Date.now(), likes: a.public_reactions_count || 0, replies: a.comments_count || 0, reposts: 0, topic })) };
}

// ---- any RSS feed, through the rss2json bridge (the feed itself does not allow browsers) ----
export async function rssFeed(feedUrl) {
  const d = await getJSON('https://api.rss2json.com/v1/api.json?rss_url=' + encodeURIComponent(feedUrl), 15000);
  if (d.status !== 'ok') throw new Error(d.message || 'RSS error');
  const name = clean(d.feed?.title, 60) || host(feedUrl);
  return { cursor: '', posts: (d.items || []).slice(0, 12).map(i => ({ id: 'rss:' + (i.guid || i.link), src: 'rss', author: name, handle: host(i.link || feedUrl), authorKey: 'rss:' + host(feedUrl), avatar: d.feed?.image || '', text: clean(i.title, 300), url: i.link,
    link: { url: i.link, title: '', desc: clean(i.description, 220), thumb: i.thumbnail || i.enclosure?.link || '', host: host(i.link) }, image: '', at: Date.parse(String(i.pubDate || '').replace(' ', 'T') + 'Z') || Date.now(), likes: 0, replies: 0, reposts: 0, following: true })) };
}

// One round of everything. `cursors` (from the previous round) asks for the next pages instead.
// Returns { posts, cursors, errors, asked }: a source that fails never blocks the others.
export async function loadNews({ topics = [], accounts = [], feeds = [], extra = [], cursors = null } = {}) {
  const jobs = [];
  const add = (key, run) => { if (!cursors || cursors[key]) jobs.push({ key, run: () => run(cursors ? cursors[key] : '') }); };
  for (const t of [...topics, ...extra]) {
    add('bs:' + t, (c) => bskySearch(t, { cursor: c }));
    add('hn:' + t, (c) => hnSearch(t, { page: Number(c) || 0 }));
    if (!cursors) add('dev:' + t, () => devtoTop(t));
  }
  for (const a of accounts) add('ba:' + a.handle, (c) => bskyAuthor(a.handle, { cursor: c }));
  if (!cursors) for (const f of feeds) add('rss:' + f, () => rssFeed(f));
  const res = await Promise.allSettled(jobs.map(j => j.run()));
  const posts = []; const next = {}; const errors = [];
  res.forEach((r, i) => { if (r.status === 'fulfilled') { posts.push(...r.value.posts); if (r.value.cursor) next[jobs[i].key] = r.value.cursor; } else errors.push(`${jobs[i].key}: ${r.reason?.name === 'AbortError' ? 'timeout' : r.reason?.message || r.reason}`); });
  return { posts, cursors: next, errors, asked: jobs.length };
}

// The same story often arrives from several places: keep the first copy of each post / link.
export function dedupe(posts, seen = new Set()) {
  const out = [];
  for (const p of posts) {
    const keys = [p.id, p.link?.url ? 'u:' + p.link.url.replace(/[#?].*$/, '').replace(/\/$/, '') : '', 't:' + p.text.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim().slice(0, 80)].filter(k => k.length > 4);
    if (keys.some(k => seen.has(k))) continue;
    keys.forEach(k => seen.add(k)); out.push(p);
  }
  return out;
}

// "For you" order: fresh + popular + matches what you liked before, with authors spread out.
export function rankNews(posts, { prefs = {}, words = () => [], now = Date.now() } = {}) {
  const authors = prefs.authors || {}; const kw = prefs.keywords || {};
  const scored = posts.map(p => {
    const hours = Math.max(0, (now - p.at) / 36e5);
    let s = 10 * Math.exp(-hours / (p.src === 'bsky' ? 30 : 60)) + Math.min(4, Math.log10(1 + p.likes + 2 * p.replies + p.reposts) * 1.3);
    if (p.following) s += 2; if (p.topic) s += 1;
    s += (authors[p.authorKey]?.score || 0) * 0.8;
    s += Math.max(-4, Math.min(5, words(`${p.text} ${p.link?.title || ''}`).reduce((a, w) => a + (kw[w] || 0), 0) * 0.4));
    return { p, s };
  }).sort((a, b) => b.s - a.s);
  // no more than two posts in a row from the same author
  const out = []; const wait = [];
  for (const x of scored) {
    const n = out.length;
    if (n >= 2 && out[n - 1].authorKey === x.p.authorKey && out[n - 2].authorKey === x.p.authorKey) { wait.push(x.p); continue; }
    out.push(x.p);
    for (let i = 0; i < wait.length; i++) { const m = out.length; if (!(out[m - 1].authorKey === wait[i].authorKey && out[m - 2]?.authorKey === wait[i].authorKey)) { out.push(wait.splice(i, 1)[0]); break; } }
  }
  return out.concat(wait);
}

export function timeAgo(ms, now = Date.now()) {
  const m = Math.max(0, Math.round((now - ms) / 60000));
  if (m < 1) return 'الآن'; if (m < 60) return `${m} د`;
  const h = Math.round(m / 60); if (h < 24) return `${h} س`;
  const d = Math.round(h / 24); return d < 30 ? `${d} ي` : new Date(ms).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' });
}
