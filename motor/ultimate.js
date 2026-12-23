// Ultimate-lagret (PLAN_ULTIMATE.md etapp 6): paus, bonusräkning när en bana är klar och topplista.
// Laddas bara när varianten har "ultimate": true (main.js). Original- och komplett-varianterna rörs inte.
//
// Allt ligger utanför GML: lagret kopplar in sig på några få motorfunktioner (restart, loadRoom,
// requestRoom, ui.showMessage) och ritar egna rutor ovanpå canvasen medan game.modal står still.
//   Paus:        Esc / P / Enter (eller pausknappen på pekskärm). Spel och musik fryser.
//   Bonus:       rumsbyte till nästa rum i rumsordningen = banan klar -> COURSE CLEAR! över banan, fanfar,
//                sedan räknas tiden ner till poäng och mynten (nissarna) räknas.
//   Karta:       variantens "karta" (motor/karta.js) visas efter bonusräkningen, från paus och vid start med framsteg.
//   Topplista:   10 bästa per spel i localStorage (<saveKey>topplista), efter GAME OVER och vunnet spel.
// För test i dold panel (ingen requestAnimationFrame): window.__spel.ultimate.tick(ms) och .draw().
import { drawText, FONT_W } from './font.js';
import { Karta } from './karta.js?v=karta2';

// Alla texter som lagret visar, på ett ställe (översätts i ett svep; pixelfonten har Å, Ä och Ö).
const TEXT = {
  // bana klar (bonusräkningen)
  klar_goombas: 'BANAN KLAR!',
  klar_tomtenissar: 'BANAN KLAR!',
  klar_std: 'BANAN KLAR!',
  tid: 'TID',
  mynt: 'MYNT',
  drakmynt: 'GOOMBAMYNT',
  avFem: '/5',         // "3/5"
  nissar: 'NISSAR',
  poang: 'POÄNG',
  ganger: 'X',            // "123 X 10"
  // paus
  pausad: 'PAUS',
  pausVal: ['FORTSÄTT', 'BÖRJA OM BANAN', 'TILL TITELN'],
  pausKarta: 'TILL KARTAN',
  pausKnapp: 'Paus',     // skärmläsarnamn på pekskärmens pausknapp
  // slut och topplista
  vann: 'DU VANN!',
  gameOver: 'GAME OVER',
  nyRekord: 'NYTT REKORD!',
  ok: 'OK',
  namnPek: 'TRYCK PÅ PILARNA, SEDAN OK',
  namnTangent: 'UPP/NER: BOKSTAV   VÄNSTER/HÖGER: FLYTTA   ENTER: OK',
  topplista: 'TOPPLISTA',
  dinPoang: 'DIN POÄNG',
  fusk: 'FUSK, SPARAS INTE:',   // ?fusk=1: i stället för namnrutan
  vidarePek: 'TRYCK FÖR ATT FORTSÄTTA',
  vidareTangent: 'TRYCK PÅ EN KNAPP',
};

// Per spel: tidsgräns för tidsbonusen (s), poäng per sekund kvar och per mynt i banan.
// Rum som inte räknas som en klarad bana: menyrum (fran) och sidorum som ligger efter banan i ordningen (till).
// ikonMynt/ikonNisse: sprite som ritas framför raden. fanfar: ljud i ultimate/ljud/ (gor_fanfar.py).
const CFG = {
  goombas: { tid: 200, perSek: 10, perMynt: 50, ingenBonusFran: [], ingenBonusTill: ['Underground'], klar: TEXT.klar_goombas,
    fanfar: 'fanfar', ikonMynt: 'Coin', drakBonus: 5000, ikonDrak: 'spr_drakmynt' },
  tomtenissar: { tid: 60, perSek: 1, perMynt: 0, perNisse: 10, nissar: ['Röd tomtenisse', 'Grön tomtenisse', 'GTomte2', 'Vatte'],
    ingenBonusFran: ['Start'], ingenBonusTill: [], klar: TEXT.klar_tomtenissar, fanfar: 'tomte_fanfar', ikonNisse: 'Röd tomtenisse' },
};
const STD = { tid: 120, perSek: 5, perMynt: 50, ingenBonusFran: [], ingenBonusTill: [], klar: TEXT.klar_std, fanfar: 'fanfar' };
const BOKSTAVER = 'ABCDEFGHIJKLMNOPQRSTUVWXYZÅÄÖ0123456789.';
const LJUD = ['tick', 'paus', 'valj', 'ok', 'fanfar', 'tomte_fanfar'];
// Bonusräkningens tidslinje (s): fanfaren spelar medan rubriken faller in, sedan räknas raderna.
const FANFAR_S = 1.9, RAD_IN = 0.55, RAD_MELLAN = 0.12, EFTER_S = 1.6;
const touch = () => new URLSearchParams(location.search).get('pek') === '1'
  || (typeof matchMedia === 'function' && (matchMedia('(pointer: coarse)').matches || matchMedia('(hover: none)').matches));
const zeros = (n, d) => String(Math.max(0, Math.floor(n))).padStart(d, '0');

export function installUltimate({ game, project, canvas, audio, name }) {
  const u = new Ultimate(game, project, canvas, audio, name);
  window.__spel.ultimate = u;
  return u;
}

