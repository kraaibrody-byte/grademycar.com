#!/usr/bin/env node
// Builds the /reliability/ SEO pages from the live reliability data in Firebase.
//
//   node scripts/build-seo-pages.js
//
// Re-run after changing grades in Firebase, then commit the regenerated files.
// Writes reliability/<slug>/index.html, reliability/<slug>/<year>/index.html (YEAR_PAGES),
// reliability/index.html, sitemap.xml.

const fs = require('fs');
const { parseIssues, headlineIssue, ISSUE_THEMES } = require('../issue-themes');
const path = require('path');

const SITE = 'https://www.grademycar.com';
const DB_URL = 'https://grademycar-default-rtdb.firebaseio.com';
const ROOT = path.join(__dirname, '..');
const OUT = path.join(ROOT, 'reliability');

// Common problems are part of the paid report in the app, so pages only say how
// many we track. Flip to true to publish them (more search content, less to sell).
const SHOW_ISSUES = false;

// Popular models only. [make key, model key, display make, display model]
// Keys must match Firebase; display names are what people search for.
const SEGMENTS = [
  { id: 'compact-cars', name: 'Compact Car', plural: 'compact cars', cars: [
    ['toyota', 'corolla', 'Toyota', 'Corolla'], ['honda', 'civic', 'Honda', 'Civic'],
    ['nissan', 'sentra', 'Nissan', 'Sentra'], ['hyundai', 'elantra', 'Hyundai', 'Elantra'],
    ['kia', 'forte', 'Kia', 'Forte'], ['mazda', 'mazda3', 'Mazda', 'Mazda3'],
    ['volkswagen', 'jetta', 'Volkswagen', 'Jetta'], ['subaru', 'impreza', 'Subaru', 'Impreza'],
    ['nissan', 'versa', 'Nissan', 'Versa'], ['volkswagen', 'golf', 'Volkswagen', 'Golf'],
    ['toyota', 'prius', 'Toyota', 'Prius'], ['ford', 'focus', 'Ford', 'Focus'],
    ['ford', 'fiesta', 'Ford', 'Fiesta'], ['chevrolet', 'cruze', 'Chevrolet', 'Cruze'],
    ['dodge', 'dart', 'Dodge', 'Dart'],
  ]},
  { id: 'midsize-cars', name: 'Midsize Car', plural: 'midsize cars', cars: [
    ['toyota', 'camry', 'Toyota', 'Camry'], ['honda', 'accord', 'Honda', 'Accord'],
    ['nissan', 'altima', 'Nissan', 'Altima'], ['hyundai', 'sonata', 'Hyundai', 'Sonata'],
    ['chevrolet', 'malibu', 'Chevrolet', 'Malibu'], ['kia', 'optima', 'Kia', 'Optima'],
    ['mazda', 'mazda6', 'Mazda', 'Mazda6'], ['ford', 'fusion', 'Ford', 'Fusion'],
    ['volkswagen', 'passat', 'Volkswagen', 'Passat'], ['nissan', 'maxima', 'Nissan', 'Maxima'],
    ['chrysler', '200', 'Chrysler', '200'],
    ['subaru', 'legacy', 'Subaru', 'Legacy'],
  ]},
  { id: 'subcompact-cars', name: 'Subcompact Car', plural: 'subcompact cars', cars: [
    ['toyota', 'yaris', 'Toyota', 'Yaris'], ['honda', 'fit', 'Honda', 'Fit'],
    ['hyundai', 'accent', 'Hyundai', 'Accent'], ['kia', 'rio', 'Kia', 'Rio'],
    ['mini', 'cooper', 'Mini', 'Cooper'],
  ]},
  { id: 'full-size-cars', name: 'Full-Size Car', plural: 'full-size cars', cars: [
    ['toyota', 'avalon', 'Toyota', 'Avalon'], ['chevrolet', 'impala', 'Chevrolet', 'Impala'],
    ['ford', 'taurus', 'Ford', 'Taurus'], ['chrysler', '300', 'Chrysler', '300'],
  ]},
  { id: 'small-suvs', name: 'Subcompact SUV', plural: 'subcompact SUVs', cars: [
    ['honda', 'hr-v', 'Honda', 'HR-V'], ['nissan', 'kicks', 'Nissan', 'Kicks'],
    ['hyundai', 'kona', 'Hyundai', 'Kona'], ['kia', 'seltos', 'Kia', 'Seltos'],
    ['kia', 'soul', 'Kia', 'Soul'], ['chevrolet', 'trailblazer', 'Chevrolet', 'Trailblazer'],
    ['toyota', 'c-hr', 'Toyota', 'C-HR'], ['subaru', 'crosstrek', 'Subaru', 'Crosstrek'],
    ['jeep', 'compass', 'Jeep', 'Compass'], ['buick', 'encore', 'Buick', 'Encore'],
    ['jeep', 'renegade', 'Jeep', 'Renegade'],
  ]},
  { id: 'compact-suvs', name: 'Compact SUV', plural: 'compact SUVs', cars: [
    ['toyota', 'rav4', 'Toyota', 'RAV4'], ['honda', 'cr-v', 'Honda', 'CR-V'],
    ['nissan', 'rogue', 'Nissan', 'Rogue'], ['chevrolet', 'equinox', 'Chevrolet', 'Equinox'],
    ['ford', 'escape', 'Ford', 'Escape'], ['hyundai', 'tucson', 'Hyundai', 'Tucson'],
    ['kia', 'sportage', 'Kia', 'Sportage'], ['mazda', 'cx-5', 'Mazda', 'CX-5'],
    ['subaru', 'forester', 'Subaru', 'Forester'], ['volkswagen', 'tiguan', 'Volkswagen', 'Tiguan'],
    ['jeep', 'cherokee', 'Jeep', 'Cherokee'], ['gmc', 'terrain', 'GMC', 'Terrain'],
    ['toyota', 'venza', 'Toyota', 'Venza'],
    ['jeep', 'liberty', 'Jeep', 'Liberty'], ['mitsubishi', 'outlander', 'Mitsubishi', 'Outlander'],
  ]},
  { id: 'midsize-suvs', name: 'Midsize SUV', plural: 'midsize SUVs', cars: [
    ['toyota', 'highlander', 'Toyota', 'Highlander'], ['honda', 'pilot', 'Honda', 'Pilot'],
    ['ford', 'explorer', 'Ford', 'Explorer'], ['jeep', 'grand cherokee', 'Jeep', 'Grand Cherokee'],
    ['chevrolet', 'traverse', 'Chevrolet', 'Traverse'], ['nissan', 'pathfinder', 'Nissan', 'Pathfinder'],
    ['hyundai', 'santa fe', 'Hyundai', 'Santa Fe'], ['hyundai', 'palisade', 'Hyundai', 'Palisade'],
    ['kia', 'sorento', 'Kia', 'Sorento'], ['kia', 'telluride', 'Kia', 'Telluride'],
    ['subaru', 'outback', 'Subaru', 'Outback'], ['subaru', 'ascent', 'Subaru', 'Ascent'],
    ['mazda', 'cx-9', 'Mazda', 'CX-9'], ['volkswagen', 'atlas', 'Volkswagen', 'Atlas'],
    ['ford', 'edge', 'Ford', 'Edge'], ['nissan', 'murano', 'Nissan', 'Murano'],
    ['honda', 'passport', 'Honda', 'Passport'], ['chevrolet', 'blazer', 'Chevrolet', 'Blazer'],
    ['dodge', 'durango', 'Dodge', 'Durango'], ['gmc', 'acadia', 'GMC', 'Acadia'],
    ['toyota', '4runner', 'Toyota', '4Runner'], ['buick', 'enclave', 'Buick', 'Enclave'],
    ['dodge', 'journey', 'Dodge', 'Journey'],
    ['nissan', 'xterra', 'Nissan', 'Xterra'],
  ]},
  { id: 'full-size-suvs', name: 'Full-Size SUV', plural: 'full-size SUVs', cars: [
    ['chevrolet', 'tahoe', 'Chevrolet', 'Tahoe'], ['chevrolet', 'suburban', 'Chevrolet', 'Suburban'],
    ['ford', 'expedition', 'Ford', 'Expedition'], ['gmc', 'yukon', 'GMC', 'Yukon'],
    ['toyota', 'sequoia', 'Toyota', 'Sequoia'], ['cadillac', 'escalade', 'Cadillac', 'Escalade'],
    ['nissan', 'armada', 'Nissan', 'Armada'], ['lincoln', 'navigator', 'Lincoln', 'Navigator'],
  ]},
  { id: 'off-road', name: 'Off-Road SUV', plural: 'off-road SUVs', cars: [
    ['jeep', 'wrangler', 'Jeep', 'Wrangler'], ['ford', 'bronco', 'Ford', 'Bronco'],
    ['toyota', '4runner', 'Toyota', '4Runner'], ['jeep', 'gladiator', 'Jeep', 'Gladiator'],
    ['nissan', 'xterra', 'Nissan', 'Xterra'], ['lexus', 'gx', 'Lexus', 'GX'],
  ]},
  { id: 'full-size-trucks', name: 'Full-Size Truck', plural: 'full-size trucks', cars: [
    ['ford', 'f-150', 'Ford', 'F-150'], ['chevrolet', 'silverado', 'Chevrolet', 'Silverado'],
    ['dodge', 'ram', 'Ram', '1500'], ['gmc', 'sierra', 'GMC', 'Sierra'],
    ['toyota', 'tundra', 'Toyota', 'Tundra'],
    ['nissan', 'titan', 'Nissan', 'Titan'],
  ]},
  { id: 'midsize-trucks', name: 'Midsize Truck', plural: 'midsize trucks', cars: [
    ['toyota', 'tacoma', 'Toyota', 'Tacoma'], ['ford', 'ranger', 'Ford', 'Ranger'],
    ['chevrolet', 'colorado', 'Chevrolet', 'Colorado'], ['nissan', 'frontier', 'Nissan', 'Frontier'],
    ['jeep', 'gladiator', 'Jeep', 'Gladiator'], ['honda', 'ridgeline', 'Honda', 'Ridgeline'],
    ['gmc', 'canyon', 'GMC', 'Canyon'],
  ]},
  { id: 'minivans', name: 'Minivan', plural: 'minivans', cars: [
    ['toyota', 'sienna', 'Toyota', 'Sienna'], ['honda', 'odyssey', 'Honda', 'Odyssey'],
    ['dodge', 'grand caravan', 'Dodge', 'Grand Caravan'], ['kia', 'carnival', 'Kia', 'Carnival'],
    ['chrysler', 'pacifica', 'Chrysler', 'Pacifica'],
    ['kia', 'sedona', 'Kia', 'Sedona'], ['chrysler', 'town & country', 'Chrysler', 'Town & Country'],
  ]},
  { id: 'vans', name: 'Full-Size Van', plural: 'full-size vans', cars: [
    ['ford', 'transit', 'Ford', 'Transit'],
  ]},
  { id: 'sports-cars', name: 'Sports Car', plural: 'sports cars', cars: [
    ['ford', 'mustang', 'Ford', 'Mustang'], ['chevrolet', 'camaro', 'Chevrolet', 'Camaro'],
    ['dodge', 'charger', 'Dodge', 'Charger'], ['dodge', 'challenger', 'Dodge', 'Challenger'],
    ['subaru', 'wrx', 'Subaru', 'WRX'],
    ['chevrolet', 'corvette', 'Chevrolet', 'Corvette'],
  ]},
  { id: 'luxury', name: 'Luxury Vehicle', plural: 'luxury vehicles', cars: [
    ['lexus', 'rx', 'Lexus', 'RX'], ['lexus', 'es', 'Lexus', 'ES'], ['lexus', 'gs', 'Lexus', 'GS'], ['lexus', 'nx', 'Lexus', 'NX'],
    ['bmw', '3 series', 'BMW', '3 Series'], ['bmw', '5 series', 'BMW', '5 Series'],
    ['bmw', 'x3', 'BMW', 'X3'], ['bmw', 'x5', 'BMW', 'X5'],
    ['mercedes-benz', 'c-class', 'Mercedes-Benz', 'C-Class'], ['mercedes-benz', 'e-class', 'Mercedes-Benz', 'E-Class'],
    ['mercedes-benz', 'glc', 'Mercedes-Benz', 'GLC'], ['mercedes-benz', 'gle', 'Mercedes-Benz', 'GLE'],
    ['acura', 'mdx', 'Acura', 'MDX'], ['acura', 'rdx', 'Acura', 'RDX'], ['acura', 'tlx', 'Acura', 'TLX'],
    ['audi', 'a4', 'Audi', 'A4'], ['audi', 'q5', 'Audi', 'Q5'],
    ['audi', 'a3', 'Audi', 'A3'], ['audi', 'a5', 'Audi', 'A5'], ['audi', 'a6', 'Audi', 'A6'], ['audi', 'q7', 'Audi', 'Q7'],
    ['bmw', 'x1', 'BMW', 'X1'], ['lexus', 'is', 'Lexus', 'IS'], ['lexus', 'gx', 'Lexus', 'GX'],
    ['mercedes-benz', 's-class', 'Mercedes-Benz', 'S-Class'], ['mercedes-benz', 'cla', 'Mercedes-Benz', 'CLA'],
    ['volvo', 'xc90', 'Volvo', 'XC90'], ['volvo', 'xc60', 'Volvo', 'XC60'], ['porsche', 'cayenne', 'Porsche', 'Cayenne'],
    ['cadillac', 'xt5', 'Cadillac', 'XT5'], ['cadillac', 'srx', 'Cadillac', 'SRX'], ['cadillac', 'cts', 'Cadillac', 'CTS'],
    ['land rover', 'range rover', 'Land Rover', 'Range Rover'], ['infiniti', 'g35', 'Infiniti', 'G35'],
    ['infiniti', 'g37', 'Infiniti', 'G37'], ['acura', 'tl', 'Acura', 'TL'],
  ]},
  { id: 'electric', name: 'Electric Vehicle', plural: 'electric vehicles', cars: [
    ['tesla', 'model 3', 'Tesla', 'Model 3'], ['tesla', 'model y', 'Tesla', 'Model Y'],
    ['tesla', 'model s', 'Tesla', 'Model S'], ['tesla', 'model x', 'Tesla', 'Model X'],
  ]},
];

