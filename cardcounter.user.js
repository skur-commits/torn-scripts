// ==UserScript==
// @name         Card Counter – Torn High-Low helper
// @namespace    cardcounter.torn
// @version      0.1.1
// @description  Counts the cards in Torn's High-Low deck and shows the best guess (Higher / Lower) with the odds, plus every card that is left in the deck. Reads only Torn's own answers – it never clicks for you.
// @author       Toppzy [4422625]
// @match        https://www.torn.com/page.php?sid=highlow*
// @match        https://www.torn.com/loader.php?sid=highlow*
// @grant        none
// @run-at       document-start
// @updateURL    https://raw.githubusercontent.com/skur-commits/torn-scripts/main/cardcounter.user.js
// @downloadURL  https://raw.githubusercontent.com/skur-commits/torn-scripts/main/cardcounter.user.js
// @homepageURL  https://github.com/skur-commits/torn-scripts
// ==/UserScript==

(function () {
  'use strict';
  if (window.top !== window.self || window.__cardCounter) return;
  window.__cardCounter = true;
  const VERSION = '0.1.1';
  const R = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'J', 'Q', 'K', 'A'];   // Aces high, 2s low (Torn Wiki)
  const KEY = 'cardcounter_v1';
  // card IDs 1–52: 1–4 = 2 … 49–52 = A. «c:<suit>-<rank>» = the card on the table when the page opened (ID not known yet)
  const rankOfId = id => String(id).startsWith('c:') ? String(id).split('-').pop() : (R[Math.ceil(+id / 4) - 1] || null);

  // ---- state (kept in this browser, so a reload mid-deck keeps the count) ----
  let S = { ids: [], partial: true, shuffles: 0, curId: null, cur: null, wins: 0, best: 0, min: false, t: 0 };
  try { const s = JSON.parse(localStorage.getItem(KEY) || 'null'); if (s && Date.now() - (s.t || 0) < 6 * 3600e3) S = Object.assign(S, s); } catch (e) {}
  const save = () => { S.t = Date.now(); try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} };
  const seen = () => new Set(S.ids.map(String));

  // ---- read Torn's answers (XHR + fetch) ----
  function onData(j) {
    if (!j || !j.currentGame) return;
    const g = j.currentGame[0] || {};
    const shuffled = !!(j.DB && (j.DB.deckShuffled === true || j.DB.deckShuffled === 'true' || j.DB.deckShuffled === 1));
    const dId = g.dealerCard != null && g.dealerCard !== '' ? String(g.dealerCard) : null;
    const pId = g.playerCard != null && g.playerCard !== '' ? String(g.playerCard) : null;
    let ids = seen();
    const shufKey = `${g.move}|${dId}|${pId}`;
    if (shuffled && S.lastShufKey !== shufKey) {
      // 0.1.1 (checked against 70+ real answers 30.11): Torn shuffles AFTER this round – both cards on the table go back,
      // the new deck is all 52 cards and starts with the next dealer card
      S.lastShufKey = shufKey; ids = new Set(); S.partial = false; S.shuffles++;
    } else if (!shuffled) {
      if (dId && dId !== S.curId && ids.has(dId)) { ids = new Set(); S.partial = false; S.shuffles++; }   // fallback: a counted card came back
      const cc = g.dealerCardInfo && g.dealerCardInfo.classCode; if (cc) ids.delete('c:' + cc);           // the card read from the page now has its ID
      for (const id of [pId, dId]) if (id != null && id !== '') ids.add(String(id));
    }
    S.ids = [...ids];
    if (dId) { S.curId = dId; S.cur = (g.dealerCardInfo && g.dealerCardInfo.nameShort) || rankOfId(dId); }
    S.result = g.result || '';
    S.wins = +g.winsInRow || 0; S.best = Math.max(S.best || 0, S.wins);
    S.pot = g.currentPot;
    save(); draw();
  }
  const oSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function () {
    this.addEventListener('load', () => { if (!/^\s*\{/.test(this.responseText || '')) return; try { onData(JSON.parse(this.responseText)); } catch (e) {} });
    return oSend.apply(this, arguments);
  };
  const oFetch = window.fetch;
  window.fetch = async function () {
    const r = await oFetch.apply(this, arguments);
    try { r.clone().text().then(t => { if (/currentGame/.test(t)) try { onData(JSON.parse(t)); } catch (e) {} }).catch(() => {}); } catch (e) {}
    return r;
  };

  // ---- odds ----
  function left() {
    const c = {}; R.forEach(r => c[r] = 4);
    for (const id of S.ids) { const r = rankOfId(id); if (r && c[r] > 0) c[r]--; }
    return c;
  }
  function odds() {
    const c = left(), n = R.reduce((t, r) => t + c[r], 0), d = S.cur;
    if (!d || !n) return null;
    const di = R.indexOf(d); let hi = 0, lo = 0;
    R.forEach((r, i) => { if (i > di) hi += c[r]; if (i < di) lo += c[r]; });
    return { c, n, d, di, hi: hi / n, lo: lo / n, eq: c[d] / n };
  }

  // ---- panel ----
  const css = `
  #ccnt{position:fixed;top:72px;right:10px;z-index:99999;width:320px;max-width:calc(100vw - 20px);background:#151515;color:#ddd;border:1px solid #f1c232;border-radius:8px;box-shadow:0 6px 18px rgba(0,0,0,.6);font:13px/1.35 Arial,sans-serif}
  #ccnt .hd{display:flex;flex-wrap:wrap;align-items:center;gap:2px 6px;padding:6px 10px;border-bottom:1px solid #333;cursor:default;white-space:nowrap}
  #ccnt .hd b{color:#f1c232;font-size:14px} #ccnt .hd .v{color:#777;font-size:11px} #ccnt .hd .ad{order:9;flex-basis:100%;font-size:10px;color:#888}
  #ccnt .hd button{margin-left:auto;background:#2a2a2a;color:#ccc;border:1px solid #444;border-radius:4px;width:24px;height:22px;cursor:pointer;padding:0}
  #ccnt .bd{padding:8px 10px}
  #ccnt .pick{display:flex;align-items:baseline;gap:8px;margin:2px 0 4px} #ccnt .pick .w{font-size:26px;font-weight:bold} #ccnt .pick .p{font-size:20px}
  #ccnt .g{color:#6aa84f} #ccnt .y{color:#f1c232} #ccnt .r{color:#e06666}
  #ccnt .bar{display:flex;height:8px;border-radius:4px;overflow:hidden;margin:4px 0 2px;background:#333} #ccnt .bar i{display:block}
  #ccnt .sm{font-size:11px;color:#999}
  #ccnt .deck{display:grid;grid-template-columns:repeat(13,1fr);gap:3px;margin:8px 0 4px}
  #ccnt .cd{border-radius:4px;text-align:center;padding:3px 0 2px;background:#262626;border:1px solid #3a3a3a}
  #ccnt .cd .k{font-weight:bold;font-size:12px;color:#eee} #ccnt .cd .n{font-size:11px}
  #ccnt .cd.hi{border-color:#3d6b2f;background:#1d2b18} #ccnt .cd.lo{border-color:#2f4d6b;background:#18222b} #ccnt .cd.eq{border-color:#f1c232;background:#2e2a17}
  #ccnt .cd.z{opacity:.28} #ccnt .cd.z .k{text-decoration:line-through}
  #ccnt .warn{background:#3a2e10;color:#f1c232;border-radius:4px;padding:4px 6px;font-size:11px;margin-top:6px}
  #ccnt.min .bd,#ccnt.min .ad{display:none} #ccnt.min{width:auto}
  #ccnt .mini{display:none;font-weight:bold} #ccnt.min .mini{display:inline}`;
  let box = null;
  function mount() {
    if (box || !document.body) return;
    if (!document.getElementById('ccnt-css')) { const st = document.createElement('style'); st.id = 'ccnt-css'; st.textContent = css; (document.head || document.documentElement).appendChild(st); }
    box = document.createElement('div'); box.id = 'ccnt'; document.body.appendChild(box);
    box.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.a === 'min') { S.min = !S.min; save(); draw(); }
      if (b.dataset.a === 'reset') { S.ids = S.curId ? [S.curId] : []; S.partial = true; save(); draw(); }
    });
    // dealer card already on the table when the page opens
    const m = ((document.querySelector('.dealer-card .face2') || {}).className || '').match(/card-\w+-(\w+)/);
    if (m && m[1] !== 'back') {
      if (!S.cur) S.cur = m[1];
      const cc = ((document.querySelector('.dealer-card .face2') || {}).className || '').match(/card-(\w+-\w+)/);
      if (cc && !S.curId && !S.ids.includes('c:' + cc[1])) { S.ids.push('c:' + cc[1]); save(); }   // count the card already on the table
    }
    draw();
  }
  const pc = x => (x * 100).toFixed(0) + '%';
  function draw() {
    if (!box) return;
    const o = odds();
    let pick = '', mini = '';
    if (o) {
      const up = o.hi >= o.lo, p = Math.max(o.hi, o.lo), cls = p >= 0.7 ? 'g' : p >= 0.55 ? 'y' : 'r';
      mini = `<span class="${cls}">${up ? '▲ HIGHER' : '▼ LOWER'} ${pc(p)}</span>`;
      pick = `<div class="sm">Dealer card <b style="color:#eee">${o.d}</b> – your best guess:</div>
        <div class="pick ${cls}"><span class="w">${up ? '▲ HIGHER' : '▼ LOWER'}</span><span class="p">${pc(p)}</span></div>
        <div class="bar"><i style="width:${o.lo * 100}%;background:#3d85c6"></i><i style="width:${o.eq * 100}%;background:#f1c232"></i><i style="width:${o.hi * 100}%;background:#6aa84f"></i></div>
        <div class="sm">lower ${pc(o.lo)} · same ${pc(o.eq)} · higher ${pc(o.hi)}</div>
        ${p < 0.55 ? '<div class="warn">Close call – cashing in (half the pot) is the safe choice.</div>' : ''}`;
    } else pick = '<div class="sm">Waiting for the dealer card …</div>';
    const c = left(), di = o ? o.di : -1;
    const deck = R.map((r, i) => `<div class="cd ${c[r] ? '' : 'z'} ${di < 0 ? '' : i > di ? 'hi' : i < di ? 'lo' : 'eq'}" title="${c[r]} × ${r} left"><div class="k">${r}</div><div class="n">${c[r]}</div></div>`).join('');
    const n = R.reduce((t, r) => t + c[r], 0);
    box.className = S.min ? 'min' : '';
    box.innerHTML = `<div class="hd"><b>🃏 Card Counter</b><span class="v">v${VERSION}</span><span class="mini">${mini}</span>
        <span class="ad">Like it? Send a Xanax to Toppzy</span><button data-a="min" title="${S.min ? 'Open' : 'Minimize'}">${S.min ? '▢' : '▁'}</button></div>
      <div class="bd">${pick}
        <div class="sm" style="margin-top:8px">Cards left in the deck: <b style="color:#eee">${n}</b> of 52 <span style="color:#666">(green = higher, blue = lower)</span>${S.partial ? '' : `<br>Dealt from this deck: <b style="color:#eee">${S.ids.length}</b> · Torn shuffles after 20 cards`}</div>
        <div class="deck">${deck}</div>
        <div class="sm">Win streak: <b style="color:#eee">${S.wins || 0}</b> / 25 · best today ${S.best || 0}${S.pot != null ? ` · pot $${(+S.pot).toLocaleString('en-US')}` : ''}</div>
        ${S.partial ? '<div class="warn">Started in the middle of a deck – the count is exact after the next shuffle («Deck has been shuffled»).</div>' : ''}
        <div class="sm" style="margin-top:6px;display:flex;justify-content:space-between"><span>Shuffles seen: ${S.shuffles || 0}</span><button data-a="reset" style="background:none;border:0;color:#777;cursor:pointer;font-size:11px;text-decoration:underline">reset count</button></div>
      </div>`;
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount); else mount();
  setInterval(() => { if (!document.getElementById('ccnt')) { box = null; mount(); } }, 2000);   // Torn redraws the page sometimes
})();
