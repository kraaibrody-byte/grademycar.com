#!/usr/bin/env node
// Turns cached NHTSA complaint counts (scripts/fetch-nhtsa.js) into reliability grades.
//
//   node scripts/grade-from-nhtsa.js [cacheDir] [--report]
//
// Writes <cacheDir>/grades.json:
//   { "<make>/<model>": { model: {engine, transmission, overall, ...}, years: { "2014": {...} } } }
// which upload-grades.js pushes to Firebase.
//
// How a grade is made:
//  1. Complaint rate = complaints per 1,000 cars sold.
//  2. Each model year is ranked only against other cars of the SAME model year
//     (a 2012 Camry vs. every other 2012 car). Older cars pile up more complaints as
//     they wear out and newer ones haven't had time to, so cross-year comparisons
//     would mostly measure age.
//  3. Percentile -> letter on a fixed curve, so grades spread from A to F.
//  4. Overall = 40% engine + 40% transmission + 20% everything else.
//  5. Model grade = the model's average standing over its recent years, ranked
//     against the other models.

const fs = require('fs');
const path = require('path');
const { MODELS, FIRST_YEAR, LAST_YEAR, salesFor } = require('./nhtsa-models');
const { GROUP_NAMES } = require('./fetch-nhtsa');
const { KEYS: THEMES, ISSUE_THEMES, dominantSub } = require('../issue-themes');
const { attrs, variants } = require('../engine-key');

const args = process.argv.slice(2);
const CACHE = path.resolve(args.find(a => !a.startsWith('--')) || path.join(__dirname, '..', '..', 'AI', 'nhtsa-cache'));
const REPORT = args.includes('--report');
const NOW = 2026.75; // complaints are counted up to this point (Oct 2026)

// Model years with fewer complaints than this are treated as "not enough data"
const MIN_COMPLAINTS = 8;

// Mileage at failure per complaint (scripts/mileage-from-nhtsa.js), used to say at what
// mileage each top problem is typically reported. Complaints arrive at whatever mileage
// the cars have reached, so young model years would look like they fail early: only
// years at least MILEAGE_MIN_AGE old, and problems with MILEAGE_MIN mileages, get one.
// Without the bulk-file complaints, a regrade would quietly drop thousands (2000-2004 RAM 1500)
if (!fs.existsSync(path.join(CACHE, 'complaints-bulk'))) {
  console.error('Missing', path.join(CACHE, 'complaints-bulk'), '- run scripts/bulk-complaints.js first');
  process.exit(1);
}
const MILEAGE_FILE = path.join(CACHE, 'mileage.json');
const MILEAGE = fs.existsSync(MILEAGE_FILE) ? JSON.parse(fs.readFileSync(MILEAGE_FILE, 'utf8')) : null;
const MILEAGE_MIN = 30, MILEAGE_MIN_AGE = 6;

// Specific causes each complaint names ("gasket,leak"), from the same script. Lets a
// broad problem show its main cause, e.g. "Blown head gasket" (issue-themes.js `subs`).
const SUBS_FILE = path.join(CACHE, 'subcauses.json');
const SUBCAUSES = fs.existsSync(SUBS_FILE) ? JSON.parse(fs.readFileSync(SUBS_FILE, 'utf8')) : null;