// One page per model year ("2017 GMC Acadia reliability"), for people shopping a specific car.
// Phase 1 (2026-12-01): the most-shopped models, years with full data in this range only.
// Phase 2: widen MODELS (or set it to null for every model) once Search Console shows these
// pages getting impressions. Recent "limited data" years never get a page; their grade moves.
// Phase 2 (2026-12-06): every model (models: null). PHASE1 is kept for reference.
const PHASE1 = new Set([
    'toyota/camry', 'toyota/corolla', 'toyota/rav4', 'toyota/highlander', 'toyota/tacoma', 'toyota/4runner',
    'toyota/sienna', 'toyota/tundra', 'toyota/prius',
    'honda/civic', 'honda/accord', 'honda/cr-v', 'honda/pilot', 'honda/odyssey',
    'ford/f-150', 'ford/escape', 'ford/explorer', 'ford/fusion', 'ford/focus', 'ford/edge',
    'chevrolet/silverado', 'chevrolet/equinox', 'chevrolet/malibu', 'chevrolet/traverse', 'chevrolet/tahoe', 'chevrolet/cruze',
    'gmc/sierra', 'gmc/acadia', 'gmc/terrain', 'dodge/ram', 'dodge/grand caravan',
    'nissan/altima', 'nissan/rogue', 'nissan/sentra', 'nissan/pathfinder',
    'hyundai/elantra', 'hyundai/sonata', 'hyundai/tucson', 'hyundai/santa fe',
    'kia/optima', 'kia/sorento', 'kia/sportage', 'kia/soul', 'kia/forte',
    'jeep/wrangler', 'jeep/grand cherokee', 'jeep/cherokee',
    'subaru/outback', 'subaru/forester', 'mazda/cx-5', 'volkswagen/jetta',
]);
const YEAR_PAGES = { from: 2008, to: 2022, models: null };
// Growth beyond YEAR_PAGES (owner, 2026-12-25: as much content as possible, ordered by search demand).
// These models also get year pages for YEAR_GROWTH.years, but only years with a real grade: never "limited
// data", never fewer than minComplaints. Models are in demand order (most popular first, then most NHTSA
// complaints); the weekly SEO run appends the next models, about 500 new pages a run.
const YEAR_GROWTH = {
  years: [2023, 2024, 2007, 2006, 2005, 2004, 2003, 2002, 2001, 2000],
  minComplaints: 8,
  models: new Set([
    'toyota/camry', 'honda/civic', 'honda/cr-v', 'toyota/rav4', 'ford/f-150', 'chevrolet/silverado',
    'honda/accord', 'toyota/corolla', 'nissan/altima', 'chevrolet/equinox', 'ford/explorer', 'ford/escape',
    'nissan/rogue', 'toyota/tacoma', 'jeep/wrangler', 'jeep/grand cherokee', 'toyota/highlander', 'gmc/sierra',
    'dodge/ram', 'honda/pilot', 'toyota/tundra', 'toyota/4runner', 'jeep/cherokee', 'hyundai/elantra',
    'hyundai/sonata', 'kia/sorento', 'kia/sportage', 'hyundai/tucson', 'subaru/outback', 'subaru/forester',
    'chevrolet/malibu', 'ford/fusion', 'honda/odyssey', 'toyota/sienna', 'chevrolet/tahoe', 'ford/edge',
    'nissan/sentra', 'mazda/cx-5', 'toyota/prius', 'chevrolet/traverse', 'ford/focus', 'chrysler/town & country',
    'dodge/durango', 'dodge/grand caravan', 'bmw/3 series', 'volkswagen/jetta', 'hyundai/santa fe', 'jeep/liberty',
    'ford/taurus', 'gmc/yukon', 'kia/optima', 'ford/mustang', 'chevrolet/impala', 'ford/expedition',
    'volkswagen/passat', 'mercedes-benz/c-class', 'chrysler/300', 'nissan/pathfinder', 'nissan/murano', 'dodge/charger',
    'chevrolet/suburban', 'kia/soul', 'gmc/acadia', 'nissan/maxima', 'mercedes-benz/e-class', 'ford/ranger',
    'chrysler/pacifica', 'tesla/model 3', 'chevrolet/corvette', 'jeep/compass', 'bmw/5 series', 'tesla/model y',
    'bmw/x5', 'chevrolet/colorado', 'nissan/versa', 'tesla/model s', 'cadillac/srx',
  ]),
};
const hasYearPage = (car, x) => {
  if (!x || x.l) return false;
  const key = `${car.make}/${car.model}`;
  if (x.y >= YEAR_PAGES.from && x.y <= YEAR_PAGES.to) return !YEAR_PAGES.models || YEAR_PAGES.models.has(key);
  return YEAR_GROWTH.years.includes(x.y) && (x.n || 0) >= YEAR_GROWTH.minComplaints && YEAR_GROWTH.models.has(key);
};
const yearUrl = (car, y) => `/reliability/${car.slug}/${y}/`;

