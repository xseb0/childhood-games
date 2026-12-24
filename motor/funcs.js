// GML-funktioner. Bara det spelen använder plus vanliga grundfunktioner.
// Signatur: (game, ctx, args) => värde
import { GmlError, truthy } from './gml.js';
import { drawSprite } from './render.js?v=mob1';
import { gmColor } from './loader.js';
import { drawText, textWidth, textHeight } from './font.js';

const rad = (d) => (d * Math.PI) / 180;
const deg = (r) => (r * 180) / Math.PI;
const self = (ctx) => {
  if (!ctx.self) throw new GmlError('Funktionen behöver en instans');
  return ctx.self;
};

const dc = (g) => {
  if (!g.dc) { g.warnOnce('draw_-funktioner fungerar bara i draw-händelsen'); return null; }
  return g.dc;
};
const text = (d, x, y, str, col) => {
  const k = d.ctx;
  k.globalAlpha = d.alpha; k.fillStyle = gmColor(col);
  const yy = d.valign === 1 ? y - textHeight(str, d.scale) / 2 : d.valign === 2 ? y - textHeight(str, d.scale) : y;
  drawText(k, typeof str === 'number' && !Number.isInteger(str) ? str.toFixed(2) : str, x, yy, d.scale, d.halign);
  k.globalAlpha = 1;
};
const store = (g, k, v) => { try { localStorage.setItem((g.project.saveKey || '') + k, v); } catch { g.warnOnce('Kunde inte spara (localStorage)'); } };
const load = (g, k) => { try { return localStorage.getItem((g.project.saveKey || '') + k); } catch { return null; } };

