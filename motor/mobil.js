// Goombas Ultimate. Spelregler, aktivering av fiender och projektiler använder
// fortfarande originalvyn. Bara ritning och pekkoordinater följer mobilkameran.
import { drawText } from './font.js';
import { drawSprite } from './render.js?v=mob1';

const clamp = (x, min, max) => Math.max(min, Math.min(max, x));

export class Mobil {
  constructor(game, fit) {
    this.game = game;
    const p = game.project;
    this.hud = p.objects.findIndex(o => o?.name === 'Hud');
    this.coin = p.sprites.findIndex(s => s?.name === 'Coin');
    this.dragon = p.sprites.findIndex(s => s?.name === 'spr_drakmynt');
    this.bosses = p.objects.filter(o => ['General_toad', 'Yoshi_boss', 'Wario_boss', 'Daisy_boss', 'Waluigi_boss', 'Luigi_boss'].includes(o?.name)).map(o => o.id);
    this.backdrop = document.createElement('canvas');
    this.backdrop.id = 'omgivning';
    this.backdrop.hidden = true;
    this.backdrop.setAttribute('aria-hidden', 'true');
    game.canvas.after(this.backdrop);
    this.zoom = document.getElementById('zoom');
    this.zoom.onclick = () => {
      this.overview = !this.overview;
      this.zoom.setAttribute('aria-label', this.overview ? 'Zooma in' : 'Visa hela spelvyn');
      this.zoom.classList.toggle('hel', this.overview);
      fit();
    };
  }

  fit(canvas, view, mode) {
    const body = document.body, portrait = innerHeight >= innerWidth;
    const play = !!this.game.roomData && !mode;
    const map = mode === 'karta';
    body.classList.toggle('karta', map);
    body.classList.toggle('spelar', play);
    body.classList.toggle('kontroller', play || map);
    // Mät efter CSS så att hemsvep, sensorö och verktygsfält får plats.
    const tools = document.getElementById('topp').offsetHeight;
    const top = play && portrait ? tools : 0;
    const controls = document.getElementById('pek').offsetHeight;
    const bottom = play && portrait ? controls : 0;
    const width = innerWidth, height = Math.max(1, innerHeight - top - bottom);
    const ratio = width / height;
    this.close = play && !this.overview;
    this.last = null;
    let w = view.w, h = view.h;
    let cw = width, ch = height;
    if (map) {
      // Två dukpixlar per kartpixel. Bredden avgör hur mycket av öarna som syns.
      w = 2 * Math.round(clamp(ratio * 222, 222, 660));
      h = 2 * Math.round(w / (2 * ratio));
    } else if (mode === 'film') {
      // Visa två skärmpixlar per spelpixel på vanliga telefoner, utan en extra omskalning.
      const short = Math.min(width, height), factor = clamp(short, 380, 450) / short;
      w = Math.round(width * factor); h = Math.round(height * factor);
    } else if (!play && mode !== 'bonus') {
      // Menyn får egna mått så knappraderna blir läsbara även i stående.
      w = mode === 'paus' ? Math.round(Math.max(350, ratio * 268))
        : Math.round(Math.max(440, ratio * 404));
      h = Math.round(w / ratio);
    } else if (this.close) {
      // På smala skärmar behövs framförhållning även när Goomba springer.
      const target = portrait ? clamp(width / 1.3, 304, 400) : clamp(ratio * 252, 510, 680);
      w = Math.round(Math.min(view.w, target));
      h = Math.min(view.h, Math.round(w / ratio));
      if (h === view.h) ch = Math.min(height, h * width / w);
    } else {
      const scale = Math.min(width / w, height / h);
      cw = w * scale; ch = h * scale;
    }
    this.h = h;
    const y = top + (height - ch) / 2;
    // I stående fortsätter spelduken ner bakom pekknapparna. Då kapas inga plattformar eller figurer mitt i bilden.
    const nere = play && portrait ? Math.max(0, Math.ceil((innerHeight - y - ch) * w / cw)) : 0;
    ch += nere * cw / w;
    if (canvas.width !== w || canvas.height !== h + nere) {
      canvas.width = w; canvas.height = h + nere;
      canvas.getContext('2d').imageSmoothingEnabled = false;
    }
    this.tools = Math.round(tools * h / height);
    this.game.ui.insets = { top: this.tools, bottom: Math.round(controls * h / height) };
    const back = this.backdrop;
    back.hidden = !(play && portrait && y > 0);
    if (!back.hidden) {
      back.width = w;
      this.top = Math.ceil(y * w / width);
      back.height = this.top;
      back.style.height = y + 'px';
      const c = back.getContext('2d');
      c.imageSmoothingEnabled = false;
      this.terrain = this.ground(c, this.game.roomData);
    }
    Object.assign(canvas.style, {
      width: cw + 'px', height: ch + 'px', left: (width - cw) / 2 + 'px',
      top: y + 'px',
    });
  }

