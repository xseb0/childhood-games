// Startar ett spel: laddning, fast tidssteg (room_speed steg/s), ritning, tangentbord och mus.
import { loadGame } from './loader.js';
import { drawRoom } from './render.js';
import { Game } from './game.js?v=mobil1';
import { Audio } from './audio.js?v=mobil1';
import { Mobil } from './mobil.js?v=mobil3';
import { Film, waitForStart } from './film.js?v=mobil3';

// Webbläsarens tangentnamn -> Windows virtual key codes (som GM använder)
const VK = { ArrowLeft: 37, ArrowUp: 38, ArrowRight: 39, ArrowDown: 40, ' ': 32, Enter: 13,
  Escape: 27, Shift: 16, Control: 17, Alt: 18, Backspace: 8, Tab: 9, Home: 36, End: 35,
  Delete: 46, Insert: 45, PageUp: 33, PageDown: 34 };
function vkOf(e) {
  if (VK[e.key] !== undefined) return VK[e.key];
  if (/^F([1-9]|1[0-2])$/.test(e.key)) return 111 + Number(e.key.slice(1));
  if (e.code && /^Key[A-Z]$/.test(e.code)) return e.code.charCodeAt(3);
  if (e.code && /^Digit[0-9]$/.test(e.code)) return e.code.charCodeAt(5);
  return null;
}