class Ultimate {
  constructor(game, project, canvas, audio, name) {
    Object.assign(this, { game, project, canvas, audio, name });
    this.ctx = canvas.getContext('2d');
    this.cfg = { ...STD, ...(CFG[name] || {}) };
    this.mode = null;       // null | 'paus' | 'bonus' | 'namn' | 'lista'
    this.slutTyp = null;    // 'gameover' | 'vann' – sätts av meddelandet, används vid omstart
    this.buf = {};
    this.loadSounds();
    if (project.variant?.karta) this.karta = new Karta(this, project.variant.karta, touch());
    this.pausRader = [0, 1, ...(this.karta ? ['karta'] : []), 2];
    this.hook();
    this.input();
    if (touch()) this.pausKnapp();
  }

  // ---------- ljud (egna WAV, spelas direkt via motorns AudioContext) ----------
  loadSounds() {
    for (const n of LJUD) {
      fetch(`ultimate/ljud/${n}.wav`).then((r) => r.arrayBuffer()).then((b) => this.audio.ac.decodeAudioData(b))
        .then((buf) => { this.buf[n] = buf; }).catch((e) => console.warn('[ultimate] ljudet saknas', n, e));
    }
  }
  play(n) {
    const a = this.audio;
    if (!a.ac || !a.unlocked || !this.buf[n]) return;
    const s = a.ac.createBufferSource(); s.buffer = this.buf[n]; s.connect(a.master); s.start();
  }
  playGame(n) {  // ett av spelets egna ljud, efter namn
    const s = this.project.sounds.find((x) => x && x.name === n);
    if (s) this.audio.play(s.id, false);
  }

  // ---------- krokar i motorn ----------
  hook() {
    const g = this.game, order = () => this.project.room_order;
    const roomName = (id) => this.project.rooms[id]?.name;
    const restart = g.restart.bind(g);
    g.restart = () => {
      if (this.slutTyp) {  // spelet tog slut: poängen sparas till topplistan, nästa omgång börjar på 0
        this.slut = { typ: this.slutTyp, poang: g.score };
        this.slutTyp = null;
        g.score = 0;
      }
      this.iRestart = true;
      try { restart(); } finally { this.iRestart = false; }
      this.nyBana();
      this.kartaSen = !new URLSearchParams(location.search).get('bana');
      if (this.slut && !g.modal) this.oppnaSlut();  // utan meddelanderuta (t.ex. sista rummet i Tomtenissar)
    };
    const loadRoom = this.laddaRum = g.loadRoom.bind(g);
    g.loadRoom = (id) => {
      const o = order(), fi = o.indexOf(g.roomId), ti = o.indexOf(id);
      // sidorum (variantens "sidorum": Underground, rörvarpets hemliga rum) räknas aldrig som en klarad bana
      const sido = this.project.variant?.sidorum || [];
      const klar = !this.iRestart && g.roomData && fi >= 0 && ti === fi + 1
        && !this.cfg.ingenBonusFran.includes(roomName(g.roomId)) && !this.cfg.ingenBonusTill.includes(roomName(id))
        && !sido.includes(roomName(g.roomId)) && !sido.includes(roomName(id));
      if (klar && this.mode !== 'bonus') {
        const rum = roomName(g.roomId);
        this.bonus(() => {
          if (this.karta?.redo && this.karta.nr(rum) >= 0) { this.karta.visa(rum, this.karta.klarad(rum)); return; }
          loadRoom(id); this.nyBana();
        });
        return;
      }
      loadRoom(id);
      // från ett menyrum (Tomtenissars GO!-skärm) börjar första banan här
      if (!this.iRestart && fi >= 0 && ti === fi + 1 && this.cfg.ingenBonusFran.includes(roomName(o[fi]))) this.nyBana();
    };
    // Tomtenissar: dörren i sista rummet ber om "nästa rum", som inte finns = spelet är vunnet.
    const requestRoom = g.requestRoom.bind(g);
    g.requestRoom = (id) => {
      const o = order();
      if (id === undefined && o.indexOf(g.roomId) === o.length - 1) {
        if (this.mode || g.modal) return;
        this.bonus(() => { this.slutTyp = 'vann'; g.restart(); });
        return;
      }
      requestRoom(id);
    };
    // GAME OVER och "completed" kommer som meddelanderuta följd av game_restart (samma händelse).
    const msg = g.ui.showMessage;
    g.ui.showMessage = (text) => {
      if (/game over/i.test(text)) this.slutTyp = 'gameover';
      else if (/complete|klar/i.test(text)) { this.slutTyp = 'vann'; this.karta?.klarad(roomName(g.roomId)); }   // svenska (2026-12-14): "Värld 1 klar! ..." (slutgranskningen 2026-12-15)
      return msg(text).then(() => { if (this.slut) setTimeout(() => this.oppnaSlut(), 0); });
    };
  }

