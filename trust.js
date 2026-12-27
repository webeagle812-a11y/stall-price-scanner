// How far a result can be trusted. Fixed rules, so the page never shows more certainty than the evidence supports.

// Where the maker and the date are usually found. Used in the questions to Claude and as photo advice for the person.
const MARKS = {
  furniture: 'label or stamp under the seat, inside a drawer or on the back; screws and joints', lighting: 'label on the base or socket, plug and cable',
  electronics: 'type plate on the back or underneath, with model and serial number', computers: 'model number on the back or underneath, settings page showing model and storage',
  cameras: 'name on the top plate, lens ring text, serial number', games: 'label underneath with model and serial number, copyright year on the cartridge or disc',
  tools: 'type plate with model and year of manufacture, battery label', toys: 'maker, scale and country marked underneath, copyright year, box end',
  books: 'title page and the copyright page with edition and year', music: 'record label with catalogue number, back of the sleeve, run-out groove',
  instruments: 'headstock, serial number, label inside the body', clothing: 'brand label, care label and size label', shoes: 'size label inside with style code, sole, box label',
  bags: 'brand stamp, serial or date code inside, zip pulls, lining', jewellery: 'hallmarks inside the band or on the clasp, maker mark',
  watches: 'dial, case back, reference and serial number, movement if it opens', coins: 'both sides, sharp and straight, with the year and mint mark',
  art: 'signature, edition number, the whole back with labels', ceramics: 'mark on the base', glass: 'mark or sticker on the base, pontil mark',
  metalware: 'hallmarks or plate marks on the base or handle', kitchen: 'stamp or type plate on the base', sports: 'model name, size and production label',
  bikes: 'frame badge, serial number under the bottom bracket, gears', vehicles: 'type plate, papers, part number, mileage', garden: 'type plate or casting mark',
  baby: 'approval label with date, model label', militaria: 'maker and unit marks, back side, lining or blade base',
  collectables: 'number, series and copyright line, corners and back', other: 'any label, number, stamp or date, usually underneath or on the back'
};
// Things that work or do not. The value of a broken one is a rough rule, shown as such.
const RUNS = ['lighting', 'electronics', 'computers', 'cameras', 'games', 'tools', 'watches', 'kitchen', 'bikes', 'vehicles', 'instruments', 'garden', 'toys'];
const BROKEN = .35, ASKING = .8;
// Kinds that are copied often: a photo alone never proves these are genuine.
const COPIED = ['watches', 'bags', 'shoes', 'clothing', 'jewellery', 'coins', 'art', 'militaria', 'collectables'];

const plain = s => String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
const sameName = (a, b) => { a = plain(a); b = plain(b); return !!a && !!b && (a.includes(b) || b.includes(a)); };

/* Brand: "you" (typed by the person), "read" (name legible on the item, or a clear logo), "likely" (only looks like it), "" (none) */
function brandState(i) {
  if (!i.br) return '';
  if (i.brOwn) return 'you';
  if (i.bs < 70) return 'likely';
  if (i.bp === 'text') return plain(i.br).length > 1 && plain(i.text).includes(plain(i.br)) ? 'read' : 'likely';
  return i.bp === 'logo' ? 'read' : 'likely';
}
const brandText = i => ({ you: i.br, read: i.br, likely: `Possibly ${i.br}`, '': '' })[brandState(i)];

/* Age: years are kept as numbers, so they can be checked and compared. */
const NOW = () => new Date().getFullYear();
function years(from, to) {
  let a = Math.round(Number(from)), b = Math.round(Number(to)); const y = NOW();
  const ok = v => Number.isFinite(v) && v !== 0 && v >= -3000 && v <= y;
  if (from == null || from === '' || !ok(a)) a = null; if (to == null || to === '' || !ok(b)) b = null;
  if (a == null && b == null) return [null, null];
  a ??= b; b ??= a; return a <= b ? [a, b] : [b, a];
}
const yr = v => v < 0 ? `${-v} BC` : String(v);
function ageText(i) {
  if (i.y1 == null) return '';
  const span = i.y1 === i.y2 ? yr(i.y1) : `${yr(i.y1)} to ${yr(i.y2)}`;
  return i.yOwn || (i.ap === 'date' && i.y1 === i.y2) ? span : `about ${span}`;
}
function oldText(i) {
  if (i.y1 == null) return '';
  const a = Math.max(0, NOW() - i.y2), b = NOW() - i.y1;
  return b < 1 ? 'less than a year old' : a === b ? `${b} year${b === 1 ? '' : 's'} old` : `${a} to ${b} years old`;
}
const AGEPROOF = { date: 'a date or dated mark on it', model: 'the years this model was made', style: 'style, material and construction only', none: 'a general impression only' };

