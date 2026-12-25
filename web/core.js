'use strict';
/* OneTask core: pure functions shared by the page and the tests (node --test).
   No DOM, no network. Dates are local calendar days written as YYYY-MM-DD. */
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m;
  else root.OTCore = m;
}(typeof self !== 'undefined' ? self : this, () => {
  /* ------------------------------------------------------------ dates */
  const pad = (n) => String(n).padStart(2, '0');
  const ymd = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const parseYmd = (s) => { const [y, m, d] = String(s).split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (s, n) => { const d = parseYmd(s); d.setDate(d.getDate() + n); return ymd(d); };
  // Whole calendar days from a to b (b - a), immune to DST changes.
  const dayDiff = (a, b) => {
    const [ay, am, ad] = String(a).split('-').map(Number);
    const [by, bm, bd] = String(b).split('-').map(Number);
    return Math.round((Date.UTC(by, bm - 1, bd) - Date.UTC(ay, am - 1, ad)) / 86400000);
  };
  const remindDate = (r) => (r ? String(r).slice(0, 10) : null);
  const remindTime = (r) => (r && String(r).length > 10 ? String(r).slice(11, 16) : null);

  function fmtDay(s, opts) {
    return parseYmd(s).toLocaleDateString(undefined, opts || { weekday: 'short', day: 'numeric', month: 'short' });
  }

  // "Overdue · due yesterday", "Due today at 15:00", "Due tomorrow", "Due Friday", "Due 3 Jan".
  function dueLabel(n, today) {
    if (!n || !n.due) return null;
    const d = dayDiff(today, n.due);
    const at = n.dueTime ? ` at ${n.dueTime}` : '';
    if (n.done) return { text: `Due ${fmtDay(n.due, { day: 'numeric', month: 'short' })}`, tone: '' };
    if (d < 0) return { text: d === -1 ? 'Overdue · due yesterday' : `Overdue · due ${-d} days ago`, tone: 'over' };
    if (d === 0) return { text: `Due today${at}`, tone: 'today' };
    if (d === 1) return { text: `Due tomorrow${at}`, tone: 'soon' };
    if (d < 7) return { text: `Due ${fmtDay(n.due, { weekday: 'long' })}${at}`, tone: '' };
    return { text: `Due ${fmtDay(n.due, { day: 'numeric', month: 'short', year: parseYmd(n.due).getFullYear() !== parseYmd(today).getFullYear() ? 'numeric' : undefined })}`, tone: '' };
  }

  /* -------------------------------------------------------------- tasks */
  const isOpenTask = (n) => n && n.kind === 'task' && !n.done && !n.archived;

  // The time a task is set for today, if any (deadline time, or a timed reminder today).
  function timeToday(n, today) {
    if (n.due === today && n.dueTime) return n.dueTime;
    if (remindDate(n.remindAt) === today && remindTime(n.remindAt)) return remindTime(n.remindAt);
    return null;
  }

  // My day: open tasks planned for today, due today or overdue. Each task once.
  // Order: overdue (oldest first), timed (by time), due today, then planned only,
  // each in stable creation order.
  function myDay(notes, today) {
    const out = [];
    for (const n of notes) {
      if (!isOpenTask(n)) continue;
      const overdue = !!(n.due && n.due < today);
      const dueToday = n.due === today;
      const planned = n.plannedFor === today;
      if (!overdue && !dueToday && !planned) continue;
      const t = timeToday(n, today);
      const rank = overdue ? 0 : t ? 1 : dueToday ? 2 : 3;
      out.push({ n, rank, time: t, planned, overdue, dueToday });
    }
    const byCreated = (a, b) => (a.n.createdAt < b.n.createdAt ? -1 : a.n.createdAt > b.n.createdAt ? 1 : a.n.id < b.n.id ? -1 : 1);
    return out.sort((a, b) => a.rank - b.rank
      || (a.rank === 0 ? (a.n.due < b.n.due ? -1 : a.n.due > b.n.due ? 1 : 0) : 0)
      || (a.rank === 1 ? (a.time < b.time ? -1 : a.time > b.time ? 1 : 0) : 0)
      || byCreated(a, b));
  }

  // Open tasks you planned for an earlier day and didn't finish (not already in My day).
  function carriedOver(notes, today) {
    const inDay = new Set(myDay(notes, today).map((x) => x.n.id));
    return notes.filter((n) => isOpenTask(n) && n.plannedFor && n.plannedFor < today && !inDay.has(n.id))
      .sort((a, b) => (a.plannedFor < b.plannedFor ? 1 : a.plannedFor > b.plannedFor ? -1 : a.createdAt < b.createdAt ? -1 : 1));
  }

  // Groups open tasks for the Tasks view. Each task appears in exactly one group.
  function groupOpenTasks(notes, today) {
    const groups = { earlier: [], overdue: [], today: [], tomorrow: [], week: [], later: [], none: [] };
    const carried = new Set(carriedOver(notes, today).map((n) => n.id));
    for (const n of notes) {
      if (!isOpenTask(n)) continue;
      if (carried.has(n.id) && !n.due) { groups.earlier.push(n); continue; }
      if (n.due && n.due < today) groups.overdue.push(n);
      else if (n.due === today || n.plannedFor === today) groups.today.push(n);
      else if (carried.has(n.id)) groups.earlier.push(n);
      else if (!n.due) groups.none.push(n);
      else {
        const d = dayDiff(today, n.due);
        if (d === 1) groups.tomorrow.push(n);
        else if (d < 7) groups.week.push(n);
        else groups.later.push(n);
      }
    }
    const byDue = (a, b) => ((a.due || '9999') < (b.due || '9999') ? -1 : (a.due || '9999') > (b.due || '9999') ? 1 : (a.dueTime || '99') < (b.dueTime || '99') ? -1 : (a.dueTime || '99') > (b.dueTime || '99') ? 1 : a.createdAt < b.createdAt ? -1 : 1);
    Object.keys(groups).forEach((k) => groups[k].sort(k === 'none' || k === 'earlier' ? (a, b) => (a.createdAt < b.createdAt ? 1 : -1) : byDue));
    return groups;
  }

  // Agenda for one day: reminders and deadlines from your notes, timed first.
  function agendaFor(notes, day) {
    const out = [];
    for (const n of notes) {
      if (n.archived) continue;
      const rd = remindDate(n.remindAt);
      const isRem = rd === day;
      const isDue = n.due === day;
      if (!isRem && !isDue) continue;
      const time = isRem && remindTime(n.remindAt) ? remindTime(n.remindAt) : isDue && n.dueTime ? n.dueTime : null;
      out.push({ n, time, kind: isRem ? 'reminder' : 'due', done: n.kind === 'task' && n.done });
    }
    return out.sort((a, b) => (a.time ? 0 : 1) - (b.time ? 0 : 1) || (a.time && b.time && a.time !== b.time ? (a.time < b.time ? -1 : 1) : 0)
      || (a.n.createdAt < b.n.createdAt ? -1 : 1));
  }

  // The next open timed entry today at or after hh:mm (the one to emphasise).
  function nextEntry(entries, nowHM) {
    return entries.find((e) => e.time && !e.done && e.time >= nowHM) || null;
  }

  /* --------------------------------------------------------------- feed */
  // Masks verification codes in email subjects shown on the dashboard.
  const CODE_WORDS = /\b(code|otp|verif\w*|passcode|pin|one[- ]time|authcode|auth code|security|2fa|mfa|sign[- ]in|login)\b/i;
  function maskCodes(text) {
    const s = String(text || '');
    if (!CODE_WORDS.test(s)) return s;
    return s.replace(/\b[A-Z0-9]{0,3}\d[A-Z0-9-]{3,9}\b/g, (m) => (/\d{3,}/.test(m.replace(/-/g, '')) ? '••••••' : m));
  }

  const SENSITIVE_QS = /(token|code|session|sess|auth|sig|signature|key|password|passwd|secret|saml|ticket|state|nonce|assertion|credential|otp|jwt|bearer|sid)/i;
  const LOGIN_PATH = /login|signin|sign-in|logon|oauth|authorize|\/auth\b|saml|sso|adfs/i;
  // A link that is safe to store on a note: no sign-in pages, no secrets in the
  // query string or fragment. Falls back to the app's home page.
  function safeUrl(url, home) {
    let u;
    try { u = new URL(url); } catch { return { url: home || '', exact: false }; }
    if (!/^https?:$/.test(u.protocol) || LOGIN_PATH.test(u.host + u.pathname)) return { url: home || '', exact: false };
    let changed = false;
    for (const k of [...u.searchParams.keys()]) if (SENSITIVE_QS.test(k)) { u.searchParams.delete(k); changed = true; }
    if (u.hash && SENSITIVE_QS.test(u.hash)) { u.hash = ''; changed = true; }
    u.username = ''; u.password = '';
    return { url: u.toString(), exact: !changed };
  }

  function parseTime(s) {
    if (!s) return null;
    if (s instanceof Date) return Number.isNaN(s.getTime()) ? null : s.getTime();
    const t = Date.parse(String(s).replace(/^[A-Za-z]{3},\s*/, ''));
    return Number.isNaN(t) ? null : t;
  }

  /* Normalised dashboard item:
     { key, source, list, id, title, reason, reasons[], meta[], time (ms|null),
       timeText, url, exact, kind, sensitive, order } */
  function item(source, list, id, fields, order) {
    return { key: `${source}:${id}`, source, list, id: String(id), reasons: [fields.reason], meta: [], time: null, timeText: '', url: '', exact: false, sensitive: false, order, ...fields };
  }

  // Turns one reader's result into lists of items. ctx: { source, portalUrl, jiraBase, account }
  function normalize(probe, data, ctx) {
    const lists = {};
    if (!data || data.auth === false || data.error) return lists;
    const src = ctx.source;
    if (probe === 'jira') {
      const base = ctx.jiraBase || (ctx.portalUrl ? new URL(ctx.portalUrl).origin : '');
      const mk = (set, list, reason) => {
        if (!set || !Array.isArray(set.issues)) return;
        lists[list] = set.issues.map((i, k) => item(src, list, i.key, {
          title: i.summary || i.key, reason, kind: 'issue',
          meta: [i.key, i.status, i.priority].filter(Boolean), time: parseTime(i.updated),
          url: base ? `${base}/browse/${encodeURIComponent(i.key)}` : '', exact: !!base, label: `Jira ${i.key}`,
        }, k));
      };
      mk(data.mine, 'assigned', 'Assigned to you');
      mk(data.recent, 'recent', 'Updated in the last 24 h');
    } else if (probe === 'serviceops') {
      if (Array.isArray(data.tickets)) {
        const o = ctx.portalUrl ? new URL(ctx.portalUrl).origin : '';
        // The ticket's own link is its stable id (the same one Capture reads from the page).
        lists.assigned = data.tickets.map((t, k) => item(src, 'assigned', t.href || t.id, {
          title: t.subject || t.id, reason: 'Assigned to you', kind: 'ticket',
          meta: [t.id, t.requester ? `From ${t.requester}` : ''].filter(Boolean), time: parseTime(t.created),
          url: t.href && o ? o + t.href : '', exact: !!(t.href && o), label: `Ticket ${t.id}`,
        }, k));
      }
    } else if (probe === 'outlook') {
      if (Array.isArray(data.items)) {
        lists.unread = data.items.map((m, k) => item(src, 'unread', m.id, {
          title: maskCodes(m.subject || '(no subject)'), reason: 'Unread', kind: 'mail', sensitive: true,
          meta: [m.sender || '', m.flagged ? 'Flagged' : ''].filter(Boolean),
          time: parseTime(m.when), timeText: m.time || '', url: '', exact: true, label: 'Email', who: m.sender || '',
        }, k));
      }
    } else if (probe === 'teams') {
      if (Array.isArray(data.chats)) {
        lists.chats = data.chats.map((c, k) => item(src, 'chats', c.id || c.name, {
          title: c.name, reason: c.unread ? 'Unread' : 'Recent chat', kind: 'chat', sensitive: true,
          meta: [c.group ? 'Group chat' : 'Chat', c.muted ? 'Muted' : ''].filter(Boolean),
          time: null, timeText: c.time || '', url: '', exact: !!c.id, label: c.group ? 'Teams group chat' : 'Teams chat', who: c.name, unread: !!c.unread,
        }, k));
      }
    }
    return lists;
  }

  // One source's lists merged into one: identical stable ids collapse into one
  // row that keeps every reason.
  function mergeLists(lists, order) {
    const by = new Map();
    const out = [];
    for (const name of order || Object.keys(lists)) {
      for (const it of lists[name] || []) {
        const prev = by.get(it.id);
        if (prev) {
          for (const r of it.reasons) if (!prev.reasons.includes(r)) prev.reasons.push(r);
          if (it.time != null && (prev.time == null || it.time > prev.time)) prev.time = it.time;
          continue;
        }
        const copy = { ...it, reasons: [...it.reasons], order: out.length };
        by.set(it.id, copy);
        out.push(copy);
      }
    }
    return out;
  }

  // The "All" feed: first the most recent item of each source, then the rest,
  // both by recency. Items without a reliable time keep their source
  // order and come after timed items. Ties break on source position, then key.
  function buildAll(bySource, sourceOrder) {
    const srcIdx = new Map(sourceOrder.map((s, i) => [s, i]));
    const cmp = (a, b) => {
      if (a.time != null && b.time != null && a.time !== b.time) return b.time - a.time;
      if ((a.time != null) !== (b.time != null)) return a.time != null ? -1 : 1;
      const s = (srcIdx.get(a.source) ?? 99) - (srcIdx.get(b.source) ?? 99);
      if (s) return s;
      if (a.order !== b.order) return a.order - b.order;
      return a.key < b.key ? -1 : 1;
    };
    const firsts = [];
    const rest = [];
    for (const s of sourceOrder) {
      const items = bySource[s] || [];
      if (!items.length) continue;
      let best = items[0];
      for (const it of items) if (it.time != null && (best.time == null || it.time > best.time)) best = it;
      firsts.push(best);
      for (const it of items) if (it !== best) rest.push(it);
    }
    return firsts.sort(cmp).concat(rest.sort(cmp));
  }

  /* ------------------------------------------------------------- counts */
  const fmtFull = (n) => Number(n).toLocaleString('en-US');
  // Compact badge text and the full text for labels: 3668 -> "99+" / "3,668".
  function fmtCount(n) {
    if (n == null || Number.isNaN(Number(n))) return { short: '', full: '' };
    n = Number(n);
    return { short: n > 99 ? '99+' : String(n), full: fmtFull(n) };
  }

  /* ---------------------------------------------------------- identity */
  const sourceKey = (s) => (s && s.itemId ? `${s.portal}|${s.itemId}` : '');
  function sameItem(a, b) {
    return !!(a && b && a.itemId && a.itemId === b.itemId && a.portal === b.portal && (!a.account || !b.account || a.account === b.account));
  }
  // The open task already linked to an app item, if any.
  function linkedTask(notes, source) {
    return notes.find((n) => isOpenTask(n) && sameItem(n.source, source)) || null;
  }

  /* ------------------------------------------------------------ search */
  // q matched against each entry's text fields. Returns entries with a score;
  // prefix matches on a word beat substring matches.
  function search(entries, q, limitPerGroup = 6) {
    const needle = String(q || '').trim().toLowerCase();
    if (!needle) return [];
    const words = needle.split(/\s+/);
    const scored = [];
    for (const e of entries) {
      const hay = (e.text || '').toLowerCase();
      if (!words.every((w) => hay.includes(w))) continue;
      let score = 0;
      for (const w of words) score += new RegExp(`(^|[^\\p{L}\\p{N}])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`, 'u').test(hay) ? 2 : 1;
      if ((e.title || '').toLowerCase().startsWith(needle)) score += 3;
      scored.push({ ...e, score });
    }
    scored.sort((a, b) => b.score - a.score || (a.title || '').localeCompare(b.title || ''));
    const per = {};
    return scored.filter((e) => { per[e.group] = (per[e.group] || 0) + 1; return per[e.group] <= limitPerGroup; });
  }

  // "a•••@example.com", "j•••n"
  function maskUser(u) {
    const s = String(u || '');
    if (!s) return '';
    const [name, dom] = s.split('@');
    const m = name.length <= 2 ? name[0] + '•••' : name[0] + '•••' + name[name.length - 1];
    return dom ? `${m}@${dom}` : m;
  }

  const firstLine = (t) => String(t || '').split('\n')[0].trim();

  return {
    ymd, parseYmd, addDays, dayDiff, fmtDay, dueLabel, remindDate, remindTime,
    isOpenTask, myDay, carriedOver, groupOpenTasks, agendaFor, nextEntry, timeToday,
    maskCodes, safeUrl, parseTime, normalize, mergeLists, buildAll,
    fmtCount, sourceKey, sameItem, linkedTask, search, maskUser, firstLine,
  };
}));
