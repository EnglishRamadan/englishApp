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
export const NEWS_DEFAULT_TOPICS_AR = 'الذكاء الاصطناعي, إدارة المنتجات, ريادة الأعمال, التقنية';
export const NEWS_DEFAULT_FEEDS_AR = ['https://aitnews.com/feed/', 'https://www.tech-wd.com/wd/feed/'].join('\n'); // tech sites, to match the default topics
export const NEWS_FEED_SUGGESTIONS_AR = [ // general news sites, one tap to add in the interests dialog
  { name: 'الجزيرة', url: 'https://www.aljazeera.net/aljazeerarss/a7c186be-1baa-4bd4-9d80-a84db769f779/73d0e1b4-532f-45ef-b135-bfdff8b8cab9' },
  { name: 'BBC عربي', url: 'https://feeds.bbci.co.uk/arabic/rss.xml' },
  { name: 'الشرق الأوسط', url: 'https://aawsat.com/feed' },
  { name: 'CNN بالعربية', url: 'https://arabic.cnn.com/api/v1/rss/rss.xml' },
  { name: 'فرانس 24', url: 'https://www.france24.com/ar/rss' },
];
// Ready-made sections (each one is a tab): news searches + category feeds, per language.
export const NEWS_SECTIONS = {
  egypt: { label: '🇪🇬 مصر', boost: 1.5, words: ['مصر', 'مصري', 'مصرية', 'مصريين', 'قاهرة', 'egypt', 'egyptian', 'cairo'],
    ar: { queries: ['أخبار مصر'], feeds: ['https://www.youm7.com/rss/SectionRss?SectionID=65', 'https://www.youm7.com/rss/SectionRss?SectionID=319', 'https://www.cairo24.com/rss.aspx', 'https://www.almasryalyoum.com/rss/rssfeeds'] },
    en: { queries: [], feeds: ['https://egyptindependent.com/feed/', 'https://www.dailynewsegypt.com/feed/'] } },
  saudi: { label: '🇸🇦 السعودية', boost: 1.5, words: ['سعودية', 'سعودي', 'سعوديين', 'رياض', 'مملكة', 'جدة', 'saudi', 'riyadh', 'jeddah'],
    ar: { queries: ['أخبار السعودية'], feeds: ['https://sabq.org/rss.xml', 'https://aawsat.com/feed/gulf', 'https://www.alriyadh.com/section.main.xml', 'https://www.okaz.com.sa/rssFeed/0'] },
    en: { queries: [], feeds: ['https://www.arabnews.com/rss.xml', 'https://saudigazette.com.sa/rssFeed/74'] } },
  // money & business on three levels. `always` = the big global platforms: they publish in English and
  // are shown in this section whatever the news language is.
  business: { label: '💰 مال وأعمال',
    always: { feeds: [{ url: 'https://feeds.bloomberg.com/markets/news.rss', tier: 'global' }, { url: 'https://www.cnbc.com/id/10001147/device/rss/rss.html', tier: 'global' }, { url: 'https://www.ft.com/rss/home', tier: 'global' }, { url: 'https://feeds.content.dowjones.io/public/rss/WSJcomUSBusiness', tier: 'global' }] },
    ar: { queries: [{ q: 'الاقتصاد السعودي', tier: 'local' }, { q: 'البورصة المصرية', tier: 'local' }],
      feeds: [{ url: 'https://sa.investing.com/rss/news_14.rss', tier: 'global' }, { url: 'https://asharqbusiness.com/rss.xml', tier: 'regional' }, { url: 'https://aawsat.com/feed/economy', tier: 'regional' },
        { url: 'https://www.alborsaanews.com/feed', tier: 'local' }, { url: 'https://www.youm7.com/rss/SectionRss?SectionID=297', tier: 'local' }, { url: 'https://hapijournal.com/feed/', tier: 'local' }, { url: 'https://www.okaz.com.sa/rssFeed/195', tier: 'local' }] },
    en: { queries: [], feeds: [{ url: 'https://www.arabianbusiness.com/feed', tier: 'regional' }, { url: 'https://www.thenationalnews.com/arc/outboundfeeds/rss/category/business/?outputType=xml', tier: 'regional' }, { url: 'https://enterprise.press/feed/', tier: 'local' }, { url: 'https://www.dailynewsegypt.com/category/business/feed/', tier: 'local' }] } },
  football: { label: '⚽ كورة',
    ar: { queries: ['كرة القدم', 'الدوري المصري', 'دوري روشن السعودي'], feeds: ['https://arabic.cnn.com/api/v1/rss/sport/rss.xml', 'https://aawsat.com/feed/sports', 'https://www.france24.com/ar/%D8%B1%D9%8A%D8%A7%D8%B6%D8%A9/rss'] },
    en: { queries: [], feeds: ['https://feeds.bbci.co.uk/sport/football/rss.xml'] } },
  politics: { label: '🏛️ سياسة',
    ar: { queries: [], feeds: ['https://feeds.bbci.co.uk/arabic/middleeast/rss.xml', 'https://arabic.cnn.com/api/v1/rss/middle-east/rss.xml', 'https://arabic.cnn.com/api/v1/rss/world/rss.xml', 'https://www.france24.com/ar/%D8%A7%D9%84%D8%B4%D8%B1%D9%82-%D8%A7%D9%84%D8%A3%D9%88%D8%B3%D8%B7/rss'] },
    en: { queries: [], feeds: ['https://feeds.bbci.co.uk/news/world/rss.xml', 'https://feeds.bbci.co.uk/news/politics/rss.xml'] } },
};
export const NEWS_TIERS = { global: '🌍 عالمي', regional: '🌐 إقليمي', local: '📍 محلي' };
const FEED_NAMES = { 'feeds.bloomberg.com': 'Bloomberg', 'cnbc.com': 'CNBC', 'ft.com': 'Financial Times', 'dowjones.io': 'The Wall Street Journal', 'asharqbusiness.com': 'الشرق بلومبرغ', 'investing.com': 'Investing.com', 'alborsaanews.com': 'جريدة البورصة', 'hapijournal.com': 'حابي', 'arabianbusiness.com': 'Arabian Business', 'thenationalnews.com': 'The National', 'enterprise.press': 'Enterprise', 'youm7.com': 'اليوم السابع', 'cairo24.com': 'القاهرة 24', 'almasryalyoum.com': 'المصري اليوم', 'sabq.org': 'سبق', 'okaz.com.sa': 'عكاظ', 'alriyadh.com': 'جريدة الرياض', 'arabnews.com': 'Arab News', 'saudigazette.com.sa': 'Saudi Gazette', 'dailynewsegypt.com': 'Daily News Egypt', 'arabic.cnn.com': 'CNN بالعربية', 'aawsat.com': 'الشرق الأوسط', 'france24.com': 'فرانس 24', 'feeds.bbci.co.uk/arabic': 'BBC عربي', 'feeds.bbci.co.uk/sport': 'BBC Sport', 'feeds.bbci.co.uk/news': 'BBC News', 'aljazeera.net': 'الجزيرة' };
const feedName = (u) => { const k = Object.keys(FEED_NAMES).find(x => String(u).includes(x)); return k ? FEED_NAMES[k] : ''; };
export const NEWS_SOURCES = { bsky: 'Bluesky', hn: 'Hacker News', devto: 'DEV', rss: 'RSS', web: 'بحث الأخبار' };
// Arabic or not: decides the text direction and which language filter a post belongs to
export function isArabic(t) { const s = String(t || ''); const ar = (s.match(/[\u0600-\u06FF]/g) || []).length; const la = (s.match(/[A-Za-z]/g) || []).length; return ar > 0 && ar >= la * 0.4; }
const AR_STOP = new Set('في من على إلى الى عن مع هذا هذه ذلك تلك التي الذي الذين أن ان إن كان كانت يكون بعد قبل حتى بين كل ما لا لم لن هو هي هم أو او ثم قد عند منذ خلال حول ضد غير أكثر اكثر أول اول اليوم أمس عام عبر بسبب حيث كما لكن ليس وفق نحو أي اي هناك هنا جدا فقط أيضا ايضا بشأن وذلك وهو وهي لدى ضمن دون أحد إذا اذا عاما جديد جديدة تم بها به له لها فيها فيه عليه عليها'.split(' '));
const EN_STOP = new Set('the and for with your you this that are how what why when from its can not all more new best top about into these those will just have make like really every should could would than then there their them they which while most much many some such very only also know need want after over says said amid been were was has had his her our out who but'.split(' '));
// the words of a post that are worth learning preferences from (Arabic and English)
export function newsWords(t) {
  const out = new Set();
  for (let w of String(t || '').toLowerCase().replace(/[\u064B-\u0652\u0640]/g, '').replace(/[^\p{L}\p{N}\s]/gu, ' ').split(/\s+/)) {
    if (/[\u0600-\u06FF]/.test(w)) { w = w.replace(/^(وال|بال|لل|ال)/, '').replace(/[أإآ]/g, 'ا'); if (w.length >= 3 && !AR_STOP.has(w)) out.add(w); }
    else if (w.length >= 4 && !EN_STOP.has(w)) out.add(w);
  }
  return [...out];
}
const favicon = (h) => h ? `https://icons.duckduckgo.com/ip3/${h}.ico` : '';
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
function bskyPost(p, extra = {}, want = '') {
  if (!p?.record?.text && !p?.embed) return null;
  const labels = [...(p.labels || []), ...(p.author?.labels || [])].map(l => l.val);
  if (labels.some(v => BAD_LABELS.has(v))) return null;
  const langs = p.record.langs || [];
  if (want && langs.length && !langs.some(l => new RegExp('^' + want, 'i').test(l))) return null;
  if (want && isArabic(p.record.text) !== (want === 'ar')) return null;
  const e = p.embed || {}; const ext = e.external || e.media?.external;
  const imgs = e.images || e.media?.images || [];
  const rkey = String(p.uri || '').split('/').pop();
  return {
    id: 'bsky:' + p.uri, src: 'bsky', author: p.author?.displayName || p.author?.handle || '', handle: p.author?.handle || '', authorKey: 'bsky:' + (p.author?.did || p.author?.handle), avatar: p.author?.avatar || '',
    text: clean(p.record.text, 800), url: `https://bsky.app/profile/${p.author?.handle}/post/${rkey}`,
    link: ext ? { url: noTrack(ext.uri), title: clean(ext.title, 160), desc: clean(ext.description, 220), thumb: ext.thumb || '', host: host(ext.uri) } : null,
    image: imgs[0]?.thumb || '', at: Date.parse(p.record.createdAt || p.indexedAt) || Date.now(),
    likes: p.likeCount || 0, replies: p.replyCount || 0, reposts: p.repostCount || 0, lang: isArabic(p.record.text) ? 'ar' : 'en', ...extra,
  };
}
export async function bskySearch(topic, { cursor = '', days = 4, lang = 'en' } = {}) {
  const u = new URL(BSKY_SEARCH + 'app.bsky.feed.searchPosts');
  u.searchParams.set('q', topic); u.searchParams.set('limit', '25'); u.searchParams.set('sort', 'top'); u.searchParams.set('lang', lang);
  u.searchParams.set('since', new Date(Date.now() - days * 864e5).toISOString());
  if (cursor) u.searchParams.set('cursor', cursor);
  const d = await getJSON(u);
  return { cursor: d.cursor || '', posts: (d.posts || []).filter(p => !p.record?.reply).map(p => bskyPost(p, { topic }, lang)).filter(Boolean) };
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
        image: '', at: (h.created_at_i || 0) * 1000, likes: h.points || 0, replies: h.num_comments || 0, reposts: 0, lang: 'en', topic };
    }),
  };
}

