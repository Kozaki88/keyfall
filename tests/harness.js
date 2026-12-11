// Offline test harness for Keyfall's Practice mode.
// With the app served at http://localhost:5178, run from the console:
//   const h = await import('/tests/harness.js'); await h.runAll()
// It renders synthetic piano-like tones in an OfflineAudioContext and drives the
// app's own Listener and practice() on that clock, so results don't depend on the
// frame rate. The "player" is closed-loop: it plays each step when the song reaches
// it and plays it again after 0.8 s if the app is still waiting.
const K = window.__keyfall, S = K.S;
const SR = 48000, Q = 128 * 5 / SR;

function rig(dur, phone, cents = 0) {
  const oc = new OfflineAudioContext(1, Math.ceil(SR * dur), SR);
  const real = new Float32Array([0, 1, .75, .5, .4, .28, .2, .14, .1, .07]);
  const wave = oc.createPeriodicWave(real, new Float32Array(real.length));
  const bus = oc.createGain(); let out = bus;
  if (phone) { // phone-mic proxy: little below ~180 Hz, plus hiss
    const h1 = oc.createBiquadFilter(), h2 = oc.createBiquadFilter();
    h1.type = h2.type = 'highpass'; h1.frequency.value = h2.frequency.value = 180;
    const nb = oc.createBuffer(1, SR * 2, SR), d = nb.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    const ns = oc.createBufferSource(); ns.buffer = nb; ns.loop = true;
    const ng = oc.createGain(); ng.gain.value = .006; ns.connect(ng).connect(h1); ns.start();
    bus.connect(h1); h1.connect(h2); out = h2;
  }
  const ringing = {}; // a re-struck key restarts its string: damp the old sound
  const strike = (ps, t, amp = .1) => {
    for (const p of ps) {
      if (ringing[p]) { const g0 = ringing[p]; g0.gain.cancelScheduledValues(t); g0.gain.setTargetAtTime(0, t, .002); }
      const o = oc.createOscillator(), g = oc.createGain();
      o.setPeriodicWave(wave); o.frequency.value = K.freq(p) * 2 ** (cents / 1200) * (1 + (Math.random() - .5) * .003);
      g.gain.setValueAtTime(0, t); g.gain.linearRampToValueAtTime(amp, t + .006); g.gain.setTargetAtTime(0, t + .01, .9);
      o.connect(g).connect(bus); o.start(t); o.stop(t + 3); ringing[p] = g;
    }
  };
  const damp = t => { for (const g of Object.values(ringing)) { g.gain.cancelScheduledValues(t); g.gain.setTargetAtTime(0, t, .01); } };
  return { oc, out, strike, damp };
}

// pitch identity only: play a chord, ask present() 250 ms later
export async function pitchCases(phone = false) {
  const cases = [['C minor triad', [60, 63, 67], [60, 63, 67], true], ['G3 played for G4', [55], [67], false],
    ['C minor played for D4', [60, 63, 67], [62], false], ['C minor played for A4', [60, 63, 67], [69], false],
    ['G1 G2 + B♭3 D4 G4', [31, 43, 58, 62, 67], [31, 43, 58, 62, 67], true], ['A♭1 A♭2 + C4 E♭4 G4', [32, 44, 60, 63, 67], [32, 44, 60, 63, 67], true],
    ['G1 G2 + B3 D4 F4', [31, 43, 59, 62, 65], [31, 43, 59, 62, 65], true], ['B♭ chord played for B3', [58, 62, 67], [59], false],
    ['C♯4 played for C4', [61], [60], false], ['F♯4 played for G4', [66], [67], false],
    ['A1 A2 played for A♭1 A♭2', [33, 45, 60, 63, 67], [32, 44], false, [32, 44, 60, 63, 67]], ['A♭2 played for G2', [44, 59, 62, 65], [43], false, [43, 59, 62, 65]], ['B♭1 B♭2 + C minor', [34, 46, 60, 63, 67], [34, 46, 60, 63, 67], true],
    ['C3 alone', [48], [48], true], ['C2 C3', [36, 48], [36, 48], true], ['G1 G2', [31, 43], [31, 43], true],
    ['C4 played for C3', [60], [48], false], ['G4 played for G1 G2', [67], [31, 43], false]];
  const { oc, out, strike, damp } = rig(cases.length * 1.5 + 1, phone);
  const L = new K.Listener(oc, out), res = [];
  cases.forEach(([, play], i) => { if (i) damp(1 + i * 1.5 - .45); strike(play, 1 + i * 1.5); }); // each case on its own: keys released before it
  for (let t = Q; t < cases.length * 1.5 + 1 - Q; t += Q) oc.suspend(t).then(() => {
    const now = oc.currentTime; L.update(now);
    cases.forEach(([name, , exp, want, all], i) => {
      const at = 1 + i * 1.5 + .25;
      if (now >= at && now < at + Q) {
        const ctx = new Set(all || exp); // the whole expected chord, as in the app
        const got = exp.map(p => L.present(p, ctx, 20 - K.set.sens * 1.4));
        const ok = want ? got.every(x => x) : !got.some(x => x);
        res.push(`${ok ? 'ok' : 'FAIL'} ${name}${ok ? '' : ' → ' + exp.filter((p, j) => got[j] !== want).map(p => p + (L.present(p, ctx, 20 - K.set.sens * 1.4), L.why ? ' (' + L.why + ')' : '')).join(',')}`);
      }
    });
    oc.resume();
  });
  await oc.startRendering();
  return (phone ? '[phone] ' : '[clean] ') + res.join(' | ');
}

