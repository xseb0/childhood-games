// Film: filmiska scener (intro, mellanscener, slutscen) med spelets egen grafik.
// Ett manus (JSON) är en lista med steg som körs i tur och ordning. Ett steg med "samtidigt": true
// startas och lämnas att gå i bakgrunden medan nästa steg börjar.
//
// Alla andra tangenter (pilar, mellanslag, bokstäver, Cmd/Shift, Cmd+Shift+3/4/5 osv.) gör inget
// under filmen, så skärmbilder går att ta. På pekskärm finns en liten knapp "SKIP >>" i övre
// högra hörnet; tryck någon annanstans gör inget. Titeln efteråt startar på valfri knapp/tryck
// (utom modifierare).
// Filmen visas i bioformat: svarta band upptill och nertill, textrutan ligger i nedre bandet och
// en etikett ("INTRO") i övre. Världen flyttas upp så att marken syns ovanför nedre bandet.
//
// Manusfält (alla valfria; all synlig text ligger i manuset så att den kan översättas):
//   vy: [b, h], start_text, band (bandens höjd, standard 56; 0 = inga band), band_flytt (hur långt
//   världen flyttas upp, standard = band), etikett ("INTRO"),
//   hoppa_text ("ESC / ENTER: SKIP", tangentbord), hoppa_knapp ("SKIP >>", knappen på pekskärm),
//   start_tangent ("PRESS ANY KEY"), start_touch ("TAP TO START")
//
// Figurernas y är den synliga fotlinjen: tomma genomskinliga rader längst ner i spriten räknas bort
// (Goomba_stay har 5 sådana rader, därför svävade Goombas i första introt).
//
// Steg (ett verb per steg, tider i sekunder, koordinater i rummet):
//   { rum: "Bana1", dolj: ["Toad", ...], kamera_x, kamera_y, zoom }  byt bakgrundsrum (instanser ritas stilla)
//   { kamera: { x, y, zoom, tid } }                              åk med kameran (x/y = vyns vänstra övre hörn; zoom 2 = dubbelt så stort)
//   { skaka: tid, styrka }                                       skaka bilden
//   { figur: "id", sprite: "namn" | ["namn", ...], x, y, anim, djup, klipp_y }  (x = vänsterkant, y = fotlinje)
//   { anteckning: "..." }                                       ignoreras (t.ex. scen som väntar på grafik)
//   Manus-fält "vaxter": objektnamn som tuggar och åker upp och ner bakom rören (standard ["Växt"]).
//   { flytta: "id", till: "annat id", dx, y, tid, hopp } landar på en annan figur (förutser dess patrull).
//   Manus-fält "fallande": objektnamn vars instanser faller i filmen (standard ["snöflingor"]).
//   { byt: "id", sprite, anim, klipp_y, klipp_x }                byt bild (klipp_y/klipp_x: null tar bort klippningen;
//                                                                 klipp_x = figuren syns bara till höger om x, för sidorör)
//   { flytta: "id", x, y, tid, hopp }                            gå/glid dit (hopp = båghöjd)
//   { patrull: "id", fran, till, fart, h, v }                    gå fram och tillbaka (h/v = sprite höger/vänster)
//   { stoppa: "id" | ["id", ...] | "*" }                         avsluta patrull eller rörelse
//   { platta: "id" }                                             trampad: tryckt mot fötterna, tonar bort
//   { vand: "id" }                                               vänd upp och ner och fall ur bild
//   { darra: "id" | ["id", ...] | "*", tid }                     skaka figuren/figurerna ("*" = alla)
//   { folj: "id", efter: "id2" | null, dx, dy }                  följ med en annan figur (x/y = dess x/y + dx/dy)
//   { ta_bort: "id" | ["id", ...] | "*" }
//   { bubbla: "id", text, tid }                                  pratbubbla över en figur
//   { text: "..." | null, tid }                                  textruta nertill (null = göm)
//   { ljud: "namn" }, { musik: "namn" | null }
//   { vanta: tid }
//   { svart: tid } / { ljus: tid }                               tona till svart / tillbaka
//   { titel: "GOOMBAS ADVENTURE", under: "ULTIMATE", ljud }      titeln faller in och väntar på knapp
//
// Tillagt 2026-12-15 (introts scener 3, 3b, B och D):
//   { studsa: "Coin_block", x, y, hojd: 4, tid: 0.2, sprite }   ett föremål i rummet (bakgrunden, objektnamn + rumsläge)
//                                                                studsar upp och ner som ett ?-block som slås underifrån;
//                                                                sprite (valfri) byter dess bild, t.ex. "Dud_block"
//   { poang: "100", x, y } / { poang, vid: "id", dx, dy }        poängsiffra som i spelet (objektet Poang): vit text med
//                                                                skugga i HUD-typsnittet, stiger och tonar bort (x = mitten)
//   { skylt: "id", text, x, y, hojd, djup, klipp_y }             skylt på stolpe med text i HUD-typsnittet, ritad (ingen
//                                                                sprite). x = stolpens mitt, y = marken, hojd = stolpen
//                                                                under tavlan. Är en figur: flytta, klipp_y, ta_bort fungerar
//   { blinka: "id", tid }                                        figuren blinkar (som när Mario växer eller tar en stjärna)
//   mobilfokus: bildens mitt (x) eller id för en figur att följa. mobilpan: sekunder till nytt utsnitt.
//   bubbla/skylt: text kan delas i rader med "\n" eller "#"
import { drawRoom } from './render.js?v=mob1';
import { drawText, FONT_W, lines as textRader } from './font.js';

const STEG = 1 / 30;
const touch = () => typeof matchMedia === 'function' && matchMedia('(pointer: coarse)').matches;

