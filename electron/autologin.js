'use strict';
// Saved logins + automatic sign-in for portal tabs (desktop app only).
//
// - Credentials are encrypted with the system keyring (Electron safeStorage)
//   and stored in data/credentials.json (mode 600). They live only in this
//   main process: never in the OneTask page or the local web server.
// - A login is typed only into a page whose host belongs to that portal
//   (or Microsoft's sign-in page, for Microsoft accounts), and only when the
//   site is reachable.
// - A saved login is tied to the app address it was saved for: if the
//   address changes (in Settings, or by anything editing the settings file),
//   it is not typed until you save it again.
// - On an http:// (unencrypted) address a password is typed only if you
//   allowed it for that login; never on an http page of an https app.
// - One rejected attempt, a captcha, or a multi-factor prompt pauses
//   auto sign-in for that portal until you sign in yourself or re-save the
//   login, so a wrong password can never lock your account.
const { safeStorage, webContents } = require('electron');
const fs = require('fs');
const path = require('path');
const net = require('net');

const MS_HOSTS = ['login.microsoftonline.com', 'login.microsoft.com', 'login.live.com'];
// Tests only (test/autologin-ms.e2e.js adds its local stand-in): hosts allowed without https.
const MS_HTTP_TEST = new Set();

const RECIPES = {
  microsoft: {
    // Classic ids first, then the newer Microsoft sign-in page.
    user: '#i0116, input[name="loginfmt"]', pass: '#i0118, input[name="passwd"]',
    next: '#idSIButton9, [data-testid="primaryButton"], input[type="submit"], button[type="submit"]',
    submit: '#idSIButton9, [data-testid="primaryButton"], input[type="submit"], button[type="submit"]',
    // "Stay signed in?": answered Yes (with "Don't show this again"), so the next start needs no sign-in.
    kmsi: '#KmsiCheckboxField, #KmsiDescription, input[name="DontShowAgain"]', kmsiText: 'stay signed in',
    kmsiYes: '#idSIButton9, #acceptButton, [data-testid="primaryButton"]', pick: 'div[data-test-id]',
    mfa: '#idDiv_SAOTCAS_Title, #idDiv_SAOTCC_Title, #idTxtBx_SAOTCC_OTC, #idRichContext_DisplaySign, #idDiv_SAASDS_Title, #idDiv_SAASTO_Title',
    // Pages only you can answer: stop and say which one it is.
    stop: [
      ['approve sign.?in request|enter code|verify your identity|approve the request', 'Microsoft wants you to approve the sign-in (multi-factor). Do it yourself once'],
      ['more information required|keep your account secure|set up your account|action required', 'Microsoft wants more security details (for example the Authenticator app). Finish that step yourself'],
      ['update your password|password has expired|change your password', 'Microsoft wants you to change your password. Change it, then save the new one in OneTask'],
      ['permissions requested|need admin approval|approval required', 'Microsoft is asking for permission for this app. Answer it yourself'],
      ['account (is )?locked|been locked', 'Microsoft says the account is locked. Sign in yourself after it is unlocked'],
    ],
    error: '#usernameError, #passwordError, #passwordError_div, [data-testid="errorText"], #field-error-message',
  },
  jira: {
    user: '#login-form-username, input[name="os_username"]', pass: '#login-form-password, input[name="os_password"]', remember: '#login-form-remember-me',
    submit: '#login-form-submit, #login', error: '.aui-message-error, #login-form .error', loginPath: '/login.jsp?os_destination=%2Fsecure%2FDashboard.jspa',
  },
  serviceops: { user: 'input[name="username"]', pass: 'input[name="password"]', submit: '#login-btn, form [type="submit"]', error: '.ant-alert-error, .ant-form-item-explain-error, .ant-message-error', loginPath: '/login' },
  keka: {
    user: 'input[name="UserName"], #email', pass: 'input[type="password"]', submit: 'form.js-keka-login [type="submit"], form [type="submit"]',
    providers: { password: 'button[name="provider"][value="UserName"]', microsoft: 'button[name="provider"][value="Office365"]' },
    error: '.field-validation-error, .validation-summary-errors, .alert-danger', sso: true, extraHosts: ['keka.com'],
  },
  generic: {
    user: 'input[type="email"], input[name*="user" i], input[name*="login" i], input[name*="email" i], input[name="identifier"], input[type="text"]', pass: 'input[type="password"]',
    submit: 'form [type="submit"], button[type="submit"]', error: '[role="alert"], .alert-danger, .error-message',
  },
};

