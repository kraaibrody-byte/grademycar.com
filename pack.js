// The Before You Buy Pack ($9.99, phone.html): for one car, the questions to ask the seller,
// what to check on the test drive, what to say about the price, and when to walk away.
// Everything specific comes from that model year's NHTSA complaints (rating.issues and
// rating.why.mi); it never says this particular car has a problem.
//
// carKey() must stay the same as packCarKey() in the Cloud Functions (index.js), which
// writes users/{uid}/packs/{carKey} when Stripe confirms the payment.
(function (root) {
  const esc = s => String(s ?? '').replace(/[&<>"']/g, m => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const carKey = v => v ? `${v.year}_${v.make}_${v.model}`.toLowerCase().replace(/[^a-z0-9]+/g, '-') : '';

  // What to ask the seller about each problem (keys from issue-themes.js)
  const ASK = {
    stall: 'Has it ever stalled, lost power, or died while driving? What was done about it?',
    oil: 'Does it use oil between changes? How often do you add some, and do you have the oil-change receipts?',
    engine: 'Has the engine ever been rebuilt, replaced, or made a knocking noise?',
    trans: 'Has the transmission ever been serviced, repaired, or replaced? Does it ever slip, shudder or shift hard?',
    aeb: 'Has it ever braked by itself or given false collision warnings?',
    electrical: 'Have you had a dead battery or electrical problems? How old is the battery?',
    screen: 'Does the screen, backup camera or Bluetooth ever freeze or go black?',
    steering: 'Has the steering ever felt heavy or loose, or shown a warning light?',
    brakes: 'When were the brakes last done, and has the pedal ever felt soft?',
    coolant: 'Has it ever overheated or lost coolant? Was anything replaced?',
    fuelleak: 'Have you ever smelled fuel or had a fuel leak repaired?',
    fire: 'Has there ever been smoke, a burning smell, or anything that overheated?',
    airbag: 'Has the airbag light ever come on, and has any airbag recall work been done?',
    glass: 'Has the windshield cracked or been replaced, and do the wipers work?',
    lights: 'Do all the lights work? Have any headlights or tail lights been replaced?',
    body: 'Do all the doors, locks and the liftgate open, close and lock properly?',
    suspension: 'Any clunks over bumps, or suspension parts replaced?',
    leaks: 'Any rust, peeling paint, or water getting inside?',
    ac: 'Does the AC blow cold, and has it ever been recharged or repaired?',
  };

  // Typical U.S. repair ranges, the same ones index.html publishes. Problems without a
  // published range get no dollar figure rather than a guess.
  function repairCost(p) {
    if (/head gasket/i.test(p.label)) return { what: 'a head gasket repair', range: '$1,500–$3,000' };
    if (p.key === 'trans') return { what: 'a transmission replacement', range: '$3,000–$7,000' };
    if (p.key === 'engine') return { what: 'an engine replacement', range: '$4,000–$10,000' };
    return null;
  }

  // Where this car's miles sit in the range owners report the problem at: in, near, before, past or null
  function where(w, miles) {
    if (!w || !miles) return null;
    const k = miles / 1000;
    return k >= w[0] && k <= w[2] ? 'in' : k < w[0] ? (w[0] - k <= 15 ? 'near' : 'before') : 'past';
  }

  // Only cars with a grade and at least one reported problem get a pack
  const available = rating => !!(rating && rating.overall && (rating.issues || []).length);

  function build({ name, rating, mileage }) {
    const miles = Number(mileage) || 0;
    const mi = (rating.why && rating.why.mi) || {};
    const probs = (rating.issues || []).map(p => ({ ...p, win: mi[p.key] || null, at: where(mi[p.key], miles) }));
    // The problems these miles make most relevant first, then the most reported
    const order = { in: 0, near: 1, past: 2 };
    probs.sort((a, b) => ((order[a.at] ?? 3) - (order[b.at] ?? 3)) || b.count - a.count);
    const top = probs.slice(0, 5);
    const recalled = probs.filter(p => p.recall);

    const questions = top.map(p => ASK[p.key]).filter(Boolean);
    if (recalled.length) questions.push(`Recalls were issued on some ${name}s. Has the recall work been done, and can you show me?`);
    questions.push(
      'Can you send me the VIN and any service records?',
      'Has it been in an accident, or had any paint or body work?',
      'Is the title clean and in your name?',
      'Are you okay with my mechanic inspecting it before I buy?',
    );

    const checks = [
      ...top.map(p => ({ text: p.tip, why: `${p.label}: ${p.count.toLocaleString()} owner complaints` })),
      { text: 'Start it cold. Feel the hood first; if it’s already warm, ask why.' },
      { text: 'With the key on, every warning light should come on, then go off once it’s running.' },
      { text: 'Drive 20 minutes, with some highway. Brake hard once where it’s safe.' },
      { text: 'Park on clean ground for 10 minutes, then look underneath for drips.' },
      { text: 'Match the VIN on the dash, the door sticker and the title.' },
    ];

    const money = top.map(p => ({ p, cost: repairCost(p) })).filter(x => x.cost).map(({ p, cost }) => ({
      label: p.label, range: cost.range, what: cost.what,
      timing: p.at === 'in' ? `Owners usually report this at ${p.win[0]}k–${p.win[2]}k miles, and this car is in that range.`
        : p.at === 'near' ? `Owners usually report this at ${p.win[0]}k–${p.win[2]}k miles, and this car is close.`
        : p.at === 'past' ? `Owners usually report this at ${p.win[0]}k–${p.win[2]}k miles. This car is past that, so ask what was repaired.`
        : p.win ? `Owners usually report this at ${p.win[0]}k–${p.win[2]}k miles.` : '',
    }));
    // The script names the problem owners report most, never just the priciest one to fix
    const most = probs.reduce((a, b) => b.count > a.count ? b : a);
    const cost = repairCost(most);
    const script = cost
      ? `“I like the car. My concern is the most common owner complaint on the ${name}: ${most.label.toLowerCase()}. If it ever needs ${cost.what}, that typically runs ${cost.range}. If you have records showing it’s been handled, great. If not, can you come down on the price to cover some of that risk?”`
      : `“I like the car. The most common owner complaint on the ${name} is ${most.label.toLowerCase()}. If you have records showing it’s been handled, great. If not, I’d want a mechanic to check it and the price to reflect what they find. Can we work with that?”`;

    const walk = [
      'They won’t let a mechanic look at it.',
      'They won’t give you the VIN, or the numbers don’t match.',
      'The title isn’t in their name, or isn’t clean and they didn’t say so.',
      `They get defensive when you ask about ${most.label.toLowerCase()}.`,
      'They push you to pay a deposit before you’ve seen the car.',
    ];
    return { name, miles, questions, checks, money, script, walk };
  }

  const sellerText = b => `Hi! I'm interested in the ${b.name}. A few questions before I come see it:\n\n${b.questions.map((q, i) => `${i + 1}. ${q}`).join('\n')}\n\nThanks!`;

  function html(b) {
    return `<div class="pk-top"><span class="pk-tag">Before You Buy Pack</span><h3>${esc(b.name)}</h3>
        <label class="pk-miles">This car's mileage <input id="packMileage" type="number" inputmode="numeric" placeholder="e.g. 85000" value="${b.miles || ''}" onchange="setPackMileage(this.value)"></label></div>
      <section><h4>1. Ask the seller</h4><ol>${b.questions.map(q => `<li>${esc(q)}</li>`).join('')}</ol>
        <button type="button" class="primary pk-btn" onclick="copySellerText()">Copy as a text message</button></section>
      <section><h4>2. Check it in person</h4><ul class="pk-checks">${b.checks.map(c => `<li><label><input type="checkbox"><span>${esc(c.text)}${c.why ? `<small>${esc(c.why)}</small>` : ''}</span></label></li>`).join('')}</ul></section>
      <section><h4>3. Talk about the price</h4>
        ${b.money.map(m => `<div class="pk-cost"><b>${esc(m.label)}</b><span>If it needs ${esc(m.what)}: typically ${esc(m.range)}.${m.timing ? ' ' + esc(m.timing) : ''}</span></div>`).join('')}
        <p>Say this:</p><blockquote>${esc(b.script)}</blockquote></section>
      <section><h4>4. Walk away if</h4><ul>${b.walk.map(w => `<li>${esc(w)}</li>`).join('')}</ul></section>
      <p class="pk-fine">Based on owner complaints about this model year, not an inspection of this car. Repair costs are typical U.S. ranges and vary. Always get a pre-purchase inspection. Not useful? Email support@grademycar.com within 14 days for a full refund.</p>`;
  }

  const api = { carKey, available, build, sellerText, html };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.GMCPack = api;
})(typeof window !== 'undefined' ? window : this);