// ---- DEV community ----
export async function devtoTop(topic) {
  const tag = DEV_TAGS[topic] || (/^[a-z0-9]+$/.test(topic) ? topic : ''); if (!tag) return { cursor: '', posts: [] };
  const d = await getJSON(`https://dev.to/api/articles?tag=${encodeURIComponent(tag)}&top=7&per_page=10`);
  return { cursor: '', posts: (Array.isArray(d) ? d : []).map(a => ({ id: 'devto:' + a.id, src: 'devto', author: a.user?.name || 'DEV', handle: a.user?.username || '', authorKey: 'devto:' + (a.user?.username || ''), avatar: a.user?.profile_image_90 || '', text: clean(a.title, 300), url: a.url,
    link: { url: a.url, title: '', desc: clean(a.description, 220), thumb: a.cover_image || a.social_image || '', host: 'dev.to' }, image: '', at: Date.parse(a.published_at) || Date.now(), likes: a.public_reactions_count || 0, replies: a.comments_count || 0, reposts: 0, lang: 'en', topic })) };
}

// ---- any RSS feed, through the rss2json bridge (the feed itself does not allow browsers) ----
const rssDate = (d) => Math.min(Date.now(), Date.parse(String(d || '').replace(' ', 'T') + 'Z') || Date.parse(d) || Date.now()); // some sites stamp local time: never in the future
// The bridge is a free shared service that refuses bursts: at most 3 requests at a time, two patient
// retries when it says "busy", and each feed is kept for 20 minutes (an older copy is used if it still refuses).
let bridgeBusy = 0; const bridgeQueue = []; const bridgeCache = new Map();
function bridgeSlot() { return new Promise(res => { const go = () => { bridgeBusy++; res(); }; bridgeBusy < 3 ? go() : bridgeQueue.push(go); }); }
function bridgeDone() { bridgeBusy--; bridgeQueue.shift()?.(); }
const wait = (ms) => new Promise(r => setTimeout(r, ms));
async function rss2json(feedUrl) {
  const hit = bridgeCache.get(feedUrl);
  if (hit && Date.now() - hit.at < 20 * 60000) return hit.d;
  await bridgeSlot();
  let d;
  try {
    const url = 'https://api.rss2json.com/v1/api.json?rss_url=' + encodeURIComponent(feedUrl);
    for (let attempt = 0; ; attempt++) {
      try { d = await getJSON(url, 15000); break; }
      catch (e) { if (!/HTTP 429/.test(e.message) || attempt >= 2) { if (hit) return hit.d; throw e; } await wait(1500 * (attempt + 1)); }
    }
  } finally { bridgeDone(); }
  if (d.status !== 'ok') { if (hit) return hit.d; throw new Error(d.message || 'RSS error'); }
  bridgeCache.set(feedUrl, { at: Date.now(), d });
  return d;
}
export async function rssFeed(feedUrl, extra = {}) {
  const d = await rss2json(feedUrl);
  const site = host(d.feed?.link || feedUrl); const name = feedName(feedUrl) || clean(d.feed?.title, 60) || site;
  return { cursor: '', posts: (d.items || []).slice(0, 12).map(i => { const text = clean(i.title, 300); return { id: 'rss:' + (i.link || i.guid), src: 'rss', author: name, handle: site, authorKey: 'rss:' + host(feedUrl), avatar: d.feed?.image || favicon(site), text, url: i.link,
    link: { url: i.link, title: '', desc: clean(i.description, 220), thumb: i.thumbnail || i.enclosure?.link || '', host: host(i.link) }, image: '', at: rssDate(i.pubDate), likes: 0, replies: 0, reposts: 0, lang: isArabic(text) ? 'ar' : 'en', following: true, ...extra }; }) };
}
// ---- news search by topic (Bing News RSS through the same bridge): this is where Arabic news by interest comes from ----
export async function webNews(topic, { lang = 'ar', tag = topic } = {}) {
  const d = await rss2json(`https://www.bing.com/news/search?q=${encodeURIComponent(topic)}&format=rss&setlang=${lang}&qft=${encodeURIComponent('sortbydate="1"')}`);
  return { cursor: '', posts: (d.items || []).slice(0, 12).map(i => {
    let url = i.link || ''; try { url = new URL(url).searchParams.get('url') || url; } catch {}
    const site = host(url); const text = clean(i.title, 300);
    return { id: 'web:' + (i.guid || url), src: 'web', author: site || 'News', handle: '', authorKey: 'web:' + site, avatar: favicon(site), text, url,
      link: { url, title: '', desc: clean(i.description, 220), thumb: i.thumbnail || '', host: site }, image: '', at: rssDate(i.pubDate), likes: 0, replies: 0, reposts: 0, lang: isArabic(text) ? 'ar' : 'en', topic: tag };
  }).filter(p => p.text && (lang !== 'ar' || p.lang === 'ar')) };
}