export const FUNCS = {
  // matte
  random: (g, c, [n]) => Math.random() * n,
  floor: (g, c, [x]) => Math.floor(x),
  ceil: (g, c, [x]) => Math.ceil(x),
  round: (g, c, [x]) => Math.round(x),
  frac: (g, c, [x]) => x - Math.trunc(x),
  abs: (g, c, [x]) => Math.abs(x),
  sign: (g, c, [x]) => Math.sign(x),
  sqr: (g, c, [x]) => x * x,
  sqrt: (g, c, [x]) => Math.sqrt(x),
  power: (g, c, [x, y]) => Math.pow(x, y),
  exp: (g, c, [x]) => Math.exp(x),
  ln: (g, c, [x]) => Math.log(x),
  sin: (g, c, [x]) => Math.sin(x),
  cos: (g, c, [x]) => Math.cos(x),
  tan: (g, c, [x]) => Math.tan(x),
  arctan: (g, c, [x]) => Math.atan(x),
  arctan2: (g, c, [y, x]) => Math.atan2(y, x),
  degtorad: (g, c, [x]) => rad(x),
  radtodeg: (g, c, [x]) => deg(x),
  min: (g, c, a) => Math.min(...a),
  max: (g, c, a) => Math.max(...a),
  mean: (g, c, a) => a.reduce((s, v) => s + v, 0) / a.length,
  choose: (g, c, a) => a[Math.floor(Math.random() * a.length)],
  point_distance: (g, c, [x1, y1, x2, y2]) => Math.hypot(x2 - x1, y2 - y1),
  point_direction: (g, c, [x1, y1, x2, y2]) => { let d = deg(Math.atan2(y1 - y2, x2 - x1)); if (d < 0) d += 360; return d; },
  lengthdir_x: (g, c, [l, d]) => Math.cos(rad(d)) * l,
  lengthdir_y: (g, c, [l, d]) => -Math.sin(rad(d)) * l,
  is_real: (g, c, [v]) => (typeof v === 'number' ? 1 : 0),
  is_string: (g, c, [v]) => (typeof v === 'string' ? 1 : 0),
  real: (g, c, [v]) => (typeof v === 'number' ? v : parseFloat(v) || 0),
  string: (g, c, [v]) => (typeof v === 'string' ? v : (Number.isInteger(v) ? String(v) : v.toFixed(2))),
  string_length: (g, c, [s]) => String(s).length,

  // kollision och rörelse
  place_free: (g, c, [x, y]) => (g.placeFree(self(c), x, y) ? 1 : 0),
  place_empty: (g, c, [x, y]) => (g.placeEmpty(self(c), x, y) ? 1 : 0),
  place_meeting: (g, c, [x, y, o]) => (g.placeMeeting(self(c), x, y, o) ? 1 : 0),
  move_contact: (g, c, [d]) => { g.moveContact(self(c), d); return 0; },
  move_contact_solid: (g, c, [d, m]) => { g.moveContact(self(c), d, m > 0 ? Math.round(m) : 1000, true); return 0; },
  move_contact_all: (g, c, [d, m]) => { g.moveContact(self(c), d, m > 0 ? Math.round(m) : 1000, false); return 0; },
  move_bounce_solid: (g, c) => { g.bounce(self(c), true); return 0; },
  move_bounce_all: (g, c) => { g.bounce(self(c), false); return 0; },
  motion_set: (g, c, [d, s]) => { self(c).setSpeedDir(s, d); return 0; },
  // GM event_perform(typ, nr): kör instansens egen händelse nu, med samma other som anroparen
  // (inne i with (b) är other den som körde with). Ultimate: spelaren slår i ett block eller
  // trampar en fiende utan att masken överlappar (se goombas-ultimate.json, styrning_varfor).
  event_perform: (g, c, [type, numb]) => { g.event(self(c), type, numb, c.other); return 0; },
  distance_to_object: (g, c, [o]) => {
    const me = self(c);
    let best = 1e9;
    for (const i of g.instancesOf(o)) if (i !== me) best = Math.min(best, Math.hypot(i.x - me.x, i.y - me.y));
    return best;
  },

  // instanser
  instance_create: (g, c, [x, y, o]) => g.createInstance(o, x, y).id,
  instance_destroy: (g, c) => { g.destroyInstance(self(c)); return 0; },
  instance_number: (g, c, [o]) => g.instancesOf(o).length,
  instance_exists: (g, c, [o]) => (o >= 100000 ? (g.findInstance(o) ? 1 : 0) : (g.instancesOf(o).length ? 1 : 0)),
  instance_find: (g, c, [o, n]) => { const l = g.instancesOf(o); return l[n] ? l[n].id : -4; },
  instance_change: (g, c, [o, p]) => { g.changeInstance(self(c), o, truthy(p)); return 0; },

  // rum och spel
  room_goto: (g, c, [r]) => { g.requestRoom(r); return 0; },
  room_goto_next: (g) => { g.requestRoom(g.nextRoomId(1)); return 0; },
  room_goto_previous: (g) => { g.requestRoom(g.nextRoomId(-1)); return 0; },
  room_restart: (g) => { g.requestRoom(g.roomId); return 0; },
  game_restart: (g) => { g.requestRestart(); return 0; },
  game_end: (g) => { g.requestRestart(); return 0; },
  show_message: (g, c, [s]) => { g.showMessage(String(s)); return 0; },
  sleep: (g, c, [ms]) => { g.sleep(ms, false); return 0; },
  script_execute: (g, c, [s, ...a]) => g.callScript(s, c, a),
  // Ultimate: frys allt utom ett objekt (dödsanimationen), se Game.frys
  game_freeze_except: (g, c, [o]) => { g.frys = o; return 0; },
  game_unfreeze: (g) => { g.frys = -1; return 0; },

  // input
  keyboard_check: (g, c, [k]) => (k === 0 ? (g.keys.size === 0 ? 1 : 0) : k === 1 ? (g.keys.size ? 1 : 0) : (g.keys.has(k) ? 1 : 0)),
  keyboard_check_pressed: (g, c, [k]) => (g.pressed.has(k) ? 1 : 0),
  keyboard_check_released: (g, c, [k]) => (g.released.has(k) ? 1 : 0),
  mouse_check_button: (g, c, [b]) => (b === -1 ? (g.mouse.buttons.size ? 1 : 0) : b === 0 ? (g.mouse.buttons.size ? 0 : 1) : (g.mouse.buttons.has(b) ? 1 : 0)),
  mouse_check_button_pressed: (g, c, [b]) => (g.mouse.pressed.has(b) ? 1 : 0),

  // ritning (bara i draw-händelsen; se Game.drawEvent)
  draw_self: (g, c) => { const d = dc(g); if (d) { const i = self(c); drawSprite(d.ctx, g.project, i.sprite_index, i.image_index, i.x, i.y, i.image_alpha * d.alpha, i.image_scale); } return 0; },
  draw_sprite: (g, c, [s, sub, x, y]) => { const d = dc(g); if (d) drawSprite(d.ctx, g.project, s, sub < 0 ? self(c).image_index : sub, x, y, d.alpha); return 0; },
  // Rita ett utsnitt från bildens övre vänstra hörn, oberoende av spritens origo.
  draw_sprite_part: (g, c, [s, sub, left, top, w, h, x, y]) => {
    const d = dc(g), spr = g.project.sprites[s];
    if (!d || !spr?.images.length) return 0;
    const n = spr.images.length, frame = Math.floor(sub < 0 ? self(c).image_index : sub);
    const img = spr.images[((frame % n) + n) % n];
    if (!img) return 0;
    const k = d.ctx;
    k.save(); k.globalAlpha = d.alpha;
    k.drawImage(img, left, top, w, h, Math.round(x), Math.round(y), w, h);
    k.restore(); return 0;
  },
  draw_sprite_ext: (g, c, [s, sub, x, y, xs = 1, ys = 1, rot = 0, col = 0xffffff, a = 1]) => {
    const d = dc(g); if (!d) return 0;
    const spr = g.project.sprites[s]; if (!spr || !spr.images.length) return 0;
    const n = spr.images.length, img = spr.images[((Math.floor(sub < 0 ? self(c).image_index : sub) % n) + n) % n];
    if (!img) return 0;
    const k = d.ctx; k.save(); k.globalAlpha = Math.max(0, Math.min(1, a * d.alpha));
    k.translate(Math.round(x), Math.round(y)); if (rot) k.rotate(-rad(rot)); k.scale(xs, ys);
    k.drawImage(img, -spr.xorigin, -spr.yorigin); k.restore(); return 0;
  },
  // Ultimate (målröret 2026-12-15): resten av draw-händelsen ritar bara inom rektangeln (rumskoordinater).
  // drawEvent sparar och återställer ritläget runt händelsen, så klippet slutar av sig självt.
  draw_clip: (g, c, [x1, y1, x2, y2]) => {
    const d = dc(g); if (!d) return 0;
    const k = d.ctx; k.beginPath(); k.rect(x1, y1, x2 - x1, y2 - y1); k.clip(); return 0;
  },
  // Ultimate: skala och rotera runt en punkt i spriten (px, py från spritens övre vänstra hörn),
  // t.ex. fötterna, i stället för runt origo. Spriten hamnar där draw_sprite skulle lagt den.
  draw_sprite_pivot: (g, c, [s, sub, x, y, xs = 1, ys = 1, rot = 0, a = 1, px = 0, py = 0]) => {
    const d = dc(g); if (!d) return 0;
    const spr = g.project.sprites[s]; if (!spr || !spr.images.length) return 0;
    const n = spr.images.length, img = spr.images[((Math.floor(sub < 0 ? self(c).image_index : sub) % n) + n) % n];
    if (!img) return 0;
    const k = d.ctx; k.save(); k.globalAlpha = Math.max(0, Math.min(1, a * d.alpha));
    k.translate(Math.round(x - spr.xorigin + px), Math.round(y - spr.yorigin + py)); if (rot) k.rotate(-rad(rot)); k.scale(xs, ys);
    k.drawImage(img, -px, -py); k.restore(); return 0;
  },
  variable_global_exists: (g, c, [n]) => (String(n) in g.globals ? 1 : 0),
  // GM: har instansen en egen variabel med namnet? (Ultimate: P-knappen märker tegel och mynt)
  variable_local_exists: (g, c, [n]) => (String(n) in self(c).vars ? 1 : 0),
  sprite_get_width: (g, c, [s]) => (g.project.sprites[s] ? g.project.sprites[s].width : 0),
  sprite_get_height: (g, c, [s]) => (g.project.sprites[s] ? g.project.sprites[s].height : 0),
  draw_set_color: (g, c, [col]) => { const d = dc(g); if (d) d.color = col; return 0; },
  draw_get_color: (g) => (g.dc ? g.dc.color : 0),
  draw_set_alpha: (g, c, [a]) => { const d = dc(g); if (d) d.alpha = a; return 0; },
  draw_set_halign: (g, c, [h]) => { const d = dc(g); if (d) d.halign = h; return 0; },
  draw_set_valign: (g, c, [v]) => { const d = dc(g); if (d) d.valign = v; return 0; },
  draw_set_text_scale: (g, c, [s]) => { const d = dc(g); if (d) d.scale = Math.max(1, Math.round(s)); return 0; },
  draw_text: (g, c, [x, y, str]) => { const d = dc(g); if (d) text(d, x, y, str, d.color); return 0; },
  // Text med svart skugga ett steg ner till höger: läsbar mot alla bakgrunder.
  draw_text_shadow: (g, c, [x, y, str]) => {
    const d = dc(g);
    if (!d) return 0;
    if (g.ui.mobile && d.scale >= 2) {
      for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) text(d, x + dx, y + dy, str, 0);
    }
    text(d, x + d.scale, y + d.scale, str, 0);
    text(d, x, y, str, d.color);
    return 0;
  },
  string_width: (g, c, [str]) => textWidth(str, g.dc ? g.dc.scale : 1),
  string_height: (g, c, [str]) => textHeight(str, g.dc ? g.dc.scale : 1),
  draw_rectangle: (g, c, [x1, y1, x2, y2, outline]) => {
    const d = dc(g); if (!d) return 0;
    const k = d.ctx; k.globalAlpha = d.alpha; k.fillStyle = gmColor(d.color);
    const l = Math.round(Math.min(x1, x2)), t = Math.round(Math.min(y1, y2)), w = Math.round(Math.abs(x2 - x1)) + 1, h = Math.round(Math.abs(y2 - y1)) + 1;
    if (truthy(outline ?? 0)) { k.fillRect(l, t, w, 1); k.fillRect(l, t + h - 1, w, 1); k.fillRect(l, t, 1, h); k.fillRect(l + w - 1, t, 1, h); } else k.fillRect(l, t, w, h);
    k.globalAlpha = 1; return 0;
  },
  make_color_rgb: (g, c, [r, gr, b]) => (Math.round(r) & 255) | ((Math.round(gr) & 255) << 8) | ((Math.round(b) & 255) << 16),
  string_repeat: (g, c, [str, n]) => String(str).repeat(Math.max(0, Math.round(n))),
  // Siffror med inledande nollor: string_zeros(42, 6) = "000042"
  string_zeros: (g, c, [v, n]) => String(Math.max(0, Math.floor(v))).padStart(Math.round(n), '0'),

  // sparning i webbläsaren (Ultimate): nyckeln får spelets och variantens prefix
  save_real: (g, c, [k, v]) => { store(g, k, String(Number(v) || 0)); return 0; },
  load_real: (g, c, [k, def = 0]) => { const v = load(g, k); return v === null ? def : Number(v) || 0; },
  save_string: (g, c, [k, v]) => { store(g, k, String(v)); return 0; },
  load_string: (g, c, [k, def = '']) => { const v = load(g, k); return v === null ? def : v; },

  // ljud
  sound_play: (g, c, [s]) => { g.audio.play(s, false); return 0; },
  sound_loop: (g, c, [s]) => { g.audio.play(s, true); return 0; },
  sound_stop: (g, c, [s]) => { g.audio.stop(s); return 0; },
  sound_stop_all: (g) => { g.audio.stopAll(); return 0; },
  sound_isplaying: (g, c, [s]) => (g.audio.isPlaying(s) ? 1 : 0),
};
