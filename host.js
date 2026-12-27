// Runs the scanner as an installable web page. It calls the Claude API directly with the owner's key,
// which is stored only in locked form and opened with a password.
(() => {
  const API = 'https://api.anthropic.com/v1/', CONSOLE = 'https://platform.claude.com/settings/keys';
  const MODELS = { 'claude-opus-5-6': ['Opus 5.6: best detail', 4, 20], 'claude-sonnet-5-6': ['Sonnet 5.6: about half price', 2, 10] };
  const get = (k, d = '') => { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, put = (k, v) => { try { v === '' ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} };
  let key = '';
  const model = () => MODELS[get('stall-model')] ? get('stall-model') : 'claude-opus-5-6';
  const spent = () => Number(get('stall-spent', '0')) || 0;
  const fail = (code, message) => Object.assign(new Error(message || code), { code });
  const headers = () => ({ 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2026-10-21', 'anthropic-dangerous-direct-browser-access': 'true' });
  const wait = (ms, signal) => new Promise((ok, no) => { const t = setTimeout(ok, ms); signal?.addEventListener('abort', () => { clearTimeout(t); no(fail('cancelled')); }, { once: true }); });

  window.HOST_ERR = {
    bad_key: 'Claude did not accept the API key. Open Scan settings, then Access, and change it.',
    no_credit: 'Your Claude Console account has no credit left. Add credit there, then continue.',
    no_model: 'Your key cannot use this Claude model. Choose the other one under Access.',
    offline: 'No connection to Claude. Check the internet connection, then continue.',
    blocked: 'Your Claude Console organization does not allow use from an app like this one.',
    rate_limited: 'Too many requests, or your spending limit in the Claude Console is reached. Wait a while, then continue.',
    web_search_unavailable: 'Web search is switched off in your Claude Console, so prices stay estimates. Turn it on under Capabilities.',
    upstream_error: 'Claude is busy at the moment. Try again shortly.'
  };
  window.HOST_COST = 'Uses the credit of your own Claude Console account';

  async function problem(res) {
    let e = {}; try { e = (await res.json()).error || {}; } catch {}
    const m = String(e.message || '');
    if (res.status === 401) return fail(/CORS/i.test(m) ? 'blocked' : 'bad_key', m);
    if (res.status === 402 || e.type === 'billing_error' || /credit balance/i.test(m)) return fail('no_credit', m);
    if (res.status === 403) return fail('blocked', m);
    if (res.status === 404) return fail('no_model', m);
    if (res.status === 429) return fail('rate_limited', m);
    if (res.status >= 500) return fail('upstream_error', m);
    if (/web.?search/i.test(m)) return fail('web_search_unavailable', m);
    if (/image/i.test(m)) return fail('image_rejected', m);
    return fail('request_failed', m);
  }
  async function post(body, signal, beta) {
    for (let n = 0; ; n++) {
      let res;
      try { res = await fetch(API + 'messages', { method: 'POST', headers: { ...headers(), 'anthropic-beta': beta }, body: JSON.stringify(body), signal }); }
      catch (e) { if (signal?.aborted) throw fail('cancelled'); if (n < 1) { await wait(1500, signal); continue; } throw fail('offline', e.message); }
      if (res.ok) return res;
      const after = Number(res.headers.get('retry-after'));
      if (n < 3 && (res.status >= 500 || (res.status === 429 && after > 0 && after <= 60))) { await wait(after > 0 ? Math.min(after, 60) * 1000 : 2000 * 2 ** n, signal); continue; }
      throw await problem(res);
    }
  }
  // Reads one streamed reply and rebuilds its content blocks, so a paused search can be continued unchanged.
  async function readStream(res, signal, onDelta) {
    const blocks = [], raw = {}, usage = {}; let stop = '', buf = '', ended = false;
    const on = d => {
      if (d.type === 'message_start') Object.assign(usage, d.message?.usage);
      else if (d.type === 'content_block_start') { blocks[d.index] = d.content_block; raw[d.index] = ''; onDelta(blocks); }
      else if (d.type === 'content_block_delta') {
        const b = blocks[d.index], x = d.delta; if (!b) return;
        if (x.type === 'text_delta') { b.text = (b.text || '') + x.text; onDelta(blocks); }
        else if (x.type === 'input_json_delta') raw[d.index] += x.partial_json;
        else if (x.type === 'thinking_delta') b.thinking = (b.thinking || '') + x.thinking;
        else if (x.type === 'signature_delta') b.signature = (b.signature || '') + x.signature;
        else if (x.type === 'citations_delta') (b.citations ||= []).push(x.citation);
      }
      else if (d.type === 'content_block_stop') { if (raw[d.index]) try { blocks[d.index].input = JSON.parse(raw[d.index]); } catch {} }
      else if (d.type === 'message_delta') { stop = d.delta?.stop_reason || stop; Object.assign(usage, d.usage); }
      else if (d.type === 'message_stop') ended = true;
      else if (d.type === 'error') throw fail(d.error?.type === 'rate_limit_error' ? 'rate_limited' : 'upstream_error', d.error?.message);
    };
    const r = res.body.getReader(), dec = new TextDecoder();
    try {
      for (;;) {
        const { done, value } = await r.read(); if (done) break;
        buf += dec.decode(value, { stream: true });
        for (let n; (n = buf.indexOf('\n')) >= 0;) { const line = buf.slice(0, n).trim(); buf = buf.slice(n + 1); if (line.startsWith('data:')) { let d; try { d = JSON.parse(line.slice(5)); } catch { continue; } on(d); } }
      }
    } catch (e) { if (signal?.aborted) throw fail('cancelled'); if (e.code) throw e; throw fail('upstream_error', e.message); }
    if (!ended) throw fail('upstream_error', 'The reply broke off.');
    return { blocks: blocks.filter(Boolean), usage, stop };
  }
  // Text parts of one answer belong together; after a search a new line starts.
  const textOf = blocks => { let out = '', was = ''; for (const b of blocks) { if (!b) continue; if (b.type === 'text') { if (out && was !== 'text' && !out.endsWith('\n')) out += '\n'; out += b.text || ''; } was = b.type; } return out; };
  const b64 = blob => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(r.result.slice(r.result.indexOf(',') + 1)); r.onerror = () => no(fail('image_rejected')); r.readAsDataURL(blob); });
  function count(u, m) {
    const [, i, o] = MODELS[m], c = ((u.input_tokens || 0) * i + (u.cache_creation_input_tokens || 0) * i * 1.25 + (u.cache_read_input_tokens || 0) * i * .05 + (u.output_tokens || 0) * o) / 1e6 + (u.server_tool_use?.web_search_requests || 0) * .01;
    put('stall-spent', String(spent() + c)); showSpent();
  }

  async function sample(input, opt = {}) {
    if (!key) throw fail('bad_key');
    const m = model(), pics = await Promise.all((opt.images || []).map(async b => ({ type: 'image', source: { type: 'base64', media_type: b.type || 'image/jpeg', data: await b64(b) } })));
    const messages = [{ role: 'user', content: [...pics, { type: 'text', text: input }] }], all = [];
    const body = { model: m, max_tokens: 32000, stream: true, fallbacks: 'default', output_config: { effort: opt.modelTier === 'complex' ? 'high' : 'medium' }, messages };
    if (opt.webSearch) body.tools = [{ type: 'web_search_20260318', name: 'web_search', max_uses: 10, allowed_callers: ['direct'] }];
    let last;
    for (let n = 0; n < 6; n++) {
      last = await readStream(await post(body, opt.signal, 'server-side-fallback-2026-07-01'), opt.signal, now => opt.onText?.({ text: textOf([...all, ...now]) }));
      count(last.usage, m); all.push(...last.blocks);
      if (last.stop !== 'pause_turn') break;
      messages.push({ role: 'assistant', content: last.blocks });
    }
    if (last.stop === 'refusal') throw fail('refused');
    const sources = [], seen = new Set(), add = (url, title) => { if (url && !seen.has(url)) { seen.add(url); sources.push({ url, title: title || '' }); } };
    for (const b of all) { if (b.type === 'web_search_tool_result' && Array.isArray(b.content)) for (const s of b.content) add(s.url, s.title); for (const c of b.citations || []) add(c.url, c.title); }
    const text = textOf(all); if (!text.trim()) throw fail('empty_completion');
    return { text, sources, truncated: last.stop === 'max_tokens' || last.stop === 'pause_turn' };
  }
  sample.limits = async () => ({ images: { maxCount: 8 }, webSearch: { maxSearches: 10 } });

  const downloads = { save: async ({ filename, data }) => {
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'text/csv' })); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 9000);
  } };
  window.claude = { use: async n => n === 'sample' ? sample : n === 'downloads' ? downloads : null };

  const $ = id => document.getElementById(id);
  /* ---------- password lock, set-up and installing ---------- */
  const SL = /^sl/i.test(navigator.language || ''), PHONE = matchMedia('(pointer:coarse)').matches && Math.min(screen.width, screen.height) < 700;
  const HOME = location.origin + location.pathname.replace(/[^/]*$/, '');
  const T = SL ? {
    unlock: 'Vpiši geslo', unlockText: 'To je geslo, ki si ga izbral pri nastavitvi skenerja.', pass: 'Geslo', remember: 'Zapomni si na tej napravi', open: 'Odpri', opening: 'Odpiram ...', wrong: 'Napačno geslo.',
    later: 'Ne zdaj', close: 'Zapri', anew: 'Nastavi znova', setup: 'Nastavi skener', setupText: 'To narediš samo enkrat. Potem na telefonu vpišeš le še geslo.',
    s1: 'Ustvari ključ v Claude Console', s2: 'Tam nastavi tudi mesečno omejitev porabe.', s3: 'Ključ prilepi sem in izberi geslo.', key: 'Ključ Claude', newpass: 'Izberi geslo (vsaj 10 znakov)', model: 'Model Claude', save: 'Shrani in preveri', checking: 'Preverjam ključ ...',
    needKey: 'Najprej prilepi ključ.', short: 'Geslo naj ima vsaj 10 znakov.', safe: 'Ključ se zaklene z geslom in ostane na tvojih napravah. Pošlje se samo Claudu. Vsak pregled porabi dobroimetje v Claude Console.',
    onPc: `Najlažje gre z računalnikom. Tam odpri <b>${HOME.replace('https://', '')}</b>, nastavi skener in s telefonom poslikaj kodo QR, ki se pokaže.`, here: 'Nastavi kar na tem telefonu',
    install: 'Namesti', installNow: 'Namesti zdaj', installText: 'Skener dobi svojo ikono in se odpre kot aplikacija.', menu: 'V Chromu odpri meni s tremi pikami in izberi Namesti aplikacijo ali Dodaj na začetni zaslon.', ios: 'V Safariju tapni Deli, nato Dodaj na začetni zaslon.', done: 'Skener je nameščen.',
    phone: 'Odpri na telefonu', phoneText: 'S kamero telefona poslikaj kodo in vpiši isto geslo. Koda vsebuje zaklenjen ključ, zato je ne objavljaj.', phoneFirst: 'Koda QR za telefon se pokaže, ko nastaviš skener.',
    settings: 'Dostop do Clauda', change: 'Zamenjaj ključ ali geslo', lock: 'Zakleni', forget: 'Odstrani s te naprave', account: 'Dostop', used: 'Porabljeno na tej napravi: približno $', none: 'Skener še ni nastavljen', locked: 'Zaklenjeno', old: 'Ta brskalnik ne podpira zaklepanja. Uporabi novejši Chrome, Edge ali Safari.'
  } : {
    unlock: 'Enter the password', unlockText: 'This is the password you chose when you set up the scanner.', pass: 'Password', remember: 'Remember on this device', open: 'Open', opening: 'Opening...', wrong: 'Wrong password.',
    later: 'Not now', close: 'Close', anew: 'Set up again', setup: 'Set up the scanner', setupText: 'You do this only once. After that, the phone needs only the password.',
    s1: 'Create a key in the Claude Console', s2: 'Set a monthly spending limit there too.', s3: 'Paste the key here and choose a password.', key: 'Claude key', newpass: 'Choose a password (10 or more characters)', model: 'Claude model', save: 'Save and check', checking: 'Checking the key...',
    needKey: 'Paste your key first.', short: 'Use at least 10 characters for the password.', safe: 'The key is locked with your password and stays on your devices. It is sent only to Claude. Each scan uses credit in your Claude Console.',
    onPc: `A computer makes this easier. Open <b>${HOME.replace('https://', '')}</b> there, set up the scanner, and scan the QR code it shows with this phone.`, here: 'Set up on this phone instead',
    install: 'Install', installNow: 'Install now', installText: 'The scanner gets its own icon and opens like an app.', menu: 'In Chrome, open the three-dot menu and choose Install app or Add to Home screen.', ios: 'In Safari, tap Share, then Add to Home Screen.', done: 'The scanner is installed.',
    phone: 'Open on your phone', phoneText: 'Scan the code with your phone camera and enter the same password. The code holds the locked key, so do not post it anywhere.', phoneFirst: 'The QR code for your phone appears once the scanner is set up.',
    settings: 'Claude access', change: 'Change key or password', lock: 'Lock', forget: 'Remove from this device', account: 'Access', used: 'Used on this device: about $', none: 'Not set up yet', locked: 'Locked', old: 'This browser cannot lock the key. Use a current Chrome, Edge or Safari.'
  };
  const SETUP_ERR = SL ? { bad_key: 'Claude ključa ni sprejel. Preveri, ali je prilepljen v celoti.', no_credit: 'Na računu Claude Console ni dobroimetja. Dodaj ga in poskusi znova.', no_model: 'Ta ključ ne more uporabljati izbranega modela. Izberi drugega.', blocked: 'Nastavitve računa Claude Console ne dovolijo uporabe iz brskalnika.', rate_limited: 'Preveč zahtev ali dosežena omejitev porabe. Poskusi pozneje.', upstream_error: 'Claude je trenutno zaseden. Poskusi čez nekaj minut.', offline: 'Ni povezave s Claudom. Preveri internet in poskusi znova.' } : { ...window.HOST_ERR, bad_key: 'Claude did not accept the key. Check that all of it was pasted.', no_model: 'This key cannot use the chosen model. Choose the other one.' };
  const OK = !!window.crypto?.subtle, te = new TextEncoder();
  const toB = u => btoa(String.fromCharCode(...u)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, ''), fromB = s => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
  // The locked key is: 16 bytes salt, 12 bytes IV, then the AES-256-GCM text. The password never leaves this page.
  const derive = async (pass, salt) => crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt, iterations: 600000 }, await crypto.subtle.importKey('raw', te.encode(pass.normalize('NFC')), 'PBKDF2', false, ['deriveKey']), { name: 'AES-GCM', length: 256 }, false, ['encrypt', 'decrypt']);
  const unseal = async (v, k) => { const b = fromB(v); return new TextDecoder().decode(await crypto.subtle.decrypt({ name: 'AES-GCM', iv: b.subarray(16, 28) }, k, b.subarray(28))); };
  // "Remember" keeps the derived key in this browser's database in a form that cannot be read out.
  const idb = f => new Promise((ok, no) => { const o = indexedDB.open('stall-lock', 1); o.onupgradeneeded = () => o.result.createObjectStore('k'); o.onerror = () => no(o.error); o.onsuccess = () => { const t = o.result.transaction('k', 'readwrite'), r = f(t.objectStore('k')); t.oncomplete = () => { o.result.close(); ok(r?.result); }; t.onerror = () => { o.result.close(); no(t.error); }; }; });
  const remember = k => idb(s => k ? s.put(k, 'key') : s.delete('key')).catch(() => {});
  const VALID = /^[A-Za-z0-9_-]{60,600}$/, fromLink = () => { const v = (location.hash.match(/^#v=(.+)$/) || [])[1] || ''; return VALID.test(v) ? v : ''; };
  let vault = get('stall-vault'), incoming = fromLink();
  if (incoming && incoming === vault) { incoming = ''; history.replaceState(null, '', HOME); }

  const box = document.createElement('dialog'); box.id = 'keybox'; box.setAttribute('aria-labelledby', 'keyhead'); document.body.append(box);
  const bar = document.createElement('div'); bar.className = 'keybar'; bar.innerHTML = `<button type="button" id="keyopen">${T.account}</button><span id="spent"></span>`; $('opts').append(bar);
  const inst = document.createElement('button'); inst.type = 'button'; inst.id = 'install'; inst.setAttribute('aria-label', T.install);
  inst.innerHTML = `<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v11m-5-5 5 5 5-5M5 20h14"/></svg><span>${T.install}</span>`;
  document.querySelector('.tools').append(inst);
  const standalone = matchMedia('(display-mode: standalone)'); inst.hidden = standalone.matches;
  function showSpent() { $('spent').textContent = key ? T.used + spent().toFixed(2) : vault || incoming ? T.locked : T.none; }
  let done = null, offer = null, installed = false;
  const show = html => { box.innerHTML = html; if (!box.open) box.showModal(); box.scrollTop = 0; };
  const msg = t => { $('keymsg').textContent = t; };
  const later = () => { $('keyclose').onclick = () => box.close(); };
  box.addEventListener('close', () => { box.innerHTML = ''; showSpent(); done?.(!!key); done = null; });

  function unlockView() {
    show(`<form><h2 id="keyhead">${T.unlock}</h2><p>${T.unlockText}</p><input type="text" name="username" autocomplete="username" value="Stall price scanner" hidden>
      <label for="keypass">${T.pass}</label><input id="keypass" type="password" autocomplete="current-password" autofocus>
      <label class="tick"><input id="keyrem" type="checkbox" checked> ${T.remember}</label><p id="keymsg" role="alert"></p>
      <div class="acts"><button id="keygo" class="go">${T.open}</button><button type="button" id="keyclose">${T.later}</button><button type="button" id="keynew">${T.anew}</button></div></form>`);
    later(); $('keynew').onclick = setupView;
    box.firstChild.onsubmit = async e => {
      e.preventDefault(); const b = $('keygo'); if (b.disabled) return; msg(''); b.disabled = true; b.textContent = T.opening;
      const v = incoming || vault, rem = $('keyrem').checked;
      try {
        const k = await derive($('keypass').value, fromB(v).subarray(0, 16)), plain = await unseal(v, k);
        key = plain; vault = v; put('stall-vault', v); await remember(rem ? k : null);
        if (incoming) { incoming = ''; history.replaceState(null, '', HOME); if (PHONE && !standalone.matches) return installView(); }
        box.close();
      } catch { msg(T.wrong); b.disabled = false; b.textContent = T.open; $('keypass').select(); }
    };
  }
  function setupView() {
    const form = `<ol><li><a href="${CONSOLE}" target="_blank" rel="noopener noreferrer">${T.s1}</a>.</li><li>${T.s2}</li><li>${T.s3}</li></ol>
      <label for="keyin">${T.key}</label><input id="keyin" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="sk-ant-...">
      <input type="text" name="username" autocomplete="username" value="Stall price scanner" hidden>
      <label for="keypass">${T.newpass}</label><input id="keypass" type="password" autocomplete="new-password">
      <label for="keymodel">${T.model}</label><select id="keymodel">${Object.entries(MODELS).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('')}</select>
      <label class="tick"><input id="keyrem" type="checkbox" checked> ${T.remember}</label><p class="dim">${T.safe}</p><p id="keymsg" role="alert"></p>
      <div class="acts"><button id="keygo" class="go">${T.save}</button></div>`;
    show(`<form><h2 id="keyhead">${T.setup}</h2>${PHONE ? `<p>${T.onPc}</p><details><summary>${T.here}</summary>${form}</details>` : `<p>${T.setupText}</p>${form}`}<div class="acts"><button type="button" id="keyclose">${T.later}</button></div></form>`);
    later(); $('keymodel').value = model(); if (!OK) { msg(T.old); $('keygo').disabled = true; }
    box.firstChild.onsubmit = async e => {
      e.preventDefault(); const typed = $('keyin').value.trim(), pass = $('keypass').value, b = $('keygo'), old = key; if (b.disabled) return;
      if (!typed) return msg(T.needKey); if (pass.length < 10) return msg(T.short);
      put('stall-model', $('keymodel').value); b.disabled = true; msg(T.checking); key = typed;
      try {
        let res; try { res = await fetch(API + 'models/' + model(), { headers: headers() }); } catch { throw fail('offline'); }
        if (!res.ok) throw await problem(res);
        const salt = crypto.getRandomValues(new Uint8Array(16)), iv = crypto.getRandomValues(new Uint8Array(12)), k = await derive(pass, salt);
        const c = new Uint8Array(await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, k, te.encode(typed)));
        vault = toB(new Uint8Array([...salt, ...iv, ...c])); incoming = ''; put('stall-vault', vault); if (location.hash) history.replaceState(null, '', HOME);
        await remember($('keyrem')?.checked ? k : null); installView();
      } catch (e) { key = old; if ($('keymsg')) { msg(SETUP_ERR[e.code] || SETUP_ERR.upstream_error); b.disabled = false; } }
    };
  }
  function qr(text) {
    const m = window.makeQR(text), n = m.length, d = m.map((r, y) => r.map((v, x) => v ? `M${x + 4} ${y + 4}h1v1h-1z` : '').join('')).join('');
    return `<svg class="qr" role="img" aria-label="QR" viewBox="0 0 ${n + 8} ${n + 8}" shape-rendering="crispEdges"><path fill="#fff" d="M0 0h${n + 8}v${n + 8}H0z"/><path fill="#000" d="${d}"/></svg>`;
  }
  function installView() {
    const ios = /iPhone|iPad/.test(navigator.userAgent), way = installed ? `<p>${T.done}</p>` : offer ? `<p>${T.installText}</p><div class="acts"><button type="button" id="keyinst" class="go">${T.installNow}</button></div>` : `<p>${T.installText} ${ios ? T.ios : T.menu}</p>`;
    show(`<div><h2 id="keyhead">${T.install}</h2>${standalone.matches ? '' : way}${PHONE ? '' : `<h3>${T.phone}</h3>${vault ? `<p>${T.phoneText}</p>${qr(HOME + '#v=' + vault)}` : `<p>${T.phoneFirst}</p>`}`}<div class="acts"><button type="button" id="keyclose">${T.close}</button></div></div>`);
    later(); if ($('keyinst')) $('keyinst').onclick = async () => { const o = offer; offer = null; o.prompt(); const r = await o.userChoice; if (r.outcome === 'accepted') installed = true; if (box.open) installView(); };
  }
  function accessView() {
    show(`<div><h2 id="keyhead">${T.settings}</h2><label for="keymodel">${T.model}</label><select id="keymodel">${Object.entries(MODELS).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('')}</select><p class="dim">${T.used}${spent().toFixed(2)}</p>
      <div class="acts"><button type="button" id="keynew">${T.change}</button><button type="button" id="keylock">${T.lock}</button><button type="button" id="keydrop">${T.forget}</button><button type="button" id="keyclose">${T.close}</button></div></div>`);
    later(); $('keymodel').value = model(); $('keymodel').onchange = e => put('stall-model', e.target.value); $('keynew').onclick = setupView;
    $('keylock').onclick = async () => { key = ''; await remember(null); box.close(); };
    $('keydrop').onclick = async () => { key = vault = ''; put('stall-vault', ''); await remember(null); box.close(); };
  }
  addEventListener('beforeinstallprompt', e => { e.preventDefault(); offer = e; if (box.open && $('keyhead')?.textContent === T.install) installView(); });
  addEventListener('appinstalled', () => { installed = true; inst.hidden = true; });
  addEventListener('hashchange', () => { const v = fromLink(); if (v && v !== vault) { incoming = v; unlockView(); } });
  inst.onclick = installView; $('keyopen').onclick = () => key ? accessView() : vault || incoming ? unlockView() : setupView();
  const boot = (async () => {
    if (vault && !incoming && OK) { const k = await idb(s => s.get('key')).catch(() => null); if (k) try { key = await unseal(vault, k); } catch {} }
    showSpent(); if (!key || incoming) vault || incoming ? unlockView() : setupView();
  })();
  window.hostReady = async () => { await boot; if (key) return true; return new Promise(ok => { done = ok; vault || incoming ? unlockView() : setupView(); }); };
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