/* Value: worked out here from the listings, not taken from Claude's own guess. */
function valueFrom(comps) {
  let c = comps.map(x => {
    const t = Date.parse(x.date), old = Number.isFinite(t) && Date.now() - t > 730 * 864e5;
    return { x, p: x.price * (x.sold ? 1 : ASKING) * ({ better: .8, worse: 1.2 }[x.state] || 1), w: ({ exact: 3, loose: 1 }[x.match] || 2) * (x.sold ? 2 : 1) * (old ? .5 : 1) };
  }).filter(k => k.p > 0);
  if (!c.length) return null;
  const good = c.filter(k => k.x.match !== 'loose'); if (good.length >= 2) c = good;
  const mid = a => { a = [...a].sort((m, n) => m.p - n.p); const h = a.reduce((s, k) => s + k.w, 0) / 2; let s = 0; for (let n = 0; n < a.length; n++) { s += a[n].w; if (s > h) return a[n].p; if (s === h) return (a[n].p + (a[n + 1] || a[n]).p) / 2; } return a.at(-1).p; };
  if (c.length >= 4) { const m = mid(c), keep = c.filter(k => k.p < m * 3 && k.p > m / 3); if (keep.length >= 3) c = keep; }
  const sum = c.reduce((s, k) => s + k.w, 0), ty = c.length < 3 ? Math.exp(c.reduce((s, k) => s + Math.log(k.p) * k.w, 0) / sum) : mid(c);
  const p = c.map(k => k.p).sort((a, b) => a - b), loose = c.every(k => k.x.match === 'loose');
  const cutEnds = p.length >= 6 ? 1 : 0, room = loose || c.length === 1 ? .45 : c.length === 2 ? .3 : .2;
  return { lo: Math.min(p[cutEnds], ty * (1 - room)), ty, hi: Math.max(p.at(-1 - cutEnds), ty * (1 + room)), used: c.map(k => k.x.url) };
}
// Working state is applied on top of the plain value, so changing it never piles up.
function settle(i) {
  if (i.st === 'own') return i;
  const r = i.raw ||= { lo: i.lo, ty: i.ty, hi: i.hi }, runs = RUNS.includes(kindOf(i.cat));
  const f = runs && i.works === 'Not working' ? BROKEN : 1;
  i.lo = r.lo * f * (runs && i.works === 'Not known' ? .6 : 1); i.ty = r.ty * f; i.hi = r.hi * f;
  return i;
}

/* Second, independent reading: does it tell the same story? */
function compareReadings(i, o) {
  const diff = [], a = brandState(i), b = brandState(o);
  if (i.br && o.br ? !sameName(i.br, o.br) && (a === 'read' || b === 'read') : (a === 'read') !== (b === 'read') && (a === 'read' || b === 'read')) diff.push(o.br ? `brand ${o.br}` : 'no readable brand');
  const words = s => new Set(String(s).toLowerCase().split(/[^\p{L}\p{N}]+/u).filter(w => w.length > 3));
  const w = words(i.n + ' ' + i.q); if (kindOf(i.cat) !== kindOf(o.cat) && ![...words(o.n)].some(x => w.has(x))) diff.push(o.n);
  if (i.y1 != null && o.y1 != null && (o.y1 > i.y2 + 15 || o.y2 < i.y1 - 15)) diff.push(`made ${ageText(o)}`);
  if (i.ty > 20 && o.ty > 0 && (o.ty > i.ty * 4 || o.ty < i.ty / 4)) diff.push('a very different value');
  return diff;
}

/* Trust: high, medium or low, always with the reasons. */
function trust(i) {
  if (i.st === 'own') return { level: 'own', label: 'Your price', pro: ['You set this price.'], con: [], todo: '' };
  const pro = [], con = [], kind = kindOf(i.cat), b = brandState(i), used = (i.comps || []).filter(c => !i.used || i.used.includes(c.url));
  const near = used.filter(c => c.match !== 'loose'), sold = near.filter(c => c.sold).length;
  let low = false, high = true, test = false; const bad = t => { con.push(t); high = false; };
  if (i.st !== 'live') { bad('No comparable listing backs this price yet.'); low = true; }
  else {
    if (sold) pro.push(`${sold} sold price${sold > 1 ? 's' : ''} for the same or a very similar item.`);
    if (near.length >= 3) pro.push(`${near.length} close comparables.`);
    if (!near.length) { bad('Only loosely similar listings were found.'); low = true; }
    else if (used.length === 1) { bad('Only one comparable listing.'); low = true; }
    else if (near.length < 3) bad('Fewer than three close comparables.');
    if (near.length && sold < 2) bad(sold ? 'Only one of them is a sold price.' : 'Based on asking prices; real sales are often lower.');
    if (i.raw && i.raw.hi > i.raw.lo * 4) bad('The comparable prices are far apart.');
    if (i.guess > 0 && i.raw && (i.guess > i.raw.ty * 2.5 || i.guess < i.raw.ty / 2.5)) bad("Claude's own estimate is far from the listings.");
  }
  if (i.c < 50) { bad('The item itself is not clearly identified.'); low = true; } else if (i.c < 75) bad('The identification is not certain.'); else pro.push('Clearly identified.');
  if (b === 'read') pro.push(`${i.br} ${i.bp === 'logo' ? 'logo' : 'name'} visible on the item.`);
  if (b === 'you') pro.push('You confirmed the brand.');
  if (b === 'likely') bad(`${i.br} is a guess from the look; no readable mark.`);
  if (i.second?.ok) pro.push('A second, separate reading agrees.');
  if (i.second && !i.second.ok) { bad(`A second reading differs: ${i.second.diff.join(', ')}.`); low = true; }
  if (COPIED.includes(kind) && i.st === 'live' && i.ty >= 100 && !i.genuine) bad('Often copied. A photo cannot prove it is genuine.');
  if (RUNS.includes(kind) && i.works === 'Not known' && i.ty >= 20) { bad('Not tested; the price assumes it works.'); if (con.length === 1) test = true; }
  const level = low ? 'low' : high ? 'high' : 'medium';
  return { level, label: { low: 'Low trust', medium: 'Medium trust', high: 'High trust' }[level], pro, con, todo: level === 'high' ? '' : test ? 'test it if you can, then set Working below' : 'add sharp close-up photos. Look here: ' + MARKS[kind] };
}
// The most to pay: a smaller share of what is left when the price is less certain.
const SHARE = { high: .5, own: .5, medium: .4, low: .25 };