// Engine of each complaint's car, from its partial VIN (scripts/vin-engines.js), told
// apart by size, turbo, diesel, hybrid and engine code (engine-key.js).
// Used for the engine callout: when one engine of a model year draws far more of its
// engine complaints than its share of the cars, the app says so (it doesn't change the
// grade). Sales by engine aren't published, so an engine's share of the cars is
// estimated from its share of the complaints about anything other than the engine or
// transmission, which owners file at roughly the same rate whichever engine they have.
const VINS_FILE = path.join(CACHE, 'vins.json'), DECODE_FILE = path.join(CACHE, 'vin-decode.json');
const ENGINE_OF = (() => {
  if (!fs.existsSync(VINS_FILE) || !fs.existsSync(DECODE_FILE)) return null;
  const vins = JSON.parse(fs.readFileSync(VINS_FILE, 'utf8')), dec = JSON.parse(fs.readFileSync(DECODE_FILE, 'utf8'));
  if (Object.values(dec).some(d => 'l' in d)) {
    console.error('vin-decode.json has decodes from before engine-key.js: run scripts/vin-engines.js again');
    process.exit(1);
  }
  const byPattern = new Map(), out = new Map();
  for (const [id, p] of Object.entries(vins)) {
    if (!dec[p]) continue;
    if (!byPattern.has(p)) { const a = attrs(dec[p]); a.sig = [a.l, a.T, a.D, a.H, a.m].join('|'); byPattern.set(p, a); }
    if (byPattern.get(p).l) out.set(Number(id), byPattern.get(p));
  }
  return out;
})();
const SPLIT = {
  minFleetShare: 0.03, minFleet: 15, // below this an "engine" is mostly mistyped VINs
  minEngine: 60,                     // engine complaints with a known engine, for the year
  minHigh: 30,                       // engine complaints for the engine called out
  high: 1.5, spread: 2.5,            // worst engine: 1.5x its share, and 2.5x the best one's ratio
  none: 1.3,                         // "no engine stands out": every engine under 1.3x its share
  minPe: 0.37,                       // call one out only when the engine grade is B+ or worse
};
const ENGINE_BIT = 1 << GROUP_NAMES.indexOf('engine'), TRANS_BIT = 1 << GROUP_NAMES.indexOf('powertrain');

// Percentile (share of model-years doing better) -> letter. Best first.
const CURVE = [
  [0.15, 'A'], [0.25, 'A-'], [0.37, 'B+'], [0.49, 'B'], [0.60, 'B-'],
  [0.70, 'C+'], [0.79, 'C'], [0.86, 'C-'], [0.94, 'D'], [1.01, 'F'],
];
const letter = p => CURVE.find(([cut]) => p < cut)[1];

// Every complaint for this model/year across all its NHTSA names, each counted once
// (makers file the same complaint under several names, e.g. F-150 cab styles)
function cachedFiles(m, y, kind) {
  const files = [];
  for (const [mk, re] of m.src) {
    const dir = path.join(CACHE, kind, mk);
    if (!fs.existsSync(dir)) continue;
    for (const nm of fs.readdirSync(dir)) {
      if (!re.test(nm.replace(/_/g, '/'))) continue;
      const f = path.join(dir, nm, `${y}.json`);
      if (fs.existsSync(f)) files.push(f);
    }
  }
  return files;
}

