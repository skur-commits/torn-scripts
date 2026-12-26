// ==UserScript==
// @name         Torn Execute helper – opponent life in %
// @namespace    executehelper.torn
// @version      0.1.1
// @description  Shows your opponent's life in % on the attack page and lights up when your Execute weapon works. Reads the page only – never clicks, never sends anything, needs no API key.
// @author       Toppzy [4422625]
// @match        https://www.torn.com/page.php*
// @grant        GM_getValue
// @grant        GM_setValue
// @run-at       document-idle
// @updateURL    https://raw.githubusercontent.com/skur-commits/torn-scripts/main/execute.user.js
// @downloadURL  https://raw.githubusercontent.com/skur-commits/torn-scripts/main/execute.user.js
// @homepageURL  https://github.com/skur-commits/torn-scripts
// ==/UserScript==

(function () {
  'use strict';
  if (window.top !== window.self) return;
  const onAttack = () => new URLSearchParams(location.search).get('sid') === 'attack';
  if (!onAttack()) return;
  { const r = document.documentElement; if (r.dataset.exhRun) return; r.dataset.exhRun = '1'; }   // only one copy per page

  // ---- settings (stay in your browser) ----
  const hasGM = typeof GM_getValue === 'function';
  const load = (k, d) => { try { const v = hasGM ? GM_getValue(k) : localStorage.getItem('exh_' + k); return v == null ? d : JSON.parse(v); } catch (e) { return d; } };
  const save = (k, v) => { try { hasGM ? GM_setValue(k, JSON.stringify(v)) : localStorage.setItem('exh_' + k, JSON.stringify(v)); } catch (e) { } };
  const cfg = Object.assign({ pct: 15 }, load('cfg', {}));

  const NPC = { 4: 'Duke', 10: 'Scrooge', 15: 'Leslie', 17: 'Easter Bunny', 19: 'Jimmy', 20: 'Fernando', 21: 'Tiny' };
  const npc = NPC[new URLSearchParams(location.search).get('user2ID')] || '';
  const fmt = n => Math.round(n).toLocaleString('en-US');

  // ---- reading the page ----
  const LIFE = /(\d[\d,]*)\s*\/\s*(\d[\d,]*)/;
  const parse = el => { const m = el && LIFE.exec(el.textContent || ''); if (!m) return null; const now = +m[1].replace(/,/g, ''), max = +m[2].replace(/,/g, ''); return max > 0 && now <= max * 3 ? { now, max } : null; };
  const lifeIn = box => {
    if (!box) return null;
    const v = parse(box.querySelector('[id*="player-health-value"]')); if (v) return v;
    const i = box.querySelector('[class*="iconHealth"]'); return i ? parse(i.closest('[class*="entry"]')) : null;
  };
  const MINE = '[aria-label*="Attack with"]';                      // only your own weapons can be clicked
  const sides = () => [...document.querySelectorAll('[class*="player___"]')];
  // The opponent must be recognised for sure. Otherwise nothing is shown – your own life must never be mistaken for his.
  function opponent() {
    const h = document.querySelector('[class*="headerWrapper"][class*="rose"]'), a = lifeIn(h); if (a) return Object.assign(a, { box: h.closest('[class*="player___"]') || h.parentElement });
    const s = sides(); if (s.length === 2 && s.some(x => x.querySelector(MINE))) { const box = s.find(x => !x.querySelector(MINE)), v = lifeIn(box); return v && Object.assign(v, { box }); }
    return null;
  }
  // your own Execute weapon and its %, read from the bonus icon
  function weapon() {
    const s = sides(), foe = s.length === 2 && s.some(x => x.querySelector(MINE)) ? s.find(x => !x.querySelector(MINE)) : null;
    for (const e of document.querySelectorAll('[data-bonus-attachment-description]')) {
      if (foe && foe.contains(e)) continue;
      if (!foe && !e.closest('#weapon_second')) continue;
      const m = /below\s+(\d+(?:\.\d+)?)\s*%/i.exec(e.getAttribute('data-bonus-attachment-description') || '');
      if (m) return { pct: +m[1], el: e.closest('[id^="weapon_"]') };
    }
    return null;
  }

  // ---- display ----
  const css = document.createElement('style');
  css.textContent = `
  /* a line without height inside the opponent's box: nothing in Torn's page moves, so no button jumps under your finger */
  #exh-at{position:relative;height:0;width:100%;z-index:6;pointer-events:none}
  #exh{position:absolute;left:5px;top:6px;box-sizing:border-box;padding:5px 26px 6px 9px;border-radius:6px;border:2px solid #555;background:#1b1b1be6;color:#eee;font:12px/1.3 Arial,sans-serif;pointer-events:none}
  #exh b{display:block;font-size:22px;line-height:1.1}#exh small{color:#ccc;font-size:12px}
  #exh button{position:absolute;right:0;top:0;pointer-events:auto;background:none;border:0;color:#999;font-size:14px;padding:5px;line-height:1;cursor:pointer}
  #exh.near{border-color:#f1c232}#exh.near b{color:#f1c232}
  #exh.go{border-color:#8fd460;background:#274e13f2}#exh.go b,#exh.go small{color:#fff}
  .exh-go{outline:3px solid #8fd460 !important;outline-offset:-3px}
  #exh-set{position:fixed;left:50%;top:80px;transform:translateX(-50%);z-index:999991;background:#1b1b1b;color:#eee;border:2px solid #f1c232;border-radius:8px;padding:12px;font:14px Arial,sans-serif;display:grid;gap:9px;width:270px;max-width:calc(100vw - 20px);box-sizing:border-box}
  #exh-set input,#exh-set button{font-size:16px;background:#2a2a2a;color:#eee;border:1px solid #666;border-radius:4px;padding:5px}#exh-set label{display:flex;justify-content:space-between;align-items:center;gap:8px}#exh-set input{width:70px}`;
  document.head.appendChild(css);
  const at = document.createElement('div'); at.id = 'exh-at';
  const bar = document.createElement('div'); bar.id = 'exh'; at.appendChild(bar);
  bar.innerHTML = '<b></b><small></small><button type="button" aria-label="Execute helper settings">⚙</button>';
  const [big, sub, gear] = bar.children;

  gear.onclick = () => {
    const old = document.getElementById('exh-set'); if (old) return old.remove();
    const s = document.createElement('div'); s.id = 'exh-set';
    s.innerHTML = `<label>Execute works below (%) <input type="number" min="1" max="60" step="1" value="${cfg.pct}"></label><small style="color:#aaa">When your weapon shows its Execute bonus, that number is used instead.</small><button type="button">Close</button>`;
    const n = s.querySelector('input');
    n.onchange = () => { const v = Math.min(60, Math.max(1, +n.value || 15)); n.value = v; cfg.pct = v; save('cfg', cfg); tick(); };
    s.querySelector('button').onclick = () => s.remove(); document.body.appendChild(s);
  };

  // put the line at the top of the opponent's picture, left of his weapons (Torn may redraw the box, so check every time)
  function place(box) {
    const area = box.querySelector(':scope > [class*="playerArea"]');
    if (at.parentElement !== box) box.insertBefore(at, area || null);
    const b = box.getBoundingClientRect(), w = box.querySelector('[id^="weapon_"]'), r = w && w.getBoundingClientRect();
    const room = Math.max(96, Math.floor((r && r.width && r.left - b.left > 90 ? r.left - b.left : b.width) - 10)) + 'px';
    if (bar.style.maxWidth !== room) { bar.style.maxWidth = room; bar.style.width = 'max-content'; }
  }
  let last = '';
  function tick() {
    const o = opponent(), w = weapon();
    if (!o || o.now <= 0) { last = ''; at.remove(); mark(null); return; }        // gone when he is down, so it never covers Leave / Mug / Hospitalize
    place(o.box);
    const pct = w ? w.pct : cfg.pct, p = o.now / o.max * 100, limit = o.max * pct / 100;
    const go = o.now > 0 && o.now < limit && !npc;                 // «below» – exactly on the limit does not count
    const near = !go && !npc && o.now > 0 && p < pct + 10;
    // never round 15.04 % down to «15 %» next to the limit: one decimal there
    const shown = (Math.abs(p - pct) < 3 ? Math.ceil(p * 10 - 1e-3) / 10 : Math.round(p)) + '%';
    const text = npc ? `${npc} (NPC) – no Execute` : go ? `EXECUTE NOW · ${fmt(o.now)} left` : `${fmt(o.now)} left · Execute below ${fmt(limit)} (${pct}%)`;
    const key = [shown, text, go, near].join();
    if (key !== last) { last = key; big.textContent = shown; sub.textContent = text; bar.className = go ? 'go' : near ? 'near' : ''; }
    mark(go ? (w ? w.el : null) : null);
  }
  function mark(el) { document.querySelectorAll('.exh-go').forEach(x => { if (x !== el) x.classList.remove('exh-go'); }); if (el && !el.classList.contains('exh-go')) el.classList.add('exh-go'); }
  tick(); setInterval(tick, 200);
})();
