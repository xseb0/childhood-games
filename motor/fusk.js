// Gäller alla spel och varianter; varianterna rörs inte.
//   Liv:        liven minskar aldrig (game.setLives släpper inte igenom en minskning). Döden spelas och man
//               börjar om vid kontrollpunkten som vanligt, men GAME OVER kommer aldrig.
//   Topplista:  Ultimate sparar inget i fuskläge (ultimate.js visar FUSK i stället för namnrutan).
//   GML:        global.fusk = 1 (sätts före varje rum), game.fusk = true.
//   Markör:     FUSK nere till höger.
//   Goombas:    ikon över varje block som innehåller något (det föremål blocket ger, ur blockets egen kod),
//               streckad ram runt osynliga block; pil och mål över varje rör man kan gå ner i, pil över rören
//               man kommer upp ur.
//   Tomtenissar: morötter syns genom granarna (ritas ovanpå med ram).
import { drawText } from './font.js';

// Kortnamn för föremålen (efter objektnamn). Föremål utan namn här får bara ikonen (t.ex. mynt).
const NAMN = { Shroom: '1UP', Fire_flower: 'ELD', Isblomma: 'IS', Hammardrakt: 'HAMMARE', Fjader: 'FJÄDER',
  Stjarna: 'STJÄRNA' };
// Sådant ett block skapar som inte är innehållet (tomt block, gnistor, tegelbitar).
const INTE_INNEHALL = new Set(['Dud_block', 'Coin_parkle', 'Brick_piece', 'Spira', 'Tegelbit', 'Poang']);
const rumNamn = (r) => (r?.name || '?').replace(/_/g, ' ').toUpperCase();

export function installFusk({ game, project, name }) {
  const f = new Fusk(game, project, name);
  window.__spel.fusk = f;
  return f;
}

class Fusk {
  constructor(game, project, name) {
    Object.assign(this, { game, project, name });
    game.fusk = true;
    // Liv: en minskning släpps aldrig igenom (då kommer heller aldrig "inga liv kvar" = GAME OVER).
    // Undantag: spelstarten (restart), där spelen sätter sina startliv (Ultimate: "lives = 3" efter originalets +4).
    const setLives = game.setLives.bind(game);
    game.setLives = (v) => setLives(!this.start && v < game.lives ? game.lives : v);
    const restart = game.restart.bind(game);
    game.restart = () => { this.start = true; try { restart(); } finally { this.start = false; } };
    // global.fusk = 1 före varje rum (restart tömmer globals, sedan loadRoom).
    const loadRoom = game.loadRoom.bind(game);
    game.loadRoom = (id) => { game.globals.fusk = 1; return loadRoom(id); };
    this.objNamn = (i) => project.objects[i.object_index]?.name;
    this.spriteId = (n) => project.sprites.findIndex((s) => s && s.name === n);
    this.innehall = this.lasBlock();
    this.rumsbyte = this.lasRumsbyten();
    // ?fusk=1&boss=1 startar vid den sista kontrollpunkten före grinden i 1-4 och 2-4.
    const q = new URLSearchParams(location.search);
    if (name === 'goombas' && q.get('boss') === '1' && ['W1_4', 'W2_4'].includes(q.get('bana'))) {
      const rum = project.rooms.find(r => r?.name === q.get('bana'));
      const avTyp = n => rum?.instances.filter(i => project.objects[i.object]?.name === n) || [];
      const grind = avTyp('Bossgrind')[0], spelare = avTyp('Goomba_go')[0];
      const cp = avTyp('Kontroll').filter(i => i.x < grind?.x).sort((a,b) => b.x - a.x)[0];
      if (spelare && cp) { spelare.x = cp.x + 20; spelare.y = cp.y + 38; }
    }
  }

