// Fast ordning i version 1. Varje bit betyder en klarad bana, även om man
// tagit en genväg. De två sista siffrorna fångar felskrivningar.
const rum = ['Bana1', 'W1_2', 'W1_3', 'W1_4', 'W2_1', 'W2_2', 'W2_3', 'W2_4'];

export function skapaKod(klara) {
  const mask = rum.reduce((m, r, i) => klara.has(r) ? m | (1 << i) : m, 0);
  if (!mask) return '';
  const bas = (1000 + mask) * 100;
  return String(bas + 98 - bas % 97);
}

export function lasKod(text) {
  const kod = text.trim().replace(/[\s-]/g, '');
  if (!/^1[0-9]{5}$/.test(kod)) return null;
  const mask = Number(kod.slice(0, 4)) - 1000;
  if (mask < 1 || mask > 255) return null;
  const klara = new Set(rum.filter((r, i) => mask & (1 << i)));
  return skapaKod(klara) === kod ? klara : null;
}

function status(klara) {
  const antal = rum.filter(r => klara.has(r)).length;
  return antal === rum.length ? 'Alla 8 banor klarade!' : antal + ' av 8 banor klarade';
}

export class Sparkod {
  constructor(project) {
    this.key = project.saveKey + 'banor';
    this.klara = new Set();
    this.lasLokalt();
    const id = s => document.getElementById(s);
    this.knapp = id('sparknapp');
    const ruta = this.ruta = id('sparruta'), falt = id('laddakod');
    const besked = id('sparbesked'), kopiera = id('kopierakod');
    this.knapp.onclick = () => {
      this.lasLokalt();
      const kod = skapaKod(this.klara);
      id('kodrad').hidden = !kod;
      id('dinkod').textContent = kod;
      id('sparstatus').textContent = kod ? status(this.klara) : 'Du får en sparkod när du klarat din första bana.';
      id('sparinfo').textContent = this.paus ?
        'När du laddar avslutas den pågående banan och kartan öppnas. Klarade banor behålls.' :
        'Koden flyttar dina klarade banor. Banor du redan klarat här behålls.';
      falt.value = ''; besked.textContent = '';
      kopiera.textContent = 'Kopiera';
      ruta.showModal();
    };
    id('stangspar').onclick = () => ruta.close();
    kopiera.onclick = async () => {
      try {
        await navigator.clipboard.writeText(id('dinkod').textContent);
        kopiera.textContent = 'Kopierad!';
      } catch {
        const val = getSelection();
        val.selectAllChildren(id('dinkod'));
        besked.textContent = 'Kopiera de markerade siffrorna eller skriv av dem.';
      }
    };
    falt.oninput = () => {
      const klara = lasKod(falt.value);
      besked.textContent = klara ? status(klara) : '';
    };
    id('sparform').onsubmit = e => {
      e.preventDefault();
      const nya = lasKod(falt.value);
      if (!nya) {
        besked.textContent = 'Ogiltig sparkod. Kontrollera de sex siffrorna.';
        falt.focus(); falt.select();
        return;
      }
      this.lasLokalt();
      const alla = new Set([...this.klara, ...nya]);
      try {
        localStorage.setItem(this.key, JSON.stringify([...alla]));
      } catch {
        besked.textContent = 'Kunde inte spara. Tillåt lagring i webbläsaren och försök igen.';
        return;
      }
      for (const r of nya) this.klara.add(r);
      ruta.close();
      this.laddad();
    };
    // Enter i formuläret och Esc för att stänga ska inte styra spelet.
    addEventListener('keydown', e => {
      if (ruta.open || (e.target === this.knapp && ['Enter', ' '].includes(e.key))) e.stopImmediatePropagation();
    }, true);
    ruta.addEventListener('close', () => document.getElementById('skarm').focus({preventScroll:true}));
  }

  lasLokalt() {
    try {
      const sparat = JSON.parse(localStorage.getItem(this.key) || '[]');
      if (Array.isArray(sparat)) for (const r of sparat) if (typeof r === 'string') this.klara.add(r);
    } catch {}
  }

  visa(laddad, paus = false) {
    this.laddad = laddad;
    this.paus = paus;
    this.knapp.hidden = !laddad;
  }
}