// One round of everything. `cursors` (from the previous round) asks for the next pages instead.
// Returns { posts, cursors, errors, asked }: a source that fails never blocks the others.
export async function loadNews({ topics = [], topicsAr = [], accounts = [], feeds = [], extra = [], sections = [], cursors = null } = {}) {
  const jobs = [];
  const add = (key, run) => { if (!cursors || cursors[key]) jobs.push({ key, run: () => run(cursors ? cursors[key] : '') }); };
  for (const t of [...topics, ...extra]) {
    add('bs:' + t, (c) => bskySearch(t, { cursor: c }));
    add('hn:' + t, (c) => hnSearch(t, { page: Number(c) || 0 }));
    if (!cursors) add('dev:' + t, () => devtoTop(t));
  }
  for (const t of topicsAr) {
    if (!cursors) add('web:' + t, () => webNews(t, { lang: 'ar' }));
    add('bsa:' + t, (c) => bskySearch(t, { cursor: c, days: 10, lang: 'ar' }));
  }
  for (const a of accounts) add('ba:' + a.handle, (c) => bskyAuthor(a.handle, { cursor: c }));
  if (!cursors) for (const f of feeds) add('rss:' + f, () => rssFeed(f));
  if (!cursors) for (const sec of sections) { // { label, queries: [{ q, lang }], feeds: [] }
    const tagIt = (x) => (r) => { r.posts.forEach(p => { p.section = true; if (sec.boost) p.boost = sec.boost; if (x.tier) p.tier = x.tier; if (x.anyLang) p.anyLang = true; }); return r; };
    for (const x of sec.queries || []) add('sq:' + x.q, () => webNews(x.q, { lang: x.lang, tag: sec.label }).then(tagIt(x)));
    for (const f of sec.feeds || []) add('sf:' + f.url, () => rssFeed(f.url, { following: false, topic: sec.label }).then(tagIt(f)));
  }
  const res = await Promise.allSettled(jobs.map(j => j.run()));
  const posts = []; const next = {}; const errors = [];
  res.forEach((r, i) => { if (r.status === 'fulfilled') { posts.push(...r.value.posts); if (r.value.cursor) next[jobs[i].key] = r.value.cursor; } else errors.push(`${jobs[i].key}: ${r.reason?.name === 'AbortError' ? 'timeout' : r.reason?.message || r.reason}`); });
  return { posts, cursors: next, errors, asked: jobs.length };
}

