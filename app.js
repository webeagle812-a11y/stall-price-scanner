{
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
const num = (v, d = 0) => { const n = typeof v === 'string' ? parseFloat(v) : v; return Number.isFinite(n) && n >= 0 ? n : d; };
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));

const MARKETS = {
  SI: ['Slovenia', 'EUR', 'bolha.com, eBay.de, Catawiki, Chrono24'], HR: ['Croatia', 'EUR', 'Njuškalo, eBay.de, Catawiki'],
  DE: ['Germany', 'EUR', 'Kleinanzeigen, eBay.de, Catawiki'], AT: ['Austria', 'EUR', 'willhaben, eBay.at, Catawiki'],
  IT: ['Italy', 'EUR', 'Subito, eBay.it, Catawiki'], FR: ['France', 'EUR', 'Leboncoin, eBay.fr, Catawiki'],
  GB: ['United Kingdom', 'GBP', 'eBay.co.uk, Gumtree'], CH: ['Switzerland', 'CHF', 'Ricardo, Tutti'],
  US: ['United States', 'USD', 'eBay.com, WorthPoint, Mercari']
};
$('market').innerHTML = Object.entries(MARKETS).map(([k, m]) => `<option value="${k}">${m[0]} (${m[1]})</option>`).join('');

let photo = null;          // canvas holding the full photo
let items = [], sel = null, zoom = 1, busy = null, cur = 'EUR', isExample = false, failed = [], nextId = 1;
let sample = null, limits = null, downloads = null, lastSeen = '';

const money = n => {
  try { return new Intl.NumberFormat('en-IE', { style: 'currency', currency: cur, maximumFractionDigits: 0 }).format(Math.round(n)); }
  catch { return Math.round(n) + ' ' + cur; }
};
const score = i => i.int * 2 + Math.log10(1 + i.hi) * 3 + i.ty / (i.ty + 60) * 4;
const star = () => items.length ? items.reduce((a, b) => score(b) > score(a) ? b : a) : null;

