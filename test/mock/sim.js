'use strict';
/* MOCK ONLY. Simulated portals and sample reader results for previewing and
   testing OneTask in a normal browser. All names, issues and mails are made up.
   Not loaded by the real app: only test/mock-server.js injects this file. */
(() => {
  const now = Date.now();
  const H = 3600e3;
  const ago = (h) => new Date(now - h * H);
  const iso = (h) => ago(h).toISOString();
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (off) => { const d = new Date(); d.setDate(d.getDate() + off); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const usDate = (h) => ago(h).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  const outlookWhen = (h) => { const d = ago(h); return `${d.toLocaleDateString('en-US', { weekday: 'short' })} ${d.getMonth() + 1}/${d.getDate()}/${d.getFullYear()} ${d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' })}`; };
  const hm = (h) => ago(h).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });

  const jiraMine = [
    ['OPS-1423', 'Login page times out behind the corporate proxy', 'In Progress', 'indeterminate', 'High', 2],
    ['OPS-1410', 'Alert storm when a collector restarts during patching window and every dependent monitor reports down at the same moment', 'To Do', 'new', 'Medium', 5],
    ['OPS-1388', 'Export of availability report misses the last day', 'In Review', 'indeterminate', 'Medium', 26],
    ['OPS-1377', 'Dark theme contrast on topology map labels', 'To Do', 'new', 'Low', 50],
    ['OPS-1360', 'Add SNMPv3 credential test button', 'To Do', 'new', 'Medium', 75],
    ['OPS-1341', 'Flaky integration test for policy engine', 'In Progress', 'indeterminate', 'High', 120],
  ];
  const jiraRecent = [
    ['OPS-1423', 'Login page times out behind the corporate proxy', 'In Progress', 'indeterminate', 'High', 2],
    ['OPS-1431', 'Upgrade guide: mention new port for agent channel', 'Done', 'done', 'Low', 4],
    ['OPS-1429', 'Customer asks for CSV export of discovery results', 'To Do', 'new', 'Medium', 9],
    ['OPS-1388', 'Export of availability report misses the last day', 'In Review', 'indeterminate', 'Medium', 20],
  ];
  const issue = ([key, summary, status, cat, priority, h]) => ({ key, summary, status, cat, priority, updated: iso(h), type: 'Task' });

  const tickets = [
    ['REQ-2214', 'VPN access for new contractor laptops', 'Neha (IT Desk)', 1.5, '/t/request/2214'],
    ['REQ-2209', 'Monitoring agent not reporting from two branch routers', 'Kiran (NOC)', 6, '/t/request/2209'],
    ['REQ-2198', 'Licence key for staging cluster', 'Sam Lee', 30, '/t/request/2198'],
    ['REQ-2187', 'Request: read-only dashboard for finance team', 'Alex Rivera', 72, '/t/request/2187'],
  ];

  const mails = [
    ['Alex Rivera', 'Re: Release window for 7.4', 0.6, true],
    ['Microsoft account team', 'Your verification code is 482913', 1.2, false],
    ['Build server', 'Nightly build #8812 failed on integration tests', 2.5, false],
    ['Sam Lee', 'Agenda for Thursday architecture review', 4, true],
    ['HR Desk', 'Reminder: submit your investment declaration', 7, false],
    ['Neha (IT Desk)', 'Laptop refresh schedule', 22, false],
    ['Customer Success', 'Escalation summary for this week', 30, false],
    ['Kiran (NOC)', 'Weekend maintenance plan', 52, false],
  ];

  const chats = [
    { id: '19:qa-team@thread.v2', name: 'QA team', group: true, unread: true, time: hm(0.3), msgs: [['Asha (QA)', 'Can we lock the deployment window for Thursday?'], ['You', 'Checking with ops, will confirm today.'], ['Asha (QA)', 'Thanks! We need it before 3 pm.']] },
    { id: '19:alex@unq.gbl.spaces', name: 'Alex Rivera', group: false, unread: true, time: hm(1.1), msgs: [['Alex Rivera', 'Did the proxy fix land?']] },
    { id: '19:design@thread.v2', name: 'Design review', group: true, unread: false, time: 'Yesterday', msgs: [['Sam Lee', 'Slides are in the shared folder.']] },
    { id: '19:sam@unq.gbl.spaces', name: 'Sam Lee', group: false, unread: false, time: 'Yesterday', msgs: [['Sam Lee', 'Lunch at 1?']] },
    { id: '19:oncall@thread.v2', name: 'On-call handover', group: true, unread: false, muted: true, time: 'Mon', msgs: [['Kiran (NOC)', 'Quiet night.']] },
  ];

  // Mock-only switches: per app 'ok' | 'signin' | 'offline' | 'error' | 'empty'
  const mode = JSON.parse(localStorage.getItem('mock.mode') || '{}');
  const getMode = (id) => mode[id] || 'ok';
  const state = { selectedChat: '19:qa-team@thread.v2', drafts: {}, jiraIssue: null, url: {} };
  let api = null;

  function read(p) {
    const m = getMode(p.id);
    if (m === 'offline') return Promise.resolve(null);
    if (m === 'signin') return Promise.resolve({ auth: false });
    if (m === 'error') return Promise.resolve({ auth: true, error: 'Simulated read failure (HTTP 502)' });
    const empty = m === 'empty';
    let r = null;
    if (p.probe === 'jira') r = { auth: true, mine: { total: empty ? 0 : 15, issues: empty ? [] : jiraMine.map(issue) }, recent: { total: empty ? 0 : 4, issues: empty ? [] : jiraRecent.map(issue) } };
    if (p.probe === 'serviceops') r = { auth: true, user: 'Sample User', total: empty ? 0 : tickets.length, tickets: empty ? [] : tickets.map(([id, subject, requester, h, href]) => ({ id, subject, requester, created: usDate(h), href, jira: null })) };
    if (p.probe === 'outlook') r = { auth: true, inboxUnread: empty ? 0 : 3668, visibleUnread: empty ? 0 : mails.length, items: empty ? [] : mails.map(([sender, subject, h, flagged], i) => ({ id: 'AAQk-conv-' + i, sender, email: sender.toLowerCase().replace(/\W+/g, '.') + '@example.test', subject, preview: '(message body: never shown on Today)', time: hm(h), when: outlookWhen(h), flagged })) };
    if (p.probe === 'teams') {
      const list = empty ? [] : chats.map((c, i) => ({ id: c.id, order: i, name: c.name, preview: c.msgs[c.msgs.length - 1][1], time: c.time, unread: c.unread, group: c.group, self: false, muted: !!c.muted, recent: true, presence: '' }));
      r = { auth: true, unreadChats: list.filter((c) => c.unread).length, chats: list };
    }
    return new Promise((res) => setTimeout(() => res(r), 150 + Math.random() * 250));
  }

  const status = (id) => (getMode(id) === 'offline' ? 'offline' : getMode(id) === 'signin' ? 'login' : 'ok');
  function title(id) {
    if (getMode(id) === 'offline') return '';
    if (id === 'teams') return getMode(id) === 'signin' ? 'Sign in to your account' : `(${chats.filter((c) => c.unread).length}) Chat | Microsoft Teams`;
    if (id === 'keka') return '(2) Keka';
    if (id === 'outlook') return 'Mail - Sample User - Outlook';
    if (id === 'jira') return state.jiraIssue ? `[${state.jiraIssue}] Issue - Jira` : 'System Dashboard - Jira';
    if (id === 'serviceops') return 'Requests - ServiceOps';
    return '';
  }

  /* ------------------------------------------------ simulated portal pages */
  const surfaces = {};
  const e = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  function surface(p) {
    const el = document.createElement('div');
    el.className = 'sim-app';
    el.dataset.app = p.id;
    surfaces[p.id] = el;
    draw(p);
    return el;
  }
  function frame(p, inner) {
    return `<div class="sim-banner">Simulated ${e(p.name)} · mock only, not the real app</div><div class="sim-body">${inner}</div>`;
  }
  function draw(p) {
    const el = surfaces[p.id];
    if (!el) return;
    const m = getMode(p.id);
    if (m === 'signin') { el.innerHTML = frame(p, `<div class="sim-center"><h2>Sign in</h2><p>Simulated sign-in page. Switch the app back to "ok" in Mock controls.</p><input placeholder="Email (simulated, does nothing)"></div>`); return; }
    if (m === 'offline') { el.innerHTML = frame(p, `<div class="sim-center"><h2>This site can't be reached</h2><p>Simulated network failure.</p></div>`); return; }
    if (p.probe === 'teams') {
      const c = chats.find((x) => x.id === state.selectedChat) || chats[0];
      el.innerHTML = frame(p, `<div class="sim-teams"><div class="sim-list" role="tree">${chats.map((x) => `<div role="treeitem" tabindex="0" aria-selected="${x.id === c.id}" class="sim-chat${x.id === c.id ? ' on' : ''}${x.unread ? ' unread' : ''}" data-chat="${e(x.id)}"><b>${e(x.name)}</b><span>${e(x.time)}</span></div>`).join('')}</div>
        <div class="sim-conv"><h3>${e(c.name)}</h3><div class="sim-msgs">${c.msgs.map(([who, t]) => `<p><b>${e(who)}</b><br>${e(t)}</p>`).join('')}</div>
        <div class="sim-tools"><button type="button" data-selnote>Simulate right-click → Save selection as note</button><button type="button" data-seltask>… as task</button></div>
        <textarea class="sim-compose" placeholder="Type a message (simulated, never sent)">${e(state.drafts[c.id] || '')}</textarea></div></div>`);
      const ta = el.querySelector('.sim-compose');
      ta.addEventListener('input', () => { state.drafts[c.id] = ta.value; });
      el.querySelectorAll('[data-chat]').forEach((n) => n.addEventListener('click', () => { state.selectedChat = n.dataset.chat; const ch = chats.find((x) => x.id === n.dataset.chat); if (ch) ch.unread = false; draw(p); el.querySelector('.sim-compose').focus(); }));
      const sel = (kind) => {
        const txt = String(window.getSelection() || '').trim() || c.msgs[c.msgs.length - 1][1];
        api.capture({ kind, origin: kind === 'task' ? 'task' : 'selection', text: txt, source: { portal: 'teams', itemId: c.id, title: c.name, url: 'https://teams.example.test/', label: c.group ? 'Teams group chat' : 'Teams chat' } });
      };
      el.querySelector('[data-selnote]').addEventListener('click', () => sel('note'));
      el.querySelector('[data-seltask]').addEventListener('click', () => sel('task'));
      return;
    }
    if (p.probe === 'jira') {
      const k = state.jiraIssue;
      const it = k && [...jiraMine, ...jiraRecent].find((x) => x[0] === k);
      el.innerHTML = frame(p, it ? `<div class="sim-page"><div class="faint">${e(k)}</div><h2>${e(it[1])}</h2><p>Status: ${e(it[2])} · Priority: ${e(it[4])}</p><textarea class="sim-compose" placeholder="Add a comment (simulated)">${e(state.drafts[k] || '')}</textarea></div>`
        : `<div class="sim-page"><h2>System dashboard</h2><p>Open an issue from Today to see it here.</p></div>`);
      const ta = el.querySelector('.sim-compose');
      if (ta) ta.addEventListener('input', () => { state.drafts[k] = ta.value; });
      return;
    }
    if (p.probe === 'outlook') {
      el.innerHTML = frame(p, `<div class="sim-page"><h2>Inbox</h2><p>${mails.length} unread shown (3,668 in Inbox).</p><ul>${mails.map(([s, sub], i) => `<li class="${state.openMail === 'AAQk-conv-' + i ? 'on' : ''}">${e(s)} · ${e(sub)}</li>`).join('')}</ul></div>`);
      return;
    }
    const u = state.url[p.id] || p.url;
    el.innerHTML = frame(p, `<div class="sim-page"><h2>${e(p.name)}</h2><p>Address: ${e(u)}</p><textarea class="sim-compose" placeholder="A text field inside ${e(p.name)} (simulated)"></textarea></div>`);
  }

  function context(pid) {
    if (getMode(pid) !== 'ok' && getMode(pid) !== 'empty') return null;
    if (pid === 'teams') { const c = chats.find((x) => x.id === state.selectedChat); return c ? { id: c.id, title: c.name } : null; }
    if (pid === 'jira' && state.jiraIssue) { const it = [...jiraMine, ...jiraRecent].find((x) => x[0] === state.jiraIssue); return { id: state.jiraIssue, title: it ? it[1] : state.jiraIssue }; }
    return null;
  }

  function navigate(pid, url) {
    state.url[pid] = url;
    if (pid === 'jira') { const m = url.match(/\/browse\/([A-Z]+-\d+)/); state.jiraIssue = m ? m[1] : null; }
    const p = { id: pid, probe: pid === 'jira' ? 'jira' : pid === 'serviceops' ? 'serviceops' : pid, name: pid, url };
    draw(lookup(pid) || p);
  }
  const portalsCfg = {};
  const lookup = (pid) => portalsCfg[pid];
  function open(pid, a) {
    if (pid === 'teams' && a.item) { state.selectedChat = a.item; const ch = chats.find((x) => x.id === a.item); if (ch) ch.unread = false; }
    if (pid === 'outlook' && a.item) state.openMail = a.item;
    draw(lookup(pid));
  }
  function focus(pid) {
    const el = surfaces[pid];
    if (!el) return;
    setTimeout(() => { const t = el.querySelector('.sim-compose'); if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } }, 30);
  }

  /* ----------------------------------------------------- mock controls UI */
  function panel() {
    const box = document.createElement('div');
    box.className = 'mock-panel';
    const ids = ['teams', 'outlook', 'jira', 'serviceops', 'keka'];
    const open = localStorage.getItem('mock.panel') === 'open';
    box.innerHTML = `<button class="mp-toggle" aria-expanded="${open}">Mock controls</button>
      <div class="mp-body" ${open ? '' : 'hidden'}><p>Not part of OneTask. Simulates each app's state.</p>
      ${ids.map((id) => `<label>${id}<select data-mode="${id}">${['ok', 'signin', 'offline', 'error', 'empty'].map((m) => `<option ${getMode(id) === m ? 'selected' : ''}>${m}</option>`).join('')}</select></label>`).join('')}
      <button data-age>Age Jira data by 20 min (stale)</button>
      <button data-reseed>Reset sample data</button></div>`;
    document.body.appendChild(box);
    box.querySelector('.mp-toggle').addEventListener('click', () => {
      const b = box.querySelector('.mp-body'); b.hidden = !b.hidden;
      localStorage.setItem('mock.panel', b.hidden ? 'closed' : 'open');
      box.querySelector('.mp-toggle').setAttribute('aria-expanded', String(!b.hidden));
    });
    box.querySelectorAll('[data-mode]').forEach((s) => s.addEventListener('change', () => {
      mode[s.dataset.mode] = s.value;
      localStorage.setItem('mock.mode', JSON.stringify(mode));
      const p = lookup(s.dataset.mode);
      if (p) draw(p);
      api.refresh();
    }));
    box.querySelector('[data-age]').addEventListener('click', () => {
      const st = api.state.P.jira;
      if (st && st.dataAt) { st.dataAt -= 20 * 60000; mode.jira = 'stalled'; localStorage.setItem('mock.mode', JSON.stringify(mode)); api.refresh(); }
    });
    box.querySelector('[data-reseed]').addEventListener('click', () => {
      if (confirm('Reset the sample notes? (Restart the mock server with --seed to fully reset.)')) { localStorage.removeItem('mock.mode'); location.reload(); }
    });
  }

  const css = document.createElement('link');
  css.rel = 'stylesheet';
  css.href = '/__mock/sim.css';
  document.head.appendChild(css);

  window.ONETASK_SIM = {
    read: (p) => { portalsCfg[p.id] = p; if (getMode(p.id) === 'stalled') return Promise.resolve(null); return read(p); },
    status: (id) => (getMode(id) === 'stalled' ? 'ok' : status(id)),
    title,
    surface: (p) => { portalsCfg[p.id] = p; return surface(p); },
    context, navigate, open, focus,
    reload: (pid) => draw(lookup(pid)),
    attach(a) { api = a; panel(); },
  };
})();
