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
    this.zoom = document.getElementById('zoom');
    this.zoom.onclick = () => {
      this.overview = !this.overview;
      this.zoom.setAttribute('aria-label', this.overview ? 'Zooma in' : 'Visa hela spelvyn');
      this.zoom.classList.toggle('hel', this.overview);
      fit();
    };
  }

  fit(canvas, view, mode) {
    const body = document.body, portrait = innerHeight > innerWidth;
    const play = !!this.game.roomData && !mode;
    const paused = mode === 'paus';
    body.classList.toggle('spelar', play);
    body.classList.toggle('kontroller', play || mode === 'karta');
    // Mät efter CSS så att hemsvep, sensorö och verktygsfält får plats.
    const top = portrait ? document.getElementById('topp').offsetHeight : 0;
    const bottom = portrait ? document.getElementById('pek').offsetHeight : 0;
    const width = innerWidth, height = Math.max(1, innerHeight - top - bottom);
    const ratio = width / height;
    this.close = play && !this.overview;
    this.last = null;
    let w = view.w, h = view.h;
    let cw = width, ch = height;
    if (paused) {
      // Menyn får egna mått så knappraderna blir läsbara även i stående.
      w = Math.round(Math.max(320, ratio * 222));
      h = Math.round(w / ratio);
    } else if (this.close) {
      // På smala skärmar behövs framförhållning även när Goomba springer.
      const target = portrait ? 244 : clamp(ratio * 222, 460, 640);
      w = Math.round(Math.min(view.w, view.h * ratio, target));
      h = Math.round(w / ratio);
    } else {
      const scale = Math.min(width / w, height / h);
      cw = w * scale; ch = h * scale;
    }
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w; canvas.height = h;
      canvas.getContext('2d').imageSmoothingEnabled = false;
    }
    Object.assign(canvas.style, {
      width: cw + 'px', height: ch + 'px', left: (width - cw) / 2 + 'px',
      top: (top + (height - ch) / 2) + 'px',
    });
  }

  camera(canvas, view, instances) {
    if (!this.close) return view;
    const g = this.game, room = g.roomData, w = canvas.width, h = canvas.height;
    const follow = g.project.view_follow || [g.view?.follow];
    const player = instances.find(i => follow.includes(i.object_index));
    this.boss = instances.find(i => this.bosses.includes(i.object_index) && i.vars.vaken);
    let x = this.last?.x ?? view.x, y = this.last?.y ?? room.height - h;
    if (player) {
      const px = player.x + 10, py = player.y + 10;
      const ahead = (g._look || 0) * Math.min(1, w / 375);
      // Ha både spelaren och den rusande bossen i bild där det finns plats.
      const target = this.boss ? (px + this.boss.x + 14 - w) / 2 : px + ahead - w / 2;
      x = this.last ? x + (target - x) * 0.24 : target;
      x = clamp(x, px - w * 0.78, px - w * 0.22);
      // En vanlig studs ska inte få marken att gunga. Följ högre hopp
      // och visa marken igen i god tid före landning.
      y = clamp(y, py - h * 0.72, py - h * 0.36);
    }
    this.last = { x: Math.round(clamp(x, 0, room.width - w)),
                  y: Math.round(clamp(y, 0, room.height - h)), w, h };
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
