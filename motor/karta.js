// Världskartan (Ultimate, 2026-12-22): Goomba går längs stigar mellan banorna, som i Super Mario World.
// Läget 'karta' i Ultimate-lagret (motor/ultimate.js). Data: variantens "karta" (JSON: bild, banor, stigar).
//   Öppnas:   när en bana är klar (efter bonusräkningen), från pausmenyn och vid spelstart om någon bana är klarad.
//   Styrning: pilarna går, hopp/mellanslag/Enter startar banan. Pekskärm: knapparna, eller tryck på en bana.
//   Sparas:   <saveKey>banor = klarade rum (localStorage). ?fusk=1: alla banor öppna, inget sparas.
import { drawText } from './font.js';

const FART = 260;           // bildpunkter per sekund (kartans egna; 90 var för långsamt)
const STIG_S = 0.5;         // så lång tid tar det att rita en ny stig
const T = { liv: 'LIV', bana: 'VÄRLD', start: 'HOPPA = STARTA BANAN', startPek: 'TRYCK PÅ BANAN FÖR ATT STARTA', kort: 'TRYCK PÅ BANAN' };

export class Karta {
  constructor(u, url, pek) {
    Object.assign(this, { u, pek, plats: 0, klara: new Set(), redo: false });
    this.vantar = this.ladda(url).catch((e) => console.warn('[karta] kunde inte laddas', e));
    const sparkod = u.game.ui.sparkod;
    if (sparkod) this.klara = sparkod.klara;
    else try { for (const n of JSON.parse(localStorage.getItem(u.key('banor')) || '[]')) this.klara.add(n); } catch {}
  }
  async ladda(url) {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`${url} ${r.status}`);
    const k = await r.json(), img = new Image();
    img.src = k.bild; await img.decode();
    this.k = k; this.mark = img; this.redo = true;
    this.linjer = k.stigar.map((p) => {
      const ut = [];
      for (let i = 0; i + 1 < p.length; i++) {
        const [a, b] = p[i], [c, d] = p[i + 1], n = Math.round(Math.hypot(c - a, d - b));
        for (let j = 0; j < n; j++) ut.push([a + (c - a) * j / n, b + (d - b) * j / n]);
      }
      ut.push(p[p.length - 1]);
      return ut;
    });
  }
  fusk() { return !!this.u.game.fusk; }
  nr(rum) { return this.k.banor.findIndex((b) => b.rum === rum); }
  klar(i) { return this.fusk() || this.klara.has(this.k.banor[i]?.rum); }
  oppen(i) { return i === 0 || this.klar(i) || this.klar(i - 1); }
  // stig i går från bana i till bana i + 1 och öppnas när bana i är klar
  stigOppen(i) { return i >= 0 && i < this.linjer.length && this.klar(i); }
  harFramsteg() { return this.redo && (this.fusk() || this.k.banor.some((b) => this.klara.has(b.rum))); }

  // Banan rum är klarad: spara. Svar: stigen som just öppnades, eller -1.
  klarad(rum) {
    const i = this.redo ? this.nr(rum) : -1;
    if (i < 0) return -1;
    this.u.game.ui.sparkod?.lasLokalt();  // behåll även banor som laddats i en annan flik
    const ny = !this.klara.has(rum);
    this.klara.add(rum);
    if (!this.fusk()) try { localStorage.setItem(this.u.key('banor'), JSON.stringify([...this.klara])); } catch (e) { console.warn('[karta] kunde inte spara', e); }
    return ny && !this.fusk() && i < this.linjer.length ? i : -1;
  }

  // rum = banan Goomba står vid (utan: den första som inte är klar). nyStig ritas fram.
  visa(rum, nyStig = -1) {
    let i = rum ? this.nr(rum) : -1;
    if (i < 0) { i = this.k.banor.findIndex((b, j) => this.oppen(j) && !this.klar(j)); if (i < 0) i = 0; }
    this.plats = i; this.gang = null; this.kvar = null; this.vand = 1;
    [this.x, this.y] = [this.k.banor[i].x, this.k.banor[i].y];
    this.nyStig = nyStig; this.nyT = 0; this.pop = 0; this.startar = 0;
    this.kamX = this.malKam();
    const a = this.u.audio, s = this.u.project.sounds.find((x) => x && x.name === this.k.musik);
    a.stopAll(); if (s) a.play(s.id, true);
    this.u.open('karta', {});
  }
  malKam() { const vb = this.vb || 350; return Math.max(0, Math.min(this.mark.width - vb, this.x - vb / 2)); }

  ga(mot) {  // ett steg till grannbanan mot = +1 / -1
    const i = mot > 0 ? this.plats : this.plats - 1;
    if (this.gang || this.nyStig >= 0 || this.startar || !this.stigOppen(i)) return false;
    this.gang = { l: this.linjer[i], s: mot > 0 ? 0 : this.linjer[i].length - 1, mot };
    this.u.play('valj');
    return true;
  }
  tangent(k) {
    if (this.startar || this.nyStig >= 0) return;
    const v = { ArrowRight: [1, 0], ArrowLeft: [-1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[k];
    if (v) {
      if (this.gang) return;
      this.kvar = null;
      // stigen som börjar mest åt pilens håll; annars höger = framåt, vänster = bakåt
      let bast = 0, varde = 0.5;
      for (const mot of [1, -1]) {
        const i = mot > 0 ? this.plats : this.plats - 1;
        if (!this.stigOppen(i)) continue;
        const l = this.linjer[i], n = Math.min(24, l.length - 1), a = mot > 0 ? l[0] : l[l.length - 1], b = mot > 0 ? l[n] : l[l.length - 1 - n];
        const d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, p = ((b[0] - a[0]) * v[0] + (b[1] - a[1]) * v[1]) / d;
        if (p > varde) { varde = p; bast = mot; }
      }
      this.ga(bast || v[0]);
      return;
    }
    if (k === ' ' || k === 'Enter' || k === 'z' || k === 'Z') this.starta();
  }
  tryck(x, y) {
    if (this.startar || this.nyStig >= 0) return;
    const s = this.sk || 2, kx = x / s + Math.round(this.kamX), ky = y / s - this.oy;
    let i = -1, nara = 22;
    this.k.banor.forEach((b, j) => { const d = Math.hypot(b.x - kx, b.y - 8 - ky); if (this.oppen(j) && d < nara) { nara = d; i = j; } });
    if (i < 0) return;
    if (i === this.plats && !this.gang) this.starta(); else this.kvar = i;
  }
  starta() {
    if (this.gang || this.startar || !this.oppen(this.plats)) return;
    this.startar = 0.001; this.u.play('ok');
  }
  steg(dt) {
    if (this.nyStig >= 0) {
      const f = this.nyT; this.nyT += dt / STIG_S;
      if (Math.floor(f * 9) !== Math.floor(this.nyT * 9)) this.u.play('tick');
      if (this.nyT >= 1) { this.nyStig = -1; this.pop = 0.35; this.u.play('ok'); }
    } else if (this.pop > 0) this.pop -= dt;
    if (!this.gang && this.kvar !== null && this.nyStig < 0) {
      if (this.kvar === this.plats || !this.ga(this.kvar > this.plats ? 1 : -1)) this.kvar = null;
    }
    if (this.gang) {
      const g = this.gang; g.s += g.mot * FART * dt;
      const n = g.l.length - 1, p = g.l[Math.max(0, Math.min(n, Math.round(g.s)))];
      if (Math.abs(p[0] - this.x) > 0.3) this.vand = p[0] > this.x ? 1 : -1;
      [this.x, this.y] = p;
      if (g.s <= 0 || g.s >= n) { this.plats += g.mot; this.gang = null; const b = this.k.banor[this.plats]; this.x = b.x; this.y = b.y; }
    }
    this.kamX += (this.malKam() - this.kamX) * Math.min(1, dt * 6);
    if (this.startar) { this.startar += dt; if (this.startar > 0.5) this.u.startaBana(this.k.banor[this.plats].rum); }
  }

  // ---------- ritning (allt i kartans egna bildpunkter, sedan skalat) ----------
  oval(c, x, y, rx, ry, f) {
    c.fillStyle = f;
    for (let j = -Math.floor(ry); j <= ry; j++) {
      const b = Math.floor(rx * Math.sqrt(Math.max(0, 1 - (j / ry) ** 2)));
      c.fillRect(Math.round(x) - b, Math.round(y) + j, 2 * b + 1, 1);
    }
  }
  sprite(n) { const s = this.u.project.sprites.find((q) => q && q.name === n); return s && s.images && s.images.length ? s.images : null; }
  rita(c, w, h) {
    if (!this.duk) this.duk = document.createElement('canvas');
    const mobile = this.u.game.ui.mobile, insets = this.u.game.ui.insets;
    const d = this.duk, vb = mobile ? w / 2 : 350, vh = Math.round(vb * h / w);
    if (vb !== this.vb) { this.vb = vb; this.kamX = this.malKam(); }
    const tall = mobile && h >= w;
    const shift = tall ? (insets.top - insets.bottom) / 4 : 0;
    this.oy = mobile ? Math.round((vh - this.mark.height) / 2 + shift) : 0;
    if (d.width !== vb || d.height !== vh) { d.width = vb; d.height = vh; }
    const q = d.getContext('2d'), kx = Math.round(this.kamX); this.sk = w / vb;
    q.setTransform(1, 0, 0, 1, 0, 0); q.fillStyle = '#4088f8'; q.fillRect(0, 0, vb, vh);
    q.setTransform(1, 0, 0, 1, -kx, this.oy);
    // Översta 28 raderna har bara vågor. Låt havet fortsätta utanför öarna.
    for (let y = -28; y + 28 > -this.oy; y -= 28)
      q.drawImage(this.mark, 0, 0, this.mark.width, 28, 0, y, this.mark.width, 28);
    for (let y = this.mark.height; y < vh - this.oy; y += 28)
      q.drawImage(this.mark, 0, 0, this.mark.width, 28, 0, y, this.mark.width, 28);
    q.drawImage(this.mark, 0, 0);
    const t = this.u.t, ny = this.nyStig;
    this.linjer.forEach((l, i) => {
      if (!this.stigOppen(i)) return;
      const p = i === ny ? l.slice(0, Math.ceil(l.length * this.nyT)) : l, bro = this.k.broar?.includes(i);
      for (const [r, f] of [[4, bro ? '#101010' : '#408820'], [3, '#f8e8b0']]) for (const [x, y] of p) this.oval(q, x, y, r, r * 0.8, f);
      if (bro) { q.fillStyle = '#a8764a'; p.forEach(([x, y], n) => { if (n % 6 === 0) q.fillRect(Math.round(x), Math.round(y) - 2, 1, 5); }); }
    });
    this.k.banor.forEach((b, i) => {
      if (!this.oppen(i) || i === ny + 1 && ny >= 0) return;
      const klar = this.klar(i), x = b.x, y = b.y;
      const g = this.pop > 0 && i === this.plats + 1 ? Math.sin(this.pop / 0.35 * Math.PI) * 3 : 0;
      this.oval(q, x, y, 8 + g, 6 + g, '#101010'); this.oval(q, x, y, 7 + g, 5 + g, '#f8f8f8');
      const glod = !klar && Math.floor(t * 2.5) % 2;
      this.oval(q, x, y, 6 + g, 4 + g, klar ? '#3058e0' : glod ? '#f86058' : '#e82830');
      this.oval(q, x - 2, y - 2, 2, 1, klar ? '#88b8f8' : '#f8a090');
    });
    const ga = this.gang && this.sprite('Goomba_go1'), im = ga ? ga[Math.floor(t * 30) % ga.length] : this.sprite('Goomba_stay')?.[0];
    if (im) {
      const hopp = this.startar ? Math.round(Math.abs(Math.sin(Math.min(1, this.startar / 0.35) * Math.PI)) * 14) : 0;
      q.save(); q.translate(Math.round(this.x), Math.round(this.y) + 6 - im.height - hopp);
      if (this.vand < 0) q.scale(-1, 1);
      q.drawImage(im, -Math.floor(im.width / 2), 0); q.restore();
    }
    c.imageSmoothingEnabled = false; c.drawImage(d, 0, 0, w, h);
    // skyltarna
    const s = this.u.s, u = this.u, b = this.k.banor[this.plats];
    if (mobile) {
      const y = tall ? insets.top + 10 : 24;
      u.kantText(c, `${T.bana} ${b.namn}`, w / 2 - 22, y, s, 2, '#ffe640');
      u.kantText(c, `${T.liv} ${u.game.lives}`, w / 2 + 22, y, s, 0);
      if (b.titel) u.kantText(c, b.titel, w / 2, y + 24, s, 1);
    } else {
      u.kantText(c, `${T.bana} ${b.namn}`, 12 * s, 10 * s, s, 0, '#ffe640');
      if (b.titel) u.kantText(c, b.titel, 12 * s, 22 * s, s, 0);
      u.kantText(c, `${T.liv} ${u.game.lives}`, w - 12 * s, 10 * s, s, 2);
    }
    const hint = tall ? h - insets.bottom - 26 : h - 16 * s;
    const prompt = mobile && !tall && w < 820 ? T.kort : this.pek ? T.startPek : T.start;
    if (!this.gang && ny < 0 && !this.startar && Math.floor(t * 1.5) % 3 < 2) u.kantText(c, prompt, w / 2, hint, s, 1);
    if (this.startar > 0.2) {  // cirkeln stängs om Goomba
      const p = Math.min(1, (this.startar - 0.2) / 0.28), cx = (this.x - kx) * this.sk, cy = (this.y - 8 + this.oy) * this.sk;
      c.fillStyle = '#000'; c.beginPath(); c.rect(0, 0, w, h); c.arc(cx, cy, Math.max(0.01, (1 - p) * Math.hypot(w, h)), 0, Math.PI * 2, true); c.fill();
    }
  }
}
