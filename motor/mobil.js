// Goombas Ultimate. Spelregler, aktivering av fiender och projektiler använder
// fortfarande originalvyn. Bara ritning och pekkoordinater följer mobilkameran.
import { drawText } from './font.js';
import { drawSprite } from './render.js';

const clamp = (x, min, max) => Math.max(min, Math.min(max, x));

export class Mobil {
  constructor(game, fit) {
    this.game = game;
    const p = game.project;
    this.hud = p.objects.findIndex(o => o?.name === 'Hud');
    this.coin = p.sprites.findIndex(s => s?.name === 'Coin');
    this.dragon = p.sprites.findIndex(s => s?.name === 'spr_drakmynt');
    this.bosses = p.objects.filter(o => ['General_toad', 'Yoshi_boss'].includes(o?.name)).map(o => o.id);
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
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d').imageSmoothingEnabled = false;
    }
    this.tools = Math.round(tools * h / height);
    this.game.ui.insets = { top: this.tools, bottom: Math.round(controls * h / height) };
    const y = top + (height - ch) / 2;
    const back = this.backdrop;
    back.hidden = !(play && portrait);
    if (!back.hidden) {
      back.width = w;
      back.height = Math.round(innerHeight * w / width);
      this.top = Math.round(y * w / width);
      const c = back.getContext('2d');
      c.imageSmoothingEnabled = false;
      this.terrain = this.ground(c, this.game.roomData);
      const bottomY = this.top + h;
      this.shade = c.createLinearGradient(0, bottomY, 0, back.height);
      this.shade.addColorStop(0, 'rgba(24,12,8,0)');
      this.shade.addColorStop(1, 'rgba(24,12,8,.35)');
    }
    Object.assign(canvas.style, {
      width: cw + 'px', height: ch + 'px', left: (width - cw) / 2 + 'px',
      top: y + 'px',
    });
  }

  // Bakom pekknapparna fortsätter bara landskapet. Håll spelare, fiender,
  // föremål och poängrad på spelduken, även när kameran följer ett högt hopp.
  scenery(view) {
    const canvas = this.backdrop;
    if (canvas.hidden) return;
    const c = canvas.getContext('2d');
    this.extend(c, this.game.backgrounds, this.terrain,
      { x: view.x, y: view.y - this.top, w: canvas.width, h: canvas.height });
    const bottom = this.top + view.h;
    c.fillStyle = this.shade;
    c.fillRect(0, bottom, canvas.width, canvas.height - bottom);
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
      return view;
    }
    const g = this.game, room = g.roomData, w = canvas.width, h = canvas.height;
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
    return this.last;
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