// Tangenter som aldrig räknas som "tryck": modifierare, kortkommandon (skärmbild m.m.), F-tangenter
// och mediaknappar. Delas av startskärmen, filmen och titeln.
const IGNORERA = new Set(['Meta', 'Control', 'Alt', 'AltGraph', 'Shift', 'CapsLock', 'Tab', 'Fn', 'FnLock', 'OS',
  'Super', 'Hyper', 'ContextMenu', 'PrintScreen', 'NumLock', 'ScrollLock', 'Unidentified', 'Dead', 'Process']);
export function avsiktligTangent(e) {
  if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return false;
  if (IGNORERA.has(e.key)) return false;
  if (/^F\d{1,2}$/.test(e.key)) return false;
  if (/^(Audio|Media|Browser|Launch|Brightness|Volume|Mic|Power|Eject)/.test(e.key)) return false;
  return true;
}
// synliga texter med engelska standardvärden (översätts i manuset)
const TEXT = { etikett: 'INTRO', hoppa_text: 'ESC / ENTER: HOPPA ÖVER', hoppa_knapp: 'HOPPA ÖVER >>',
  start_tangent: 'TRYCK PÅ EN KNAPP', start_touch: 'TRYCK FÖR ATT BÖRJA' };
const txt = (m, k) => (m && typeof m[k] === 'string' ? m[k] : TEXT[k]);
const startText = (m) => (touch() ? txt(m, 'start_touch') : txt(m, 'start_tangent'));

// Spritens synliga ram (alla bilder sammanslagna): tomma rader nertill räknas bort från fotlinjen.
const RAM = new WeakMap();
function ram(spr) {
  if (RAM.has(spr)) return RAM.get(spr);
  let top = spr.height, bot = -1;
  try {
    const c = document.createElement('canvas'); c.width = spr.width; c.height = spr.height;
    const x = c.getContext('2d', { willReadFrequently: true });
    for (const im of spr.images) {
      if (!im) continue;
      x.clearRect(0, 0, c.width, c.height); x.drawImage(im, 0, 0);
      const d = x.getImageData(0, 0, c.width, c.height).data;
      for (let y = 0; y < c.height; y++) for (let X = 0; X < c.width; X++) if (d[(y * c.width + X) * 4 + 3] > 0) { if (y < top) top = y; if (y > bot) bot = y; }
    }
  } catch { /* utan canvas (t.ex. i node): använd hela bilden */ }
  const r = bot < 0 ? { top: 0, bot: spr.height - 1 } : { top, bot };
  RAM.set(spr, r);
  return r;
}

export class Film {
  constructor({ project, ctx, audio, resize, mobile, elapsed, sparkod }) {
    this.sparkod = sparkod;
    this.elapsed = elapsed;
    this.mobile = mobile;
    this.p = project; this.ctx = ctx; this.audio = audio; this.resize = resize;
  }

  sprite(n) {
    if (typeof n === 'number') return n;
    const s = this.p.sprites.find((x) => x && x.name === n);
    if (!s) throw new Error(`Filmen: spriten ${n} finns inte`);
    return s.id;
  }
  sound(n) {
    const s = this.p.sounds.find((x) => x && x.name === n);
    if (!s) { console.warn('Filmen: ljudet saknas', n); return -1; }
    return s.id;
  }