function readCounts(m, y) {
  const seen = new Map(); // odiNumber -> [groupBits, themeBits]
  for (const f of cachedFiles(m, y, 'complaints-v3')) {
    for (const [id, bits, themes] of JSON.parse(fs.readFileSync(f, 'utf8'))) {
      const prev = seen.get(id) || [0, 0];
      seen.set(id, [prev[0] | bits, prev[1] | themes]);
    }
  }
  // Complaints the API never returned, from NHTSA's bulk files (scripts/bulk-complaints.js).
  // Only new IDs: one the API has keeps the parts and themes the API gave it.
  const fromApi = new Set(seen.keys());
  for (const f of cachedFiles(m, y, 'complaints-bulk')) {
    for (const [id, bits, themes] of JSON.parse(fs.readFileSync(f, 'utf8'))) {
      if (fromApi.has(id)) continue;
      const prev = seen.get(id) || [0, 0];
      seen.set(id, [prev[0] | bits, prev[1] | themes]);
    }
  }
  if (!seen.size) return null;
  const sum = { total: seen.size, themes: {} };
  const themeMiles = {}, themeSubs = {};
  for (const name of GROUP_NAMES) sum[name] = 0;
  // Which engines this model year has (engine-key.js), from all its complaints' VINs
  const engineOf = (() => {
    if (m.ev || !ENGINE_OF) return () => null;
    const mix = new Map();
    for (const id of seen.keys()) {
      const a = ENGINE_OF.get(Number(id));
      if (a) mix.set(a.sig, [a, (mix.get(a.sig)?.[1] || 0) + 1]);
    }
    const keyOf = variants([...mix.values()]), keys = new Map();
    return id => {
      const a = ENGINE_OF.get(Number(id));
      if (!a) return null;
      if (!keys.has(a.sig)) keys.set(a.sig, keyOf(a));
      return keys.get(a.sig);
    };
  })();
  const byEngine = {}; // engine key -> [engine complaints, complaints about neither engine nor transmission]
  for (const [id, [bits, themes]] of seen) {
    GROUP_NAMES.forEach((name, i) => { if (bits & (1 << i)) sum[name]++; });
    const ek = engineOf(id);
    if (ek) {
      const e = (byEngine[ek] ||= [0, 0]);
      if (bits & ENGINE_BIT) e[0]++;
      else if (!(bits & TRANS_BIT)) e[1]++;
    }
    const mi = MILEAGE?.[id];
    THEMES.forEach((k, i) => {
      if (!(themes & (1 << i))) return;
      sum.themes[k] = (sum.themes[k] || 0) + 1;
      if (mi) (themeMiles[k] ||= []).push(mi);
      if (ISSUE_THEMES[k].subs && SUBCAUSES?.[id]) {
        const c = (themeSubs[k] ||= {});
        for (const sk of SUBCAUSES[id].split(',')) c[sk] = (c[sk] || 0) + 1;
      }
    });
  }
  sum.byEngine = byEngine;
  // Problem types a recall covered for this model year
  let recalled = 0;
  const campaigns = new Set();
  for (const f of cachedFiles(m, y, 'recalls')) {
    for (const [id, themes] of JSON.parse(fs.readFileSync(f, 'utf8'))) { campaigns.add(id); recalled |= themes; }
  }
  sum.recalls = campaigns.size;
  // Top problems: "stall:261:1,head:40:0" (key:complaints:recall issued)
  const ranked = Object.entries(sum.themes).filter(([, n]) => n >= 3).sort((a, b) => b[1] - a[1]);
  const top = ranked.slice(0, 4);
  // Always keep the worst engine/transmission problem: it's the one shown under the grade
  const dt = ranked.find(([k]) => ISSUE_THEMES[k].drivetrain);
  if (dt && !top.includes(dt)) top.push(dt);
  sum.issues = top
    .map(([k, n]) => {
      const sub = themeSubs[k] ? dominantSub(k, themeSubs[k], n) : null;
      return `${k}:${n}:${recalled & (1 << THEMES.indexOf(k)) ? 1 : 0}${sub ? ':' + sub : ''}`;
    }).join(',');
  // Typical mileage for each top problem, in thousands: [25th percentile, median, 75th, complaints with a mileage]
  if (MILEAGE && NOW - y >= MILEAGE_MIN_AGE) {
    const k1 = v => Math.round(v / 1000);
    for (const [k] of top) {
      const a = (themeMiles[k] || []).sort((x, z) => x - z);
      if (a.length < MILEAGE_MIN) continue;
      const q = f => a[Math.min(a.length - 1, Math.floor(f * a.length))];
      (sum.miles ||= {})[k] = [k1(q(0.25)), k1(q(0.5)), k1(q(0.75)), a.length];
    }
  }
  return sum;
}

// Engine callout for one model year:
//  "1.6/T:179:73:41,2.0:47:19:41,2.5:19:2:13" when one engine clearly stands out. Per
//    engine (most common first): its key (engine-key.js), 100 x (share of engine
//    complaints / share of cars), % of engine complaints, % of cars.
//  "none" when there's enough data to tell and no engine has much more than its share.
//  null when there's one engine, too few complaints, or a gap too unclear to say either.
function engineSplit(byEngine) {
  const all = Object.values(byEngine).reduce((s, [, f]) => s + f, 0);
  const valid = Object.entries(byEngine).filter(([, [, f]]) => f >= SPLIT.minFleet && f / all >= SPLIT.minFleetShare);
  if (valid.length < 2) return null;
  const E = valid.reduce((s, [, [e]]) => s + e, 0), F = valid.reduce((s, [, [, f]]) => s + f, 0);
  if (E < SPLIT.minEngine) return null;
  const list = valid.map(([k, [e, f]]) => ({ k, e, ratio: (e / E) / (f / F), es: e / E, fs: f / F }));
  const hi = list.reduce((a, b) => (b.ratio > a.ratio ? b : a)), lo = list.reduce((a, b) => (b.ratio < a.ratio ? b : a));
  if (hi.ratio < SPLIT.none) return 'none';
  if (hi.ratio < SPLIT.high || hi.e < SPLIT.minHigh || hi.ratio < SPLIT.spread * lo.ratio) return null;
  return list.sort((a, b) => b.fs - a.fs)
    .map(x => `${x.k}:${Math.round(100 * x.ratio)}:${Math.round(100 * x.es)}:${Math.round(100 * x.fs)}`).join(',');
}