// The same story often arrives from several places: keep the first copy of each post / link.
export function dedupe(posts, seen = new Set()) {
  const out = [];
  for (const p of posts) {
    const keys = [p.id, p.link?.url ? 'u:' + p.link.url.replace(/[#?].*$/, '').replace(/\/$/, '') : '', 't:' + p.text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().slice(0, 80)].filter(k => k.length > 6);
    if (keys.some(k => seen.has(k))) continue;
    keys.forEach(k => seen.add(k)); out.push(p);
  }
  return out;
}

// "For you" order: fresh + popular + matches what you liked before, with authors spread out.
export function rankNews(posts, { prefs = {}, words = () => [], topicWords = null, boostWords = null, now = Date.now() } = {}) {
  const authors = prefs.authors || {}; const kw = prefs.keywords || {};
  const scored = posts.map(p => {
    const hours = Math.max(0, (now - p.at) / 36e5);
    let s = 10 * Math.exp(-hours / (p.src === 'bsky' ? 30 : 60)) + Math.min(4, Math.log10(1 + p.likes + 2 * p.replies + p.reposts) * 1.3);
    if (p.following) s += p.src === 'rss' ? 1 : 2;
    if (p.topic) s += p.boost != null || p.section ? 1.5 : 2.5; // your own topics count a little more than the ready-made sections
    s += (authors[p.authorKey]?.score || 0) * 0.8;
    const ws = words(`${p.text} ${p.link?.title || ''}`);
    s += Math.max(-4, Math.min(5, ws.reduce((a, w) => a + (kw[w] || 0), 0) * 0.4));
    if (topicWords && !p.topic && ws.some(w => topicWords.has(w))) s += 1.5; // a followed source writing about one of your topics
    if (p.boost) s += p.boost; else if (boostWords && ws.some(w => boostWords.has(w))) s += 1.5; // a country you care about
    return { p, s };
  }).sort((a, b) => b.s - a.s);
  // Mix: take the best post each time, but one that repeats the topic or the author of the last few
  // picks pays for it. So a busy section (or a section with priority) shows up often, never in a block.
  const out = []; const pool = scored.slice(0, 400);
  while (pool.length) {
    const lastT = out.slice(-6).map(p => p.topic || 'follow'), lastA = out.slice(-3).map(p => p.authorKey);
    let best = 0, bestS = -Infinity;
    for (let i = 0; i < pool.length && i < 60; i++) { // the list is sorted, so the winner is near the top
      const x = pool[i]; const t = x.p.topic || 'follow';
      const v = x.s - 2.2 * lastT.filter(k => k === t).length - 2 * lastA.filter(k => k === x.p.authorKey).length;
      if (v > bestS) { bestS = v; best = i; }
    }
    out.push(pool.splice(best, 1)[0].p);
  }
  return out.concat(scored.slice(400).map(x => x.p));
}

export function timeAgo(ms, now = Date.now()) {
  const m = Math.max(0, Math.round((now - ms) / 60000));
  if (m < 1) return 'الآن'; if (m < 60) return `${m} د`;
  const h = Math.round(m / 60); if (h < 24) return `${h} س`;
  const d = Math.round(h / 24); return d < 30 ? `${d} ي` : new Date(ms).toLocaleDateString('ar-EG', { day: 'numeric', month: 'short' });
}

// ---- weather (Open-Meteo: free, no key, readable from a browser) ----
const WMO = [
  [[0], '☀️', 'صافي', 'Clear sky'], [[1], '🌤️', 'صافي غالباً', 'Mostly clear'], [[2], '⛅', 'غائم جزئياً', 'Partly cloudy'], [[3], '☁️', 'غائم', 'Overcast'],
  [[45, 48], '🌫️', 'شبورة / ضباب', 'Foggy'], [[51, 53, 55, 56, 57], '🌦️', 'رذاذ', 'Drizzle'], [[61, 63, 66], '🌧️', 'مطر', 'Rain'], [[65, 67], '🌧️', 'مطر غزير', 'Heavy rain'],
  [[71, 73, 75, 77, 85, 86], '🌨️', 'ثلج', 'Snow'], [[80, 81], '🌦️', 'زخات مطر', 'Rain showers'], [[82], '⛈️', 'زخات غزيرة', 'Heavy showers'], [[95, 96, 99], '⛈️', 'عاصفة رعدية', 'Thunderstorm'],
];
export function weatherInfo(code, isDay = true) {
  const w = WMO.find(x => x[0].includes(Number(code))) || [[], '🌡️', '—', ''];
  return { icon: !isDay && Number(code) <= 1 ? '🌙' : w[1], ar: w[2], en: w[3] };
}
export async function findCity(q) {
  const d = await getJSON(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(q)}&count=6&language=ar`);
  return (d.results || []).map(r => ({ name: r.name, where: [r.admin1, r.country].filter(x => x && x !== r.name).join('، '), lat: r.latitude, lon: r.longitude }));
}
export async function getWeather(lat, lon) {
  const u = new URL('https://api.open-meteo.com/v1/forecast');
  Object.entries({ latitude: (+lat).toFixed(2), longitude: (+lon).toFixed(2), current: 'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day',
    hourly: 'temperature_2m,weather_code,precipitation_probability', daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max', timezone: 'auto', forecast_days: '7', forecast_hours: '24' }).forEach(([k, v]) => u.searchParams.set(k, v));
  const d = await getJSON(u);
  if (d.error || !d.current) throw new Error(d.reason || 'weather error');
  const c = d.current, h = d.hourly || {}, y = d.daily || {};
  const r = (n) => n == null ? null : Math.round(n);
  return { at: Date.now(),
    now: { temp: r(c.temperature_2m), feels: r(c.apparent_temperature), humidity: r(c.relative_humidity_2m), wind: r(c.wind_speed_10m), code: c.weather_code, day: c.is_day !== 0 },
    hours: (h.time || []).map((t, i) => ({ time: t, temp: r(h.temperature_2m?.[i]), code: h.weather_code?.[i], rain: r(h.precipitation_probability?.[i]) })).slice(0, 24),
    days: (y.time || []).map((t, i) => ({ date: t, code: y.weather_code?.[i], max: r(y.temperature_2m_max?.[i]), min: r(y.temperature_2m_min?.[i]), rain: r(y.precipitation_probability_max?.[i]) })) };
}
