// ==UserScript==
// @name         Torn Execute helper – opponent life in %
// @namespace    executehelper.torn
// @version      0.1.0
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
  const cfg = Object.assign({ pct: 15, pos: 'top' }, load('cfg', {}));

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
    const rose = lifeIn(document.querySelector('[class*="headerWrapper"][class*="rose"]')); if (rose) return rose;
    const s = sides(); if (s.length === 2 && s.some(x => x.querySelector(MINE))) return lifeIn(s.find(x => !x.querySelector(MINE)));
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
  #exh{position:fixed;left:50%;transform:translateX(-50%);z-index:999990;display:flex;align-items:center;gap:10px;padding:5px 12px;border-radius:7px;border:2px solid #555;background:#1b1b1bee;color:#eee;font:14px/1.25 Arial,sans-serif;white-space:nowrap;box-shadow:0 3px 12px #000a;pointer-events:none}
  #exh.top{top:4px}#exh.bottom{bottom:52px}
  #exh b{font-size:21px;min-width:52px;text-align:right}#exh small{color:#bbb;font-size:12px}
  #exh button{pointer-events:auto;background:none;border:0;color:#aaa;font-size:16px;padding:6px;cursor:pointer}
  #exh.near{border-color:#f1c232}#exh.near b{color:#f1c232}
  #exh.go{border-color:#8fd460;background:#274e13}#exh.go b,#exh.go small{color:#fff}
  .exh-go{outline:3px solid #8fd460 !important;outline-offset:-3px}
  #exh-set{position:fixed;left:50%;transform:translateX(-50%);z-index:999991;background:#1b1b1b;color:#eee;border:2px solid #f1c232;border-radius:8px;padding:12px;font:14px Arial,sans-serif;display:grid;gap:9px;width:270px;max-width:calc(100vw - 20px);box-sizing:border-box}
  #exh-set.top{top:52px}#exh-set.bottom{bottom:102px}
  #exh-set input,#exh-set select,#exh-set button{font-size:16px;background:#2a2a2a;color:#eee;border:1px solid #666;border-radius:4px;padding:5px}#exh-set label{display:flex;justify-content:space-between;align-items:center;gap:8px}#exh-set input{width:70px}`;
  document.head.appendChild(css);
  const bar = document.createElement('div'); bar.id = 'exh'; bar.hidden = true;
  bar.innerHTML = '<b></b><small></small><button type="button" aria-label="Execute helper settings">⚙</button>'; document.body.appendChild(bar);
  const [big, sub, gear] = bar.children;

  gear.onclick = () => {
    const old = document.getElementById('exh-set'); if (old) return old.remove();
    const s = document.createElement('div'); s.id = 'exh-set'; s.className = cfg.pos;
    s.innerHTML = `<label>Execute works below (%) <input type="number" min="1" max="60" step="1" value="${cfg.pct}"></label><label>Place <select><option value="top">Top</option><option value="bottom">Bottom</option></select></label><small style="color:#aaa">When your weapon shows its Execute bonus, that number is used instead.</small><button type="button">Close</button>`;
    const n = s.querySelector('input'), p = s.querySelector('select'); p.value = cfg.pos;
    n.onchange = () => { const v = Math.min(60, Math.max(1, +n.value || 15)); n.value = v; cfg.pct = v; save('cfg', cfg); tick(); };
    p.onchange = () => { cfg.pos = p.value; s.className = cfg.pos; save('cfg', cfg); tick(); };
    s.querySelector('button').onclick = () => s.remove(); document.body.appendChild(s);
  };

  let last = '';
  function tick() {
    const o = opponent(), w = weapon();
    if (!o) { if (last) { last = ''; bar.hidden = true; } mark(null); return; }
    const pct = w ? w.pct : cfg.pct, p = o.now / o.max * 100, limit = o.max * pct / 100;
    const go = o.now > 0 && o.now < limit && !npc;                 // «below» – exactly on the limit does not count
    const near = !go && !npc && o.now > 0 && p < pct + 10;
    // never round 15.04 % down to «15 %» next to the limit: one decimal there
    const shown = (Math.abs(p - pct) < 3 ? Math.ceil(p * 10 - 1e-6) / 10 : Math.ceil(p - 1e-6)) + '%';
    const text = o.now <= 0 ? 'Down' : npc ? `${npc} (NPC) – no Execute` : go ? `EXECUTE NOW · ${fmt(o.now)} left` : `${fmt(o.now)} left · Execute below ${fmt(limit)} (${pct}%)`;
    const key = [shown, text, go, near, cfg.pos].join();
    if (key !== last) { last = key; big.textContent = o.now <= 0 ? '0%' : shown; sub.textContent = text; bar.className = `${cfg.pos}${go ? ' go' : near ? ' near' : ''}`; bar.hidden = false; }
    mark(go ? (w ? w.el : null) : null);
  }
  function mark(el) { document.querySelectorAll('.exh-go').forEach(x => { if (x !== el) x.classList.remove('exh-go'); }); if (el && !el.classList.contains('exh-go')) el.classList.add('exh-go'); }
  css.textContent += '#exh[hidden]{display:none}';
  tick(); setInterval(tick, 200);
})();