// Percentile of v within sorted ascending array (0 = best/lowest rate)
function pct(sorted, v) {
  let lo = 0, hi = sorted.length;
  while (lo < hi) { const mid = (lo + hi) >> 1; if (sorted[mid] < v) lo = mid + 1; else hi = mid; }
  let hi2 = lo;
  while (hi2 < sorted.length && sorted[hi2] === v) hi2++;
  return ((lo + hi2) / 2) / sorted.length;
}

// 1. Rates for every model-year with enough data
const rows = [];
for (const m of MODELS) {
  for (let y = FIRST_YEAR; y <= LAST_YEAR; y++) {
    if ((m.from && y < m.from) || (m.to && y > m.to) || m.skip?.includes(y)) continue;
    const c = readCounts(m, y);
    if (!c || c.total < MIN_COMPLAINTS) continue;
    const exposure = salesFor(m, y); // thousand cars sold that model year
    const eng = m.ev ? c.evdrive : c.engine;
    const other = Math.max(c.reliability - Math.max(eng, c.powertrain), 0);
    rows.push({ m, y, c, eng: eng / exposure, trn: c.powertrain / exposure, oth: other / exposure, newish: NOW - y < 3 });
  }
}
if (!rows.length) { console.error('No cached complaint data in', CACHE); process.exit(1); }

const sortNum = a => [...a].sort((x, y) => x - y);
const combine = (pe, pt, po) => 0.4 * pe + 0.4 * pt + 0.2 * po;
// Rank within each model-year cohort
const MIN_COHORT = 15;
const cohorts = {};
for (const r of rows) (cohorts[r.y] ||= []).push(r);
for (const [y, rs] of Object.entries(cohorts)) {
  // Thin cohorts (few models graded that year) borrow neighbours' cars for ranking
  let pool = rs;
  for (let d = 1; pool.length < MIN_COHORT && d < 4; d++) pool = rows.filter(r => Math.abs(r.y - y) <= d);
  const d = { eng: sortNum(pool.map(r => r.eng)), trn: sortNum(pool.map(r => r.trn)), oth: sortNum(pool.map(r => r.oth)) };
  for (const r of rs) {
    r.pe = pct(d.eng, r.eng); r.pt = pct(d.trn, r.trn); r.po = pct(d.oth, r.oth);
    r.score = combine(r.pe, r.pt, r.po);
  }
  const sc = sortNum(pool.map(r => combine(pct(d.eng, r.eng), pct(d.trn, r.trn), pct(d.oth, r.oth))));
  for (const r of rs) r.ps = pct(sc, r.score);
  // Numbers for the app's "Why this grade?" panel: rates per 1,000 sold, the typical
  // (median) rate among the cars it was ranked against, and its place among them
  // (1 = fewest complaints)
  const median = a => a[Math.floor(a.length / 2)];
  const place = (a, v) => a.filter(x => x < v).length + 1;
  const yrs = pool.map(r => r.y);
  for (const r of rs) {
    r.why = {
      er: +r.eng.toFixed(2), tr: +r.trn.toFixed(2), em: +median(d.eng).toFixed(2), tm: +median(d.trn).toFixed(2),
      ek: place(d.eng, r.eng), tk: place(d.trn, r.trn), ok: place(sc, r.score), c: pool.length,
      ...(Math.min(...yrs) !== Math.max(...yrs) ? { p: `${Math.min(...yrs)}-${Math.max(...yrs)}` } : {}),
    };
  }
}