const SCORE = { 'A+': 97, 'A': 93, 'A-': 88, 'B+': 83, 'B': 78, 'B-': 73, 'C+': 68, 'C': 63, 'C-': 58, 'D+': 53, 'D': 48, 'D-': 43, 'F': 30 };
const score = g => SCORE[g] ?? 60;
const tone = g => { const s = score(g); return s >= 80 ? 'good' : s >= 65 ? 'ok' : 'bad'; };
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const slugify = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const miles = n => Number(n).toLocaleString('en-US');
const ordinal = n => { const s = ['th', 'st', 'nd', 'rd'], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); };
const article = g => /^[AEF]/.test(g) ? 'an' : 'a';

function verdict(g) {
  const s = score(g);
  if (s >= 88) return 'Excellent reliability';
  if (s >= 78) return 'Above-average reliability';
  if (s >= 68) return 'Average reliability';
  if (s >= 55) return 'Below-average reliability';
  return 'Poor reliability';
}

async function loadData() {
  const r = await fetch(`${DB_URL}/reliability.json`);
  if (!r.ok) throw new Error(`Firebase fetch failed: ${r.status}`);
  return r.json();
}

// One entry per unique car; a car can sit in more than one segment (4Runner, WRX, Gladiator)
function collectCars(data) {
  const cars = new Map();
  for (const seg of SEGMENTS) {
    for (const [make, model, makeName, modelName] of seg.cars) {
      const key = `${make}/${model}`;
      const rating = data[make]?.grades?.[model];
      if (!rating?.overall) { console.warn(`skip ${key}: no grade in Firebase`); continue; }
      if (!cars.has(key)) {
        cars.set(key, {
          make, model, makeName, modelName,
          name: `${makeName} ${modelName}`,
          slug: slugify(`${makeName} ${modelName}`),
          rating, life: data[make]?.lifespan?.[model] || null,
          years: data[make]?.years?.[model] || null, segments: [],
        });
      }
      cars.get(key).segments.push(seg);
    }
  }
  return cars;
}

