// The install file is stored encrypted. The passcode is only used on this device and is never sent.
const $ = id => document.getElementById(id);
const say = (t, c = '') => { $('msg').textContent = t; $('msg').className = c; };
$('f').onsubmit = async e => {
  e.preventDefault();
  const code = $('code').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!code) return say('Enter the passcode.', 'bad');
  $('get').disabled = true; say('Getting the app.');
  try {
    if (!window.crypto || !crypto.subtle) throw Error('This browser cannot unlock the app. Open this page in Chrome.');
    let box;
    try { const r = await fetch('app.bin', { cache: 'no-cache' }); if (!r.ok) throw 0; box = new Uint8Array(await r.arrayBuffer()); }
    catch { throw Error('The app could not be downloaded. Check your connection and try again.'); }
    say('Checking the passcode.');
    const raw = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveKey']);
    const key = await crypto.subtle.deriveKey({ name: 'PBKDF2', hash: 'SHA-256', salt: box.slice(0, 16), iterations: 600000 }, raw, { name: 'AES-GCM', length: 256 }, false, ['decrypt']);
    let apk;
    try { apk = await crypto.subtle.decrypt({ name: 'AES-GCM', iv: box.slice(16, 28) }, key, box.slice(28)); }
    catch { throw Error('That passcode is not right. Check it and try again.'); }
    const a = document.createElement('a'), u = URL.createObjectURL(new Blob([apk], { type: 'application/vnd.android.package-archive' }));
    a.href = u; a.download = 'stall-price-scanner.apk'; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 60000);
    say('Passcode accepted. Open the downloaded file to install the app.', 'ok');
  } catch (x) { say(x.message, 'bad'); }
  $('get').disabled = false;
};