// Which saved login a portal uses: Teams and Outlook share the Microsoft one.
function credKey(portal) {
  return portal.probe === 'teams' || portal.probe === 'outlook' ? 'microsoft' : portal.id;
}

function recipeName(portal) {
  if (portal.probe === 'teams' || portal.probe === 'outlook') return 'microsoft';
  if (['jira', 'serviceops'].includes(portal.probe)) return portal.probe;
  if (/(^|\.)keka\.com$/i.test(new URL(portal.url).hostname)) return 'keka';
  return 'generic';
}

function recipeFor(portal) {
  const r = { ...RECIPES[recipeName(portal)] };
  return r;
}

function originOf(url) { try { return new URL(url).origin; } catch { return ''; } }

function hostAllowed(host, portal, recipe) {
  if (recipeName(portal) === 'microsoft') return MS_HOSTS.includes(host);
  const own = new URL(portal.url).host;
  if (host === own) return true;
  return (recipe.extraHosts || []).some((d) => host === d || host.endsWith('.' + d));
}

/* ---------------------------------------------------------- credential store */
class CredStore {
  constructor(dataDir) { this.file = path.join(dataDir, 'credentials.json'); }

  available() {
    if (!safeStorage.isEncryptionAvailable()) return { ok: false, backend: 'none' };
    const backend = typeof safeStorage.getSelectedStorageBackend === 'function' ? safeStorage.getSelectedStorageBackend() : 'os';
    // "basic_text" means no keyring: the key would be a constant, so refuse.
    return { ok: backend !== 'basic_text' && backend !== 'unknown', backend };
  }

  read() {
    try {
      const j = JSON.parse(fs.readFileSync(this.file, 'utf8'));
      return JSON.parse(safeStorage.decryptString(Buffer.from(j.blob, 'base64')));
    } catch { return {}; }
  }

  write(map) {
    if (!this.available().ok) throw new Error('No system keyring available to encrypt the login');
    const blob = safeStorage.encryptString(JSON.stringify(map)).toString('base64');
    const tmp = this.file + '.tmp';
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(tmp, JSON.stringify({ version: 1, blob }), { mode: 0o600 });
    fs.renameSync(tmp, this.file);
    fs.chmodSync(this.file, 0o600);
  }
}

/* -------------------------------------------------------------- reachability */
// A plain TCP connect: no cookies, no request. Answers "can I get to this host?".
function connectOnce(url, timeout) {
  return new Promise((resolve) => {
    let u;
    try { u = new URL(url); } catch { return resolve(false); }
    const port = Number(u.port) || (u.protocol === 'https:' ? 443 : 80);
    const s = net.connect({ host: u.hostname, port, timeout });
    const done = (ok) => { s.destroy(); resolve(ok); };
    s.once('connect', () => done(true));
    s.once('timeout', () => done(false));
    s.once('error', () => done(false));
  });
}

// Two tries (3 s, then 5 s) so one network blip doesn't mark a site as offline.
async function reachable(url) {
  return (await connectOnce(url, 3000)) || (await connectOnce(url, 5000));
}

