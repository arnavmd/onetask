'use strict';
/* OneTask setup guide: the first thing a new user sees, and "Add apps with the setup guide"
   in Settings > Apps later.

   Welcome → Choose apps → for each app: address and login → Review → Save

   - Suggested apps come from config/defaults.json; any other web app can be added by address.
   - Each address is checked (is the site reachable from here, e.g. office network or VPN).
   - A login is optional. It is saved encrypted with the system keyring by the desktop app
     (the same store as Settings > Accounts) and lets OneTask sign the app back in. Teams and
     Outlook share one Microsoft 365 login, asked once.
   - Nothing is saved until "Finish setup". Then the apps are added and OneTask reloads.

   Uses app.js helpers (S, api, esc, I, modal, toast, LS, D), which are loaded by then.
   What OneTask reads from an app for Today is worked out from its address and name, never asked. */
(function () {
  // The same kinds as electron/appwatch.js (diagnostics), shown so you know how OneTask treats the app.
  const KIND_LABEL = { chat: 'Chat & calls', mail: 'Mail', ticketing: 'Ticketing', hr: 'HR', tasks: 'Tasks', web: 'Web app' };
  const PROBE_KIND = { teams: 'chat', outlook: 'mail', jira: 'ticketing', serviceops: 'ticketing' };
  const HOST_KIND = [
    [/keka|darwinbox|greythr|zohopeople|people\.zoho|bamboohr|workday|successfactors|hrms|payroll/i, 'hr'],
    [/outlook|gmail|mail\.|webmail|zoho\.com\/mail|roundcube/i, 'mail'],
    [/jira|atlassian|servicenow|freshservice|freshdesk|zendesk|serviceops|servicedesk|helpdesk|youtrack|redmine|gitlab|github|clickup|asana|trello|monday\.com/i, 'ticketing'],
    [/teams|slack|zoom|meet\.|webex|whatsapp|discord|chat\./i, 'chat'],
    [/todo|tasks|notion|asana|trello|clickup/i, 'tasks'],
  ];
  const kindOf = (p) => {
    if (PROBE_KIND[p.probe]) return PROBE_KIND[p.probe];
    const s = `${p.url || ''} ${p.name || ''}`;
    for (const [re, k] of HOST_KIND) if (re.test(s)) return k;
    return 'web';
  };
  // What OneTask reads from an app for Today, from its address. Anything unknown: the unread
  // count in its tab title. Can be changed later in Settings > Apps.
  const guessProbe = (u, name = '') => {
    let h = '', path = '';
    const nm = String(name).toLowerCase();
    try { const x = new URL(u); h = x.hostname.toLowerCase(); path = x.pathname.toLowerCase(); } catch { return 'generic'; }
    if (/(^|\.)teams\.(microsoft\.com|cloud\.microsoft|live\.com)$/.test(h)) return 'teams';
    if (/(^|\.)outlook\.(office\.com|office365\.com|live\.com|cloud\.microsoft|com)$/.test(h)) return 'outlook';
    // internal servers often have only an IP address: their name tells them apart
    if (/jira/.test(h + nm) || /^\/jira(\/|$)/.test(path) || /\.atlassian\.net$/.test(h)) return 'jira';
    if (/serviceops/.test(h) || /serviceops/.test(nm)) return 'serviceops';
    return 'generic';
  };
  const nameFromUrl = (u) => {
    let h = '';
    try { h = new URL(u).hostname; } catch { return ''; }
    if (/^[\d.]+$/.test(h)) return '';
    const parts = h.split('.').filter((x) => !/^(www|app|portal|my|web)$/i.test(x));
    const pick = parts.length > 2 ? parts[0] : parts[0] || '';
    return pick ? pick.charAt(0).toUpperCase() + pick.slice(1) : '';
  };
  const COLORS = ['#0f766e', '#7c3aed', '#b45309', '#be123c', '#1d4ed8', '#4d7c0f', '#a21caf', '#0369a1'];
  const MS = (p) => p.probe === 'teams' || p.probe === 'outlook';
  const hostOf = (u) => { try { return new URL(u).host; } catch { return ''; } };
  const validUrl = (u) => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) && !!x.host; } catch { return false; } };
  const initials = (n) => (String(n).trim().split(/\s+/).map((w) => w[0]).join('').slice(0, 2) || '?').toUpperCase();

  let W = null; // wizard state
  let box = null; // the .modal element
  let closeModal = null;

  function open({ firstRun = false } = {}) {
    if (box) return;
    W = { step: firstRun ? 'welcome' : 'choose', firstRun, picks: [], i: 0, keyring: null, error: '', existing: (S.cfg.portals || []).slice() };
    const m = modal('<div class="setup-wrap"></div>', { label: 'Set up OneTask', cls: 'setup', onEscape: () => { if (!W.firstRun && W.step !== 'saving') close(); } });
    box = $('.modal.setup');
    closeModal = m && m.close ? m.close : () => { const bd = box && box.closest('.backdrop'); if (bd) bd.remove(); };
    box.addEventListener('click', onClick);
    box.addEventListener('input', onInput);
    box.addEventListener('change', onInput);
    box.addEventListener('focusout', (e) => { if (e.target.dataset.f === 'url') checkReach(cur()); });
    if (D && window.onetask.logins) window.onetask.logins.list().then((r) => { W.keyring = r ? r.keyring : { ok: false, backend: 'unknown' }; if (W.step === 'app') draw(); }).catch(() => { W.keyring = { ok: false, backend: 'unknown' }; });
    draw();
  }
  function close() { if (closeModal) closeModal(); box = null; W = null; }
  const cur = () => W.picks[W.i];

  /* ------------------------------------------------------------------ steps */
  const STEPS = [['welcome', 'Welcome'], ['choose', 'Choose apps'], ['app', 'Address & login'], ['review', 'Review']];
  function stepper() {
    const list = W.firstRun ? STEPS : STEPS.slice(1);
    const at = list.findIndex(([k]) => k === (W.step === 'saving' ? 'review' : W.step));
    return `<ol class="su-steps" aria-label="Setup steps">${list.map(([k, l], n) => `<li class="${n < at ? 'done' : n === at ? 'on' : ''}" ${n === at ? 'aria-current="step"' : ''}><i>${n < at ? I.check : n + 1}</i><span>${esc(l)}</span></li>`).join('')}</ol>`;
  }
  function draw(focusSel) {
    if (!box) return;
    const body = { welcome: welcome, choose: choose, app: appStep, review: review, saving: saving }[W.step]();
    box.querySelector('.setup-wrap').innerHTML = `<div class="su-head">${stepper()}</div><div class="su-body">${body.html}</div>
      <div class="su-foot">${body.foot}</div>`;
    const f = focusSel ? $(focusSel, box) : $('.su-body input:not([type=checkbox]), .su-foot .btn.primary', box);
    if (f) f.focus();
  }

  function welcome() {
    return {
      html: `<div class="su-hero"><h2>Welcome to OneTask</h2>
        <p class="lead">All your work apps in one window, kept signed in, with one Today page that shows what needs you: unread chats and mail, your tickets and issues, and your own notes and tasks.</p>
        <ul class="su-points">
          <li>${I.plus}<div><b>Add your apps</b><span>Pick from the usual ones or add any web app by its address.</span></div></li>
          <li>${I.lock}<div><b>Save a login, if you like</b><span>OneTask signs the app back in when it logs you out. Passwords are encrypted with your system keyring and never shown again.</span></div></li>
          <li>${I.today}<div><b>See it all on Today</b><span>Counts and lists from each app, refreshed every minute.</span></div></li>
        </ul>
        <p class="faint small">Everything stays on this computer. You can change apps and logins any time in Settings.</p></div>`,
      foot: `<button class="btn ghost" data-su="skip">Skip, use the suggested apps</button><span class="sp"></span><button class="btn primary" data-su="start">Set up my apps</button>`,
    };
  }

  function choose() {
    const sug = (S.cfg.suggested || []).map((p) => {
      const have = W.existing.some((e) => e.id === p.id || hostOf(e.url) === hostOf(p.url));
      const on = W.picks.some((x) => x.sid === p.id);
      return `<button class="su-card${on ? ' on' : ''}" data-su="toggle" data-id="${esc(p.id)}" ${have ? 'disabled' : ''} aria-pressed="${on}">
        ${appIcon(p)}<span class="grow"><b>${esc(p.name)}</b><span class="small faint">${esc(KIND_LABEL[kindOf(p)])} · ${esc(hostOf(p.url))}</span></span>
        <span class="su-tick" aria-hidden="true">${have ? 'Added' : on ? I.check : ''}</span></button>`;
    }).join('');
    const custom = W.picks.filter((x) => !x.sid).map((x) => `<div class="su-card on custom"><span class="appicon noimg"><b style="background:${esc(x.color)}">${esc(initials(x.name || 'New'))}</b></span>
        <span class="grow"><b>${esc(x.name || 'New web app')}</b><span class="small faint">${esc(x.url ? hostOf(x.url) : 'Address on the next step')}</span></span>
        <button class="btn sm ghost" data-su="remove" data-key="${esc(x.key)}" aria-label="Remove ${esc(x.name || 'app')}">${I.x}</button></div>`).join('');
    const n = W.picks.length;
    return {
      html: `<h2>Which apps do you use?</h2><p class="lead">Pick the ones you use. Next you'll check each address and, if you want, save its login.</p>
        <div class="su-grid">${sug}${custom}
          <button class="su-card add" data-su="add-custom">${I.plus}<span class="grow"><b>Add another web app</b><span class="small faint">Any site, by its address</span></span></button></div>
        ${W.error ? `<p class="su-err" role="alert">${esc(W.error)}</p>` : ''}`,
      foot: `${W.firstRun ? '<button class="btn ghost" data-su="back">Back</button>' : '<button class="btn ghost" data-su="cancel">Cancel</button>'}<span class="sp"></span>
        <span class="faint small">${n ? `${n} app${n === 1 ? '' : 's'} chosen` : ''}</span>
        <button class="btn primary" data-su="next" ${n ? '' : 'disabled'}>Continue</button>`,
    };
  }

  function msLoginOwner(p) {
    // Teams and Outlook share one Microsoft 365 login: the first of them chosen asks for it.
    if (!MS(p)) return null;
    const first = W.picks.find((x) => MS(x));
    return first && first !== p ? first : null;
  }

  function appStep() {
    const p = cur();
    const kind = kindOf(p);
    const owner = msLoginOwner(p);
    const ks = W.keyring;
    const reach = p.reach === 'checking' ? '<span class="su-chip">Checking…</span>'
      : p.reach === true ? `<span class="su-chip ok">${I.check} Reachable</span>`
        : p.reach === false ? `<span class="su-chip warn">${I.wifi} Not reachable from this network right now. Office network or VPN? You can still add it.</span>` : '';
    const isKeka = /(^|\.)keka\.com$/i.test(hostOf(p.url).replace(/:\d+$/, ''));
    let login;
    if (!D) login = `<div class="notice">${I.lock}<div>Saved logins need the OneTask desktop app. You can add them later in Settings → Accounts.</div></div>`;
    else if (ks && !ks.ok) login = `<div class="notice">${I.alert}<div>No system keyring is available (${esc(ks.backend)}), so OneTask won't store passwords. You'll sign in inside the app yourself.</div></div>`;
    else if (owner) login = `<div class="notice">${I.lock}<div>Uses the Microsoft 365 login you ${owner.login.username ? `entered for <b>${esc(owner.name)}</b>` : `chose for <b>${esc(owner.name)}</b> (none saved)`}. One login covers Teams and Outlook.</div></div>`;
    else {
      login = `<div class="su-form two">
        ${isKeka ? `<label class="f wide">Sign-in method<select data-f="method"><option value="password" ${p.login.method !== 'microsoft' ? 'selected' : ''}>Keka password</option><option value="microsoft" ${p.login.method === 'microsoft' ? 'selected' : ''}>Microsoft 365 account</option></select></label>` : ''}
        <label class="f">${MS(p) ? 'Microsoft 365 email' : 'Username or email'}<input type="text" data-f="username" value="${esc(p.login.username)}" autocomplete="off" spellcheck="false" placeholder="name@company.com"></label>
        <label class="f">Password<input type="password" data-f="password" value="${esc(p.login.password)}" autocomplete="new-password" placeholder="Password"></label>
        <label class="tgl wide"><input type="checkbox" data-f="enabled" ${p.login.enabled ? 'checked' : ''}> <span>Sign me in automatically when the app logs me out</span></label>
        ${MS(p) ? '' : httpConsent('data-f', p.login.allowHttp, !/^http:/i.test(p.url || ''))}</div>
        <p class="faint small">Optional. Leave it empty to sign in inside the app yourself. A wrong password, a captcha or a phone approval pauses auto sign-in until you sign in once, so your account can't get locked.</p>`;
    }
    return {
      html: `<div class="su-apphead">${p.sid ? appIcon(p) : `<span class="appicon noimg md"><b style="background:${esc(p.color)}">${esc(initials(p.name || 'New'))}</b></span>`}
          <div class="grow"><div class="faint small">App ${W.i + 1} of ${W.picks.length}</div><h2>${esc(p.name || 'New web app')}</h2></div>
          <span class="su-kind" title="How OneTask treats this app (wording of alerts, grouping)">${esc(KIND_LABEL[kind])}</span></div>
        <h3>Address</h3>
        <div class="su-form two">
          <label class="f wide">Web address<input type="url" data-f="url" value="${esc(p.url)}" placeholder="https://jira.company.com" spellcheck="false" ${p.urlBad ? 'aria-invalid="true"' : ''}>
            <span class="help">Copy it from your browser's address bar.</span></label>
          <label class="f">Name<input type="text" data-f="name" value="${esc(p.name)}" maxlength="60" placeholder="e.g. Helpdesk"><span class="help">As it appears in the sidebar.</span></label>
        </div>
        <div class="su-reach">${reach}${validUrl(p.url) && p.reach !== 'checking' ? `<button class="btn sm ghost" data-su="check">${I.reload}<span>Check again</span></button>` : ''}</div>
        <h3>Login</h3>${login}
        ${W.error ? `<p class="su-err" role="alert">${esc(W.error)}</p>` : ''}`,
      foot: `<button class="btn ghost" data-su="back">Back</button><span class="sp"></span>
        <button class="btn primary" data-su="next">${W.i < W.picks.length - 1 ? 'Next app' : 'Review'}</button>`,
    };
  }

  function loginText(p) {
    const owner = msLoginOwner(p);
    const l = owner ? owner.login : p.login;
    if (!D || (W.keyring && !W.keyring.ok)) return 'You sign in yourself';
    if (!l.username) return 'You sign in yourself';
    return `${owner ? 'Microsoft 365 login · ' : ''}${esc(C.maskUser ? C.maskUser(l.username) : l.username)} · ${l.enabled ? 'signs in automatically' : 'saved, auto sign-in off'}`;
  }
  function review() {
    return {
      html: `<h2>Ready to add ${W.picks.length} app${W.picks.length === 1 ? '' : 's'}</h2>
        <p class="lead">Check everything below. Nothing is saved until you finish.</p>
        <div class="su-review">${W.picks.map((p, n) => `<div class="su-row">
          ${p.sid ? appIcon(p) : `<span class="appicon noimg"><b style="background:${esc(p.color)}">${esc(initials(p.name))}</b></span>`}
          <div class="grow"><b>${esc(p.name)}</b> <span class="su-kind sm">${esc(KIND_LABEL[kindOf(p)])}</span>
            <div class="small faint">${esc(hostOf(p.url))} · ${p.reach === true ? 'reachable' : p.reach === false ? 'not reachable right now' : 'not checked'}</div>
            <div class="small">${I.lock} ${loginText(p)}</div></div>
          <button class="btn sm ghost" data-su="edit" data-n="${n}">Edit</button></div>`).join('')}</div>
        ${W.error ? `<p class="su-err" role="alert">${esc(W.error)}</p>` : ''}
        <p class="faint small">Finishing reloads OneTask with your apps. Apps that are reachable open and sign in on their own; the others connect once you're on the office network or VPN.</p>`,
      foot: `<button class="btn ghost" data-su="back">Back</button><span class="sp"></span><button class="btn primary" data-su="finish">Finish setup</button>`,
    };
  }
  function saving() {
    return { html: `<div class="su-hero"><h2>Setting up…</h2><ul class="su-progress">${(W.progress || []).map((x) => `<li class="${x.ok === false ? 'bad' : x.ok ? 'ok' : ''}">${x.ok ? I.check : x.ok === false ? I.alert : '<i class="spin"></i>'}<span>${esc(x.t)}</span></li>`).join('')}</ul></div>`, foot: '' };
  }

  /* ----------------------------------------------------------------- events */
  function onInput(e) {
    const f = e.target.dataset.f;
    if (!f || W.step !== 'app') return;
    const p = cur();
    if (W.error) { W.error = ''; const er = $('.su-err', box); if (er) er.remove(); }
    if (f === 'enabled') p.login.enabled = e.target.checked;
    else if (f === 'allowHttp') p.login.allowHttp = e.target.checked;
    else if (f === 'username' || f === 'password' || f === 'method') {
      p.login[f] = e.target.value;
      if (f === 'username' && e.target.value && !p.login.touched) p.login.enabled = true;
    } else if (f === 'url') {
      p.url = e.target.value.trim(); p.reach = null; p.urlBad = false;
      const hc = $('.http-consent', box); if (hc) hc.hidden = !/^http:/i.test(p.url);
      // What OneTask reads for Today is worked out from the address (changeable later in Settings > Apps).
      if (!p.sid) p.probe = guessProbe(p.url, p.name);
      // Suggest a name from the address until you type one yourself.
      if (!p.nameTouched) { p.name = nameFromUrl(p.url); const n = $('[data-f="name"]', box); if (n) n.value = p.name; const h = $('.su-apphead h2', box); if (h) h.textContent = p.name || 'New web app'; }
    } else if (f === 'name') { p.name = e.target.value; p.nameTouched = !!p.name; if (!p.sid) p.probe = guessProbe(p.url, p.name); }
    if (f === 'enabled') p.login.touched = true;
    if (e.type === 'change' && (f === 'method')) draw('[data-f="method"]');
    // keep the kind badge current without redrawing (which would move the caret)
    const k = $('.su-kind', box);
    if (k && (f === 'url' || f === 'name')) k.textContent = KIND_LABEL[kindOf(p)];
    if ((f === 'url' || f === 'name') && !p.sid) {
      const h = $('.su-apphead h2', box); if (h) h.textContent = p.name || 'New web app';
      const ico = $('.su-apphead .appicon b', box); if (ico) ico.textContent = initials(p.name || 'New');
    }
  }

  async function checkReach(p) {
    if (!p || !validUrl(p.url) || !D) return;
    const url = p.url;
    p.reach = 'checking';
    if (W.step === 'app') redrawReach();
    let ok = false;
    try { ok = await window.onetask.reachable(url); } catch { ok = false; }
    if (!W || p.url !== url) return;
    p.reach = !!ok;
    if (W.step === 'app' && cur() === p) redrawReach();
  }
  function redrawReach() {
    // only the reachability line, so typing isn't interrupted
    const el = $('.su-reach', box);
    if (!el) return;
    const active = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.f : null;
    const tmp = document.createElement('div');
    tmp.innerHTML = appStep().html;
    el.replaceWith($('.su-reach', tmp));
    if (active) { const a = $(`[data-f="${active}"]`, box); if (a && document.activeElement !== a) a.focus(); }
  }

  function validateApp(p) {
    p.name = String(p.name || '').trim();
    if (!p.name) return 'Give the app a name.';
    if (!validUrl(p.url)) { p.urlBad = true; return 'Enter the full web address, starting with https:// or http://'; }
    const slug = (s) => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '-');
    const clash = W.existing.concat(W.picks.filter((x) => x !== p)).find((x) => slug(x.name) === slug(p.name));
    if (clash) return `You already have an app called "${clash.name}". Pick another name.`;
    if (!msLoginOwner(p) && p.login.password && !p.login.username.trim()) return 'Add the username for this password, or clear the password.';
    if (!msLoginOwner(p) && p.login.username.trim() && !p.login.password && p.login.enabled) return 'Add the password, turn off automatic sign-in, or clear the username.';
    return '';
  }

  function newPick(src) {
    const n = W.picks.length + W.existing.length;
    if (src) return { key: uid(), sid: src.id, name: src.name, url: src.url, probe: src.probe || 'generic', color: src.color, short: src.short, icon: src.icon, login: { username: '', password: '', enabled: true, method: 'password' }, reach: null };
    return { key: uid(), sid: null, name: '', url: '', probe: 'generic', color: COLORS[n % COLORS.length], login: { username: '', password: '', enabled: true, method: 'password' }, reach: null };
  }

  async function onClick(e) {
    const b = e.target.closest('[data-su]');
    if (!b || !W) return;
    const a = b.dataset.su;
    W.error = '';
    if (a === 'start') { W.step = 'choose'; return draw(); }
    if (a === 'skip') return skip();
    if (a === 'cancel') return close();
    if (a === 'toggle') {
      const src = (S.cfg.suggested || []).find((p) => p.id === b.dataset.id);
      const at = W.picks.findIndex((x) => x.sid === b.dataset.id);
      if (at >= 0) W.picks.splice(at, 1); else if (src) W.picks.push(newPick(src));
      return draw(`[data-id="${b.dataset.id}"]`);
    }
    if (a === 'add-custom') { W.picks.push(newPick(null)); return draw('[data-su="add-custom"]'); }
    if (a === 'remove') { W.picks = W.picks.filter((x) => x.key !== b.dataset.key); return draw('[data-su="add-custom"]'); }
    if (a === 'check') return checkReach(cur());
    if (a === 'edit') { W.i = Number(b.dataset.n); W.step = 'app'; W.fromReview = true; return draw(); }
    if (a === 'back') {
      if (W.step === 'choose') W.step = 'welcome';
      else if (W.step === 'app') { if (W.i > 0 && !W.fromReview) W.i--; else { W.step = W.fromReview ? 'review' : 'choose'; W.fromReview = false; } }
      else if (W.step === 'review') { W.step = 'app'; W.i = W.picks.length - 1; }
      return draw();
    }
    if (a === 'next') {
      if (W.step === 'choose') {
        if (!W.picks.length) return;
        W.step = 'app'; W.i = 0;
        draw();
        return checkReach(cur());
      }
      if (W.step === 'app') {
        const p = cur();
        const err = validateApp(p);
        if (err) { W.error = err; return draw(p.urlBad ? '[data-f="url"]' : undefined); }
        if (p.reach == null) checkReach(p);
        if (W.fromReview) { W.fromReview = false; W.step = 'review'; return draw(); }
        if (W.i < W.picks.length - 1) { W.i++; draw(); return checkReach(cur()); }
        W.step = 'review';
        return draw();
      }
    }
    if (a === 'finish') return finish();
  }

  /* ------------------------------------------------------------------ save */
  function toPortal(p) {
    return {
      id: p.sid || p.name, name: p.name, short: p.short || initials(p.name), color: p.color, url: p.url, probe: p.probe,
      ...(p.icon ? { icon: p.icon } : {}), enabled: true, autoReloadMinutes: 0,
    };
  }
  async function skip() {
    try {
      await api('/api/config', { method: 'PUT', body: { portals: S.cfg.suggested || [], setupDone: true } });
      LS.set('setupToast', 'skipped');
      location.reload();
    } catch (err) { W.error = `Couldn't save: ${err.message}`; draw(); }
  }
  async function finish() {
    W.step = 'saving';
    W.progress = [{ t: `Adding ${W.picks.length} app${W.picks.length === 1 ? '' : 's'}` }];
    draw();
    const step = (ok, t) => { const last = W.progress[W.progress.length - 1]; last.ok = ok; if (t) W.progress.push({ t }); draw(); };
    let cfg;
    try {
      cfg = await api('/api/config', { method: 'PUT', body: { portals: W.existing.concat(W.picks.map(toPortal)), setupDone: true } });
    } catch (err) {
      step(false);
      W.step = 'review'; W.error = `Couldn't save the apps: ${err.message}`;
      return draw();
    }
    const withLogin = W.picks.filter((p) => !msLoginOwner(p) && p.login.username.trim() && D && (!W.keyring || W.keyring.ok));
    step(true, withLogin.length ? `Saving ${withLogin.length} login${withLogin.length === 1 ? '' : 's'} (encrypted)` : 'No logins to save');
    let failed = 0;
    if (withLogin.length) {
      try {
        const rows = (await window.onetask.logins.list()).rows || [];
        for (const p of withLogin) {
          const saved = (cfg.portals || []).find((x) => x.name === p.name && x.url === p.url);
          const row = saved && rows.find((r) => r.portals.includes(saved.id));
          if (!row) { failed++; continue; }
          const r = await window.onetask.logins.save(row.key, { username: p.login.username.trim(), password: p.login.password, enabled: !!p.login.enabled, method: p.login.method === 'microsoft' ? 'microsoft' : 'password', allowHttp: !!p.login.allowHttp });
          if (r && r.error) failed++;
        }
      } catch { failed = withLogin.length; }
    }
    // forget typed passwords as soon as they're stored
    W.picks.forEach((p) => { p.login.password = ''; });
    step(failed ? false : true, failed ? `${failed} login(s) couldn't be saved; add them in Settings → Accounts` : 'Opening your apps');
    LS.set('setupToast', { apps: W.picks.length, logins: withLogin.length - failed, failed });
    setTimeout(() => location.reload(), failed ? 2500 : 900);
  }

  // After the reload: say what happened.
  function afterReload() {
    const t = LS.get('setupToast', null);
    if (!t) return;
    LS.set('setupToast', null);
    if (t === 'skipped') toast('Setup skipped: the suggested apps were added. Change them, or add logins, in Settings.', [], 7000);
    else toast(`Setup complete: ${t.apps} app${t.apps === 1 ? '' : 's'} added${t.logins ? `, ${t.logins} login${t.logins === 1 ? '' : 's'} saved` : ''}. They're opening now.`, [{ label: 'Settings', fn: () => { S.settings.tab = 'accounts'; show('settings'); } }], 9000);
  }

  window.OTSetup = { open, afterReload, kindOf };
})();
