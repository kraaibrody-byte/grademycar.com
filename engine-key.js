// Engine identity from a VIN decode. Shared by phone.html (window.GMCEngineKey) and the
// Node scripts (require), so a complaint's engine and a shopper's engine are told apart
// the same way.
//
// An engine key is its size in liters, plus only what separates it from another engine
// of the same size in that model year:
//   "1.6"              the only 1.6L engine
//   "2.0/D", "2.0/G"   diesel and gas
//   "2.5/HY", "2.5/NH" hybrid and non-hybrid
//   "5.3/=L84"         an engine code from the VIN decode, when same-size engines of the
//                      same kind differ by design (GM's L84 and L82 5.3L V8s)
// The decode fills in diesel and hybrid mostly when they apply, so a blank one counts as
// "no". Turbo is read too ("T"/"NT" segments stay valid) but doesn't split engines: the
// field proved unreliable (see variants()). Engine codes are blank for about two-thirds
// of VINs, so a code only splits engines when nearly every car of that size has one.
(function (root) {
  // The vPIC fields kept for each decoded complaint VIN (scripts/vin-engines.js)
  const ENGINE_FIELDS = ['DisplacementCC', 'DisplacementL', 'EngineCylinders', 'EngineConfiguration',
    'Turbo', 'EngineModel', 'FuelTypePrimary', 'ElectrificationLevel'];
  const data = x => Object.fromEntries(ENGINE_FIELDS.filter(k => x?.[k] && x[k] !== 'Not Applicable').map(k => [k, String(x[k]).trim()]));

  // Same rule as engineText() in phone.html: the cc figure is the most reliable size
  function liters(x) {
    const cc = Number(x?.DisplacementCC) > 0 ? Number(x.DisplacementCC) / 1000 : null;
    const l = Number(x?.DisplacementL) > 0 ? Number(x.DisplacementL) : null;
    const v = cc ?? l;
    return v ? v.toFixed(1) : '';
  }

  // "LM7 Iron" -> LM7, "LFW - VVT, E85 Max" -> LFW, "2ZR-FXE+3JM" -> 2ZR, "IZZ-FE" -> 1ZZ.
  // The part after a dash is a variant of the same engine (FE/FXE) and is dropped. Codes
  // mix letters and digits, except GM's three-letter L codes (LFX); other words (Ford,
  // DOHC, EcoBoost, Triton), sizes and layouts (V6, I4) aren't codes.
  function code(s) {
    const t = String(s || '').toUpperCase().match(/[A-Z0-9][A-Z0-9-]*/);
    if (!t) return '';
    let c = t[0].split('-')[0];
    c = c.replace(/^I([A-Z]{2})$/, '1$1'); // Toyota's 1ZZ, 1NZ typed with a capital I
    c = c.replace(/^([A-Z]\d{2})[A-Z]$/, '$1'); // Toyota's M20A is also written M20
    if (c.length < 2 || c.length > 10 || !/[A-Z]/.test(c)) return '';
    if (!/\d/.test(c) && !/^L[A-Z]{2}$/.test(c)) return '';
    if (/^\d\.\d/.test(c) || /^\d+L$/.test(c) || /^[VW]\d{1,2}$/.test(c) || /^[ILH]\d$/.test(c)) return '';
    return c;
  }

  // What a decode says about its engine
  // Every diesel here is turbocharged, whatever the Turbo field says.
  function attrs(x) {
    const diesel = /diesel/i.test(x?.FuelTypePrimary || '');
    return {
      l: liters(x),
      T: diesel || /^yes/i.test(x?.Turbo || '') ? 'T' : 'NT',
      D: diesel ? 'D' : 'G',
      H: /hev|hybrid/i.test(x?.ElectrificationLevel || '') ? 'HY' : 'NH',
      m: code(x?.EngineModel),
    };
  }

  // How one model year's complaints split into engines. items: [[attrs, complaints], ...].
  // Returns attrs -> key, or null for a car whose engine can't be told apart (an engine
  // code split where its code is missing). A turbo/diesel/hybrid difference splits an
  // engine size only when both sides have at least `share` of its complaints and `min`
  // complaints; a rarer side is mostly decode noise and stays with the main one.
  function variants(items, { share = 0.1, min = 10, codeKnown = 0.75 } = {}) {
    const bySize = {};
    for (const [a, n] of items) if (a.l) (bySize[a.l] ||= []).push([a, n]);
    const plan = {}; // liters -> { dims: [...], main: {T: 'NT', ...}, codes: Map(tagKey -> Set) | null }
    for (const [l, list] of Object.entries(bySize)) {
      const total = list.reduce((s, [, n]) => s + n, 0);
      const dims = [], main = {};
      for (const d of ['D', 'H', 'T']) {
        const c = {};
        for (const [a, n] of list) c[a[d]] = (c[a[d]] || 0) + n;
        const vals = Object.entries(c).sort((x, y) => y[1] - x[1]);
        main[d] = vals[0][0];
        if (vals.length > 1 && vals[1][1] >= min && vals[1][1] / total >= share) dims.push(d);
      }
      // Turbo never splits an engine size on its own. Checked across every graded model
      // year (Nov 2026), each turbo-only split was a decode error (Kia's non-turbo 2.4L GDI
      // reads "T-GDI", a 2010 Jetta 2.5L reads turbo) and Ford leaves it blank on its
      // EcoBoosts; the real turbo differences were diesel vs gas, which `D` already splits.
      if (dims.includes('T')) dims.splice(dims.indexOf('T'), 1);
      // Within each of those, engine codes split only when almost every car has one
      const tagOf = a => dims.map(d => a[d]).join('/');
      const groups = {};
      for (const [a, n] of list) (groups[tagOf(a)] ||= []).push([a, n]);
      const codes = {};
      for (const [tag, g] of Object.entries(groups)) {
        const sum = g.reduce((s, [, n]) => s + n, 0), c = {};
        for (const [a, n] of g) if (a.m) c[a.m] = (c[a.m] || 0) + n;
        const big = Object.entries(c).filter(([, n]) => n >= min && n / sum >= share);
        const covered = big.reduce((s, [, n]) => s + n, 0) / sum;
        if (big.length > 1 && covered >= codeKnown) codes[tag] = new Set(big.map(([k]) => k));
      }
      plan[l] = { dims, main, codes };
    }
    return a => {
      const p = plan[a.l];
      if (!p) return null;
      const tags = p.dims.map(d => a[d]);
      const c = p.codes[tags.join('/')];
      if (c && !c.has(a.m)) return null;
      return [a.l, ...tags, ...(c ? ['=' + a.m] : [])].join('/');
    };
  }

  const KEY_RE = /^(\d{1,2}\.\d)((?:\/(?:T|NT|D|G|HY|NH|=[A-Z0-9]{2,10}))*)$/;
  // Only what an engine is, never what it isn't: a blank Turbo or hybrid field doesn't
  // prove a car has neither, so "2.0L turbo" sits next to plain "2.0L". Gas vs diesel
  // is always filled in, so both get a word.
  const WORDS = { T: 'turbo', D: 'diesel', G: 'gas', HY: 'hybrid' };
  const parse = key => {
    const m = KEY_RE.exec(String(key || ''));
    return m ? { l: m[1], segs: m[2].split('/').filter(Boolean) } : null;
  };

  // "2.0/T" -> "2.0L turbo", "5.4/=TRITON" -> "5.4L (TRITON)"; "" for a malformed key
  function label(key) {
    const k = parse(key);
    if (!k) return '';
    const words = Object.keys(WORDS).filter(s => k.segs.includes(s)).map(s => WORDS[s]);
    const c = k.segs.find(s => s[0] === '=');
    return [`${k.l}L`, ...words].join(' ') + (c ? ` (${c.slice(1)})` : '');
  }

  // Which of a year's engine keys a decoded VIN is: the one key whose size and every
  // distinguishing part agree with it, or null when none or several do
  function match(keys, x) {
    const a = attrs(x);
    if (!a.l) return null;
    const ok = keys.filter(key => {
      const k = parse(key);
      return k && k.l === a.l && k.segs.every(s => (s[0] === '=' ? a.m === s.slice(1) : [a.T, a.D, a.H].includes(s)));
    });
    return ok.length === 1 ? ok[0] : null;
  }

  const api = { ENGINE_FIELDS, data, liters, code, attrs, variants, label, match };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GMCEngineKey = api;
})(typeof window !== 'undefined' ? window : this);
