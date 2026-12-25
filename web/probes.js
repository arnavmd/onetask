'use strict';
// Probes run *inside* each portal's tab (desktop app only), using the login
// you already have there. Each returns a JS source string for
// webview.executeJavaScript(); the result must be plain JSON.
// Nothing (no token, no cookie) leaves the portal's own page: only the
// summary each probe returns.
window.PROBES = {
  jira(portal, cfg) {
    const origin = new URL(portal.url).origin;
    return `(async () => {
      if (location.origin !== ${JSON.stringify(origin)}) return { auth: false };
      const s = await fetch('/rest/auth/1/session', { credentials: 'same-origin', headers: { Accept: 'application/json' } });
      if (!s.ok) return { auth: false };
      const q = async (jql) => {
        const r = await fetch('/rest/api/2/search?maxResults=25&fields=summary,status,priority,updated,issuetype&jql=' + encodeURIComponent(jql),
          { credentials: 'same-origin', headers: { Accept: 'application/json' } });
        if (r.status === 401 || r.status === 403) return { auth: false };
        if (!r.ok) { let m = ''; try { m = (await r.json()).errorMessages.join(' '); } catch (e) {} return { error: 'Jira HTTP ' + r.status + (m ? ': ' + m : '') }; }
        const d = await r.json();
        return { total: d.total, issues: d.issues.map(i => ({ key: i.key, summary: i.fields.summary,
          status: i.fields.status && i.fields.status.name, cat: i.fields.status && i.fields.status.statusCategory && i.fields.status.statusCategory.key,
          priority: i.fields.priority && i.fields.priority.name, updated: i.fields.updated, type: i.fields.issuetype && i.fields.issuetype.name })) };
      };
      return { auth: true, mine: await q(${JSON.stringify(cfg.jira.mineJql)}), recent: await q(${JSON.stringify(cfg.jira.recentJql)}) };
    })()`;
  },

  // Outlook: reads the mail list the page has drawn (Microsoft's API needs
  // an app registration; the page itself doesn't).
  outlook() {
    return `(() => {
      if (/login|signin/i.test(location.host + location.pathname)) return { auth: false };
      let inbox = null;
      for (const e of document.querySelectorAll('[role="treeitem"], [title]')) {
        const t = (e.getAttribute('title') || '') + ' ' + (e.getAttribute('aria-label') || '');
        if (/\\binbox\\b/i.test(t)) { const m = t.match(/([\\d,]+)\\s+unread/i); if (m) { inbox = Number(m[1].replace(/,/g, '')); break; } }
      }
      const rows = [...document.querySelectorAll('[role="listbox"] [role="option"][data-convid]')];
      if (!rows.length) return { auth: true, inboxUnread: inbox, loading: true };
      const isUnread = (r) => /^unread\\b/i.test(r.getAttribute('aria-label') || '');
      const items = rows.filter(isUnread).slice(0, 15).map(r => {
        const titled = [...r.querySelectorAll('span[title]')];
        const timeEl = titled.find(e => /\\d{1,2}:\\d{2}/.test(e.title) && /\\d{4}/.test(e.title));
        const senderEl = titled.find(e => e !== timeEl);
        const avatar = (r.querySelector('.fui-Avatar') || {}).innerText || '';
        const sender = senderEl ? (senderEl.innerText.trim() || senderEl.title) : '';
        const time = timeEl ? timeEl.innerText.trim() : '';
        const lines = r.innerText.split('\\n').map(s => s.trim()).filter(s => s && s !== avatar.trim() && s !== sender && s !== time);
        return { id: r.getAttribute('data-convid'), sender, email: senderEl ? senderEl.title : '', subject: lines[0] || '(no subject)', preview: lines[1] || '',
          time, when: timeEl ? timeEl.title : '', flagged: !!r.querySelector('[title="Unflag this message"]') };
      });
      return { auth: true, inboxUnread: inbox, visibleUnread: rows.filter(isUnread).length, items };
    })()`;
  },

  // ServiceOps encrypts its API traffic, so this reads the technician
  // request list the page has drawn (your saved "assigned to me" view).
  serviceops() {
    return `(() => {
      let user = null, authed = null;
      try {
        const p = document.querySelector('#app').__vue_app__.config.globalProperties.$pinia._s.get('auth');
        authed = !!p.isAuthenticated; user = p.user && p.user.name;
      } catch (e) {}
      if (authed === false || /\\/login/.test(location.pathname)) return { auth: false };
      if (!/^\\/t\\/request\\/?$/.test(location.pathname)) return { auth: true, elsewhere: true, user };
      const table = document.querySelector('table.item-list-table');
      if (!table) return { auth: true, loading: true, user };
      const tickets = [...table.querySelectorAll('tbody tr')].map(tr => {
        const td = [...tr.children];
        const link = tr.querySelector('a[href^="/t/request/"]');
        const parts = (td[1] ? td[1].innerText : '').split('\\n').map(s => s.trim()).filter(Boolean);
        const jira = [...tr.querySelectorAll('td')].map(c => c.innerText.trim()).find(t => /^https?:\\/\\//.test(t)) || null;
        return { id: parts[0] || '', subject: parts.slice(1).join(' ') || parts[0] || '', href: link ? link.getAttribute('href') : null,
          requester: td[2] ? td[2].innerText.trim().replace(/\\s*\\([^)]*@[^)]*\\)\\s*$/, '') : '', created: td[3] ? td[3].innerText.trim() : '', jira };
      }).filter(t => t.id);
      const m = document.body.innerText.match(/of\\s+(\\d+)\\s+Requests/i);
      return { auth: true, user, total: m ? Number(m[1]) : tickets.length, tickets };
    })()`;
  },

  // Teams: reads the chat list in the left pane (unread first, then most recent).
  // The unread total still comes from the tab title, e.g. "(3) Chat | Microsoft Teams".
  teams() {
    return `(() => {
      if (/login|signin/i.test(location.host + location.pathname)) return { auth: false };
      const nodes = [...document.querySelectorAll('[role="treeitem"][data-item-type="chat"], [role="treeitem"][data-item-type="muted-chat"]')];
      if (!nodes.length) return { auth: true, loading: true };
      // Teams shows an unread chat's name in bold; its aria label does not always say "unread".
      const bold = (e, name) => {
        const el = [...e.querySelectorAll('span, div')].find(x => !x.children.length && x.textContent.trim() === name);
        return !!el && Number(getComputedStyle(el).fontWeight) >= 600;
      };
      const label = (e) => (e.getAttribute('aria-labelledby') || '').split(' ').map(id => document.getElementById(id)).filter(Boolean).map(x => x.innerText.replace(/\\s+/g, ' ').trim()).join(' | ');
      const seen = new Set();
      const chats = nodes.map((e, i) => {
        const lab = label(e);
        const lines = e.innerText.split('\\n').map(s => s.trim()).filter(Boolean);
        const value = e.getAttribute('data-fui-tree-item-value') || '';
        const timeEl = e.querySelector('time, [datetime]');
        return {
          id: value, order: i,
          name: lines[0] || lab.split(' | ').find(s => s && !/^(unread message|chat|group chat|meeting chat)$/i.test(s)) || 'Chat',
          preview: lines.length > 1 ? lines[lines.length - 1] : '',
          time: timeEl ? (timeEl.innerText || '').trim() : '',
          unread: /unread/i.test(lab) || (!!lines[0] && bold(e, lines[0])),
          group: /group chat|meeting/i.test(lab) || value.includes('GroupChat'),
          self: value.includes('SelfChat'),
          muted: e.getAttribute('data-item-type') === 'muted-chat',
          recent: /SystemDefinedConversationFolder/.test(value),
          presence: (e.querySelector('[data-tid="presence-badge"]') || {}).title || '',
        };
      }).filter(c => !c.self && !seen.has(c.name) && seen.add(c.name));
      const unread = chats.filter(c => c.unread);
      const rest = chats.filter(c => !c.unread && c.recent);
      return { auth: true, unreadChats: unread.length, chats: unread.concat(rest).slice(0, 20) };
    })()`;
  },
  generic() { return null; },
};