  // Blockens innehåll ur deras förstörhändelse: Ultimates "s = instance_create(x, y, Spira); s.sprite_index = ...;
  // s.obj = ...;" eller originalets action_create_object(föremål).
  lasBlock() {
    const P = this.project, ut = {};
    for (const o of P.objects) {
      if (!o || !o.solid || !o.events?.destroy) continue;  // bara block (solida); ett vanligt mynt är inget block
      let sprite = -1, obj = null;
      for (const e of o.events.destroy) for (const a of e.actions) {
        const kod = [a.code || '', ...(a.args || [])].join('\n');
        const ms = kod.match(/\bs\.sprite_index\s*=\s*(\w+)/), mo = kod.match(/\bs\.obj\s*=\s*(\w+)/);
        if (ms && mo) {
          sprite = /^\d+$/.test(ms[1]) ? Number(ms[1]) : this.spriteId(ms[1]);
          obj = mo[1];
        } else if (a.function === 'action_create_object' && sprite < 0) {
          const t = P.objects[Number(a.args?.[0])];
          if (t && !INTE_INNEHALL.has(t.name) && t.sprite >= 0) { sprite = t.sprite; obj = t.name; }
        }
      }
      if (obj === 'Coin_fly' && this.spriteId('Coin') >= 0) sprite = this.spriteId('Coin');  // det flygande myntet är smalt; vanliga myntet syns bättre
      if (sprite >= 0 && P.sprites[sprite]) ut[o.name] = { sprite, obj, namn: NAMN[obj] || '' };
    }
    // Block-toad (Goombas Ultimate 2026-12-22): ett falskt ?-block, avslöjas som de andra blockens innehåll
    const falsk = P.objects.find((o) => o?.name === 'Block_gomd');
    if (falsk) ut.Block_gomd = { sprite: this.spriteId('ToadBlock'), obj: 'Block_toad', namn: 'BLOCK-TOAD' };
    return ut;
  }

