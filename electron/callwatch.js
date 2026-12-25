'use strict';
// Watches calls in app pages and the machine around them, and writes what it finds to
// the diagnostics log (see diag.js). Every 5 s during a call it reads the page's WebRTC
// numbers (through the hook in rtc-hook.js), the system's memory/CPU pressure, OneTask's
// own CPU use and the microphone's volume, then logs:
//   trace  call.sample      the numbers, for drawing a timeline afterwards
//   warn+  call/audio/...   a plain-language finding when something crosses a limit
// Outside calls it only checks system pressure every 30 s and logs warnings.
const fs = require('fs');
const os = require('os');
const { execFile } = require('child_process');

const CALL_POLL_MS = 5000;
const IDLE_POLL_MS = 30000;
const SCAN_FRAMES_MS = 30000;

const pct = (a, b) => (b > 0 ? Math.round((a / b) * 1000) / 10 : 0);
const ms = (s) => (s == null ? null : Math.round(s * 1000));
const r1 = (n) => (n == null || Number.isNaN(n) ? null : Math.round(n * 10) / 10);

// Linux reads /proc (memory and CPU stall times, swap); Windows has no such files, so it gets
// free and total memory only, and no OS microphone check (call statistics still show mic level).
const LINUX = process.platform === 'linux';
function readPsi(kind) {
  if (!LINUX) return { some: null, full: null };
  try {
    const t = fs.readFileSync(`/proc/pressure/${kind}`, 'utf8');
    const some = t.match(/some avg10=([\d.]+)/);
    const full = t.match(/full avg10=([\d.]+)/);
    return { some: some ? Number(some[1]) : null, full: full ? Number(full[1]) : null };
  } catch { return { some: null, full: null }; }
}
function readMem() {
  if (!LINUX) { const os = require('os'); return { totalMB: Math.round(os.totalmem() / 1048576), availMB: Math.round(os.freemem() / 1048576) }; }
  try {
    const t = fs.readFileSync('/proc/meminfo', 'utf8');
    const v = (k) => { const m = t.match(new RegExp(`^${k}:\\s+(\\d+)`, 'm')); return m ? Math.round(Number(m[1]) / 1024) : null; };
    return { totalMB: v('MemTotal'), availMB: v('MemAvailable'), swapTotalMB: v('SwapTotal'), swapFreeMB: v('SwapFree') };
  } catch { return {}; }
}
function run(cmd, args) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: 1500 }, (err, out) => resolve(err ? null : String(out)));
  });
}

class CallWatch {
  // main.js sets this to show app names from Settings instead of ids
  label(p) { return this.nameOf ? this.nameOf(p) : p; }

  constructor(diag, getApp) {
    this.diag = diag;
    this.app = getApp;                 // () => electron app (for getAppMetrics)
    this.portals = new Map();          // wcId -> { wc, portal, frames: Set<frame>, lastScan }
    this.pcs = new Map();              // key -> per-connection state
    this.calls = new Map();            // portal -> call summary
    this.mic = null;                   // last { name, vol, muted }
    this.micAt = 0;
    this.micNameAt = 0;
    this.lastSample = new Map();       // portal -> last trace data (for user reports)
    this.lastSys = null;
    this.timer = null;
    this.idleAt = 0;
    this.cpuHigh = new Map();
  }

  start() { if (!this.timer) this.timer = setInterval(() => this.tick().catch(() => {}), CALL_POLL_MS); }
  stop() { clearInterval(this.timer); this.timer = null; }

  add(wc, portal) {
    this.portals.set(wc.id, { wc, portal, frames: new Set(), lastScan: 0 });
    wc.once('destroyed', () => this.portals.delete(wc.id));
  }
  portalOf(wc) { const p = this.portals.get(wc.id); return p ? p.portal : ''; }
  inCall() { for (const c of this.calls.values()) if (c.active) return true; return false; }