  // Kartan vid spelstart och efter topplistan, om någon bana är klarad (annars börjar spelet i 1-1 som förut).
  kartaOmFramsteg() {
    if (!this.kartaSen || this.mode || this.slut) return;
    this.kartaSen = false;
    if (this.karta?.harFramsteg()) this.karta.visa();
  }
  laddaSparkod() {
    if (this.mode === 'paus') {
      clearTimeout(this.tyst);
      this.audio.setPaused(false);
      this.backaBanan();
    }
    this.karta.visa();
  }
  // Kartan startar en bana: allt från början (kontrollpunkt, minne, rörvarp), men poäng, mynt, liv och kraft följer med.
  startaBana(rum) {
    const g = this.game, id = this.project.rooms.find((r) => r && r.name === rum).id;
    this.close();
    this.audio.stopAll();
    this.glomBanan();
    this.laddaRum(id);
    this.nyBana();
    if (![...this.audio.playing.values()].some((l) => l.some((x) => x.loop)) && !this.audio.pending.some((p) => p[1])) this.audio.play(g.globals.banlat ?? this.project.sounds.find((x) => x && x.name === 'classicmusic').id, true);
    g.ui.render();
  }
  glomBanan() {
    const g = this.game, G = g.globals;
    if ('cp_room' in G) G.cp_room = -1;
    if ('drak_lev' in G) G.drak_lev = -999;  // drakmynten tillbaka (poängen för dem nollas också)
    if ('varp_lev' in G) { G.varp_lev = -999; G.varp_lage = 0; }  // rörvarpen går att ta igen
    if ('minne_lev' in G) G.minne_lev = -999;  // banans minne (kom_ihag i motor/game.js): mynt och block tillbaka
    g.frozenUntil = 0;
  }
  backaBanan() {  // poäng och mynt som när banan startade
    const g = this.game, b = this.bana;
    g.score = b.poang;
    if ('coins' in g.globals) g.globals.coins = b.mynt % 100;
    if ('mynt_100' in g.globals) g.globals.mynt_100 = Math.floor(b.mynt / 100);
  }

  // mynt totalt: räknaren går runt vid 100 (1UP, Hud step räknar varven i global.mynt_100)
  coins() { const G = this.game.globals; return (Number(G.coins) || 0) + 100 * (Number(G.mynt_100) || 0); }
  // Drakmynt tagna i banan som just spelas (objektet Drakmynt i goombas-ultimate.json), null = banan har inga.
  drakmynt() {
    const G = this.game.globals;
    if (!('drak_lev' in G) || !('nasta_bana' in G) || G.drak_lev !== G.nasta_bana || !G.drak_finns) return null;
    return Number(G.drak_n) || 0;
  }
  // Antal fiender (nissar) i rummet just nu; banans största antal = antal tagna när rummet är tömt.
  nissarNu() {
    const namn = this.cfg.nissar; if (!namn) return 0;
    const objs = this.project.objects;
    return this.game.instances.filter((i) => !i.deleted && namn.includes(objs[i.object_index]?.name)).length;
  }
  nyBana() {
    const g = this.game;
    this.bana = { rum: g.roomId, steg: g.stepCount, poang: g.score, mynt: this.coins(), nissar: this.nissarNu() };
  }

  // ---------- läge och ritning ----------
  open(mode, data = {}) {
    const g = this.game;
    if (!this.mode) {  // spara bilden bakom rutan (sista ritade bilden av spelet)
      this.bild = document.createElement('canvas');
      this.bild.width = this.canvas.width; this.bild.height = this.canvas.height;
      this.bild.getContext('2d').drawImage(this.canvas, 0, 0);
    }
    this.mode = mode; this.t = 0; this.d = data;
    g.modal = true;
    g.ui.layout?.(mode);
    g.keys.clear(); g.pressed.clear(); g.released.clear(); g.mouse.buttons.clear();
    if (!this.loop) {
      this.loop = true; let last = performance.now();
      const f = (now) => {
        if (!this.mode) { this.loop = false; return; }
        const dt = g.ui.elapsed(now, last); last = now;
        if (dt) this.tick(Math.min(100, dt));
        requestAnimationFrame(f);
      };
      requestAnimationFrame(f);
    }
    this.draw();
  }
  close() {
    const g = this.game;
    this.mode = null; this.d = null;
    g.keys.clear(); g.pressed.clear(); g.released.clear(); g.mouse.buttons.clear();
    g.modal = false;
    g.ui.layout?.(null);
  }

  tick(ms) {
    this.t += ms / 1000;
    if (this.bana && this.cfg.nissar && !this.mode) this.bana.nissar = Math.max(this.bana.nissar || 0, this.nissarNu());
    if (this.mode === 'bonus') this.bonusSteg(ms);
    if (this.mode === 'karta') this.karta.steg(ms / 1000);
    if (this.mode) this.draw();
  }

  draw() {
    const c = this.ctx, w = this.canvas.width, h = this.canvas.height;
    if (!this.mode) return;
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1;
    if (this.mode === 'karta') { this.s = this.game.ui.mobile || w >= 560 ? 2 : 1; this.karta.rita(c, w, h); c.restore(); return; }
    // svart först: canvasen är tom (genomskinlig) om spelet bytt storlek på den sedan senaste bilden
    c.fillStyle = '#000'; c.fillRect(0, 0, w, h);
    // bonusräkningen ritar banan live (står still medan game.modal), så HUD:ens poäng räknas upp med raderna
    if (this.mode === 'bonus' && this.game.ui && this.game.ui.render) this.game.ui.render();
    else if (this.bild) {
      const scale = Math.max(w / this.bild.width, h / this.bild.height);
      const bw = Math.round(this.bild.width * scale), bh = Math.round(this.bild.height * scale);
      c.drawImage(this.bild, Math.round((w - bw) / 2), Math.round((h - bh) / 2), bw, bh);
    }
    // bonusräkningen visar banan som den är (som i SMW); paus och topplista mörkar bakgrunden
    if (this.mode !== 'bonus') { c.fillStyle = 'rgba(0,0,0,0.55)'; c.fillRect(0, 0, w, h); }
    this.s = w >= 560 || this.game.ui.mobile ? 2 : 1;
    this[`rita_${this.mode}`](c, w, h);
    c.restore();
  }
  box(c, x, y, bw, bh) {
    c.globalAlpha = 0.85; c.fillStyle = '#000'; c.fillRect(x, y, bw, bh); c.globalAlpha = 1;
    c.fillStyle = '#fff'; c.fillRect(x, y, bw, 2); c.fillRect(x, y + bh - 2, bw, 2); c.fillRect(x, y, 2, bh); c.fillRect(x + bw - 2, y, 2, bh);
  }
  text(c, txt, x, y, s, align = 1, farg = '#fff') {
    c.fillStyle = '#000'; drawText(c, txt, x + s, y + s, s, align);
    c.fillStyle = farg; drawText(c, txt, x, y, s, align);
  }
  blink() { return Math.floor(this.t * 2.5) % 2 === 0; }