// What you are looking at inside a portal, for Capture's source chip. Returns
// { id, title } for an item the dashboard also knows (a chat, a mail, an issue,
// a ticket), or null. Only an id and a title: never message text.
window.PROBE_CONTEXT = {
  teams: `(() => {
    const e = document.querySelector('[role="treeitem"][aria-selected="true"][data-item-type$="chat"]');
    if (!e) return null;
    const name = (e.innerText || '').split('\\n').map(s => s.trim()).filter(Boolean)[0] || 'Teams chat';
    return { id: e.getAttribute('data-fui-tree-item-value') || '', title: name };
  })()`,
  outlook: `(() => {
    const r = document.querySelector('[role="listbox"] [role="option"][data-convid][aria-selected="true"]');
    if (!r) return null;
    const subj = (r.innerText || '').split('\\n').map(s => s.trim()).filter(Boolean);
    return { id: r.getAttribute('data-convid'), title: subj[2] || subj[1] || 'Email' };
  })()`,
  jira: `(() => {
    const m = location.pathname.match(/\\/browse\\/([A-Z][A-Z0-9_]+-\\d+)/) || location.search.match(/selectedIssue=([A-Z][A-Z0-9_]+-\\d+)/);
    if (!m) return null;
    return { id: m[1], title: document.title.replace(/\\s*-\\s*[^-]*Jira.*$/i, '') || m[1] };
  })()`,
  serviceops: `(() => {
    const m = location.pathname.match(/^\\/t\\/request\\/[^/?#]+/);
    return m ? { id: m[0], title: document.title || 'ServiceOps request' } : null;
  })()`,
};

