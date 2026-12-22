/**
 * Ersatzschrift für die PDF: Zeichen, die es in den PDF-Standardschriften (Windows-1252) nicht gibt – „Kovačević“,
 * „Yılmaz“, „Łukasz“ –, kommen aus Poppins (SIL Open Font License, `schriften/OFL.txt`; dieselbe Schrift wie in FABRIO).
 * Eingebettet werden nur die gebrauchten Zeichen. Hier steht das Lesen der TrueType-Datei und das Kürzen auf diese
 * Zeichen; geladen wird die Schrift erst, wenn ein Formular sie braucht.
 */

export interface Ersatzschrift {
  name: string;
  /** Nummer des Zeichens in der Schrift; 0 = gibt es nicht */
  glyphe(codepunkt: number): number;
  /** Breite in Tausendstel der Schriftgröße */
  breite(glyphe: number): number;
  /** Maße in Tausendstel: Rahmen, Ober- und Unterlänge */
  masse: { rahmen: [number, number, number, number]; oben: number; unten: number };
  /** Schriftdatei nur mit diesen Zeichen – die Nummern bleiben gleich */
  gekuerzt(glyphen: Iterable<number>): Uint8Array;
}

/** Ersatzschriften für normalen und fetten Text */
export interface Ersatzschriften {
  normal: Ersatzschrift;
  fett: Ersatzschrift;
}

/** Tabellen, die eine in PDF eingebettete TrueType-Schrift braucht */
const TABELLEN = ['cvt ', 'fpgm', 'glyf', 'head', 'hhea', 'hmtx', 'loca', 'maxp', 'prep'];

/** Zuordnung Zeichen → Nummer aus der Tabelle „cmap“ (Formate 4 und 12, Unicode) */
function zeichenTabelle(v: DataView): Map<number, number> {
  const out = new Map<number, number>();
  const n = v.getUint16(2);
  let beste: { rang: number; ab: number; format: number } | null = null;
  for (let i = 0; i < n; i++) {
    const [plattform, art, ab] = [v.getUint16(4 + i * 8), v.getUint16(6 + i * 8), v.getUint32(8 + i * 8)];
    const format = v.getUint16(ab);
    if ((format !== 4 && format !== 12) || !(plattform === 0 || (plattform === 3 && (art === 1 || art === 10)))) continue;
    if (!beste || format > beste.rang) beste = { rang: format, ab, format };
  }
  if (!beste) return out;
  const { ab, format } = beste;
  if (format === 12) {
    const gruppen = v.getUint32(ab + 12);
    for (let g = 0; g < gruppen; g++) {
      const p = ab + 16 + g * 12;
      const [von, bis, erste] = [v.getUint32(p), v.getUint32(p + 4), v.getUint32(p + 8)];
      for (let c = von; c <= bis; c++) out.set(c, erste + c - von);
    }
    return out;
  }
  const doppelt = v.getUint16(ab + 6);
  const ende = ab + 14;
  const anfang = ende + doppelt + 2;
  const versatz = anfang + doppelt;
  const bereich = versatz + doppelt;
  for (let i = 0; i < doppelt; i += 2) {
    const [von, bis, delta, r] = [v.getUint16(anfang + i), v.getUint16(ende + i), v.getUint16(versatz + i), v.getUint16(bereich + i)];
    for (let c = von; c <= bis && c !== 0xffff; c++) {
      const roh = r ? v.getUint16(bereich + i + r + (c - von) * 2) : c;
      const g = r && !roh ? 0 : (roh + delta) & 0xffff;
      if (g) out.set(c, g);
    }
  }
  return out;
}

const pruefsumme = (b: Uint8Array) => {
  let s = 0;
  for (let i = 0; i < b.length; i += 4) s = (s + (((b[i] << 24) | ((b[i + 1] ?? 0) << 16) | ((b[i + 2] ?? 0) << 8) | (b[i + 3] ?? 0)) >>> 0)) >>> 0;
  return s;
};