  // Himlen ovanför spelduken, bakom verktygsknapparna.
  scenery(view) {
    const canvas = this.backdrop;
    if (canvas.hidden) return;
    const c = canvas.getContext('2d');
    this.extend(c, this.game.backgrounds, this.terrain,
      { x: view.x, y: view.y - this.top, w: canvas.width, h: canvas.height });
  }

  // Under banans underkant: jord där banan har mark, mörknande landskap där den har hål.
  // Jorden ritas framför föremålen, så att inget som ligger under marken syns.
  under(view) {
    const g = this.game, H = g.roomData.height;
    if (view.y + view.h <= H) return null;
    if (this.markRum !== g.roomData || this.markSteg > g.stepCount) this.markMat();
    const x = view.x, y = H, w = view.w, h = view.y + view.h - H;
    const tona = (c, farg, till) => {
      const t = c.createLinearGradient(0, y, 0, y + h);
      t.addColorStop(0, `rgba(${farg},0)`); t.addColorStop(1, `rgba(${farg},${till})`);
      c.fillStyle = t; c.fillRect(x, y, w, h);
    };
    return {
      djup: -7500,
      bak: (c) => {
        const layer = g.backgrounds.find(b => b.visible && !b.foreground), img = g.project.backgrounds[layer?.bg]?.img;
        if (!img) return;
        const rad = ((H - 1 - Math.round(layer.y)) % img.height + img.height) % img.height;
        const x0 = Math.round(layer.x);
        for (let q = x - (((x - x0) % img.width) + img.width) % img.width; q < x + w; q += img.width)
          c.drawImage(img, 0, rad, img.width, 1, q, y, img.width, h);
        tona(c, '6,8,16', .8);
        // stenpelare som står i hålen fortsätter också ner (ramens bitar: 8 = fri till vänster, 4 = fri till höger)
        for (const [a, z, bilder] of this.pelare) if (z > x && a < x + w)
          for (let q = a; q < z; q += 16) for (let r = H - 20; r < y + h; r += 16)
            c.drawImage(bilder[(q === a ? 8 : 0) + (q + 16 === z ? 4 : 0)], q, r);
      },
      fram: (c) => {
        if (!this.jord) return;
        c.save();
        c.beginPath(); c.rect(x, y, w, h); c.clip();
        const { img, rad, hojd, y0 } = this.jord, b = img.width;
        for (const [a, z] of this.mark) {
          if (z <= x || a >= x + w) continue;
          c.save(); c.beginPath(); c.rect(a, y, z - a, h); c.clip();
          for (let q = Math.floor(Math.max(a, x) / b) * b; q < Math.min(z, x + w); q += b)
            for (let r = y0; r < y + h; r += hojd) if (r + hojd > y) c.drawImage(img, 0, rad, b, hojd, q, r, b, hojd);
          const t = c.createLinearGradient(0, y, 0, y + h);
          t.addColorStop(0, 'rgba(24,12,8,0)'); t.addColorStop(1, 'rgba(24,12,8,.35)');
          c.fillStyle = t; c.fillRect(a, y, z - a, h);
          c.restore();
        }
        c.restore();
      },
    };
  }