  // ---------- paus ----------
  paus(automatisk = false) {
    if (automatisk) clearTimeout(this.tyst);
    if (this.mode || this.game.modal) return;
    this.open('paus', { val: 0 });
    if (automatisk) return;  // ljudet stoppades direkt vid fokusförlust
    this.play('paus');
    // musiken fryser med hela ljudet; vänta in pausljudet först
    clearTimeout(this.tyst);
    this.tyst = setTimeout(() => { if (this.mode === 'paus' && this.audio.ac) this.audio.setPaused(true); }, 180);
  }
  pausVal(i) {
    clearTimeout(this.tyst);
    this.audio.setPaused(false);
    const g = this.game;
    if (i === 0) { this.close(); return; }
    if (i === 'karta') { const r = this.project.rooms[this.bana.rum].name; this.close(); this.backaBanan(); this.karta.visa(r); return; }
    if (i === 1) {  // banan från början: poäng och mynt som när banan startade, kontrollpunkten glöms
      const b = this.bana;
      this.close();
      this.backaBanan(); this.glomBanan();
      g.loadRoom(b.rum);
      this.bana = { ...b, steg: g.stepCount };
      g.ui.render();
      return;
    }
    // till titeln: med intro laddas sidan om (startskärm + film med titel), annars omstart av spelet
    this.close();
    if (this.project.intro && new URLSearchParams(location.search).get('intro') !== '0') { location.reload(); return; }
    g.score = 0; g.frozenUntil = 0; g.restart(); g.ui.render(); this.kartaOmFramsteg();
  }
  rita_paus(c, w, h) {
    const s = this.s, bw = 150 * s;
    const rad = this.game.ui.mobile ? Math.min(42, Math.floor((h - 40 * s - 24) / this.pausRader.length)) : 14 * s;
    const bh = 40 * s + rad * this.pausRader.length;
    const x = Math.round((w - bw) / 2), y = Math.round((h - bh) / 2);
    this.box(c, x, y, bw, bh);
    this.text(c, TEXT.pausad, w / 2, y + 10 * s, s * 2, 1, '#ffd800');
    this.hit = [];
    this.pausRader.forEach((val, i) => {
      const v = val === 'karta' ? TEXT.pausKarta : TEXT.pausVal[val];
      const yy = y + 34 * s + i * rad + Math.round((rad - 14 * s) / 2);
      const vald = i === this.d.val;
      this.text(c, (vald ? '> ' : '  ') + v, x + 18 * s, yy, s, 0, vald ? '#fff' : '#9aa');
      this.hit.push({ x, y: yy - Math.floor((rad - 7 * s) / 2), w: bw, h: rad, i, val });
    });
  }