export async function sim(label, notes, { phone = false, play = null, early = 0, tempo = false, cents = 0 } = {}) {
  const song = K.buildSong({ name: label, notes, parts: [{ id: 0 }] }, new Set([0]));
  const dur = song.duration * (tempo ? 1 : 3) + 6;
  const { oc, out, strike } = rig(dur, phone, cents);
  K.setTune(0);
  S.view = 'play'; S.playing = false; // keep the page's own loop from moving the clock
  S.song = song; K.set.mode = 'practice'; K.set.speed = 1; K.set.chords = 'all';
  K.seek(0); S.usedP.fill(-1); S.waitTotal = 0;
  const L = new K.Listener(oc, out), up = L.update.bind(L);
  let inSim = false; L.update = t => { if (inSim) up(t) }; S.listener = L;
  const tries = new Array(song.steps.length).fill(0), lastTry = new Array(song.steps.length).fill(-9);
  let next = 0, prev = 0;
  if (tempo) song.steps.forEach((st, i) => { strike(play ? play(st) : st.pitches, st.t - early); tries[i] = 1; });
  for (let t = Q; t < dur - Q; t += Q) oc.suspend(t).then(() => {
    const now = oc.currentTime; inSim = true; L.update(now);
    if (!tempo) {
      while (next < song.steps.length && S.time >= song.steps[next].t - early - 1e-6) { strike(play ? play(song.steps[next]) : song.steps[next].pitches, now + .003); tries[next] = 1; lastTry[next] = now; next++; }
      const i = S.si;
      if (i < song.steps.length && S.waiting && tries[i] && now - lastTry[i] > .8 && tries[i] < 4) { strike(play ? play(song.steps[i]) : song.steps[i].pitches, now + .003); tries[i]++; lastTry[i] = now; }
    }
    K.practice(now - prev, now); prev = now; inSim = false; oc.resume();
  });
  await oc.startRendering();
  const done = song.steps.filter(s => s.done), n = song.steps.length;
  const first = song.steps.filter((s, i) => s.done && tries[i] <= 1).length;
  return { tune: K.set.tune, label: label + (phone ? ' [phone]' : '') + (tempo ? ' in tempo' : '') + (early ? ` early ${early * 1000}ms` : ''), n, done: done.length, first, retry: done.length - first, never: n - done.length, firstFail: song.steps.findIndex((s, i) => !s.done || tries[i] > 1) };
}

