// Sound check for S and T: the learner reads "The word is ___." and we compare what the
// speech engine heard with the word on screen. Each word targets one position of the
// sound, and lists the words it turns into when the sound goes wrong.

export const SOUND_GROUPS = {
  s: { label: 'S في أول الكلمة', tip: 'الـ \u2066S\u2069 هوا مستمر (سسس) من غير صوت من الزور. لو اتسمعت \u2066Z\u2069 يبقى بتطلّع صوت معاها.' },
  's-end': { label: 'S في آخر الكلمة', tip: 'كمّل الـ \u2066S\u2069 لآخرها وماتقطعهاش: \u2066bu\u2011sss\u2069. خليها هوا بس، من غير صوت من الزور عشان ماتتسمعش \u2066Z\u2069.' },
  's-cl': { label: 'S جنب حروف ساكنة', tip: 'انطق الحروف ورا بعض من غير حرف متحرك بينهم: \u2066s\u2011t\u2011reet\u2069 و \u2066tes\u2011t\u2011s\u2069. قولها ببطء الأول وبعدين سرّع.' },
  t: { label: 'T في أول الكلمة', tip: 'الـ \u2066T\u2069 الإنجليزي لسانك فيه على اللثة ورا السنان (مش على السنان) وبيطلع معاه نفخة هوا. حط إيدك قدام بقك وقول \u2066time\u2069: لازم تحس بالهوا، من غيره بتتسمع \u2066dime\u2069.' },
  't-end': { label: 'T في آخر الكلمة', tip: 'ماتبلعش الـ \u2066T\u2069 في الآخر: اقفل الكلمة بلسانك على اللثة \u2066ha\u2011t\u2069، ومن غير صوت من الزور عشان ماتتسمعش \u2066had\u2069.' },
  't-cl': { label: 'T في آخر مجموعة حروف', tip: 'في \u2066asked\u2069 و \u2066next\u2069 في حرفين أو تلاتة ورا بعض في الآخر: \u2066as\u2011k\u2011t\u2069 و \u2066nek\u2011s\u2011t\u2069. انطقهم كلهم ببطء من غير ما تحط حرف متحرك.' },
  th: { label: 'صوت TH (بيتلخبط مع S و T)', tip: 'حط طرف لسانك بين سنانك وانفخ هوا، زي حرف (ث) في «ثلاثة»: \u2066think\u2069 مش \u2066sink\u2069 ولا \u2066tink\u2069.' },
};

export const SOUND_TRAPS = {
  'th-s': 'الـ TH اتسمعت S',
  'th-t': 'الـ TH اتسمعت T',
  'th-f': 'الـ TH اتسمعت F',
  's-th': 'الـ S اتسمعت TH',
  't-th': 'الـ T اتسمعت TH',
  's-z': 'الـ S اتسمعت Z',
  's-f': 'الـ S اتسمعت F',
  't-d': 'الـ T اتسمعت D',
  'drop-s': 'الـ S ما اتسمعتش',
  'drop-t': 'الـ T ما اتسمعتش',
  cluster: 'حرف من الحروف الساكنة وقع',
  other: 'اتسمعت كلمة تانية خالص',
};

// word: what the learner reads. ok: other spellings that mean the same sound was heard.
// has: a spelling test for "the target sound is there" when another word was heard.
// traps: the words the target becomes when the sound goes wrong.
export const SOUND_ITEMS = [
  { id: 'sun', word: 'sun', group: 's', ok: ['son'], has: /^s(?!h)/, traps: { fun: 's-f', thumb: 's-th', zone: 's-z' } },
  { id: 'sink', word: 'sink', group: 's', ok: ['sync'], has: /^s(?!h)/, traps: { think: 's-th', thing: 's-th', zinc: 's-z', fink: 's-f' } },
  { id: 'bus', word: 'bus', group: 's-end', ok: ['buss'], has: /(s|ce)$/, traps: { buzz: 's-z', but: 'drop-s', bath: 's-th', buff: 's-f', bug: 'drop-s', bud: 'drop-s' } },
  { id: 'price', word: 'price', group: 's-end', ok: [], has: /(ce|ss|se)$/, traps: { prize: 's-z', pry: 'drop-s', pride: 'drop-s', pries: 's-z' } },
  { id: 'street', word: 'street', group: 's-cl', ok: ['streets'], has: /^str/, traps: { treat: 'drop-s', tree: 'drop-s', three: 'drop-s' } },
  { id: 'tests', word: 'tests', group: 's-cl', ok: [], has: /sts$/, traps: { test: 'drop-s', text: 'cluster', texts: 'cluster', tess: 'cluster', tes: 'cluster' } },
  { id: 'think', word: 'think', group: 'th', ok: ['thing', 'thinks'], has: /^th/, traps: { sink: 'th-s', sync: 'th-s', sing: 'th-s', zinc: 'th-s', tink: 'th-t', tank: 'th-t', fink: 'th-f' } },
  { id: 'mouth', word: 'mouth', group: 'th', ok: ['mouths'], has: /th$/, traps: { mouse: 'th-s', moss: 'th-s', mount: 'th-t', mout: 'th-t', mouf: 'th-f' } },
  { id: 'time', word: 'time', group: 't', ok: ['thyme', 'times'], has: /^t(?!h)/, traps: { dime: 't-d', dine: 't-d', die: 't-d' } },
  { id: 'tea', word: 'tea', group: 't', ok: ['tee', 't'], has: /^t(?!h)/, traps: { d: 't-d', dee: 't-d', the: 't-th', he: 'drop-t', e: 'drop-t' } },
  { id: 'tree', word: 'tree', group: 't', ok: ['trees'], has: /^tr/, traps: { three: 't-th', free: 'other' } },
  { id: 'hat', word: 'hat', group: 't-end', ok: [], has: /[^h]t$/, traps: { had: 't-d', have: 'drop-t', has: 'drop-t', ha: 'drop-t', hah: 'drop-t' } },
  { id: 'seat', word: 'seat', group: 't-end', ok: [], has: /t$/, traps: { seed: 't-d', see: 'drop-t', sea: 'drop-t', c: 'drop-t', seal: 'drop-t' } },
  { id: 'asked', word: 'asked', group: 't-cl', ok: [], has: /ked$/, traps: { ask: 'drop-t', asks: 'cluster', ass: 'cluster', as: 'cluster' } },
  { id: 'next', word: 'next', group: 't-cl', ok: [], has: /xt$/, traps: { neck: 'cluster', necks: 'drop-t', nest: 'cluster', net: 'cluster' } },
  { id: 'three', word: 'three', group: 'th', ok: [], has: /^thr/, traps: { tree: 'th-t', free: 'th-f', series: 'th-s' } },
  { id: 'thank', word: 'thank', group: 'th', ok: ['thanks'], has: /^th/, traps: { tank: 'th-t', tanks: 'th-t', sank: 'th-s', sunk: 'th-s', sang: 'th-s' } },
];

