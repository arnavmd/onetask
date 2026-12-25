'use strict';
// Source of a small, read-only WebRTC statistics hook that OneTask puts into app pages
// (Teams, or any app that makes calls). It notes each call connection the page opens
// and, when OneTask asks, returns numbers from getStats(): round-trip time, packet loss,
// jitter, audio concealment, mic level, frames sent, freezes, why quality is limited.
// It never reads or changes audio, video, messages or page content, and it exposes
// nothing new to the page beyond a private window.__otRtc object.
function hook() {
  if (window.__otRtc) return true;
  const Orig = window.RTCPeerConnection;
  if (typeof Orig !== 'function') return false;
  const pcs = new Map();
  let seq = 0;
  const track = (pc) => {
    const id = ++seq;
    const rec = { pc, created: Date.now(), events: [] };
    const ev = (kind) => {
      rec.events.push({ t: Date.now(), kind, conn: pc.connectionState, ice: pc.iceConnectionState });
      if (rec.events.length > 30) rec.events.shift();
    };
    pc.addEventListener('connectionstatechange', () => ev('conn'));
    pc.addEventListener('iceconnectionstatechange', () => ev('ice'));
    pcs.set(id, rec);
  };
  const P = new Proxy(Orig, {
    construct(target, args, newTarget) {
      const pc = Reflect.construct(target, args, newTarget);
      try { track(pc); } catch (e) { /* never break the page */ }
      return pc;
    },
  });
  try {
    window.RTCPeerConnection = P;
    if (window.webkitRTCPeerConnection === Orig) window.webkitRTCPeerConnection = P;
  } catch (e) { return false; }

  const pick = (o, keys) => { const r = {}; for (const k of keys) if (o[k] !== undefined) r[k] = o[k]; return r; };
  const trackInfo = (t) => {
    if (!t) return null;
    let s = {};
    try { s = t.getSettings ? t.getSettings() : {}; } catch (e) { /* ignore */ }
    return { kind: t.kind, enabled: t.enabled, muted: t.muted, state: t.readyState, label: String(t.label || '').slice(0, 80),
      hint: t.contentHint || '', surface: s.displaySurface || '', w: s.width, h: s.height, fps: s.frameRate, device: s.deviceId ? String(s.deviceId).slice(0, 8) : '' };
  };

  window.__otRtc = {
    count() { return pcs.size; },
    async sample() {
      const out = [];
      for (const [id, rec] of pcs) {
        const pc = rec.pc;
        const base = { id, age: Date.now() - rec.created, conn: pc.connectionState, ice: pc.iceConnectionState, events: rec.events.splice(0) };
        if (pc.connectionState === 'closed') { out.push(base); pcs.delete(id); continue; }
        let stats;
        try { stats = await pc.getStats(); } catch (e) { base.err = String(e && e.name); out.push(base); continue; }
        const byId = {};
        stats.forEach((x) => { byId[x.id] = x; });
        const r = { ...base, pair: null, inA: [], inV: [], outA: [], outV: [], remote: [],
          senders: pc.getSenders().map((s) => trackInfo(s.track)).filter(Boolean),
          receivers: pc.getReceivers().map((s) => s.track && s.track.kind).filter(Boolean).length };
        stats.forEach((x) => {
          if (x.type === 'candidate-pair' && x.state === 'succeeded' && (x.nominated || x.selected)) {
            const lc = byId[x.localCandidateId] || {};
            r.pair = { rtt: x.currentRoundTripTime, outBw: x.availableOutgoingBitrate, sent: x.bytesSent, recv: x.bytesReceived,
              type: lc.candidateType, proto: lc.relayProtocol || lc.protocol, net: lc.networkType };
          } else if (x.type === 'inbound-rtp' && x.kind === 'audio') {
            r.inA.push(pick(x, ['ssrc', 'packetsReceived', 'packetsLost', 'jitter', 'concealedSamples', 'totalSamplesReceived', 'concealmentEvents', 'audioLevel', 'jitterBufferDelay', 'jitterBufferEmittedCount']));
          } else if (x.type === 'inbound-rtp' && x.kind === 'video') {
            r.inV.push(pick(x, ['ssrc', 'framesDecoded', 'framesDropped', 'framesPerSecond', 'frameWidth', 'frameHeight', 'freezeCount', 'totalFreezesDuration', 'pauseCount', 'packetsLost', 'packetsReceived', 'jitter', 'nackCount', 'pliCount', 'decoderImplementation']));
          } else if (x.type === 'outbound-rtp' && x.kind === 'audio') {
            const ms = byId[x.mediaSourceId] || {};
            r.outA.push({ ...pick(x, ['ssrc', 'packetsSent', 'bytesSent', 'retransmittedPacketsSent', 'active']), level: ms.audioLevel, energy: ms.totalAudioEnergy, dur: ms.totalSamplesDuration });
          } else if (x.type === 'outbound-rtp' && x.kind === 'video') {
            const ms = byId[x.mediaSourceId] || {};
            r.outV.push({ ...pick(x, ['ssrc', 'framesEncoded', 'framesSent', 'framesPerSecond', 'frameWidth', 'frameHeight', 'qualityLimitationReason', 'qualityLimitationDurations', 'totalEncodeTime', 'nackCount', 'pliCount', 'firCount', 'encoderImplementation', 'contentType', 'targetBitrate', 'active', 'rid']),
              srcFps: ms.framesPerSecond, srcFrames: ms.frames, srcW: ms.width, srcH: ms.height });
          } else if (x.type === 'remote-inbound-rtp') {
            r.remote.push(pick(x, ['kind', 'ssrc', 'roundTripTime', 'fractionLost', 'packetsLost', 'jitter']));
          }
        });
        out.push(r);
      }
      return out;
    },
  };
  return true;
}

module.exports = `(${hook.toString()})()`;