export async function runAll() {
  const seq = [60, 62, 64, 65, 67, 65, 64, 62, 60, 64, 67, 72, 67, 64, 60, 62];
  const run = gap => seq.map((p, i) => ({ p, t: 1 + i * gap, d: gap * .9, v: 80, part: 0 }));
  const rep = n => [...Array(n)].map((_, i) => ({ p: 64, t: 1 + i * .25, d: .2, v: 80, part: 0 }));
  const r = await fetch('/songs/how-cruel-chords.mid');
  const hc = K.parseMidi(new Uint8Array(await r.arrayBuffer())).notes.map(n => ({ ...n, t: n.t + 1, part: 0 }));
  const out = [await pitchCases(false), await pitchCases(true)];
  const add = (x, want = 'all') => out.push(`${x.label}: ${x.done}/${x.n} accepted (want ${want}) · first try ${x.first}, after replay ${x.retry}, never ${x.never}${x.firstFail >= 0 ? ', first problem at step ' + x.firstFail : ''}`);
  add(await sim('melody 300ms', run(.3)));
  add(await sim('melody 150ms', run(.15), { tempo: true }));
  add(await sim('melody 120ms', run(.12), { tempo: true }));
  add(await sim('melody 150ms', run(.15), { tempo: true, phone: true }));
  add(await sim('melody 150ms', run(.15), { tempo: true, early: .08 }));
  add(await sim('E4 repeated', rep(8)));
  add(await sim('E4 x6, only the first 3 played', rep(6), { play: st => st.i >= 3 ? [] : st.pitches }), 3);
  add(await sim('C minor x4 then nothing (held chord)', [0, 1, 2, 3, 4, 5].flatMap(i => [60, 63, 67].map(p => ({ p, t: 1 + i * .5, d: .45, v: 80, part: 0 }))), { play: st => st.i >= 2 ? [] : st.pitches }), 2);
  add(await sim('wrong: octave low', run(.3), { play: st => st.pitches.map(p => p - 12) }), 0);
  add(await sim('wrong: octave high', run(.3), { play: st => st.pitches.map(p => p + 12) }), 0);
  add(await sim('wrong: semitone high', run(.3), { play: st => st.pitches.map(p => p + 1) }), 0);
  add(await sim('wrong: semitone low', run(.3), { play: st => st.pitches.map(p => p - 1) }), 0);
  add(await sim('How Cruel', hc));
  add(await sim('How Cruel', hc, { phone: true }));
  { const k = K.set.keys; K.set.keys = 61; add(await sim('How Cruel on a 61-key keyboard (bass below C2 moved up an octave)', hc, { phone: true })); K.set.keys = k; }
  add(await sim('How Cruel, A instead of A♭ in the bass', hc, { play: st => st.pitches.map(p => p % 12 === 8 && p < 48 ? p + 1 : p) }), 'all, but A♭ bars only after 2 replays (bass leniency)');
  add(await sim('How Cruel played as written (bass an octave lower than shown)', hc, { phone: true, play: st => st.pitches.map(p => st.alt[p] ?? p) }));
  { const x = await sim('How Cruel on a piano 15 cents sharp', hc, { phone: true, cents: 15 }); add(x); out.push(`  learned tuning: ${x.tune} cents`); }
  { const x = await sim('How Cruel on a piano 35 cents flat', hc, { phone: true, cents: -35 }); add(x); out.push(`  learned tuning: ${x.tune} cents`); K.setTune(0); }
  return out.join('\n');
}

// Replay a sound-check recording made on a real phone (Settings → Run sound check → Share recording).
// Put the .wav in recordings/ (git-ignored) and run:  await h.replay('/recordings/<file>.wav')
// It runs the same Listener over the real audio and scores each prompted step like the sound check does.
export function readReport(buf) {
  const u8 = new Uint8Array(buf), dv = new DataView(buf);
  for (let i = 12; i + 8 <= u8.length;) {
    const id = String.fromCharCode(...u8.subarray(i, i + 4)), len = dv.getUint32(i + 4, true);
    if (id === 'LIST') { const j = i + 12; if (String.fromCharCode(...u8.subarray(j, j + 4)) === 'ICMT') return JSON.parse(new TextDecoder().decode(u8.subarray(j + 8, j + 8 + dv.getUint32(j + 4, true))).replace(/\0+$/, '')); }
    i += 8 + len + (len & 1);
  }
  return null;
}
export async function replay(url, { gain = 1 } = {}) {
  const buf = await (await fetch(url)).arrayBuffer();
  const rep = readReport(buf), sr = rep?.sampleRate || 48000;
  const dec = await new OfflineAudioContext(1, 1, sr).decodeAudioData(buf.slice(0));
  const oc = new OfflineAudioContext(1, dec.length, sr), src = oc.createBufferSource(), g = oc.createGain();
  src.buffer = dec; g.gain.value = gain; src.connect(g); src.start();
  const L = new K.Listener(oc, g), steps = rep.steps.map(s => ({ ...s, got: {}, n: {}, why: {}, pns: {} }));
  const seen = {};
  for (let t = Q; t < dec.duration - Q; t += Q) oc.suspend(t).then(() => {
    const now = oc.currentTime; L.update(now);
    const st = steps.find(s => now >= s.start && now < s.end);
    if (st && st.notes.length) {
      if (st.t0 === undefined) { st.t0 = now; for (let p = 21; p <= 108; p++) seen[p] = L.lastStrike[p]; }
      const seq = st.notes.length >= 8, nxt = seq ? st.notes.find(q => st.got[q] === undefined) : null; // the scale is scored in order, like the app
      const ctx = seq ? new Set([nxt]) : new Set(st.notes);
      for (const p of st.notes) {
        if (L.lastStrike[p] !== seen[p]) { seen[p] = L.lastStrike[p]; st.n[p] = (st.n[p] || 0) + 1; }
        if (seq && p !== nxt) continue;
        const struck = now - L.lastStrike[p] < 1.5 && L.lastStrike[p] >= st.t0, pres = L.present(p, ctx, 20 - K.set.sens * 1.4);
        if (pres && struck) { if (st.got[p] === undefined) st.got[p] = +now.toFixed(2); }
        else if (pres) st.pns[p] = (st.pns[p] || 0) + 1;
        else if (L.rms > L.gate) { const w = st.why[p] || (st.why[p] = {}); const k = L.why || 'quiet'; w[k] = (w[k] || 0) + 1; }
      }
    }
    oc.resume();
  });
  await oc.startRendering();
  return { phone: rep.ua, build: rep.build, track: rep.track?.settings, onPhone: rep.steps.map(s => `${s.say}: ${s.notes.filter(p => s.heard[p] !== undefined).length}/${s.notes.length}`),
    here: steps.filter(s => s.notes.length).map(s => ({ say: s.say, heard: `${s.notes.filter(p => s.got[p] !== undefined).length}/${s.notes.length}`, strikes: s.n, presentWithoutStrike: s.pns, why: s.why })) };
}