/** TrueType-Datei lesen */
export function schriftLesen(name: string, datei: Uint8Array): Ersatzschrift {
  const v = new DataView(datei.buffer, datei.byteOffset, datei.byteLength);
  const tabellen = new Map<string, Uint8Array>();
  for (let i = 0; i < v.getUint16(4); i++) {
    const p = 12 + i * 16;
    const ab = v.getUint32(p + 8);
    tabellen.set(String.fromCharCode(...datei.subarray(p, p + 4)), datei.subarray(ab, ab + v.getUint32(p + 12)));
  }
  const sicht = (t: string) => {
    const b = tabellen.get(t);
    if (!b) throw new Error(`Schrift ${name}: Tabelle ${t} fehlt`);
    return new DataView(b.buffer, b.byteOffset, b.byteLength);
  };
  const head = sicht('head');
  const hhea = sicht('hhea');
  const hmtx = sicht('hmtx');
  const loca = sicht('loca');
  const glyf = tabellen.get('glyf')!;
  const anzahl = sicht('maxp').getUint16(4);
  const jeEm = head.getUint16(18);
  const breiten = hhea.getUint16(34);
  const tausendstel = (x: number) => (x * 1000) / jeEm;
  const zeichen = zeichenTabelle(sicht('cmap'));
  const lang = head.getInt16(50) === 1;
  const ort = (g: number) => (lang ? loca.getUint32(g * 4) : loca.getUint16(g * 2) * 2);
  const umriss = (g: number) => glyf.subarray(ort(g), ort(g + 1));

  /** Bestandteile zusammengesetzter Zeichen (č = c + Hatschek) */
  const teile = (g: number): number[] => {
    const b = umriss(g);
    if (b.length < 10) return [];
    const d = new DataView(b.buffer, b.byteOffset, b.byteLength);
    if (d.getInt16(0) >= 0) return [];
    const out: number[] = [];
    let p = 10;
    for (;;) {
      const flags = d.getUint16(p);
      out.push(d.getUint16(p + 2));
      p += 4 + (flags & 1 ? 4 : 2) + (flags & 8 ? 2 : flags & 0x40 ? 4 : flags & 0x80 ? 8 : 0);
      if (!(flags & 0x20)) return out;
    }
  };

  return {
    name,
    glyphe: (c) => zeichen.get(c) ?? 0,
    breite: (g) => tausendstel(hmtx.getUint16(Math.min(g, breiten - 1) * 4)),
    masse: {
      rahmen: [36, 38, 40, 42].map((p) => Math.round(tausendstel(head.getInt16(p)))) as [number, number, number, number],
      oben: Math.round(tausendstel(hhea.getInt16(4))),
      unten: Math.round(tausendstel(hhea.getInt16(6))),
    },
    gekuerzt: (glyphen) => {
      const wahl = new Set<number>([0]);
      const offen = [...glyphen];
      while (offen.length) {
        const g = offen.pop()!;
        if (wahl.has(g) || g >= anzahl) continue;
        wahl.add(g);
        offen.push(...teile(g));
      }
      // Umrisse der übrigen Zeichen leeren, die Nummern bleiben
      const neuLoca = new Uint8Array((anzahl + 1) * 4);
      const locaSicht = new DataView(neuLoca.buffer);
      const stuecke: Uint8Array[] = [];
      let laenge = 0;
      for (let g = 0; g < anzahl; g++) {
        locaSicht.setUint32(g * 4, laenge);
        if (!wahl.has(g)) continue;
        const u = umriss(g);
        const voll = new Uint8Array(Math.ceil(u.length / 4) * 4);
        voll.set(u);
        stuecke.push(voll);
        laenge += voll.length;
      }
      locaSicht.setUint32(anzahl * 4, laenge);
      const neuGlyf = new Uint8Array(laenge);
      stuecke.reduce((o, s) => (neuGlyf.set(s, o), o + s.length), 0);
      const neuHead = tabellen.get('head')!.slice();
      const headSicht = new DataView(neuHead.buffer);
      headSicht.setUint32(8, 0);
      headSicht.setInt16(50, 1);
      const inhalt = TABELLEN.flatMap((t): [string, Uint8Array][] => {
        const b = t === 'glyf' ? neuGlyf : t === 'loca' ? neuLoca : t === 'head' ? neuHead : tabellen.get(t);
        return b ? [[t, b]] : [];
      });
      const kopf = 12 + inhalt.length * 16;
      const out = new Uint8Array(inhalt.reduce((n, [, b]) => n + Math.ceil(b.length / 4) * 4, kopf));
      const o = new DataView(out.buffer);
      const stufe = Math.floor(Math.log2(inhalt.length));
      o.setUint32(0, 0x00010000);
      o.setUint16(4, inhalt.length);
      o.setUint16(6, 16 << stufe);
      o.setUint16(8, stufe);
      o.setUint16(10, inhalt.length * 16 - (16 << stufe));
      let p = kopf;
      let headAb = 0;
      inhalt.forEach(([t, b], i) => {
        const e = 12 + i * 16;
        for (let k = 0; k < 4; k++) out[e + k] = t.charCodeAt(k);
        o.setUint32(e + 4, pruefsumme(b));
        o.setUint32(e + 8, p);
        o.setUint32(e + 12, b.length);
        out.set(b, p);
        if (t === 'head') headAb = p;
        p += Math.ceil(b.length / 4) * 4;
      });
      o.setUint32(headAb + 8, (0xb1b0afba - pruefsumme(out)) >>> 0);
      return out;
    },
  };
}

function ausDatenUrl(url: string): Uint8Array {
  const bin = atob(url.slice(url.indexOf(',') + 1));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

let geladen: Promise<Ersatzschriften> | null = null;

/** Ersatzschriften laden (einmal je Sitzung; nach einem Fehlschlag beim nächsten Mal erneut) */
export function ersatzschriften(): Promise<Ersatzschriften> {
  geladen ??= (async () => {
    const [normal, fett] = await Promise.all([import('./schriften/Poppins-Regular.ttf?inline'), import('./schriften/Poppins-Bold.ttf?inline')]);
    return { normal: schriftLesen('Poppins-Regular', ausDatenUrl(normal.default)), fett: schriftLesen('Poppins-Bold', ausDatenUrl(fett.default)) };
  })().catch((e: unknown) => {
    geladen = null;
    throw e;
  });
  return geladen;
}