function rankIn(seg, car, cars) {
  const peers = seg.cars.map(([mk, md]) => cars.get(`${mk}/${md}`)).filter(Boolean);
  const sorted = [...peers].sort((a, b) => score(b.rating.overall) - score(a.rating.overall));
  const mine = score(car.rating.overall);
  return { rank: sorted.findIndex(p => score(p.rating.overall) === mine) + 1, total: peers.length, sorted };
}

function head({ title, description, canonical, jsonld }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
<link rel="canonical" href="${canonical}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="GradeMyCar">
<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${canonical}">
<meta property="og:image" content="${SITE}/icon128.png">
<meta name="twitter:card" content="summary">
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="192x192" href="/favicon-192.png">
<link rel="apple-touch-icon" href="/apple-touch-icon.png">
<link rel="stylesheet" href="/reliability/style.css">
<script defer src="/attribution.js"></script>
<script type="module" src="/reliability/track.js"></script>
${jsonld.map(j => `<script type="application/ld+json">${JSON.stringify(j)}</script>`).join('\n')}
</head>
<body>
<header class="top"><div class="wrap">
  <a class="logo" href="/"><img src="/reliability/logo.png" alt="" width="32" height="32"><b>Grade<span>MyCar</span></b></a>
  <a class="topcta" href="/phone.html?src=seo_nav">Grade a car</a>
</div></header>
`;
}

const FOOT = `<footer class="foot"><div class="wrap">
  <p>Grades are estimates for a make and model across model years, not a specific vehicle. Always get a pre-purchase inspection and check open recalls by VIN.</p>
  <p><a href="/">Home</a> · <a href="/reliability/">All reliability grades</a> · <a href="/phone.html?src=seo_foot">Grade a car</a> · <a href="/privacy.html">Privacy</a> · <a href="/terms.html">Terms</a></p>
</div></footer>
</body>
</html>
`;

function yearPicker(car, src) {
  const now = new Date().getFullYear();
  // Only offer years the model was sold, when we know them (Focus ended in 2018)
  const graded = Object.keys(car.years || {}).map(Number);
  const first = graded.length ? Math.min(2000, ...graded) : 2000;
  const lastGraded = graded.length ? Math.max(...graded) : now + 1;
  const last = lastGraded >= now - 3 ? now + 1 : lastGraded;
  const pick = Math.min(now - 4, last);
  const years = [];
  for (let y = last; y >= first; y--) years.push(`<option value="${y}"${y === pick ? ' selected' : ''}>${y}</option>`);
  return `<form class="picker" action="/phone.html" method="get">
    <input type="hidden" name="make" value="${esc(car.make)}">
    <input type="hidden" name="model" value="${esc(car.model)}">
    <input type="hidden" name="src" value="${src}">
    <label>Model year <select name="year">${years.join('')}</select></label>
    <button type="submit">Grade my ${esc(car.modelName)}</button>
  </form>`;
}

function carPage(car, cars) {
  const { rating, life, name } = car;
  const seg = car.segments[0];
  const { rank, total, sorted } = rankIn(seg, car, cars);
  const eng = rating.engine, trn = rating.transmission, ovr = rating.overall;
  const v = verdict(ovr);
  const ev = !!rating.ev;
  const ENG = ev ? 'motor and battery' : 'engine', TRN = ev ? 'drivetrain' : 'transmission';

  let weak = '';
  if (eng && trn && score(eng) - score(trn) >= 10) weak = ev
    ? `The drivetrain (${trn}) is its weaker area, so listen for clunks and whine on a test drive.`
    : `The transmission (${trn}) is the weaker of its two major components, so ask for transmission service records and pay close attention to shifting on a test drive.`;
  else if (eng && trn && score(trn) - score(eng) >= 10) weak = ev
    ? `The motor and battery (${eng}) are its weaker area, so check battery health and charging history before buying.`
    : `The engine (${eng}) is the weaker of its two major components, so ask for oil-change records and have a mechanic check for leaks and oil consumption.`;
  else if (eng && trn && score(eng) < 68 && score(trn) < 68) weak = `Both its ${ENG} (${eng}) and ${TRN} (${trn}) grade poorly, so a pre-purchase inspection by a mechanic is a must.`;
  else if (eng && trn) weak = `Its ${ENG} (${eng}) and ${TRN} (${trn}) grade about the same, so neither stands out as a weak point.`;

  // Per-year grades (NHTSA-graded models only)
  const yearList = Object.entries(car.years || {}).map(([y, g]) => ({ y: +y, ...g })).sort((a, b) => a.y - b.y);
  const solid = yearList.filter(x => !x.l);
  // "Best years" names at most 3 (highest grade first, then the newest, since shoppers
  // mostly buy newer); listing every A-range year made Google's snippet a wall of years
  const bestAll = solid.filter(x => score(x.o) >= 88);
  const best = [...bestAll].sort((a, b) => score(b.o) - score(a.o) || b.y - a.y).slice(0, 3).map(x => x.y).sort((a, b) => a - b);
  const bestMore = bestAll.length - best.length;
  const avoid = solid.filter(x => score(x.o) < 58).sort((a, b) => score(a.o) - score(b.o));
  const topIssue = x => headlineIssue(parseIssues(x.i));
  // "2012-2018 (transmission slipping / rough shifting), 2020 (stalling / loss of power)":
  // consecutive years with the same top problem are merged into one range
  const avoidSummary = xs => {
    const runs = [];
    for (const x of [...xs].sort((a, b) => a.y - b.y)) {
      const label = topIssue(x)?.label.toLowerCase() || '';
      const last = runs[runs.length - 1];
      if (last && last.label === label && x.y === last.to + 1) last.to = x.y;
      else runs.push({ from: x.y, to: x.y, label });
    }
    const parts = runs.map(r => `${r.from === r.to ? r.from : `${r.from}–${r.to}`}${r.label ? ` (${r.label})` : ''}`);
    return parts.length > 1 ? `${parts.slice(0, -1).join(', ')} and ${parts[parts.length - 1]}` : parts[0];
  };
  const yearsList = ys => ys.length > 1 ? `${ys.slice(0, -1).join(', ')} and ${ys[ys.length - 1]}` : String(ys[0]);
  const source = rating.source === 'nhtsa'
    ? `Grades are based on ${rating.complaints ? miles(rating.complaints) + ' ' : ''}owner complaints filed with NHTSA for the ${rating.years} model years, adjusted for how many were sold.`
    : '';

  const rankLine = total > 1
    ? `It ranks ${ordinal(rank)} of ${total} ${seg.plural} we grade.`
    : '';
  const summary = `The ${name} earns ${article(ovr)} ${ovr} overall reliability grade from GradeMyCar, with ${article(eng)} ${eng} for its ${ENG} and ${article(trn)} ${trn} for its ${TRN}. ${rankLine} ${weak} ${source}`.replace(/\s+/g, ' ').trim();

  // Lifespan figures are hand-made model-level estimates with no recorded source, so
  // pages call them estimates and leave out the unsourced extras (top mileage, % reaching 250k)
  const lifeAnswer = life?.avgLifespan
    ? `We estimate a well-maintained ${name} lasts around ${miles(life.avgLifespan)} miles. That's a rough figure for the model across all years, not measured for each model year, so check the grade for the year you're looking at.`
    : null;

  const faqs = [
    [`Is the ${name} reliable?`, `${v}. ${summary}`],
    [`Is the ${name} ${TRN} reliable?`, `GradeMyCar grades the ${name} ${TRN} ${article(trn)} ${trn} (${verdict(trn).toLowerCase()}). Reliability varies by model year, so grade the specific year you're looking at.`],
    [`Is the ${name} ${ENG} reliable?`, `GradeMyCar grades the ${name} ${ENG} ${article(eng)} ${eng} (${verdict(eng).toLowerCase()}).`],
  ];
  if (yearList.length) {
    faqs.splice(1, 0,
      [`What are the best years for the ${name}?`, best.length
        ? `Based on NHTSA owner complaints, the most reliable ${name} model years are ${yearsList(best)}${bestMore > 0 ? ` (${bestMore} other year${bestMore > 1 ? 's' : ''} also grade${bestMore > 1 ? '' : 's'} A- or better)` : ''}.${avoid.length ? ` Years to avoid: ${yearsList(avoid.map(x => x.y).sort())}.` : ''}`
        : `No ${name} model year stands out as exceptionally reliable in NHTSA owner complaints. The best-graded years are ${yearsList([...solid].sort((a, b) => score(b.o) - score(a.o)).slice(0, 3).map(x => x.y).sort())}.`],
      [`What ${name} years should I avoid?`, avoid.length
        ? `Based on NHTSA owner complaints, the ${name} years to be most careful with are ${yearsList(avoid.map(x => x.y).sort())}. ${avoid.slice(0, 2).map(x => { const t = topIssue(x); return `The ${x.y} grades ${article(x.o)} ${x.o} overall (${ENG} ${x.e}, ${TRN} ${x.t})${t ? `, and its ${t.heading === 'Most complaints' ? 'most common complaint' : 'top engine/transmission problem'} is ${t.label.toLowerCase()}${t.recall ? ', which a recall covers' : ''}` : ''}.`; }).join(' ')}`
        : `No ${name} model year stands out as a problem year in NHTSA owner complaints.`]);
  }
  if (lifeAnswer) faqs.splice(1, 0, [`How many miles will a ${name} last?`, lifeAnswer]);

  const issues = life?.commonIssues || [];
  const issuesBlock = issues.length
    ? SHOW_ISSUES
      ? `<section class="card"><h2>Known ${esc(name)} problems</h2><ul>${issues.map(i => `<li>${esc(i)}</li>`).join('')}</ul></section>`
      : `<section class="card teaser"><h2>Known ${esc(name)} problems</h2>
         <p>We track ${issues.length} known problem area${issues.length > 1 ? 's' : ''} for the ${esc(name)}, including which model years they affect. They're in the full report, along with miles remaining and a deal score for the car you're looking at.</p>
         <a class="btn" href="/phone.html?year=${new Date().getFullYear() - 4}&make=${encodeURIComponent(car.make)}&model=${encodeURIComponent(car.model)}&src=seo_issues">See ${esc(car.modelName)} problems</a></section>`
    : '';

  const yearBlock = yearList.length ? `<section class="card years"><h2>${esc(name)} reliability by year</h2>
    <p>Overall grade for each model year, from owner complaints filed with NHTSA. Tap a year to see its full grade.</p>
    <div class="ygrid">${yearList.map(x => `<a class="yr ${tone(x.o)}${x.l ? ' lim' : ''}"${topIssue(x) ? ` title="${esc(topIssue(x).heading)}: ${esc(topIssue(x).label)}"` : ''} href="${hasYearPage(car, x) ? yearUrl(car, x.y) : `/phone.html?year=${x.y}&make=${encodeURIComponent(car.make)}&model=${encodeURIComponent(car.model)}&src=seo_year`}"><span>${x.y}</span><b>${esc(x.o)}</b></a>`).join('')}</div>
    ${best.length ? `<p class="yl"><b class="good-t">Best years:</b> ${yearsList(best)}</p>` : ''}
    ${avoid.length ? `<p class="yl"><b class="bad-t">Years to avoid:</b> ${esc(avoidSummary(avoid))}</p>` : ''}
    ${yearList.some(x => x.l) ? '<p class="note">Faded years are recent, so fewer complaints have come in. Their grades may change.</p>' : ''}
  </section>` : '';

  const lifeBlock = life?.avgLifespan ? `<section class="card"><h2>How long does the ${esc(name)} last?</h2>
    <div class="stats">
      <div><b>${miles(life.avgLifespan)}</b><span>Estimated lifespan (miles)</span></div>
    </div>
    <p class="note">A rough estimate for the model across all years, not measured for each model year.</p></section>` : '';

  const compare = car.segments.map(s => {
    const r = rankIn(s, car, cars);
    return `<section class="card"><h2>${esc(name)} vs. other ${esc(s.plural)}</h2>
    <table class="cmp"><thead><tr><th>Model</th><th>Engine</th><th>Trans.</th><th>Overall</th></tr></thead><tbody>
    ${r.sorted.map(p => `<tr${p === car ? ' class="me"' : ''}><td>${p === car ? esc(p.name) : `<a href="/reliability/${p.slug}/">${esc(p.name)}</a>`}</td>
      <td><span class="g ${tone(p.rating.engine)}">${esc(p.rating.engine || '—')}</span></td>
      <td><span class="g ${tone(p.rating.transmission)}">${esc(p.rating.transmission || '—')}</span></td>
      <td><span class="g ${tone(p.rating.overall)}">${esc(p.rating.overall)}</span></td></tr>`).join('\n')}
    </tbody></table>
    <p class="more"><a href="/reliability/#${s.id}">Most reliable ${esc(s.plural)} →</a></p></section>`;
  }).join('\n');

  const canonical = `${SITE}/reliability/${car.slug}/`;
  const title = yearList.length
    ? `${name} Best & Worst Years: Reliability Graded A–F by Year | GradeMyCar`
    : `${name} Reliability: ${ovr} Grade, Engine ${eng}, Transmission ${trn} | GradeMyCar`;
  // Lead with what searchers ask ("is it reliable", "best years"), then which years to buy and avoid
  const description = yearList.length && (best.length || avoid.length)
    ? `Is the ${name} reliable? Overall ${ovr} from NHTSA owner complaints. ${best.length ? `Best years: ${yearsList(best)}. ` : ''}${avoid.length ? `Avoid: ${yearsList(avoid.map(x => x.y).sort())}. ` : ''}See the grade for every model year free.`
    : `Is the ${name} reliable? It gets ${article(ovr)} ${ovr} overall: ${eng} ${ENG}, ${trn} ${TRN}${life?.avgLifespan ? `, about ${miles(life.avgLifespan)}-mile lifespan` : ''}. Compare it to other ${seg.plural} and grade any model year free.`;
  const jsonld = [
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Reliability Grades', item: `${SITE}/reliability/` },
      { '@type': 'ListItem', position: 2, name: `${name} Reliability`, item: canonical },
    ]},
    { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) },
  ];

  return head({ title, description, canonical, jsonld }) + `<main class="wrap">
  <nav class="crumbs"><a href="/reliability/">Reliability grades</a> › <a href="/reliability/#${seg.id}">${esc(seg.plural[0].toUpperCase() + seg.plural.slice(1))}</a> › ${esc(name)}</nav>
  <h1>${esc(name)} Reliability Grade</h1>
  <div class="row top-row">
  <section class="hero">
    <div class="big ${tone(ovr)}"><b>${esc(ovr)}</b><span>Overall</span></div>
    <div class="side">
      <p class="verdict ${tone(ovr)}">${esc(v)}</p>
      <div class="pair">
        <div><span>${ev ? 'Motor &amp; Battery' : 'Engine'}</span><b class="g ${tone(eng)}">${esc(eng)}</b></div>
        <div><span>${ev ? 'Drivetrain' : 'Transmission'}</span><b class="g ${tone(trn)}">${esc(trn)}</b></div>
      </div>
    </div>
  </section>
  <section class="card cta">
    <h2>Grade a specific ${esc(name)}</h2>
    <p>Reliability changes from year to year. Pick a model year to see its grade, then add mileage and price to get a deal score and estimated miles remaining.</p>
    ${yearPicker(car, 'seo_page')}
  </section>
  </div>
  <p class="lede">${esc(summary)}</p>
  ${yearBlock}

  <div class="row">${lifeBlock}${issuesBlock}</div>
  <div class="row">
  <div class="col">${compare}
  <section class="card"><h2>Own a ${esc(name)}?</h2>
    <p>Tell other buyers how yours has held up: mileage, engine, and any problems with what they cost to fix. It takes about a minute, and your first car earns a free full report.</p>
    <a class="btn" href="/phone.html?rate=1&make=${encodeURIComponent(car.make)}&model=${encodeURIComponent(car.model)}&src=seo_rate">Rate your ${esc(car.modelName)}</a></section></div>
  <section class="card faq"><h2>${esc(name)} reliability FAQ</h2>
    ${faqs.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join('\n')}
  </section>
  </div>
</main>
` + FOOT;
}