  // ---------- bonusräkning (SMW-stil: banan syns, stor rubrik, fanfar, tiden räknas ner till poäng) ----------
  bonus(sedan) {
    const g = this.game, b = this.bana || { steg: g.stepCount, mynt: 0 };
    // Goombas Ultimate (2026-12-15): tiden stannar när målet nås; Mal_ror räknar stegen in i målröret i global.mal_tid
    const G = g.globals, malTid = Math.max(0, Number(G.mal_tid) || 0);
    if ('mal_tid' in G) G.mal_tid = 0;
    const sek = Math.floor(Math.max(0, g.stepCount - b.steg - malTid) / (g.roomData.speed || 30));
    const kvar = Math.max(0, this.cfg.tid - sek);
    const mynt = this.cfg.perMynt ? Math.max(0, this.coins() - b.mynt) : 0;
    // antal = det som räknas ner (sekunder, mynt, nissar), per = poäng för varje
    const rader = [{ namn: TEXT.tid, antal: kvar, per: this.cfg.perSek, ikon: 'klocka' }];
    if (this.cfg.perMynt) rader.push({ namn: TEXT.mynt, antal: mynt, per: this.cfg.perMynt, ikon: this.cfg.ikonMynt });
    // Drakmynt (SMW): raden visar tagna av fem, bonus bara för alla fem
    const dn = this.cfg.drakBonus ? this.drakmynt() : null;
    if (dn !== null) rader.push({ namn: TEXT.drakmynt, antal: dn >= 5 ? 1 : 0, per: this.cfg.drakBonus, visa: `${Math.min(5, dn)}${TEXT.avFem}`, ikon: this.cfg.ikonDrak });
    if (this.cfg.perNisse) {  // Tomtenissar: nissar tagna i rummet (alla måste tas för att dörren ska öppnas)
      const n = Math.max(0, (b.nissar || 0) - this.nissarNu());
      rader.unshift({ namn: TEXT.nissar, antal: n, per: this.cfg.perNisse, ikon: this.cfg.ikonNisse });
    }
    for (const r of rader) { r.kvar = r.antal; r.tot = r.antal * r.per; r.n = 0; }
    // Musiken och målljudet tystnar, fanfaren tar över. Slingorna startas igen efteråt om nästa rum inte gör det.
    const a = this.audio, slingor = [];
    for (const [id, l] of a.playing || []) if (l.some((x) => x.loop)) slingor.push(id);
    if (a.stopAll) a.stopAll();
    this.open('bonus', { rader, rad: 0, acc: 0, klarT: -1, sedan, tickN: 0, slingor, poang0: g.score });
    this.play(this.cfg.fanfar);
  }
  bonusSteg(ms) {
    const d = this.d;
    if (this.t < FANFAR_S) return;  // fanfaren först, som i SMW
    if (d.rad < d.rader.length) {
      const r = d.rader[d.rad];
      if (this.t < d.radStart) return;
      // en rad tar högst ~1,3 s: snabba tick, flera enheter per tick när det är mycket kvar
      const steg = Math.max(1, Math.ceil(r.antal / 40));
      d.acc += ms;
      while (d.acc >= 33 && r.kvar > 0) {
        d.acc -= 33;
        const k = Math.min(steg, r.kvar);
        r.kvar -= k; r.n += k * r.per; this.game.score += k * r.per;
        if (d.tickN++ % 2 === 0) this.play('tick');
      }
      if (r.kvar <= 0) { d.rad++; d.acc = 0; d.radStart = this.t + 0.3; }
      return;
    }
    if (d.klarT < 0) { d.klarT = this.t; this.play('ok'); }
    if (this.t - d.klarT > EFTER_S) this.bonusKlar();
  }
  bonusHoppa() {  // knapp/tryck: först läggs resten till direkt, nästa tryck går vidare
    const d = this.d;
    if (d.klarT >= 0) return this.bonusKlar();
    for (const r of d.rader) { this.game.score += r.kvar * r.per; r.n = r.tot; r.kvar = 0; }
    d.rad = d.rader.length;
    if (this.t < FANFAR_S) this.t = FANFAR_S;  // rubrik och rader på plats direkt
    d.klarT = this.t; this.play('ok');
  }
  bonusKlar() {
    const { sedan, slingor } = this.d;
    this.close();
    sedan();
    const a = this.audio;
    if (a.isPlaying && !slingor.some((id) => a.isPlaying(id)) && ![...(a.playing || []).values()].some((l) => l.some((x) => x.loop))) {
      for (const id of slingor) a.play(id, true);
    }
    if (!this.mode && !this.game.modal) this.game.ui.render();
  }
  // Text med svart kant runt om (läsbar mot himmel och berg utan mörk ruta).
  kantText(c, txt, x, y, s, align = 1, farg = '#fff', k = s) {
    c.fillStyle = '#000';
    for (const [dx, dy] of [[-k, 0], [k, 0], [0, -k], [0, k], [-k, -k], [k, -k], [-k, k], [k, k], [k, 2 * k], [0, 2 * k]]) drawText(c, txt, x + dx, y + dy, s, align);
    c.fillStyle = farg; drawText(c, txt, x, y, s, align);
  }
  // Stor blockig rubrik i SMW-stil: pixelfonten i stor skala, gul-orange toning, svart kant och skugga,
  // bokstäverna faller in en i taget och studsar.
  rubrik(c, txt, cx, y, px, t) {
    const tecken = [...txt], bw = FONT_W * px, w = tecken.length * bw - px, x0 = Math.round(cx - w / 2);
    const k = Math.max(2, Math.round(px / 3));
    const ton = c.createLinearGradient(0, y, 0, y + 7 * px);
    ton.addColorStop(0, '#fffbd0'); ton.addColorStop(0.3, '#ffe640'); ton.addColorStop(0.62, '#ffb000'); ton.addColorStop(1, '#f06000');
    tecken.forEach((ch, i) => {
      const lt = t - i * 0.045;
      if (lt < 0 || ch === ' ') return;
      const p = Math.min(1, lt / 0.28);
      let dy = -(1 - p) * (1 - p) * (y + 8 * px);                          // fall uppifrån
      if (lt > 0.28 && lt < 0.46) dy = -Math.sin(((lt - 0.28) / 0.18) * Math.PI) * px * 1.2;  // liten studs
      const x = x0 + i * bw, yy = Math.round(y + dy);
      c.fillStyle = 'rgba(0,0,0,0.45)'; drawText(c, ch, x + 2 * k, yy + 2 * k, px);  // skugga
      c.fillStyle = '#000';
      for (const [dx, ddy] of [[-k, 0], [k, 0], [0, -k], [0, k], [-k, -k], [k, -k], [-k, k], [k, k]]) drawText(c, ch, x + dx, yy + ddy, px);
      c.save(); c.translate(0, yy - y); c.fillStyle = ton; drawText(c, ch, x, y, px); c.restore();
      c.fillStyle = 'rgba(255,255,255,0.85)';  // glans: översta pixelraden ljusare
      c.save(); c.beginPath(); c.rect(x, yy, bw, Math.max(1, Math.round(px / 3))); c.clip(); drawText(c, ch, x, yy, px); c.restore();
    });
  }
  ikon(c, namn, x, y, s) {  // x, y = mitten
    if (namn === 'klocka') {  // liten pixelklocka
      const p = s, r = [[2, 6], [1, 7], [0, 8], [0, 8], [0, 8], [0, 8], [0, 8], [1, 7], [2, 6]];
      c.fillStyle = '#000';
      r.forEach(([a, b], i) => c.fillRect(x + (a - 4.5) * p - p, y + (i - 4.5) * p - p, (b - a + 3) * p, 3 * p));
      c.fillStyle = '#fff';
      r.forEach(([a, b], i) => c.fillRect(x + (a - 4.5) * p, y + (i - 4.5) * p, (b - a + 1) * p, p));
      c.fillStyle = '#000'; c.fillRect(x - 0.5 * p, y - 3.5 * p, p, 4 * p); c.fillRect(x - 0.5 * p, y - 0.5 * p, 3 * p, p);
      return;
    }
    const id = this.project.sprites.findIndex((sp) => sp && sp.name === namn);
    const sp = this.project.sprites[id];
    if (!sp || !sp.images || !sp.images.length) return;
    const img = sp.images[0], sk = Math.min(1, (13 * s) / Math.max(img.width, img.height));
    c.drawImage(img, Math.round(x - (img.width * sk) / 2), Math.round(y - (img.height * sk) / 2), img.width * sk, img.height * sk);
  }
  rita_bonus(c, w, h) {
    const s = this.s, d = this.d, t = this.t;
    const tecken = [...this.cfg.klar].length;
    const px = Math.max(3, Math.min(9, Math.floor((w * 0.86) / (tecken * FONT_W))));
    const ty = Math.round(h * 0.2);
    this.rubrik(c, this.cfg.klar, w / 2, ty, px, t);
    // raderna glider in från sidan medan fanfaren spelar
    const ts = s === 2 ? 3 : 2, rad = 15 * ts, y0 = ty + 7 * px + 22 * s;
    const xl = Math.round(w / 2 - 118 * s), xr = Math.round(w / 2 + 118 * s), xm = Math.round(w / 2 + 38 * s);
    d.rader.forEach((r, i) => {
      const tin = RAD_IN + i * RAD_MELLAN, p = Math.min(1, Math.max(0, (t - tin) / 0.25));
      if (p <= 0) return;
      const dx = Math.round((1 - p) * (1 - p) * -w * 0.6), yy = y0 + i * rad;
      const aktiv = i === d.rad && t >= FANFAR_S && r.kvar > 0;
      this.ikon(c, r.ikon, xl + dx + 7 * s, yy + 3.5 * ts, s);
      this.kantText(c, r.namn, xl + dx + 18 * s, yy, ts, 0, '#fff');
      this.kantText(c, r.visa ?? `${r.kvar} ${TEXT.ganger} ${r.per}`, xm + dx, yy, ts, 2, aktiv || (r.visa && r.antal) ? '#ffe640' : '#fff');
      this.kantText(c, String(r.n), xr + dx, yy, ts, 2, '#fff');
    });
    // poängen räknas upp under raderna
    const pt = RAD_IN + d.rader.length * RAD_MELLAN + 0.1, p = Math.min(1, Math.max(0, (t - pt) / 0.25));
    if (p > 0) {
      const yy = y0 + d.rader.length * rad + 10 * s, dx = Math.round((1 - p) * (1 - p) * w * 0.6);
      c.fillStyle = '#000'; c.fillRect(xl + dx - s, yy - 9 * s - s, xr - xl + 2 * s, 3 * s);
      c.fillStyle = '#fff'; c.fillRect(xl + dx, yy - 9 * s, xr - xl, s);
      const klar = d.klarT >= 0, glimt = klar && Math.floor((t - d.klarT) * 8) % 2 === 0;
      this.kantText(c, TEXT.poang, xl + dx, yy, ts, 0, '#ffe640');
      this.kantText(c, zeros(this.game.score, 6), xr + dx, yy, ts, 2, glimt ? '#fff' : '#ffe640');
    }
  }

