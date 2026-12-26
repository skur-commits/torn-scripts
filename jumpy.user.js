// ==UserScript==
// @name         Jumpy – Torn happy-jump helper
// @namespace    jumpy.torn
// @version      0.2.3
// @description  Jumpy guides you through a happy jump (Console, Candy or eDVD): plan, happy target before Ecstasy, quarter-hour tick warning, drug/booster cooldowns, next-jump countdown, items needed and the gain after. Item buttons use one item per click (the same request as Torn's own Okay button, like TornTools Quick items) – nothing happens by itself.
// @author       Toppzy [4422625]
// @match        https://www.torn.com/*
// @match        https://torn.com/*
// @grant        GM_getValue
// @grant        GM_setValue
// @run-at       document-idle
// @updateURL    https://raw.githubusercontent.com/skur-commits/torn-scripts/main/jumpy.user.js
// @downloadURL  https://raw.githubusercontent.com/skur-commits/torn-scripts/main/jumpy.user.js
// @homepageURL  https://github.com/skur-commits/torn-scripts
// ==/UserScript==

(function () {
  'use strict';
  if (window.top !== window.self) return;
  // 0.1.21: only one Jumpy per page. If the app injects the script twice, the two copies draw over each other with different steps
  { const root = document.documentElement; if (root && root.dataset) { if (root.dataset.jumpyRun) return; root.dataset.jumpyRun = '1'; } }
  const VERSION = '0.2.3';

  /* =====================================================================
   *  STORAGE
   * ===================================================================*/
  const hasGM = typeof GM_getValue === 'function';
  const load = (k, d) => { try { const v = hasGM ? GM_getValue(k) : localStorage.getItem('jpy_' + k); return v == null ? d : (typeof v === 'string' ? JSON.parse(v) : v); } catch (e) { return d; } };
  const save = (k, v) => { try { hasGM ? GM_setValue(k, JSON.stringify(v)) : localStorage.setItem('jpy_' + k, JSON.stringify(v)); } catch (e) { } };

  const DEF = { jump: 'console', xan: 3, candy: 48, edvd: 5, ctype: 'kiss', refill: true, fin: false,
    co: 'none', stars: 1, coAuto: true, jp: 0, spec: 'auto', vor: 0, book: false, wdd: false,
    lastStat: '', stat: 'auto' };   // 0.1.16 stat: the stat you jump – 'auto' = your lowest stat this gym can train                 // lastStat: the stat you trained most in your last jump (tie-break)
  let cfg = Object.assign({}, DEF, load('cfg', {}));
  if (typeof cfg.book !== 'string') cfg.book = cfg.book ? 'diabetes' : 'none';   // 0.1.14: the book is a choice (one book at a time in Torn)
  const BOOKS = { none: 'No book', diabetes: '«Yes Please Diabetes» – candy ×2', gethard: '«Get Hard or Go Home» – +20 % gym gains' };
  const saveCfg = () => save('cfg', cfg);

  // TornPDA: detected automatically; PDA replaces the placeholder with the user's own key
  const IS_PDA = typeof window.flutter_inappwebview !== 'undefined' || typeof window.PDA_httpGet === 'function';
  const PDA_KEY = '###PDA-APIKEY###';
  const pdaKey = () => (IS_PDA && /^[A-Za-z0-9]{16}$/.test(PDA_KEY)) ? PDA_KEY : '';
  let key = load('key', '') || pdaKey();

  // D = last data from the API (t = when it was read); J = the jump in progress
  let D = load('data', null);
  let J = load('jump', { phase: 'idle' });
  let ui = load('ui', { open: false, min: false });
  // 0.1.11: several Torn tabs share one jump. Saving merges with what another tab saved (highest counts, every done step),
  // and a tab with an old copy can never bring back a jump another tab closed. New / closed jumps are marked fresh.
  const PH = { idle: 0, stacking: 1, active: 2, done: 3 };
  function mergeJ(a, b) {
    const m = Object.assign({}, a, b);
    for (const k of ['used', 'loc', 'clk']) { const x = Object.assign({}, a[k], b[k]); for (const i in x) x[i] = Math.max((a[k] || {})[i] || 0, (b[k] || {})[i] || 0); m[k] = x; }
    m.ok = Object.assign({}, a.ok, b.ok); for (const i in m.ok) m.ok[i] = !!((a.ok || {})[i] || (b.ok || {})[i]);
    m.eTop = Math.max(a.eTop || 0, b.eTop || 0);
    // 0.2.2: while you stack, energy can also go down (training) – then the newest copy counts, not the highest
    if (a.phase === 'stacking' && b.phase === 'stacking') { m.xanMan = !!(a.xanMan || b.xanMan); m.eTop = b.eTop || 0; m.used.xan = (b.used || {}).xan || 0; m.ok.xan = !!((b.ok || {}).xan || m.xanMan); }
    m.jp = Math.max(a.jp || 0, b.jp || 0);
    m.phase = (PH[a.phase] || 0) > (PH[b.phase] || 0) ? a.phase : b.phase;
    if (a.eEcsExact && !b.eEcsExact) { m.eEcs = a.eEcs; m.eEcsExact = true; m.ecsHappy = a.ecsHappy || b.ecsHappy; }
    if (a.end && !b.end) m.end = a.end;
    return m;
  }
  // 0.2.0: small local log (last 300 lines – a whole jump is ~150) – every press, Torn's answer and what the API said. Never contains the key.
  let LOG = load('log', []); if (!Array.isArray(LOG)) LOG = [];
  const lg = m => { const d = new Date(), s = load('log', []); if (Array.isArray(s)) LOG = s; LOG.push(d.toISOString().slice(5, 19).replace('T', ' ') + ' ' + m); if (LOG.length > 300) LOG = LOG.slice(-300); save('log', LOG); };
  // 0.2.3: every line is added to the newest saved log, so several Torn tabs share one log
  // 0.2.1: page loads and API reads are logged only when they say something new – otherwise they push the real presses out of the log
  let lgSeen = load('lgseen', {}) || {};
  const lgNew = (kind, m) => { const v = (J && J.t0 || '') + m; if (lgSeen[kind] === v) return; lgSeen[kind] = v; save('lgseen', lgSeen); lg(m); };
  // 0.2.0: from the first candy the jump runs on COUNTED presses that Torn confirmed. Energy and happy are a ledger in J (J.e, J.h),
  // moved only by Torn's answers. The API and the sidebar can be up to ~1 min old and never move a step back or overwrite the ledger.
  const LAG = 60000;
  const counting = () => !!(J && J.phase === 'active' && J.lock);
  const overlay = () => { if (D && counting()) { D.e = J.e; D.happy = J.h; } };
  const saveJ = () => {
    const s = load('jump', null);
    if (J.fresh) delete J.fresh;
    else if (s && (s.ts || 0) > (J.ts || 0)) { if (s.t0 && s.t0 === J.t0) J = mergeJ(s, J); else { J = s; return; } }
    J.ts = Date.now(); save('jump', J);
  }, saveUi = () => save('ui', ui);
  let setOpen = false, tosOpen = false, missWarned = false, msg = '', msgErr = false, busy = false;

  /* =====================================================================
   *  GAME DATA
   * ===================================================================*/
  const CAP = 1000;                 // energy from Xanax stacks to 1,000 at most
  const HMAX = 99999;               // Torn's hard happy cap
  // One job at a time: company + stars decide which specials (job points) and passive perks help a jump.
  // Sources: Torn Wiki Company/Special List, TornStats companies. «tn» = Torn's company type name (for the API).
  const COS = {
    none: { n: 'No job / none of these', sp: [], pv: [] },
    toy: { n: 'Toy Shop', sp: [{ n: 'Memory Lane', s: 1, h: 50, c: 1 }], pv: [{ s: 5, k: 'gamer', t: 'Gamer: console happy ×2' }] },
    game: { n: 'Game Shop', sp: [{ n: 'Overpowered', s: 10, h: 50, c: 1 }], pv: [{ s: 5, k: 'gamer', t: 'Gamer: console happy ×2' }] },
    adult: { n: 'Adult Novelties', sp: [], pv: [{ s: 10, k: 'indecent', t: 'Indecent: eDVD happy ×2 (5,000 each)' }] },
    sweet: { n: 'Sweet Shop', sp: [{ n: 'Voracious', s: 10, h: 4500, c: 30 }, { n: 'Gluttony', s: 5, h: 1000, c: 10 }, { n: 'Sweet Tooth', s: 1, h: 50, c: 1 }], pv: [] },
    candle: { n: 'Candle Shop', sp: [{ n: 'Warming Therapy', s: 1, h: 50, c: 1 }], pv: [] },
    music: { n: 'Music Store', sp: [{ n: 'Ambience', s: 1, h: 50, c: 1 }], pv: [] },
    farm: { n: 'Farm', sp: [{ n: 'Fulfillment', s: 1, h: 50, c: 1 }], pv: [] },
    prop: { n: 'Property Broker', sp: [{ n: 'Job Satisfaction', s: 3, h: 50, c: 1 }], pv: [] },
    fit: { n: 'Fitness Center', sp: [], pv: [{ s: 3, k: 'goal', t: 'Goal Oriented: 50 % less happy lost in the gym' }, { s: 10, k: 'regime', t: 'Training Regime: +3 % gym gains' }] },
    groc: { n: 'Grocery Store', sp: [], pv: [{ s: 3, k: 'cd10', t: 'Fast Metabolism: −10 % booster cooldown (more candy/eDVD)' }, { s: 7, k: 'absorb', t: 'Absorption: +10 % happy from candy' }] },
    rest: { n: 'Restaurant', sp: [], pv: [{ s: 10, k: 'cd25', t: 'Professional Metabolism: −25 % booster cooldown (more candy/eDVD)' }] }
  };
  // candy: [name, happy] – Torn Wiki; one exact item per choice
  const CANDY = { kiss: ['Bag of Chocolate Kisses', 25], bbag: ['Bag of Bon Bons', 25], bbox: ['Box of Bon Bons', 25], loli: ['Lollipop', 25],
    ck: ['Bag of Candy Kisses', 50], tr: ['Bag of Tootsie Rolls', 75], tf: ['Bag of Chocolate Truffles', 100],
    px: ['Pixie Sticks', 150], jb: ['Jawbreaker', 150], sh: ['Bag of Sherbet', 150] };
  const STATS = { strength: 'Strength', defense: 'Defense', speed: 'Speed', dexterity: 'Dexterity' };

  const co = () => COS[cfg.co] || COS.none;
  const specials = () => co().sp.filter(x => cfg.stars >= x.s).sort((a, b) => b.h / b.c - a.h / a.c);
  const has = k => co().pv.some(p => p.k === k && cfg.stars >= p.s);
  const hasGamer = () => has('gamer'), hasGoal = () => has('goal');
  const boostF = () => has('cd25') ? 0.75 : has('cd10') ? 0.9 : 1;          // booster cooldown factor
  const candyMult = () => (1 + (cfg.vor || 0) / 100 + (has('absorb') ? 0.1 : 0)) * (cfg.book === 'diabetes' ? 2 : 1) * (cfg.wdd ? 3 : 1);
  const CN = () => (CANDY[cfg.ctype] || CANDY.kiss)[0];
  const candyH = () => Math.round((CANDY[cfg.ctype] || CANDY.kiss)[1] * candyMult()), dvdH = () => has('indecent') ? 5000 : 2500;
  const maxCandy = () => Math.floor(1440 / (30 * boostF())) + 1, maxDvd = () => Math.floor(1440 / (360 * boostF())) + 1;   // one item may take you over 24h
  function jobPlan() { let jp = J && J.phase !== 'idle' && J.jp != null ? J.jp : cfg.jp, h = 0; const used = []; for (const x of specials().filter(x => cfg.spec === 'auto' || x.n === cfg.spec)) { const k = Math.floor(jp / x.c); if (k) { h += k * x.h; jp -= k * x.c; used.push(`${k}× ${x.n}`); } } return { h, used }; }

  /* =====================================================================
   *  HELPERS
   * ===================================================================*/
  const fmt = n => Math.round(n || 0).toLocaleString('en-US');
  const esc = s => String(s == null ? '' : s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  const toTick = () => { const d = new Date(); return (15 - d.getUTCMinutes() % 15) * 60 - d.getUTCSeconds(); };   // happy above max drops at xx:00/15/30/45 TCT
  const mmss = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  const hm = sec => sec <= 0 ? 'ready' : `${Math.floor(sec / 3600)}h ${String(Math.floor(sec % 3600 / 60)).padStart(2, '0')}m`;
  const age = () => D ? Math.floor((Date.now() - D.t) / 1000) : 0;
  const cdNow = k => D ? Math.max(0, (D[k] || 0) - age()) : 0;            // cooldowns count down between API reads
  const page = () => location.pathname.replace(/^\//, '');
  const onGym = () => /^gym\.php/.test(page());
  const onItems = () => /^item\.php/.test(page());
  const URLS = { items: 'https://www.torn.com/item.php', gym: 'https://www.torn.com/gym.php', points: 'https://www.torn.com/page.php?sid=points', job: 'https://www.torn.com/companies.php' };

  /* =====================================================================
   *  API (Limited key) – one user call + inventory (Torn caches inventory 15 min per category)
   * ===================================================================*/
  const ERR = { 1: 'the key is empty', 2: 'the API key is wrong', 5: 'too many API calls – wait a minute', 7: 'your key level is too low (use a Limited key)',
    8: 'your IP is temporarily blocked by Torn', 9: 'the Torn API is down', 13: 'the key is paused', 16: 'your key level is too low (use a Limited key)', 17: 'Torn backend error – try again' };
  async function api(url) {
    let j;
    try { j = await (await fetchT(url + (url.includes('?') ? '&' : '?') + 'key=' + key + '&comment=Jumpy', {}, 12000)).json(); }
    catch (e) { throw new Error('could not reach the Torn API'); }
    if (j && j.error) { const e = new Error(ERR[j.error.code] || j.error.error || 'API error'); e.code = j.error.code; throw e; }
    return j;
  }
  // a request that never answers must not lock the buttons
  async function fetchT(url, opt, ms) {
    if (typeof AbortController === 'undefined') return fetch(url, opt);
    const c = new AbortController(), t = setTimeout(() => c.abort(), ms || 15000);
    try { return await fetch(url, Object.assign({}, opt, { signal: c.signal })); } finally { clearTimeout(t); }
  }
  const val = v => v == null ? 0 : typeof v === 'object' ? +(v.value ?? v.current ?? 0) : +v;
  let busyP = null;
  function refresh(withInv, force) { if (busy) return busyP; busyP = readTorn(withInv, force); return busyP; }   // a second caller waits for the read already running
  async function readTorn(withInv, force) {
    if (!key) return false;
    busy = true; let good = false; const t0 = Date.now();
    try {
      const u = await api('https://api.torn.com/user/?selections=bars,cooldowns,battlestats,profile,money,gym,jobpoints,personalstats');
      const prev = D || {};
      D = Object.assign({}, prev, {
        t: Date.now(),
        e: val(u.energy && u.energy.current), emax: val(u.energy && u.energy.maximum) || 150,
        happy: val(u.happy && u.happy.current), hmax: val(u.happy && u.happy.maximum) || 0,
        drug: val(u.cooldowns && u.cooldowns.drug), booster: val(u.cooldowns && u.cooldowns.booster),
        stats: { strength: val(u.strength), defense: val(u.defense), speed: val(u.speed), dexterity: val(u.dexterity) },
        ps: psOf(u), jpApi: jobPointsOf(u), points: val(u.points), state: (u.status && u.status.state) || '', gym: +u.active_gym || 0, coId: (u.job && u.job.company_id) || 0, coType: (u.job && u.job.company_type) || 0
      });
      D.raw = { e: D.e, happy: D.happy, t: t0, ht: t0 };
      if (counting()) { overlay(); if (Math.abs(D.raw.e - J.e) > 5) lgNew('api', `API E ${D.raw.e} (counted ${J.e}) · happy ${D.raw.happy} (counted ${J.h})`); }
      else {
        liveBars();
        if (J.phase === 'stacking' && J.xanT && t0 - J.xanT < LAG && D.e < J.xanE) D.e = J.xanE;      // the API has not seen the last Xanax yet
      }
      await jobFromApi(); await fetchGyms();
      if (D.jpApi != null && cfg.jp !== D.jpApi) { cfg.jp = D.jpApi; saveCfg(); }
      if (withInv || !D.invT || Date.now() - D.invT > 10 * 60000) await fetchInv();
      save('data', D);
      syncJ(); overlay(); track(force); lateStats(); good = true;
      msgErr && /API|key/i.test(msg) && (msg = '');
    } catch (e) { say('API: ' + e.message, true); }
    busy = false;
    render(); return good;
  }
  // Torn's own counters (personalstats): Xanax / Ecstasy taken, candy eaten, boosters used, energy refills
  function psOf(u) { const p = u.personalstats || {}, n = v => v == null ? null : +v; return { xan: n(p.xantaken), ecs: n(p.exttaken), candy: n(p.candyused), boost: n(p.boostersused), ref: n(p.refills) }; }
  // job points for your current company type (user/jobpoints)
  function jobPointsOf(u) { const c = u.jobpoints && u.jobpoints.companies, t = u.job && u.job.company_type; if (!c || !t || !c[t]) return null; const v = c[t].jobpoints ?? c[t].points; return v == null ? null : +v; }
  async function fetchInv() {
    const inv = {}, ids = Object.assign({}, (D && D.ids) || {});
    for (const c of ['Drug', 'Candy', 'Booster', 'Special']) {   // Game Console is in «Special»
      try {
        const j = await api(`https://api.torn.com/v2/user/inventory?cat=${c}&limit=250`);
        for (const it of (j.inventory && j.inventory.items) || []) { if (!it.equipped && !it.faction_owned) { inv[it.name] = (inv[it.name] || 0) + (+it.amount || 0); if (it.id) ids[it.name] = +it.id; } }
      } catch (e) { if ([2, 7, 16].includes(e.code)) throw e; }
    }
    D.inv = inv; D.ids = ids; D.invT = Date.now();
  }
  // all gyms with their dots (the API stores them ×10, e.g. 73 = 7.3) – public, read once a day
  async function fetchGyms() {
    const c = load('gyms', null); if (c && Date.now() - c.t < 86400000) return;
    try { const j = await api('https://api.torn.com/torn/?selections=gyms'); const g = {}; for (const id in j.gyms || {}) { const x = j.gyms[id]; g[id] = { n: x.name, e: +x.energy || 10, strength: +x.strength / 10, speed: +x.speed / 10, defense: +x.defense / 10, dexterity: +x.dexterity / 10 }; } save('gyms', { t: Date.now(), g }); } catch (e) { }
  }
  // which stat and dots the estimate uses – automatic: your active gym's best stat (tie → the stat you trained last jump → Speed)
  function gymNow() {
    const all = (load('gyms', null) || {}).g || {}, g = D && all[D.gym]; if (!g) return null;
    const order = [cfg.lastStat, 'speed', 'strength', 'dexterity', 'defense'].filter((k, i, a) => k && a.indexOf(k) === i);
    const best = Math.max(...order.map(k => g[k] || 0)); const stat = order.find(k => (g[k] || 0) === best);
    return { name: g.n, stat, dots: best, g };
  }
  // job + stars from the API (once a day). Company type names come from torn/companies.
  async function jobFromApi() {
    if (!cfg.coAuto) return;
    if (!D.coId) { if (cfg.co !== 'none') { cfg.co = 'none'; saveCfg(); } return; }
    if (D.jobT && Date.now() - D.jobT < 86400000 && D.jobCo === D.coId) return;
    try {
      let names = load('coNames', null);
      if (!names) { const t = await api('https://api.torn.com/torn/?selections=companies'); names = {}; for (const id in t.companies || {}) names[id] = t.companies[id].name; save('coNames', names); }
      const c = await api(`https://api.torn.com/company/${D.coId}?selections=profile`);
      const p = c.company || {}, nm = names[p.company_type || D.coType] || '';
      const k = Object.keys(COS).find(k => COS[k].n.toLowerCase() === nm.toLowerCase()) || 'none';
      cfg.co = k; cfg.stars = +p.rating || 1; saveCfg();
      D.jobT = Date.now(); D.jobCo = D.coId; D.jobName = nm;
    } catch (e) { /* keep manual settings */ }
  }

  /* =====================================================================
   *  PLAN
   * ===================================================================*/
  const E = () => D ? D.e : 0;
  // 0.1.11: energy and happy straight from Torn's sidebar – it is live, the API can be up to ~30 s old
  function sideBar(id, word) {
    let el = document.querySelector(`#${id} [class*="bar-value"]`);
    if (!el) { const a = [...document.querySelectorAll('[class*="bar-name"]')].find(x => x.textContent.trim().toLowerCase().startsWith(word)); el = a && a.parentElement && a.parentElement.querySelector('[class*="bar-value"]'); }
    const m = el && el.textContent.replace(/,/g, '').match(/(\d+)\s*\/\s*(\d+)/);
    return m ? { v: +m[1], max: +m[2] } : null;
  }
  // 0.1.13: only a sidebar value that CHANGES is used. In TornPDA the sidebar can stay as it was when the page opened,
  // and that old number must never overwrite newer numbers from Torn's item answers or the API (happy fell back to ~5k on 03.12).
  const PAGE_T = Date.now(); let side = null;
  function liveBars() {
    if (!D) return false;
    const e = sideBar('barEnergy', 'energy'), h = sideBar('barHappy', 'happy'); let ch = false;
    const act = counting();
    const first = !side; const prev = side || {}; side = { e: e && e.v, h: h && h.v };
    const fresh = first ? (D.t || 0) < PAGE_T : false;            // first look: only if our data is older than this page
    if (act) { if (e && !first && e.v !== prev.e) { D.raw = Object.assign({}, D.raw, { e: e.v, t: Date.now() }); return true; } return false; }   // counting: the sidebar is only a hint for training on Torn's own page
    if (e && (fresh || e.v !== prev.e) && (e.v !== D.e || e.max !== D.emax)) { D.e = e.v; D.emax = e.max || D.emax; ch = true; }
    if (h && (fresh || h.v !== prev.h) && (h.v !== D.happy || h.max !== D.hmax)) { D.happy = h.v; D.hmax = h.max || D.hmax; ch = true; }
    return ch;
  }
  // 0.1.7: how many candy / eDVD fit in the booster cooldown right now (you can use one while it is 24h or less).
  // During a jump, what this jump already used is taken out again, so the plan does not shrink as you eat.
  function boosterBase() {
    // during a jump: the booster cooldown at Start, counted down – what this jump adds does not shrink the plan
    if (J && J.phase !== 'idle' && J.phase !== 'done' && J.start) return Math.max(0, (J.start.booster || 0) - Math.floor((Date.now() - J.t0) / 1000));
    return cdNow('booster');
  }
  const fitN = per => { const b = boosterBase(), step = per * boostF(); return b > 86400 ? 0 : Math.floor((86400 - b) / step) + 1; };
  // 0.1.16: the stat this jump trains – your choice, or 'auto' = the lowest stat the active gym can train
  function jumpStat() {
    const G = gymNow(); if (!G) return null;
    let k = cfg.stat;
    if (!k || k === 'auto' || k === 'manual' || !(G.g[k] > 0)) { const st = (D && D.stats) || {}; k = Object.keys(STATS).filter(x => G.g[x] > 0).sort((a, b) => (st[a] || 0) - (st[b] || 0))[0]; }
    return k ? { stat: k, dots: G.g[k] || 0 } : null;
  }
  // 0.1.18: the stat the TRAIN button trains – null = Manual (the button only opens the gym)
  function trainStat() {
    if (cfg.stat === 'manual') return null;
    const G = gymNow();
    if (cfg.stat && cfg.stat !== 'auto') return { stat: cfg.stat, ok: !!(G && G.g[cfg.stat] > 0) };
    const j = jumpStat(); return j ? { stat: j.stat, ok: true } : null;
  }
  const ePerTrain = () => { const g = ((load('gyms', null) || {}).g || {})[D && D.gym]; return (g && g.e) || 10; };
  // gain from training `trainE` energy at start happy `h` (same model as Expected gain)
  function simGain(stat, dots, trainE, h) {
    let sp = D && D.stats ? D.stats[stat] || 0 : 0, g = 0; if (!sp || !(dots > 0)) return 0;
    for (let i = 0; i < Math.floor(trainE / 10); i++) { const x = gainPer10(sp, h, dots); g += x; sp += x; h = Math.max(0, h - (hasGoal() ? 2.5 : 5)); }
    return g;
  }
  // 0.1.16: console energy that gives the biggest gain for THIS stack and THIS stat – low stats want more console, high stats less
  let conMemo = { k: '', v: null };
  function bestConE(stackE, totalE, pre, hpE) {
    const js = jumpStat(); if (!js || !(js.dots > 0) || !(D && D.stats && D.stats[js.stat])) return null;
    const k = [stackE, totalE, pre, hpE, js.stat, js.dots, Math.round(D.stats[js.stat] / 500), cfg.book].join('|');
    if (conMemo.k === k) return conMemo.v;
    let best = -1, bx = 0;
    for (let x = 0; x <= stackE; x += 25) {
      const tgt = Math.min(Math.floor(HMAX / 2), pre + x * hpE), g = simGain(js.stat, js.dots, totalE - x, Math.min(HMAX, tgt * 2));
      if (g > best) { best = g; bx = x; }
    }
    conMemo = { k, v: { conE: bx, stat: js.stat } }; return conMemo.v;
  }
  function plan() {
    const L = counting() ? J.lock : null;                       // 0.2.0: the plan is fixed when the jump really starts
    const t = L ? L.t : cfg.jump, emax = D ? D.emax : 150, base = D && D.hmax ? D.hmax : 0;
    const runX = J && J.phase !== 'idle' && J.phase !== 'done' && J.ok && J.ok.xan && J.eTop;
    const stackE = L ? L.stackE : runX ? Math.min(CAP, J.eTop) : Math.min(CAP, Math.max(E(), cfg.xan * 250 + emax));   // 0.1.10: after the Xanax step, plan with the energy you really have
    const refill = L ? L.refill : cfg.refill, totalE = L ? L.totalE : stackE + (refill ? emax : 0);
    const JP = L ? L.jp : jobPlan();
    const run = J && J.phase !== 'idle' && J.phase !== 'done';
    const nC = L ? L.nC : cfg.candy, nD = L ? L.nD : cfg.edvd, fin = L ? L.fin : cfg.fin ? 1 : 0;
    const items = t === 'edvd' ? nD * dvdH() : nC * candyH() + fin * dvdH();
    const hpE = hasGamer() ? 40 : 20;
    // console: the best amount for your real stack and the stat you jump (0.1.16); without stats/gym: Vladar's fixed share
    const opt = L ? (L.stat ? { conE: L.conE, stat: L.stat } : null) : t === 'console' ? bestConE(stackE, totalE, base + items + JP.h, hpE) : null;
    const conE = L ? L.conE : t !== 'console' ? 0 : opt ? opt.conE : Math.round(totalE * (hasGamer() ? 0.41 : 0.30) / 5) * 5;
    const target = L ? L.target : Math.min(Math.floor(HMAX / 2), base + items + JP.h + conE * hpE);
    const steps = [];
    steps.push({ id: 'xan', nm: 'Xanax', of: cfg.xan, btn: '💊 USE XANAX', item: 'Xanax' });
    if (JP.used.length) steps.push({ id: 'perk', nm: `Job special: ${JP.used.join(' + ')}`, sub: `${J && J.phase !== 'idle' && J.jp != null ? J.jp : cfg.jp} JP → +${fmt(JP.h)} happy`, of: 1, btn: '⭐ USE JOB POINTS', act: 'perk' });
    if (t === 'edvd') { if (nD) steps.push({ id: 'dvd', nm: `Erotic DVD (+${fmt(dvdH())})`, of: nD, btn: '📀 USE eDVD', item: 'Erotic DVD' }); }
    else {
      if (nC) steps.push({ id: 'candy', nm: `${CN()} (+${candyH()})`, of: nC,  btn: '🍬 EAT CANDY', item: CN() });
      if (fin) steps.push({ id: 'fdvd', nm: `Erotic DVD finisher (+${fmt(dvdH())})`, of: 1, btn: '📀 USE eDVD', item: 'Erotic DVD' });
    }
    if (t === 'console') steps.push({ id: 'con', nm: `Game Console – Hardcore (5E)${opt ? ` · best for ${STATS[opt.stat]}` : ''}`, of: Math.round(conE / 5), btn: '🎮 USE CONSOLE', item: 'Game Console', approx: true });
    steps.push({ id: 'ecs', nm: 'Ecstasy', of: 1, btn: '💊 TAKE ECSTASY', item: 'Ecstasy' });
    const TS = trainStat(), AB = { strength: 'STR', defense: 'DEF', speed: 'SPD', dexterity: 'DEX' };
    const gymStep = (id, nm) => TS ? { id, nm: `${nm} – ${STATS[TS.stat]}`, of: 1, btn: `🏋 TRAIN ${AB[TS.stat]} – ALL E`, act: 'train', stat: TS.stat } : { id, nm, of: 1, btn: '🏋 GO TO GYM', nav: 'gym' };
    steps.push(gymStep('gym', 'Gym – train all'));
    if (refill) { steps.push(J && J.refFail ? { id: 'ref', nm: 'Energy refill (30 points)', of: 1, btn: '⚡ REFILL → Points', nav: 'points' } : { id: 'ref', nm: 'Energy refill (30 points)', of: 1, btn: '⚡ USE REFILL', act: 'refill' }); steps.push(gymStep('gym2', 'Gym – train refill')); }
    return { t, steps, target, totalE, conE, stackE, base, nC, nD, fin, refill, jp: { h: JP.h, used: JP.used }, stat: opt ? opt.stat : null };
  }
  // 0.2.0: the jump really starts (first job point / candy / eDVD / console): fix the plan and the start numbers once
  function goActive() {
    if (J.phase === 'active' && J.lock) return;
    J.ok = J.ok || {}; J.used = J.used || {}; J.loc = J.loc || {};
    if (J.phase === 'stacking' && D && !J.ok.ecs) J.eTop = D.e;    // the energy you really have now (you may have spent some while stacking)
    J.ok.xan = true;
    const P = plan();
    J.lock = { t: P.t, conE: P.conE, target: P.target, stackE: P.stackE, totalE: P.totalE, nC: P.nC, nD: P.nD, fin: P.fin, refill: P.refill, jp: P.jp, stat: P.stat, emax: D ? D.emax : 150 };
    J.e = E(); J.h = D ? D.happy : 0; J.phase = 'active'; J.lockT = Date.now();
    const ps = (D && D.ps) || {}; J.base = {}; for (const [k, id] of [['candy', 'candy'], ['boost', 'dvd'], ['ecs', 'ecs'], ['ref', 'ref']]) if (ps[k] != null) J.base[k] = ps[k] - ((J.used[id]) || (J.ok[id] ? 1 : 0));
    J.basePts = D ? D.points : null;
    lg(`LOCK ${P.t}: E ${J.e} happy ${J.h} · candy ${P.nC} eDVD ${P.nD} console ${Math.round(P.conE / 5)} · train ${P.stackE - P.conE}E${P.refill ? ' + refill' : ''} · target ${P.target}`);
  }
  // Vladar's gym formula (Torn Wiki), calibrated ×1.045
  const gainPer10 = (S0, H, dots) => (cfg.book === 'gethard' ? 1.2 : 1) * (has('regime') ? 1.03 : 1) * 1.045 * dots * 10 * ((3.480061e-7 * Math.log(H + 250) + 3.091619e-6) * S0 + 6.827752e-5 * (H + 250) - 0.0301432);
  // gain if all gym energy goes into one stat – per stat; null = this gym can't train it
  function expGainFor(P, stat, dots) {
    if (!(dots > 0)) return null;
    let h = Math.min(HMAX, P.target * 2), sp = D && D.stats ? D.stats[stat] || 0 : 0, g = 0;
    if (!sp) return 0;
    for (let i = 0; i < Math.floor((P.totalE - P.conE) / 10); i++) { const x = gainPer10(sp, h, dots); g += x; sp += x; h = Math.max(0, h - (hasGoal() ? 2.5 : 5)); }
    return g;
  }
  function expGains(P) { const G = gymNow(); if (!G) return null; const o = {}; for (const k of Object.keys(STATS)) o[k] = expGainFor(P, k, G.g[k] || 0); return o; }

  /* =====================================================================
   *  PROGRESS – read from the API (energy, happy, cooldowns, points) + your ✓ clicks
   * ===================================================================*/
  const used = id => (J.used && J.used[id]) || 0;
  // 0.1.10: another Torn tab in this browser may have moved the jump on – take the newest copy
  function syncJ() { const s = load('jump', null); if (s && (s.ts || 0) > (J.ts || 0)) { J = s.t0 && s.t0 === J.t0 ? Object.assign(mergeJ(J, s), { ts: s.ts }) : s; } }
  // ---- counting phase ----
  const pr10 = () => ePerTrain();
  // facts that cannot be old numbers: the energy is empty after it was known to be full (training on Torn's own page)
  function followGym() {
    const P = plan(), st = P.steps.find(x => !stepDone(x)), raw = D.raw; if (!st || !raw) return;
    // 0.2.1: Torn's own refill counter only goes up, so a higher number is never an old number. Refills from before Ecstasy do not belong to this step.
    const refN = D.ps ? D.ps.ref : null; J.base = J.base || {};
    if (refN != null && (J.base.ref == null || (!J.ok.ecs && refN > J.base.ref))) J.base.ref = refN;
    if (J.ok.ecs && refN != null && refN > J.base.ref && !J.ok.ref && !using && (st.id === 'ref' || (st.id === 'gym' && P.refill))) {
      J.ok.gym = true; J.ok.ref = true; J.refOut = true; J.refT = Date.now(); J.e = raw.e >= pr10() ? raw.e : J.lock.emax; J.unsure = false; J.no = null; J.pend = null;
      lg(`refill seen on Torn (counter ${refN}) · E ${J.e}`); return;
    }
    if (st.id === 'gym' && J.ok.ecs) { if (raw.e < J.e && raw.t > (J.pressT || 0) && raw.t - (J.xanT || 0) > LAG) J.e = raw.e; if (raw.e < pr10()) { J.ok.gym = true; J.gymT = Date.now(); lg('gym 1 done (energy empty on Torn)'); } }
    else if (st.id === 'ref' && st.nav) {
      const n = J.base && J.base.ref != null && D.ps && D.ps.ref != null ? D.ps.ref - J.base.ref : 0;
      if (n >= 1 || (J.basePts != null && D.points <= J.basePts - 30) || (raw.e >= 100 && raw.t - (J.gymT || 0) > LAG)) { J.ok.ref = true; J.e = J.lock.emax; J.refT = Date.now(); lg('refill seen on Torn'); }
    } else if (st.id === 'gym2' && J.ok.ref && (cfg.stat === 'manual' || J.refOut)) {
      // «empty» can be the number from BEFORE the refill – believe it only a minute after the refill (✓ is faster)
      if (raw.t - (J.refT || 0) > 60000) { if (raw.e < J.e) J.e = raw.e; if (raw.e < pr10()) { J.ok.gym2 = true; lg('gym 2 done (energy empty on Torn)'); } }
    }
  }
  // «⟳ Read again»: only when YOU press it – counts what you did outside Jumpy. Never moves a step back.
  function catchUp() {
    const b = J.base || {}, ps = D.ps || {}, d = k => b[k] != null && ps[k] != null ? Math.max(0, ps[k] - b[k]) : 0, L = J.lock, raw = D.raw, was = JSON.stringify([J.used, J.ok]);
    if (L.t !== 'edvd') J.used.candy = Math.min(L.nC, Math.max(used('candy'), d('candy'))); else J.used.dvd = Math.min(L.nD, Math.max(used('dvd'), d('boost')));
    if (d('ecs') >= 1) J.ok.ecs = true;
    if (!J.ok.ecs && L.t === 'console' && raw.e < J.e) J.used.con = Math.max(used('con'), Math.round((J.eTop - raw.e) / 5));
    if (J.ok.ecs && d('ref') >= 1 && !J.ok.ref) { J.ok.gym = true; J.ok.ref = true; J.refT = 0; }
    if (J.ok.ref && raw.e < pr10() && raw.t - (J.refT || 0) > LAG) J.ok.gym2 = true;      // refilled over a minute ago and empty again = trained
    J.e = raw.e; J.h = raw.happy; J.unsure = false; J.no = null; J.pend = null; overlay();
    lg(`READ AGAIN: E ${J.e} happy ${J.h}${was === JSON.stringify([J.used, J.ok]) ? '' : ' · steps moved on'}`);
  }
  // the stat Torn itself answered after TRAIN – an older API number never makes the result smaller
  const endStats = () => { const o = Object.assign({}, D.stats); for (const k in J.seen || {}) o[k] = Math.max(o[k] || 0, J.seen[k]); return o; };
  function finish(P) {
    if (!P.steps.every(st => stepDone(st)) || J.phase === 'done') return;
    lg('JUMP DONE');
    J.phase = 'done'; J.end = { stats: endStats(), t: Date.now(), settled: false }; const d = k => (J.end.stats[k] || 0) - ((J.start.stats || {})[k] || 0); const top = Object.keys(STATS).sort((a, b) => d(b) - d(a))[0]; if (d(top) > 0) { cfg.lastStat = top; saveCfg(); } ui.min = false; saveUi(); [3000, 15000, 45000, 60000, 90000, 121000].forEach(t => setTimeout(() => refresh(false), t));
  }
  // 0.2.3: job points count as used when Torn shows too few left for one more special – also when used on Torn's own job page
  function perkSeen() {
    if (!D || D.jpApi == null || !(J.jp > 0) || (J.ok && J.ok.perk) || !jobPlan().used.length) return;
    const min = Math.min(...specials().filter(x => cfg.spec === 'auto' || x.n === cfg.spec).map(x => x.c));
    if (D.jpApi < J.jp && D.jpApi < min) { J.ok = J.ok || {}; J.ok.perk = true; lg(`job points seen used on Torn (${D.jpApi} left)`); }
  }
  // 0.2.3: candy eaten outside Jumpy after the jump started. Torn's counter only goes up, so a higher number is never an old number.
  // Happy is only raised, and only by an API read made over a minute after your last press with the same energy.
  function outside() {
    const L = J.lock, b = J.base || {}, ps = D.ps || {}, raw = D.raw;
    if (J.ok.ecs || using) return;
    if (L.t !== 'edvd' && !J.ok.candy && b.candy != null && ps.candy != null) J.used.candy = Math.max(used('candy'), Math.min(L.nC, ps.candy - b.candy));
    if (raw && raw.ht && raw.ht - Math.max(J.pressT || 0, J.lockT || 0) > LAG && raw.e === J.e && raw.happy > J.h) { lg(`happy ${raw.happy} on Torn (counted ${J.h})`); J.h = raw.happy; }
  }
  // 0.2.3: candy and job points are in, no console yet: choose the console amount again from the happy you really have
  function replan() {
    const L = J.lock; if (L.t !== 'console' || J.ok.ecs || J.ok.con || used('con') || L.re === J.h) return;
    const P = plan(); if (P.steps.some(x => ['perk', 'candy', 'fdvd'].includes(x.id) && !stepDone(x))) return;
    const hpE = hasGamer() ? 40 : 20, o = bestConE(L.stackE, L.totalE, J.h, hpE), was = L.conE;
    if (o) { L.conE = o.conE; L.stat = o.stat; }
    L.target = Math.min(Math.floor(HMAX / 2), J.h + L.conE * hpE); L.re = J.h;
    if (L.conE !== was) lg(`console ${Math.round(was / 5)} → ${Math.round(L.conE / 5)} (happy ${J.h})`);
  }
  function track(force) {
    if (!D || J.phase === 'idle' || J.phase === 'done') return;
    if (J.phase === 'active' && !J.lock) goActive();           // a jump started in an older version
    if (counting()) {
      if (force) catchUp();
      if (J.trained || J.ok.gym || J.ok.ref) J.ok.ecs = true;
      perkSeen(); outside(); followGym(); replan(); overlay();
      if (J.ok.ecs) for (const x of plan().steps) { if (x.id === 'ecs') break; J.ok[x.id] = true; }
      finish(plan()); return saveJ();
    }
    const P = plan(), s0 = J.start || {}, f = boostF();
    J.used = J.used || {}; J.ok = J.ok || {};
    if (J.phase === 'stacking' && D.jpApi != null && !J.ok.perk) J.jp = Math.max(J.jp || 0, D.jpApi);   // job points can only grow while you stack – spending them never wipes the plan
    // 0.1.8: Torn's counters since Start – also counts items used outside Jumpy (Items page, TornPDA, another browser)
    const d = k => (D.ps && s0.ps && D.ps[k] != null && s0.ps[k] != null) ? Math.max(0, D.ps[k] - s0.ps[k]) : null;
    J.loc = J.loc || {};
    // 0.2.2: the Xanax step follows the energy you HAVE, not how many you took – energy trained away while stacking is not in the stack.
    // Happy clearly over max (a Xanax gives 75) = candy/console already used outside Jumpy: then the stack is the highest energy seen.
    const stx = P.steps.find(x => x.id === 'xan'), begun = J.ok.ecs || d('ecs') >= 1 || D.happy > (D.hmax || 0) + 150;
    if (!J.ok.ecs) J.eTop = begun ? Math.max(J.eTop || 0, D.e) : D.e;
    if (!begun) { J.used.xan = Math.min(stx.of, Math.floor(D.e / 250)); J.ok.xan = !!J.xanMan || D.e > CAP - 250 || J.used.xan >= stx.of; }
    if (d('ecs') >= 1 && !J.ok.ecs) { J.ok.ecs = true; if (!J.ecsHappy) J.ecsHappy = D.happy; }
    // candy / eDVD: counted from the booster cooldown they add (30 min per candy, 6 h per eDVD, scaled by your job)
    const dB = Math.max(0, D.booster - Math.max(0, (s0.booster || 0) - Math.floor((D.t - J.t0) / 1000)));
    J.loc = J.loc || {};
    if (P.t === 'edvd') J.used.dvd = Math.max(J.loc.dvd || 0, d('boost') != null ? d('boost') : Math.round(dB / (21600 * f)));
    else {
      const st = P.steps.find(x => x.id === 'candy'); const c = Math.round(dB / (1800 * f));
      J.used.candy = Math.min(st.of, Math.max(J.loc.candy || 0, d('candy') != null ? d('candy') : c));
      if (cfg.fin) J.used.fdvd = Math.max(J.loc.fdvd || 0, c > st.of ? Math.round((dB - st.of * 1800 * f) / (21600 * f)) : 0);
    }
    perkSeen();
    if (J.used.candy || J.used.dvd) { J.ok.xan = true; goActive(); }   // 0.2.3: candy first does not mean the job points are used
    // Ecstasy (0.1.10): a NEW drug cooldown after the Xanax step AND happy about doubled. Happy alone is not enough –
    // candy + console can triple it between two reads (that wrongly closed the console step on 28.11).
    if (!J.ok.ecs && J.ok.xan && J.drugFree && D.drug > 0 && J.preEcs && D.happy >= J.preEcs * 1.6) { J.ok.ecs = true; J.ecsHappy = D.happy; }
    if (!J.ok.ecs) { if (J.ok.xan && !(D.drug > 0)) J.drugFree = true; J.preEcs = D.happy; J.ePre = D.e; J.ptsPre = D.points; }
    else if (J.eEcs == null) { J.eEcs = J.ePre != null ? J.ePre : D.e; if (D.ps && D.ps.ref != null) J.refBase = D.ps.ref; }   // 0.1.15: refill counter from the moment Ecstasy is in
    if (J.ok.ecs) { J.nC = J.used.candy || 0; goActive(); for (const x of plan().steps) { if (x.id === 'ecs') break; J.ok[x.id] = true; } }   // Ecstasy seen on Torn = everything before it is over
    finish(plan());
    saveJ();
  }
  // what the jump used – for the summary (Xanax stacked before the jump is counted from the start energy)
  function usage() {
    const P = plan(), u = [], L = J.loc || {}, U = J.used || {}, s0 = J.start || {};
    const xan = Math.max(U.xan || 0, Math.floor((J.eTop || s0.e || 0) / 250));   // 0.1.10: every Xanax in the stack (also those taken before Start)
    if (xan) u.push({ label: 'Xanax', n: xan, item: 'Xanax' });
    // 0.2.3: only candy eaten with Jumpy's button is surely your candy type; the rest is shown without a price
    const own = (J.clk || {}).candy || 0, all = Math.max(U.candy || 0, own, J.candyTot || 0);
    if (own) u.push({ label: CN(), n: own, item: CN() });
    if (all > own) u.push({ label: 'candy eaten outside Jumpy', n: all - own, item: '', np: true });
    const dv = (U.dvd || 0) + (U.fdvd || 0); if (dv) u.push({ label: 'Erotic DVD', n: dv, item: 'Erotic DVD' });
    const con = conUsed(); if (con) u.push({ label: `console Hardcore (${fmt(con * 5)}E)`, n: con, item: '' });
    if (J.ok && J.ok.ecs) u.push({ label: 'Ecstasy', n: 1, item: 'Ecstasy' });
    if (J.ok && J.ok.ref && !J.noRef) u.push({ label: 'points (refill)', n: 30, item: 'points' });
    const jpUsed = jpSpent().n; if (jpUsed) u.push({ label: 'job points', n: jpUsed, item: '' });
    return u;
  }
  // job points really spent in this jump (Torn's count at the start of the jump minus now); happy from them
  function jpSpent() { const JP = jobPlan(); if (!(J.jp > 0)) return { n: 0, h: 0 }; const n = D && D.jpApi != null ? Math.max(0, Math.min(J.jp, J.jp - D.jpApi)) : (JP.used.length ? J.jp : 0); return { n, h: Math.round(JP.h * n / J.jp) }; }
  // console uses = energy that went into the console (stack → energy just before Ecstasy); Jumpy's own clicks as a floor
  function conUsed() {
    if (J.lock) return used('con');
    const L = J.loc || {}, e1 = J.eEcs != null ? J.eEcs : (J.ok && J.ok.ecs ? null : E());
    const byE = J.eTop && e1 != null ? Math.max(0, Math.round((J.eTop - e1) / 5)) : 0;
    if (J.ok && J.ok.ecs && !J.eEcsExact && J.ecsHappy && J.start && J.start.happy != null && J.jump === 'console') {
      // Ecstasy read by the API (not taken in Jumpy): count from happy – Ecstasy doubled it, candy and job points are known
      const base = J.start.happy + (J.used.candy || 0) * candyH() + jpSpent().h, byH = Math.round((J.ecsHappy / 2 - base) / (hasGamer() ? 200 : 100));
      if (byH > 0) return Math.max(L.con || 0, byH);
    }
    return Math.max(L.con || 0, byE);
  }
  // market prices for the summary – Torn API: torn/{ids}/items (market value) + points market
  async function jumpPrices() {
    if (!key || J.prices) return;
    const names = usage().map(x => x.item).filter(x => x && x !== 'points'), ids = names.map(n => (D.ids && D.ids[n]) || KNOWN_IDS[n]).filter(Boolean), pr = {};
    try {
      if (ids.length) { const j = await api(`https://api.torn.com/v2/torn/${ids.join(',')}/items`); for (const it of j.items || []) { const v = (it.value && it.value.market_price) || it.market_value || 0; const n = names.find(n => ((D.ids && D.ids[n]) || KNOWN_IDS[n]) == it.id); if (n && v) pr[n] = +v; } }
      if (usage().some(x => x.item === 'points')) { const m = await api('https://api.torn.com/market/?selections=pointsmarket'); const l = Object.values(m.pointsmarket || {}).map(x => +x.cost).filter(Boolean); if (l.length) pr.points = Math.min(...l); }
    } catch (e) { }
    J.prices = pr; saveJ(); render();
  }
  function lateStats() {
    if (J.phase === 'done' && J.end && D && D.stats && Date.now() - J.end.t < 120000) {
      // 0.1.17: the API can lag the last gym session – keep the result marked "updating" until two reads agree after 50 s (or 2 min passed)
      const now = endStats(), same = JSON.stringify(J.end.stats) === JSON.stringify(now);
      J.end.stats = now;
      if (J.jump !== 'edvd' && D.ps && D.ps.candy != null && J.start && J.start.ps && J.start.ps.candy != null) J.candyTot = Math.max(J.candyTot || 0, D.ps.candy - J.start.ps.candy);
      if (!J.end.settled && ((same && Date.now() - J.end.t >= 50000) || Date.now() - J.end.t >= 115000)) J.end.settled = true;
      saveJ();
    }
    if (J.phase === 'done' && J.end && !J.end.settled && Date.now() - J.end.t >= 120000) { J.end.settled = true; saveJ(); } if (J.phase === 'done' && !J.prices) setTimeout(jumpPrices, 0); }
  function stepDone(st) {
    if (J.ok && J.ok[st.id]) return true;
    if (st.id === 'con' && J.ok && J.ok.ecs) return true;
    if (['candy', 'dvd', 'fdvd', 'con'].includes(st.id)) return used(st.id) >= st.of;
    return false;
  }
  function lockReason(st) {
    if (D && D.state === 'Traveling') return 'You are flying – land first';   // 0.2.2: items and the gym are closed in the air
    if (st.id === 'xan' && cdNow('drug') > 0) return `Drug cooldown ${hm(cdNow('drug'))}`;
    // 0.1.12: job points give happy over your max, which is lost at the next quarter-hour tick – only unlock them when the
    // rest of the jump (candy/eDVD and Ecstasy) can follow straight after
    if (st.id === 'perk') {
      if (cdNow('drug') > 0) return `Drug cooldown ${hm(cdNow('drug'))} – use job points right before the jump (happy over max is lost at the tick)`;
      const sweets = cfg.jump === 'edvd' ? cfg.edvd > 0 && !used('dvd') : cfg.candy > 0 && !used('candy');
      if (sweets && cdNow('booster') > 0) return `Booster cooldown ${hm(cdNow('booster'))} – use job points when the candy unlocks`;
    }
    if (st.id === 'ecs' && cdNow('drug') > 0) return `Drug cooldown ${hm(cdNow('drug'))} – Ecstasy can't be taken yet`;
    if (['candy', 'dvd'].includes(st.id) && !used(st.id) && cdNow('booster') > 0) return `Booster cooldown ${hm(cdNow('booster'))} – ${st.id === 'dvd' ? 'eDVD' : 'candy'} unlocks at 0 (full ${st.of})`;
    if (['candy', 'dvd', 'fdvd'].includes(st.id) && cdNow('booster') > 86400) return counting() ? 'Booster cooldown is full (24h) – press ✓ to go to the next step' : 'Booster cooldown over 24h – wait';
    if (st.act === 'train') {
      if (!(J.ok && J.ok.ecs)) return 'Take Ecstasy first – then train';
      const TS = trainStat(); if (TS && !TS.ok) return `${STATS[TS.stat]} can't be trained in this gym – pick another stat or «Manual» in ⚙️ Settings`;
      if (D && !counting() && D.e < ePerTrain()) return `Not enough energy (${ePerTrain()}E per train)`;
    }
    if (st.id === 'ref' && D && D.points < 30) return 'Not enough points (30)';
    return '';
  }
  const SECS = { perk: 30, candy: 2, fdvd: 3, dvd: 3, con: 3, ecs: 10 };
  function tickWarn(P, st) {
    if (!st || !['perk', 'candy', 'dvd', 'con'].includes(st.id) || used('candy') || used('dvd') || (J.ok && J.ok.perk)) return null;
    let need = 30;
    for (const x of P.steps.slice(P.steps.indexOf(st))) { if (x.id === 'ecs') { need += SECS.ecs; break; } need += (SECS[x.id] || 0) * x.of; }
    const left = toTick(); return left < need ? { need, left } : null;
  }
  const inv = n => D && D.inv ? D.inv[n] || 0 : 0;
  function needs(P) {
    const left = id => { const st = P.steps.find(x => x.id === id); return st && !stepDone(st) ? Math.max(0, st.of - used(id)) : 0; };
    const xan = (J.ok && J.ok.xan) || E() > CAP - 250 ? 0 : Math.min(left('xan'), Math.ceil((CAP - 250 - E() + 1) / 250));
    const L = [['Xanax', xan, inv('Xanax')]];
    if (P.t === 'edvd') L.push(['Erotic DVD', left('dvd'), inv('Erotic DVD')]);
    else { L.push([CN(), left('candy'), inv(CN())]); if (cfg.fin) L.push(['Erotic DVD', left('fdvd'), inv('Erotic DVD')]); }
    if (P.t === 'console') L.push(['Game Console', J.ok && J.ok.ecs ? 0 : 1, inv('Game Console')]);
    L.push(['Ecstasy', left('ecs'), inv('Ecstasy')]);
    if (cfg.refill) L.push(['Points (refill)', J.ok && J.ok.ref ? 0 : 30, D ? D.points : 0]);
    return L;
  }
  const missing = P => D && D.inv ? needs(P).filter(([, n, h]) => n > h) : [];
  function waitFor() { const d = cdNow('drug'); return { s: d, why: d ? 'drug' : '' }; }
  // when all planned candy / eDVD fit again
  function boosterNote(P) {
    if (P.t === 'edvd' ? P.nD >= cfg.edvd : P.nC >= cfg.candy) return '';
    const per = P.t === 'edvd' ? 21600 : 1800, want = P.t === 'edvd' ? cfg.edvd : cfg.candy, wait = Math.max(0, boosterBase() - (86400 - (want - 1) * per * boostF()));
    return `Booster cooldown ${hm(cdNow('booster'))}: ${P.t === 'edvd' ? `${P.nD} of ${want} eDVD` : `${P.nC} of ${want} candy`} fit now – all ${want} fit in ${hm(wait)}. You can still start and stack Xanax.`;
  }

  /* =====================================================================
   *  ACTIONS – one click = one thing (open a Torn page, or mark a step)
   * ===================================================================*/
  function say(t, err) { msg = t; msgErr = !!err; const m = document.getElementById('jpy-msg'); if (m) { m.textContent = t; m.className = 'msg' + (err ? ' err' : ''); } }
  function startJump() {
    if (!key) { setOpen = true; say('Add your API key first (⚙️ Settings).', true); return render(); }
    if (!D) { say('Reading your data from Torn …'); return refresh(true); }
    const stacked = D.e > (D.emax || 150);                    // Xanax already taken (here, on TornPDA or on the Items page)
    const w = waitFor(); if (w.s && !stacked) return say(`Not ready – ${w.why} cooldown ${hm(w.s)} left.`, true);
    if (missing(plan()).length && !missWarned) { missWarned = true; return render(); }
    missWarned = false;
    J = { fresh: true, phase: 'stacking', t0: Date.now(), jump: cfg.jump, jp: cfg.jp, used: {}, ok: {}, eTop: D.e, start: { e: D.e, happy: D.happy, booster: cdNow('booster'), drug: cdNow('drug'), stats: Object.assign({}, D.stats), points: D.points, ps: Object.assign({}, D.ps || {}) } };
    // a jump already going: count the Xanax in the stack (and candy already eaten) as done
    const xanIn = stacked ? Math.min(cfg.xan, Math.floor(D.e / 250)) : 0;
    if (xanIn && J.start.ps.xan != null) J.start.ps.xan -= xanIn;
    if (xanIn) { J.loc = { xan: xanIn }; J.used.xan = xanIn; }
    const candyIn = D.happy > (D.hmax || 0) && cdNow('booster') > 0 && cfg.jump !== 'edvd' ? Math.min(cfg.candy, Math.round(cdNow('booster') / (1800 * boostF()))) : 0;
    if (candyIn) { if (J.start.ps.candy != null) J.start.ps.candy -= candyIn; J.start.booster = 0; J.loc = Object.assign(J.loc || {}, { candy: candyIn }); J.used.candy = candyIn; J.ok.xan = true; goActive(); }
    if (D.e > CAP - 250) { J.ok.xan = true; say(`You already have ${fmt(D.e)} energy – one more Xanax would go over ${fmt(CAP)}, so Xanax is skipped.`); }
    else if (xanIn || candyIn) say(`Jump picked up: ${xanIn ? `${xanIn} Xanax in your stack` : ''}${xanIn && candyIn ? ', ' : ''}${candyIn ? `${candyIn} candy already eaten` : ''}. Items you use outside Jumpy count too.`);
    else say('Jump started. Step 1: stack Xanax.');
    saveJ(); render();
  }
  function go(where) { location.href = URLS[where]; }
  let staleOk = 0;
  async function doStep(id) {
    let P = plan(), st = P.steps.find(x => x.id === id); if (!st) return;
    // 0.2.0: one fresh read right before the jump really starts – this is the only time the counts depend on Torn's numbers
    if (J.phase === 'stacking' && id !== 'xan' && age() > 10) {
      say('Reading your energy and happy once …'); const good = await refresh(false);
      if (!good && Date.now() - staleOk > 15000) { staleOk = Date.now(); return say('Could not read Torn just now. Press again to start with the last numbers.', true); }
      P = plan(); st = P.steps.find(x => !stepDone(x)); if (!st || st.id !== id) { render(); return say('Your numbers changed – check the button and press again.', true); }
    }
    if (lockReason(st)) { say('Checking Torn …'); await refresh(false); const why = lockReason(st); if (why) return say(why, true); }   // 0.1.10: a lock from old data is read again before it stops you
    if (st.act === 'refill') return useRefill();
    if (st.act === 'perk') return useJobPoints();
    if (st.act === 'train') return useTrain(st);
    if (st.nav) {
      if (st.nav === 'gym') { ui.min = true; saveUi(); }
      if (st.nav === 'gym' && onGym()) { render(); return say('Train with Torn\'s buttons – Jumpy follows your energy.'); }
      return go(st.nav);
    }
    useItem(st);
  }
  // One click = one item, the same request Torn's own «Okay» sends on the Items page (TornTools Quick items does the same).
  // Console: always Hardcore (energy 5).
  const KNOWN_IDS = { 'Xanax': 206, 'Ecstasy': 197, 'Game Console': 104, 'Bag of Chocolate Kisses': 210 };
  const rfc = () => { const m = document.cookie.match(/(?:^|; )rfc_v=([^;]+)/); return m ? m[1] : ''; };
  let using = false, refreshT = 0;
  async function useItem(st) {
    if (using) return;
    const id = (D && D.ids && D.ids[st.item]) || KNOWN_IDS[st.item];
    if (!id) return say(`Could not find ${st.item} in your inventory – press ⟳ and try again.`, true);
    using = true; say(`Using ${st.item} …`);
    if (st.id !== 'xan' && J.phase === 'stacking') goActive();
    J.pend = { id: st.id, t: Date.now() }; saveJ();
    const body = new URLSearchParams({ step: 'useItem', id: String(id), itemID: String(id), item: String(id) });
    if (st.id === 'con') body.set('energy', '5');
    let r, txt = '';
    try { txt = await (await fetchT(`https://www.torn.com/item.php?rfcv=${rfc()}`, { method: 'POST', body, credentials: 'same-origin', headers: { 'x-requested-with': 'XMLHttpRequest' } })).text(); r = JSON.parse(txt); }
    catch (e) { using = false; unsure(st.id, txt); return say(`Torn did not answer as expected${txt ? ': ' + txt.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 140) : ''}. It was not counted – wait a minute and press ⟳ to check.`, true); }
    using = false; J.pend = null;
    const text = String(r.text || r.msg || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (!r.success) { lg(`${st.id} NO: ${text.slice(0, 90)}`); 
      // 0.2.3: «You're full up» = no more room for candy, so this step is over
      if (counting() && ['candy', 'dvd', 'fdvd'].includes(st.id) && /full up/i.test(text) && (st.id === 'fdvd' || used(st.id))) { J.ok = J.ok || {}; J.ok[st.id] = true; J.no = null; track(); render(); return say('Torn says you are full up – going on to the next step.'); }
      if (counting()) J.no = { id: st.id, m: text.slice(0, 140) }; saveJ(); render(); return say(text || 'Torn said no.', true); }
    J.loc = J.loc || {}; J.used = J.used || {}; J.ok = J.ok || {};
    J.used[st.id] = J.loc[st.id] = Math.max(J.used[st.id] || 0, J.loc[st.id] || 0) + 1;
    J.clk = J.clk || {}; J.clk[st.id] = (J.clk[st.id] || 0) + 1;      // 0.2.3: your own presses, for the summary
    J.pressT = Date.now();
    if (D && D.inv) D.inv[st.item] = Math.max(0, (D.inv[st.item] || 0) - (st.id === 'con' ? 0 : 1));
    if (st.id !== 'xan') { J.ok.xan = true; if (J.phase === 'stacking') goActive(); }
    if (['con', 'ecs', 'fdvd'].includes(st.id) && J.nC == null) J.nC = J.used.candy || 0;    // candy is finished – lock the count
    if (st.id === 'ecs' && J.nD == null) J.nD = J.used.dvd || 0;
    // 0.2.1: also «You now have 400/150 energy, 3425/3350 happiness» (Xanax)
    const now = text.match(/([\d,]+)\s*\/\s*[\d,]+ happiness/i), gain = text.match(/You gain (?:[\d,]+ energy and )?([\d,]+) happiness/i), nowE = text.match(/([\d,]+)\s*\/\s*[\d,]+ energy/i), num = v => +String(v).replace(/,/g, '');
    const before = D ? D.happy : 0;
    if (D) {
      // Torn's answer first; if it has no number, the known happy of the item
      const known = { candy: candyH(), dvd: dvdH(), fdvd: dvdH(), con: hasGamer() ? 200 : 100, xan: 75 }[st.id] || 0;
      const h = now ? num(now[1]) : gain ? before + num(gain[1]) : st.id === 'ecs' ? Math.min(HMAX, before * 2) : before + known;
      D.happy = Math.min(HMAX, h);
      if (st.id === 'xan') { D.e = nowE ? num(nowE[1]) : Math.min(CAP, D.e + 250); J.eTop = Math.max(J.eTop || 0, D.e); J.xanT = Date.now(); J.xanE = D.e; J.used.xan = Math.floor(D.e / 250); }
      if (st.id === 'con') D.e = Math.max(0, D.e - 5);
      if (counting()) { J.h = D.happy; J.e = D.e; }
    }
    if (st.id === 'ecs') { J.preEcs = before; J.ok.ecs = true; J.ecsHappy = D ? D.happy : 0; if (D) { J.eEcs = D.e; J.eEcsExact = true; } }
    lg(`${st.id} ${used(st.id)} ok · E ${D ? D.e : '?'} · happy ${D ? D.happy : '?'}${now || gain ? '' : ' (calculated)'}`);
    if (D) save('data', D);
    saveJ(); say(text || `${st.item} used.`);
    if (!counting()) { clearTimeout(refreshT); refreshT = setTimeout(() => refresh(false), 1200); }
    track(); render();
  }
  // the request may or may not have reached Torn (no answer, page closed) – never guess, tell the user
  function unsure(id, txt) { J.pend = null; J.unsure = true; J.pressT = Date.now(); saveJ(); lg(`${id} NO ANSWER ${String(txt || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 60)}`); render(); }
  // 0.1.10: one click = the same request Torn's Points page sends for «Refill Energy Bar» (30 points)
  async function useRefill() {
    if (using) return;
    using = true; say('Refilling energy (30 points) …'); J.pend = { id: 'ref', t: Date.now() }; saveJ();
    let r, txt = '';
    try { const fd = new FormData(); fd.append('key', 'refillEnergy'); txt = await (await fetchT(`https://www.torn.com/page.php?sid=pointsBuildingExchange&rfcv=${rfc()}`, { method: 'POST', body: fd, credentials: 'same-origin', headers: { 'x-requested-with': 'XMLHttpRequest' } })).text(); r = JSON.parse(txt); }
    catch (e) { r = null; }
    using = false; J.pend = null; if (!r) { unsure('ref', txt); return say('Torn did not answer. It was not counted – wait a minute and press ⟳ to check.', true); }
    const err = r && String(r.error || r.msg || r.text || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
    if (!r.success) { lg(`refill NO: ${(err || '').slice(0, 90)}`); J.refFail = true; saveJ(); render(); return say(`Refill did not go through${err ? ': ' + err : ''}. Use Torn's Points page – the button now opens it.`, true); }
    J.ok = J.ok || {}; J.loc = J.loc || {}; J.ok.gym = true; J.ok.ref = true; J.loc.ref = 1;
    if (D) { D.e = Math.max(D.e, D.emax || 150); if (r.points != null) D.points = +r.points; save('data', D); }
    J.e = D ? D.e : 150; J.refT = J.pressT = Date.now(); lg(`refill ok · E ${J.e}`);
    saveJ(); say('Energy refilled – train the rest in the gym.');
    track(); render();
  }
  // 0.1.18: one click = one training – the same request Torn's own TRAIN button sends (gym.php?step=train, JSON
  // {step, stat, repeats}). repeats = all your energy ÷ the gym's energy per train. Nothing is retried by itself.
  async function useTrain(st) {
    if (using) return;
    const ept = ePerTrain(), n = Math.floor(E() / ept);
    if (n < 1) return say(`Jumpy counts ${fmt(E())}E – not enough for one train (${ept}E). Press ⟳ to read again, or ✓ if you are finished.`, true);
    using = true; J.pend = { id: st.id, t: Date.now() }; saveJ(); say(`Training ${STATS[st.stat]} – ${fmt(n * ept)}E …`);
    let r, txt = '';
    try {
      txt = await (await fetchT(`https://www.torn.com/gym.php?step=train&rfcv=${rfc()}`, { method: 'POST', credentials: 'same-origin',
        headers: { 'X-Requested-With': 'XMLHttpRequest', Accept: 'application/json', 'Content-Type': 'application/json' },
        body: JSON.stringify({ step: 'train', stat: st.stat, repeats: n }) })).text();
      r = JSON.parse(txt);
    } catch (e) { r = null; }
    using = false; J.pend = null; if (!r) { unsure(st.id, txt); return say('Torn did not answer. It was not counted – wait a minute and press ⟳ to check.', true); }
    const m = r ? plain(r.gainMessage || r.message || r.text || r.error || '') : '';
    if (!r.success) { lg(`${st.id} NO: ${m.slice(0, 90)}`); J.no = { id: st.id, m: m.slice(0, 140) }; saveJ(); render(); return say(`Training did not go through${m ? ': ' + m.slice(0, 160) : ''}. Press again, or train on Torn's gym page.`, true); }
    J.ok = J.ok || {}; J.trained = J.trained || {}; J.trained[st.stat] = (J.trained[st.stat] || 0) + (+r.energySpent || n * ept);
    if (D) {
      const nv = r.stat && r.stat.newValue != null ? +String(r.stat.newValue).replace(/,/g, '') : NaN;
      if (!isNaN(nv)) { D.stats[st.stat] = nv; J.seen = J.seen || {}; J.seen[st.stat] = nv; } else J.noNv = true;
      const e = r.energy != null ? val(r.energy) : NaN; D.e = !isNaN(e) && typeof r.energy !== 'object' ? e : (r.energy && r.energy.available != null ? +r.energy.available : Math.max(0, D.e - (+r.energySpent || n * ept)));
      J.e = D.e; J.pressT = J.gymT = Date.now(); D.raw = null;
      if (D.e < ept) J.ok[st.id] = true;                         // energy left (more than Jumpy counted): the button stays for the rest
      lg(`${st.id} ok · used ${r.energySpent != null ? r.energySpent : '?'}E · left ${D.e}E · ${m.slice(0, 80)}`);
      save('data', D);
    }
    saveJ(); say(m || `${STATS[st.stat]} trained.`);
    track(); render();
  }
  let nowId = '', nowSince = 0;
  // 0.1.10: job special in one click – the same two requests Torn's job page sends (choose special → exchange points)
  async function specialIds() {
    const c = load('specIds', null); if (c && c.co === cfg.co && Date.now() - c.t < 7 * 864e5) return c.m;
    const html = await (await fetch('https://www.torn.com/companies.php', { credentials: 'same-origin' })).text();
    const doc = new DOMParser().parseFromString(html, 'text/html'), f = [...doc.querySelectorAll('form')].find(x => /specialuse/.test(x.getAttribute('action') || '')), m = {};
    if (f) for (const li of f.querySelectorAll('li.special')) { const r = li.querySelector('input[type=radio]'), t = li.querySelector('.title'); if (r && t) m[t.textContent.trim()] = { ID: r.value, sid: r.getAttribute('specialid') }; }
    if (Object.keys(m).length) save('specIds', { co: cfg.co, t: Date.now(), m });
    return m;
  }
  const tornPost = async (url, data) => (await fetch(`https://www.torn.com/${url}${url.includes('?') ? '&' : '?'}rfcv=${rfc()}`, { method: 'POST', body: new URLSearchParams(data), credentials: 'same-origin', headers: { 'x-requested-with': 'XMLHttpRequest' } })).text();
  const plain = t => String(t || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  async function useJobPoints() {
    if (using) return;
    using = true; say('Using job points …');
    let msgs = [], fail = '';
    try {
      const ids = await specialIds(); let jp = J.jp != null ? J.jp : cfg.jp;
      for (const x of specials().filter(x => cfg.spec === 'auto' || x.n === cfg.spec)) {
        const k = Math.floor(jp / x.c); if (!k) continue;
        const id = ids[x.n]; if (!id) { fail = `could not find «${x.n}» on your job page`; break; }
        const t1 = await tornPost('companies.php?step=specialuse', { ID: id.ID, specialid: id.sid }); let a; try { a = JSON.parse(t1); } catch (e) { a = null; }
        if (!a || !a.action) { fail = plain(a ? a.msg : t1).slice(0, 140) || 'Torn did not answer as expected'; break; }
        const t2 = await tornPost(a.action, { ID: a.ID || id.ID, specialid: a.specialid || id.sid, amount: String(k * x.c) }); let b; try { b = JSON.parse(t2); } catch (e) { b = { msg: t2 }; }
        const txt = plain(b.msg || b.text || t2); if (b.error || /not enough|can't|cannot|error|invalid/i.test(txt)) { fail = txt.slice(0, 140) || 'Torn said no'; break; }
        msgs.push(txt.slice(0, 140) || `${k}× ${x.n} used`); jp -= k * x.c;
      }
    } catch (e) { fail = 'could not reach Torn'; }
    using = false;
    if (fail) { say(`Job points: ${fail}. You can use them on Torn's job page (→ Job tab).`, true); return render(); }
    J.ok = J.ok || {}; if (J.phase === 'stacking') goActive(); J.ok.perk = true; J.ok.xan = true;
    J.h = D.happy = Math.min(HMAX, D.happy + plan().jp.h); J.pressT = Date.now(); lg(`job points ok · happy ${J.h} (calculated)`);
    if (counting()) replan(); saveJ(); say(msgs.join(' · ') || 'Job points used.');
    render();
  }
  let armId = '', armT = 0, pressUntil = 0, stepLockUntil = 0, shownId = '', flashT = 0;
  // mark every step before this one as done (skip ahead, ✓)
  function closeBefore(id) {
    J.ok = J.ok || {};
    if (id !== 'xan') { J.ok.xan = true; if (J.phase === 'stacking') goActive(); }
    const P = plan(); for (const st of P.steps) { if (st.id === id) break; J.ok[st.id] = true; }
    const order = P.steps.map(x => x.id), ci = order.indexOf('candy'), di = order.indexOf('dvd'), ii = order.indexOf(id);
    if (ci >= 0 && ii > ci && J.nC == null) J.nC = (J.used && J.used.candy) || 0;
    if (di >= 0 && ii > di && J.nD == null) J.nD = (J.used && J.used.dvd) || 0;
    saveJ();
  }
  function markDone(id) {
    if (id !== nowId || Date.now() - nowSince < 1500) { render(); return say('The green step just changed – press ✓ again if you meant it.', true); }
    if (id === 'ecs' && !confirm('Mark Ecstasy as taken without using it from Jumpy?')) return;
    J.ok = J.ok || {}; J.ok[id] = true; if (id === 'xan') J.xanMan = true;   // your choice: jump with the energy you have
    if (id !== 'xan') { J.ok.xan = true; if (J.phase === 'stacking') goActive(); }
    const P = plan(); for (const st of P.steps) { if (st.id === id) break; J.ok[st.id] = true; }
    const order = P.steps.map(x => x.id), ci = order.indexOf('candy'), di = order.indexOf('dvd'), ii = order.indexOf(id);
    if (ci >= 0 && ii >= ci && J.nC == null) J.nC = (J.used && J.used.candy) || 0;
    if (di >= 0 && ii >= di && J.nD == null) J.nD = (J.used && J.used.dvd) || 0;
    if (counting() && D) {
      if (id === 'ecs') { J.h = Math.min(HMAX, J.h * 2); J.ecsHappy = J.h; }
      if (id === 'gym' || id === 'gym2') { J.e = 0; J.gymT = Date.now(); }
      if (id === 'ref') { J.e = J.lock.emax; J.refT = Date.now(); }
      D.raw = null; overlay();
    }
    lg(`✓ ${id} marked done by you`);
    track(); saveJ(); render();
  }
  // 0.2.1: no refill this time – end the jump here (nothing in Torn changes)
  function noRefill() {
    if (nowId !== 'ref' || !J.ok || J.ok.ref) return render();
    if (!confirm('Finish the jump without an energy refill?')) return;
    J.noRef = true; J.ok.gym = true; J.ok.ref = true; J.ok.gym2 = true; J.unsure = false; J.no = null; J.pend = null; lg('no refill – finished by you');
    track(); saveJ(); render();
  }
  function closeJump() { J = { phase: 'idle', fresh: true }; saveJ(); say('Jump closed. The Next jump box counts down.'); render(); }
  function cancelJump() { if (!confirm('Stop this jump in Jumpy? (Nothing in Torn changes.)')) return; J = { phase: 'idle', fresh: true }; saveJ(); render(); }

  /* =====================================================================
   *  UI
   * ===================================================================*/
  // white line icon on a yellow gradient – same look as Torn's other chat-bar buttons (rounded top, 38×38)
  const SMILE = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M8 14.2c1 1.7 2.3 2.5 4 2.5s3-.8 4-2.5"/><path d="M9 9.6v.6M15 9.6v.6" stroke-width="2.4"/></svg>`;
  const CSS = `
  #jpy-btn{position:relative;background:linear-gradient(#e8b923,#8a6500) !important;color:#fff !important}
  #jpy-btn:hover{background:linear-gradient(#f5cc45,#a37a08) !important}
  #jpy-btn svg{stroke:#fff !important;fill:none !important;color:#fff !important}#jpy-btn svg *{stroke:#fff !important;fill:none !important}
  #jpy-btn.jpy-float{position:fixed;right:14px;bottom:184px;z-index:999999;width:44px;height:44px;border:0;border-radius:6px;cursor:pointer;box-shadow:0 2px 10px #000a;display:flex;align-items:center;justify-content:center}
  #jpy-btn .dot{position:absolute;top:-4px;right:-4px;width:10px;height:10px;border-radius:50%;background:#6aa84f;border:1.5px solid #fff;display:none}
  #jpy-btn.run .dot{display:block}
  #jpy{position:fixed;right:8px;top:62px;z-index:999999;width:440px;max-width:calc(100vw - 16px);max-height:calc(100vh - 116px);overflow-y:auto;overscroll-behavior:contain;display:none;flex-direction:column;background:#1b1b1b;color:#ddd;font:13px/1.4 Arial,sans-serif;border:2px solid #f1c232;border-radius:8px;box-shadow:0 6px 20px #000c;text-align:left}
  #jpy *{box-sizing:border-box}
  #jpy.open{display:flex}
  #jpy header{display:flex;align-items:center;gap:6px;padding:7px 9px;border-bottom:1px solid #333;flex-wrap:wrap;background:#141414}
  #jpy header .ttl{font-size:15px;color:#fff;font-weight:bold}#jpy header .ver{color:#777;font-size:11px}#jpy .sp{flex:1}
  #jpy header .ad{color:#888;font-size:9px;line-height:1.2;max-width:150px}#jpy header .ad a{color:#8ab4f8}
  #jpy button,#jpy select,#jpy input{font:13px Arial,sans-serif;color:#eee;background:#2a2a2a;border:1px solid #555;border-radius:4px}
  #jpy button{padding:5px 9px;cursor:pointer;height:auto;line-height:1.3}#jpy button:hover{border-color:#999}
  #jpy select{padding:4px 6px}#jpy input[type=number],#jpy input[type=password]{padding:4px 6px;font-size:16px}
  #jpy input[type=checkbox]{width:17px;height:17px}
  #jpy button.on{background:#7f6000;border-color:#f1c232}
  #jpy .pick{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;padding:8px 9px 0}
  #jpy .pick button{min-height:42px;font-size:14px;font-weight:bold}#jpy .pick button.on{background:#38761d;border-color:#6aa84f;color:#fff}
  #jpy .pick button[aria-disabled]{opacity:.45;cursor:not-allowed}
  #jpy .opts{display:flex;flex-wrap:wrap;gap:8px;padding:7px 9px;border-bottom:1px solid #333;align-items:center;color:#ccc}
  #jpy .stats{display:grid;grid-template-columns:1fr 1fr;gap:6px;padding:8px 9px}
  #jpy .st{background:#222;border:1px solid #333;border-radius:4px;padding:6px 8px;min-width:0}
  #jpy .st .k{font-size:11px;color:#999}#jpy .st .n{font-size:18px;font-weight:bold;color:#fff;white-space:nowrap}#jpy .st .n small{font-size:12px;color:#999;font-weight:normal}
  #jpy .eg{display:grid;grid-template-columns:1fr 1fr;gap:0 8px;font-size:13px;font-weight:bold;color:#f1c232;margin-top:2px}#jpy .eg small{color:#999;font-weight:normal;font-size:10px;margin-right:2px}
  #jpy .hp{grid-column:1/-1}#jpy .meter{height:9px;background:#333;border-radius:5px;overflow:hidden;margin-top:4px}#jpy .meter i{display:block;height:100%;background:#f1c232}
  #jpy .cd{grid-column:1/-1;display:flex;gap:6px}#jpy .cd .st{flex:1}#jpy .cd .n{font-size:15px}#jpy .cd .n small{display:block;font-size:10px;white-space:normal}
  #jpy .tl{display:flex;justify-content:space-between;gap:4px;font-size:12px;color:#ccc}#jpy .tl b{font-size:12px}
  #jpy .tick{float:right;font-size:12px;font-weight:bold}#jpy .tick.ok{color:#93c47d}#jpy .tick.hot{color:#e06666}
  #jpy .startbar{padding:0 9px 8px;display:grid;gap:5px}
  #jpy .jt{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:7px 9px 0;color:#ccc}#jpy .jt button{padding:2px 8px;font-size:12px}
  #jpy .nowbox{margin:0 9px 8px;padding:8px;border:1px solid #6aa84f;background:#232a1f;border-radius:6px;display:grid;gap:6px}
  #jpy .nowbox .pr{font-size:12px;color:#bbb}#jpy .nowbox .pr b{color:#fff}
  #jpy .nowbox .row{display:flex;gap:6px}#jpy .nowbox .act.big{flex:1;min-height:52px;font-size:16px}
  #jpy details.all{margin:0 9px 6px}#jpy details.all summary{cursor:pointer;color:#999;font-size:12px;padding:3px 0}
  #jpy .act.cool{opacity:.6}
  #jpy .nowbox.fresh{border-color:#93c47d;box-shadow:0 0 0 2px #93c47d inset}#jpy .nowbox.fresh .act.big{opacity:.75}
  #jpy .act{min-width:140px;min-height:40px;font-weight:bold;border-radius:5px}
  #jpy .act.go{background:#274e13;border-color:#6aa84f;color:#fff}#jpy .act.warn{background:#7f6000;border-color:#f1c232;color:#fff}
  #jpy .act.lock{color:#777;cursor:not-allowed}#jpy .act.fin{color:#888;background:#262626}#jpy .act.nav{background:#1c3d5a;border-color:#6fa8dc;color:#fff}
  #jpy .startbar .act{width:100%;font-size:15px;min-height:46px}
  #jpy .steps{padding:0 9px 6px}
  #jpy .step{display:grid;grid-template-columns:24px minmax(0,1fr) auto;gap:7px;align-items:center;padding:7px 4px;border-top:1px solid #2a2a2a}
  #jpy .step .no{width:22px;height:22px;border-radius:50%;background:#333;color:#bbb;display:grid;place-items:center;font-size:11px;font-weight:bold}
  #jpy .step .nm{font-weight:bold;color:#fff}#jpy .step .cnt{font-size:12px;color:#999}
  #jpy .step.done .no{background:#38761d;color:#fff}#jpy .step.done .nm{color:#b6d7a8}
  #jpy .step.now{background:#232a1f;border-radius:4px}#jpy .step.now .no{background:#6aa84f;color:#111}#jpy .step.pre{opacity:.55}
  #jpy .noref{width:100%;margin-top:7px;background:#333;color:#ddd;border:1px solid #666}
  #jpy .why{grid-column:2/-1;font-size:12px;color:#f1c232}
  #jpy .btns{display:flex;gap:4px;align-items:center}#jpy .ok{min-height:40px;padding:4px 8px}
  #jpy .warnbox{margin:8px 9px 0;padding:8px 10px;border:1px solid #f1c232;background:#2e2600;border-radius:5px;color:#ffe599}
  #jpy .warnbox b{color:#fff}
  #jpy .sum{margin:0 9px 9px;border:1px solid #6aa84f;background:#1f2a1b;border-radius:5px;padding:9px 11px}
  #jpy .sum h3{margin:0 0 5px;font-size:15px;color:#b6d7a8}#jpy .sum .big{font-size:18px;font-weight:bold;color:#fff}
  #jpy .sum dl{display:grid;grid-template-columns:auto 1fr;gap:2px 10px;margin:4px 0 0}#jpy .sum dt{color:#999}#jpy .sum dd{margin:0;color:#fff}
  #jpy .foot{border-top:1px solid #333;padding:7px 9px;display:flex;flex-wrap:wrap;gap:6px;align-items:center}
  #jpy .stock{flex-basis:100%;display:flex;flex-wrap:wrap;gap:3px 9px;font-size:12px}#jpy .stock .k{color:#999}#jpy .stock .y{color:#93c47d}#jpy .stock .x{color:#e06666;font-weight:bold}
  #jpy .msg{flex-basis:100%;color:#b6d7a8;min-height:16px}#jpy .msg.err{color:#e06666}
  #jpy .hint{color:#999;font-size:12px}
  #jpy .setp{padding:9px;display:grid;gap:7px}#jpy .setp h4{margin:0;color:#fff;font-size:14px}
  #jpy .setp label{display:flex;gap:6px;align-items:center;flex-wrap:wrap;color:#ccc}
  #jpy .setp ul{margin:3px 0 0;padding-left:18px}
  #jpy .adv{border:1px solid #444;border-radius:5px;padding:6px 8px;display:grid;gap:7px}#jpy .adv summary{cursor:pointer;color:#ccc}
  #jpy table.tos{border-collapse:collapse;width:100%;font-size:12px}#jpy table.tos th,#jpy table.tos td{border:1px solid #444;padding:4px 6px;text-align:left;vertical-align:top}#jpy table.tos th{color:#ffe599;font-weight:normal;white-space:nowrap}
  #jpy hr{border:0;border-top:1px solid #444;width:100%;margin:2px 0}
  #jpy .mini{display:none;padding:6px 9px;gap:8px;align-items:center;cursor:pointer}#jpy .mini:hover{background:#222}#jpy .mini b{color:#fff}#jpy .mini .act{min-width:0;min-height:36px;margin-left:auto;padding:4px 10px}
  #jpy.min{width:330px}#jpy.min .mini{display:flex}#jpy.min .body,#jpy.min header .ad{display:none}
  #jpy.setting .main{display:none}
  @media (max-width:700px){#jpy{right:4px;left:4px;width:auto;top:56px}#jpy.min{width:auto}}`;

  function build() {
    if (!document.body) return;
    if (!document.getElementById('jpy-css')) { const st = document.createElement('style'); st.id = 'jpy-css'; st.textContent = CSS; (document.head || document.body).appendChild(st); }
    if (!document.getElementById('jpy')) { const w = document.createElement('div'); w.id = 'jpy'; w.setAttribute('role', 'region'); w.setAttribute('aria-label', 'Jumpy'); document.body.appendChild(w); w.addEventListener('click', onClick); w.addEventListener('change', onChange); }
    let b = document.getElementById('jpy-btn');
    const ref = document.getElementById('notes_panel_button');            // Torn's own chat-bar button (bottom right)
    if (ref && (!b || b.classList.contains('jpy-float') || !b.isConnected)) {
      if (b) b.remove();
      b = document.createElement('button'); b.type = 'button'; b.id = 'jpy-btn'; b.title = 'Jumpy – happy jump';
      b.className = ref.className;                                         // borrow Torn's size/spacing at runtime
      b.innerHTML = SMILE + '<span class="dot"></span>';
      const svg = ref.querySelector('svg'); if (svg && svg.getAttribute('class')) b.querySelector('svg').setAttribute('class', svg.getAttribute('class'));
      ref.parentElement.insertBefore(b, ref); b.onclick = toggle;
    } else if (!ref && !b) {
      b = document.createElement('button'); b.type = 'button'; b.id = 'jpy-btn'; b.title = 'Jumpy – happy jump'; b.className = 'jpy-float';
      b.innerHTML = SMILE + '<span class="dot"></span>'; document.body.appendChild(b); b.onclick = toggle;
    }
    b.classList.toggle('run', J.phase === 'stacking' || J.phase === 'active');
  }
  function toggle() { ui.open = !ui.open; if (ui.open) ui.min = onGym() && J.phase !== 'idle' && J.phase !== 'done'; saveUi(); render(); if (ui.open && key && age() > 60) refresh(); }

  function render() {
    if (!J.fresh) syncJ();                                    // 0.1.21: always draw the newest saved step
    build();
    const w = document.getElementById('jpy'); if (!w) return;
    w.classList.toggle('open', !!ui.open); w.classList.toggle('min', !!ui.min); w.classList.toggle('setting', setOpen);
    if (!ui.open) return;
    const P = plan(), idle = J.phase === 'idle', running = J.phase === 'stacking' || J.phase === 'active', done = J.phase === 'done';
    const firstOpen = idle ? -2 : P.steps.findIndex(st => !stepDone(st));
    { const nid = firstOpen >= 0 ? P.steps[firstOpen].id : ''; if (nid !== nowId) { nowId = nid; nowSince = Date.now(); } }
    const W = waitFor(), sp = specials();
    let h = `<header><span class="ttl">😊 Jumpy</span><span class="ver">v${VERSION}</span>
      <span class="ad">Like it? Send a Xanax to <a href="https://www.torn.com/profiles.php?XID=4422625" target="_blank">Toppzy</a></span><span class="sp"></span>
      ${key ? `<button data-a="ref" title="Read energy, happy and cooldowns now">⟳</button>` : ''}<button data-a="set" class="${setOpen ? 'on' : ''}" title="Settings">⚙️</button><button data-a="min" title="Minimize">${ui.min ? '▢' : '▁'}</button></header>`;
    // compact strip (gym page)
    const cur = idle || done ? null : P.steps[firstOpen];
    const lab = `<span>⚡ <b>${fmt(E())}</b>E · 😊 <b>${fmt(D ? D.happy : 0)}</b></span>`;
    const s0 = (J.start && J.start.stats) || {}, s1 = (J.end && J.end.stats) || {}, gainK = Object.keys(STATS).filter(k => (s1[k] || 0) > (s0[k] || 0)), gainT = gainK.reduce((t, k) => t + s1[k] - s0[k], 0);
    const status = done ? `<span style="color:#93c47d">✓ Jump complete${gainT > 0 ? ` · +${fmt(gainT)} ${gainK.length === 1 ? STATS[gainK[0]] : 'stats'}` : ''}${J.end && J.end.settled === false ? ' ⏳' : ''}</span>`
      : !key ? '<span style="color:#f1c232">Add API key</span>'
      : W.s ? `<span>Next jump <b style="color:#e06666">${hm(W.s)}</b></span>` : '<span>Next jump <b style="color:#93c47d">Ready now</b></span>';
    h += `<div class="mini" data-a="expand" title="Click to open Jumpy">${cur && cur.nav === 'gym' && onGym() ? `${lab}<span style="margin-left:auto;color:#93c47d">🏋 Train here</span><button class="ok" data-a="done" data-id="${cur.id}" title="Mark this step done">✓</button>`
      : cur ? `${lab}<button class="act ${cur.nav ? 'nav' : 'go'}" data-a="step" data-id="${cur.id}">${cur.btn}</button>` : `${lab}<span style="margin-left:auto">${status}</span>`}</div>`;
    h += `<div class="body">`;
    if (setOpen) h += viewSettings();
    h += `<div class="main">`;
    if (!key) h += `<div class="warnbox">🔑 <b>Add your Torn API key</b> to start – Jumpy reads your energy, happy and cooldowns with it. <button data-a="set">⚙️ Settings</button></div>`;
    { const TS = trainStat(); h += `<div class="jt"><span>${{ console: '🎮 Console', candy: '🍬 Candy', edvd: '📀 eDVD' }[cfg.jump]} jump · ${TS ? `<b style="color:#f1c232">★ ${STATS[TS.stat]}</b>` : '<b>Manual training</b>'}</span><button data-a="set" title="Change in Settings">change</button></div>`; }
    if (sp.length) {
      const JP = jobPlan(), need = sp.find(x => x.n === cfg.spec) || sp[sp.length - 1];
      h += `<div class="opts">${sp.length > 1 ? `<label>Special <select data-c="spec"><option value="auto">Best for my points</option>${sp.map(x => `<option value="${esc(x.n)}" ${cfg.spec === x.n ? 'selected' : ''}>${x.n} (+${fmt(x.h)} / ${x.c} JP)</option>`).join('')}</select></label>` : ''}
        ${D && D.jpApi != null ? `<span>Job points <b style="color:#fff">${cfg.jp}</b> <span class="hint">(from Torn)</span></span>` : `<label>Job points <input type="number" data-c="jp" min="0" max="999" value="${cfg.jp}" style="width:70px"></label>`}${JP.used.length ? `<span class="hint">+${fmt(JP.h)} happy</span>` : `<span class="hint" style="color:#f1c232">${need.n} needs ${need.c} JP</span>`}</div>`;
    }
    if (P.t === 'console' && !hasGamer()) h += `<div class="warnbox">⚠ <b>No Gamer perk.</b> Without a 5★ Toy Shop or Game Shop job the console gives only about half the happy. The plan puts ~30 % of your energy on the console instead of 41 %. <button data-a="set">⚙️ Job in Settings</button></div>`;
    const pct = D ? Math.min(100, J.ok && J.ok.ecs ? 100 : D.happy / Math.max(1, P.target) * 100) : 0, hot = D && D.happy > (D.hmax || 0) && toTick() < 180;
    const tl = (lab, s) => `<div class="tl"><span>${lab}</span><b style="color:${s ? '#e06666' : '#93c47d'}">${s ? hm(s) : 'ready'}</b></div>`;
    const eaten = running && J.used && (J.used.candy || J.used.dvd);     // 0.1.10: after the jump the candy time is the booster cooldown again
    const timeline = tl('💊 Xanax', cdNow('drug')) + (eaten ? `<div class="tl"><span>${cfg.jump === 'edvd' ? '📀 eDVD' : '🍬 Candy'}</span><b style="color:#93c47d">eaten ✓</b></div>` : tl(cfg.jump === 'edvd' ? '📀 eDVD' : '🍬 Candy', cdNow('booster')));
    const nj = running ? `<div class="n" style="color:#f1c232;font-size:13px">In progress</div>${timeline}`
      : `${timeline}<div class="hint" style="font-size:10px">${!key ? '' : W.s ? 'Start when Xanax is ready' : 'Start now – stack Xanax'}</div>`;
    const EG = expGains(P), AB = { strength: 'STR', defense: 'DEF', speed: 'SPD', dexterity: 'DEX' };
    h += `<div class="stats">
      <div class="st"><div class="k">Energy</div><div class="n">${fmt(E())} <small>/ ${fmt(D ? D.emax : 0)}</small></div></div>
      <div class="st"><div class="k" title="If all gym energy in this jump goes into that one stat">Expected gain${gymNow() ? ` · ${esc(gymNow().name)}` : ''}${cfg.book === 'gethard' ? ' · 📕 +20 %' : ''}</div>${EG ? `<div class="eg">${Object.keys(AB).map(k => `<span${P.stat === k ? ' style="color:#f1c232;font-weight:700" title="The stat this jump plans for"' : ''}><small>${P.stat === k ? '★ ' : ''}${AB[k]}</small> ${EG[k] == null ? '–' : EG[k] ? '+' + fmt(EG[k]) : '…'}</span>`).join('')}</div>` : '<div class="n">–</div>'}</div>
      <div class="st hp"><div class="k">Happy ${J.ok && J.ok.ecs ? '(Ecstasy taken)' : '→ target before Ecstasy'}<span class="tick ${hot ? 'hot' : 'ok'}" id="jpy-tick" title="Happy above your max drops back at the next quarter-hour tick">⏱ ${mmss(toTick())} to tick</span></div>
        <div class="n">${fmt(D ? D.happy : 0)} <small>${J.ok && J.ok.ecs ? '' : '/ ' + fmt(P.target)}</small></div><div class="meter"><i style="width:${pct}%"></i></div></div>
      <div class="cd"><div class="st"><div class="k">Drug cooldown</div><div class="n" style="color:${cdNow('drug') ? '#e06666' : '#93c47d'}">${hm(cdNow('drug'))}</div></div>
        <div class="st"><div class="k">Booster cooldown</div><div class="n">${hm(cdNow('booster'))}</div></div>
        <div class="st"><div class="k">Next jump</div>${nj}</div></div></div>`;
    if (idle) {
      const miss = missing(P);
      h += `<div class="startbar">${missWarned && miss.length ? `<div class="warnbox" style="margin:0" role="alert">⚠ <b>Missing in your inventory:</b> ${miss.map(([k, n, x]) => `${n - x} ${esc(k)}`).join(', ')}. The jump will stop at that step. Get them first, or start anyway.<br><button class="act warn" data-a="start" style="min-height:34px;margin-top:5px">Start anyway</button> <button data-a="nomiss">Cancel</button></div>`
        : `<button class="act ${(W.s && !(D && D.e > (D.emax || 150))) || !key ? 'lock' : 'go'}" data-a="start">▶ ${D && D.e > (D.emax || 150) ? 'CONTINUE' : 'START'} ${{ console: 'CONSOLE', candy: 'CANDY', edvd: 'eDVD' }[cfg.jump]} JUMP</button>`}
        ${W.s ? `<span class="hint">Ready in ${hm(W.s)} (${W.why} cooldown). The plan below is a preview.</span>` : ''}</div>`;
    }
    if (done) {
      const s0 = (J.start && J.start.stats) || {}, s1 = (J.end && J.end.stats) || {}, gained = Object.keys(STATS).filter(k => (s1[k] || 0) > (s0[k] || 0));
      const total = gained.reduce((t, k) => t + s1[k] - s0[k], 0);
      h += `<div class="sum" role="status"><h3>✓ Jump complete</h3><div class="big">${total > 0 ? '+' + fmt(total) : '…'} ${gained.length === 1 ? STATS[gained[0]] : 'stats'}${J.end && J.end.settled === false ? ' <span style="font-size:12px;color:#f1c232">⏳ updating…</span>' : ''}</div>${J.end && J.end.settled === false ? '<div class="hint" style="color:#f1c232">Torn\'s API can lag the last gym session – the numbers may still rise. Final in about a minute.</div>' : ''}
        <dl>${gained.map(k => `<dt>${STATS[k]}</dt><dd>${fmt(s0[k])} → ${fmt(s1[k])} (+${fmt(s1[k] - s0[k])})</dd>`).join('')}
        ${(() => { const u = usage(), pr = J.prices || {}; let cost = 0, known = true, np = false;
          for (const x of u) { const p = x.item === 'points' ? pr.points : pr[x.item]; if (p) cost += p * x.n * (x.item === 'points' ? 1 : 1); else if (x.item) known = false; if (x.np) np = true; }
          return `<dt>Used</dt><dd>${u.map(x => `${fmt(x.n)} ${esc(x.label)}`).join(' · ') || '–'}</dd>
          <dt>Cost</dt><dd>${cost ? `≈ $${fmt(cost)}${total > 0 ? ` · $${fmt(cost / total)} per stat` : ''}${known ? '' : ' (some prices missing)'}${np ? ' + the candy eaten outside Jumpy' : ''}` : (J.prices ? '–' : 'reading prices …')}</dd>`; })()}
        <dt>Next jump</dt><dd>Xanax ${W.s ? `in ${hm(W.s)}` : 'ready'} · ${cfg.jump === 'edvd' ? 'eDVD' : 'candy'} ${cdNow('booster') ? `in ${hm(cdNow('booster'))}` : 'ready'}</dd></dl>
        <button class="act go" data-a="close" style="margin-top:7px">✓ Close – back to waiting</button></div>`;
    }
    // 0.1.18: one main button – it changes to the next step after every press
    if (running && cur) {
      const st = cur, i = firstOpen, why = lockReason(st), tw = !why ? tickWarn(P, st) : null;
      const atT = !J.lock && st.id === 'con' && D && D.happy >= P.target && !(J.ok && J.ok.ecs);
      const cls = atT || tw ? 'warn' : why ? 'lock' : st.nav ? 'nav' : 'go';
      let cnt = '';
      if (st.id === 'xan') cnt = `${used('xan')} of ${st.of} in the stack · ${fmt(E())} / ${fmt(P.stackE)} energy`;
      else if (st.id === 'con') cnt = `${conUsed()} of ${J.lock ? '' : '~'}${st.of} · happy ${fmt(D ? D.happy : 0)}`;
      else if (st.act === 'train') cnt = `${fmt(E())}E → ${fmt(Math.floor(E() / ePerTrain()))} trains`;
      else if (st.of > 1) cnt = `${used(st.id)} of ${st.of}`;
      const label = atT ? '✔ AT TARGET – TAKE ECSTASY NEXT' : st.btn + (st.of > 1 && st.id !== 'xan' && st.id !== 'con' ? ` (${used(st.id) + 1}/${st.of})` : st.id === 'xan' ? ` (${Math.min(st.of, used('xan') + 1)}/${st.of})` : st.id === 'con' ? ` (${conUsed() + 1}/${J.lock ? '' : '~'}${st.of})` : '');
      if (st.id !== shownId) { if (shownId) { stepLockUntil = Date.now() + 1000; flashT = Date.now(); setTimeout(render, 1050); } shownId = st.id; }
      if (J.unsure || (J.pend && !using && Date.now() - J.pend.t > 1500)) h += '<div class="warnbox" role="alert">⚠ <b>Torn did not answer the last press</b>, so it was not counted. Wait a minute, then press ⟳ – Jumpy reads Torn once and corrects the count.</div>';
      if (J.no && J.no.id === st.id) h += `<div class="warnbox" role="alert">⚠ <b>Torn said no:</b> ${esc(J.no.m || 'no reason given')}<br>Already done outside Jumpy? Press ⟳ to count it, or ✓ to go to the next step.</div>`;
      if (J.tickLost) h += `<div class="warnbox" role="alert">⚠ <b>The quarter-hour tick passed before Ecstasy.</b> About ${fmt(J.tickLost)} happy was lost. The counts are still right, but the gain will be lower.</div>`;
      const fresh = Date.now() - flashT < 1000;
      h += `<div class="nowbox${fresh ? ' fresh' : ''}"><div class="pr">Step ${i + 1} of ${P.steps.length} · <b>${esc(st.nm)}</b>${cnt ? ` · ${cnt}` : ''}</div>
        <div class="row"><button class="act big ${cls}" data-a="step" data-id="${st.id}" ${why ? 'aria-disabled="true"' : ''}>${label}</button><button class="ok" data-a="done" data-id="${st.id}" title="Mark this step done (skip)">✓</button></div>
        ${st.id === 'ref' ? '<button class="act noref" data-a="noref">No refill – finish the jump</button>' : ''}
        ${why ? `<div class="why">${why}</div>` : ''}${tw ? `<div class="why">⚠ Only ${mmss(tw.left)} to the tick, but this part takes about ${mmss(tw.need)} up to Ecstasy. Happy above max is lost at the tick – wait and start right after it.</div>` : ''}</div>`;
    }
    h += `<details class="all"${ui.all ? ' open' : ''}><summary data-a="allsteps">Show all steps</summary><div class="steps">${P.steps.map((st, i) => {
      const dn = !idle && stepDone(st), now = i === firstOpen, later = idle || (firstOpen >= 0 && i > firstOpen), why = dn || later ? '' : lockReason(st);
      const atT = !J.lock && st.id === 'con' && D && D.happy >= P.target && !(J.ok && J.ok.ecs);
      const tw = now && !why ? tickWarn(P, st) : null;
      const cls = dn ? 'fin' : later ? 'lock' : atT || tw ? 'warn' : why ? 'lock' : st.nav ? 'nav' : 'go';
      let cnt = '';
      if (st.id === 'xan') cnt = J.ok && J.ok.xan ? (J.start && J.start.e > CAP - 250 && !used('xan') ? 'skipped – energy already high' : `${used('xan')} in the stack · ${fmt(E())} energy`) : `${used('xan')} of ${st.of} in the stack · ${fmt(E())} / ${fmt(P.stackE)} energy`;
      else if (st.id === 'con') cnt = `happy ${fmt(D ? D.happy : 0)} / ${fmt(P.target)} · ${!idle && conUsed() ? `${conUsed()} of ` : ''}~${st.of} uses`;
      else if (st.of > 1) cnt = `${used(st.id)} of ${st.of}`;
      else cnt = dn ? 'done' : '';
      return `<div class="step ${dn ? 'done' : ''} ${now ? 'now' : ''} ${idle ? 'pre' : ''}"><span class="no">${dn ? '✓' : i + 1}</span>
        <div><div class="nm">${esc(st.nm)}</div><div class="cnt">${st.sub && !dn ? st.sub : cnt}</div></div>
        <div class="btns"><button class="act ${cls}" data-a="step" data-id="${st.id}" ${later && !dn && !idle ? 'data-later="1"' : ''} ${dn || later || why ? 'aria-disabled="true"' : ''}>${atT ? '✔ AT TARGET' : st.btn}</button>${now ? `<button class="ok" data-a="done" data-id="${st.id}" title="Mark this step done">✓</button>` : ''}</div>
        ${why && now ? `<div class="why">${why}</div>` : ''}${tw ? `<div class="why">⚠ Only ${mmss(tw.left)} to the tick, but this part takes about ${mmss(tw.need)} up to Ecstasy. Happy above max is lost at the tick – wait and start right after it.</div>` : ''}</div>`;
    }).join('')}</div></details>`;
    h += `<div class="foot">${running ? '<button data-a="cancel">✕ Stop jump</button>' : ''}<div class="stock"><span class="k">Needed for this jump:</span>${D && D.inv ? needs(P).filter(([, n]) => n > 0).map(([k, n, x]) => `<span class="${x >= n ? 'y' : 'x'}" title="You have ${fmt(x)}">${x >= n ? '✓' : '✗'} ${n} ${esc(k)}${x < n ? ` (have ${fmt(x)})` : ''}</span>`).join('') : '<span class="hint">add your API key to check your inventory</span>'}</div>
      <div class="msg ${msgErr ? 'err' : ''}" id="jpy-msg" aria-live="polite">${esc(msg)}</div>
      ${D ? `<span class="hint">Read from Torn ${age() < 60 ? 'just now' : Math.floor(age() / 60) + ' min ago'}. Inventory may be up to 15 min old.</span>` : ''}</div>`;
    h += `</div></div>`;
    w.innerHTML = h;
  }

  function viewSettings() {
    const masked = key ? key.slice(0, 4) + '••••••••' + key.slice(-4) : '';
    const sel = (c, arr, v) => `<select data-c="${c}">${arr.map(n => `<option ${String(v) === String(n) ? 'selected' : ''}>${n}</option>`).join('')}</select>`;
    const j = co();
    return `<div class="setp"><h4>⚙️ Settings</h4>
      <div><b>🔑 Torn API key</b> ${key ? '<span style="color:#93c47d">✓ connected</span>' : '<span style="color:#f1c232">not added</span>'}</div>
      ${key ? `<div>Saved key: <b style="color:#fff">${masked}</b>${IS_PDA && key === pdaKey() ? ' <span class="hint">(from TornPDA)</span>' : ''} <button data-a="delkey">Remove key</button> <button data-a="tos">${tosOpen ? 'Hide' : 'Show'} terms</button></div>`
        : `<div><input id="jpy-key" type="password" autocomplete="off" placeholder="16 characters" style="width:190px"> <button class="act go" data-a="savekey" style="min-width:0;min-height:32px">Save key</button></div>
        <span class="hint">Create a <b>Limited</b> key in Torn: Settings → API Keys (<a href="https://www.torn.com/preferences.php#tab=api" target="_blank" style="color:#8ab4f8">open</a>). Use a separate key just for Jumpy, so you can delete it at any time.</span>`}
      ${!key || tosOpen ? `<table class="tos">
        <tr><th>Data Storage</th><td>Only locally in your browser (script storage). Nothing is stored anywhere else.</td></tr>
        <tr><th>Data Sharing</th><td>Nobody. Nothing is sent to any other site.</td></tr>
        <tr><th>Purpose of Use</th><td>Personal happy-jump helper: show energy, happy, drug and booster cooldowns, the next-jump countdown, items needed and your gain. Nothing happens by itself – every action is one click by you; item buttons use one item per click, and the TRAIN button sends one training (the same request as Torn's own Train button).</td></tr>
        <tr><th>Key Storage &amp; Sharing</th><td>Stored only in your browser and only sent to api.torn.com. Never shared.</td></tr>
        <tr><th>Key Access Level</th><td><b>Limited</b> – used selections: user (bars, cooldowns, battlestats, profile, money, gym, jobpoints, personalstats, inventory), company (profile – your job stars), torn (companies, gyms, items – market values for the cost), market (pointsmarket).</td></tr></table>` : ''}
      <hr><b>Jump setup</b> <span class="hint">(used every time)</span>
      <label>Jump type <select data-c="jump" ${J.phase === 'stacking' || J.phase === 'active' ? 'disabled title="A jump is running"' : ''}>${[['console', '🎮 Console'], ['candy', '🍬 Candy'], ['edvd', '📀 eDVD']].map(([k, v]) => `<option value="${k}" ${cfg.jump === k ? 'selected' : ''}>${v}</option>`).join('')}</select></label>
      <label>Xanax per jump ${sel('xan', [1, 2, 3, 4], cfg.xan)} <span class="hint">energy stops at 1,000 – Xanax is skipped if you already have more than 750</span></label>
      <label>Candy per jump ${sel('candy', [...new Set([24, 36, 48, maxCandy()])], cfg.candy)} <span class="hint">max ${maxCandy()} with your booster cooldown</span></label>
      <label>eDVD per jump ${sel('edvd', [...new Set([3, 4, 5, maxDvd()])], cfg.edvd)}</label>
      <label>Candy type <select data-c="ctype">${Object.entries(CANDY).map(([k, v]) => `<option value="${k}" ${cfg.ctype === k ? 'selected' : ''}>${v[0]} (+${v[1]})</option>`).join('')}</select> <span class="hint">gives +${candyH()} each</span></label>
      <label><input type="checkbox" data-c="refill" ${cfg.refill ? 'checked' : ''}> Energy refill (30 points) after the first training</label>
      <label>Stat to train ★ <select data-c="stat">${[['auto', 'Auto – my lowest stat this gym can train'], ...Object.entries(STATS), ['manual', 'Manual – the button only opens the gym']].map(([k, v]) => `<option value="${k}" ${cfg.stat === k ? 'selected' : ''}>${v}</option>`).join('')}</select> <span class="hint">the TRAIN button puts all your energy into this stat in one click (Torn's own train request). Also sets the best console amount.</span></label>
      <label>Book I'm reading <select data-c="book">${Object.entries(BOOKS).map(([k, v]) => `<option value="${k}" ${cfg.book === k ? 'selected' : ''}>${v}</option>`).join('')}</select> <span class="hint">lasts 31 days – set back to «No book» when it ends</span></label>
      <hr><label>My job <select data-c="co">${Object.entries(COS).map(([k, v]) => `<option value="${k}" ${cfg.co === k ? 'selected' : ''}>${v.n}</option>`).join('')}</select>
        ${cfg.co !== 'none' ? `★ ${sel('stars', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], cfg.stars)}` : ''}</label>
      <label><input type="checkbox" data-c="coAuto" ${cfg.coAuto ? 'checked' : ''}> Read job and stars from the API${D && D.jobName ? ` <span class="hint">(${esc(D.jobName)})</span>` : ''}</label>
      <div><b>What this gives your jumps</b><ul>${j.sp.map(x => cfg.stars >= x.s ? `<li>${x.n}: +${fmt(x.h)} happy per ${x.c} JP</li>` : `<li class="hint">${x.n} needs ${x.s}★</li>`).join('')}${j.pv.map(x => cfg.stars >= x.s ? `<li>${x.t}</li>` : `<li class="hint">${x.t.split(':')[0]} needs ${x.s}★</li>`).join('')}${!j.sp.length && !j.pv.length ? '<li class="hint">Nothing that helps a happy jump.</li>' : ''}</ul></div>
      <details class="adv"><summary>Log (for error reports)</summary><button data-a="copylog">📋 Copy log</button> <span class="hint">the last 300 presses and answers – stays in your browser, never contains your key</span><textarea id="jpy-log" readonly rows="6" style="width:100%;margin-top:5px;background:#111;color:#bbb;border:1px solid #444;font:11px monospace">${esc((load('log', []) || []).slice(-300).join('\n'))}</textarea></details>
      <details class="adv"><summary>Advanced</summary>
        <label>Faction Voracity ${sel('vor', [0, 5, 10, 15, 20, 25, 30, 35, 40, 45, 50], cfg.vor)} % <span class="hint">candy happy</span></label>
        <label><input type="checkbox" data-c="wdd" ${cfg.wdd ? 'checked' : ''}> World Diabetes Day (candy ×3)</label>
        <label><input type="checkbox" data-c="fin" ${cfg.fin ? 'checked' : ''}> End candy with 1 eDVD (+${fmt(dvdH())} happy)</label></details>
      <button class="act go" data-a="set" style="justify-self:start">✓ Done – back to the jump</button></div>`;
  }

  async function readAgain() {
    if (using) return;
    if (counting()) {
      const w = Math.ceil(((J.pressT || 0) + LAG - Date.now()) / 1000);
      if (w > 0) return say(`Torn's API can still show old numbers after your last press – read again in ${w} s. The counts here are right for everything you did in Jumpy.`);
    }
    say('Reading Torn …'); if (busy) await busyP;          // a read already running does not correct the counts – start a new one
    const good = await refresh(true, true); if (good) say('Read from Torn.');
  }
  function onClick(ev) {
    const el = ev.target.closest('[data-a]'); if (!el) return;
    const a = el.dataset.a, id = el.dataset.id;
    // 0.1.18: the main button sits in the same place every step – after a press it is locked for 1 s and until Torn answers
    // 0.1.20: within the same step only wait for Torn's answer (+0.25 s against double taps);
    // when the button changes to a NEW step it is locked for 1 s, so an extra tap never lands in the next step
    if (['step', 'start', 'done', 'noref'].includes(a)) {
      if (Date.now() < stepLockUntil) return say('New step – check the button before you press.');
      if (using || Date.now() < pressUntil) return say('One moment – waiting for Torn …');
      pressUntil = Date.now() + 250;
    }
    switch (a) {
      case 'allsteps': ev.preventDefault(); ui.all = !ui.all; saveUi(); return render();
      case 'set': setOpen = !setOpen; return render();
      case 'min': ui.min = !ui.min; saveUi(); return render();
      case 'expand': ui.min = false; saveUi(); return render();
      case 'ref': return readAgain();
      case 'copylog': { LOG = load('log', []) || []; const t = `Jumpy ${VERSION}${IS_PDA ? ' PDA' : ''}\n` + LOG.join('\n'); const ta = document.getElementById('jpy-log'); if (ta) { ta.value = t; ta.focus(); ta.select(); } try { if (navigator.clipboard) navigator.clipboard.writeText(t).then(() => say('Log copied.'), () => {}); } catch (e) { } return; }
      case 'tos': tosOpen = !tosOpen; return render();
      case 'savekey': { const v = (document.getElementById('jpy-key').value || '').trim(); if (!/^[A-Za-z0-9]{16}$/.test(v)) return say('A Torn API key is 16 letters and numbers.', true); key = v; save('key', v); say('Key saved – reading your data …'); render(); return refresh(true); }
      case 'delkey': if (!confirm('Remove the API key from Jumpy?')) return; key = ''; save('key', ''); D = null; save('data', null); return render();
      case 'jump': if (J.phase === 'stacking' || J.phase === 'active') return say('A jump is running – finish or stop it first.', true); cfg.jump = el.dataset.j; saveCfg(); missWarned = false; if (J.phase === 'done') { J = { phase: 'idle', fresh: true }; saveJ(); } return render();
      case 'start': return el.classList.contains('lock') && !missWarned ? say(key ? `Not ready – ${waitFor().why} cooldown ${hm(waitFor().s)} left.` : 'Add your API key first (⚙️ Settings).', true) : startJump();
      case 'nomiss': missWarned = false; return render();
      case 'step': {
        if (el.classList.contains('fin')) return say('That step is done.', true);
        if (el.dataset.later) {                     // 0.1.10: a later step is never locked – the second press skips ahead
          if (armId !== id || Date.now() - armT > 5000) { armId = id; armT = Date.now(); return say('The steps above are not done yet – press again to skip to this one.', true); }
          armId = ''; closeBefore(id);
        }
        return doStep(id);
      }
      case 'noref': return noRefill();
      case 'done': return markDone(id);
      case 'close': return closeJump();
      case 'cancel': return cancelJump();
    }
  }
  function onChange(ev) {
    const el = ev.target, c = el.dataset && el.dataset.c; if (!c) return;
    let v = el.type === 'checkbox' ? el.checked : el.value;
    if (['xan', 'candy', 'edvd', 'stars', 'vor', 'jp'].includes(c)) v = Math.max(0, +v || 0);
    if (c === 'co' || c === 'stars') { cfg.coAuto = false; cfg.spec = 'auto'; }
    if (c === 'jump') { missWarned = false; if (J.phase === 'done') { J = { phase: 'idle', fresh: true }; saveJ(); } }
    cfg[c] = v; saveCfg(); render();
  }

  /* =====================================================================
   *  START
   * ===================================================================*/
  if (J.phase === 'active' && J.lock) lgNew('page', `page opened · step ${(plan().steps.find(x => !stepDone(x)) || {}).id || '-'}${J.pend ? ' · a press had no answer' : ''}`);
  overlay(); build(); render();
  if (key) setTimeout(() => refresh(false), 1500);
  let lastHref = location.href;
  let lastTick = Math.floor(Date.now() / 900000);
  setInterval(() => {
    const tk = Math.floor(Date.now() / 900000);
    if (tk !== lastTick) {                                     // happy above max falls to max at xx:00/15/30/45
      lastTick = tk; syncJ();
      if (counting() && D && D.hmax && J.h > D.hmax && J.tickN !== tk) { const lost = J.h - D.hmax; J.tickN = tk; J.h = D.hmax; overlay(); lg(`TICK: ${lost} happy lost`); if (!J.ok.ecs) J.tickLost = (J.tickLost || 0) + lost; saveJ(); if (ui.open && !setOpen) render(); }
    }
    build();
    if (location.href !== lastHref) { lastHref = location.href; if (ui.open) render(); }
    if ((J.phase === 'stacking' || J.phase === 'active') && liveBars()) { syncJ(); track(); if (ui.open && !setOpen) render(); else if (!ui.open) build(); }
    const t = document.getElementById('jpy-tick');
    if (t) { const s = toTick(); t.textContent = `⏱ ${mmss(s)} to tick`; t.className = 'tick ' + (D && D.happy > (D.hmax || 0) && s < 180 ? 'hot' : 'ok'); }
  }, 1000);
  // read Torn every 20 s while a jump runs and the page is visible, otherwise every 5 min
  setInterval(() => {
    if (!key || document.hidden) return;
    const running = J.phase === 'stacking' || J.phase === 'active';
    const fast = counting() && J.ok.ecs && !J.trained && cfg.stat === 'manual';   // training on Torn's own page: follow the energy every 6 s
    if (age() >= (fast ? 6 : running ? 20 : 300)) refresh(false);
    else if (ui.open && !setOpen && !(document.activeElement && document.activeElement.closest && document.activeElement.closest('#jpy'))) render();
  }, 5000);
})();