export async function startGame(name, canvas, ui, variant) {
  const project = await loadGame(name, variant);
  project.saveKey = `cg:${name}:${variant || 'original'}:`;  // localStorage för save_*/load_*
  const audio = new Audio(project, `data/${name}/`, ui.mobile);
  await audio.load();
  ui.ljud?.(audio);
  let scale = 1, mobile, mode = null;
  const layout = (next) => {
    mode = next;
    if (mobile) fit();
  };
  const view = { w: 640, h: 480 };
  const fit = () => {
    if (mobile) return mobile.fit(canvas, view, mode);
    const extra = ui.chromeHeight();
    const res = ui.reserve ? ui.reserve() : { w: 0, h: 0 };  // plats för pekknappar
    const s = Math.min((innerWidth - res.w) / view.w, (innerHeight - extra - res.h) / view.h);
    // är ett heltal ändå; annars bråktal med pixelated-skalning, hellre stort än knivskarpt.
    scale = s >= 1 && s - Math.floor(s) < 0.15 ? Math.floor(s) : s;
    canvas.style.width = `${view.w * scale}px`;
    canvas.style.height = `${view.h * scale}px`;
  };
  const ctx = canvas.getContext('2d');
  let game, fusk = null;
  const render = () => {
    game.updateView();
    const instances = game.instances.filter(i => !i.deleted);
    const original = game.viewRect();
    const v = mobile?.camera(canvas, original, instances) || original;
    game.drawView = v;
    try {
      drawRoom(ctx, project, { ...game.roomData, backgrounds: game.backgrounds }, instances, v, (c, i) => {
        if (mobile?.close && i.object_index === mobile.hud) {
          c.save(); c.translate(v.x, v.y); mobile.drawHud(c); c.restore();
          return true;
        }
        return game.drawEvent(c, i);
      });
    } finally { game.drawView = null; }
    if (fusk) fusk.draw(ctx, v);  // ?fusk=1: blockinnehåll, rörmål, FUSK-markören (motor/fusk.js)
  };
  game = new Game(project, canvas, {
    audio, layout, mobile: ui.mobile,
    setCaption: ui.setCaption,
    showMessage: ui.showMessage,
    render: () => render(),
    resize: (w, h) => { view.w = w; view.h = h; canvas.width = w; canvas.height = h; ctx.imageSmoothingEnabled = false; fit(); },
  });
  if (ui.mobile) mobile = new Mobil(game, fit);
  addEventListener('resize', fit);
  if (mobile) window.visualViewport?.addEventListener('resize', fit);
  addEventListener('touchend', () => audio.unlock(), { capture: true, passive: true });

  // tangentbord
  const gameKeys = new Set([32, 37, 38, 39, 40]);
  addEventListener('keydown', (e) => {
    audio.unlock();
    if (game.modal) return;
    const k = vkOf(e);
    if (k === null) return;
    if (gameKeys.has(k)) e.preventDefault();
    if (!game.keys.has(k)) game.pressed.add(k);
    game.keys.add(k);
    game.lastKey = k;
  });
  addEventListener('keyup', (e) => {
    const k = vkOf(e);
    if (k === null) return;
    if (game.keys.delete(k)) game.released.add(k);
  });
  addEventListener('blur', () => { for (const k of game.keys) game.released.add(k); game.keys.clear(); });

  // mus (koordinater i rummet)
  const toRoom = (e) => {
    if (!game.roomData) return;  // Introt har egna pekhändelser innan första rummet finns.
    const r = canvas.getBoundingClientRect();
    const v = mobile?.last || game.viewRect();
    game.mouse.x = Math.floor((e.clientX - r.left) / (r.width / canvas.width)) + v.x;
    game.mouse.y = Math.floor((e.clientY - r.top) / (r.height / canvas.height)) + v.y;
  };
  const btn = (e) => (e.button === 0 ? 1 : e.button === 2 ? 2 : 3);
  // Pekarhändelser i stället för mushändelser: ett tryck på mobilen räknas som ett vänsterklick.
  // Ett kort tryck hålls nere minst ett steg, annars hinner GO!-knappens stegkod inte se det.
  canvas.style.touchAction = 'none';
  canvas.addEventListener('pointermove', toRoom);
  canvas.addEventListener('pointerdown', (e) => { audio.unlock(); toRoom(e); if (game.modal) return; const b = btn(e); game.mouse.buttons.add(b); game.mouse.pressed.add(b); game.mouseDownStep = game.stepCount; });
  addEventListener('pointerup', (e) => {
    const b = btn(e);
    if (game.stepCount > (game.mouseDownStep ?? -1)) game.mouse.buttons.delete(b);
    else setTimeout(() => game.mouse.buttons.delete(b), 70);
  });
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  window.__spel = { game, project };
  // ?fusk=1 (2026-12-15): oändliga liv, ingen topplista, syn på blockens innehåll och rörens mål. Modulen laddas bara då.
  if (new URLSearchParams(location.search).get('fusk') === '1') fusk = (await import('./fusk.js')).installFusk({ game, project, name });
  // ?bana=<rumsnamn> (test, 2026-12-15): spelet börjar i det rummet i stället för det första, utan intro, och börjar
  // om där efter GAME OVER. Rummet behöver inte ligga i banföljden (Goombas Ultimate: ?bana=Provbana).
  const startNamn = new URLSearchParams(location.search).get('bana');
  const startRum = startNamn ? project.rooms.find((r) => r && r.name === startNamn) : null;
  if (startNamn && !startRum) console.warn('[spel] ?bana: inget rum heter', startNamn);
  // Intro (Ultimate): startskärm (för ljudet), sedan filmen. ?intro=0 hoppar över (för test).
  if (project.intro && !startRum && new URLSearchParams(location.search).get('intro') !== '0') {
    game.modal = true;
    const film = new Film({ project, ctx, audio, mobile, resize: (w, h) => { view.w = w; view.h = h; canvas.width = w; canvas.height = h; ctx.imageSmoothingEnabled = false; fit(); } });
    window.__spel.film = film;
    const [w, h] = project.intro.vy || [640, 480];
    film.resize(w, h);
    await waitForStart(ctx, w, h, project.intro.start_text, project.intro, mobile);
    audio.unlock();
    await film.play(project.intro);
    game.modal = false;
  }
  // Ultimate (PLAN_ULTIMATE etapp 6): paus, bonusräkning och topplista. Bara med "ultimate": true i varianten.
  if (project.variant?.ultimate) (await import('./ultimate.js?v=mobil3')).installUltimate({ game, project, canvas, audio, name });
  if (startRum) {
    // Spelet startar som vanligt (spelstart, första rummets kod), sedan direkt till rummet. Motorns egen loadRoom,
    // inte Ultimate-lagrets, så att hoppet aldrig räknas som en klarad bana (bonusräkning).
    const restart = game.restart.bind(game);
    game.restart = () => { restart(); Game.prototype.loadRoom.call(game, startRum.id); window.__spel.ultimate?.nyBana(); };
  }

  // stegloop
  await window.__spel.ultimate?.karta?.vantar;
  const fps = { frames: 0, steps: 0, t: performance.now(), shown: 0, stepsShown: 0 };
  let acc = 0;
  let last = performance.now();
  game.restart();
  render();
  window.__spel.ultimate?.kartaOmFramsteg();
  const tick = (now) => {
    let dt = now - last;
    last = now;
    if (game.modal || now < game.frozenUntil) { acc = 0; requestAnimationFrame(tick); return; }
    const stepMs = 1000 / (game.roomData.speed || 30);
    acc += Math.min(dt, 250);
    let stepped = false;
    let n = 0;
    while (acc >= stepMs && n < 4) {
      game.step();
      fps.steps++;
      acc -= stepMs;
      n++;
      stepped = true;
      if (game.modal || performance.now() < game.frozenUntil) { acc = 0; break; }
    }
    if (n >= 4) acc = 0;
    if (stepped && !game.modal && performance.now() >= game.frozenUntil) { render(); fps.frames++; }
    if (now - fps.t >= 1000) {
      fps.shown = Math.round(fps.frames * 1000 / (now - fps.t));
      fps.stepsShown = Math.round(fps.steps * 1000 / (now - fps.t));
      fps.frames = 0; fps.steps = 0; fps.t = now;
      ui.setFps && ui.setFps(fps.stepsShown, fps.shown);
    }
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  Object.assign(window.__spel, { game, project, fps });
  // Felsökning: window.__skarmbild('namn') sparar canvas till nybygge/felsok/namn.png
  window.__skarmbild = (namn) => fetch(`/__skarmbild/${namn}`, { method: 'POST', body: canvas.toDataURL('image/png') });
  return game;
}