  // Mät en gång per rum var marken når ner till banans underkant, och hur jorden där ser ut.
  markMat() {
    const g = this.game, p = g.project, H = g.roomData.height, bitar = [];
    this.markRum = g.roomData; this.markSteg = g.stepCount; this.jord = null; this.pelare = [];
    const kant = [];
    for (const i of g.instances) {
      const o = p.objects[i.object_index], img = p.sprites[i.sprite_index]?.images[0];
      if (!i.deleted && o?.name === 'Mark' && i.y === H - 36 && p.sprites[i.sprite_index]?.images.length === 16) kant.push(i);
      if (i.deleted || !img || i.y > H - 4 || i.y + img.height < H - 4) continue;
      if (!/^(Mark|Mark_underground|Smal_mark|Kvicksand|Rör.*)$/.test(o?.name)) continue;
      bitar.push([i.x, i.x + img.width]);
      if (!this.jord && /^Mark/.test(o.name) && i.y === H - 20) {
        const hojd = Math.min(16, img.height - 8);
        if (hojd > 0) this.jord = { img, rad: 8, hojd, y0: i.y + 8 };
      }
    }
    kant.sort((q, r) => q.x - r.x);
    let start = null;
    for (const i of kant) {
      if (i.image_index & 8) start = i.x;
      if (i.image_index & 4 && start !== null) { this.pelare.push([start, i.x + 16, p.sprites[i.sprite_index].images]); start = null; }
    }
    this.mark = [];
    for (const [a, z] of bitar.sort((q, r) => q[0] - r[0])) {
      const sist = this.mark.at(-1);
      if (sist && a <= sist[1] + 1) sist[1] = Math.max(sist[1], z); else this.mark.push([a, z]);
    }
  }

  ground(c, roomData) {
    const {project} = this.game;
    const ground = roomData.instances.find(i => i.y === roomData.height - 20 &&
      ['Mark', 'Mark_underground'].includes(project.objects[i.object]?.name));
    const floor = ground?.y ?? roomData.height;
    let soil = null;
    const img = ground && project.sprites[project.objects[ground.object].sprite].images[0];
    if (img) {
      // Rad 8–23 är jord utan gräs och utan den genomskinliga bottenraden.
      const tile = document.createElement('canvas');
      tile.width = img.width; tile.height = 16;
      tile.getContext('2d').drawImage(img, 0, -8);
      soil = c.createPattern(tile, 'repeat');
    }
    return { floor, soil, tile: img };
  }

  // Samma fortsättning av himmel och jord för spel, startskärm och film.
  extend(c, backgrounds, terrain, view) {
    const layer = backgrounds.find(b => b.visible && !b.foreground);
    const bg = this.game.project.backgrounds[layer?.bg];
    const sky = bg?.img;
    if (!sky) return;

    const origin = -view.y;
    const x0 = Math.round(layer.x) - view.x;
    const y0 = Math.round(layer.y) + origin;
    const floor = terrain.floor + origin;
    // Fortsätt med den övre delen av himlen ovanför banans överkant.
    // I grottan möts klippformationerna genom att spegla taket.
    const cave = bg.name === 'Underground';
    if (y0 > 0 && !cave) c.drawImage(sky, 0, 0, 1, 1, 0, 0, view.w, y0 + 1);
    for (let x = x0 % sky.width - (x0 > 0 ? sky.width : 0); x < view.w; x += sky.width) {
      c.drawImage(sky, x, y0);
      if (y0 > 0 && cave) {
        c.save(); c.translate(x, y0); c.scale(1, -1);
        for (let y = 0; y < y0; y += sky.height) c.drawImage(sky, 0, y);
        c.restore();
      }
    }

    // Förankra mönstret i banan så att det följer kameran även under hopp.
    if (terrain.soil && floor < view.h) {
      c.save();
      c.translate(-view.x, floor + 8);
      c.fillStyle = terrain.soil;
      c.fillRect(view.x, -8, view.w, view.h - floor);
      c.restore();
    }
  }