/* ------------------------------------------------------------ sign-in steps */
// Runs inside the login page. Fills one step (email page, password page,
// "stay signed in?" page) and reports what it did. R = selectors, C = login.
function stepScript(R, C) {
  return `(async (R, C) => {
    const vis = (e) => !!e && !e.disabled && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
    const q = (sel) => sel ? [...document.querySelectorAll(sel)].find(vis) || null : null;
    const wait = (ms) => new Promise((r) => setTimeout(r, ms));
    // The page's own title ("Stay signed in?", "Enter password"), never an address.
    const heading = () => { const h = q('#loginHeader, [role="heading"], h1, .title, .text-title'); return h ? h.innerText.trim().replace(/\\S+@\\S+/g, '…').replace(/\\s+/g, ' ').slice(0, 80) : ''; };
    const isKmsi = () => !!q(R.kmsi) || (!!R.kmsiText && heading().toLowerCase().includes(R.kmsiText));
    const stopped = () => {
      if (!R.stop) return null;
      const text = (heading() + ' ' + (document.body ? document.body.innerText.slice(0, 600) : '')).toLowerCase();
      const hit = R.stop.find(([re]) => new RegExp(re, 'i').test(text));
      return hit ? hit[1] : null;
    };
    for (let i = 0; i < 25 && !(q(R.user) || q(R.pass) || isKmsi() || q(R.mfa) || stopped() || (R.providers && q(R.providers.password))); i++) await wait(300);
    const captcha = [...document.querySelectorAll('iframe[src*="recaptcha"], iframe[src*="hcaptcha"], iframe[title*="captcha" i], .h-captcha, #captcha')].some(vis);
    if (captcha) return { action: 'captcha' };
    if (q(R.mfa)) return { action: 'mfa' };
    const err = q(R.error);
    const errText = err ? err.innerText.trim().slice(0, 160) : '';
    if (errText && window.__onetaskSubmitted) return { action: 'error', message: errText };
    const set = (el, v) => {
      el.focus();
      const d = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value');
      d.set.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.blur();
    };
    const press = (btn, el) => { window.__onetaskSubmitted = true; if (btn) btn.click(); else if (el && el.form) el.form.requestSubmit(); };
    if (isKmsi()) {
      const c = q('#KmsiCheckboxField, input[name="DontShowAgain"], input[type="checkbox"]');
      if (c && c.type === 'checkbox' && !c.checked) c.click();
      const yes = q(R.kmsiYes) || [...document.querySelectorAll('button, input[type="submit"]')].find((b) => vis(b) && /^yes$/i.test((b.innerText || b.value || '').trim()));
      if (!yes) return { action: 'stop', message: 'Microsoft asked "Stay signed in?" but OneTask could not find the Yes button. Click Yes yourself', heading: heading() };
      press(yes);
      return { action: 'submitted', step: 'stay-signed-in' };
    }
    const stop = stopped();
    if (stop && !q(R.user) && !q(R.pass)) return { action: 'stop', message: stop, heading: heading() };
    if (R.pick && C.username) {
      const tile = [...document.querySelectorAll(R.pick)].find((t) => vis(t) && (t.getAttribute('data-test-id') || '').toLowerCase() === C.username.toLowerCase());
      if (tile && !q(R.user) && !q(R.pass)) { tile.click(); return { action: 'submitted', step: 'pick-account' }; }
    }
    const u = q(R.user), p = q(R.pass);
    if (R.providers && !p) {
      const pb = q(R.providers[C.method === 'microsoft' ? 'microsoft' : 'password']);
      if (pb && (!u || u.value)) { press(pb); return { action: 'submitted', step: 'provider' }; }
    }
    if (!u && !p) return { action: 'no-form', heading: heading() };
    const again = (step) => ({ action: 'error', message: errText || 'the ' + (step === 'password' ? 'sign-in' : step) + ' page came back without an error message', again: true, hasErr: !!errText });
    if (u && !p && C.done.includes('username')) return again('email');
    if (p && C.done.includes('password')) return again('password');
    if (u && !p) { if (!C.username) return { action: 'no-login' }; set(u, C.username); await wait(200); press(q(R.next) || q(R.submit), u); return { action: 'submitted', step: 'username' }; }
    if (!C.password) return { action: 'no-login' };
    if (u && !u.value) set(u, C.username);
    set(p, C.password);
    const rem = q(R.remember); if (rem && !rem.checked) rem.click();
    await wait(200);
    press(q(R.submit), p);
    return { action: 'submitted', step: 'password' };
  })(${JSON.stringify(R)}, ${JSON.stringify(C)})`;
}

