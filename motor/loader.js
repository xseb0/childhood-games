// Laddar project.json och alla bilder för ett spel. Se ../PLAN.md.

// variant (valfri): varianter/<name>-<variant>.json lägger till instanser i rum m.m. utan att
// röra originaldatan. Se varianter/*.json och PLAN.md.
export async function loadGame(name, variant) {
  const base = `data/${name}/`;
  const res = await fetch(base + 'project.json');
  if (!res.ok) throw new Error(`Hittar inte ${base}project.json (${res.status})`);
  const project = await res.json();
  if (variant) await applyVariant(project, name, variant);

  const jobs = [];
  const loadImg = (file) => new Promise((ok, fail) => {
    const img = new Image();
    img.onload = () => ok(img);
    img.onerror = () => fail(new Error('Kunde inte ladda ' + file));
    // Webbbygget samlar små PNG-filer för att slippa över tusen separata mobilanrop.
    img.src = project.variant?.bildpaket?.[file] || base + encodeURI(file);
  });

  for (const spr of project.sprites) {
    if (!spr) continue;
    spr.images = new Array(spr.frames.length).fill(null);
    spr.frames.forEach((f, i) => {
      if (f) jobs.push(loadImg(f).then((img) => { spr.images[i] = img; }));
    });
  }
  for (const bg of project.backgrounds) {
    if (bg && bg.image) jobs.push(loadImg(bg.image).then((img) => { bg.img = img; }));
  }
  await Promise.all(jobs);
  return project;
}

// Id för instanser som varianter lägger till. Gemensam räknare: varianter som bygger på varandra
// (inkludera) får annars samma id, och rummet hoppar över dubbletter.
let nextId = 900000;