  // ---------- topplista ----------
  key(k) { return (this.project.saveKey || `cg:${this.name}:ultimate:`) + k; }
  lista() {
    try { const l = JSON.parse(localStorage.getItem(this.key('topplista')) || '[]'); return Array.isArray(l) ? l : []; } catch { return []; }
  }
  kvalar(p) { const l = this.lista(); return p > 0 && (l.length < 10 || p > l[l.length - 1].poang); }
  oppnaSlut() {
    if (!this.slut || this.mode) return;
    const { typ, poang } = this.slut;
    this.slut = null;
    // ?fusk=1 (motor/fusk.js): poängen sparas aldrig, listan visas med FUSK i stället för namnrutan
    if (this.game.fusk) { this.open('lista', { typ, poang, ny: -1, fusk: true }); return; }
    if (this.kvalar(poang)) {
      const sist = (localStorage.getItem(this.key('senaste_namn')) || 'AAA').padEnd(3, 'A').slice(0, 3);
      this.open('namn', { typ, poang, namn: [...sist].map((ch) => Math.max(0, BOKSTAVER.indexOf(ch))), pos: 0 });
    } else this.open('lista', { typ, poang, ny: -1 });
  }
  sparaNamn() {
    const d = this.d, namn = d.namn.map((i) => BOKSTAVER[i]).join('');
    const l = this.lista();
    const post = { namn, poang: d.poang, klar: d.typ === 'vann', datum: new Date().toISOString().slice(0, 10) };
    l.push(post);
    l.sort((a, b) => b.poang - a.poang);
    const top = l.slice(0, 10);
    try {
      localStorage.setItem(this.key('topplista'), JSON.stringify(top));
      localStorage.setItem(this.key('senaste_namn'), namn);
    } catch (e) { console.warn('[ultimate] kunde inte spara topplistan', e); }
    this.play('ok');
    this.open('lista', { typ: d.typ, poang: d.poang, ny: top.indexOf(post) });
  }
  bokstav(dir) { const d = this.d; d.namn[d.pos] = (d.namn[d.pos] + dir + BOKSTAVER.length) % BOKSTAVER.length; this.play('valj'); }
  rita_namn(c, w, h) {
    const s = this.s, d = this.d;
    this.text(c, d.typ === 'vann' ? TEXT.vann : TEXT.gameOver, w / 2, h * 0.1, s * 3, 1, d.typ === 'vann' ? '#ffd800' : '#fff');
    this.text(c, TEXT.nyRekord, w / 2, h * 0.1 + 34 * s, s, 1, '#ffd800');
    this.text(c, zeros(d.poang, 6), w / 2, h * 0.1 + 48 * s, s * 2, 1);
    const ls = 3 * s, cw = 26 * s, cy = Math.round(h * 0.5), x0 = Math.round(w / 2 - cw * 1.5);
    this.hit = [];
    for (let i = 0; i < 3; i++) {
      const x = x0 + i * cw, vald = i === d.pos;
      // pil upp och ner (trianglar av pixelrader), bokstaven i mitten, streck under vald bokstav
      const pil = (py, upp) => {
        c.fillStyle = vald ? '#ffd800' : '#778';
        for (let r = 0; r < 5; r++) {
          const bredd = (upp ? r : 4 - r) * 2 + 1;
          c.fillRect(Math.round(x + cw / 2 - (bredd * s) / 2), py + r * s, bredd * s, s);
        }
      };
      pil(cy - 11 * s, true);
      pil(cy + 28 * s, false);
      if (vald) { c.fillStyle = '#ffd800'; c.fillRect(x + 4 * s, cy + 23 * s, cw - 8 * s, s); }
      this.text(c, BOKSTAVER[d.namn[i]], x + cw / 2, cy, ls, 1, vald ? '#ffd800' : '#fff');
      this.hit.push({ x, y: cy - 24 * s, w: cw, h: 22 * s, upp: i });
      this.hit.push({ x, y: cy - 2 * s, w: cw, h: 27 * s, pos: i });
      this.hit.push({ x, y: cy + 25 * s, w: cw, h: 22 * s, ner: i });
    }
    const ok = { x: w / 2 - 30 * s, y: cy + 52 * s, w: 60 * s, h: 18 * s, ok: true };
    this.box(c, ok.x, ok.y, ok.w, ok.h);
    this.text(c, TEXT.ok, w / 2, ok.y + 5 * s, s, 1, '#ffd800');
    this.hit.push(ok);
    c.fillStyle = '#9aa';
    if (touch()) drawText(c, TEXT.namnPek, w / 2, h - 16 * s, s, 1);
    else drawText(c, TEXT.namnTangent, w / 2, h - 12 * s, 1, 1);
  }
  rita_lista(c, w, h) {
    const s = this.s, d = this.d, l = this.lista();
    const titel = d.typ === 'vann' ? TEXT.vann : d.typ === 'gameover' ? TEXT.gameOver : '';
    let y = h * 0.06;
    if (titel) { this.text(c, titel, w / 2, y, s * 2, 1, d.typ === 'vann' ? '#ffd800' : '#fff'); y += 24 * s; }
    this.text(c, TEXT.topplista, w / 2, y, s, 1, '#ffd800');
    y += 16 * s;
    const rad = Math.min(14 * s, (h - y - 40 * s) / 10);
    const xr = w / 2 - 70 * s, xn = w / 2 - 44 * s, xp = w / 2 + 70 * s;
    for (let i = 0; i < 10; i++) {
      const p = l[i], ny = i === d.ny;
      const farg = ny ? (this.blink() ? '#ffd800' : '#fff') : '#fff';
      this.text(c, `${i + 1}.`, xr + FONT_W * 2 * s, y + i * rad, s, 2, '#9aa');
      if (p) {
        this.text(c, p.namn + (p.klar ? ' *' : ''), xn, y + i * rad, s, 0, farg);
        this.text(c, zeros(p.poang, 6), xp, y + i * rad, s, 2, farg);
      } else this.text(c, '---', xn, y + i * rad, s, 0, '#556');
    }
    if (d.fusk) this.text(c, `${TEXT.fusk} ${zeros(d.poang, 6)}`, w / 2, y + 10 * rad + 4 * s, s, 1, '#ff5050');
    else if (d.ny < 0 && d.poang !== undefined) this.text(c, `${TEXT.dinPoang} ${zeros(d.poang, 6)}`, w / 2, y + 10 * rad + 4 * s, s, 1, '#9aa');
    if (this.t > 0.8 && this.blink()) this.text(c, touch() ? TEXT.vidarePek : TEXT.vidareTangent, w / 2, h - 18 * s, s, 1);
  }