// Where the page is now: which field is showing and any error text.
function stateScript(R, field) {
  return `(() => {
    const vis = (e) => !!e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== 'hidden';
    const any = (s) => !!s && [...document.querySelectorAll(s)].some(vis);
    const err = [...document.querySelectorAll(${JSON.stringify(R.error || '')} || 'x-none')].find(vis);
    return { field: any(${JSON.stringify(field || '')}), err: !!(err && err.innerText.trim()), next: any(${JSON.stringify([R.kmsi, R.mfa].filter(Boolean).join(', '))}) };
  })()`;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// executeJavaScript can hang while the page is leaving: give up after ms.
function runIn(wc, code, ms = 12000) {
  return Promise.race([wc.executeJavaScript(code), sleep(ms).then(() => { throw new Error('page did not answer'); })]);
}

function waitForPage(wc, ms) {
  return new Promise((resolve) => {
    let t;
    const done = () => { clearTimeout(t); wc.removeListener('did-stop-loading', settle); wc.removeListener('did-navigate-in-page', settle); setTimeout(resolve, 1500); };
    const settle = () => done();
    wc.once('did-stop-loading', settle);
    wc.once('did-navigate-in-page', settle);
    t = setTimeout(done, ms);
  });
}

// After pressing a button, wait until the page has really moved on: a new page
// loaded, the field just filled went away, an error or the next question
// showed, or ms passed ('timeout'). Looking straight after the click misread a
// sign-in page that was still busy as "password rejected".
async function settle(wc, R, field, ms = 15000) {
  const end = Date.now() + ms;
  let left = false;
  const onNav = (e, url, inPlace, isMain) => {
    const main = e && typeof e.isMainFrame === 'boolean' ? e.isMainFrame : isMain;
    const same = e && typeof e.isSameDocument === 'boolean' ? e.isSameDocument : inPlace;
    if (main && !same) left = true;
  };
  wc.on('did-start-navigation', onNav);
  try {
    await sleep(500);
    while (Date.now() < end) {
      if (wc.isDestroyed()) return 'closed';
      if (left) {
        while (Date.now() < end && !wc.isDestroyed() && wc.isLoading()) await sleep(300);
        await sleep(1000);
        return 'loaded';
      }
      try {
        const s = await runIn(wc, stateScript(R, field), 3000);
        if (!s.field || s.err || s.next) { await sleep(800); return 'changed'; }
      } catch { /* leaving the page: the next turn sees it */ }
      await sleep(400);
    }
    return 'timeout';
  } finally {
    if (!wc.isDestroyed()) wc.removeListener('did-start-navigation', onNav);
  }
}

/* ------------------------------------------------------------------- engine */
class AutoLogin {
  constructor(dataDir) {
    this.store = new CredStore(dataDir);
    this.state = {};                 // portal id -> { running, last, attempts:[], paused, message, ok }
  }

  st(pid) { return (this.state[pid] = this.state[pid] || { running: false, last: 0, attempts: [], paused: false, message: '', ok: null }); }

  // What the Settings page may see: never the password itself.
  list(portals) {
    const creds = this.store.read();
    const keys = [];
    for (const p of portals) { const k = credKey(p); if (!keys.includes(k)) keys.push(k); }
    return {
      keyring: this.store.available(),
      rows: keys.map((k) => {
        const ps = portals.filter((p) => credKey(p) === k);
        const c = creds[k] || {};
        const st = ps.map((p) => this.st(p.id));
        const paused = st.find((s) => s.paused);
        return {
          key: k, label: k === 'microsoft' ? 'Microsoft 365 (Teams, Outlook)' : ps[0].name, portals: ps.map((p) => p.id),
          username: c.username || '', hasPassword: !!c.password, enabled: !!c.enabled, method: c.method || 'password',
          keka: recipeName(ps[0]) === 'keka',
          http: k !== 'microsoft' && /^http:/i.test(ps[0].url), allowHttp: !!c.allowHttp,
          moved: k !== 'microsoft' && !!c.origin && c.origin !== originOf(ps[0].url),
          status: paused ? `Paused: ${paused.message}` : st.some((s) => s.ok) ? 'Signed in automatically' : '',
        };
      }),
    };
  }

  // origin: the app address this login is for (null for the Microsoft login,
  // which is only ever typed on Microsoft's own sign-in sites).
  save(key, { username, password, enabled, method, allowHttp }, origin) {
    const creds = this.store.read();
    const cur = creds[key] || {};
    creds[key] = {
      username: typeof username === 'string' ? username.trim() : cur.username || '',
      password: typeof password === 'string' && password ? password : cur.password || '',
      enabled: !!enabled, method: method === 'microsoft' ? 'microsoft' : 'password', savedAt: new Date().toISOString(),
      ...(origin ? { origin } : {}),
      allowHttp: typeof allowHttp === 'boolean' ? allowHttp : !!cur.allowHttp,
    };
    this.store.write(creds);
    for (const s of Object.values(this.state)) { s.paused = false; s.message = ''; s.attempts = []; }   // a new login gets a fresh try
  }

  clear(key) {
    const creds = this.store.read();
    delete creds[key];
    this.store.write(creds);
  }

  // You (or OneTask) are signed in: lift any pause.
  loginOk(pid) { const s = this.st(pid); s.paused = false; s.message = ''; s.attempts = []; }

  // "Try again" on the sign-in bar: lift the pause and the 2-minute wait, but
  // keep the 3-tries-an-hour limit so a wrong password can't lock the account.
  retry(pid) { const s = this.st(pid); s.paused = false; s.message = ''; s.last = 0; }

  pause(pid, message, steps, page) {
    const s = this.st(pid);
    s.paused = true; s.message = message; s.ok = false;
    return { paused: true, message, steps: steps || [], page: page || '' };
  }

  async run(portal, wc) {
    const pid = portal.id;
    const s = this.st(pid);
    if (s.running) return { skipped: 'running' };
    if (s.paused) return { skipped: 'paused', message: s.message };
    const creds = this.store.read();
    const key = credKey(portal);
    const own = creds[key];
    const recipe = recipeFor(portal);
    const usesMs = key === 'microsoft' || (recipe.sso && own && own.method === 'microsoft');
    if (!(own && own.enabled) && !(usesMs && creds.microsoft && creds.microsoft.enabled)) return { skipped: 'no-login' };
    // Tied to its address, and http only when allowed (see the top of this file).
    const appUrl = new URL(portal.url);
    if (own && own.password && key !== 'microsoft') {
      if (!own.origin) {
        // Saved before logins were tied to addresses: tie it to today's address.
        // You chose these logins yourself, so http ones keep working (Settings shows a warning).
        own.origin = appUrl.origin;
        if (appUrl.protocol === 'http:') own.allowHttp = true;
        try { this.store.write(creds); } catch { /* keep going; tied again next time */ }
      } else if (own.origin !== appUrl.origin) {
        return this.pause(pid, `the address of ${portal.name} changed since its login was saved (from ${new URL(own.origin).host} to ${appUrl.host}), so OneTask did not type it there. Save the login again in Settings > Accounts if the new address is right`);
      }
      if (appUrl.protocol === 'http:' && !own.allowHttp) {
        return this.pause(pid, `${portal.name} uses an unencrypted (http) address, so anything typed there (passwords included) crosses the network readable. Allow it for this login in Settings > Accounts, or sign in yourself`);
      }
    }
    const now = Date.now();
    s.attempts = s.attempts.filter((t) => now - t < 3600000);
    if (now - s.last < 120000 || s.attempts.length >= 3) return { skipped: 'throttled' };
    if (!(await reachable(portal.url))) return { skipped: 'unreachable' };
    s.running = true;
    s.last = now;
    s.attempts.push(now);
    let submitted = 0;
    let navigated = false;
    let lastPage = '';
    const steps = [];                // what OneTask did, in order (for the log)
    const done = {};                 // host -> steps already submitted there (never repeated)
    const stop = (msg) => this.pause(pid, msg, steps, lastPage);
    try {
      for (let i = 0; i < 8; i++) {
        if (wc.isDestroyed()) return { skipped: 'closed' };
        const url = new URL(wc.getURL());
        const onMs = MS_HOSTS.includes(url.host);
        let R, C;
        if (onMs && url.protocol !== 'https:' && !MS_HTTP_TEST.has(url.host)) return stop('Microsoft\'s sign-in page was not on an encrypted (https) address, so OneTask did not type the password');
        if (!onMs && hostAllowed(url.host, portal, recipe) && url.protocol === 'http:' && appUrl.protocol === 'https:') {
          return stop(`the sign-in page switched to an unencrypted (http) address although ${portal.name} uses https, so OneTask did not type the password`);
        }
        if (onMs && usesMs) {
          if (!(creds.microsoft && creds.microsoft.enabled)) return stop('Save your Microsoft 365 login to sign in here');
          R = RECIPES.microsoft; C = creds.microsoft;
        } else if (hostAllowed(url.host, portal, recipe)) {
          R = recipe; C = own || {};
        } else {
          if (submitted) break;           // the site sent us somewhere else after sign-in: check below
          return { skipped: 'other-site', host: url.host };
        }
        const did = (done[url.host] = done[url.host] || []);
        let res;
        try {
          res = await runIn(wc, stepScript(R, { username: C.username || '', password: C.password || '', method: (own && own.method) || 'password', done: did }));
        } catch {
          await settle(wc, R, '', 8000);  // the page was leaving: look again once it has loaded
          continue;
        }
        if (res.heading) lastPage = res.heading;
        if (res.step && res.step !== 'stay-signed-in' && res.step !== 'pick-account') did.push(res.step);
        if (res.step) steps.push(res.step);
        if (res.action === 'captcha') return stop('a captcha appeared, so sign in yourself once');
        if (res.action === 'mfa') return stop('Microsoft wants you to approve the sign-in (multi-factor). Do it yourself once');
        if (res.action === 'stop') return stop(res.message);
        if (res.action === 'error') return stop(res.again && !res.hasErr ? `${res.message}. Sign in yourself once` : `the site rejected the saved login. It said: "${res.message}"`);
        if (res.action === 'no-login') return stop('the saved login is missing a username or password');
        if (res.action === 'no-form') {
          if (submitted && onMs) {
            // Still on Microsoft's sign-in site with nothing to fill: either a
            // redirect that is about to happen, or a question only you can answer.
            await settle(wc, R, 'body', 4000);
            if (!wc.isDestroyed() && MS_HOSTS.includes(new URL(wc.getURL()).host) && did.includes('no-form')) {
              return stop(lastPage ? `Microsoft is showing "${lastPage}", which OneTask cannot answer. Finish that step yourself` : 'Microsoft showed a page OneTask cannot answer. Finish signing in yourself');
            }
            did.push('no-form');
            continue;
          }
          if (submitted) break;
          if (!navigated && recipe.loginPath && !onMs) {
            navigated = true;
            const wait = waitForPage(wc, 15000);
            wc.loadURL(new URL(portal.url).origin + recipe.loginPath);
            await wait;
            continue;
          }
          return { skipped: 'no-form' };
        }
        submitted++;
        const field = res.step === 'password' ? R.pass : res.step === 'username' ? R.user : res.step === 'stay-signed-in' ? [R.kmsi, R.kmsiYes].join(', ') : '';
        const how = await settle(wc, R, field);
        if (how === 'timeout' && res.step === 'password') return stop(`the sign-in page did not move on within 15 s of pressing "Sign in". Sign in yourself once`);
        if (how === 'timeout' && res.step === 'stay-signed-in') return stop('Microsoft asked "Stay signed in?" and did not move on after OneTask clicked Yes. Click Yes yourself');
      }
      // Still on a sign-in page after all that? Then it didn't finish: stop and say where.
      if (wc.isDestroyed()) return { skipped: 'closed' };
      const after = new URL(wc.getURL());
      const R = MS_HOSTS.includes(after.host) ? RECIPES.microsoft : recipe;
      const still = await runIn(wc, `(() => { const v = (s) => [...document.querySelectorAll(s)].some((e) => e.getClientRects().length); return v(${JSON.stringify(R.pass)}) || v(${JSON.stringify(R.user)}); })()`, 5000).catch(() => false);
      if (still || (MS_HOSTS.includes(after.host) && usesMs)) {
        return stop(lastPage ? `sign-in stopped at Microsoft's "${lastPage}" page. Finish signing in yourself` : 'sign-in did not finish. Check the saved login or sign in yourself');
      }
      s.ok = true;
      return { ok: true, steps };
    } catch (e) {
      return { skipped: 'error', message: String(e.message || e) };
    } finally {
      s.running = false;
    }
  }
}

/* ------------------------------------------------------ keep sessions alive */
// Electron drops "session" cookies (no expiry) every time the app restarts,
// which signs you out of Jira and others. Like Chrome's "continue
// where you left off", keep them for 14 days; each site still decides when a
// session really ends.
function keepSessionCookies(ses) {
  ses.cookies.on('changed', (_e, c, _cause, removed) => {
    if (removed || !c.session) return;
    const host = c.domain.replace(/^\./, '');
    ses.cookies.set({
      url: `${c.secure ? 'https' : 'http'}://${host}${c.path || '/'}`,
      name: c.name, value: c.value, path: c.path, secure: c.secure, httpOnly: c.httpOnly, sameSite: c.sameSite,
      ...(c.hostOnly ? {} : { domain: c.domain }),
      expirationDate: Math.floor(Date.now() / 1000) + 14 * 86400,
    }).catch(() => {});
  });
}

module.exports = { AutoLogin, reachable, keepSessionCookies, credKey, recipeName, webContents, MS_HOSTS, MS_HTTP_TEST, RECIPES };