// Run Practice mode itself over a real recording. `steps` are [songTime, [pitches]] on the
// recording's timeline; the song clock starts at `from` and waits at each step like the app.
export async function replayPractice(url, steps, { from = 0, to = null, sens = null } = {}) {
  const buf = await (await fetch(url)).arrayBuffer();
  const rep = readReport(buf), sr = rep?.sampleRate || 48000;
  const dec = await new OfflineAudioContext(1, 1, sr).decodeAudioData(buf.slice(0));
  const end = Math.min(dec.duration, to ?? dec.duration);
  const oc = new OfflineAudioContext(1, Math.ceil(end * sr), sr), src = oc.createBufferSource();
  src.buffer = dec; src.start(0);
  const notes = steps.flatMap(([t, ps]) => ps.map(p => ({ p, t, d: .5, v: 80, part: 0 })));
  const song = K.buildSong({ name: 'replay', notes, parts: [{ id: 0 }] }, new Set([0]));
  if (sens !== null) K.set.sens = sens;
  S.view = 'play'; S.playing = false; S.song = song; K.set.mode = 'practice'; K.set.speed = 1; K.set.chords = 'all';
  K.seek(0); S.time = from; S.usedP.fill(-1); S.waitTotal = 0; S.diag = []; S.diagStep = -1;
  const L = new K.Listener(oc, src), up = L.update.bind(L);
  let inSim = false; L.update = t => { if (inSim) up(t) }; S.listener = L;
  const log = [];
  let prev = from, lastWhy = '';
  for (let t = from + Q; t < end - Q; t += Q) oc.suspend(t).then(() => {
    const now = oc.currentTime; inSim = true; L.update(now);
    const si = S.si; K.practice(now - prev, now); prev = now; inSim = false;
    if (S.si !== si) log.push(`step ${si} ${song.steps[si].pitches.join(' ')} done at ${now.toFixed(2)}`);
    else if (S.waiting) { const w = JSON.stringify(S.why); if (w !== lastWhy && w !== '{}') { lastWhy = w; log.push(`  ${now.toFixed(2)} waiting: ${w} heard ${[...S.heard]}`); } }
    oc.resume();
  });
  await oc.startRendering();
  return log.join('\n');
}

// Measure the piano's tuning from a recording the way the sound check does: hits = [[time, pitch], ...]
export async function replayTune(url, hits) {
  const buf = await (await fetch(url)).arrayBuffer(), sr = readReport(buf)?.sampleRate || 48000;
  const dec = await new OfflineAudioContext(1, 1, sr).decodeAudioData(buf.slice(0));
  const oc = new OfflineAudioContext(1, dec.length, sr), src = oc.createBufferSource(); src.buffer = dec; src.start();
  const L = new K.Listener(oc, src), out = [];
  for (const [t, p] of hits) for (const d of [.2, .35, .5]) oc.suspend(Math.round((t + d) * sr / 128) * 128 / sr).then(() => { L.update(oc.currentTime); const c = K.ckMeasure(L, p); out.push(`${p}@${t}+${d}: ${c === null ? '-' : c.toFixed(1)}`); oc.resume(); });
  await oc.startRendering();
  return out.join(' | ');
}
