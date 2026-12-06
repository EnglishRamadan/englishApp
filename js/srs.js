// Spaced repetition (simplified SM-2). grade: 0 = forgot, 1 = hard, 2 = good, 3 = easy
const DAY = 86400000;

export function schedule(card, grade) {
  const c = { ...card };
  if (grade === 0) {
    c.reps = 0; c.lapses = (c.lapses || 0) + 1; c.interval = 0;
    c.ease = Math.max(1.3, (c.ease || 2.5) - 0.2);
    c.due = Date.now() + 10 * 60 * 1000; // again in 10 minutes
    return c;
  }
  const q = grade === 1 ? 3 : grade === 2 ? 4 : 5;
  c.ease = Math.max(1.3, (c.ease || 2.5) + (0.1 - (5 - q) * (0.08 + (5 - q) * 0.02)));
  c.reps = (c.reps || 0) + 1;
  if (c.reps === 1) c.interval = grade === 3 ? 3 : 1;
  else if (c.reps === 2) c.interval = grade === 3 ? 7 : 3;
  else c.interval = Math.round((c.interval || 1) * c.ease * (grade === 1 ? 0.7 : grade === 3 ? 1.3 : 1));
  c.interval = Math.max(1, Math.min(c.interval, 180));
  c.due = Date.now() + c.interval * DAY;
  return c;
}

export function dueCards(vocab, now = Date.now()) {
  return vocab.filter(v => (v.due || 0) <= now).sort((a, b) => (a.due || 0) - (b.due || 0));
}