export const soundSentence = (item) => `The word is ${item.word}.`;

const CARRIER = new Set(['the', 'word', 'words', 'world', 'is', 'was', 'a', 'an', 'and', 'uh', 'um']);
const DIGITS = { 2: 'two', 3: 'three', 10: 'ten' };

export function soundWords(text) {
  return String(text || '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').split(/\s+/).filter(Boolean).map(w => DIGITS[w] || w);
}

// → { ok, heard, trap, near, empty }
export function judgeSound(item, text) {
  const words = soundWords(text);
  if (!words.length) return { ok: false, heard: '', trap: null, empty: true };
  const okSet = new Set([item.word, ...(item.ok || [])]);
  if (words.some(w => okSet.has(w))) return { ok: true, heard: item.word };
  // the carrier sentence is dropped; "the" stays only when it is a trap for this word
  const rest = words.filter(w => !CARRIER.has(w) || (item.traps[w] && w !== 'the'));
  const tail = words[words.length - 1];
  const hit = rest.find(w => item.traps[w]) || (item.traps[tail] ? tail : null);
  if (hit) return { ok: false, heard: hit, trap: item.traps[hit] };
  if (!rest.length) return { ok: false, heard: '', trap: null, empty: true }; // only the carrier sentence came through
  const heard = rest[rest.length - 1];
  if (item.has.test(heard)) return { ok: true, near: true, heard };
  return { ok: false, heard, trap: 'other' };
}

// results: { [itemId]: { ok, heard, trap, second: { ok, heard } | null } }
// → { kind: 'none'|'good'|'engine'|'th'|'mic'|'mixed', done, right, misses, weak, engine, groups }
// A miss that a stronger engine heard right counts against the engine, not the speaker.
export function soundVerdict(results) {
  const rows = SOUND_ITEMS.filter(i => results[i.id]).map(i => ({ item: i, r: results[i.id] }));
  const groups = {};
  for (const { item, r } of rows) {
    const g = groups[item.group] || (groups[item.group] = { key: item.group, total: 0, right: 0, misses: [] });
    g.total++;
    if (r.ok) g.right++; else g.misses.push({ word: item.word, heard: r.heard, trap: r.trap, second: r.second || null });
  }
  const done = rows.length, right = rows.filter(x => x.r.ok).length, misses = done - right;
  const missRows = rows.filter(x => !x.r.ok);
  const engine = missRows.filter(x => x.r.second?.ok).length;       // a stronger engine heard it right
  const own = missRows.filter(x => !x.r.second?.ok);
  const thMiss = own.filter(x => x.item.group === 'th').length;
  const vague = own.filter(x => x.r.trap === 'other' || x.r.trap === 's-f' || x.r.trap === 's-th' || x.r.trap === 't-th' || !x.r.heard).length;
  const weak = Object.values(groups).filter(g => g.misses.filter(m => !m.second?.ok).length >= Math.max(1, Math.ceil(g.total / 2))).map(g => g.key);
  let kind;
  if (!done) kind = 'none';
  else if (engine >= 2 && engine >= misses * 0.6) kind = 'engine';
  else if (own.length >= done * 0.6 || (own.length >= 4 && vague >= own.length * 0.6)) kind = 'mic';
  else if (thMiss >= 2 && own.length - thMiss <= 1) kind = 'th';
  else if (own.length <= Math.floor(done * 0.12)) kind = 'good';
  else kind = 'mixed';
  return { kind, done, right, misses, weak, engine, groups };
}