  camera(canvas, view, instances) {
    if (!this.close) {
      this.scenery(view);
      return { ...view, h: canvas.height };
    }
    const g = this.game, room = g.roomData, w = canvas.width, h = this.h;
    const follow = g.project.view_follow || [g.view?.follow];
    const player = instances.find(i => follow.includes(i.object_index));
    this.boss = instances.find(i => this.bosses.includes(i.object_index) && i.vars.vaken);
    let x = this.last?.x ?? view.x, y = this.last?.y ?? room.height - h;
    if (player) {
      const px = player.x + 10, py = player.y + 10;
      const ahead = (g._look || 0) * Math.min(1, w / 375);
      // Ha både spelaren och den rusande bossen i bild där det finns plats.
      // Glid över till bossvyn på 45 bilder i stället för att hoppa.
      this.bossV = this.last ? clamp((this.bossV || 0) + (this.boss ? 1 : -1) / 45, 0, 1) : 0;
      if (this.boss) this.bossX = this.boss.x;
      const e = this.bossV * this.bossV * (3 - 2 * this.bossV), fri = px + ahead - w / 2;
      const target = e ? fri + ((px + this.bossX + 14 - w) / 2 - fri) * e : fri;
      x = this.last ? x + (target - x) * 0.24 : target;
      x = clamp(x, px - w * 0.78, px - w * 0.22);
      // En vanlig studs ska inte få marken att gunga. Följ högre hopp
      // och visa marken igen i god tid före landning.
      y = clamp(y, py - h * 0.72, py - h * 0.36);
    }
    this.last = { x: Math.round(clamp(x, 0, room.width - w)),
                  y: Math.round(clamp(y, 0, room.height - h)), w, h };
    this.scenery(this.last);
    return { ...this.last, h: canvas.height };
  }

  // Kompakt rad mellan verktygsknapparna, med samma pixelfont och mynt som i spelet.
  drawHud(c) {
    const g = this.game, v = g.globals, r = g.roomData;
    const world = ['Bana1', 'Underground'].includes(r.name) ? '1-1' : r.caption;
    const {w, h, x} = this.last;
    if (this.boss && (this.boss.x + 24 < x || this.boss.x > x + w)) {
      const left = this.boss.x < x;
      const bx = left ? 5 : w - 17;
      const by = h - 49;
      c.fillStyle = '#141b35'; drawText(c, left ? '<' : '>', bx + 1, by + 2, 2);
      c.fillStyle = '#ffdb35'; drawText(c, left ? '<' : '>', bx, by, 2);
    }
    const mid = Math.round(w / 2), y = 10;
    c.translate(mid, 0);
    if (w < 232) c.scale(w / 232, w / 232);
    const text = (s, x, color = '#fff') => {
      c.fillStyle = '#10152b';
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1], [1, 2]]) drawText(c, s, x + dx, y + dy, 2, 1);
      c.fillStyle = color; drawText(c, s, x, y, 2, 1);
    };
    text(String(g.score).padStart(6, '0'), -78);
    drawSprite(c, g.project, this.coin, 0, -32, y - 1);
    text(String(v.coins || 0).padStart(2, '0'), -4);
    text('♥', 28, '#ff7373'); text(String(g.lives), 48);
    text(world, 90);
    if (v.drak_lev != null && v.drak_lev === v.nasta_bana) {
      for (let i = 0; i < 5; i++) drawSprite(c, g.project, this.dragon, 0,
        -38 + i * 11, y + 19, i < v.drak_n ? 1 : 0.35, 0.5);
    }
  }
}
