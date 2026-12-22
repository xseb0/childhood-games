// Ljud: WAV via Web Audio. MIDI via midi.js (enkel egen synt, se PLAN.md beslut 6).
import { MidiPlayer } from './midi.js?v=boss1';

// Onlineversionen (claude.ai-artifact) får inte servera .mid. Där ligger musiken som base64 i
// <fil>.b64.txt bredvid, och den hämtas bara när .mid-filen saknas. Se PLAN.md, logg 2026-11-15.
async function fetchSound(url, file) {
  const r = await fetch(url);
  if (r.ok || !/\.midi?$/i.test(file)) return r.arrayBuffer();
  const t = await (await fetch(url + '.b64.txt')).text();
  const bin = atob(t.trim());
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out.buffer;
}

export class Audio {
  constructor(project, base, waitForSound = false) {
    this.waitForSound = waitForSound;
    this.paused = false;
    this.project = project;
    this.base = base;
    this.ac = null;
    this.buffers = [];   // id -> AudioBuffer
    this.midis = [];     // id -> ArrayBuffer
    this.playing = new Map();  // id -> lista av noder/spelare
    this.unlocked = false;
    this.pending = [];
  }

  async load() {
    this.ac = new (window.AudioContext || window.webkitAudioContext)();
    this.master = this.ac.createGain();
    // Tyst läge för automatiska tester: ?tyst=1 eller localStorage 'cg:tyst' = '1'.
    let tyst = false;
    try { tyst = new URLSearchParams(location.search).get('tyst') === '1' || localStorage.getItem('cg:tyst') === '1'; } catch {}
    this.tyst = tyst;
    // Volym (0–1) och mute sparas i webbläsaren och gäller alla spel (knappen i spel.html, 2026-12-22).
    this.volym = 1; this.mute = false;
    try {
      const v = parseFloat(localStorage.getItem('cg:volym'));
      if (v >= 0 && v <= 1) this.volym = v;
      this.mute = localStorage.getItem('cg:mute') === '1';
    } catch {}
    this.setVolym(this.volym, this.mute);
    this.master.connect(this.ac.destination);
    const jobs = [];
    for (const s of this.project.sounds) {
      if (!s || !s.file) continue;
      const url = this.base + encodeURI(s.file);
      jobs.push(fetchSound(url, s.file).then(async (buf) => {
        if (/\.midi?$/i.test(s.file)) this.midis[s.id] = buf;
        else this.buffers[s.id] = await this.ac.decodeAudioData(buf);
      }).catch((e) => console.warn('[ljud] kunde inte ladda', s.file, e)));
    }
    await Promise.all(jobs);
  }

  setVolym(volym, mute) {
    this.volym = Math.max(0, Math.min(1, volym)); this.mute = !!mute;
    // kvadraten: reglaget känns jämnt för örat
    this.master.gain.value = this.tyst || this.mute || this.waitForSound ? 0 : 0.8 * this.volym * this.volym;
    if (this.tyst) return;
    try { localStorage.setItem('cg:volym', String(this.volym)); localStorage.setItem('cg:mute', this.mute ? '1' : '0'); } catch {}
  }

  // Begär medieljud först när spelaren själv slår på det. På iOS kan vanligt
  // Web Audio annars tystas av ringsignalsreglaget trots att kontexten körs.
  chooseSound(volym, mute) {
    const on = !mute && volym > 0;
    this.waitForSound = false;
    if (!this.tyst && navigator.audioSession) {
      try { navigator.audioSession.type = on ? 'playback' : 'auto'; } catch {}
    }
    this.setVolym(volym, mute);
    this.unlock();
  }

  confirmSound(id) {
    if (this.ac.state === 'running') this.play(id, false);
    else this.ac.resume().then(() => {
      this.started();
      if (!this.paused && !this.mute) this.play(id, false);
    }).catch(() => {});
  }

  setPaused(paused) {
    this.paused = paused;
    if (paused) this.ac.suspend().catch(() => {});
    else this.unlock();
  }

  // Ett pointerdown kan komma före webbläsarens användaraktivering. Försök
  // igen på touchend och efter avbrott, även om ljudet startats tidigare.
  unlock() {
    if (!this.ac || this.paused || this.ac.state === 'closed') return;
    if (this.ac.state !== 'running') {
      this.ac.resume().then(() => this.started()).catch(() => {});
    } else this.started();
  }

  started() {
    if (this.unlocked || this.ac.state !== 'running') return;
    this.unlocked = true;
    const pending = this.pending;
    this.pending = [];
    for (const [id, loop] of pending) this.play(id, loop);
  }

  play(id, loop) {
    if (!this.ac) return;
    if (!this.unlocked) {
      if (loop) this.pending.push([id, loop]);  // bakgrundsmusik startar när spelaren rör något
      return;
    }
    if (this.midis[id]) {
      this.stop(id);
      const p = new MidiPlayer(this.ac, this.master, this.midis[id], loop, this.project.sounds[id]?.midi);
      p.start();
      this.playing.set(id, [p]);
      return;
    }
    const buf = this.buffers[id];
    if (!buf) return;
    if (loop) this.stop(id);
    const src = this.ac.createBufferSource();
    src.buffer = buf;
    src.loop = !!loop;
    src.connect(this.master);
    src.start();
    const list = this.playing.get(id) || [];
    list.push(src);
    this.playing.set(id, list);
    src.onended = () => {
      const l = this.playing.get(id);
      if (l) this.playing.set(id, l.filter((x) => x !== src));
    };
  }

  stop(id) {
    this.pending = this.pending.filter(([n]) => n !== id);
    const l = this.playing.get(id);
    if (!l) return;
    for (const n of l) { try { n.stop(); } catch { /* redan stoppad */ } }
    this.playing.delete(id);
  }

  stopAll() { this.pending = []; for (const id of [...this.playing.keys()]) this.stop(id); }

  isPlaying(id) { const l = this.playing.get(id); return !!(l && l.length); }
}