  // ---------- inmatning ----------
  pausKnapp() {
    const b = document.createElement('button');
    b.id = 'paus';
    b.textContent = 'II'; b.setAttribute('aria-label', TEXT.pausKnapp);
    b.style.cssText = 'position:fixed;top:max(8px,env(safe-area-inset-top,0px));right:max(10px,env(safe-area-inset-right,0px));z-index:5;'
      + 'width:44px;height:44px;border-radius:50%;border:2px solid rgba(255,255,255,.55);background:rgba(20,30,50,.45);color:#fff;'
      + 'font:700 16px/1 -apple-system,system-ui,sans-serif;touch-action:none;-webkit-tap-highlight-color:transparent;';
    b.addEventListener('pointerdown', (e) => { e.preventDefault(); e.stopPropagation(); this.audio.unlock(); if (this.mode === 'paus') this.pausVal(0); else this.paus(); });
    document.body.appendChild(b);
    this.knapp = b;
  }

  input() {
    // Fångstfas på window: körs före motorns och filmens lyssnare, som då inte ser tangenten.
    addEventListener('keydown', (e) => {
      if (!this.mode) {
        if (this.game.modal || e.repeat) return;  // meddelanderuta eller film: inte vår
        if (e.key === 'Escape' || e.key === 'Enter' || e.key === 'p' || e.key === 'P') {
          e.preventDefault(); e.stopImmediatePropagation(); this.audio.unlock(); this.paus();
        }
        return;
      }
      e.preventDefault(); e.stopImmediatePropagation();
      if (e.repeat && this.mode !== 'namn' && !(this.mode === 'karta' && e.key.startsWith('Arrow'))) return;
      this.tangent(e.key);
    }, true);
    addEventListener('keyup', (e) => { if (this.mode) e.stopImmediatePropagation(); }, true);
    addEventListener('pointerdown', (e) => {
      if (!this.mode || e.target === this.knapp || e.target.closest?.('#ljud, #topp, #sparruta')) return;
      e.preventDefault(); e.stopImmediatePropagation();
      const pk = this.mode === 'karta' && e.target.closest?.('#pek button');  // styrknapparna på pekskärm
      if (pk) { this.tangent({ 37: 'ArrowLeft', 38: ' ', 39: 'ArrowRight', 40: 'ArrowDown', 32: ' ' }[pk.dataset.k]); return; }
      const r = this.canvas.getBoundingClientRect();
      const x = (e.clientX - r.left) * (this.canvas.width / r.width), y = (e.clientY - r.top) * (this.canvas.height / r.height);
      this.tryck(x, y);
    }, true);
  }