  /* ------------------------------------------------------------- polling */
  async tick() {
    if (!this.diag.enabled) return;
    const now = Date.now();
    const calling = this.inCall();
    let anyStats = false;
    for (const entry of this.portals.values()) {
      if (entry.wc.isDestroyed()) continue;
      // Find frames that carry the hook now and then; poll only those in between.
      if (now - entry.lastScan > SCAN_FRAMES_MS || entry.frames.size === 0 && now - entry.lastScan > CALL_POLL_MS * 2) {
        entry.lastScan = now;
        entry.frames.clear();
        let frames = [];
        try { frames = entry.wc.mainFrame.framesInSubtree; } catch { frames = []; }
        for (const f of frames) {
          try { if (await f.executeJavaScript('!!(window.__otRtc && window.__otRtc.count && window.__otRtc.count() > 0)')) entry.frames.add(f); } catch { /* detached */ }
        }
      }
      const samples = [];
      let pollFailed = false;
      for (const f of entry.frames) {
        const t0 = Date.now();
        try {
          const s = await Promise.race([
            f.executeJavaScript('window.__otRtc ? window.__otRtc.sample() : null'),
            new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 20000)),
          ]);
          f.otFails = 0;
          if (Array.isArray(s)) s.forEach((x) => samples.push({ ...x, key: `${entry.wc.id}:${f.processId}:${f.routingId}:${x.id}` }));
          else pollFailed = true;
        } catch {
          pollFailed = true;
          f.otFails = (f.otFails || 0) + 1;
          let gone = false;
          try { gone = f.isDestroyed ? f.isDestroyed() : false; } catch { gone = true; }
          if (gone || f.otFails >= 4) entry.frames.delete(f);
        }
        // A page that takes seconds to answer was frozen (busy JavaScript, or the system
        // stalling); Electron itself only reports a hang after ~30 s.
        const took = Date.now() - t0;
        if (took > 2500) {
          const c = this.calls.get(entry.portal);
          if (c && c.active) c.issues['page.frozen'] = (c.issues['page.frozen'] || 0) + 1;
        }
        if (took > 2500) this.diag.warn('renderer', 'page.frozen', `The ${this.label(entry.portal)} page froze for about ${Math.round(took / 1000)} s during the call (audio and video may have stuttered)`, { ms: took, system: this.lastSys }, { portal: entry.portal, every: 20000 });
      }
      const call = this.calls.get(entry.portal);
      if (samples.length || (call && call.active)) {
        anyStats = anyStats || samples.length > 0;
        // If the page couldn't be read this time, don't take that as the call ending.
        if (pollFailed && !samples.length && call && call.active && !entry.wc.isDestroyed() && entry.frames.size) call.lastConnected = Date.now();
        await this.analyse(entry.portal, samples, entry.wc);
      }
    }
    if (calling || anyStats) await this.systemCheck(true);
    else if (now - this.idleAt > IDLE_POLL_MS) { this.idleAt = now; await this.systemCheck(false); }
  }

  /* ---------------------------------------------------------- the system */
  async systemCheck(inCall) {
    const mem = readMem();
    const psiMem = readPsi('memory');
    const psiCpu = readPsi('cpu');
    const sys = { availMB: mem.availMB, swapFreeMB: mem.swapFreeMB, swapTotalMB: mem.swapTotalMB, psiMem: psiMem.some, psiMemFull: psiMem.full, psiCpu: psiCpu.some, load1: r1(os.loadavg()[0]) };
    // OneTask's own processes: which one is busy (an app page, the GPU process…)
    try {
      const metrics = this.app().getAppMetrics();
      const byPid = new Map();
      for (const e of this.portals.values()) { try { byPid.set(e.wc.getOSProcessId(), e.portal); } catch { /* gone */ } }
      let top = null;
      let total = 0;
      for (const m of metrics) {
        const cpu = m.cpu ? m.cpu.percentCPUUsage : 0;
        total += cpu;
        const name = byPid.get(m.pid) || m.type;
        if (!top || cpu > top.cpu) top = { name, cpu: r1(cpu), memMB: m.memory ? Math.round(m.memory.workingSetSize / 1024) : null };
        if (byPid.get(m.pid) && cpu > 90) {
          const n = (this.cpuHigh.get(m.pid) || 0) + 1;
          this.cpuHigh.set(m.pid, n);
          if (n >= 3) this.diag.warn('system', 'app.cpu', `The ${this.label(name)} page has used ${Math.round(cpu)}% of a CPU core for 15 s; it may stutter`, { cpu: r1(cpu) }, { portal: name, every: 120000 });
        } else this.cpuHigh.delete(m.pid);
      }
      sys.onetaskCpu = r1(total);
      sys.top = top;
    } catch { /* metrics unavailable */ }
    this.lastSys = sys;
    const every = inCall ? 60000 : 600000;
    const swapPct = sys.swapTotalMB ? pct(sys.swapTotalMB - sys.swapFreeMB, sys.swapTotalMB) : 0;
    if (psiMem.some != null && psiMem.some >= 10) {
      this.diag.log(psiMem.full >= 5 ? 'error' : 'warn', 'system', 'memory.pressure',
        `Programs were stalled waiting for memory ${psiMem.some}% of the last 10 s (free RAM ${sys.availMB} MB, swap ${swapPct}% used). Expect choppy audio and frozen video.`, sys, { every });
    } else if (sys.availMB != null && sys.availMB < 600) {
      this.diag.warn('system', 'memory.low', `Only ${sys.availMB} MB of RAM free (swap ${swapPct}% used)`, sys, { every });
    }
    if (sys.swapTotalMB && sys.swapFreeMB / sys.swapTotalMB < 0.05) {
      this.diag.warn('system', 'swap.full', `Swap is ${swapPct}% full; the system will stall when memory runs out`, { swapFreeMB: sys.swapFreeMB }, { every: inCall ? 300000 : 1800000 });
    }
    if (psiCpu.some != null && psiCpu.some >= 60) {
      this.diag.warn('system', 'cpu.pressure', `Programs waited for CPU ${psiCpu.some}% of the last 10 s (load ${sys.load1}); calls may lag`, sys, { every });
    }
    if (inCall) await this.micCheck();
    return sys;
  }

  async micCheck(force) {
    const now = Date.now();
    if (!LINUX) return this.mic;
    if (!force && now - this.micAt < 10000) return this.mic;
    this.micAt = now;
    const out = await run('wpctl', ['get-volume', '@DEFAULT_AUDIO_SOURCE@']);
    if (out == null) return this.mic;
    const m = out.match(/Volume:\s*([\d.]+)/);
    const next = { vol: m ? Number(m[1]) : null, muted: /MUTED/.test(out), name: this.mic ? this.mic.name : '' };
    if (force || !this.mic || now - this.micNameAt > 30000) {
      this.micNameAt = now;
      const info = await run('wpctl', ['inspect', '@DEFAULT_AUDIO_SOURCE@']);
      const d = info && (info.match(/node\.description = "([^"]*)"/) || info.match(/node\.nick = "([^"]*)"/));
      if (d) next.name = d[1].slice(0, 80);
    }
    const prev = this.mic;
    this.mic = next;
    if (prev && prev.name && next.name && prev.name !== next.name) this.diag.info('audio', 'mic.device.changed', `Microphone changed from "${prev.name}" to "${next.name}"`, { from: prev.name, to: next.name });
    if (prev && prev.vol != null && next.vol != null && Math.abs(prev.vol - next.vol) >= 0.05) this.diag.info('audio', 'mic.volume.changed', `Microphone volume changed from ${Math.round(prev.vol * 100)}% to ${Math.round(next.vol * 100)}%`, { from: prev.vol, to: next.vol });
    if (next.muted) this.diag.warn('audio', 'mic.os.muted', `The microphone "${next.name}" is muted in the system sound settings; nobody can hear you`, next, { every: 60000 });
    else if (next.vol != null && next.vol < 0.4) this.diag.warn('audio', 'mic.os.low', `The microphone volume is only ${Math.round(next.vol * 100)}% in the system sound settings; you may be hard to hear`, next, { every: 300000 });
    return next;
  }

  /* ------------------------------------------------------------- a call */
  async analyse(portal, samples, wc) {
    const d = this.diag;
    const now = Date.now();
    let call = this.calls.get(portal);
    const connected = samples.filter((s) => s.conn === 'connected');
    if (!call || !call.active) {
      if (!connected.length) {
        // connection attempts that never connected
        samples.filter((s) => s.conn === 'failed').forEach((s) => d.error('call', 'connect.failed', 'A call connection failed before it started (network, firewall or VPN)', { ice: s.ice }, { portal, every: 60000 }));
        return;
      }
      call = { active: true, start: now, lastConnected: now, samples: 0, issues: {}, maxRtt: 0, sumRtt: 0, nRtt: 0, maxConceal: 0, freezes: 0, shareSec: 0, camSec: 0 };
      this.calls.set(portal, call);
      const mic = await this.micCheck(true);
      d.info('call', 'call.start', 'Call started', { connections: connected.length, mic: mic || null, system: this.lastSys }, { portal });
    }
    const countIssue = (ev) => { call.issues[ev] = (call.issues[ev] || 0) + 1; };
    const issue = (level, cat, ev, msg, data, every = 60000) => { countIssue(ev); d.log(level, cat, ev, msg, data, { portal, every, key: `${portal}.${ev}` }); };

    if (connected.length) call.lastConnected = now;
    call.samples++;

    const agg = { rtt: null, outBw: null, net: null, aIn: { loss: 0, conceal: 0, jitter: 0 }, aOut: { level: null, sending: false, track: null },
      share: null, cam: null, vIn: { fps: null, freezes: 0, freezeSec: 0 }, remote: { aLoss: 0, vLoss: 0, rtt: null } };

    for (const s of samples) {
      const prev = this.pcs.get(s.key) || { silent: 0, noSend: 0, noShare: 0, state: null };
      // connection state changes
      for (const e of s.events || []) {
        if (e.kind !== 'conn' && e.kind !== 'ice') continue;
        const st = e.kind === 'conn' ? e.conn : e.ice;
        if (st === 'disconnected') issue('warn', 'net', 'connection.interrupted', 'The call connection was interrupted (network dropped or changed)', { kind: e.kind });
        else if (st === 'failed') issue('error', 'net', 'connection.failed', 'The call connection failed; the call probably dropped', { kind: e.kind }, 10000);
        else if (st === 'connected' && prev.state === 'disconnected') d.info('net', 'connection.restored', 'The call connection recovered', {}, { portal });
        if (e.kind === 'conn') prev.state = st;
      }
      if (s.conn === 'closed') { this.pcs.delete(s.key); continue; }
      if (s.pair) {
        if (s.pair.rtt != null) agg.rtt = Math.max(agg.rtt || 0, s.pair.rtt);
        if (s.pair.outBw != null) agg.outBw = agg.outBw == null ? s.pair.outBw : Math.min(agg.outBw, s.pair.outBw);
        agg.net = `${s.pair.type || '?'}/${s.pair.proto || '?'}${s.pair.net ? '/' + s.pair.net : ''}`;
      }
      // incoming audio: loss, concealment ("robotic"/choppy sound), jitter
      for (const a of s.inA || []) {
        const p = (prev.inA || {})[a.ssrc] || {};
        const dRecv = (a.packetsReceived || 0) - (p.packetsReceived || 0);
        const dLost = (a.packetsLost || 0) - (p.packetsLost || 0);
        const dConc = (a.concealedSamples || 0) - (p.concealedSamples || 0);
        const dTot = (a.totalSamplesReceived || 0) - (p.totalSamplesReceived || 0);
        if (p.packetsReceived != null) {
          agg.aIn.loss = Math.max(agg.aIn.loss, pct(Math.max(dLost, 0), dRecv + Math.max(dLost, 0)));
          agg.aIn.conceal = Math.max(agg.aIn.conceal, pct(Math.max(dConc, 0), dTot));
        }
        agg.aIn.jitter = Math.max(agg.aIn.jitter, a.jitter || 0);
        prev.inA = { ...(prev.inA || {}), [a.ssrc]: a };
      }
      // your microphone as sent
      const micTrack = (s.senders || []).find((t) => t.kind === 'audio');
      if (micTrack) agg.aOut.track = micTrack;
      for (const a of s.outA || []) {
        const p = (prev.outA || {})[a.ssrc] || {};
        const dPk = (a.packetsSent || 0) - (p.packetsSent || 0);
        if (p.packetsSent != null && dPk > 0) agg.aOut.sending = true;
        const dEnergy = a.energy != null && p.energy != null ? a.energy - p.energy : null;
        const lvl = a.level != null ? a.level : null;
        agg.aOut.level = Math.max(agg.aOut.level || 0, lvl || 0);
        if (dEnergy != null) agg.aOut.energy = (agg.aOut.energy || 0) + dEnergy;
        prev.outA = { ...(prev.outA || {}), [a.ssrc]: a };
        prev.outAdPk = p.packetsSent != null ? dPk : null;
      }
      // video you send: screen share or camera
      const shareTrack = (s.senders || []).find((t) => t.kind === 'video' && (t.surface || t.hint === 'detail' || t.hint === 'text' || /screen|window|monitor/i.test(t.label)));
      const camTrack = (s.senders || []).find((t) => t.kind === 'video' && t !== shareTrack);
      for (const v of s.outV || []) {
        const p = (prev.outV || {})[v.ssrc] || {};
        const isShare = v.contentType === 'screenshare' || (!!shareTrack && !camTrack);
        const dSent = p.framesSent != null ? (v.framesSent || 0) - p.framesSent : null;
        const dEnc = p.framesEncoded != null ? (v.framesEncoded || 0) - p.framesEncoded : null;
        const dSrc = p.srcFrames != null && v.srcFrames != null ? v.srcFrames - p.srcFrames : null;
        const dEncTime = p.totalEncodeTime != null ? (v.totalEncodeTime || 0) - p.totalEncodeTime : null;
        const dPli = p.pliCount != null ? (v.pliCount || 0) - p.pliCount : 0;
        const o = { fps: r1(v.framesPerSecond), sent: dSent, src: dSrc, res: v.frameWidth ? `${v.frameWidth}x${v.frameHeight}` : null,
          lim: v.qualityLimitationReason || null, encMs: dEnc > 0 && dEncTime != null ? r1((dEncTime / dEnc) * 1000) : null, pli: dPli, enc: v.encoderImplementation || null, active: v.active };
        const slot = isShare ? 'share' : 'cam';
        if (!agg[slot] || (o.sent || 0) > (agg[slot].sent || 0)) agg[slot] = o;
        prev.outV = { ...(prev.outV || {}), [v.ssrc]: v };
      }
      if (shareTrack && !agg.share) agg.share = { fps: null, sent: null, track: shareTrack.state };
      // video you receive
      for (const v of s.inV || []) {
        const p = (prev.inV || {})[v.ssrc] || {};
        if (p.freezeCount != null) {
          agg.vIn.freezes += Math.max(0, (v.freezeCount || 0) - p.freezeCount);
          agg.vIn.freezeSec += Math.max(0, (v.totalFreezesDuration || 0) - (p.totalFreezesDuration || 0));
        }
        agg.vIn.fps = Math.max(agg.vIn.fps || 0, v.framesPerSecond || 0);
        prev.inV = { ...(prev.inV || {}), [v.ssrc]: v };
      }
      // what the other side receives from you
      for (const rm of s.remote || []) {
        if (rm.kind === 'audio') agg.remote.aLoss = Math.max(agg.remote.aLoss, rm.fractionLost || 0);
        if (rm.kind === 'video') agg.remote.vLoss = Math.max(agg.remote.vLoss, rm.fractionLost || 0);
        if (rm.roundTripTime != null) agg.remote.rtt = Math.max(agg.remote.rtt || 0, rm.roundTripTime);
      }

      // ---- findings that need memory across samples, per connection
      if (micTrack && micTrack.state === 'ended') issue('error', 'audio', 'mic.ended', 'Your microphone stopped working in the call (unplugged, Bluetooth dropped, or taken by another app)', { label: micTrack.label }, 30000);
      else if (micTrack && micTrack.enabled && micTrack.muted) issue('warn', 'audio', 'mic.no.input', 'Your microphone is delivering no audio to the call (device suspended or blocked)', { label: micTrack.label });
      const micOn = micTrack && micTrack.enabled && micTrack.state === 'live' && !micTrack.muted;
      const outA = (s.outA || [])[0];
      if (micOn && outA) {
        const silentNow = (outA.level == null || outA.level < 0.0008) && (agg.aOut.energy == null || agg.aOut.energy < 1e-7);
        prev.silent = silentNow ? prev.silent + 1 : 0;
        if (prev.silent === 3) issue('warn', 'audio', 'mic.silent', 'Your microphone has been sending silence for 15 s while you are unmuted. Check the mic, its volume, or the device chosen in Teams.', { label: micTrack.label, osMic: this.mic }, 120000);
        if (!silentNow && prev.silentReported) d.info('audio', 'mic.recovered', 'Your microphone is sending sound again', {}, { portal });
        prev.silentReported = prev.silent >= 3;
        prev.noSend = prev.outAdPk === 0 ? prev.noSend + 1 : 0;
        if (prev.noSend === 2) issue('warn', 'audio', 'mic.not.sent', 'Your microphone is on but no audio packets are leaving (network or call problem)', {});
      } else { prev.silent = 0; prev.noSend = 0; }
      if (shareTrack && shareTrack.state === 'ended') issue('warn', 'share', 'share.ended', 'Screen sharing stopped (ended from the sharing controls, or the shared window closed)', {}, 30000);
      this.pcs.set(s.key, prev);
    }

    // ---- findings from this sample, per call
    if (agg.rtt != null) {
      call.maxRtt = Math.max(call.maxRtt, agg.rtt); call.sumRtt += agg.rtt; call.nRtt++;
      if (agg.rtt > 0.8) issue('error', 'net', 'rtt.high', `Very high delay: ${ms(agg.rtt)} ms round trip. Others hear you late and talk over you.`, { rttMs: ms(agg.rtt), net: agg.net });
      else if (agg.rtt > 0.3) issue('warn', 'net', 'rtt.high', `High delay: ${ms(agg.rtt)} ms round trip`, { rttMs: ms(agg.rtt), net: agg.net });
    }
    call.maxConceal = Math.max(call.maxConceal, agg.aIn.conceal);
    if (agg.aIn.conceal > 15) issue('error', 'audio', 'audio.in.choppy', `Incoming audio is breaking up badly: ${agg.aIn.conceal}% of it had to be filled in`, { concealPct: agg.aIn.conceal, lossPct: agg.aIn.loss, jitterMs: ms(agg.aIn.jitter) });
    else if (agg.aIn.conceal > 5) issue('warn', 'audio', 'audio.in.choppy', `Incoming audio is choppy: ${agg.aIn.conceal}% of it had to be filled in`, { concealPct: agg.aIn.conceal, lossPct: agg.aIn.loss, jitterMs: ms(agg.aIn.jitter) });
    else if (agg.aIn.loss > 5) issue('warn', 'net', 'audio.in.loss', `${agg.aIn.loss}% of incoming audio packets were lost`, { lossPct: agg.aIn.loss });
    if (agg.aIn.jitter > 0.06) issue('warn', 'net', 'jitter.high', `Network jitter is ${ms(agg.aIn.jitter)} ms; audio may sound uneven`, { jitterMs: ms(agg.aIn.jitter) });
    if (agg.remote.aLoss > 0.05) issue('warn', 'net', 'audio.out.loss', `Others are losing ${Math.round(agg.remote.aLoss * 100)}% of your audio (your upload or Wi-Fi)`, { lossPct: Math.round(agg.remote.aLoss * 100) });
    if (agg.remote.vLoss > 0.08) issue('warn', 'net', 'video.out.loss', `Others are losing ${Math.round(agg.remote.vLoss * 100)}% of your video or screen share (your upload or Wi-Fi)`, { lossPct: Math.round(agg.remote.vLoss * 100) });
    if (agg.vIn.freezes > 0) { call.freezes += agg.vIn.freezes; issue('warn', 'video', 'video.in.freeze', `Incoming video froze ${agg.vIn.freezes} time(s) for ${r1(agg.vIn.freezeSec)} s`, { freezes: agg.vIn.freezes, seconds: r1(agg.vIn.freezeSec) }); }

    const sh = agg.share;
    if (sh && sh.sent != null) {
      call.shareSec += CALL_POLL_MS / 1000;
      const why = sh.lim && sh.lim !== 'none' ? ` (limited by ${sh.lim})` : '';
      const p = this.pcs.get(`share:${portal}`) || { still: 0 };
      p.still = sh.sent === 0 ? p.still + 1 : 0;
      this.pcs.set(`share:${portal}`, p);
      if (p.still === 3) issue('warn', 'share', 'share.stalled', `Your screen share sent no new frames for 15 s${why}. Normal if nothing on screen changed; otherwise the share is stuck.`, sh);
      if (sh.src != null && sh.src >= 10 && sh.sent < sh.src * 0.5) issue('warn', 'share', 'share.dropping', `Screen share is dropping frames: sent ${sh.sent} of ${sh.src}${why}`, sh);
      if (sh.fps != null && sh.fps > 0 && sh.fps < 5 && why) issue('warn', 'share', 'share.lowfps', `Screen share is down to ${sh.fps} frames/s${why}`, sh);
      if (sh.encMs != null && sh.encMs > 60) issue('warn', 'share', 'share.encode.slow', `Encoding each screen-share frame takes ${sh.encMs} ms; the CPU can't keep up`, sh);
      if (sh.pli >= 3) issue('warn', 'share', 'share.viewers.broken', `Viewers asked for a fresh picture ${sh.pli} times in 5 s; they saw the share freeze or break up`, sh);
    }
    if (agg.cam && agg.cam.sent != null) call.camSec += CALL_POLL_MS / 1000;
    const videoFlowing = (sh && sh.sent > 0) || (agg.cam && agg.cam.sent > 0);
    const bw = this.pcs.get(`bw:${portal}`) || { low: 0 };
    bw.low = agg.outBw != null && agg.outBw < 250000 && videoFlowing ? bw.low + 1 : 0;
    this.pcs.set(`bw:${portal}`, bw);
    if (bw.low === 2) issue('warn', 'net', 'bandwidth.low', `Upload bandwidth estimate is only ${Math.round(agg.outBw / 1000)} kbit/s; video and screen share will be blurry or stall`, { kbps: Math.round(agg.outBw / 1000) });

    const sample = {
      rttMs: ms(agg.rtt), outKbps: agg.outBw != null ? Math.round(agg.outBw / 1000) : null, net: agg.net,
      audioIn: { lossPct: agg.aIn.loss, concealPct: agg.aIn.conceal, jitterMs: ms(agg.aIn.jitter) },
      mic: { sending: agg.aOut.sending, level: agg.aOut.level != null ? Math.round(agg.aOut.level * 1000) / 1000 : null, track: agg.aOut.track ? { enabled: agg.aOut.track.enabled, muted: agg.aOut.track.muted, state: agg.aOut.track.state, label: agg.aOut.track.label } : null, os: this.mic },
      share: agg.share, camera: agg.cam, videoIn: agg.vIn, remote: { audioLossPct: Math.round(agg.remote.aLoss * 100), videoLossPct: Math.round(agg.remote.vLoss * 100), rttMs: ms(agg.remote.rtt) },
      connections: samples.length, system: this.lastSys,
    };
    this.lastSample.set(portal, { at: now, ...sample });
    d.trace('call', 'call.sample', sample, { portal });

    // the call ends when nothing has been connected for 10 s
    if (!connected.length && now - call.lastConnected > 10000) {
      call.active = false;
      const dur = Math.round((call.lastConnected - call.start) / 1000);
      const n = Object.values(call.issues).reduce((a, b) => a + b, 0);
      d.info('call', 'call.end', `Call ended after ${Math.floor(dur / 60)} min ${dur % 60} s with ${n} issue(s)`, {
        seconds: dur, samples: call.samples, maxRttMs: ms(call.maxRtt), avgRttMs: call.nRtt ? ms(call.sumRtt / call.nRtt) : null,
        maxConcealPct: call.maxConceal, incomingFreezes: call.freezes, shareSec: call.shareSec, cameraSec: call.camSec, issues: call.issues,
      }, { portal });
    }
  }

  // "Report a problem now": an explicit marker with everything known at that moment.
  async snapshot(note) {
    const sys = await this.systemCheck(this.inCall());
    const mic = await this.micCheck(true);
    const calls = {};
    for (const [portal, c] of this.calls) if (c.active) calls[portal] = { sinceSec: Math.round((Date.now() - c.start) / 1000), issues: c.issues, last: this.lastSample.get(portal) || null };
    this.diag.log('warn', 'user', 'user.report', note ? `You reported a problem: ${note}` : 'You reported a problem here', { system: sys, mic, calls, recentIssues: this.diag.recent(10).map((e) => `${e.ts.slice(11, 19)} ${e.event}`) });
    return true;
  }
}

module.exports = { CallWatch };