  // Spela upp ett manus. Löser sig när filmen är slut (eller överhoppad och titeln bekräftad).
  play(manus) {
    this.m = manus;
    const [w, h] = manus.vy || [640, 480];
    this.w = w; this.h = h; this.resize(w, h);
    this.fig = new Map(); this.bg = []; this.tasks = []; this.i = 0;
    this.cam = { x: 0, y: 0, z: 1, sx: 0, sy: 0, shake: 0, kraft: 0 };
    this.text = null; this.fade = 0; this.fadeTo = 0; this.fadeSpeed = 0;
    this.titel = null; this.klar = false; this.t = 0; this.hoppat = false;
    this.band = manus.band ?? 56; this.bandK = this.band > 0 ? 1 : 0;   // bandK: 1 = band ute, 0 = indragna
    this.poang = [];
    this.tips = 0; this.knapp = null;   // tips: hur länge texten om att hoppa över lyser starkt
    return new Promise((resolve) => {
      this.resolve = resolve;
      this.onKey = (e) => {
        if (e.type === 'keydown') {
          if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight', ' '].includes(e.key)) e.preventDefault();
          if (e.repeat || !avsiktligTangent(e)) return;
          this.audio.unlock();
          if (this.titel) { this.press('tangent'); return; }          // titeln: valfri knapp
          if (e.key === 'Escape' || e.key === 'Enter') { e.preventDefault(); this.skip(); return; }
          this.tips = 2.5;   // annan knapp: gör inget, men visa tydligt hur man hoppar över
        } else if (e.type === 'pointerdown') {
          if (e.button > 0) return;
          this.audio.unlock();
          if (this.titel) { this.press('tryck'); return; }
          // under filmen: bara knappen i hörnet (pekskärm) hoppar över
          const k = this.knapp, cv = this.ctx.canvas, r = cv.getBoundingClientRect();
          if (!k || !r.width) return;
          const x = (e.clientX - r.left) * cv.width / r.width, y = (e.clientY - r.top) * cv.height / r.height;
          const m = 20;   // generös träffyta för fingrar (canvasen är ofta nerskalad på mobil)
          if (x >= k.x - m && x <= k.x + k.w + m && y >= k.y - m && y <= k.y + k.h + m) { e.preventDefault(); this.skip(); }
        }
      };
      this.lyss = [[window, 'keydown'], [this.ctx.canvas, 'pointerdown']];
      for (const [el, ev] of this.lyss) el.addEventListener(ev, this.onKey);
      let last = performance.now(), acc = 0;
      const tick = (now) => {
        if (this.klar) return;
        const dt = this.elapsed(now, last); last = now;
        if (!dt) { requestAnimationFrame(tick); return; }
        acc += Math.min(250, dt);
        while (acc >= STEG * 1000) { this.step(); acc -= STEG * 1000; if (this.klar) return; }
        this.draw();
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    });
  }

  // Knapp/tryck på titeln startar spelet. Under filmen: Esc/Enter eller knappen i hörnet (se onKey).
  press() { if (this.titel && this.titel.t > 0.6) this.end(); }
  // äldre namn: ett anrop hoppar direkt (används inte av knapparna längre)
  input() { if (this.titel) { if (this.titel.t > 0.6) this.end(); } else this.skip(); }

  skip() {
    if (this.hoppat) return;
    this.hoppat = true; this.knapp = null;
    const ti = this.m.steg.findIndex((s) => s.titel !== undefined);
    if (ti < 0) { this.end(); return; }
    this.tasks = []; this.text = null; this.fig.clear(); this.poang = []; this.fade = 0; this.fadeTo = 0; this.bandK = 0;
    // sätt upp senaste rum före titeln så att bakgrunden stämmer
    for (let k = ti - 1; k >= 0; k--) if (this.m.steg[k].rum) { this.setRoom(this.m.steg[k]); break; }
    this.i = ti;
  }

  end() {
    if (this.klar) return;
    this.klar = true;
    this.sparkod?.visa(null);
    for (const [el, ev] of this.lyss) el.removeEventListener(ev, this.onKey);
    if (this.musik >= 0) this.audio.stop && this.audio.stop(this.musik);
    this.resolve();
  }

  setRoom(s) {
    const r = this.p.rooms.find((x) => x && x.name === s.rum);
    if (!r) throw new Error(`Filmen: rummet ${s.rum} finns inte`);
    const hidden = [...(s.dolj || []), ...(this.mobile ? s.mobildolj || [] : [])];
    const dolj = new Set(hidden.map((n) => this.p.objects.find((o) => o && o.name === n)?.id));
    this.room = r.tiles ? r : { ...r, tiles: [] };
    this.terrain = this.mobile?.ground(this.ctx, r);
    this.focus = s.mobilfokus ?? (s.kamera_x || 0) + this.w / (2 * (s.zoom || 1));
    this.pan = null;
    this.bg = r.instances.filter((ri) => !dolj.has(ri.object)).map((ri) => {
      const o = this.p.objects[ri.object];
      const b = { obj: o.name, y0: ri.y, sprite_index: o.sprite, image_index: 0, x: ri.x, y: ri.y, depth: o.depth, visible: o.visible && o.sprite >= 0, image_alpha: 1 };
      // fallande föremål (snöflingor) rör sig som i spelet: 5 px per spelsteg snett nedåt, börjar om upptill
      if ((this.m.vaxter || ['Växt']).includes(o.name)) { b.depth = 1; b.vaxt = { y0: ri.y, t: Math.random() * 4.4 }; }
      if ((this.m.fallande || ['snöflingor']).includes(o.name)) { const k = Math.floor(Math.random() * 3); b.fall = { vx: [-3.54, 0, 3.54][k], vy: [3.54, 5, 3.54][k] }; }
      return b;
    });
    this.cam.x = s.kamera_x || 0; this.cam.y = s.kamera_y || 0; this.cam.z = s.zoom || 1; this.clampCam();
  }
  clampCam() {
    if (!this.room) return;
    const vw = this.w / this.cam.z, vh = this.h / this.cam.z;
    this.cam.x = Math.max(0, Math.min(this.room.width - vw, this.cam.x));
    this.cam.y = Math.max(0, Math.min(this.room.height - vh, this.cam.y));
  }

  newFig(s) {
    const frames = (Array.isArray(s.sprite) ? s.sprite : [s.sprite]).map((n) => this.sprite(n));
    const f = { frames, fi: 0, anim: s.anim ?? 0, x: s.x, y: s.y, sx: 1, sy: 1, rot: 0, a: 1, djup: s.djup || 0,
      klipp: s.klipp_y, klippx: s.klipp_x, dx: 0, dy: 0, beh: null };
    this.fig.set(s.figur, f);
  }
  img(f) {
    const n = f.frames.length;
    // en figur kan ha flera sprites (bildrutor) eller en sprite med flera bilder
    if (n > 1) return { spr: this.p.sprites[f.frames[Math.floor(f.fi) % n]], k: 0 };
    return { spr: this.p.sprites[f.frames[0]], k: Math.floor(f.fi) };
  }

  // ---------- steg ----------
  start(s) {
    const F = (id) => { const f = this.fig.get(id); if (!f) throw new Error(`Filmen: figuren ${id} finns inte`); return f; };
    // flera figurer: "id", ["id", ...] eller "*" (alla)
    const FLERA = (v) => (v === '*' ? [...this.fig.keys()] : Array.isArray(v) ? v : [v]);
    if (s.anteckning !== undefined && Object.keys(s).length === 1) return null;
    if (s.rum) { this.setRoom(s); return null; }
    if (this.mobile && s.mobilfokus !== undefined) {
      this.pan = { from: this.focus, to: s.mobilfokus, time: s.mobilpan, t: 0 };
    }
    if (s.figur) { this.newFig(s); return null; }
    if (s.byt) { const f = F(s.byt); f.frames = (Array.isArray(s.sprite) ? s.sprite : [s.sprite]).map((n) => this.sprite(n)); f.fi = 0; if (s.anim !== undefined) f.anim = s.anim; if ('klipp_y' in s) f.klipp = s.klipp_y ?? undefined; if ('klipp_x' in s) f.klippx = s.klipp_x ?? undefined; return null; }
    if (s.ta_bort) { for (const id of FLERA(s.ta_bort)) this.fig.delete(id); return null; }
    if (s.studsa) {   // föremål i rummet studsar (?-block som slås underifrån), valfritt ny bild
      const b = this.bg.find((q) => q.obj === s.studsa && q.x === s.x && q.y === s.y);
      if (!b) { console.warn('Filmen: inget föremål', s.studsa, 'vid', s.x, s.y); return null; }
      if (s.sprite) { b.sprite_index = this.sprite(s.sprite); b.image_index = 0; }
      const h = s.hojd ?? 4, tid = s.tid ?? 0.2; let t = 0;
      return { upd: (dt) => { t += dt; const u = Math.min(1, t / tid); b.y = b.y0 - Math.round(h * Math.sin(Math.PI * u)); return u >= 1; } };
    }
    if (s.poang !== undefined) {
      let x = s.x, y = s.y;
      if (s.vid) {   // över en figur: mitten, strax ovanför huvudet
        const f = F(s.vid), { spr } = this.img(f), r = spr ? ram(spr) : { top: 0, bot: -1 };
        x = Math.round(f.x + f.dx + (spr ? spr.width / 2 : 0)) + (s.dx || 0); y = Math.round(f.y - (r.bot - r.top + 1)) - 8 + (s.dy || 0);
      }
      this.poang.push({ txt: String(s.poang), x, y, vy: -2, t: 32 });
      return null;
    }
    if (s.skylt) {
      this.fig.set(s.skylt, { frames: [], fi: 0, anim: 0, x: s.x, y: s.y, sx: 1, sy: 1, rot: 0, a: 1, djup: s.djup || 0,
        klipp: s.klipp_y, klippx: undefined, dx: 0, dy: 0, beh: null, skylt: { text: String(s.text || ''), hojd: s.hojd ?? 20 } });
      return null;
    }
    if (s.blinka) {
      const f = F(s.blinka), tid = s.tid ?? 1; let t = 0;
      return { upd: (dt) => { t += dt; f.dold = t < tid && Math.floor(t * 15) % 2 === 1; return t >= tid; } };
    }
    // verb med extra fält (text, ljud) först, så att fälten inte tolkas som egna steg
    if (s.titel !== undefined) {
      this.sparkod?.visa(() => this.end());
      this.titel = { txt: s.titel, under: s.under || '', y: -80, vy: 0, t: 0, studs: 0 };
      this.knapp = null;
      if (s.ljud) { const id = this.sound(s.ljud); if (id >= 0) this.audio.play(id, false); }
      return { upd: () => false };  // väntar på knapp (input)
    }
    if (s.bubbla) {
      const f = F(s.bubbla); f.bubbla = s.text; const tid = s.tid ?? 1.2; let t = 0;
      return { upd: (dt) => { t += dt; if (t >= tid) { f.bubbla = null; return true; } return false; } };
    }
    if (s.ljud) { const id = this.sound(s.ljud); if (id >= 0) this.audio.play(id, false); return null; }
    if (s.musik !== undefined) {
      if (this.musik >= 0 && this.audio.stop) this.audio.stop(this.musik);
      this.musik = s.musik ? this.sound(s.musik) : -1;
      if (this.musik >= 0) this.audio.play(this.musik, true);
      return null;
    }
    if (s.stoppa) { for (const id of FLERA(s.stoppa)) F(id).beh = null; return null; }
    if (s.folj) { const f = F(s.folj); f.folj = s.efter ? { id: s.efter, dx: s.dx || 0, dy: s.dy || 0 } : null; return null; }
    if (s.text !== undefined) {
      if (s.text === null) { this.text = null; return null; }
      this.text = { full: this.wrap(s.text), n: 0 };
      const vänta = s.tid ?? 2.5;
      return { upd: () => { this.text.n += 1.2; return this.text.n >= this.text.full.length; }, sedan: vänta };
    }
    if (s.vanta !== undefined) { let t = 0; return { upd: (dt) => (t += dt) >= s.vanta }; }
    if (s.svart !== undefined || s.ljus !== undefined) {
      const tid = s.svart ?? s.ljus; const mål = s.svart !== undefined ? 1 : 0; const fr = this.fade; let t = 0;
      return { upd: (dt) => { t += dt; this.fade = tid ? fr + (mål - fr) * Math.min(1, t / tid) : mål; return t >= tid; } };
    }
    if (s.kamera) {
      const k = s.kamera, x0 = this.cam.x, y0 = this.cam.y, x1 = k.x ?? x0, y1 = k.y ?? y0, z0 = this.cam.z, z1 = k.zoom ?? z0, tid = k.tid || 0; let t = 0;
      return { upd: (dt) => { t += dt; const u = tid ? ease(Math.min(1, t / tid)) : 1; this.cam.x = x0 + (x1 - x0) * u; this.cam.y = y0 + (y1 - y0) * u; this.cam.z = z0 + (z1 - z0) * u; this.clampCam(); return u >= 1; } };
    }
    if (s.skaka !== undefined) { this.cam.shake = s.skaka; this.cam.kraft = s.styrka || 3; return null; }
    if (s.flytta) {
      const f = F(s.flytta), x0 = f.x, y0 = f.y, tid = s.tid || 0.5, h = s.hopp || 0; let t = 0;
      let x1 = s.x ?? x0; const y1 = s.y ?? y0;
      if (s.till) {   // landa på en annan figur: siktar dit den hinner gå under hoppet (patrull)
        const m = F(s.till), b = m.beh; let mx = m.x;
        if (b && b.typ === 'patrull') mx = Math.max(Math.min(b.fran, b.till), Math.min(Math.max(b.fran, b.till), mx + b.dir * b.fart * tid / STEG));
        x1 = mx + (s.dx || 0);
      }
      f.beh = null;
      return { upd: (dt) => { t += dt; const u = Math.min(1, t / tid); f.x = x0 + (x1 - x0) * u; f.y = y0 + (y1 - y0) * u - h * 4 * u * (1 - u); return u >= 1; } };
    }
    if (s.patrull) {
      const f = F(s.patrull); const h = s.h !== undefined ? this.sprite(s.h) : f.frames[0]; const v = s.v !== undefined ? this.sprite(s.v) : h;
      f.beh = { typ: 'patrull', fran: s.fran, till: s.till, fart: s.fart || 1, dir: s.till >= f.x ? 1 : -1, h, v };
      return null;
    }
    if (s.platta) {
      const f = F(s.platta); f.beh = null; let t = 0; const id = s.platta;
      return { upd: (dt) => { t += dt; f.sy = Math.max(0.3, 1 - t * 6); f.sx = 1 + (1 - f.sy) * 0.35; if (t > 0.35) f.a = Math.max(0, 1 - (t - 0.35) * 3); if (t > 0.7) { this.fig.delete(id); return true; } return false; } };
    }
    if (s.vand) {
      const f = F(s.vand); f.beh = { typ: 'vand', vy: -6, vx: s.vx ?? 1.5 }; f.sy = -1; return null;
    }
    if (s.darra) {
      const fs = FLERA(s.darra).map(F); let t = 0; const tid = s.tid ?? 1;
      return { upd: (dt) => {
        t += dt;
        for (const f of fs) f.dx = t < tid ? (Math.random() < 0.5 ? -1 : 1) : 0;
        return t >= tid;
      } };
    }
    console.warn('Filmen: okänt steg', s);
    return null;
  }

  step() {
    const dt = STEG;
    this.t += dt;
    if (this.room) for (const b of this.bg) if (b.vaxt) {
      // som i spelet: uppe 1,6 s, sjunker 0,6 s, gömd 1,6 s, stiger 0,6 s (djup 1 = bakom röret)
      const v = b.vaxt; v.t = (v.t + dt) % 4.4; const t = v.t;
      const ned = t < 1.6 ? 0 : t < 2.2 ? (t - 1.6) / 0.6 : t < 3.8 ? 1 : 1 - (t - 3.8) / 0.6;
      b.y = v.y0 + Math.round(ned * 36); b.image_index += 0.25;
    }
    if (this.room) for (const b of this.bg) if (b.fall) {
      b.x += b.fall.vx; b.y += b.fall.vy;
      if (b.y > this.room.height) { b.y -= this.room.height + 16; }
      if (b.x < -16) b.x += this.room.width + 16; else if (b.x > this.room.width) b.x -= this.room.width + 16;
    }
    // starta steg tills ett blockerande steg är igång
    while (this.i < this.m.steg.length && !this.tasks.some((t) => t.block)) {
      const s = this.m.steg[this.i++];
      const task = this.start(s);
      if (task) { task.block = !s.samtidigt; this.tasks.push(task); }
    }
    for (const task of this.tasks.slice()) {
      if (task.efter !== undefined) { task.efter -= dt; if (task.efter <= 0) this.tasks.splice(this.tasks.indexOf(task), 1); continue; }
      if (task.upd(dt)) {
        if (task.sedan) task.efter = task.sedan;  // textrutan står kvar en stund
        else this.tasks.splice(this.tasks.indexOf(task), 1);
      }
    }
    // figurernas beteenden och animation
    for (const [id, f] of this.fig) {
      const n = f.frames.length > 1 ? f.frames.length : (this.p.sprites[f.frames[0]]?.images.length || 1);
      if (f.anim) f.fi = (f.fi + f.anim * dt) % n;
      const b = f.beh;
      if (b && b.typ === 'patrull') {
        f.x += b.dir * b.fart;
        if ((b.dir > 0 && f.x >= b.till) || (b.dir < 0 && f.x <= b.fran)) b.dir = -b.dir;
        f.frames = [b.dir > 0 ? b.h : b.v];
      } else if (b && b.typ === 'vand') {
        b.vy += 0.5; f.y += b.vy; f.x += b.vx;
        if (f.y > (this.room ? this.room.height : this.h) + 80) this.fig.delete(id);
      }
    }
    // figurer som följer en annan (t.ex. en säck på ryggen) flyttas sist, efter rörelserna
    for (const f of this.fig.values()) {
      if (!f.folj) continue;
      const g = this.fig.get(f.folj.id);
      if (g) { f.x = g.x + g.dx + f.folj.dx; f.y = g.y + f.folj.dy; }
    }
    // poängsiffror som i spelet (Poang): vspeed -2, friction 0.06, 32 steg, tonar de sista 8
    for (const q of this.poang) { q.y += q.vy; q.vy = Math.min(0, q.vy + 0.06); q.t--; }
    this.poang = this.poang.filter((q) => q.t > 0);
    if (this.tips > 0) this.tips -= dt;
    // Flytta kameran i samma takt som manuset, även när telefonen byter orientering.
    if (this.pan) {
      const p = this.pan, f = this.fig.get(p.to);
      if (f) {
        this.focus += (f.x + (this.img(f).spr?.width || 0) / 2 - this.focus) * 0.32;
      } else if (typeof p.to === 'number') {
        p.t += dt;
        const u = p.time ? Math.min(1, p.t / p.time) : 1;
        this.focus = p.from + (p.to - p.from) * ease(u);
        if (u === 1) this.pan = null;
      }
    }
    // banden dras in när titeln kommer
    if (this.titel && this.bandK > 0) this.bandK = Math.max(0, this.bandK - dt * 2);
    if (this.cam.shake > 0) { this.cam.shake -= dt; this.cam.sx = Math.round((Math.random() * 2 - 1) * this.cam.kraft); this.cam.sy = Math.round((Math.random() * 2 - 1) * this.cam.kraft); }
    else { this.cam.sx = 0; this.cam.sy = 0; }
    if (this.titel) {
      const T = this.titel; T.t += dt;
      const mål = this.h * 0.3;
      if (T.studs < 3) { T.vy += 1.2; T.y += T.vy; if (T.y >= mål) { T.y = mål; T.vy = -T.vy * 0.4; T.studs++; } }
    }
    if (this.i >= this.m.steg.length && !this.tasks.some((t) => t.block) && !this.titel) this.end();
  }

  wrap(s, width = this.w) {
    const max = Math.floor((width - 48) / (FONT_W * 2));
    const out = []; let line = '';
    for (const word of String(s).split(' ')) {
      if ((line + ' ' + word).trim().length > max) { out.push(line.trim()); line = word; } else line += ' ' + word;
    }
    out.push(line.trim());
    return out.join('\n');
  }

  // ---------- ritning ----------
  // bandens höjd just nu (nedre bandet växer om texten behöver fler rader)
  bandar() {
    const k = this.bandK, B = this.band;
    if (!B) return { top: 0, bot: 0 };
    const rader = this.text ? this.text.full.split('\n').length : 0;
    return { top: Math.round(B * k), bot: Math.round(Math.max(B, rader * 18 + 22) * k) };
  }

  draw() {
    const c = this.ctx;
    c.save();
    const {width: w, height: h} = c.canvas;
    c.fillStyle = '#000'; c.fillRect(0, 0, w, h);
    const z = this.cam.z;
    // världen flyttas upp så att marken syns ovanför nedre bandet
    const flytt = Math.round((this.m.band_flytt ?? this.band) * this.bandK);
    const view = { x: Math.round(this.cam.x * z) / z + this.cam.sx, y: Math.round(this.cam.y * z) / z + this.cam.sy, w: this.w / z, h: this.h / z };
    c.save();
    if (this.mobile && this.room) {
      // Två dukpixlar per spelpixel. Beskär kring scenens fokus i stället för att
      // trycka ihop hela datorbilden. Lämna plats för hopp och undertexter.
      const scale = 2;
      const center = this.focus;
      view.w = w / scale; view.h = h / scale;
      view.x = Math.round(Math.max(0, Math.min(this.room.width - view.w, center - view.w / 2))) + this.cam.sx;
      const foot = Math.max(151, view.h * (h > w ? 0.63 : 0.79));
      view.y = Math.round(this.terrain.floor - foot) + this.cam.sy;
      c.imageSmoothingEnabled = false;
      c.scale(scale, scale);
      this.mobile.extend(c, this.room.backgrounds, this.terrain, view);
      c.save(); c.beginPath(); c.rect(-view.x, -view.y, this.room.width, this.room.height); c.clip();
      drawRoom(c, this.p, this.room, this.bg, view, null);
      c.restore();
    } else {
      if (flytt) c.translate(0, -flytt);
      if (z !== 1) { c.scale(z, z); c.imageSmoothingEnabled = false; }
      if (this.room) drawRoom(c, this.p, this.room, this.bg, view, null);
    }
    c.save(); c.translate(-view.x, -view.y);
    const figs = [...this.fig.values()].sort((a, b) => b.djup - a.djup);
    for (const f of figs) this.drawFig(c, f);
    for (const q of this.poang) {
      c.globalAlpha = q.t < 8 ? q.t / 8 : 1;
      c.fillStyle = '#000'; drawText(c, q.txt, Math.round(q.x) + 1, Math.round(q.y) + 1, 1, 1);
      c.fillStyle = '#fff'; drawText(c, q.txt, Math.round(q.x), Math.round(q.y), 1, 1);
      c.globalAlpha = 1;
    }
    for (const f of figs) if (f.bubbla) this.drawBubble(c, f, view);
    c.restore();
    c.restore();
    if (this.fade > 0) { c.globalAlpha = this.fade; c.fillStyle = '#000'; c.fillRect(0, 0, w, h); c.globalAlpha = 1; }
    if (this.mobile) this.drawMobile(c, w, h);
    else if (this.band) this.drawBands(c); else if (this.text) this.drawTextBox(c);
    if (this.titel) this.drawTitle(c);
    c.restore();
  }

  drawMobile(c, w, h) {
    if (this.titel || this.hoppat) return;
    const label = txt(this.m, 'hoppa_knapp'), width = label.length * FONT_W * 2 + 28;
    const x = Math.round((w - width) / 2), y = h >= w ? this.mobile.tools + 4 : 12;
    this.knapp = { x, y, w: width, h: 40 };
    c.fillStyle = 'rgba(6,19,44,.78)'; c.fillRect(x, y, width, 40);
    c.fillStyle = '#fff'; drawText(c, label, w / 2, y + 13, 2, 1);
    if (!this.text) return;
    const lines = this.wrap(this.text.full.replaceAll('\n', ' '), w).split('\n');
    const tw = Math.max(...lines.map(l => l.length)) * FONT_W * 2 + 24;
    const th = lines.length * 20 + 14;
    const top = Math.round(h * (h >= w ? 0.79 : 0.90) - th / 2);
    c.fillStyle = 'rgba(6,19,44,.88)'; c.fillRect((w - tw) / 2, top, tw, th);
    c.fillStyle = '#fff';
    let n = Math.floor(this.text.n);
    lines.forEach((line, i) => {
      drawText(c, line.slice(0, Math.max(0, n)).toUpperCase(), (w - line.length * FONT_W * 2) / 2, top + 10 + i * 20, 2);
      n -= line.length + 1;
    });
  }

  drawFig(c, f) {
    if (f.dold) return;   // blinka
    if (f.skylt) { this.drawSkylt(c, f); return; }
    const { spr, k } = this.img(f);
    if (!spr || !spr.images.length) return;
    const im = spr.images[((k % spr.images.length) + spr.images.length) % spr.images.length];
    if (!im) return;
    c.save();
    if (f.klipp !== undefined) { c.beginPath(); c.rect(f.x - 200, f.klipp - 400, 400, 400); c.clip(); }
    if (f.klippx !== undefined) { c.beginPath(); c.rect(f.klippx, f.y - 400, 400, 800); c.clip(); }   // syns bara till höger om klipp_x (sidorör)
    c.globalAlpha = f.a;
    // figurens x är vänsterkant och y den synliga fotlinjen (tomma rader nertill räknas bort);
    // fötterna är fästpunkt för tryck, mitten för vändning upp och ner
    const fot = spr.height - 1 - ram(spr).bot;
    const px = Math.round(f.x + f.dx) + spr.width / 2;
    const py = Math.round(f.y) + fot - (f.sy < 0 ? spr.height / 2 : 0);
    c.translate(px, py); c.scale(f.sx, f.sy);
    c.drawImage(im, -spr.width / 2, f.sy < 0 ? -spr.height / 2 : -spr.height);
    c.restore();
  }

  // Skylt: stolpe och tavla i SMW-paletten (brunt/guld, svart kontur), text i HUD-typsnittet med skugga som Poang.
  drawSkylt(c, f) {
    const rader = textRader(f.skylt.text.toUpperCase());
    const tw = Math.max(...rader.map((r) => [...r].length)) * FONT_W - 1, th = rader.length * 9 - 2;
    const w = tw + 10, h = th + 9, cx = Math.round(f.x + f.dx), fot = Math.round(f.y);
    const x0 = cx - Math.floor(w / 2), y0 = fot - f.skylt.hojd - h;
    c.save();
    if (f.klipp !== undefined) { c.beginPath(); c.rect(cx - 200, f.klipp - 400, 400, 400); c.clip(); }
    c.globalAlpha = f.a;
    c.fillStyle = '#000'; c.fillRect(cx - 2, y0 + h - 1, 4, fot - (y0 + h) + 1);       // stolpe
    c.fillStyle = '#885818'; c.fillRect(cx - 1, y0 + h - 1, 2, fot - (y0 + h) + 1);
    c.fillStyle = '#000'; c.fillRect(x0, y0, w, h);                                 // tavla
    c.fillStyle = '#d8a038'; c.fillRect(x0 + 1, y0 + 1, w - 2, h - 2);
    c.fillStyle = '#885818'; c.fillRect(x0 + 2, y0 + 2, w - 3, h - 3);
    let y = y0 + 5;
    for (const r of rader) {
      c.fillStyle = '#000'; drawText(c, r, cx + 1, y + 1, 1, 1);
      c.fillStyle = '#fff'; drawText(c, r, cx, y, 1, 1);
      y += 9;
    }
    c.restore();
  }

  drawBubble(c, f, view) {
    const { spr } = this.img(f);
    const txt = String(f.bubbla).toUpperCase(), rader = textRader(txt);
    const s = this.mobile ? 1 : 2, w = Math.max(...rader.map((r) => [...r].length)) * FONT_W * s + 10, h = 7 * s + 10 + (rader.length - 1) * 9 * s;
    const hojd = spr ? ram(spr).bot - ram(spr).top + 1 : 0;
    const tip = Math.round(f.x + (spr ? spr.width / 2 : 0)), top = Math.round(f.y - hojd) - h - 10;
    if (this.mobile && (tip < view.x || tip > view.x + view.w)) return;
    const cx = this.mobile ? Math.round(Math.max(view.x + w/2 + 3, Math.min(view.x + view.w - w/2 - 3, tip))) : tip;
    const tail = Math.max(cx - w/2 + 4, Math.min(cx + w/2 - 4, tip));
    c.fillStyle = '#fff'; c.fillRect(cx - w / 2, top, w, h);
    c.fillRect(tail - 3, top + h, 6, 4); c.fillRect(tail - 1, top + h + 4, 2, 2);
    c.fillStyle = '#000';
    c.fillRect(cx - w / 2, top - 1, w, 1); c.fillRect(cx - w / 2, top + h, tail - cx + w / 2 - 3, 1); c.fillRect(tail + 3, top + h, cx - tail + w / 2 - 3, 1);
    c.fillRect(cx - w / 2 - 1, top, 1, h); c.fillRect(cx + w / 2, top, 1, h);
    drawText(c, txt, cx, top + 5, s, 1);
  }

  // Bioband: svart upptill och nertill. Övre: etikett och "håll för att hoppa över" med mätare.
  // Nedre: textrutan som undertext, centrerad (skrivs fram bokstav för bokstav).
  drawBands(c) {
    const { top, bot } = this.bandar();
    if (top <= 0 && bot <= 0) return;
    const w = this.w, h = this.h;
    c.fillStyle = '#000'; c.fillRect(0, 0, w, top); c.fillRect(0, h - bot, w, bot);
    if (this.titel || this.hoppat) return;
    const k = this.bandK;
    // etikett
    const ey = Math.round(top / 2 - 7);
    c.globalAlpha = 0.55 * k; c.fillStyle = '#fff';
    drawText(c, txt(this.m, 'etikett'), 18, ey, 2, 0);
    // hur man hoppar över. Tangentbord: svag text hela tiden, tydlig när man tryckt på en annan knapp.
    // Pekskärm: en liten knapp i hörnet (bara den hoppar över).
    if (touch()) {
      const kt = txt(this.m, 'hoppa_knapp'), tw = kt.length * FONT_W * 2 - 2;
      const k = { w: tw + 24, h: 34 }; k.x = w - 12 - k.w; k.y = Math.round(top / 2 - k.h / 2);
      this.knapp = k;
      c.globalAlpha = 0.85 * this.bandK;
      c.fillStyle = '#fff';
      c.fillRect(k.x, k.y, k.w, 2); c.fillRect(k.x, k.y + k.h - 2, k.w, 2); c.fillRect(k.x, k.y, 2, k.h); c.fillRect(k.x + k.w - 2, k.y, 2, k.h);
      drawText(c, kt, k.x + 12, k.y + 10, 2, 0);
    } else {
      const ht = txt(this.m, 'hoppa_text'), tw = ht.length * FONT_W * 2 - 2;
      c.globalAlpha = (0.4 + 0.6 * Math.min(1, this.tips / 0.5)) * k;
      drawText(c, ht, w - 18 - tw, ey, 2, 0);
    }
    c.globalAlpha = 1;
    // undertext
    if (this.text && bot > 0) {
      const s = 2, rader = this.text.full.split('\n'), n = Math.floor(this.text.n);
      const th = rader.length * 9 * s - 2 * s;
      let y = Math.round(h - bot + (bot - th) / 2), kvar = n;
      c.fillStyle = '#fff';
      for (const rad of rader) {
        const syns = rad.slice(0, Math.max(0, kvar)).toUpperCase();
        kvar -= rad.length + 1;   // + radbrytningen
        const x = Math.round(w / 2 - (rad.length * FONT_W * s - s) / 2);
        if (syns) drawText(c, syns, x, y, s, 0);
        y += 9 * s;
      }
    }
  }

  drawTextBox(c) {
    const s = 2, txt = this.text.full.slice(0, Math.floor(this.text.n)).toUpperCase();
    const rader = this.text.full.split('\n').length;
    const h = rader * 9 * s + 20, y = 12, x = 12, w = this.w - 24;
    c.globalAlpha = 0.78; c.fillStyle = '#000'; c.fillRect(x, y, w, h); c.globalAlpha = 1;
    c.fillStyle = '#fff'; c.fillRect(x, y, w, 2); c.fillRect(x, y + h - 2, w, 2); c.fillRect(x, y, 2, h); c.fillRect(x + w - 2, y, 2, h);
    drawText(c, txt, x + 14, y + 11, s, 0);
  }

  drawTitle(c) {
    const T = this.titel, {width: w, height: h} = c.canvas;
    const portrait = this.mobile && h >= w;
    const ty = Math.round(T.y * h / this.h * (portrait ? 0.8 : 1));
    const skugga = (txt, y, s, färg) => titleLine(c, txt, y, s, färg, this.mobile);
    const s1 = Math.min(5, Math.floor((w - (this.mobile ? 24 : 40)) / (T.txt.length * FONT_W)));
    skugga(T.txt, ty, s1, '#fff');
    if (T.under) skugga(T.under, ty + 9 * s1 + 6, 3, '#ffd800');
    if (T.studs >= 3 && (this.mobile || Math.floor(T.t * 2) % 2 === 0)) skugga(startText(this.m), Math.round(h * (portrait ? 0.77 : this.mobile ? 0.58 : 0.72)), this.mobile ? 3 : 2, '#fff');
  }
}

// Mörk kontur håller texten läsbar även över molnen i mobilvyn.
function titleLine(c, label, y, size, color, outline) {
  const x = c.canvas.width / 2;
  c.fillStyle = '#000';
  if (outline) {
    for (const [dx, dy] of [[-2,0],[2,0],[0,-2],[0,2]])
      drawText(c, label, x + dx, y + dy, size, 1);
  }
  drawText(c, label, x + size, y + size, size, 1);
  c.fillStyle = color; drawText(c, label, x, y, size, 1);
}

const ease = (u) => (u < 0.5 ? 2 * u * u : 1 - (-2 * u + 2) ** 2 / 2);

// Startskärm före filmen: webbläsare spelar inget ljud förrän man tryckt på något.
// Modifierare och kortkommandon räknas inte. Texterna tas från manuset (5:e argumentet, annars
// projektets intro) med engelska standardvärden.
export function waitForStart(ctx, w, h, text, manus, mobile, sparkod) {
  const m = manus || globalThis.__spel?.project?.intro || {};
  return new Promise((resolve) => {
    let on = true;
    const first = m.steg?.find(s => s.rum);
    const room = mobile?.game.project.rooms.find(r => r?.name === first?.rum);
    let drawn = false;
    const terrain = room && mobile.ground(ctx, room);
    const draw = (t) => {
      if (!on) return;
      if (room) {
        if (drawn && w === ctx.canvas.width && h === ctx.canvas.height) return requestAnimationFrame(draw);
        w = ctx.canvas.width; h = ctx.canvas.height; drawn = true;
        const view = { x: 0, y: terrain.floor - Math.round(h * 0.78), w, h };
        mobile.extend(ctx, room.backgrounds, terrain, view);
        const {tile} = terrain;
        if (tile) for (let x = 0; x < w; x += tile.width) ctx.drawImage(tile, x, terrain.floor - view.y);
        const [title, sub] = (text || '').split(' - ');
        const line = (label, y, size, color) => {
          const s = Math.min(size, Math.floor((w - 24) / (label.length * FONT_W)));
          titleLine(ctx, label, y, s, color, true);
        };
        const y = Math.round(h * 0.26);
        line(title, y, 5, '#fff');
        if (sub) line(sub, y + 50, 4, '#ffd800');
        line(startText(m), Math.round(h * 0.57), 3, '#fff');
      } else {
        ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
        ctx.fillStyle = '#fff';
        if (Math.floor(t / 500) % 2 === 0) drawText(ctx, startText(m), w / 2, h / 2 - 7, 3, 1);
        ctx.fillStyle = '#888'; drawText(ctx, text || '', w / 2, h / 2 + 30, 2, 1);
      }
      requestAnimationFrame(draw);
    };
    const go = (e) => {
      if (e?.type === 'keydown' && (e.repeat || !avsiktligTangent(e))) return;
      if (e?.type === 'pointerdown' && e.button > 0) return;
      on = false; removeEventListener('keydown', go); ctx.canvas.removeEventListener('pointerdown', go);
      sparkod?.visa(null);
      resolve(!!e);  // efter inläst kod går vi direkt till kartan
    };
    sparkod?.visa(() => go());
    addEventListener('keydown', go); ctx.canvas.addEventListener('pointerdown', go);
    requestAnimationFrame(draw);
  });
}