// 2. Grades per model-year and per model
const out = {};
for (const m of MODELS) {
  const mine = rows.filter(r => r.m === m);
  if (!mine.length) { console.warn('no data:', m.key); continue; }
  const years = {};
  for (const r of mine) {
    // A standout engine is only called out when the engine grade isn't already good;
    // "none" is said whatever the grade
    const split = engineSplit(r.c.byEngine);
    const engines = split === 'none' || (split && r.pe >= SPLIT.minPe) ? split : null;
    years[r.y] = {
      engine: letter(r.pe), transmission: letter(r.pt), overall: letter(r.ps),
      complaints: r.c.total, engineComplaints: m.ev ? r.c.evdrive : r.c.engine, transComplaints: r.c.powertrain,
      issues: r.c.issues, recalls: r.c.recalls, why: r.c.miles ? { ...r.why, mi: r.c.miles } : r.why,
      ...(r.newish ? { limited: true } : {}),
      ...(engines ? { engines } : {}),
    };
  }
  // Model grade: average standing over the last ~10 model years people are shopping for
  const recent = mine.filter(r => r.y >= LAST_YEAR - 11 && !r.newish);
  const use = recent.length >= 3 ? recent : mine;
  const avg = k => use.reduce((s, r) => s + r[k], 0) / use.length;
  out[m.key] = {
    avg: { pe: avg('pe'), pt: avg('pt'), ps: avg('ps') },
    model: {
      source: 'nhtsa', years: `${Math.min(...use.map(r => r.y))}-${Math.max(...use.map(r => r.y))}`,
      complaints: use.reduce((s, r) => s + r.c.total, 0),
      ...(m.ev ? { ev: true } : {}),
    },
    years,
  };
}

// Rank models' average standings against each other
const vals = Object.values(out);
const md = { pe: sortNum(vals.map(v => v.avg.pe)), pt: sortNum(vals.map(v => v.avg.pt)), ps: sortNum(vals.map(v => v.avg.ps)) };
for (const v of vals) {
  Object.assign(v.model, { engine: letter(pct(md.pe, v.avg.pe)), transmission: letter(pct(md.pt, v.avg.pt)), overall: letter(pct(md.ps, v.avg.ps)) });
  delete v.avg;
}

fs.writeFileSync(path.join(CACHE, 'grades.json'), JSON.stringify(out, null, 1));
console.log(`Graded ${Object.keys(out).length} models, ${rows.length} model-years -> ${path.join(CACHE, 'grades.json')}`);

if (REPORT) {
  const tally = {};
  for (const v of Object.values(out)) tally[v.model.overall] = (tally[v.model.overall] || 0) + 1;
  console.log('Model overall grades:', CURVE.map(([, l]) => `${l}:${tally[l] || 0}`).join(' '));
  for (const [k, v] of Object.entries(out).sort((a, b) => a[0].localeCompare(b[0]))) {
    const ys = Object.entries(v.years).map(([y, g]) => `${String(y).slice(2)}:${g.engine}/${g.transmission}/${g.overall}`).join(' ');
    console.log(`${k.padEnd(28)} ${v.model.engine}/${v.model.transmission}/${v.model.overall}  | ${ys}`);
  }
  if (!ENGINE_OF) console.log('\nNo engine callouts: run scripts/vin-engines.js first');
  else {
    const all = Object.entries(out).flatMap(([k, v]) => Object.entries(v.years).filter(([, g]) => g.engines).map(([y, g]) => [k, y, g]));
    const calls = all.filter(([, , g]) => g.engines !== 'none');
    console.log(`\n"No engine stands out": ${all.length - calls.length} model years`);
    console.log(`Engine callouts: ${calls.length} model years (engine: x share of cars, % of engine complaints / % of cars)`);
    for (const [k, y, g] of calls) {
      const parts = g.engines.split(',').map(s => { const [ek, x, es, fs] = s.split(':'); return `${ek} ${(x / 100).toFixed(2)}x (${es}/${fs}%)`; });
      console.log(`${k.padEnd(28)} ${y} engine ${g.engine.padEnd(2)} | ${parts.join('  ')}`);
    }
  }
}
