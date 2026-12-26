// Runs the scanner outside claude.ai: as an Android app or an installed web page.
// It calls the Claude API directly with the person's own key, and offers the same functions the scanner expects.
(() => {
  const A = window.AndroidHost || null, API = 'https://api.anthropic.com/v1/', CONSOLE = 'https://platform.claude.com/settings/keys';
  const MODELS = { 'claude-opus-5-6': ['Opus 5.6: best detail', 4, 20], 'claude-sonnet-5-6': ['Sonnet 5.6: about half price', 2, 10] };
  const get = (k, d = '') => { try { return localStorage.getItem(k) ?? d; } catch { return d; } }, put = (k, v) => { try { v === '' ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} };
  let key = A ? A.getKey() : get('stall-key');
  const setKey = v => { key = v; if (A) A.setKey(v); else put('stall-key', v); };
  const model = () => MODELS[get('stall-model')] ? get('stall-model') : 'claude-opus-5-6';
  const spent = () => Number(get('stall-spent', '0')) || 0;
  const fail = (code, message) => Object.assign(new Error(message || code), { code });
  const headers = () => ({ 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2026-10-21', 'anthropic-dangerous-direct-browser-access': 'true' });
  const wait = (ms, signal) => new Promise((ok, no) => { const t = setTimeout(ok, ms); signal?.addEventListener('abort', () => { clearTimeout(t); no(fail('cancelled')); }, { once: true }); });

  window.HOST_ERR = {
    bad_key: 'Claude did not accept the API key. Open Scan settings, then Claude key, and check it.',
    no_credit: 'Your Claude Console account has no credit left. Add credit there, then continue.',
    no_model: 'Your key cannot use this Claude model. Choose the other one under Claude key.',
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
    if (A) return A.saveText(filename, data);
    const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data], { type: 'text/csv' })); a.download = filename; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 9000);
  } };
  window.claude = { use: async n => n === 'sample' ? sample : n === 'downloads' ? downloads : null };

  /* ---------- key window ---------- */
  const $ = id => document.getElementById(id);
  const box = document.createElement('dialog'); box.id = 'keybox'; box.setAttribute('aria-labelledby', 'keyhead');
  box.innerHTML = `<form method="dialog"><h2 id="keyhead">Connect to Claude</h2>
    <p>The scanner uses Claude to recognise and price things. It needs an API key from your own Claude Console account. Console credit is separate from a Claude subscription.</p>
    <ol><li><a href="${CONSOLE}" target="_blank" rel="noopener noreferrer">Open the Claude Console</a> and create a key.</li><li>Set a monthly spending limit there.</li><li>Copy the key and paste it here.</li></ol>
    <label for="keyin">API key</label><input id="keyin" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="sk-ant-...">
    <label for="keymodel">Claude model</label><select id="keymodel">${Object.entries(MODELS).map(([k, v]) => `<option value="${k}">${v[0]}</option>`).join('')}</select>
    <p class="dim">${A ? 'The key is encrypted and stays on this phone.' : 'The key is saved in this browser only. Use this on your own device.'} It is sent only to Claude.</p>
    <p id="keymsg" role="status"></p>
    <div class="acts"><button type="button" id="keysave" class="go">Save and check</button><button type="button" id="keydrop">Remove key</button><button type="button" id="keyclose">Close</button></div></form>`;
  document.body.append(box);
  const bar = document.createElement('div'); bar.className = 'keybar'; bar.innerHTML = '<button type="button" id="keyopen">Claude key</button><span id="spent"></span>'; $('opts').append(bar);
  function showSpent() { $('spent').textContent = key ? `Used on this device: about $${spent().toFixed(2)}` : 'No key yet'; }
  let done = null;
  const open = () => new Promise(ok => { done = ok; $('keyin').value = ''; $('keyin').placeholder = key ? 'Saved. Paste a new key to replace it' : 'sk-ant-...'; $('keymodel').value = model(); $('keymsg').textContent = ''; $('keydrop').hidden = !key; if (!box.open) box.showModal(); });
  box.addEventListener('close', () => { showSpent(); done?.(!!key); done = null; });
  $('keyopen').onclick = open; $('keyclose').onclick = () => box.close();
  box.firstChild.onsubmit = e => { e.preventDefault(); $('keysave').click(); };
  $('keydrop').onclick = () => { setKey(''); box.close(); };
  $('keysave').onclick = async () => {
    const typed = $('keyin').value.trim(), old = key, msg = $('keymsg'); put('stall-model', $('keymodel').value);
    if (!typed && !old) { msg.textContent = 'Paste your key first.'; return; }
    key = typed || old; $('keysave').disabled = true; msg.textContent = 'Checking the key...';
    try {
      const res = await fetch(API + 'models/' + model(), { headers: headers() }); if (!res.ok) throw await problem(res);
      setKey(key); box.close();
    } catch (e) { key = old; msg.textContent = window.HOST_ERR[e.code] || window.HOST_ERR.offline; }
    $('keysave').disabled = false;
  };
  window.hostReady = async () => key ? true : open();
  showSpent();

  /* ---------- phone functions ---------- */
  if (A) {
    const def = (o, k, v) => { try { Object.defineProperty(o, k, { value: v, configurable: true }); } catch {} };
    def(navigator, 'wakeLock', { request: async () => { A.keepOn(true); return { release: async () => A.keepOn(false) }; } });
    def(navigator, 'clipboard', { writeText: async t => A.copy(t) });
    window.hostPhoto = async () => { if (!A.takeIncoming()) return null; const r = await fetch('incoming.jpg?' + Date.now()); return r.ok ? r.blob() : null; };
  } else if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