/* ---------- saving (this browser only) ---------- */
const SET = 'stall-settings';
const readSettings = () => { try { return JSON.parse(localStorage.getItem(SET)) || {}; } catch { return {}; } };
const saveSettings = () => { try { localStorage.setItem(SET, JSON.stringify({ market: $('market').value, depth: $('depth').value, live: $('live').checked })); } catch {} };
const idb = () => new Promise((ok, no) => { const r = indexedDB.open('stall', 1); r.onupgradeneeded = () => r.result.createObjectStore('s'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
let photoBlob = null;
async function save() {
  if (isExample || !photoBlob) return;
  try { const d = await idb(); d.transaction('s', 'readwrite').objectStore('s').put({ blob: photoBlob, items: items.map(i => ({ ...i, extra: [] })), cur }, 'last'); } catch {}
}
async function restore() {
  try { const d = await idb(); return await new Promise(ok => { const r = d.transaction('s').objectStore('s').get('last'); r.onsuccess = () => ok(r.result); r.onerror = () => ok(null); }); } catch { return null; }
}

/* ---------- photo ---------- */
async function toCanvas(blob, max = 4000) {
  const bmp = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  const k = Math.min(1, max / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  return c;
}
const blobOf = (c, q = .9) => new Promise((ok, no) => c.toBlob(b => b ? ok(b) : no(new Error('blob')), 'image/jpeg', q));
async function setPhoto(blob) {
  photo = await toCanvas(blob);
  photoBlob = await blobOf(photo);
  const old = $('photo').src;
  $('photo').src = URL.createObjectURL(photoBlob);
  if (old.startsWith('blob:')) URL.revokeObjectURL(old);
  zoom = 1;
}
// Cut out part of the photo (fractions 0-1), sized so Claude sees it without another resize.
function cut(x, y, w, h, up = 4) {
  const sw = w * photo.width, sh = h * photo.height;
  let k = Math.min(up, Math.sqrt(1.12e6 / (sw * sh)), 1500 / Math.max(sw, sh));
  while (Math.ceil(sw * k / 28) * Math.ceil(sh * k / 28) > 1500) k *= .98;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(sw * k)); c.height = Math.max(1, Math.round(sh * k));
  const g = c.getContext('2d'); g.imageSmoothingQuality = 'high';
  g.drawImage(photo, x * photo.width, y * photo.height, sw, sh, 0, 0, c.width, c.height);
  return c;
}
function around(i, pad = .35) {
  const px = Math.max(i.w * pad, .01), py = Math.max(i.h * pad, .01);
  const x = clamp(i.x - px, 0, 1), y = clamp(i.y - py, 0, 1);
  return [x, y, Math.min(1, i.x + i.w + px) - x, Math.min(1, i.y + i.h + py) - y];
}

/* ---------- drawing ---------- */
function layout() {
  if (!photo) return;
  const s = $('stage');
  if (!s.clientWidth) return; // the other phone screen is showing
  const fit = Math.min(s.clientWidth / photo.width, s.clientHeight / photo.height);
  s.style.overflow = zoom > 1 ? 'auto' : 'hidden';
  $('sheet').style.width = Math.floor(photo.width * fit * zoom) + 'px';
  $('sheet').style.height = Math.floor(photo.height * fit * zoom) + 'px';
  drawTags();
}
function drawTags() {
  const W = $('sheet').clientWidth, H = $('sheet').clientHeight, best = star(), placed = [];
  const hit = r => placed.some(p => r[0] < p[2] && r[2] > p[0] && r[1] < p[3] && r[3] > p[1]);
  let html = '';
  if (best) {
    const cx = (best.x + best.w / 2) * W, cy = (best.y + best.h / 2) * H, r = clamp(Math.sqrt(best.w * W * best.h * H) / 2 + 10, 24, Math.max(40, W * .11));
    const lx = clamp(cx, 84, Math.max(84, W - 84)), top = cy - r - 40 > 0 ? cy - r - 38 : Math.min(cy + r + 6, H - 34);
    placed.push([lx - 84, top - 2, lx + 84, top + 34]);
    html += `<div class="ring" style="left:${cx - r}px;top:${cy - r}px;width:${2 * r}px;height:${2 * r}px"></div><button class="call" data-i="${best.id}" style="left:${lx}px;top:${top}px">Check this one</button>`;
  }
  const s = items.find(i => i.id === sel);
  if (s) html += `<div class="box" style="left:${s.x * W}px;top:${s.y * H}px;width:${s.w * W}px;height:${s.h * H}px"></div>`;
  const order = [...items].sort((a, b) => (b.id === sel) - (a.id === sel) || (b === best) - (a === best) || b.ty - a.ty);
  for (const i of order) {
    const t = tagText(i), hw = t.length * 4.2 + 11, hh = 12, cx = (i.x + i.w / 2) * W, cy = (i.y + i.h / 2) * H;
    let spot = null;
    for (const [dx, dy] of [[0, 0], [0, -20], [0, 20], [-hw, 0], [hw, 0], [hw, 20], [-hw, 20], [hw, -20], [-hw, -20], [0, 40], [0, -40]]) {
      const x = clamp(cx + dx, hw, Math.max(hw, W - hw)), y = clamp(cy + dy, hh, Math.max(hh, H - hh)), r = [x - hw, y - hh, x + hw, y + hh];
      if (!hit(r)) { spot = [x, y]; placed.push(r); break; }
    }
    const [x, y] = spot || [cx, cy];
    html += `<button class="tag ${i.st === 'est' ? '' : 'live'} ${spot || i.id === sel ? '' : 'dot'} ${i.id === sel ? 'on' : ''}" data-i="${i.id}" style="left:${x}px;top:${y}px" aria-label="${esc(i.n)}, ${esc(t)}">${esc(t)}</button>`;
  }
  $('tags').innerHTML = html;
}
const tagText = i => (i.st === 'est' ? '~' : '') + money(i.ty * i.qty);
const trustTag = i => { const t = trust(i); return `<em class="t ${t.level}">${esc(t.label)}</em>`; };
const idLine = i => [brandText(i), ageText(i)].filter(Boolean).join(', ') || 'Brand and age unknown';
const stateText = i => i.st === 'live' ? (i.basis === 'sold' ? 'Sold prices' : 'Asking prices') : i.st === 'own' ? 'Your price' : 'Estimate';

function drawSum() {
  const t = k => items.reduce((a, i) => a + i[k] * i.qty, 0), live = items.filter(i => i.st !== 'est').length, n = items.reduce((a, i) => a + i.qty, 0);
  $('sum').innerHTML = items.length
    ? `<b>${esc(money(t('ty')))}</b>${n} items, ${esc(money(t('lo')))} to ${esc(money(t('hi')))} if sold one by one<br>${live ? `${esc(money(items.filter(i => trust(i).level !== 'low').reduce((a, i) => a + i.ty * i.qty, 0)))} of this has medium or high trust` : 'All prices are rough estimates so far'}`
    : `<b>${esc(money(0))}</b>No items yet`;
}
const TL = ['low', 'medium', 'high', 'own'];
function drawList() {
  const seen = {}; for (const i of items) { const k = kindOf(i.cat); (seen[k] ||= [0, 0])[0] += i.qty; seen[k][1] += i.ty * i.qty; }
  const was = $('kind').value, ks = Object.keys(seen).sort((a, b) => seen[b][1] - seen[a][1]);
  $('kind').innerHTML = `<option value="">All kinds of items (${items.reduce((a, i) => a + i.qty, 0)})</option>` + ks.map(k => `<option value="${k}">${esc(KINDS[k][0])} (${seen[k][0]}), ${esc(money(seen[k][1]))}</option>`).join('');
  $('kind').value = seen[was] ? was : ''; const only = $('kind').value;
  const sellAt = {}; for (const i of items) { const k = bestPlace(i)?.key; if (k) { (sellAt[k] ||= [0, 0])[0] += i.qty; sellAt[k][1] += i.ty * i.qty; } }
  const wasC = $('chan').value; $('chan').innerHTML = '<option value="">All places to sell</option>' + Object.keys(sellAt).sort((a, b) => sellAt[b][1] - sellAt[a][1]).map(k => `<option value="${k}">${esc(CHANNELS[k].name)} (${sellAt[k][0]}), ${esc(money(sellAt[k][1]))}</option>`).join('');
  $('chan').value = sellAt[wasC] ? wasC : ''; const at = $('chan').value;
  const f = $('find').value.trim().toLowerCase(), by = $('sort').value;
  const key = { best: (a, b) => score(b) - score(a), high: (a, b) => b.ty * b.qty - a.ty * a.qty, low: (a, b) => a.ty * a.qty - b.ty * b.qty, unsure: (a, b) => TL.indexOf(trust(a).level) - TL.indexOf(trust(b).level) || a.c - b.c, sure: (a, b) => TL.indexOf(trust(b).level) - TL.indexOf(trust(a).level) || b.ty - a.ty }[by];
  const show = items.filter(i => (!only || kindOf(i.cat) === only) && (!at || bestPlace(i)?.key === at) && (!f || (i.n + ' ' + KINDS[kindOf(i.cat)][0] + ' ' + i.br + ' ' + ageText(i) + ' ' + i.md + ' ' + (i.text || '')).toLowerCase().includes(f))).sort(key);
  shown = show.map(i => i.id); $('count').textContent = items.length || '';
  $('rows').innerHTML = show.map(i => `<button class="row" data-i="${i.id}"><canvas width="104" height="104"></canvas><span><strong>${esc(i.n)}${i.qty > 1 ? ' × ' + i.qty : ''}</strong><small>${esc(idLine(i))}</small><small class="to">Sell on: ${esc(CHANNELS[bestPlace(i)?.key]?.name || 'local classifieds')}</small></span><span class="p">${esc(tagText(i))}${trustTag(i)}</span></button>`).join('')
    || `<p class="dim">${items.length ? 'Nothing matches that search.' : 'Scan the photo to fill this list.'}</p>`;
  if (photo) $('rows').querySelectorAll('.row').forEach((r, n) => {
    const [x, y, w, h] = around(show[n], .15), g = r.firstChild.getContext('2d'), sw = w * photo.width, sh = h * photo.height, k = Math.min(104 / sw, 104 / sh);
    g.drawImage(photo, x * photo.width, y * photo.height, sw, sh, (104 - sw * k) / 2, (104 - sh * k) / 2, sw * k, sh * k);
  });
}
const list = (h, a) => a?.length ? `<h3>${h}</h3><ul>${a.map(t => `<li>${esc(t)}</li>`).join('')}</ul>` : '';
function drawItem() {
  const i = items.find(x => x.id === sel);
  const open = !!i && (!phone() || opened);
  $('item').hidden = !open; $('list').hidden = open; document.body.classList.toggle('v-item', open); drawPeek(i);
  if (!open) return;
  const tr = trust(i), bs = brandState(i), runs = RUNS.includes(kindOf(i.cat));
  const pos = i.hi > i.lo ? clamp((i.ty - i.lo) / (i.hi - i.lo) * 100, 0, 99) : 50;
  const facts = ['Kind: ' + KINDS[kindOf(i.cat)][0], i.text && 'Reads: ' + i.text, i.md && 'Model: ' + i.md, i.mat && 'Material: ' + i.mat, i.cond && 'Condition: ' + i.cond, i.c + '% sure of the match'].filter(Boolean);
  $('item').innerHTML = `<div class="bar"><button id="back">Back</button><span></span><button id="prev" aria-label="Previous item">‹</button><button id="next" aria-label="Next item">›</button></div>
    <canvas id="crop"></canvas>
    <h2>${esc(i.n)}</h2><p>${esc(i.why)}</p>
    <div class="big">${esc(tagText(i))}</div>${trustTag(i)}
    <div class="range"><i style="left:${pos}%"></i></div>
    <div class="ends"><span>${esc(money(i.lo))} low</span><span>${esc(money(i.hi))} high</span></div>
    <p class="dim">${esc({ live: `Worked out from ${(i.used || i.comps || []).length} comparable listing${(i.used || i.comps || []).length === 1 ? '' : 's'}`, est: 'Estimated from the photo only, not yet backed by listings', own: 'Price set by you' }[i.st])}${i.when ? ', ' + esc(i.when) : ''}.${runs && i.works === 'Not working' ? ` Reduced to ${BROKEN * 100}% because it does not work, a rough rule.` : ''}</p>
    ${i.ifReal > i.ty * 1.3 && bs === 'likely' ? `<p>If ${esc(i.br)} is proven genuine: roughly ${esc(money(i.ifReal))}. This is Claude's estimate, not backed by listings.</p>` : ''}
    <dl><dt>Brand</dt><dd>${esc(brandText(i) || 'Not known')}<small>${esc({ read: i.bp === 'logo' ? 'Its logo is visible' : 'The name is readable on the item', likely: 'Only a guess from the look, not used for the price', you: 'Confirmed by you', '': 'No name or logo found' }[bs])}</small></dd>
    <dt>Age</dt><dd>${esc(ageText(i) || 'Not known')}<small>${esc([oldText(i), i.yOwn ? 'confirmed by you' : i.y1 != null && 'from ' + AGEPROOF[i.ap || 'none']].filter(Boolean).join(', '))}${i.ac && i.y1 != null && !i.yOwn ? '. ' + esc(i.ac) : ''}</small></dd></dl>
    <h3>Why ${esc(tr.label.toLowerCase())}</h3>
    <ul class="why">${tr.pro.map(t => `<li class="yes">${esc(t)}</li>`).join('')}${tr.con.map(t => `<li class="no">${esc(t)}</li>`).join('')}</ul>
    ${tr.todo ? `<p><strong>To raise it:</strong> ${esc(tr.todo)}.</p>` : ''}
    ${i.note ? `<p>${esc(i.note)}</p>` : ''}
    <div class="acts"><button id="deep" class="go" ${busy ? 'disabled' : ''}>Look closer and check price</button>
    <label class="btn" for="more">Add close-up photos${i.extra.length ? ` (${i.extra.length} added)` : ''}</label><input id="more" type="file" accept="image/*" multiple></div>
    <h3>Comparable listings</h3>
    ${i.comps?.length ? `<ul class="comps">${i.comps.map(c => `<li><a href="${esc(c.url)}" target="_blank" rel="noopener noreferrer">${esc(c.title || c.url)}</a><b>${esc(money(c.price))}</b><small>${c.sold ? 'Sold' : 'Asking'}${c.date ? ', ' + esc(c.date) : ''}${{ exact: ', same item', close: ', very similar', loose: ', loosely similar' }[c.match] || ''}${{ better: ', in better condition', worse: ', in worse condition' }[c.state] || ''}${i.used && !i.used.includes(c.url) ? ', left out of the price' : ''}</small></li>`).join('')}</ul><details><summary>How the price is worked out</summary><p>The middle of the listings, counting sold prices double and the closest matches most. Asking prices count at ${ASKING * 100}%. Listings in better condition count at 80%, in worse condition at 120%. Sales older than two years count half. These percentages are rules of thumb.</p></details>` : `<p class="dim">${i.st === 'own' ? 'Not used, because you set the price.' : i.tried ? 'The search found no matching listing.' : 'Not searched yet.'}</p>`}
    <p><a href="${esc(soldLink(i, market()))}" target="_blank" rel="noopener noreferrer">See sold listings on eBay</a></p>
    <h3>Where to sell it</h3>
    <ol class="places">${channelsFor(i, market()).slice(0, 3).map((c, n) => { const h = CHANNELS[c.key], u = channelLink(c.key, i, market()); return `<li><strong>${u ? `<a href="${esc(u)}" target="_blank" rel="noopener noreferrer">${esc(h.name)}</a>` : esc(h.name)}</strong><b>${c.net == null ? esc(money(i.ty)) + ' before fees' : esc(money(c.net))}</b><small>${c.net == null ? 'Seller fee not confirmed for your country. ' : c.fee ? `Left after about ${Math.round(c.fee * 100)}% in fees. ` : 'No standard seller fee. '}${i.sell === c.key && i.sellWhy ? esc(i.sellWhy) : esc(h.note)}</small></li>`; }).join('')}</ol>
    <p class="dim">Postage is not included. Fees were looked up in December 2026, so check them before you list.</p>
    <button id="ad">Copy listing text</button>
    <h3>Is it worth buying?</h3>
    <label for="ask">Seller asks, each (${esc(cur)})</label><input id="ask" type="number" min="0" step="any" inputmode="decimal" value="${i.ask ?? ''}">
    <p id="verdict" class="verdict"></p>
    <h3>Details</h3><ul>${facts.map(f => `<li>${esc(f)}</li>`).join('')}</ul>
    ${i.checks.length ? list('Check in your hand', i.checks) : list('What decides the value', [KINDS[kindOf(i.cat)][2]])}${list('Signs of a copy', i.fake)}${list('It could also be', i.alt)}
    <h3>Correct it</h3>
    <label for="nm">What it really is</label><input id="nm" type="text" maxlength="160" value="${esc(i.n)}">
    <div class="pair"><label for="bran">Brand</label><label for="year">Year made</label><input id="bran" type="text" maxlength="80" value="${esc(i.br)}"><input id="year" type="text" inputmode="numeric" maxlength="12" placeholder="1965 or 1960-1975" value="${i.y1 == null ? '' : i.y1 === i.y2 ? i.y1 : i.y1 + '-' + i.y2}"></div>
    ${COPIED.includes(kindOf(i.cat)) ? `<label class="tick"><input id="genuine" type="checkbox" ${i.genuine ? 'checked' : ''}> I have proof that it is genuine</label>` : ''}
    <label for="works" ${runs ? '' : 'hidden'}>Working?</label><select ${runs ? '' : 'hidden'} id="works">${['Not known', 'Working', 'Not working'].map(o => `<option ${o === i.works ? 'selected' : ''}>${o}</option>`).join('')}</select>
    <div class="pair"><label for="qty">How many</label><label for="own">Your own price (${esc(cur)})</label><input id="qty" type="number" min="1" max="999" value="${i.qty}"><input id="own" type="number" min="0" step="any" inputmode="decimal" value="${i.st === 'own' ? i.ty : ''}"></div>
    <button id="recheck" ${busy ? 'disabled' : ''}>Check the price again with these details</button>
    <div class="acts"><button id="del">Remove item</button></div>`;
  const c = cut(...around(i), 6); $('crop').width = c.width; $('crop').height = c.height; $('crop').getContext('2d').drawImage(c, 0, 0);
  verdict(i);
}
const listing = i => [i.n, '', ['read', 'you'].includes(brandState(i)) && 'Brand: ' + i.br, i.md && 'Model: ' + i.md, i.text && 'Marked: ' + i.text, ageText(i) && 'Made: ' + ageText(i), i.mat && 'Material: ' + i.mat, i.cond && 'Condition: ' + i.cond, RUNS.includes(kindOf(i.cat)) && i.works !== 'Not known' && 'State: ' + i.works, i.qty > 1 && 'Quantity: ' + i.qty, '', 'Price: ' + money(i.ty * i.qty)].filter(x => x !== false && x != null && x !== undefined).filter((x, n, a) => x !== '' || a[n - 1] !== '').join('\n');
const bestPlace = i => channelsFor(i, market())[0];
function verdict(i) {
  const el = $('verdict'); if (!el) return;
  const best = bestPlace(i), left = best?.net ?? i.ty, level = trust(i).level, max = left * SHARE[level], gain = left - (i.ask || 0), has = i.ask != null;
  el.className = 'verdict ' + (!has ? '' : i.ask <= max ? 'good' : 'poor');
  el.textContent = !has ? `Pay ${money(max)} or less. ${level === 'low' ? 'The limit is low because the price is uncertain.' : level === 'medium' ? 'That leaves room for costs, profit and some doubt about the price.' : 'That keeps half of what is left for costs and profit.'}`
    : i.ask <= max ? `Good buy: about ${money(gain)} left, before postage${best?.net == null ? ' and fees' : ''}.`
    : gain > 0 ? `Risky: at most about ${money(gain)} left. Offer ${money(max)}.` : `Too expensive to resell. Offer ${money(max)}.`;
}
function draw() { $('scan').textContent = window.hostKeyless?.() ? hostScanLabel : items.length && !isExample ? 'Scan again' : 'Scan this photo'; $('scan').classList.toggle('go', !items.length || isExample); drawTags(); drawSum(); drawList(); drawItem(); $('copy').disabled = !items.length; }
/* Phone: two screens (photo, items), and an item opens over both. */
const small = matchMedia('(max-width:899px)'), phone = () => small.matches;
let opened = false;
small.addEventListener('change', () => { layout(); draw(); });
function view(v) { document.body.classList.toggle('v-items', v === 'items'); $('goPhoto').setAttribute('aria-pressed', v !== 'items'); $('goItems').setAttribute('aria-pressed', v === 'items'); if (v === 'items') document.querySelector('aside').scrollTop = 0; else layout(); }
function openItem(id) {
  if (phone() && !opened) { opened = true; try { history.pushState({ stallItem: 1 }, ''); } catch {} }
  choose(id);
}
function closeItem(fromBack) {
  if (phone() && opened && !fromBack) { let ours = false; try { ours = !!history.state?.stallItem; } catch {} if (ours) return history.back(); }
  opened = false; if (!phone()) sel = null; drawTags(); drawList(); drawItem();
}
addEventListener('popstate', () => { if (opened) closeItem(true); });
function drawPeek(i) {
  const p = $('peek'); p.hidden = !i || !phone() || opened; if (p.hidden) return;
  p.innerHTML = `<span><strong>${esc(i.n)}</strong><small>${esc(idLine(i))}</small><small class="to">Sell on: ${esc(CHANNELS[bestPlace(i)?.key]?.name || 'local classifieds')}</small></span><span class="p">${esc(tagText(i))}${trustTag(i)}</span>`;
}
let shown = []; // the list as sorted and filtered, for previous and next
function step(d) { const l = shown.length ? shown : items.map(i => i.id), n = l.indexOf(sel); choose(l[(n + d + l.length) % l.length]); }
function choose(id, scroll) {
  sel = id; drawTags(); drawItem();
  const i = items.find(x => x.id === id); if (!i) return;
  const s = $('stage'), sh = $('sheet');
  if (scroll) s.scrollTo({ left: (i.x + i.w / 2) * sh.clientWidth - s.clientWidth / 2, top: (i.y + i.h / 2) * sh.clientHeight - s.clientHeight / 2 });
  if (!phone() || opened) document.querySelector('aside').scrollTop = 0;
}
let toastT;
function toast(msg, act, fn) {
  const t = $('toast'); t.textContent = msg; t.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => t.hidden = true, 7000);
  if (act) { const b = document.createElement('button'); b.textContent = act; b.onclick = () => { fn(); t.hidden = true; }; t.append(b); }
}
function say(msg, err, act, fn) {
  awake(false); const s = $('status'); s.className = err ? 'err' : ''; s.textContent = msg;
  if (act) { const b = document.createElement('button'); b.textContent = act; b.onclick = fn; s.append(b); }
}
// Keep the phone screen on while a scan runs; a sleeping screen can break it off.
let lock = null;
async function awake(on) { try { if (on && !lock) { lock = 1; lock = await navigator.wakeLock.request('screen'); } else if (!on && lock) { const l = lock; lock = null; await l.release?.(); } } catch { lock = null; } }
const working = msg => { say(msg, false, 'Stop', () => busy?.abort()); awake(true); };

/* ---------- asking Claude ---------- */
const ERR = {
  not_granted: 'Claude was not allowed for this page. Reload it and choose Allow to scan.',
  sampling_disabled: 'Claude is not available for this account.', session_expired: 'Your Claude sign-in has ended. Sign in again, then retry.',
  rate_limited: 'Too many requests or your Claude usage limit is reached. Wait a while, then try again.',
  images_unavailable: 'This view cannot send photos to Claude. Open the page on claude.ai in a browser.',
  image_rejected: 'That photo could not be read. Try a JPEG or PNG.', refused: 'Claude declined to read this photo. Try a different one.',
  web_search_unavailable: 'Web price lookup is not available here, so prices stay estimates.'
};
Object.assign(ERR, window.HOST_ERR);
const errText = e => ERR[e?.code] || 'Something went wrong while asking Claude. Try again.';
// The answer is one JSON object per line, so tags can appear while it is still being written.
function lineReader(fn) {
  let used = 0;
  const eat = (text, end) => {
    for (;;) {
      const n = text.indexOf('\n', used);
      if (n < 0 && !end) return;
      const line = (n < 0 ? text.slice(used) : text.slice(used, n)).trim().replace(/,$/, '');
      used = n < 0 ? text.length : n + 1;
      if (line.startsWith('{')) { try { fn(JSON.parse(line)); } catch {} }
      if (n < 0) return;
    }
  };
  return eat;
}
async function pool(jobs, n) {
  const q = [...jobs]; let i = 0;
  await Promise.all(Array.from({ length: n }, async () => { while (i < q.length && !busy?.signal.aborted) await q[i++](); }));
}
const place = () => { const m = MARKETS[$('market').value]; return { land: m[0], cur: m[1], sites: m[2] }; };

const KEYS = Object.keys(KINDS).join(', ');
const IDENT = `"brand":"","brandProof":"none","brandSure":0,"yearFrom":null,"yearTo":null,"ageProof":"none","ageClue":""`;
const IDRULES = `- brand: the maker, or "" when unknown. Never name one just because the shape reminds you of it.
- brandProof: "text" only if the brand name itself is legible on the item (then it must also be in text), "logo" if its logo is clearly visible, "design" if you only recognise the shape or style, else "none". brandSure: 0-100.
- yearFrom, yearTo: the years it was probably made, as numbers. Use an honest range, narrow only when the evidence is narrow, null when you cannot tell. A reproduction or modern item in an old style gets its real, recent years.
- ageProof: "date" if a date, dated hallmark or serial number that gives the year is legible, "model" if the identified model was made in known years, "style" for style, material and construction, else "none". ageClue: the visible evidence in a few words.
- Useful dating evidence: country wording (Made in Yugoslavia: before 1992; West Germany or W. Germany: 1949-1990; USSR: before 1992; Czechoslovakia: before 1993), CE mark: mid-1990s or later, crossed-out bin: 2005 or later, barcode: mid-1970s or later, web address: mid-1990s or later, copyright year, plug and screw types, logo version, printing method.`;
const LINE = `{"box":[x1,y1,x2,y2],"name":"","kind":"",${IDENT},"model":"","text":"","material":"","condition":"","count":1,"sure":0,"low":0,"typical":0,"high":0,"interest":0,"why":"","search":""}`;
const RULES = p => `- box: absolute pixel coordinates in this image, tight around the whole visible item.
- name: short and concrete, in English, naming what it is: "Bosch cordless drill", "Pine kitchen chair", "Blue and white porcelain vase", "Paperback, title unreadable". Say the maker, title or model only if you can read it or the design is unmistakable. Never guess a luxury or collectable brand from shape alone.
${IDRULES}
- kind: exactly one of ${KEYS}.
- text: any words, numbers, labels, titles or logos you can read on the item, exactly as written, else "".
- sure: 0-100, how certain you are of the identification.
- low, typical, high: what ONE piece really sells for second-hand in ${p.land}, in ${p.cur}, in the condition seen. If the brand is not proven by text or logo, price it as an ordinary unbranded piece. Use realistic private-sale prices, not shop prices or hopeful asking prices. high is the value if the better plausible identification is true.
- interest: 0-10, how likely it is to be worth far more than it seems. Judge every kind of goods by the same standard: a chair, a record or a jacket can be the best find just as well as a watch or a coin.
- why: one short sentence with the visible clue behind the interest score, "" for ordinary items.
- search: the words you would type into a marketplace to find comparable sales, with brand and model when proven, and the period when it matters. Use the same words for items that would get the same price.`;
const SCOPE = `Anything that can be sold second-hand counts, whatever it is and wherever the photo was taken (market stall, shop, garage, attic, living room, wardrobe, shelf, box, car boot, or one object on a table): furniture, lamps, electronics, phones, cameras, tools, kitchenware, books, records, toys, clothes, shoes, bags, art, ceramics, glass, instruments, sports gear, bikes, vehicles, garden goods, jewellery, collectables and things that fit no list.
Leave out only people and what they are wearing, animals, the building itself, plain packing material, and a table, cloth or rack that is clearly just holding the goods. Ignore price labels, words or circles drawn on top of the image by an app or video.`;
const wholePrompt = (W, H, all) => { const p = place(); return `You are an expert appraiser of every kind of second-hand goods. This is a photo, ${W} x ${H} pixels.
${SCOPE}

First look over the whole photo and work out what kind of place this is and which kinds of goods are present. Then list ${all ? 'EVERY separate item, large and small, from top left to bottom right. Do not stop early.' : 'every item you can make out as a separate object, starting with the large ones such as furniture, bikes, pictures and appliances. Enlarged sections are read afterwards, so do not list a tray, pile or shelf as one item when it holds separate goods.'}

Write one JSON object per line and nothing else, no code fence. The first line describes the photo:
{"scene":"one sentence: the place, the light, the kinds of goods","retake":"one short tip for a better photo if blur, darkness, glare or distance hides names and marks, else empty"}
Then one line per item:
${LINE}

${RULES(p)}
- count: 1, or the number of pieces when identical pieces cannot be told apart or belong together as a set.`; };
const partPrompt = (W, H, scene, big) => { const p = place(); return `You are an expert appraiser of every kind of second-hand goods. The image is one enlarged section, ${W} x ${H} pixels, of a larger photo.${scene ? ' The whole photo: ' + scene : ''}
${SCOPE}

List EVERY separate item in this section, including partly hidden, small and background goods. Each book on a shelf, record in a crate, tool in a box, plate in a stack, toy, garment on a rail or ring in a tray is its own item. Work from top left to bottom right and do not stop early. Read titles, labels and model numbers wherever they are legible.
${big.length ? `These large items are already recorded. Do not list them or parts of them again, but do list separate goods lying on, in or in front of them:\n${big.map(b => '- ' + b).join('\n')}\n` : ''}
Write one JSON object per line and nothing else, no code fence:
${LINE}

${RULES(p)}
- count: 1, or the number of pieces only when they cannot be told apart, such as a pile of loose beads.`; };
const missedPrompt = (W, H, scene, found) => { const p = place(); return `You are an expert appraiser of every kind of second-hand goods, checking a colleague's work. The image is ${W} x ${H} pixels.${scene ? ' The photo: ' + scene : ''}
${SCOPE}

These items are already on the list, with their pixel boxes:
${found.join('\n') || '(none)'}

List ONLY real, separate items that are missing from that list. Look especially at the edges, the background, shadows, shelves, inside boxes, and goods lying behind or under others. If nothing is missing, write nothing but {"done":true}. Do not repeat a listed item under another name.

Write one JSON object per line and nothing else, no code fence:
${LINE}

${RULES(p)}
- count: 1, or the number of pieces only when they cannot be told apart.`; };

const yearsOf = o => { const [y1, y2] = years(o.yearFrom, o.yearTo); return { y1, y2, ap: y1 == null ? '' : ['date', 'model', 'style'].includes(o.ageProof) ? o.ageProof : 'none', ac: typeof o.ageClue === 'string' ? o.ageClue.slice(0, 200) : '' }; };
// Take over identity from a closer reading, but never over something the person typed.
function identify(i, f) {
  if (!i.fixed) i.n = f.n;
  if (!i.brOwn) Object.assign(i, { br: f.br, bp: f.bp, bs: f.bs });
  if (!i.yOwn && (f.y1 != null || i.y1 == null)) Object.assign(i, { y1: f.y1, y2: f.y2, ap: f.ap, ac: f.ac });
  i.md = f.md; i.text = f.text || i.text; i.c = f.c || i.c; i.mat = f.mat || i.mat; i.cond = f.cond || i.cond;
}
function fromClaude(o, box) {
  let lo = num(o.low), ty = num(o.typical), hi = num(o.high); [lo, ty, hi] = [lo, ty, hi].sort((a, b) => a - b);
  const s = (v, n = 200) => typeof v === 'string' ? v.slice(0, n) : '';
  return { id: nextId++, ...box, n: s(o.name) || 'Unidentified item', br: /^(unknown|unbranded|none|n\/?a|no brand)$/i.test(s(o.brand).trim()) ? '' : s(o.brand, 80).trim(), bp: ['text', 'logo', 'design'].includes(o.brandProof) ? o.brandProof : 'none', bs: clamp(num(o.brandSure), 0, 100), ...yearsOf(o), md: s(o.model, 80), cat: kindOf(o.kind || o.category), text: s(o.text, 160), mat: s(o.material, 80), cond: s(o.condition, 120), qty: clamp(Math.round(num(o.count, 1)) || 1, 1, 999), c: Math.round(clamp(num(o.sure), 0, 100)), lo, ty, hi, int: clamp(num(o.interest), 0, 10), why: s(o.why, 300), q: s(o.search, 120).toLowerCase().trim(), st: 'est', basis: '', note: '', when: '', urls: [], comps: [], sell: '', sellWhy: '', tried: 0, checks: [], fake: [], alt: [], second: null, raw: { lo, ty, hi }, guess: 0, ifReal: 0, works: 'Not known', ask: null, extra: [] };
}
// The same item can be read in the overview and in one or two sections. Join those readings into one.
function addItem(it, tile, level, cutoff) {
  Object.assign(it, { tile, level, cutoff });
  const twin = items.find(o => {
    if (o.tile === tile || o.st === 'own') return false;
    const ix = Math.min(o.x + o.w, it.x + it.w) - Math.max(o.x, it.x), iy = Math.min(o.y + o.h, it.y + it.h) - Math.max(o.y, it.y);
    if (ix <= 0 || iy <= 0) return false;
    const a = o.w * o.h, b = it.w * it.h, inter = ix * iy, small = Math.min(a, b), big = Math.max(a, b), iou = inter / (a + b - inter);
    if (iou > .6) return true;
    return o.cat === it.cat && (iou > .35 || (inter / small > .75 && (small / big > .3 || o.cutoff || it.cutoff) && o.qty === 1 && it.qty === 1));
  });
  if (!twin) return void items.push(it);
  const worth = i => i.c + (i.level || 0) * 6 + (brandState(i) === 'read' ? 10 : 0) + (i.text ? 5 : 0) - (i.cutoff ? 15 : 0);
  const [win, lose] = worth(it) > worth(twin) ? [it, twin] : [twin, it];
  const frame = win.cutoff !== lose.cutoff ? (win.cutoff ? lose : win) : win.cutoff ? (win.w * win.h > lose.w * lose.h ? win : lose) : win;
  const box = { x: frame.x, y: frame.y, w: frame.w, h: frame.h, cutoff: frame.cutoff };
  items[items.indexOf(twin)] = Object.assign(win, box, { id: twin.id, text: win.text || lose.text, why: win.why || lose.why });
}
// "Tray of rings" from the overview goes once the rings in it are listed one by one.
function dropGroups() {
  items = items.filter(g => g.level !== 0 || g.st !== 'est' || items.filter(i => i !== g && i.level > 0 && i.cat === g.cat && i.w * i.h < g.w * g.h * .5 &&
    i.x + i.w / 2 > g.x && i.x + i.w / 2 < g.x + g.w && i.y + i.h / 2 > g.y && i.y + i.h / 2 < g.y + g.h).length < (g.qty > 1 ? 2 : 3));
}
function tiles(n) {
  const out = [], size = n === 1 ? 1 : 1 / n + .06;
  for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) out.push([n === 1 ? 0 : c * (1 - size) / (n - 1), n === 1 ? 0 : r * (1 - size) / (n - 1), size, size]);
  return out;
}
async function ready() {
  if (window.hostReady && !await hostReady()) { say('Enter the password to scan.', true); return false; }
  if (!sample) { say('Scanning needs Claude. Open this page on claude.ai while signed in.', true); return false; }
  limits = limits || await sample.limits().catch(() => null);
  if (!limits?.images) { say(ERR.images_unavailable, true); return false; }
  return true;
}
let scene = '', retake = '';
const DEPTH = { 1: { cut: 0, again: 0 }, 2: { cut: 2, again: 1, rounds: 3 }, 3: { cut: 3, again: 2, rounds: 3, tier: 'complex' } };
const plan = () => DEPTH[$('depth').value] || DEPTH[2];
const calls = d => 1 + d.cut * d.cut + d.again * d.again;
async function scan(redo) {
  if (busy || !photo) return;
  if (!await ready()) return;
  if (busy) return;
  const d = plan(), ctl = busy = new AbortController(), kept = [...items]; let total = redo ? redo.length : calls(d);
  if (!redo) { items = []; sel = null; cur = place().cur; scene = retake = ''; }
  const wasExample = isExample; isExample = false; failed = [];
  let done = 0, stop = null;
  $('scan').disabled = true; $('sweep').hidden = false; draw();
  const tell = () => { if (!ctl.signal.aborted && !stop) working(`Reading the photo, step ${Math.min(done + 1, total)} of ${total}. ${items.length} items found.`); };
  const read = async job => {
    const [mode, t] = job;
    if (stop || ctl.signal.aborted) { failed.push(job); return; }
    try {
      const c = cut(...t), key = nextId++, whole = t[2] === 1, level = mode === 'whole' ? 0 : 1;
      const px = i => [(i.x - t[0]) / t[2] * c.width, (i.y - t[1]) / t[3] * c.height, (i.x + i.w - t[0]) / t[2] * c.width, (i.y + i.h - t[1]) / t[3] * c.height].map((v, n) => Math.round(clamp(v, 0, n % 2 ? c.height : c.width)));
      const inside = items.filter(i => { const b = px(i); return b[2] - b[0] > 4 && b[3] - b[1] > 4; });
      const input = mode === 'whole' ? wholePrompt(c.width, c.height, !d.cut)
        : mode === 'part' ? partPrompt(c.width, c.height, scene, inside.filter(i => i.level === 0 && i.qty === 1 && i.w * i.h > t[2] * t[3] * .3).map(i => i.n))
        : missedPrompt(c.width, c.height, scene, inside.map(i => `- ${i.n} [${px(i)}]`));
      const eat = lineReader(o => {
        if (typeof o.scene === 'string') { scene = o.scene.slice(0, 400); if (typeof o.retake === 'string') retake = o.retake.slice(0, 200); return; }
        const b = Array.isArray(o.box) ? o.box.map(Number) : []; if (b.length !== 4 || !b.every(Number.isFinite)) return;
        const x1 = clamp(Math.min(b[0], b[2]), 0, c.width) / c.width, x2 = clamp(Math.max(b[0], b[2]), 0, c.width) / c.width, y1 = clamp(Math.min(b[1], b[3]), 0, c.height) / c.height, y2 = clamp(Math.max(b[1], b[3]), 0, c.height) / c.height;
        if (x2 - x1 < .004 || y2 - y1 < .004) return;
        const e = .012, cutoff = !whole && ((x1 < e && t[0] > .001) || (y1 < e && t[1] > .001) || (x2 > 1 - e && t[0] + t[2] < .999) || (y2 > 1 - e && t[1] + t[3] < .999));
        addItem(fromClaude(o, { x: t[0] + x1 * t[2], y: t[1] + y1 * t[3], w: (x2 - x1) * t[2], h: (y2 - y1) * t[3] }), key, level, cutoff);
        drawTags(); drawSum(); tell();
      });
      const r = await sample(input, { images: [await blobOf(c, .92)], signal: ctl.signal, cache: false, ...(d.tier && { modelTier: d.tier }), onText: ({ text }) => eat(text) });
      eat(r.text, true);
      if (r.truncated) failed.push(job);
    } catch (e) {
      failed.push(job);
      if (e?.code !== 'cancelled') { lastSeen = errText(e); if (e?.code && e.code !== 'upstream_error' && e.code !== 'empty_completion') stop = e; }
    }
    done++; tell();
  };
  const run = jobs => pool(jobs.map(j => () => read(j)), 2);
  tell();
  if (redo) await run(redo);
  else {
    await run([['whole', [0, 0, 1, 1]]]);
    if (d.cut) await run(tiles(d.cut).map(t => ['part', t]));
    dropGroups();
    // Keep checking for missed items until a check adds almost nothing.
    for (let n = 0; d.again && n < d.rounds && !stop && !ctl.signal.aborted; n++) {
      const had = items.length;
      if (n) total += d.again * d.again;
      await run(tiles(d.again).map(t => ['missed', t]));
      if (items.length - had < 3) break;
    }
  }
  dropGroups();
  $('sweep').hidden = true; $('scan').disabled = false;
  const aborted = ctl.signal.aborted; busy = null;
  if (!items.length && kept.length && failed.length) { items = kept; isExample = wasExample; }
  draw(); save();
  if (aborted) return say(`Stopped. ${items.length} items kept.`, false, 'Find comparable prices', () => priceAll());
  if (failed.length) { const again = failed; return say(`${again.length} of ${total} steps could not be finished. ${lastSeen}`, true, 'Read them again', () => scan(again)); }
  if (!items.length) return say('Nothing to sell was found. Try a closer or sharper photo.', true);
  if ($('live').checked) return priceAll();
  say(`${items.length} items read. Prices are estimates.`, false, 'Find comparable prices', () => priceAll());
}

/* ---------- web prices ---------- */
const sameUrl = u => { try { const x = new URL(u); return x.protocol === 'https:' ? x.hostname.replace(/^www\./, '') + x.pathname.replace(/\/$/, '') : ''; } catch { return ''; } };
const today = () => new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
const market = () => $('market').value;
// Comparable listings count only when the search really returned their page.
function realComps(list, sources) {
  const known = new Map((sources || []).map(s => [sameUrl(s.url), s])); known.delete('');
  const seen = new Set(), out = [];
  for (const c of Array.isArray(list) ? list : []) {
    const k = sameUrl(String(c?.url)), s = known.get(k), price = num(c?.price, -1);
    if (!s || price <= 0 || seen.has(k)) continue;
    seen.add(k); out.push({ url: s.url, title: String(c.title || s.title || '').slice(0, 140), price, sold: c.type === 'sold', match: ['exact', 'close', 'loose'].includes(c.match) ? c.match : 'close', state: ['better', 'worse'].includes(c.state) ? c.state : 'same', date: String(c.date || '').slice(0, 24) });
  }
  return out.slice(0, 8);
}
function applySell(i, o) {
  const k = String(o.sell || '').toLowerCase().trim();
  if (Object.hasOwn(CHANNELS, k) && channelsFor(i, market()).some(c => c.key === k)) { i.sell = k; i.sellWhy = typeof o.sellWhy === 'string' ? o.sellWhy.slice(0, 240) : ''; }
}
function applyPrice(i, o, sources) {
  let comps = realComps(o.comps, sources);
  // A brand that is only suspected must not lift the price: leave out listings sold under that name.
  if (brandState(i) === 'likely') comps = comps.filter(c => !plain(c.title).includes(plain(i.br)));
  const v = valueFrom(comps); if (!v) return false;
  Object.assign(i, { raw: { lo: v.lo, ty: v.ty, hi: v.hi }, used: v.used, guess: num(o.typical), ifReal: num(o.ifReal), basis: comps.some(c => c.sold) ? 'sold' : 'asking', st: 'live', comps, urls: [], when: today(), note: typeof o.note === 'string' ? o.note.slice(0, 400) : '' });
  settle(i); return true;
}
const groupKey = i => [(i.q || i.n).toLowerCase(), brandState(i) && plain(i.br), i.y1 == null ? '' : Math.floor(i.y1 / 25)].join('|');
const COMPS = `"comps":[{"title":"","price":0,"type":"sold","match":"close","state":"same","date":"YYYY-MM-DD","url":"https://..."}],"ifReal":0,"sell":"","sellWhy":""`;
const COMPRULES = c => `- comps: 3 to 8 real comparable listings you found, best match first. Include cheap and dear ones alike, not only high prices. price is for ONE piece in ${c} (convert other currencies, divide lots by the number of pieces). type is "sold" or "asking". date is the sale date if shown, else "". match: "exact" for the same brand, model and period, "close" for the same type, size, quality and period, "loose" for anything further off. A different period, a modern copy or another brand level is never exact. state: the condition of the listed piece against this one, "better", "same" or "worse". url is the exact page. Never invent a listing: use [] if you found none.
- low, typical, high: what this piece should really sell for, your own honest estimate; the app works out the shown price from comps. Leave out new retail prices. Price it as working and complete unless the damage is visible.
- If brandProof is not "text" or "logo", choose comps for the ordinary unbranded version. Then ifReal is the typical price if the suspected brand proved genuine, else 0.
- sell: the best place to sell this item, one key from its list of places. sellWhy: one short sentence why it beats the others for this item.`;
const pricePrompt = (b, p, wide) => `Identify and price these second-hand items for a private seller in ${p.land}. Image N shows item N, enlarged from a larger photo; image numbers start at 0. Look at each image first: read any label, title or mark on it, and correct the name if it is wrong.
Then search the web for comparable listings for EVERY item. Prefer sold listings and auction results from the last 12 months, then current asking prices. Local marketplaces: ${p.sites}.
${wide ? 'An earlier exact search found nothing for these, so search wider: use the plain type of object, its material, style, age and size, try other words and the local language, and accept close equivalents. Say in the note that they are equivalents.' : 'If the exact item is unknown, use ordinary examples of the same type, size and material, not rare ones.'}

${b.map(([q, g], n) => `${n}. ${g[0].n}${brandText(g[0]) ? ', brand: ' + brandText(g[0]) + (g[0].brOwn ? ' (confirmed by the owner)' : '') : ''}${g[0].md ? ', model ' + g[0].md : ''}${ageText(g[0]) ? ', made ' + ageText(g[0]) + (g[0].yOwn ? ' (confirmed by the owner)' : '') : ''}. ${g[0].text ? `Text on it: "${g[0].text}". ` : ''}Material: ${g[0].mat || 'unknown'}. Condition: ${g[0].cond || 'used, unknown'}. Search idea: ${g[0].q || q}. Maker and date marks on this kind are usually here: ${MARKS[kindOf(g[0].cat)]}. Good places to search: ${KINDS[kindOf(g[0].cat)][1]}. Places to sell: ${channelsFor(g[0], market()).map(c => c.key).join(', ')}`).join('\n')}

After searching, write one JSON object per line and nothing else, no code fence, one line for every item number:
{"i":0,"name":"",${IDENT},"model":"","text":"","material":"","condition":"","sure":0,"low":0,"typical":0,"high":0,"note":"",${COMPS}}
- i: the item number. name, model, text, material, condition: corrected from the image. sure: 0-100, how certain the identification is.
${IDRULES}
- note: one short sentence on how close the comparables are.
${COMPRULES(p.cur)}`;
// The most valuable finds are identified once more from scratch, without showing Claude the first answer.
async function secondReading(ctl) {
  const max = { 1: 0, 2: 4, 3: 12 }[$('depth').value] ?? 4, PER = clamp(limits.images?.maxCount || 1, 1, 4);
  const pick = items.filter(i => !i.second && i.st !== 'own' && !i.fixed && (i.ty >= 40 || i.int >= 7)).sort((a, b) => b.ty + b.int * 8 - a.ty - a.int * 8).slice(0, max), jobs = [];
  for (let n = 0; n < pick.length; n += PER) { const g = pick.slice(n, n + PER); jobs.push(async () => {
    try {
      const shots = []; for (const i of g) shots.push(await blobOf(cut(...around(i, .2), 6), .93));
      const p = place(), r = await sample(`You are an independent appraiser of second-hand goods. Each of the ${g.length} image${g.length > 1 ? 's shows one item' : ' shows one item'} in its centre; image numbers start at 0. Identify each from what you can see, with no other information. Be sceptical: copies, reproductions and modern pieces in an old style are common.
Write one JSON object per line and nothing else, no code fence, one line per image:
{"i":0,"name":"","kind":"",${IDENT},"model":"","text":"","sure":0,"low":0,"typical":0,"high":0}
- kind: exactly one of ${KEYS}. text: words and numbers legible on the item.
${IDRULES}
- low, typical, high: second-hand price for one piece in ${p.land}, in ${cur}. If the brand is not proven by text or logo, price it as unbranded.`, { images: shots, modelTier: 'complex', signal: ctl.signal, cache: false });
      lineReader(o => { const i = g[o.i]; if (!i || !items.includes(i) || !o.name) return; const f = fromClaude(o, {}), diff = compareReadings(i, f);
        i.second = { ok: !diff.length, diff, name: f.n };
        if (diff.length) { if (!i.alt.includes(f.n) && !sameName(f.n, i.n)) i.alt = [f.n, ...i.alt].slice(0, 4); }
        else if (!i.yOwn && i.y1 == null) Object.assign(i, { y1: f.y1, y2: f.y2, ap: f.ap, ac: f.ac });
      })(r.text, true);
    } catch {} // the first result stands, only without the extra confirmation
  }); }
  if (jobs.length) { working(`Checking the ${pick.length} most valuable items a second time.`); await pool(jobs, 2); }
}
async function priceAll(again) {
  if (busy || !await ready() || busy) return;
  if (!limits.webSearch) return say(`${items.length} items. ${ERR.web_search_unavailable}`, true);
  if (again) for (const i of items) if (i.st === 'est') i.tried = 0;
  if (!items.some(i => i.st === 'est')) return say('Every item already has comparable prices.');
  const ctl = busy = new AbortController(), p = { ...place(), cur }; let stop = null, lost = 0;
  $('scan').disabled = true; drawItem();
  const PER = clamp(limits.images?.maxCount || 1, 1, 4);
  const tell = () => { if (!ctl.signal.aborted && !stop) working(`Finding comparable prices: ${items.filter(i => i.st !== 'est').length} of ${items.length} items done.`); };
  tell();
  // First an exact search for every item, then a wider one for those without a comparable.
  for (const pass of [1, 2]) {
    const groups = new Map();
    for (const i of items) if (i.st === 'est' && (i.tried || 0) < pass) { const k = groupKey(i); groups.has(k) ? groups.get(k).push(i) : groups.set(k, [i]); }
    const rank = g => Math.max(...g.map(i => score(i) + (i.br || i.md ? 6 : 0) + (i.text ? 2 : 0)));
    const all = [...groups.entries()].sort((a, b) => rank(b[1]) - rank(a[1])), batches = [];
    for (let n = 0; n < all.length; n += PER) batches.push(all.slice(n, n + PER));
    await pool(batches.map(b => async () => {
      if (stop) return;
      try {
        const shots = []; for (const [, g] of b) shots.push(await blobOf(cut(...around(g[0], .2), 6), .9));
        const r = await sample(pricePrompt(b, p, pass === 2), { images: shots, webSearch: true, signal: ctl.signal, cache: false });
        lineReader(o => {
          const g = b[o.i]?.[1]; if (!g) return;
          const f = fromClaude(o, {});
          if (g.length === 1 && items.includes(g[0]) && typeof o.name === 'string' && o.name.trim()) identify(g[0], f);
          for (const i of g) if (items.includes(i) && i.st === 'est') { applyPrice(i, o, r.sources); applySell(i, o); }
        })(r.text, true);
        for (const [, g] of b) for (const i of g) i.tried = pass;
      } catch (e) { if (e?.code !== 'cancelled') { lost++; lastSeen = errText(e); if (e?.code && !['upstream_error', 'empty_completion'].includes(e.code)) stop = e; } }
      drawTags(); drawSum(); drawList(); tell(); save();
    }), 2);
    if (stop || ctl.signal.aborted) break;
  }
  if (!stop && !ctl.signal.aborted) await secondReading(ctl);
  const aborted = ctl.signal.aborted; busy = null; $('scan').disabled = false; draw(); save();
  const left = items.filter(i => i.st === 'est').length;
  const msg = `${aborted ? 'Stopped. ' : ''}${items.length - left} of ${items.length} items have comparable prices.${left ? ` ${left} stay estimates, shown with ~.` : ''}${retake ? ' Tip for a better photo: ' + retake : ''}`;
  if (aborted) return say(msg, false, 'Continue', () => priceAll());
  if (lost) return say(`${msg} ${lastSeen}`, true, 'Continue', () => priceAll());
  if (left) return say(`${msg} No listing was found for those.`, false, 'Search again', () => priceAll(true));
  say(msg);
}

/* ---------- one item, closely ---------- */
async function lookCloser(i) {
  if (busy || !await ready() || busy) return;
  const ctl = busy = new AbortController(), p = place(), web = !!limits.webSearch;
  working(`Looking closely at: ${i.n}`); $('scan').disabled = true; drawItem();
  try {
    const shots = [await blobOf(cut(...around(i, .2), 6), .93), await blobOf(cut(...around(i, 1.5), 4), .88), ...i.extra].slice(0, limits.images.maxCount || 1);
    const r = await sample(`You are an expert appraiser of every kind of second-hand goods. Image 1 is the item, enlarged. ${shots.length > 1 ? 'Image 2 shows it with its surroundings. ' : ''}${shots.length > 2 ? 'The other images are close-ups of the same item taken by the buyer; trust them most. ' : ''}Ignore labels or circles drawn on top by an app.
Item: "${i.n}"${i.fixed ? ' (the buyer confirmed this name, so treat it as correct)' : ' (a first guess, correct it if wrong)'}. ${i.text ? ` Text read on it: "${i.text}".` : ''}
Likely kind: ${KINDS[kindOf(i.cat)][0]}. For this kind the value usually depends on: ${KINDS[kindOf(i.cat)][2]}. If it is a different kind of thing, use what matters for that instead.

1. Identify it as exactly as the images allow: maker, model, period, material. Read every visible mark. Marks on this kind are usually here: ${MARKS[kindOf(i.cat)]}. Work out when it was made. Consider whether it is a copy or a modern piece in an old style. Never claim a brand or precious metal that you cannot see evidence for.${i.brOwn ? ` The owner confirmed the brand: ${i.br}.` : ''}${i.yOwn ? ` The owner confirmed the year: ${ageText(i)}.` : ''}
2. ${web ? `Search the web for second-hand prices for a seller in ${p.land}. Prefer sold listings and auction results from the last 12 months. Useful places: ${KINDS[kindOf(i.cat)][1]}, ${p.sites}.` : 'Estimate the second-hand price from your own knowledge.'}
3. Reply with only one JSON object, no code fence:
{"name":"",${IDENT},"model":"","kind":"","text":"","material":"","condition":"","sure":0,"low":0,"typical":0,"high":0,"interest":0,"why":"","note":"",${COMPS},"checks":[""],"fake":[""],"alternatives":[""],"search":""}
- kind: exactly one of ${KEYS}. text: words and numbers you can read on it.
${IDRULES}
- Prices for ONE piece in ${cur}, second-hand, in this condition. With no comparable listing, still give your best estimate.
- sure and interest: 0-100 and 0-10. why: one sentence on what makes it worth checking or not.
- checks: 2-5 short things the buyer can verify in the hand that change the value, naming exactly where to look on this kind of item.
- fake: signs of a copy, only if copies of this are common, else [].
- alternatives: other plausible identifications with their rough price, else [].
${COMPRULES(cur)}
- Places to sell: ${channelsFor(i, market()).map(c => c.key).join(', ')}.`, { images: shots, webSearch: web, modelTier: 'complex', signal: ctl.signal, cache: false });
    let o; try { o = JSON.parse(r.text.slice(r.text.indexOf('{'), r.text.lastIndexOf('}') + 1)); } catch { throw { code: 'unreadable' }; }
    const f = fromClaude(o, {}), arr = (v, n) => (Array.isArray(v) ? v : []).filter(x => typeof x === 'string' && x.trim()).slice(0, n).map(x => x.slice(0, 240));
    identify(i, f);
    Object.assign(i, { cat: f.cat === 'other' ? i.cat : f.cat, int: f.int, why: f.why, q: f.q || i.q, second: null, checks: arr(o.checks, 6), fake: arr(o.fake, 5), alt: arr(o.alternatives, 4) });
    const got = applyPrice(i, o, r.sources); applySell(i, o);
    if (!got && f.ty) settle(Object.assign(i, { raw: f.raw, st: 'est', basis: '', urls: [], comps: [], when: '', note: 'No comparable listing was found, so this is still an estimate.' }));
    say(got ? `Checked: ${i.n}, ${tagText(i)}.` : `Looked closely at ${i.n}. The price is an estimate.`);
  } catch (e) { if (e?.code === 'cancelled') say('Stopped.'); else say(errText(e), true, 'Try again', () => lookCloser(i)); }
  busy = null; $('scan').disabled = false; draw(); save();
}

/* ---------- controls ---------- */
async function load(file) {
  if (!file) return; busy?.abort();
  try { await setPhoto(file); } catch { return say('That file could not be opened as a photo. Try a JPEG or PNG.', true); }
  if (opened) closeItem(); view('photo');
  isExample = false; items = []; sel = null; failed = []; cur = place().cur; layout(); draw(); save();
  say('Photo ready. Choose Scan this photo.'); window.hostLoaded?.();
}
for (const id of ['shoot', 'pick']) $(id).onchange = e => { load(e.target.files[0]); e.target.value = ''; };
addEventListener('dragover', e => e.preventDefault());
addEventListener('drop', e => { e.preventDefault(); load([...e.dataTransfer.files].find(f => f.type.startsWith('image/'))); });
addEventListener('paste', e => { const f = [...e.clipboardData.files].find(f => f.type.startsWith('image/')); if (f) load(f); });
window.stallPhoto = () => ({ blob: photoBlob, isExample, ...place() }); window.stallRedraw = draw;
$('scan').onclick = () => scan();
let undo = null;
const setZoom = (z, px, py) => {
  const s = $('stage'), sh = $('sheet'), r = s.getBoundingClientRect(); px = px ?? r.width / 2; py = py ?? r.height / 2;
  const fx = (s.scrollLeft + px) / sh.clientWidth, fy = (s.scrollTop + py) / sh.clientHeight;
  zoom = clamp(z, 1, 8); layout(); s.scrollLeft = fx * sh.clientWidth - px; s.scrollTop = fy * sh.clientHeight - py;
};
$('zin').onclick = () => setZoom(zoom * 1.5); $('zout').onclick = () => setZoom(zoom / 1.5); $('zfit').onclick = () => setZoom(1);
$('stage').addEventListener('wheel', e => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); const r = $('stage').getBoundingClientRect(); setZoom(zoom * Math.exp(-e.deltaY / 300), e.clientX - r.left, e.clientY - r.top); }, { passive: false });
let pinch = null;
const span = t => Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY);
$('stage').addEventListener('touchstart', e => { if (e.touches.length === 2) pinch = { d: span(e.touches), z: zoom }; }, { passive: true });
$('stage').addEventListener('touchmove', e => { if (!pinch || e.touches.length !== 2) return; e.preventDefault(); const r = $('stage').getBoundingClientRect(), t = e.touches; setZoom(pinch.z * span(t) / pinch.d, (t[0].clientX + t[1].clientX) / 2 - r.left, (t[0].clientY + t[1].clientY) / 2 - r.top); }, { passive: false });
$('stage').addEventListener('touchend', () => pinch = null);
const addMode = on => { document.body.classList.toggle('adding', on); $('add').setAttribute('aria-pressed', on); $('add').textContent = on ? 'Tap the item in the photo' : 'Add missed item'; };
$('add').onclick = () => addMode(!document.body.classList.contains('adding'));
$('tags').onclick = e => {
  if (document.body.classList.contains('adding')) {
    const r = $('tags').getBoundingClientRect(), w = clamp(.12 / zoom, .03, .12), h = w * photo.width / photo.height;
    const it = fromClaude({ name: 'New item' }, { x: clamp((e.clientX - r.left) / r.width - w / 2, 0, 1 - w), y: clamp((e.clientY - r.top) / r.height - h / 2, 0, Math.max(0, 1 - h)), w, h });
    items.push(it); addMode(false); draw(); choose(it.id); save(); lookCloser(it); return;
  }
  const b = e.target.closest('[data-i]'); if (b) choose(+b.dataset.i); else if (phone() && sel) { sel = null; drawTags(); drawItem(); }
};
$('rows').onclick = e => { const b = e.target.closest('[data-i]'); if (!b) return; if (phone()) openItem(+b.dataset.i); else choose(+b.dataset.i, true); };
$('peek').onclick = () => { if (sel) openItem(sel); };
$('goPhoto').onclick = () => view('photo'); $('goItems').onclick = () => view('items');
$('sum').onclick = () => { if (phone()) view('items'); };
$('find').oninput = $('sort').onchange = $('kind').onchange = $('chan').onchange = drawList;
$('item').onclick = e => {
  const i = items.find(x => x.id === sel); if (!i) return;
  if (e.target.id === 'back') closeItem();
  if (e.target.id === 'prev') step(-1);
  if (e.target.id === 'next') step(1);
  if (e.target.id === 'recheck') lookCloser(i);
  if (e.target.id === 'deep') lookCloser(i);
  if (e.target.id === 'ad') navigator.clipboard.writeText(listing(i)).then(() => toast('Listing text copied.'), () => toast('Copying was blocked by the browser.'));
  if (e.target.id === 'del') { const at = items.indexOf(i); items.splice(at, 1); if (phone()) closeItem(); sel = null; draw(); save(); toast('Item removed.', 'Undo', () => { items.splice(at, 0, i); draw(); save(); }); }
};
$('item').oninput = e => { const i = items.find(x => x.id === sel); if (i && e.target.id === 'ask') { i.ask = e.target.value === '' ? null : num(e.target.value); verdict(i); save(); } };
$('item').onchange = async e => {
  const i = items.find(x => x.id === sel), v = e.target.value; if (!i) return;
  if (e.target.id === 'nm' && v.trim() && v.trim() !== i.n) { i.n = v.trim(); i.q = i.n.toLowerCase(); i.fixed = true; i.second = null; i.md = ''; if (!i.brOwn) i.br = ''; if (!i.yOwn) i.y1 = i.y2 = null; if (i.st === 'live') Object.assign(i, { st: 'est', urls: [], comps: [], tried: 0, when: '', note: '' }); toast('Name changed. The price is for the old name.', 'Check price', () => lookCloser(i)); }
  else if (e.target.id === 'works') { i.works = v; settle(i); }
  else if (e.target.id === 'genuine') i.genuine = e.target.checked;
  else if (e.target.id === 'bran') { i.br = v.trim(); i.brOwn = !!i.br; i.second = null; toast('Brand saved. The price is from before the change.', 'Check price', () => lookCloser(i)); }
  else if (e.target.id === 'year') { const m = v.trim().match(/^(-?\d{1,4})(?:\s*(?:-|–|to)\s*(-?\d{1,4}))?$/), [a, b] = m ? years(m[1], m[2]) : [null, null]; if (v.trim() && a == null) { toast('Write a year such as 1965, or 1960-1975.'); return draw(); } Object.assign(i, { y1: a, y2: b, yOwn: a != null, ap: '', ac: '', second: null }); toast('Year saved. The price is from before the change.', 'Check price', () => lookCloser(i)); }
  else if (e.target.id === 'qty') i.qty = clamp(Math.round(num(v, 1)) || 1, 1, 999);
  else if (e.target.id === 'own') { if (v === '') settle(Object.assign(i, { st: 'est', tried: 0 })); else { const n = num(v); Object.assign(i, { lo: n, ty: n, hi: n, st: 'own', comps: [], urls: [], note: '', when: '' }); } }
  else if (e.target.id === 'more') { for (const f of e.target.files) try { i.extra.push(await blobOf(await toCanvas(f, 1500))); } catch { toast('One photo could not be opened.'); } i.extra = i.extra.slice(-3); }
  else return;
  draw(); save();
};
const table = sep => { const q = v => { let s = String(v ?? '').replace(/[\r\n\t]+/g, ' '); if (/^[=+\-@]/.test(s)) s = "'" + s; return sep === ',' ? '"' + s.replace(/"/g, '""') + '"' : s; };
  return [['Item', 'Kind', 'Text on it', 'Brand', 'Brand evidence', 'Made from', 'Made to', 'Age evidence', 'Model', 'Condition', 'Quantity', 'Low', 'Typical', 'High', 'Currency', 'Price basis', 'Trust', 'Sure %', 'Sell on', 'Left after fees', 'Comparable listings'], ...items.map(i => [i.n, KINDS[kindOf(i.cat)][0], i.text, i.br, ({ read: 'visible on item', likely: 'guess', you: 'confirmed by you' })[brandState(i)] || '', i.y1 ?? '', i.y2 ?? '', i.y1 == null ? '' : i.yOwn ? 'confirmed by you' : AGEPROOF[i.ap || 'none'], i.md, i.cond, i.qty, Math.round(i.lo), Math.round(i.ty), Math.round(i.hi), cur, stateText(i), trust(i).label, i.c, CHANNELS[bestPlace(i)?.key]?.name || '', bestPlace(i)?.net == null ? '' : Math.round(bestPlace(i).net), (i.comps || []).map(c => `${Math.round(c.price)} ${cur} ${c.sold ? 'sold' : 'asking'} ${c.url}`).join(' | ')])].map(r => r.map(q).join(sep)).join('\r\n'); };
$('copy').onclick = async () => { try { await navigator.clipboard.writeText(table('\t')); toast('List copied. Paste it into a spreadsheet.'); } catch { toast('Copying was blocked by the browser.'); } };
$('csv').onclick = async () => { try { await downloads.save({ filename: 'stall-prices.csv', data: '\ufeff' + table(',') }); } catch { toast('The file was not saved.'); } };
const cost = () => { const d = plan(), n = calls(d); $('cost').textContent = `${window.HOST_COST || 'Uses your own Claude allowance'}: ${d.rounds ? 'at least ' : ''}${n} photo ${n > 1 ? 'readings' : 'reading'}${$('live').checked ? ', then one web search round for every 4 different items, until every item has been searched' : ''}${$('live').checked && $('depth').value !== '1' ? ', then a second reading of the most valuable finds' : ''}. A full table can use a lot. The photo is sent to Claude, and item names are used as web search terms.`; };
for (const id of ['market', 'depth', 'live']) $(id).onchange = () => { saveSettings(); cost(); if (id === 'market') draw(); if (id === 'market' && items.length && place().cur !== cur) toast('Scan again to get prices in ' + place().cur + '.'); };
const ro = new ResizeObserver(layout); ro.observe($('stage'));

/* ---------- start ---------- */
async function showExample() {
  const E = EXAMPLE; await setPhoto(await (await fetch(E.photo)).blob()); isExample = true;
  items = E.items.map(([k, x, y, w, h, o]) => { const a = Array.isArray(k) ? k : E.kinds[k];
    return Object.assign(fromClaude({ name: a[0], kind: a[1], low: a[2], typical: a[3], high: a[4], sure: a[5], interest: a[6], condition: a[7], why: a[8], search: a[9], material: a[10] }, { x: x / E.w, y: y / E.h, w: w / E.w, h: h / E.h }), o || {}); });
  say('Example: a drawn table with estimated prices. Take or upload a photo of anything you want priced.');
}
(async () => {
  const s = readSettings(); if (MARKETS[s.market]) $('market').value = s.market; $('depth').value = ['1', '2', '3'].includes(s.depth) ? s.depth : '2'; if (s.live === false) $('live').checked = false; cost();
  const old = await restore();
  try {
    if (old?.blob) { await setPhoto(old.blob); items = (old.items || []).map(i => ({ alt: [], comps: [], extra: [], ...i })); cur = old.cur || 'EUR'; nextId = Math.max(0, ...items.map(i => i.id)) + 1; say(items.length ? 'Your last scan. Upload a new photo to start again.' : 'Photo ready. Choose Scan this photo.'); }
    else await showExample();
  } catch { say('Take or upload a photo to begin.'); }
  view('photo'); draw(); window.hostStarted?.();
  const c = window.claude; if (!c?.use) return;
  c.use('sample').then(f => sample = f).catch(() => {});
  window.stallIncoming = async () => { const b = await window.hostPhoto?.(); if (b) await load(b); };
  stallIncoming();
  c.use('downloads').then(d => { downloads = d; $('csv').hidden = !d; }).catch(() => {});
})();
}