async function applyVariant(project, name, variant) {
  if (!/^[a-z0-9-]+$/.test(variant)) throw new Error('Ogiltigt variantnamn');
  const res = await fetch(`varianter/${name}-${variant}.json`, { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Hittar inte varianten ${name}-${variant}`);
  const v = await res.json();
  // Ultimate bygger vidare på andra varianter: { "inkludera": ["komplett"] } läggs på först.
  for (const inc of v.inkludera || []) await applyVariant(project, name, inc);
  const byName = (list, n, what) => {
    const r = list.find((x) => x && x.name === n);
    if (!r) throw new Error(`Varianten pekar på ${what} ${n} som inte finns`);
    return r;
  };
  // Nya objekt som kopior av befintliga: { namn, kopia_av }. Händelser byts sedan nedan.
  for (const n of v.nya_objekt || []) {
    const src = byName(project.objects, n.kopia_av, 'objektet');
    const copy = JSON.parse(JSON.stringify(src));
    copy.id = project.objects.length;
    copy.name = n.namn;
    project.objects.push(copy);
    // kollisioner mot originalet ska också gälla kopian
    for (const o of project.objects) {
      if (!o || o === copy) continue;
      for (const e of [...(o.events.collision || [])]) {
        if (e.sub === src.id) o.events.collision.push({ sub: copy.id, actions: e.actions });
      }
    }
  }
  const subOf = (mal) => (typeof mal === 'number' ? mal : byName(project.objects, mal, 'objektet').id);
  // Banor som textfiler (nya_rum) läses in före paketet; rummen byggs i applyPackage.
  const textRooms = await loadTextRooms(v);
  // Paketets nya sprites, objekt och rum först, så att resten av varianten kan peka på dem.
  applyPackage(project, v, byName, subOf, textRooms);
  // Byt objekt på befintliga instanser: { rum, x, y, fran, till }
  for (const b of v.byt_instans || []) {
    const room = byName(project.rooms, b.rum, 'rummet');
    const fran = byName(project.objects, b.fran, 'objektet');
    const till = byName(project.objects, b.till, 'objektet');
    const inst = room.instances.find((i) => i.x === b.x && i.y === b.y && i.object === fran.id);
    if (!inst) throw new Error(`Varianten: ingen ${b.fran} vid ${b.x},${b.y} i ${b.rum}`);
    inst.object = till.id;
  }
  for (const add of v.lagg_till || []) {
    const room = byName(project.rooms, add.rum, 'rummet');
    const obj = byName(project.objects, add.objekt, 'objektet');
    room.instances.push({ x: add.x, y: add.y, object: obj.id, id: nextId++, creation_code: '', locked: false });
  }
  // Ta bort alla instanser av ett objekt i ett rum: { rum, objekt }
  for (const t of v.ta_bort_instanser || []) {
    const room = byName(project.rooms, t.rum, 'rummet');
    const obj = byName(project.objects, t.objekt, 'objektet');
    const kvar = room.instances.filter((i) => i.object !== obj.id);
    if (kvar.length === room.instances.length) throw new Error(`Varianten: ingen ${t.objekt} i ${t.rum}`);
    room.instances = kvar;
  }
  // Sätt en bakgrund i ett rumslager: { rum, lager, bakgrund }
  for (const t of v.byt_bakgrund || []) {
    const room = byName(project.rooms, t.rum, 'rummet');
    const bg = byName(project.backgrounds, t.bakgrund, 'bakgrunden');
    const layer = room.backgrounds[t.lager];
    if (!layer) throw new Error(`Varianten: ${t.rum} saknar bakgrundslager ${t.lager}`);
    layer.bg = bg.id;
    layer.visible = true;
  }
  // Kopiera en händelse oförändrad till ett annat objekt: { fran, till, typ, mal }
  for (const t of v.kopiera_handelser || []) {
    const fran = byName(project.objects, t.fran, 'objektet');
    const till = byName(project.objects, t.till, 'objektet');
    const e = (fran.events[t.typ] || []).find((x) => x.sub === subOf(t.mal));
    if (!e) throw new Error(`Varianten: ${t.fran} saknar ${t.typ} ${t.mal}`);
    (till.events[t.typ] ||= []).push(JSON.parse(JSON.stringify(e)));
  }
  // Ta bort händelser: { objekt, typ, mal } där mal är ett objektnamn (kollision) eller nummer.
  for (const t of v.ta_bort_handelser || []) {
    const obj = byName(project.objects, t.objekt, 'objektet');
    const list = obj.events[t.typ] || [];
    const sub = subOf(t.mal);
    const kvar = list.filter((e) => e.sub !== sub);
    if (kvar.length === list.length) throw new Error(`Varianten: ${t.objekt} saknar ${t.typ} ${t.mal}`);
    obj.events[t.typ] = kvar;
  }
  // Lägg till händelser med GML-kod: { objekt, typ, mal, kod }
  for (const t of v.lagg_till_handelser || []) {
    const obj = byName(project.objects, t.objekt, 'objektet');
    (obj.events[t.typ] ||= []).push({ sub: subOf(t.mal), actions: [{
      id: 603, lib: 1, kind: 7, exec_type: 2, question: false, function: '', code: '',
      arg_kinds: [1], args: [t.kod], applies_to: -1, relative: false, not: false,
    }] });
  }
  // Lägg till GML-kod sist i en befintlig händelse (eller skapa den): { objekt, typ, mal, kod }
  for (const t of v.utoka_handelser || []) {
    const obj = byName(project.objects, t.objekt, 'objektet');
    const list = (obj.events[t.typ] ||= []);
    const sub = subOf(t.mal);
    let e = list.find((x) => x.sub === sub);
    if (!e) list.push((e = { sub, actions: [] }));
    e.actions.push(codeAction(t.kod));
  }
  // Flytta en sprites origo (bild och mask): { "Coin_block": [1, 1] }
  for (const [n, xy] of Object.entries(v.sprite_origo || {})) {
    const spr = byName(project.sprites, n, 'spriten');
    spr.xorigin = xy[0]; spr.yorigin = xy[1];
  }
  // Rektangulär mask i stället för pixelmask (bbox oförändrad): ["Brick", "Coin_block", ...]
  for (const n of v.rektangel_mask || []) byName(project.sprites, n, 'spriten').precise = false;
  // Byt bilderna i en befintlig sprite (samma storlek och antal rutor): { "Toad": ["ultimate/...png", ...] }
  for (const [n, bilder] of Object.entries(v.byt_bilder || {})) {
    const spr = byName(project.sprites, n, 'spriten');
    if (bilder.length !== spr.frames.length) throw new Error(`byt_bilder: ${n} har ${spr.frames.length} rutor, fick ${bilder.length}`);
    spr.frames = bilder.map((b) => '../../' + b);
  }
  if (v.kamera) project.kamera = v.kamera;
  // Filmiskt intro (motor/film.js): manus i JSON, sökväg från nybygge-roten
  if (v.intro) project.intro = await (await fetch(v.intro, { cache: 'no-cache' })).json();
  if (v.vy_foljer) project.view_follow = v.vy_foljer.map((n) => byName(project.objects, n, 'objektet').id);
  project.variant = v;
}

// ---------- expansionspaket (Ultimate) ----------
// Allt nytt beskrivs i variantfilen; originaldatan i data/ rörs aldrig. Se PLAN_ULTIMATE.md.
//   nya_sprites: [{ namn, bilder: ["ultimate/goombas/img/x_0.png", ...], xorigin, yorigin, precise }]
//   objekt:      [{ namn, sprite, solid, synlig, djup, bestandig, handelser: [{ typ, mal, kod }] }]
//   rum:         [{ namn, ruta, karta: ["...", ...], tecken: { "#": "Mark" }, instanser: [...],
//                   farg, bakgrund, vy: { w, h, folj, hborder, vborder }, hastighet, kod, bredd, hojd }]
//   rumsordning: ["Titel", "Bana1", ...]   (namn; ersätter spelets ordning)
//   nya_rum:     banor som textfiler, se loadTextRooms; sidorum: rum som målet hoppar över
//   nya_ljud:    [{ namn, fil: "ultimate/goombas/snd/x.wav", midi: { styrka: 4, slinga: 12.8, fran: 0 } }]   (midi: bara för .mid; styrka = gånger, slinga = sekunder, fran = dit slingan hoppar tillbaka)
//   nya_skript:  [{ namn, kod }]   (GML-skript, anropas som namn() från händelserna)
//   rektangel_mask: ["Brick", ...]  (spritens krockmask blir en rektangel = dess bbox, inga rundade hörn)
// Namn i GML ska vara utan å/ä/ö (motorn slår inte upp sådana namn).
const parseColor = (c) => {
  if (typeof c === 'number') return c;
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(c || '');
  if (!m) return 0;
  return parseInt(m[1], 16) | (parseInt(m[2], 16) << 8) | (parseInt(m[3], 16) << 16);  // GM: BGR
};
const codeAction = (kod) => ({ id: 603, lib: 1, kind: 7, exec_type: 2, question: false, function: '', code: '',
  arg_kinds: [1], args: [kod], applies_to: -1, relative: false, not: false });
const emptyLayer = () => ({ visible: false, foreground: false, bg: -1, x: 0, y: 0, tile_h: true, tile_v: true, hspeed: 0, vspeed: 0, stretch: false });

function applyPackage(project, v, byName, subOf, textRooms = []) {
  const free = (list, n, what) => { if (list.some((x) => x && x.name === n)) throw new Error(`Paketet: ${what} ${n} finns redan`); };
  for (const sp of v.nya_sprites || []) {
    free(project.sprites, sp.namn, 'spriten');
    project.sprites.push({ id: project.sprites.length, name: sp.namn, width: sp.bredd || 0, height: sp.hojd || 0,
      bbox_left: 0, bbox_right: 0, bbox_top: 0, bbox_bottom: 0, transparent: true, precise: sp.precise !== false,
      xorigin: sp.xorigin || 0, yorigin: sp.yorigin || 0, autobbox: true,
      // bilderna ligger utanför data/<spel>/, laddaren läser relativt den mappen
      frames: sp.bilder.map((b) => '../../' + b) });
  }
  // nya_bakgrunder: [{ namn, bild }]  (Goombas värld 2, 2026-12-22)
  for (const b of v.nya_bakgrunder || []) {
    free(project.backgrounds, b.namn, 'bakgrunden');
    project.backgrounds.push({ id: project.backgrounds.length, name: b.namn, image: '../../' + b.bild });
  }
  for (const l of v.nya_ljud || []) {
    free(project.sounds, l.namn, 'ljudet');
    project.sounds.push({ id: project.sounds.length, name: l.namn, kind: 0, file_type: '.wav', file: '../../' + l.fil, preload: true, midi: l.midi });
  }
  // nya_skript: [{ namn, kod }] – GML-skript som objektens händelser anropar med namn(); körs som
  // instansen som anropar (self/other som i händelsen). Ultimate: spelarnas gemensamma kod.
  for (const sk of v.nya_skript || []) {
    free(project.scripts, sk.namn, 'skriptet');
    project.scripts.push({ id: project.scripts.length, name: sk.namn, code: sk.kod });
  }
  const sprId = (n) => (n === undefined || n === null || n === '' ? -1 : byName(project.sprites, n, 'spriten').id);
  // Objekten skapas först, händelserna sedan, så att objekt kan peka på varandra i kollisioner.
  const nya = [];
  for (const o of v.objekt || []) {
    free(project.objects, o.namn, 'objektet');
    const obj = { id: project.objects.length, name: o.namn, sprite: sprId(o.sprite), solid: !!o.solid,
      visible: o.synlig !== false, depth: o.djup || 0, persistent: !!o.bestandig, parent: -100,
      mask: sprId(o.mask), events: {} };
    project.objects.push(obj);
    nya.push([obj, o]);
  }
  for (const [obj, o] of nya) {
    for (const h of o.handelser || []) (obj.events[h.typ] ||= []).push({ sub: subOf(h.mal ?? 0), actions: [codeAction(h.kod)] });
  }
  for (const r of [...(v.rum || []), ...textRooms]) {
    free(project.rooms, r.namn, 'rummet');
    const ruta = r.ruta || 16;
    const karta = r.karta || [];
    const instances = [];
    karta.forEach((rad, y) => [...rad].forEach((ch, x) => {
      const t = r.tecken && r.tecken[ch];
      if (!t) return;
      for (const d of Array.isArray(t) ? t : [t]) {
        const def = typeof d === 'string' ? { objekt: d } : d;
        instances.push({ x: x * ruta + (def.dx || 0), y: y * ruta + (def.dy || 0),
          object: byName(project.objects, def.objekt, 'objektet').id, id: nextId++, creation_code: def.kod || '', locked: false });
      }
    }));
    for (const i of r.instanser || []) {
      instances.push({ x: i.x, y: i.y, object: byName(project.objects, i.objekt, 'objektet').id, id: nextId++, creation_code: i.kod || '', locked: false });
    }
    const W = r.bredd || Math.max(1, ...karta.map((l) => [...l].length)) * ruta;
    const H = r.hojd || Math.max(1, karta.length) * ruta;
    const backgrounds = Array.from({ length: 8 }, emptyLayer);
    (Array.isArray(r.bakgrund) ? r.bakgrund : r.bakgrund ? [r.bakgrund] : []).forEach((b, k) => {
      const def = typeof b === 'string' ? { namn: b } : b;
      Object.assign(backgrounds[k], { visible: true, bg: byName(project.backgrounds, def.namn, 'bakgrunden').id,
        tile_h: def.tile_h !== false, tile_v: def.tile_v !== false, x: def.x || 0, y: def.y || 0, hspeed: def.hspeed || 0, stretch: !!def.stretch });
    });
    const views = [];
    if (r.vy) {
      const follow = r.vy.folj ? byName(project.objects, r.vy.folj, 'objektet').id : -1;
      views.push({ visible: true, x: 0, y: 0, w: r.vy.w, h: r.vy.h, port_x: 0, port_y: 0, port_w: r.vy.w, port_h: r.vy.h,
        hborder: r.vy.hborder ?? Math.floor(r.vy.w / 2) - 16, vborder: r.vy.vborder ?? 32, hspeed: -1, vspeed: -1, follow });
    }
    project.rooms.push({ id: project.rooms.length, name: r.namn, caption: r.rubrik || '', width: W, height: H,
      speed: r.hastighet || 30, persistent: false, color: parseColor(r.farg), draw_color: r.farg !== undefined,
      creation_code: r.kod || '', backgrounds, views_enabled: views.length > 0, views, instances, tiles: [] });
  }
  if (v.rumsordning) project.room_order = v.rumsordning.map((n) => byName(project.rooms, n, 'rummet').id);
  // Textbanorna sätts in i rumsordningen direkt efter rummet i "efter" (annars sist), i filens
  // ordning, så att { W1_2 efter Underground } och { W1_3 efter W1_2 } hamnar i rad.
  for (const r of textRooms) {
    const id = byName(project.rooms, r.namn, 'rummet').id;
    const order = project.room_order;
    const i = r.efter ? order.indexOf(byName(project.rooms, r.efter, 'rummet').id) : order.length - 1;
    if (i < 0) throw new Error(`Paketet: ${r.efter} (efter för ${r.namn}) finns inte i rumsordningen`);
    order.splice(i + 1, 0, id);
  }
  // Låt för originalets egna rum: "rum_musik": { "Underground": "underjord" }
  for (const [n, lat] of Object.entries(v.rum_musik || {})) { const room = byName(project.rooms, n, 'rummet'); room.creation_code = musikKod(lat) + (room.creation_code || ''); }
  if (textRooms.length || v.sidorum) setLevelChain(project, v, byName);
}

// Banföljd för målet (Done): varje bana i rumsordningen får skapandekoden
// global.nasta_bana = <nästa bana>, där sidorum (t.ex. Underground, som man når via ett rör och
// lämnar tillbaka till sin bana) hoppas över och inte sätter något. -1 = sista banan.
function setLevelChain(project, v, byName) {
  const side = new Set((v.sidorum || []).map((n) => byName(project.rooms, n, 'rummet').id));
  const levels = project.room_order.filter((id) => !side.has(id));
  levels.forEach((id, k) => {
    const room = project.rooms[id];
    const next = k + 1 < levels.length ? levels[k + 1] : -1;
    room.creation_code = `global.nasta_bana = ${next};\n` + (room.creation_code || '');
  });
}

// nya_rum: [{ namn, fil: "ultimate/goombas/banor/w1_2.txt", efter, rubrik, bakgrund, farg, musik,
//             vy, hojd, ruta, tecken }]
// Filen är bara rutnätet (ett tecken = en ruta, rad 0 överst). Teckenförklaringen ligger i JSON:
// variantens "standardtecken" gäller alla textbanor, och rummets egna "tecken" läggs ovanpå.
// Tomma rader och mellanslag är luft. Allt annat fungerar som "rum" (se applyPackage).
// Variantens "standardrum" ger standardvärden för alla textbanor (rummets egna värden vinner), t.ex.
// Tomtenissar: { ruta: 32, bredd: 640, hojd: 480, farg: "#0080C0" }. Utan standardrum gäller
// applyPackages standard (16 px rutor, storlek efter kartan), som Goombas textbanor använder.
// global.banlat = rummets låt, så att stjärnan och bossen kan byta tillbaka till rätt låt.
const musikKod = (n) => `global.banlat = ${n};\nif (!sound_isplaying(${n})) { sound_stop_all(); sound_loop(${n}); }\n`;
async function loadTextRooms(v) {
  const out = [];
  for (const rum of v.nya_rum || []) {
    const r = { ...(v.standardrum || {}), ...rum };
    if (!/^ultimate\/[\w\/.-]+\.txt$/.test(r.fil || '')) throw new Error(`nya_rum ${r.namn}: ogiltig fil ${r.fil}`);
    const res = await fetch(r.fil);
    if (!res.ok) throw new Error(`nya_rum ${r.namn}: hittar inte ${r.fil} (${res.status})`);
    const karta = (await res.text()).split(/\r?\n/);
    while (karta.length && !karta[karta.length - 1].trim()) karta.pop();
    let kod = r.kod || '';
    // musik: starta rummets musikslinga om den inte redan spelas (då tystnar annan musik)
    if (r.musik) kod = musikKod(r.musik) + kod;
    out.push({ ...r, karta, kod, tecken: { ...(v.standardtecken || {}), ...(r.tecken || {}) } });
  }
  return out;
}

// GM sparar färger som 0x00BBGGRR.
export function gmColor(c) {
  const r = c & 255, g = (c >> 8) & 255, b = (c >> 16) & 255;
  return `rgb(${r},${g},${b})`;
}