  tangent(k) {
    const m = this.mode, d = this.d;
    if (m === 'paus') {
      if (k === 'Escape' || k === 'p' || k === 'P') return this.pausVal(0);
      if (k === 'ArrowUp') { d.val = (d.val + this.pausRader.length - 1) % this.pausRader.length; this.play('valj'); }
      if (k === 'ArrowDown') { d.val = (d.val + 1) % this.pausRader.length; this.play('valj'); }
      if (k === 'Enter' || k === ' ') this.pausVal(this.pausRader[d.val]);
    } else if (m === 'karta') {
      this.karta.tangent(k); return;
    } else if (m === 'bonus') {
      this.bonusHoppa();
    } else if (m === 'namn') {
      if (k === 'ArrowUp') this.bokstav(1);
      else if (k === 'ArrowDown') this.bokstav(-1);
      else if (k === 'ArrowLeft' || k === 'Backspace') { d.pos = Math.max(0, d.pos - 1); this.play('valj'); }
      else if (k === 'ArrowRight') { d.pos = Math.min(2, d.pos + 1); this.play('valj'); }
      else if (k === 'Enter' || k === ' ') { if (d.pos < 2) { d.pos++; this.play('valj'); } else this.sparaNamn(); }
      else if (k.length === 1 && BOKSTAVER.includes(k.toUpperCase())) {
        d.namn[d.pos] = BOKSTAVER.indexOf(k.toUpperCase()); this.play('valj');
        if (d.pos < 2) d.pos++;
      }
    } else if (m === 'lista') {
      if (this.t > 0.8) { this.close(); this.kartaOmFramsteg(); }
    }
    this.draw();
  }

  tryck(x, y) {
    const m = this.mode, d = this.d;
    const h = (this.hit || []).find((r) => x >= r.x && x < r.x + r.w && y >= r.y && y < r.y + r.h);
    if (m === 'paus') { if (h) { d.val = h.i; this.pausVal(h.val); } }
    else if (m === 'karta') this.karta.tryck(x, y);
    else if (m === 'bonus') this.bonusHoppa();
    else if (m === 'namn') {
      if (!h) return;
      if (h.ok) return this.sparaNamn();
      if (h.upp !== undefined) { d.pos = h.upp; this.bokstav(1); }
      else if (h.ner !== undefined) { d.pos = h.ner; this.bokstav(-1); }
      else if (h.pos !== undefined) { d.pos = h.pos; this.play('valj'); }
    } else if (m === 'lista') { if (this.t > 0.8) { this.close(); this.kartaOmFramsteg(); } }
    if (this.mode) this.draw();
  }
}