// ── YEAR PAGES ───────────────────────────────────────────────────────────────
// "When problems show up" range for this year's main engine/transmission problem, from
// x.mi[key] = [low, median, high, count] (thousands of miles), as in the app's free preview
function riskFor(x) {
  const mi = x.x?.mi;
  if (!mi) return null;
  const issues = parseIssues(x.i);
  let top = headlineIssue(issues);
  if (top && !mi[top.key]) top = issues.find(i => mi[i.key] && ISSUE_THEMES[i.key].drivetrain) || null;
  if (!top || !mi[top.key]) return null;
  const [lo, mid, hi] = mi[top.key];
  return { ...top, lo, mid, hi };
}

const STORE = 'https://chromewebstore.google.com/detail/foolhnigdopgfnmglidodoiopkhconcn?utm_source=seo_year_page';

function yearPage(car, x, cars) {
  const { y } = x;
  const name = `${y} ${car.name}`;
  const ev = !!car.rating.ev;
  const ENG = ev ? 'motor and battery' : 'engine', TRN = ev ? 'drivetrain' : 'transmission';
  const all = Object.entries(car.years || {}).map(([yy, g]) => ({ y: +yy, ...g })).sort((a, b) => a.y - b.y);
  const solid = all.filter(z => !z.l);
  const v = verdict(x.o);
  const top = headlineIssue(parseIssues(x.i));
  const risk = riskFor(x);
  // The paid report lists every stored problem; the free preview already shows the first
  const more = parseIssues(x.i).length > 1;
  // What the $ report adds beyond the free screen and preview, only what this year has data for
  const paid = [!risk && more && 'more of the reported problems with what to check',
    car.life?.avgLifespan && 'estimated miles remaining', risk && 'how this mileage compares with when owners report problems',
    'a deal score once you add the price'].filter(Boolean);
  const paidAdds = `${paid.slice(0, -1).join(', ')}${paid.length > 1 ? ' and ' : ''}${paid[paid.length - 1]}`;

  // Where this year sits among the model's other years
  const better = solid.filter(z => score(z.o) > score(x.o)).length;
  const place = better === 0 ? `one of the best-graded ${car.name} years`
    : better >= solid.length - 2 ? `one of the worst-graded ${car.name} years`
    : `ranked ${ordinal(better + 1)} of the ${solid.length} ${car.name} years we grade (1st is the most reliable)`;

  // Neighbors and the best nearby alternative (within 3 years, clearly better)
  const prev = car.years?.[y - 1] ? { y: y - 1, ...car.years[y - 1] } : null;
  const next = car.years?.[y + 1] ? { y: y + 1, ...car.years[y + 1] } : null;
  const alt = solid.filter(z => z.y !== y && Math.abs(z.y - y) <= 3 && score(z.o) - score(x.o) >= 10)
    .sort((a, b) => score(b.o) - score(a.o) || Math.abs(a.y - y) - Math.abs(b.y - y))[0];

  const summary = `The ${name} earns ${article(x.o)} ${x.o} overall reliability grade from GradeMyCar, with ${article(x.e)} ${x.e} for its ${ENG} and ${article(x.t)} ${x.t} for its ${TRN}. That makes it ${place}.${x.n ? ` The grade is based on ${miles(x.n)} owner complaints filed with NHTSA about the ${name}, compared with other ${y} vehicles and adjusted for how many were sold.` : ''}`;
  const altLine = alt ? `If you're flexible on year, the ${alt.y} ${car.name} grades ${article(alt.o)} ${alt.o} (${ENG} ${alt.e}, ${TRN} ${alt.t}).` : '';
  const problemLine = top ? `Its ${top.heading === 'Most complaints' ? 'most common complaint' : 'top engine/transmission problem'} is ${top.label.toLowerCase()}${top.recall ? ', which a recall covers' : ''}${risk ? `, usually reported between ${risk.lo}k and ${risk.hi}k miles` : ''}.` : '';

  const vsAnswer = z => {
    const d = score(z.o) - score(x.o);
    const which = d >= 5 ? `the ${z.y} grades better` : d <= -5 ? `the ${y} grades better` : 'they grade about the same';
    return `Based on NHTSA owner complaints, ${which}: the ${y} gets ${article(x.o)} ${x.o} (${ENG} ${x.e}, ${TRN} ${x.t}) and the ${z.y} gets ${article(z.o)} ${z.o} (${ENG} ${z.e}, ${TRN} ${z.t}).${z.l ? ` The ${z.y} is a recent year with fewer complaints so far, so its grade may change.` : ''}`;
  };
  const faqs = [
    [`Is the ${name} reliable?`, `${v}. ${summary}`],
    ...(top ? [[`What problems does the ${name} have?`, `${problemLine.replace(/^Its/, `The ${name}'s`)}${more ? ' The paid full report adds more of the reported problems, with what to check before you buy.' : ''}`]] : []),
    ...(prev ? [[`Which is more reliable, the ${prev.y} or ${y} ${car.name}?`, vsAnswer(prev)]] : []),
    ...(next ? [[`Which is more reliable, the ${y} or ${next.y} ${car.name}?`, vsAnswer(next)]] : []),
  ];

  const canonical = `${SITE}${yearUrl(car, y)}`;
  const title = `${name} Reliability: ${x.o} Grade, ${ev ? 'Motor' : 'Engine'} ${x.e}, ${ev ? 'Drivetrain' : 'Transmission'} ${x.t} | GradeMyCar`;
  const description = `Is the ${name} reliable? It gets ${article(x.o)} ${x.o} overall (${ENG} ${x.e}, ${TRN} ${x.t}) from ${x.n ? miles(x.n) + ' ' : ''}NHTSA owner complaints.${top ? ` Top problem: ${top.label.toLowerCase()}.` : ''}${alt ? ` The ${alt.y} grades ${alt.o}.` : ''} Check any ${car.modelName} free.`;
  const jsonld = [
    { '@context': 'https://schema.org', '@type': 'BreadcrumbList', itemListElement: [
      { '@type': 'ListItem', position: 1, name: 'Reliability Grades', item: `${SITE}/reliability/` },
      { '@type': 'ListItem', position: 2, name: `${car.name} Reliability`, item: `${SITE}/reliability/${car.slug}/` },
      { '@type': 'ListItem', position: 3, name: `${name} Reliability`, item: canonical },
    ]},
    { '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faqs.map(([q, a]) => ({ '@type': 'Question', name: q, acceptedAnswer: { '@type': 'Answer', text: a } })) },
  ];
  const app = `/phone.html?year=${y}&make=${encodeURIComponent(car.make)}&model=${encodeURIComponent(car.model)}`;
  const row = z => `<tr${z.y === y ? ' class="me"' : ''}><td>${z.y === y || !hasYearPage(car, z) ? esc(z.y) : `<a href="${yearUrl(car, z.y)}">${z.y}</a>`}${z.l ? ' <span class="note">(early data)</span>' : ''}</td>
      <td><span class="g ${tone(z.e)}">${esc(z.e)}</span></td><td><span class="g ${tone(z.t)}">${esc(z.t)}</span></td><td><span class="g ${tone(z.o)}">${esc(z.o)}</span></td></tr>`;
  const near = all.filter(z => Math.abs(z.y - y) <= 2);

  // Same-year rivals from the car's first segment, linked to their own year pages
  const seg = car.segments[0];
  const rivals = seg ? seg.cars.map(([mk, md]) => cars.get(`${mk}/${md}`))
    .filter(p => p && p !== car && p.years?.[y] && hasYearPage(p, { y, ...p.years[y] }))
    .map(p => ({ p, g: p.years[y] }))
    .sort((a, b) => score(b.g.o) - score(a.g.o)).slice(0, 8) : [];
  const rivalCard = rivals.length ? `<section class="card"><h2>Other ${y} ${esc(seg.plural)}</h2>
    <table class="cmp"><thead><tr><th>Model</th><th>${ev ? 'Motor' : 'Engine'}</th><th>${ev ? 'Drive.' : 'Trans.'}</th><th>Overall</th></tr></thead><tbody>
    <tr class="me"><td>${esc(name)}</td><td><span class="g ${tone(x.e)}">${esc(x.e)}</span></td><td><span class="g ${tone(x.t)}">${esc(x.t)}</span></td><td><span class="g ${tone(x.o)}">${esc(x.o)}</span></td></tr>
    ${rivals.map(({ p, g }) => `<tr><td><a href="${yearUrl(p, y)}">${y} ${esc(p.name)}</a></td><td><span class="g ${tone(g.e)}">${esc(g.e)}</span></td><td><span class="g ${tone(g.t)}">${esc(g.t)}</span></td><td><span class="g ${tone(g.o)}">${esc(g.o)}</span></td></tr>`).join('\n    ')}
    </tbody></table>
    <p class="more"><a href="/reliability/#${seg.id}">Most reliable ${esc(seg.plural)} →</a></p>
  </section>` : '';
  const pos = risk ? Math.round(risk.lo / (risk.hi * 1.4) * 100) : 0, wid = risk ? Math.round((risk.hi - risk.lo) / (risk.hi * 1.4) * 100) : 0;

  return head({ title, description, canonical, jsonld }) + `<main class="wrap">
  <nav class="crumbs"><a href="/reliability/">Reliability grades</a> › <a href="/reliability/${car.slug}/">${esc(car.name)}</a> › ${y}</nav>
  <h1>${esc(name)} Reliability</h1>
  <div class="row top-row">
  <section class="hero">
    <div class="big ${tone(x.o)}"><b>${esc(x.o)}</b><span>Overall</span></div>
    <div class="side">
      <p class="verdict ${tone(x.o)}">${esc(v)}</p>
      <div class="pair">
        <div><span>${ev ? 'Motor &amp; Battery' : 'Engine'}</span><b class="g ${tone(x.e)}">${esc(x.e)}</b></div>
        <div><span>${ev ? 'Drivetrain' : 'Transmission'}</span><b class="g ${tone(x.t)}">${esc(x.t)}</b></div>
      </div>
    </div>
  </section>
  <section class="card cta">
    <h2>Looking at a ${esc(name)}?</h2>
    <form class="picker" action="/phone.html" method="get">
      <input type="hidden" name="year" value="${y}">
      <input type="hidden" name="make" value="${esc(car.make)}">
      <input type="hidden" name="model" value="${esc(car.model)}">
      <input type="hidden" name="src" value="seo_ypage">
      <label>Mileage (optional) <input type="number" name="miles" inputmode="numeric" min="0" max="1000000" step="1" placeholder="e.g. 85000"></label>
      <button type="submit">Check this ${esc(car.modelName)}</button>
    </form>
    <p>Enter its mileage above, then see ${top ? 'its grades and top problem' : 'its grades'} free. Without an account, your first free preview adds recalls. The paid full report adds ${paidAdds}.</p>
    <p class="note">On a computer? The free <a href="${STORE}" rel="noopener">Chrome extension</a> adds the grade to listings on CarGurus, AutoTrader, Cars.com, CarMax and Edmunds.</p>
  </section>
  </div>
  <p class="lede">${esc(summary)} ${esc(altLine)}</p>
  <div class="row">
  ${top ? `<section class="card"><h2>${esc(top.heading)}</h2>
    <p><b>${esc(top.label)}</b>${top.count ? ` · ${miles(top.count)} complaints` : ''}${top.recall ? ' · a recall covers it' : ''}</p>
    ${risk ? `<p>Owners of the ${esc(name)} usually report it between <b>${risk.lo}k and ${risk.hi}k miles</b>.</p>
    <div class="risk"><div style="left:${pos}%;width:${wid}%"></div></div>
    <p class="note">Where does the car you're looking at fall? <a href="${app}&src=seo_ypage_risk">Enter its mileage</a>.</p>` : ''}
  </section>` : ''}
  <section class="card"><h2>${esc(name)} vs. nearby years</h2>
    <table class="cmp"><thead><tr><th>Year</th><th>${ev ? 'Motor' : 'Engine'}</th><th>${ev ? 'Drive.' : 'Trans.'}</th><th>Overall</th></tr></thead><tbody>
    ${near.map(row).join('\n')}
    </tbody></table>
    <p class="more"><a href="/reliability/${car.slug}/">Every ${esc(car.name)} year →</a></p>
  </section>
  </div>
  <div class="row">
  <section class="card faq"><h2>${esc(name)} FAQ</h2>
    ${faqs.map(([q, a]) => `<h3>${esc(q)}</h3><p>${esc(a)}</p>`).join('\n')}
  </section>
  ${rivalCard}
  </div>
  <div class="row">
  <section class="card"><h2>How the grade works</h2>
    <p>Each model year is compared only with other cars from the same year, using owner complaints filed with NHTSA adjusted for how many were sold (sales are estimates). Overall = 40% ${esc(ENG)}, 40% ${esc(TRN)}, 20% everything else. An A is the top 15% of its year; an F is the bottom 6%.</p>
    <p class="note">Grades describe the model year, not a specific car. Always get a pre-purchase inspection and check open recalls by VIN.</p>
  </section>
  </div>
</main>
` + FOOT;
}

function hubPage(cars) {
  const canonical = `${SITE}/reliability/`;
  const title = 'Most Reliable Cars, SUVs & Trucks: Reliability Grades by Model | GradeMyCar';
  const description = 'Engine, transmission and overall reliability grades for the most popular cars, SUVs, trucks and minivans, ranked by class. Find the most reliable used car for you.';
  const sections = SEGMENTS.map(seg => {
    const peers = seg.cars.map(([mk, md]) => cars.get(`${mk}/${md}`)).filter(Boolean)
      .sort((a, b) => score(b.rating.overall) - score(a.rating.overall));
    return `<section class="card" id="${seg.id}"><h2>Most reliable ${esc(seg.plural)}</h2>
    <table class="cmp"><thead><tr><th>#</th><th>Model</th><th>Engine</th><th>Trans.</th><th>Overall</th></tr></thead><tbody>
    ${peers.map((p, i) => `<tr><td>${i + 1}</td><td><a href="/reliability/${p.slug}/">${esc(p.name)}</a></td>
      <td><span class="g ${tone(p.rating.engine)}">${esc(p.rating.engine || '—')}</span></td>
      <td><span class="g ${tone(p.rating.transmission)}">${esc(p.rating.transmission || '—')}</span></td>
      <td><span class="g ${tone(p.rating.overall)}">${esc(p.rating.overall)}</span></td></tr>`).join('\n')}
    </tbody></table></section>`;
  }).join('\n');

  const jsonld = [{ '@context': 'https://schema.org', '@type': 'CollectionPage', name: title, url: canonical }];
  return head({ title, description, canonical, jsonld }) + `<main class="wrap">
  <h1>Car Reliability Grades by Model</h1>
  <p class="lede">Engine, transmission and overall reliability grades for the cars people are actually shopping for, ranked within each class. Tap a model for its lifespan and how it compares, or grade a specific model year in the app.</p>
  <nav class="jump">${SEGMENTS.map(s => `<a href="#${s.id}">${esc(s.plural[0].toUpperCase() + s.plural.slice(1))}</a>`).join('')}</nav>
  <div class="grid2">${sections}</div>
</main>
` + FOOT;
}

function sitemap(cars) {
  const today = new Date().toISOString().slice(0, 10);
  const yearUrls = [...cars.values()].flatMap(c => Object.entries(c.years || {})
    .map(([y, g]) => ({ y: +y, ...g })).filter(x => hasYearPage(c, x)).map(x => `${SITE}${yearUrl(c, x.y)}`));
  const urls = [`${SITE}/`, `${SITE}/phone.html`, `${SITE}/check.html`, `${SITE}/shops.html`, `${SITE}/reliability/`, ...[...cars.values()].map(c => `${SITE}/reliability/${c.slug}/`), ...yearUrls];
  return `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">
${urls.map(u => `  <url><loc>${u}</loc><lastmod>${today}</lastmod></url>`).join('\n')}
</urlset>
`;
}

(async () => {
  const data = await loadData();
  const cars = collectCars(data);

  // Clear old model pages so removed cars don't linger
  for (const entry of fs.existsSync(OUT) ? fs.readdirSync(OUT, { withFileTypes: true }) : []) {
    if (entry.isDirectory()) fs.rmSync(path.join(OUT, entry.name), { recursive: true });
  }
  fs.mkdirSync(OUT, { recursive: true });

  let yearCount = 0;
  for (const car of cars.values()) {
    const dir = path.join(OUT, car.slug);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, 'index.html'), carPage(car, cars));
    for (const [y, g] of Object.entries(car.years || {})) {
      const x = { y: +y, ...g };
      if (!hasYearPage(car, x)) continue;
      fs.mkdirSync(path.join(dir, y), { recursive: true });
      fs.writeFileSync(path.join(dir, y, 'index.html'), yearPage(car, x, cars));
      yearCount++;
    }
  }
  fs.writeFileSync(path.join(OUT, 'index.html'), hubPage(cars));
  fs.writeFileSync(path.join(ROOT, 'sitemap.xml'), sitemap(cars));
  console.log(`Built ${cars.size} model pages + ${yearCount} year pages + hub + sitemap`);
})().catch(e => { console.error(e); process.exit(1); });