  // Objekt som byter rum när spelaren rör dem eller står på dem och trycker ↓ (originalets Next_room_down/up,
  // kompletts "place_meeting(x, y, Next_room_down) ... room_goto(Underground)"): objekt-id -> rumsnamn.
  lasRumsbyten() {
    const P = this.project, ut = {};
    const rum = (n) => P.rooms.find((r) => r && r.name === n);
    for (const o of P.objects) {
      for (const list of Object.values(o?.events || {})) for (const e of list) for (const a of e.actions) {
        if (a.function === 'action_another_room' && o.events.collision?.includes(e)) ut[e.sub] = rumNamn(P.rooms[Number(a.args?.[0])]);
        const kod = [a.code || '', ...(a.args || [])].join('\n');
        for (const m of kod.matchAll(/place_meeting\(x,\s*y,\s*(\w+)\)[^}]*?room_goto\((\w+)\)/g)) {
          const id = P.objects.findIndex((x) => x && x.name === m[1]);
          if (id >= 0 && rum(m[2])) ut[id] = rumNamn(rum(m[2]));
        }
      }
    }
    return ut;
  }

  // Ritas av main.js efter rummet, i rummets koordinater (view = synlig del).
  draw(c, v) {
    this.v = v;
    c.save();
    c.setTransform(1, 0, 0, 1, 0, 0);
    c.translate(-v.x, -v.y);
    try {
      if (this.name === 'goombas') { this.block(c, v); this.ror(c, v); }
      if (this.name === 'tomtenissar') this.morotter(c, v);
    } catch (e) { this.game.warnOnce('fusk: ' + e.message); }
    c.restore();
    // markören, i skärmkoordinater
    c.save(); c.setTransform(1, 0, 0, 1, 0, 0);
    const s = v.w >= 560 ? 2 : 1;
    this.text(c, 'FUSK', v.w - 8 * s, v.h - 12 * s, s, 2, '#ff5050');
    c.restore();
  }

  syns(v, x, y, m = 64) { return x > v.x - m && x < v.x + v.w + m && y > v.y - m && y < v.y + v.h + m; }
  text(c, txt, x, y, s, align, farg) {
    c.fillStyle = '#000';
    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 1]]) drawText(c, txt, x + dx * s, y + dy * s, s, align);
    c.fillStyle = farg; drawText(c, txt, x, y, s, align);
  }
  ikon(c, spriteId, cx, cy, max, alfa) {
    const sp = this.project.sprites[spriteId], img = sp?.images?.[0];
    if (!img) return;
    const sk = Math.min(1, max / Math.max(img.width, img.height)), w = img.width * sk, h = img.height * sk;
    c.globalAlpha = alfa;
    c.drawImage(img, Math.round(cx - w / 2), Math.round(cy - h / 2), Math.round(w), Math.round(h));
    c.globalAlpha = 1;
  }

  // ---------- Goombas: block ----------
  block(c, v) {
    const t = this.game.stepCount;
    for (const i of this.game.instances) {
      if (i.deleted) continue;
      const inn = this.innehall[this.objNamn(i)];
      if (!inn) continue;
      const sp = this.project.sprites[i.sprite_index];
      const bx = i.x - (sp?.xorigin || 0), by = i.y - (sp?.yorigin || 0);
      const bw = sp?.width || 16, bh = sp?.height || 16;
      if (!this.syns(v, bx, by)) continue;
      const cx = bx + bw / 2, cy = by + bh / 2;
      if (!i.visible) {  // osynligt block: streckad gul ram där det sitter
        c.fillStyle = 'rgba(0,0,0,0.35)'; c.fillRect(bx, by, bw, bh);
        c.strokeStyle = '#000'; c.lineWidth = 1; c.strokeRect(bx - 0.5, by - 0.5, bw + 1, bh + 1);
        c.fillStyle = (Math.floor(t / 8) % 2) ? '#ffe640' : '#fff';
        for (let k = 0; k < bw; k += 4) { c.fillRect(bx + k, by, 2, 1); c.fillRect(bx + k, by + bh - 1, 2, 1); }
        for (let k = 0; k < bh; k += 4) { c.fillRect(bx, by + k, 1, 2); c.fillRect(bx + bw - 1, by + k, 1, 2); }
      } else {
        c.fillStyle = 'rgba(0,0,0,0.7)'; c.fillRect(bx + 2, by + 2, bw - 4, bh - 4);
      }
      this.ikon(c, inn.sprite, cx, cy, 12, i.visible ? 0.95 : 0.85);
      if (inn.namn) this.etikett(c, cx, by, [inn.namn], i.visible ? '#fff' : '#ffe640');
    }
  }

  // ---------- Goombas: rör ----------
  pil(c, cx, y, ner, farg) {  // pil 11 px bred, 12 px hög; y = överkant
    const g = this.game.stepCount, dy = Math.round(Math.sin(g / 6) * 2) * (ner ? 1 : -1);
    const rader = [];
    for (let r = 0; r < 6; r++) rader.push([3, 5]);                 // skaft
    for (let r = 0; r < 6; r++) rader.push([r, 11 - r]);            // spets
    if (!ner) rader.reverse();
    rader.forEach(([a, b], r) => {
      c.fillStyle = '#000'; c.fillRect(cx - 5.5 + a - 1, y + dy + r - 1, b - a + 2, 3);
    });
    rader.forEach(([a, b], r) => { c.fillStyle = farg; c.fillRect(cx - 5.5 + a, y + dy + r, b - a, 1); });
  }
  etikett(c, cx, y, rader, farg, under = false) {  // rader nerifrån och upp ovanför y (under: uppifrån och ner under y)
    const v = this.v;
    if (!under) y = this.ovanSkyltar(cx, y, rader);
    rader.forEach((txt, n) => {
      const hw = ([...txt].length * 6) / 2 + 3;  // texten hålls inom bilden
      const x = v ? Math.max(v.x + hw, Math.min(v.x + v.w - hw, cx)) : cx;
      this.text(c, txt, x, under ? y + 2 + n * 10 : y - 9 - n * 10, 1, 1, farg);
    });
  }
  // Provbanans skyltar (objektet Skylt, text i txt, storlek st): etiketten flyttas upp över en skylt den skulle täcka.
  ovanSkyltar(cx, y, rader) {
    if (!this.skyltar || this.skyltar.rum !== this.game.roomId || this.skyltar.steg !== this.game.stepCount) {
      const l = [];
      for (const i of this.game.instances) {
        if (i.deleted || this.objNamn(i) !== 'Skylt' || typeof i.vars?.txt !== 'string') continue;
        const st = Number(i.vars.st) || 1, hw = ([...i.vars.txt].length * 6 * st) / 2;
        l.push({ x0: i.x - hw - 2, x1: i.x + hw + 2, y0: i.y - 1, y1: i.y + 8 * st + 1 });
      }
      this.skyltar = { rum: this.game.roomId, steg: this.game.stepCount, l };
    }
    const bredd = Math.max(...rader.map((t) => [...t].length * 6)) / 2 + 2;
    for (let n = 0; n < 4; n++) {
      const top = y - 9 - (rader.length - 1) * 10 - 1, bot = y - 1;
      const k = this.skyltar.l.find((r) => cx + bredd > r.x0 && cx - bredd < r.x1 && bot > r.y0 && top < r.y1);
      if (!k) break;
      y = k.y0 + 1;  // etikettens nederkant strax ovanför skylten
    }
    return y;
  }
  ror(c, v) {
    const G = this.game.globals, rum = this.game.roomId, P = this.project;
    const arr = (n, k) => G[k === 0 ? n : `${n}[${k},0]`];
    const rader = [];
    for (let k = 0; k < (Number(G.varp_n) || 0); k++) {
      rader.push({ k, rum: arr('varp_rum', k), x: arr('varp_x', k), hem: arr('varp_hem', k), ut: arr('varp_ut', k), tagen: arr('varp_tagen', k) });
    }
    const varpX = new Set();
    for (const i of this.game.instances) {
      if (i.deleted) continue;
      const n = this.objNamn(i);
      if (n === 'Ror_varp') {
        const cx = i.x + 16;
        if (!this.syns(v, cx, i.y)) continue;
        const k = i.vars?.k ?? -1, r = rader[k];
        varpX.add(i.x);
        if (r) {
          const txt = [r.ut === r.x ? 'UT: SAMMA RÖR' : `UT X ${r.ut}`, `NER: ${rumNamn(P.rooms[r.hem])}`];
          const farg = r.tagen ? '#9aa' : '#ffe640';
          this.pil(c, cx, i.y - 16, true, farg);
          this.etikett(c, cx, i.y - 16, r.tagen ? ['TAGEN', ...txt] : txt, farg);
        } else {  // i ett hemligt rum: utgången tillbaka
          const txt = Number(G.varp_lage) === 5 ? [`UT X ${G.varp_ut_x} I ${rumNamn(P.rooms[G.varp_bana])}`, 'NER: TILLBAKA'] : ['NER: TILLBAKA'];
          this.pil(c, cx, i.y - 16, true, '#7cf');
          this.etikett(c, cx, i.y - 16, txt, '#7cf');
        }
      }
    }
    // rören man kommer upp ur (Rör_down på tabellens x i det här rummet)
    for (const r of rader) {
      if (r.rum !== rum || varpX.has(r.ut)) continue;
      const ror = this.game.instances.find((i) => !i.deleted && this.objNamn(i) === 'Rör_down' && i.x === r.ut);
      if (!ror || !this.syns(v, ror.x + 16, ror.y)) continue;
      this.pil(c, ror.x + 16, ror.y - 16, false, '#7f7');
      this.etikett(c, ror.x + 16, ror.y - 16, [`UPP HÄR FRÅN ${rumNamn(P.rooms[r.hem])}`], '#7f7');
    }
    // originalets rumsbyten (röret till Underground och tillbaka)
    for (const i of this.game.instances) {
      if (i.deleted || !(i.object_index in this.rumsbyte)) continue;
      const sp = P.sprites[i.sprite_index], w = sp?.width || 32;
      const cx = i.x + w / 2;
      if (!this.syns(v, cx, i.y)) continue;
      // står på ett rör (Bana1: röret till Underground)? Pilen över rörets topp, annars över objektet
      const txt = [`TILL ${this.rumsbyte[i.object_index]}`];
      if (/up$/i.test(this.objNamn(i))) {  // taket (Underground: röret upp till Bana1): pil upp under objektet
        const y = i.y + 2;
        this.pil(c, cx, y, false, '#ffe640');
        this.etikett(c, cx, y + 14, ['HOPPA UPP', ...txt], '#ffe640', true);
        continue;
      }
      const ror = this.game.instances.find((r) => !r.deleted && this.objNamn(r) === 'Rör_down' && Math.abs(r.x - i.x) < 8 && r.y >= i.y && r.y <= i.y + 48);
      const y = ror ? ror.y - 16 : i.y - 14;
      this.pil(c, cx, y, true, '#ffe640');
      this.etikett(c, cx, y, txt, '#ffe640');
    }
  }

  // ---------- Tomtenissar: morötter genom granarna ----------
  morotter(c, v) {
    const t = this.game.stepCount;
    for (const i of this.game.instances) {
      if (i.deleted || this.objNamn(i) !== 'Morot') continue;
      const sp = this.project.sprites[i.sprite_index], img = sp?.images?.[0];
      if (!img || !this.syns(v, i.x, i.y)) continue;
      const x = Math.round(i.x - sp.xorigin), y = Math.round(i.y - sp.yorigin);
      c.fillStyle = (Math.floor(t / 8) % 2) ? '#ffe640' : '#fff';
      const w = img.width, h = img.height;
      c.fillRect(x - 2, y - 2, w + 4, 1); c.fillRect(x - 2, y + h + 1, w + 4, 1);
      c.fillRect(x - 2, y - 2, 1, h + 4); c.fillRect(x + w + 1, y - 2, 1, h + 4);
      c.globalAlpha = 0.9; c.drawImage(img, x, y); c.globalAlpha = 1;
      this.text(c, '1UP', x + w / 2, y - 12, 1, 1, '#ffe640');
    }
  }
}
