// Aesthetic Builder front end: gather -> For You swipe deck -> your aesthetic -> your aesthetic assets. No libraries.
{
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };

const S = { A: [], byId: {}, picked: [], deck: [], i: 0, hist: [], stats: {}, pool: [], keeps: [], q: {}, out: new Set(), ranked: [], used: new Set() };
const PER = 5, MIN_KEEPS = 15, TOTAL = 100;   // "See my aesthetic" shows after 15 keeps   // 20 looks x 5 pictures

// ---------- screens ----------
let cur = $('#intro');
async function show(id) {
  const nxt = $('#' + id);
  cur.classList.remove('on'); cur.classList.add('out');
  await sleep(420);
  cur.classList.remove('out');
  nxt.classList.add('on'); cur = nxt;
}
// On the swipe screen a message takes the place of the count at the top for a moment (it never covers the buttons);
// elsewhere, a toast.
const countText = () => `${Math.min(S.i + 1, TOTAL)} / ${TOTAL}`;
function note(t) {
  if (cur?.id !== 'swipe') return toast(t);
  const el = $('#ptext'); el.textContent = t; el.classList.add('msg'); S.noteUntil = Date.now() + 2600;
  clearTimeout(note.t); note.t = setTimeout(() => { el.classList.remove('msg'); S.noteUntil = 0; el.textContent = countText(); }, 2600);
}
function toast(t) { const el = $('#toast'); el.textContent = t; el.classList.add('on'); clearTimeout(toast.t); toast.t = setTimeout(() => el.classList.remove('on'), 2200); }
let ambFlip = false;
function ambient() { }   // the background is one calm moving light now

// ---------- 0. intro ----------
async function boot() {
  S.A = (await (await fetch('api/aesthetics')).json()).aesthetics;
  S.A.forEach(a => S.byId[a.id] = a);
  const ids = shuffle(S.A.map(a => a.id));
  const NC = 9, cols = Array.from({ length: NC }, (_, k) => ids.filter((_, i) => i % NC === k).slice(0, 7));
  // the intro is design 6 (hero.js) unless ?hero=0: then the wall below is hidden, so it is not built (no pictures to load)
  if (new URLSearchParams(location.search).get('hero') !== '0') return;
  $('#drift').innerHTML = cols.map(c => `<div class="col">${[...c, ...c].map(id => `<img src="sheets/${id}.jpg" alt="">`).join('')}</div>`).join('');
  const bg = new URLSearchParams(location.search).get('bg') || '0';
  $('#intro').dataset.bg = bg;
  if (bg === '4') {
    const ids = cols.flat(), fl = document.createElement('div'); fl.className = 'floaty'; fl.setAttribute('aria-hidden', 'true');
    // single sharp pictures (the wall's pictures are sheets of several): app/static-2/intro/f01-f13.jpg
    fl.innerHTML = Array.from({ length: 13 }, (_, i) => `f${String(i + 1).padStart(2, '0')}`).map((id, i) => {
      const side = i % 2, depth = (i * 37 % 10) / 10, w = 150 + depth * 120, d = 38 - depth * 14;
      const x = side ? 70 + (i * 53 % 23) : 3 + (i * 29 % 21);
      return `<img src="intro/${id}.jpg" alt="" style="--x:${x}%;--w:${w.toFixed(0)}px;--b:${((1 - depth) * 2.2).toFixed(1)}px;--d:${d.toFixed(0)}s;--dl:-${(i * d / 7).toFixed(1)}s;--r:${(i % 3 - 1) * 4}deg;opacity:${(.55 + depth * .4).toFixed(2)}">`;
    }).join('');
    $('#intro').insertBefore(fl, $('#intro').firstChild);
  }
}
// (the "What do you make videos about?" field moved to the step before the asset build)
$('#start').addEventListener('click', () => { S.name = $('#name').value.trim() || 'me'; startLooks(); show('gather'); gather(); });
$('#name').addEventListener('keydown', e => { if (e.key === 'Enter') $('#start').click(); });

const OPEN = 12, EXPLORE_N = 50, CONFIRM_P = .35, NEW_IN_BUILD = .2, READY = 5;
// Which styles come first: the deck opens on the "core" styles,
// then the normal ones; a "niche" style shows only from swipe NICHE_FROM on ("put that more at the end of the explore stuff").
const NICHE_FROM = 32;
const isCore = a => a.tier === 'core';
const allowed = a => a.tier !== 'niche' || S.deck.length >= NICHE_FROM;
const TRAITS = ['tone', 'temp', 'finish', 'medium', 'energy'];
const P = {};                                           // trait -> [score, swipes]
const traitKeys = a => [...TRAITS.map(k => k + ':' + a.axes[k]), 'fam:' + a.family];
function learn(a, v, sign) {
  const g = v === 'love' ? 2 : v === 'keep' ? 1 : -1;
  traitKeys(a).forEach(k => { const e = P[k] || (P[k] = [0, 0]); e[0] += sign * g; e[1] += sign; });
}
function pred(a) {                                      // how much you will likely like a look, from its traits alone
  const ks = traitKeys(a);
  return ks.reduce((s, k) => s + (P[k] ? P[k][0] / (P[k][1] + 2) : 0), 0) / ks.length;
}
function opening() {                                    // each next look = the one most different from those chosen
  const diff = (x, y) => TRAITS.filter(k => x.axes[k] !== y.axes[k]).length + (x.family !== y.family ? 1 : 0);
  const core = S.A.filter(isCore), pool = shuffle(core.length >= OPEN ? core : S.A.filter(a => a.tier !== 'niche')), out = [pool.shift()];
  while (out.length < OPEN && pool.length) {
    const far = c => Math.min(...out.map(o => diff(c, o)));
    pool.sort((x, y) => far(y) - far(x));
    out.push(pool.shift());
  }
  return out;
}
function startLooks() {
  S.picked = opening().map(a => ({ a }));
  S.picked.forEach(p => { S.stats[p.a.id] = { keep: 0, love: 0, trash: 0 }; S.used.add(p.a.id); });
}

// ---------- 2. gather ----------
async function gather() {
  const total = S.picked.length * PER, pile = $('#pile'), far = Math.max(innerWidth, innerHeight) * .62;
  pile.innerHTML = ''; $('#gcount').textContent = 0;
  let n = 0; const per = [];
  for (const p of S.picked) {
    $('#gsub').textContent = p.a.name;
    let items = [];
    try { items = await (await fetch(`api/pins?id=${encodeURIComponent(p.a.id)}&n=${PER}&still=1`)).json(); } catch (e) { items = []; }
    per.push(items);
    for (const it of items) {
      const img = new Image(); img.src = it.thumb; img.alt = '';
      await Promise.race([img.decode().catch(() => { }), sleep(320)]);   // 20 % faster twice: 500 -> 400 -> 320
      const ang = Math.random() * Math.PI * 2, rnd = (lo, hi) => (lo + Math.random() * (hi - lo)).toFixed(1);
      img.style.cssText = `--x0:${(Math.cos(ang) * far).toFixed(0)}px;--y0:${(Math.sin(ang) * far).toFixed(0)}px;--r0:${rnd(-35, 35)}deg;--x:${rnd(-26, 26)}px;--y:${rnd(-16, 16)}px;--r:${rnd(-9, 9)}deg`;
      pile.appendChild(img);
      while (pile.children.length > 16) pile.firstElementChild.remove();
      n++; $('#gcount').textContent = Math.round(n / total * 100);
      await sleep(54);                                    // 85 -> 68 -> 54 (20 % faster, twice)
    }
  }
  $('#gcount').textContent = 100;
  const seenPins = new Set();
  S.picked.forEach((p, k) => S.q[p.a.id] = (per[k] || []).filter(x => !seenPins.has(x.sig || x.thumb) && seenPins.add(x.sig || x.thumb)));
  S.deck = []; S.i = 0; plan();
  $('#gsub').textContent = 'Ready';
  S.deck.slice(0, 6).forEach(it => { const im = new Image(); im.src = it.src; });
  await sleep(576);                                      // 900 -> 720 -> 576 (20 % faster, twice)
  show('swipe'); sideMount(); renderDeck(); renderTaste(); renderKept();
}

// ---------- the two-phase deck ----------
function rate(id) { const s = S.stats[id]; return (s.keep + 2 * s.love + 1) / (s.keep + s.love + s.trash + 2); }
const likedN = id => S.stats[id].keep + S.stats[id].love;
const seenN = id => likedN(id) + S.stats[id].trash;
function plannedN(id) { let n = 0; for (let k = S.i; k < S.deck.length; k++) if (S.deck[k].aesthetic === id) n++; return n; }
const cardsN = id => seenN(id) + plannedN(id);         // cards of a style shown or planned
function lastPos(id) { for (let k = S.deck.length - 1; k >= 0; k--) if (S.deck[k].aesthetic === id) return k; return -1; }
const diff = (x, y) => TRAITS.filter(k => x.axes[k] !== y.axes[k]).length + (x.family !== y.family ? 1 : 0);
function farness(a) {                                   // how different a style is from every style shown so far
  const shown = S.picked.filter(p => p.a !== a && cardsN(p.a.id) > 0);
  return shown.length ? Math.min(...shown.map(p => diff(a, p.a))) : 9;
}
const keptAny = () => S.hist.some(h => h.v !== 'trash');
function weight(id) { return .2 + 6 * rate(id) ** 2; }   // build phase: the styles you kept most come back most
function pickWeighted(list) {
  const w = list.map(p => weight(p.a.id)), sum = w.reduce((a, b) => a + b, 0);
  let r = Math.random() * sum, k = 0;
  while ((r -= w[k]) > 0 && k < list.length - 1) k++;
  return list[k];
}
function isOut(id) { const s = S.stats[id], liked = s.keep + s.love; return (liked === 0 && s.trash >= 2) || s.trash >= liked + 3; }
function upcoming() { return S.deck.length - S.i; }
function nextLook() {
  const last = S.deck[S.deck.length - 1]?.aesthetic;
  const live = S.picked.filter(p => !S.out.has(p.a.id) && S.q[p.a.id]?.length && p.a.id !== last);
  const fresh = live.filter(p => cardsN(p.a.id) === 0);
  const kept = live.filter(p => likedN(p.a.id) > 0);
  if (S.deck.length < EXPLORE_N) {                      // EXPLORE
    const confirm = live.filter(p => likedN(p.a.id) === 1 && cardsN(p.a.id) === 1 && S.deck.length - lastPos(p.a.id) >= 4);
    if (confirm.length && (Math.random() < CONFIRM_P || !fresh.length)) return confirm[0];
    if (fresh.length) {
      S.flip = !S.flip;
      const score = S.flip && keptAny() ? p => pred(p.a) + Math.random() * .05 : p => farness(p.a) + Math.random() * .5;
      return fresh.sort((x, y) => isCore(y.a) - isCore(x.a) || score(y) - score(x))[0];   // core styles first
    }
  } else {                                              // BUILD
    if (fresh.length && (Math.random() < NEW_IN_BUILD || !kept.length)) return fresh.sort((x, y) => pred(y.a) - pred(x.a))[0];
    if (kept.length) return pickWeighted(kept);
  }
  // nothing new is ready yet (the next styles are still loading): a style you kept, else any style not trashed
  if (kept.length) return pickWeighted(kept);
  return live.find(p => S.stats[p.a.id].trash === 0) || null;
}
function plan() {
  // cards already planned stay planned, so the cards on screen never change under you; only the cards of a style
  // that just went out are taken back
  for (let k = S.deck.length - 1; k >= S.i; k--) if (S.out.has(S.deck[k].aesthetic)) S.deck.splice(k, 1);
  while (upcoming() < 3 && S.deck.length < TOTAL) {
    const p = nextLook(); if (!p) break;
    const it = S.q[p.a.id].shift();
    it._uid = ++uidSeq;
    S.deck.push(it);
    const im = new Image(); im.src = it.src;            // load it now: it is on screen in 1-3 swipes
  }
  refill();
}
// Keeps READY unseen styles loaded (2 in the build phase). Which style to load next, in turn: "what else might you like"
// (the unseen style whose traits you keep most) or "far" (the unseen style most different from all shown so far).
async function bench() {
  if (bench.busy) return; bench.busy = true;
  try {
    for (let guard = 0; guard < 8; guard++) {
      const explore = S.deck.length < EXPLORE_N;
      const ready = S.picked.filter(p => !S.out.has(p.a.id) && S.q[p.a.id]?.length && cardsN(p.a.id) === 0).length;
      if (ready >= (explore ? READY : 2)) break;
      let left = S.A.filter(a => !S.used.has(a.id) && allowed(a)); if (!left.length) break;
      if (explore && left.some(isCore)) left = left.filter(isCore);   // every core style before the others
      S.bflip = !S.bflip;
      const score = (!explore || S.bflip) && keptAny() ? a => pred(a) + Math.random() * .05 : a => farness(a) + Math.random() * .5;
      const next = left.map(a => [score(a), a]).sort((x, y) => y[0] - x[0])[0][1];
      S.used.add(next.id);
      let items = [];
      try { items = await (await fetch(`api/pins?id=${encodeURIComponent(next.id)}&n=${PER}&still=1`)).json(); } catch (e) { }
      const seen = new Set([...S.deck, ...Object.values(S.q).flat()].map(x => x.sig || x.thumb));
      items = items.filter(x => !seen.has(x.sig || x.thumb));
      if (!items.length) continue;
      S.stats[next.id] = { keep: 0, love: 0, trash: 0 }; S.q[next.id] = items;
      const np = { a: next, fresh: true }; S.picked.push(np);
      plan(); renderTaste();
    }
  } finally { bench.busy = false; }
}
// a look you keep and that runs low on cards gets more from its next search phrase
async function refill() {
  for (const p of S.picked) {
    const id = p.a.id, s = S.stats[id];
    if (S.out.has(id) || s.keep + s.love === 0 || (S.q[id]?.length || 0) >= 3 || p.refilling || (p.qi || 0) >= (p.a.phrases || p.a.search).length) continue;
    p.refilling = true;
    try {
      const r = await (await fetch(`api/search?id=${encodeURIComponent(id)}&qi=${p.qi || 0}&page=1`)).json();
      const seen = new Set([...S.deck, ...Object.values(S.q).flat()].map(x => x.thumb));
      S.q[id].push(...shuffle(r.items.filter(x => !x.video && !seen.has(x.thumb))));   // stills only in the deck
    } catch (e) { }
    p.qi = (p.qi || 0) + 1; p.refilling = false;
  }
}

// ---------- 3. swipe ----------
const vsrc = it => (it.video_hls || it.video_url) ? 'api/video?play=1&u=' + encodeURIComponent(it.video_hls || it.video_url) : '';
let uidSeq = 0;
function cardHTML(it, cls) {
  const a = S.byId[it.aesthetic];
  return `<div class="card ${cls}" data-pin="${esc(it.pin)}" data-k="${it._uid}"><img src="${esc(it.src)}" alt="" crossorigin="anonymous">
    <svg class="mark x" viewBox="0 0 100 100" aria-hidden="true"><path d="M27 27 73 73M73 27 27 73"/></svg><svg class="mark ok" viewBox="0 0 100 100" aria-hidden="true"><path d="M23 53 42 71 78 31"/></svg>
    <span class="tag">${esc(a.name)}</span></div>`;
}
function dropCard(it) { const k = S.deck.indexOf(it); if (k < S.i) return; S.deck.splice(k, 1); plan(); renderDeck(); }
function renderDeck() {
  const items = S.deck.slice(S.i, S.i + 3), deck = $('#deck'), want = new Set(items.map(it => String(it._uid)));
  [...deck.children].forEach(el => { if (el.dataset.k && !want.has(el.dataset.k)) el.remove(); });   // the coach has no key: it stays
  items.forEach((it, k) => {
    let el = [...deck.children].find(e => e.dataset.k === String(it._uid));
    if (!el) {
      deck.insertAdjacentHTML('afterbegin', cardHTML(it, 'n2')); el = deck.firstElementChild;
      el.style.backgroundImage = `url("${it.thumb}")`;
      const im = el.querySelector('img');
      im.onerror = () => { if (!im.dataset.fb) { im.dataset.fb = 1; im.src = it.thumb; } else dropCard(it); };
    }
    el.className = 'card ' + (k ? 'n' + k : 'top');
  });
  const n = Math.min(S.i + 1, TOTAL);
  if (!(S.noteUntil > Date.now())) $('#ptext').textContent = countText();
  $('#pfill').style.width = `${(100 * (n - 1) / TOTAL).toFixed(1)}%`;
  $('#finish').hidden = S.keeps.length < MIN_KEEPS;
  sideSync();
  if (items[0]) bindTop(); else finish();
}
function bindTop() {
  const c = $('#deck .card.top'); if (!c || c.dataset.bound) return; c.dataset.bound = 1;
  const st = { k: c.querySelector('.mark.ok'), t: c.querySelector('.mark.x') };
  const show = (m, o) => { m.style.opacity = o; m.style.transform = `translate(-50%,-50%) scale(${(.6 + .4 * o).toFixed(3)})`; };
  let x0, y0, dx = 0, dy = 0, down = false;
  c.addEventListener('pointerdown', e => { down = true; x0 = e.clientX; y0 = e.clientY; c.setPointerCapture(e.pointerId); c.classList.add('drag'); });
  c.addEventListener('pointermove', e => {
    if (!down) return; dx = e.clientX - x0; dy = e.clientY - y0;
    c.style.transform = `translate(${dx}px,${dy}px) rotate(${dx * .06}deg)`;
    show(st.k, Math.min(1, Math.max(0, dx / 110))); show(st.t, Math.min(1, Math.max(0, -dx / 110)));
  });
  const up = () => {
    if (!down) return; down = false; c.classList.remove('drag');
    if (dx > 110) decide('keep'); else if (dx < -110) decide('trash');
    else { c.style.transform = ''; Object.values(st).forEach(s => s.style.cssText = ''); }
    dx = dy = 0;
  };
  c.addEventListener('pointerup', up); c.addEventListener('pointercancel', up);
}
let deciding = false;
const flash = el => { if (!el) return; el.classList.add('hit'); setTimeout(() => el.classList.remove('hit'), 220); };
async function decide(v) {
  const c = $('#deck .card.top'); const it = S.deck[S.i];
  if (!c || !it || deciding || S.shiftOn) return; deciding = true;
  $('#coach')?.classList.add('gone');                   // the arrow hint shows on the first card only
  S.stats[it.aesthetic][v]++;
  learn(S.byId[it.aesthetic], v, 1);
  const h = { it, v, col: colOf(c.querySelector('img')) };
  if (v === 'trash' && !S.out.has(it.aesthetic) && isOut(it.aesthetic)) {
    S.out.add(it.aesthetic); h.dropped = true;
    note(`No more ${S.byId[it.aesthetic].name}`);
  }
  S.hist.push(h);
  if (v !== 'trash') keep(it, c.querySelector('img'));
  sideSync(v !== 'trash' ? it : null);
  leave(c, it, v);
  if (S.hist.length === EXPLORE_N && !S.shifted) { S.shifted = true; buildShift(); }
  else if (v !== 'trash' && S.i < EXPLORE_N && likedN(it.aesthetic) === 2) note(`✓ ${S.byId[it.aesthetic].name} is in your look`);
  // promote the next cards
  const n1 = $('#deck .card.n1'), n2 = $('#deck .card.n2');
  n1?.classList.replace('n1', 'top'); n2?.classList.replace('n2', 'n1');
  await sleep(160);
  S.i++; plan(); deciding = false; renderDeck(); renderTaste();
  bench();
}
function leave(c, it, v) {
  const r = $('#deck').getBoundingClientRect(), drag = c.style.transform || 'none', fly = c.cloneNode(true);
  fly.classList.remove('top', 'drag', 'n1', 'n2'); fly.removeAttribute('data-k');
  fly.querySelectorAll('.mark').forEach(m => m.style.cssText = '');
  Object.assign(fly.style, { left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px', transform: drag, opacity: 1 });
  fly.classList.add('fly'); document.body.appendChild(fly); c.remove();
  requestAnimationFrame(() => fly.classList.add(v === 'trash' ? 'trashing' : 'keeping'));
  const end = () => fly.remove();
  if (v === 'trash') {
    fly.animate([{ transform: drag, opacity: 1 }, { transform: drag, opacity: 1, offset: .2 },
      { transform: 'translate(-70px,40px) rotate(-7deg) scale(.9)', opacity: 0 }],
      { duration: 340, easing: 'cubic-bezier(.4,0,.2,1)', fill: 'forwards' }).onfinish = end;
    return;
  }
  const tg = sideTarget(it), row = $(`#kept [data-k="${it._uid}"]`);
  const cell = tg?.el || row, tr = tg?.rect || cell?.getBoundingClientRect();
  if (!tr || !tr.width) { row?.classList.remove('landing'); fly.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 300, fill: 'forwards' }).onfinish = end; return; }
  const box = (x, extra) => ({ left: x.left + 'px', top: x.top + 'px', width: x.width + 'px', height: x.height + 'px', ...extra });
  fly.animate([box(r, { transform: drag, borderRadius: '18px' }), box(r, { transform: 'none', borderRadius: '18px', offset: .15 }),
    box(tr, { transform: tg?.rot ? `rotate(${tg.rot})` : 'none', borderRadius: tg?.radius || '7px' })],
    { duration: tg ? 560 : 420, easing: 'cubic-bezier(.45,0,.2,1)', fill: 'forwards' }).onfinish = () => { cell.classList.remove('landing'); row?.classList.remove('landing'); end(); };
  fly.querySelector('.mark.ok')?.animate([{ opacity: 1 }, { opacity: 1, offset: .25 }, { opacity: 0, offset: .5 }], { duration: 420, fill: 'forwards' });
}
$('#yes').addEventListener('click', () => decide('keep'));
$('#no').addEventListener('click', () => decide('trash'));
$('#undo').addEventListener('click', undo);
$('#finish').addEventListener('click', finish);
document.addEventListener('keydown', e => {
  if (!cur || e.target.tagName === 'INPUT') return;
  if (cur.id !== 'swipe' || S.shiftOn) return;
  if (e.key === 'ArrowRight') { flash($('#yes')); decide('keep'); } else if (e.key === 'ArrowLeft') { flash($('#no')); decide('trash'); }
  else if (e.key === 'z' || e.key === 'Backspace') { flash($('#undo')); undo(); }
  else if (/^[0-5]$/.test(e.key)) { SV.v = +e.key; sideMount(); note(SV.v ? `Right side ${SV.v}: ${SIDES[SV.v]}` : 'Right side off'); }
});
function undo() {
  if (S.shiftOn) return;
  const h = S.hist.pop(); if (!h) return;
  S.stats[h.it.aesthetic][h.v]--;
  learn(S.byId[h.it.aesthetic], h.v, -1);
  if (h.dropped) S.out.delete(h.it.aesthetic);
  if (h.v !== 'trash') { S.keeps = S.keeps.filter(k => k.it !== h.it); S.pool = S.keeps.flatMap(k => k.px); renderKept(); }
  S.i--; plan(); renderDeck(); renderTaste(); sideSync();   // the undone card is on top again; the rest is planned again
  $('#deck .card.top')?.animate([{ transform: 'translateY(-26px) scale(.94)', opacity: 0 }, { transform: 'none', opacity: 1 }], { duration: 320, easing: 'cubic-bezier(.2,.8,.2,1)' });
}

const SIDES = ['', 'The kept pile', 'Your moodboard', 'Your look, forming', 'The card up close', 'Your taste map'];
// SITE VERSION 2 (localhost:8788, app/static-2): the moodboard is the right side
const SV = { v: (() => { const q = new URLSearchParams(location.search).get('side'); return q !== null && /^[0-5]$/.test(q) ? +q : 2; })() };
const urand = (u, k) => { const x = Math.sin(u * 12.9898 + k * 78.233) * 43758.5453; return x - Math.floor(x); };   // fixed per card
const SIDE_HTML = [
  '',
  `<div class="s1"><p class="sph">Your pile <span id="s1n"></span></p><div class="s1pile" id="s1pile"></div><p class="s1cap" id="s1cap">Keep a piece to start your pile</p></div>`,
  `<div class="s2"><p class="sph">Your moodboard</p><h3 id="s2name"></h3><div class="s2pal" id="s2pal">${'<i></i>'.repeat(5)}</div><div class="s2grid" id="s2grid"></div></div>`,
  `<div class="s3"><p class="sph">Your look so far</p><h3 id="s3name"></h3><p class="s3w" id="s3w">Keep what you like</p>
    <div class="s3pal" id="s3pal">${'<i><span></span></i>'.repeat(6)}</div><div class="s3bars" id="s3bars"></div>
    <div class="s3stats"><div><b id="s3k">0</b><span>kept</span></div><div><b id="s3t">0</b><span>trashed</span></div><div><b id="s3s">0</b><span>styles seen</span></div></div></div>`,
  `<div class="s4" id="s4"></div>`,
  `<div class="s5"><p class="sph">Your taste map</p><div class="s5map" id="s5map"><i class="ax h"></i><i class="ax v"></i><span class="lb t">Bright</span>
    <span class="lb b">Dark</span><span class="lb l">Cool</span><span class="lb r">Warm</span><div class="s5you" id="s5you"><span>You</span></div></div>
    <p class="s5cap" id="s5cap">Keep and trash to draw your map</p></div>`,
];
function sideMount() {
  const el = $('#sidep'); if (!el) return;
  $('#swipe').classList.toggle('has-side', SV.v > 0);
  el.dataset.v = SV.v; el.innerHTML = SIDE_HTML[SV.v] || ''; SV.card = null; SV.name = null; SV.nameKey = null;
  sideSync(null, true);
}
function sideSync(landing, fresh) {
  if (!SV.v || !$('#sidep')?.firstElementChild) return;
  [null, s1, s2, s3, s4, s5][SV.v](landing, fresh);
}
// where a keep lands on the right side: versions 1 and 2 (the others keep the row under the card)
function sideTarget(it) {
  if (SV.v === 1) {
    const e = $(`#s1pile [data-k="${it._uid}"]`), pile = $('#s1pile'), im = e?.firstElementChild; if (!e || !pile.offsetWidth) return null;
    const pr = pile.getBoundingClientRect();   // the photo inside the print, without the turn; the turn goes on the flying card
    return { el: e, rect: { left: pr.left + e.offsetLeft + im.offsetLeft, top: pr.top + e.offsetTop + im.offsetTop, width: im.offsetWidth, height: im.offsetHeight }, rot: e.style.getPropertyValue('--r'), radius: '2px' };
  }
  if (SV.v === 2) { const e = $(`#s2grid [data-k="${it._uid}"]`), r = e?.getBoundingClientRect(); return r?.width ? { el: e, rect: r, radius: '8px' } : null; }
  return null;
}
const lastKeepOf = id => [...S.keeps].reverse().find(k => k.it.aesthetic === id);
const leadName = () => { const x = scores().find(x => x.s.keep + x.s.love > 0); return x ? x.a.name : ''; };   // blank until the first keep
function swapText(el, t) {                                // a name that changes rises in; the same name stays still
  if (!el || el.textContent === t) return;
  el.textContent = t; el.animate([{ opacity: 0, transform: 'translateY(12px)', filter: 'blur(6px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }], { duration: 420, easing: 'cubic-bezier(.2,.8,.2,1)' });
}
function flipKids(box, run) {                             // move children to their new places with a slide
  const before = new Map([...box.children].map(e => [e, e.getBoundingClientRect()]));
  run();
  [...box.children].forEach(e => {
    const b = before.get(e); if (!b) return; const a = e.getBoundingClientRect();
    if (b.left !== a.left || b.top !== a.top) e.animate([{ transform: `translate(${b.left - a.left}px,${b.top - a.top}px)` }, { transform: 'none' }], { duration: 420, easing: 'cubic-bezier(.2,.8,.2,1)' });
  });
}
// 1. THE KEPT PILE: each keep flies across and lands as a print on a loose pile; the newest on top, the older ones darker
function s1(landing) {
  const pile = $('#s1pile'), show = S.keeps.slice(-12), want = new Set(show.map(k => String(k.it._uid)));
  [...pile.children].forEach(e => { if (!want.has(e.dataset.k)) e.remove(); });
  show.forEach(k => {
    if (pile.querySelector(`[data-k="${k.it._uid}"]`)) return;
    const u = k.it._uid, e = document.createElement('div');
    e.className = 's1p' + (k.it === landing ? ' landing' : ''); e.dataset.k = u;
    e.style.cssText = `left:${(65 + (urand(u, 1) - .5) * 90).toFixed(0)}px;top:${(62 + (urand(u, 2) - .5) * 70).toFixed(0)}px;--r:${((urand(u, 3) - .5) * 22).toFixed(1)}deg`;
    e.innerHTML = `<img src="${esc(k.it.thumb)}" alt=""><span>${esc(S.byId[k.it.aesthetic].name)}</span>`;
    pile.appendChild(e);
  });
  const kids = [...pile.children]; kids.forEach((e, i) => e.style.filter = `brightness(${(.5 + .5 * (i + 1) / kids.length).toFixed(2)})`);
  $('#s1n').textContent = S.keeps.length ? `· ${S.keeps.length} kept` : '';
  const last = S.keeps[S.keeps.length - 1]; swapText($('#s1cap'), last ? S.byId[last.it.aesthetic].name : 'Keep a piece to start your pile');
}
const VIBE = { 'dark-cinematic': 'Cinematic', 'gritty-bw': 'Gritty', 'old-money': 'Old Money', 'neon-night': 'Neon', 'cold-minimal': 'Minimal',
  'retro-film': 'Film', 'earthy-rugged': 'Rugged', 'teal-orange': 'Blockbuster', 'nordic-overcast': 'Nordic', 'sunbleached': 'Sunbleached',
  'sodium-night': 'Nocturnal', 'dark-academia': 'Scholarly', 'chrome-future': 'Chrome', 'clean-tech-white': 'Tech', 'abstract-gradient': 'Abstract',
  'motion-blur': 'Kinetic', 'abstract-texture': 'Textural', 'moody-dark': 'Moody', 'green-grade': 'Cinematic', 'red-grade': 'Cinematic', 'deep-blue': 'Deep',
  'film-green': 'Film', 'luxury-dark': 'Luxury', 'ink-sketch': 'Sketched', 'engraving': 'Engraved', 'anime-painted': 'Anime', 'pixel-art': 'Pixel',
  'bright-airy': 'Airy', 'dark-romantic': 'Romantic', 'dreamy-haze': 'Dreamy', 'warm-neutral': 'Natural', 'candy-pastel': 'Candy', 'faded-rose': 'Faded',
  'sun-drenched-coastal': 'Coastal', 'tropical-lush': 'Tropical', 'lifestyle-candid': 'Candid', 'soft-luxury': 'Soft Luxe', 'bokeh': 'Glowing',
  'iridescent': 'Iridescent', 'purple-grade': 'Cinematic', 'retro-vintage': 'Vintage', 'doodle-overlay': 'Doodled', 'illustrated': 'Storybook',
  'watercolour': 'Watercolour', 'line-art': 'Delicate', 'clay-3d': 'Clay', 'botanical': 'Botanical', 'thermal-vision': 'Thermal', 'kodachrome': 'Kodachrome',
  'liminal': 'Liminal', 'bleach-bypass': 'Bleached', 'all-black': 'Stealth', 'god-rays': 'Radiant', 'wong-kar-wai': 'Hong Kong', 'amber-haze': 'Hazy',
  'arctic-frost': 'Frosted', 'solarized': 'Solarized', 'silhouette': 'Silhouetted', 'baroque-chiaroscuro': 'Baroque', 'ink-wash': 'Ink', 'art-deco': 'Deco',
  '1bit-dither': 'Dithered', 'synthwave': 'Synthwave', 'isometric': 'Miniature', 'point-cloud': 'Digital', 'retro-sci-fi': 'Sci-Fi', 'ligne-claire': 'Comic',
  '90s-anime': '90s Anime', 'ember-glow': 'Ember', 'infrared-bloom': 'Infrared', 'super-8': 'Super 8', 'direct-flash': 'Flash', 'old-hollywood': 'Hollywood',
  'shadow-play': 'Shadowed', 'caustic-light': 'Rippled', 'fluted-glass': 'Glassy', 'autochrome': 'Antique', 'disco-light': 'Disco', 'pastel-symmetry': 'Symmetric',
  'impressionist': 'Impressionist', 'art-nouveau': 'Nouveau', 'risograph': 'Riso', 'cyanotype': 'Cyanotype', 'oil-pastel': 'Painterly', 'glass-render': 'Glass',
  'frutiger-aero': 'Aero', 'golden-hour': 'Golden Hour', 'flat-vector': 'Flat', 'light-academia': 'Classic', 'y2k-digicam': 'Y2K', 'vaporwave': 'Vapor',
  'halation-night': 'Halation', 'cross-processed': 'Lo-Fi', 'colour-block': 'Bold', 'surreal-dreamscape': 'Surreal', 'anamorphic': 'Widescreen',
  'low-poly': 'Low-Poly', 'city-pop': 'City Pop', 'clean-bw': 'Clean' };
const vibeOf = a => VIBE[a.id.replace(/^v3-/, '')] || a.name.split(' ')[0];
const TONE = new Set(['Dark', 'Black', 'Bright', 'White', 'Mono']);
function colourWords(px) {                               // one tone word and one colour word for one picture, from its pixels
  if (!px?.length) return [];
  const L = px.reduce((a, p) => a + hsl(p)[2], 0) / px.length, out = [];
  let best = null;
  for (const cl of kmeans(px, 3)) {                       // the most colourful big part of the picture
    const [h, s, l] = hsl(cl.c), c = s * (1 - Math.abs(2 * l - 1)), v = c * cl.n;
    if (c > .12 && (!best || v > best.v)) best = { h, l, c, v };
  }
  if (!best) return [L < .3 ? 'Black' : L > .66 ? 'White' : 'Mono'];
  if (L < .3) out.push('Dark'); else if (L > .66) out.push('Bright');
  const h = best.h;
  let w = h < 14 || h >= 340 ? 'Red' : h < 40 ? (best.l < .38 ? (h < 26 ? 'Copper' : 'Bronze') : 'Amber') : h < 64 ? 'Gold' : h < 85 ? 'Olive' : h < 160 ? 'Green' : h < 195 ? 'Teal' : h < 255 ? 'Blue' : h < 290 ? 'Violet' : 'Pink';
  if ((w === 'Amber' || w === 'Gold') && best.l > .7) w = 'Cream';
  out.push(w);
  return out;
}
function blendName() {
  const ks = S.keeps.slice(-3).reverse(); if (!ks.length) return '';   // blank until the first keep
  const vibes = [...new Set(ks.map(k => vibeOf(S.byId[k.it.aesthetic])))];
  const same = (x, y) => x === y || (x === 'Black' && y === 'Dark') || (x === 'Dark' && y === 'Black');
  const words = [];
  ks.forEach(k => (k.cw ||= colourWords(k.px)).forEach(w => { if (!words.some(x => same(x, w))) words.push(w); }));
  const pairs = [[words[0], words[1]], [words[0], words[2]], [words[1], words[2]], [words[0]], [words[1]]].map(p => p.filter(Boolean)).filter(p => p.length);
  const names = [];
  for (const v of vibes) for (const p of pairs) {
    let ws = p.filter(w => !v.toLowerCase().includes(w.toLowerCase())).sort((x, y) => TONE.has(y) - TONE.has(x));
    if (ws.length === 2 && TONE.has(ws[0]) && TONE.has(ws[1]))   // two tone words: dark + bright = "Black & White", else one
      ws = ['Dark', 'Black'].includes(ws[0]) !== ['Dark', 'Black'].includes(ws[1]) ? ['Black', 'White'] : [ws[0]];
    names.push(ws.length ? `${v} ${ws.join(' & ')}` : v);
  }
  if (!names.length) names.push(vibes[0]);
  return names.find(n => n !== SV.name) || names[0];
}
function nameTo(el, t) {                                  // the words that stay slide to their place; the new words rise in
  SV.name = t;
  if (!t) { el.replaceChildren(); return; }
  const old = new Map([...el.children].map(x => [x.textContent, x]));
  flipKids(el, () => {
    const nodes = t.split(' ').map((w, i) => {
      let x = old.get(w); if (x) { old.delete(w); return x; }
      x = document.createElement('span'); x.textContent = w; x.className = 'nw'; x.style.animationDelay = (i * .05).toFixed(2) + 's';
      x.addEventListener('animationend', () => x.classList.remove('nw'), { once: true });
      return x;
    });
    el.replaceChildren(...nodes.flatMap((n, i) => i ? [document.createTextNode(' '), n] : [n]));
    let fs = 50; el.style.fontSize = fs + 'px';            // one line: smaller for a long name
    while (el.scrollWidth > el.clientWidth + 1 && fs > 28) el.style.fontSize = (fs -= 2) + 'px';
  });
}
function s2(landing) {
  const key = S.keeps.slice(-3).map(k => k.it._uid).join(',');   // a new name only when the keeps change (not on a trash)
  if (key !== SV.nameKey) { SV.nameKey = key; nameTo($('#s2name'), blendName()); }
  const pal = S.pool.length ? kmeans(S.pool, 5) : [];
  [...$('#s2pal').children].forEach((i, n) => { i.style.background = pal[n] ? hex(pal[n].c) : 'rgba(243,238,230,.06)'; i.style.flex = pal[n] ? pal[n].n : 1; });
  const g = $('#s2grid');
  flipKids(g, () => {
    const nodes = S.keeps.slice(-12).reverse().map(k => {
      let e = g.querySelector(`img[data-k="${k.it._uid}"]`);
      if (!e) { e = new Image(); e.src = k.it.thumb; e.alt = ''; e.dataset.k = k.it._uid; if (k.it === landing) e.classList.add('landing'); }
      return e;
    });
    while (nodes.length < 12) { const sl = document.createElement('i'); sl.className = 'slot'; nodes.push(sl); }
    g.replaceChildren(...nodes);
  });
}
// 3. YOUR LOOK, FORMING: the name, the words, the colours of every keep, the top styles as bars, the counts
function s3() {
  swapText($('#s3name'), leadName());
  swapText($('#s3w'), S.keeps.length ? styleWords() : 'Keep what you like');
  const pal = S.pool.length ? kmeans(S.pool, 6) : [];
  [...$('#s3pal').children].forEach((i, n) => {
    i.style.background = pal[n] ? hex(pal[n].c) : 'rgba(243,238,230,.05)'; i.style.flex = pal[n] ? pal[n].n : 1;
    i.firstElementChild.textContent = pal[n] && pal[n].n / S.pool.length >= .11 ? hex(pal[n].c) : '';   // no label on a narrow colour
  });
  const top = scores().filter(x => x.s.keep + x.s.love > 0).slice(0, 5), tot = top.reduce((a, x) => a + x.v, 0) || 1, bars = $('#s3bars');
  flipKids(bars, () => {
    const rows = top.map(x => {
      let r = bars.querySelector(`[data-id="${x.a.id}"]`);
      if (!r) { r = document.createElement('div'); r.className = 's3row'; r.dataset.id = x.a.id; r.innerHTML = `<img alt=""><b>${esc(x.a.name)}</b><em></em><u><s style="width:0"></s></u>`; }
      const th = lastKeepOf(x.a.id)?.it.thumb; if (th && r.firstElementChild.getAttribute('src') !== th) r.firstElementChild.src = th;
      r.querySelector('em').textContent = Math.round(x.v / tot * 100) + '%';
      return [r, (x.v / top[0].v * 100).toFixed(0) + '%'];
    });
    bars.replaceChildren(...rows.map(x => x[0]));
    requestAnimationFrame(() => rows.forEach(([r, w]) => r.querySelector('s').style.width = w));
  });
  const tr = S.hist.filter(h => h.v === 'trash').length;
  $('#s3k').textContent = S.keeps.length; $('#s3t').textContent = tr; $('#s3s').textContent = new Set(S.hist.map(h => h.it.aesthetic)).size;
}
// 4. THE CARD UP CLOSE: what the card on top is: its style, how it looks, its colours, its light, grade and mood
function s4() {
  const it = S.deck[S.i]; if (!it || SV.card === it._uid) return; SV.card = it._uid;
  const a = S.byId[it.aesthetic], st = S.stats[a.id] || { keep: 0, love: 0, trash: 0 }, seen = st.keep + st.love + st.trash, kept = st.keep + st.love;
  const you = seen ? `You kept ${kept} of ${seen} ${esc(a.name)} piece${seen > 1 ? 's' : ''} so far` : `The first ${esc(a.name)} piece you see`;
  $('#s4').innerHTML = `<p class="sph rise">Card ${Math.min(S.i + 1, TOTAL)} of ${TOTAL}</p><h3 class="rise" style="animation-delay:.04s">${esc(a.name)}</h3>
    <p class="s4look rise" style="animation-delay:.1s">${esc(a.look || '')}</p>
    <div class="s4pal">${(a.palette || []).map((c, n) => `<i style="background:${esc(c)};animation-delay:${(.16 + n * .05).toFixed(2)}s"></i>`).join('')}</div>
    <dl class="s4rows rise" style="animation-delay:.24s"><dt>Light</dt><dd>${esc(a.light || '')}</dd><dt>Grade</dt><dd>${esc(a.grade || '')}</dd><dt>Mood</dt><dd>${esc((a.mood || []).join(' · '))}</dd><dt>Family</dt><dd>${esc(a.family || '')}</dd></dl>
    <p class="s4you rise" style="animation-delay:.3s">${you}</p>`;
}
// 5. YOUR TASTE MAP: every card is a dot at its own colour (cool to warm, dark to bright); a keep shows its picture,
// a trash a small red dot; the ring = the middle of your keeps, and it moves as you swipe
function colOf(img) {
  const px = img && img.complete && img.naturalWidth ? pixels(img) : []; if (!px.length) return null;
  let r = 0, g = 0, b = 0; px.forEach(p => { r += p[0]; g += p[1]; b += p[2]; }); r /= px.length; g /= px.length; b /= px.length;
  const L = (.2126 * r + .7152 * g + .0722 * b) / 255, cl = v => Math.max(.07, Math.min(.93, v));
  return { w: cl(.5 + (r - b) / 255 * 2.6), l: cl((L - .06) / .72) };   // most pictures are within 0.15 of neutral: spread them
}
function s5() {
  const map = $('#s5map'), want = new Set(), pos = c => `left:${(20 + c.w * 360).toFixed(0)}px;top:${(20 + (1 - c.l) * 360).toFixed(0)}px`;
  S.hist.forEach(h => {
    if (!h.col) return; const k = String(h.it._uid); want.add(k);
    if (map.querySelector(`.d[data-k="${k}"]`)) return;
    const d = h.v === 'trash' ? document.createElement('i') : new Image();
    d.className = 'd ' + (h.v === 'trash' ? 't' : 'k'); d.dataset.k = k; d.style.cssText = pos(h.col);
    if (h.v !== 'trash') { d.src = h.it.thumb; d.alt = ''; }
    map.appendChild(d);
  });
  map.querySelectorAll('.d').forEach(d => { if (!want.has(d.dataset.k)) d.remove(); });
  const ks = S.hist.filter(h => h.v !== 'trash' && h.col), you = $('#s5you');
  if (!ks.length) { you.classList.remove('on'); $('#s5cap').textContent = 'Keep and trash to draw your map'; return; }
  const w = ks.reduce((a, h) => a + h.col.w, 0) / ks.length, l = ks.reduce((a, h) => a + h.col.l, 0) / ks.length;
  you.style.left = (20 + w * 360).toFixed(0) + 'px'; you.style.top = (20 + (1 - l) * 360).toFixed(0) + 'px'; you.classList.add('on');
  const words = [l < .4 ? 'Dark' : l > .6 ? 'Bright' : 'Mid-tone', w > .56 ? 'warm' : w < .44 ? 'cool' : 'neutral'];
  swapText($('#s5cap'), `${words[0]} and ${words[1]}`);
}

// ---------- colour ----------
const cvs = document.createElement('canvas'); cvs.width = cvs.height = 20;
const ctx = cvs.getContext('2d', { willReadFrequently: true });
function pixels(img) {
  try { ctx.drawImage(img, 0, 0, 20, 20); const d = ctx.getImageData(0, 0, 20, 20).data; const out = []; for (let i = 0; i < d.length; i += 4 * 3) out.push([d[i], d[i + 1], d[i + 2]]); return out; }
  catch (e) { return []; }
}
function hsl([r, g, b]) {
  r /= 255; g /= 255; b /= 255; const mx = Math.max(r, g, b), mn = Math.min(r, g, b), l = (mx + mn) / 2; let h = 0, s = 0;
  if (mx !== mn) { const d = mx - mn; s = l > .5 ? d / (2 - mx - mn) : d / (mx + mn); h = mx === r ? (g - b) / d + (g < b ? 6 : 0) : mx === g ? (b - r) / d + 2 : (r - g) / d + 4; h *= 60; }
  return [h, s, l];
}
function kmeans(px, k) {
  if (px.length < k) return px.map(p => ({ c: p, n: 1 }));
  let C = shuffle(px.slice()).slice(0, k).map(p => p.slice());
  let lab = [];
  for (let it = 0; it < 8; it++) {
    lab = px.map(p => { let bi = 0, bd = 1e9; C.forEach((c, i) => { const d = (p[0] - c[0]) ** 2 + (p[1] - c[1]) ** 2 + (p[2] - c[2]) ** 2; if (d < bd) { bd = d; bi = i; } }); return bi; });
    C = C.map((c, i) => { const m = px.filter((_, j) => lab[j] === i); return m.length ? [0, 1, 2].map(q => m.reduce((s, p) => s + p[q], 0) / m.length) : c; });
  }
  return C.map((c, i) => ({ c, n: lab.filter(l => l === i).length })).sort((a, b) => b.n - a.n);
}
const hex = c => '#' + c.map(v => Math.round(v).toString(16).padStart(2, '0')).join('');
function hueKey(px) {
  let x = 0, y = 0, w = 0, L = 0;
  px.forEach(p => { const [h, s, l] = hsl(p); const wt = s * (1 - Math.abs(2 * l - 1)); x += Math.cos(h * Math.PI / 180) * wt; y += Math.sin(h * Math.PI / 180) * wt; w += wt; L += l; });
  L /= Math.max(1, px.length);
  if (w / Math.max(1, px.length) < .08) return 1000 + (1 - L) * 100;   // greys and blacks go last, light to dark
  return (Math.atan2(y, x) * 180 / Math.PI + 360 + 20) % 360;          // start just before red
}
function keep(it, img) {
  const px = img && img.complete && img.naturalWidth ? pixels(img) : [];
  const k = { it, px, key: hueKey(px), dom: px.length ? hex(kmeans(px, 3)[0].c) : '#333' };
  S.keeps.push(k); S.pool.push(...px);
  renderKept(it);
}
// the kept row under the card: 8 places; the newest takes the next free place, past 8 the row moves one place left
const KEPT_SHOW = 8;
function renderKept(landing) {
  const box = $('#kept'), old = new Map([...box.querySelectorAll('img')].map(el => [el.dataset.k, [el, el.getBoundingClientRect().left]]));
  const nodes = S.keeps.slice(-KEPT_SHOW).map(k => {
    const id = String(k.it._uid); let el = old.get(id)?.[0];
    if (!el) { el = new Image(); el.src = k.it.thumb; el.alt = ''; el.dataset.k = id; if (k.it === landing) el.classList.add('landing'); }
    return el;
  });
  while (nodes.length < KEPT_SHOW) { const sl = document.createElement('i'); sl.className = 'slot'; nodes.push(sl); }
  box.replaceChildren(...nodes);
  nodes.forEach(el => {
    const was = old.get(el.dataset?.k)?.[1]; if (was == null) return;
    const dx = was - el.getBoundingClientRect().left;
    if (dx) el.animate([{ transform: `translateX(${dx}px)` }, { transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.2,.8,.2,1)' });
  });
}

// ---------- live taste panel ----------
function scores() {
  return S.picked.map(({ a }) => { const s = S.stats[a.id]; const seen = s.keep + s.love + s.trash; return { a, s, seen, v: seen ? (s.keep + 2 * s.love) / (seen + 1) : 0 }; })
    .sort((x, y) => y.v - x.v);
}
const WORDS = { tone: { D: 'dark', L: 'light' }, temp: { W: 'warm', C: 'cool' }, finish: { C: 'clean', T: 'textured' }, energy: { L: 'calm', H: 'bold' }, medium: { I: 'illustrated' } };
function styleWords() {                                  // the traits most of your keeps share, strongest first
  const ks = S.keeps.map(k => S.byId[k.it.aesthetic]).filter(Boolean); if (!ks.length) return '';
  const out = [];
  for (const ax of Object.keys(WORDS)) {
    const c = {}; ks.forEach(a => c[a.axes[ax]] = (c[a.axes[ax]] || 0) + 1);
    const [v, n] = Object.entries(c).sort((x, y) => y[1] - x[1])[0];
    if (WORDS[ax][v] && n / ks.length >= .6) out.push([n / ks.length, WORDS[ax][v]]);
  }
  return out.sort((x, y) => y[0] - x[0]).slice(0, 3).map(x => x[1]).join(' · ') || 'a mix of styles';
}
function renderTaste() { }   // the "your style" block above the card is gone; the DNA screen shows the look

// Swipe 50: the explore part is done. A short card over the deck says the build part starts, with the styles kept most
//.
// It holds the keys for ~2.4 s, then the deck goes on with the build cards. It plays once (Back past 50 does not replay it).
async function buildShift() {
  const box = $('#shift'); if (!box) return;
  const top = scores().filter(x => x.s.keep + x.s.love > 0).slice(0, 3);
  const thumb = id => [...S.keeps].reverse().find(k => k.it.aesthetic === id)?.it.thumb;
  $('#schips').innerHTML = top.map((x, i) => `<span class="schip" style="animation-delay:${(.62 + .12 * i).toFixed(2)}s">${thumb(x.a.id) ? `<img src="${thumb(x.a.id)}" alt="">` : ''}${x.a.name}</span>`).join('');
  box.classList.remove('off'); void box.offsetWidth; box.classList.add('on');
  S.shiftOn = true;
  await sleep(2400);
  box.classList.replace('on', 'off');
  await sleep(350);
  box.classList.remove('off');
  S.shiftOn = false;
}

// ---------- 4. DNA ----------
async function finish() {
  if (cur.id === 'dna') return;
  const sc = scores().filter(x => x.seen);
  const top = sc[0]?.a;
  $('#dnaname').textContent = top ? top.name : 'Still forming';
  const AX = { tone: { D: 'Dark', L: 'Light', M: 'Mid-tone' }, temp: { W: 'Warm', C: 'Cool', N: 'Neutral' }, finish: { C: 'Clean', T: 'Textured' }, medium: { P: 'Photo', I: 'Illustrated' }, energy: { L: 'Calm', H: 'Intense' } };
  // axis profile from what was kept, weighted
  const tally = {};
  S.keeps.forEach(k => { const a = S.byId[k.it.aesthetic]; Object.entries(a.axes).forEach(([ax, v]) => { tally[ax] = tally[ax] || {}; tally[ax][v] = (tally[ax][v] || 0) + 1; }); });
  $('#dnaaxes').innerHTML = Object.entries(tally).map(([ax, o], i) => { const v = Object.entries(o).sort((a, b) => b[1] - a[1])[0][0]; return `<span style="animation-delay:${.3 + i * .08}s">${AX[ax][v]}</span>`; }).join('');
  const pal = S.pool.length ? kmeans(S.pool, 6) : [];
  S.palette = pal.map(p => hex(p.c));
  $('#bigpal').innerHTML = pal.map((p, i) => `<i style="background:${hex(p.c)};flex:${p.n};animation-delay:${.2 + i * .08}s"><span>${hex(p.c)}</span></i>`).join('');
  const tot = sc.reduce((s, x) => s + x.v, 0) || 1;
  $('#rank').innerHTML = sc.slice(0, 3).map(x => `<div class="bar"><div><b>${esc(x.a.name)}</b><span>${Math.round(x.v / tot * 100)}%</span></div><u><s style="width:0" data-w="${(x.v / sc[0].v * 100).toFixed(0)}%"></s></u></div>`).join('');
  const left = Math.min(TOTAL - S.hist.length, upcoming());
  $('#swipemore').hidden = left <= 0;
  $('#swipemore').textContent = `Keep swiping (${TOTAL - S.hist.length} left)`;
  // THE RESULT, CLEANED UP:
  // the kept pieces in groups by style, each with its part in the look: your base, your accent, a touch of
  const groups = new Map(); S.keeps.forEach(k => { const id = k.it.aesthetic; groups.set(id, [...(groups.get(id) || []), k]); });
  const ids = sc.filter(x => groups.has(x.a.id)).map(x => x.a.id), main = ids.slice(0, 3), rest = ids.slice(3);
  const ROLE = ['Your base', 'Your accent', 'A touch of'];
  const row = (role, name, ks, i) => `<div class="dgroup g${i}" style="animation-delay:${(.15 + i * .12).toFixed(2)}s"><div class="dghead"><span>${role}</span><b>${esc(name)}</b><em>${ks.length} kept</em></div>`
    + `<div class="dgpics">${ks.slice(0, 16).map(k => `<img src="${esc(k.it.thumb)}" alt="">`).join('')}</div></div>`;
  $('#dnagroups').innerHTML = main.map((id, i) => row(ROLE[i], S.byId[id].name, groups.get(id), i)).join('')
    + (rest.length ? row('Also in the mix', rest.slice(0, 3).map(id => S.byId[id].name).join(', ') + (rest.length > 3 ? ` and ${rest.length - 3} more` : ''), rest.flatMap(id => groups.get(id)), 3) : '');
  $('#dnaline').textContent = `From the ${S.keeps.length} pieces you kept.`;
  await show('dna');
}
function rainbow() {
  const m = $('#mosaic'), els = [...m.children];
  const first = new Map(els.map(e => [e, e.getBoundingClientRect()]));
  els.sort((a, b) => S.keeps[a.dataset.i].key - S.keeps[b.dataset.i].key).forEach(e => m.appendChild(e));
  els.forEach((e, i) => {
    const f = first.get(e), l = e.getBoundingClientRect();
    e.style.animation = 'none';
    e.animate([{ transform: `translate(${f.left - l.left}px,${f.top - l.top}px)` }, { transform: 'none' }], { duration: 1100, delay: i * 6, easing: 'cubic-bezier(.6,0,.2,1)', fill: 'backwards' });
  });
}
$('#resort').addEventListener('click', () => { const m = $('#mosaic'); shuffle([...m.children]).forEach(e => m.appendChild(e)); setTimeout(rainbow, 60); });
$('#again').addEventListener('click', () => location.reload());
$('#swipemore').addEventListener('click', async () => { await show('swipe'); renderDeck(); renderTaste(); });
function profileBody() {
  const body = {
    name: S.name, niche: S.topic || '', topic: S.topic || '', created: new Date().toString(), traits: P, palette: S.palette,
    aesthetics: scores().filter(x => x.seen).map(x => ({ id: x.a.id, name: x.a.name, score: +x.v.toFixed(3), ...x.s })),
    keeps: S.keeps.map(k => ({ pin: k.it.pin, aesthetic: k.it.aesthetic, url: k.it.url, video: k.it.video, video_url: k.it.video_url, color: k.dom, loved: S.hist.some(h => h.it === k.it && h.v === 'love') })),
    trashed: S.hist.filter(h => h.v === 'trash').map(h => ({ pin: h.it.pin, aesthetic: h.it.aesthetic })),
  };
  if (M.ready) {
    body.library = libraryItems();
    body.library_removed = M.cands.filter(c => c.removed).map(c => ({ pin: c.it.pin, aesthetic: c.it.aesthetic }));
  }
  return body;
}
async function saveProfile() {
  const r = await (await fetch('api/profile', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(profileBody()) })).json();
  return r.saved;
}
$('#save').addEventListener('click', async () => { const p = await saveProfile(); $('#saved').textContent = `Saved to ${p}`; toast('Profile saved'); });

// ---------- 5. more like these ----------
// Pinterest hides "more like this" from logged-out users (2026-12-11), so we search deeper in the looks
// the user kept most, then rank every result by its LOOK (tone, colour, texture) against the keeps and trashes.
const FULL_MORE = 300, CAND_X = 1.7, FULL_SEARCHES = 40;   // half videos, half stills
// TEST RUN: the same searches, text filter, ranking and download at 10% of the size.
// The box under the button is on by default; switch it off for the full build.
const TEST_SCALE = .1, SEARCH_TIMEOUT = 60000;
let MORE = FULL_MORE, MAX_SEARCHES = FULL_SEARCHES;
const mmss = ms => { const s = Math.round(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
const M = { cands: [], ready: false, filter: 'all', bycolour: false, keepN: -1 };
const W = { tone: 1, colour: 1, texture: .6 };
const GROUPS = [...Array(9).fill('tone'), ...Array(16).fill('colour'), 'texture'];
const fc = document.createElement('canvas'); fc.width = 24; fc.height = 32;
const fctx = fc.getContext('2d', { willReadFrequently: true });
function feats(img) {
  let d; try { fctx.drawImage(img, 0, 0, 24, 32); d = fctx.getImageData(0, 0, 24, 32).data; } catch (e) { return null; }
  const n = 24 * 32, L = new Float32Array(n), hue = new Array(12).fill(0), lh = new Array(5).fill(0);
  let sl = 0, sl2 = 0, ss = 0, warm = 0, green = 0, dark = 0, bright = 0, chr = 0;
  for (let i = 0; i < n; i++) {
    const r = d[i * 4], g = d[i * 4 + 1], b = d[i * 4 + 2], [h, s, l] = hsl([r, g, b]), c = s * (1 - Math.abs(2 * l - 1));
    L[i] = l; sl += l; sl2 += l * l; ss += s; warm += (r - b) / 255; green += (g - (r + b) / 2) / 255;
    if (l < .18) dark++; if (l > .82) bright++;
    hue[Math.floor(h / 30) % 12] += c; chr += c; lh[Math.min(4, Math.floor(l * 5))]++;
  }
  let edge = 0;
  for (let y = 0; y < 32; y++) for (let x = 0; x < 23; x++) edge += Math.abs(L[y * 24 + x] - L[y * 24 + x + 1]);
  for (let y = 0; y < 31; y++) for (let x = 0; x < 24; x++) edge += Math.abs(L[y * 24 + x] - L[(y + 1) * 24 + x]);
  const mean = sl / n, colourful = Math.min(1, chr / n / .12);   // greys get a flat hue histogram
  return [mean, Math.sqrt(Math.max(0, sl2 / n - mean * mean)), dark / n, bright / n, ...lh.map(v => v / n),
    ss / n, warm / n, green / n, chr / n, ...hue.map(v => chr ? v / chr * colourful : 0), edge / (23 * 32 + 31 * 24)];
}
const featCache = new Map();
function featOf(url) {
  if (featCache.has(url)) return featCache.get(url);
  const p = new Promise(res => { const im = new Image(); im.onload = () => res(feats(im)); im.onerror = () => res(null); im.src = url; });
  featCache.set(url, p); return p;
}
function dist2(a, b) { let s = 0; for (let i = 0; i < a.length; i++) { const d = a[i] - b[i]; s += M.w[i] * d * d; } return s; }
function scoreC(c) {
  const ks = M.K.map(k => ({ d: dist2(c.z, k.z), w: k.w })).sort((a, b) => a.d - b.d).slice(0, 6);
  const pos = ks.reduce((s, x) => s + x.w * Math.exp(-x.d / M.tau), 0) / ks.reduce((s, x) => s + x.w, 0);
  const ts = M.T.map(t => dist2(c.z, t.z)).sort((a, b) => a - b).slice(0, 4);
  const neg = ts.length ? ts.reduce((s, d) => s + Math.exp(-d / M.tau), 0) / ts.length : 0;
  c.pos = pos; c.s = pos - .6 * neg + .25 * (M.share[c.it.aesthetic] || 0);
}
function tileHTML(it) {
  return `<img src="${esc(it.thumb)}" alt="">${it.video ? '<span class="vid">video</span>' : ''}<span class="pct"></span><span class="x" aria-hidden="true">✕</span>`;
}
const pct = c => Math.max(1, Math.min(99, Math.round((c.s - M.minS) / ((M.maxS - M.minS) || 1) * 100)));   // the same score as the order: best found = 99
// the progress bar: a big percentage that counts up smoothly, one short line, and the bar in the colours of your look
const PG = { cur: 0, to: 0, raf: 0 };
function setProg(frac, text, small = '') {
  $('#mprog').hidden = false; PG.to = Math.max(0, Math.min(1, frac));
  if (PG.to < PG.cur - .3) PG.cur = PG.to;               // a new task (the download after the build): start from its own value
  if ($('#mprogt').textContent !== text) $('#mprogt').textContent = text;
  $('#mprogs').textContent = small;
  if (!PG.raf) PG.raf = requestAnimationFrame(function step() {
    PG.cur += (PG.to - PG.cur) * .1; if (Math.abs(PG.to - PG.cur) < .002) PG.cur = PG.to;
    $('#mbar').style.width = (PG.cur * 100).toFixed(2) + '%'; $('#mpct').textContent = Math.round(PG.cur * 100) + '%';
    PG.raf = PG.cur === PG.to ? 0 : requestAnimationFrame(step);
  });
}
function setProgColours(plan) {                            // the light colours of the looks you kept most (a dark look: cream)
  const lum = h => { const n = parseInt(h.slice(1), 16); return (.2126 * (n >> 16) + .7152 * (n >> 8 & 255) + .0722 * (n & 255)) / 255; };
  const cs = plan.flatMap(p => p.a.palette || []).filter(c => /^#[0-9a-f]{6}$/i.test(c) && lum(c) > .3).slice(0, 4);
  $('#mbar').style.background = `linear-gradient(90deg, ${(cs.length > 1 ? cs : ['#cfc6b8', '#f3eee6']).join(', ')})`;
}

// ---------- 4b. your topic ----------
// "if I really like the dark cinematic mood, but the type of content I'm making is like tech and AI content ... I do want
// like a good amount of ... normal dark cinematic shots. I want a bunch of tech and AI dark cinematic shots. So before we
// have them download assets, let's ask for another search term." Before the build the page asks what the videos are about.
// Half of the assets = the looks on their own (as before); half = a look + one thing that shows the topic, one search each
// ("dark cinematic server room"). The picture model then checks that each topic piece really shows the topic.
const TOPIC_SHARE = .5;
// a topic piece must show the topic: its best text score >= TOPIC_MIN (SigLIP 2: on-topic pieces scored 0.07-0.17 in the
// tests of 2026-12-11, a pink room for "computer setup" about 0.04); the ones under it stay out of the topic half
const TOPIC_MIN = .06;
const TOPICS = [
  [/\b(ai|a\.i\.?|artificial intelligence|machine learning|chatgpt|llms?|robots?|robotics|automation|agents?)\b/, ["computer screens in a dark room", "data center", "drone flying", "futuristic interface", "circuit board", "humanoid robot", "person typing on a laptop at night", "self-driving car", "server racks with blue lights", "person wearing a vr headset", "smart city at night", "glowing fiber optics", "hands on a keyboard close up", "futuristic city skyline", "eye close up with reflections", "satellite dish at night", "chip factory clean room", "hologram", "person thinking by a window", "electric car charging", "scientist looking at a screen", "abstract digital particles", "quantum computer", "face scan", "night city traffic", "engineer holding a tablet", "light tunnel", "smart speaker", "open office at night", "phone glowing in the dark"]],
  [/\b(tech|technology|gadgets?|software|saas|computers?|apps?|startups? tech)\b/, ["desk setup with monitors", "server room", "smartphone in hand", "keyboard close up", "virtual reality headset", "microchip", "fiber optic cables", "smart home device", "unboxing a new phone", "laptop in a cafe", "smartwatch on a wrist", "wireless earbuds", "drone in the sky", "3d printer", "tablet and stylus", "charging cable close up", "camera sensor close up", "electric scooter", "satellite in orbit", "solar panels", "person on a video call", "soldering electronics", "motherboard close up", "phone glowing at night", "engineer at a workbench", "wind turbines", "clean room technician", "glass office building", "smart glasses", "tech conference stage"]],
  [/\b(coding|code|programming|programmers?|developers?|engineering|engineers?|cyber ?security|hackers?)\b/, ["code on a screen", "programmer at a desk at night", "multiple monitors", "mechanical keyboard", "terminal screen", "whiteboard diagrams", "hoodie in a dark room", "coffee and laptop", "laptop on a bed at night", "standing desk", "rubber duck on a desk", "server room", "hands typing fast", "team pair programming", "raspberry pi", "network cables", "headphones on a desk", "office at night", "person rubbing tired eyes", "night city from an office window", "glowing keyboard backlight", "open plan tech office", "energy drink on a desk", "blue screen light on a face", "router lights in the dark", "person stretching at a desk", "rainy window and laptop", "hackathon room", "laptop on a train", "cat on a keyboard"]],
  [/\b(business|startups?|entrepreneurs?|entrepreneurship|founders?|ceos?|sales|side hustles?|ecommerce|e-commerce|small business)\b/, ["office at night", "city skyline", "business meeting", "man in a suit", "handshake", "coworking space", "whiteboard planning", "packing orders in boxes", "entrepreneur working late", "laptop on a plane", "conference room", "team brainstorming", "woman in a blazer", "small shop owner", "warehouse shelves", "pitching to investors", "coffee meeting", "glass skyscraper", "office elevator", "signing papers", "phone call on the street", "walking to work with coffee", "rooftop meeting", "home office", "delivery van", "factory floor", "opening a store", "speaker on a stage", "airport lounge", "team celebrating"]],
  [/\b(money|finance|financial|personal finance|investing|investments?|investors?|stocks?|wealth|trading|traders?|budget\w*|saving|savings|passive income)\b/, ["stock market screen", "cash money", "calculator and receipts", "wall street", "piggy bank", "credit card", "trading charts", "gold bars", "counting cash", "leather wallet", "stacked coins", "bank vault", "atm at night", "luxury watch", "tap to pay with a phone", "money in an envelope", "jar of coins", "shopping bags", "house keys in hand", "briefcase of cash", "cash register", "money falling", "business district", "diamond", "bank lobby", "couple planning a budget", "safe", "person paying a bill", "gold coins", "stock exchange floor"]],
  [/\b(crypto|bitcoin|ethereum|blockchain|nfts?|web3)\b/, ["bitcoin coin", "trading charts", "computer screens at night", "hardware wallet", "city lights at night", "mining rig", "phone trading app", "gold coins", "graphics cards", "server racks", "neon city street", "coins falling", "person watching charts at night", "supercar at night", "gold vault", "hoodie in a dark room", "data center", "laptop in a dark room", "world map of lights", "chain links close up", "futuristic city", "trader celebrating", "stressed trader", "cooling fans close up", "usb key close up", "abstract digital network", "silver coins", "phone in hand at night", "desk with three monitors", "cyberpunk alley"]],
  [/\b(fitness|gym|workouts?|bodybuilding|lifting|weightlifting|running|runners?|athletes?|crossfit|pilates)\b/, ["gym workout", "running at sunrise", "boxing training", "dumbbells", "stretching", "protein shake", "pull ups", "locker room", "deadlift", "squat rack", "jump rope", "battle ropes", "treadmill", "sprinting on a track", "kettlebell", "chalk on hands", "sweat close up", "cycling", "swimming laps", "push ups", "resistance bands", "gym mirror", "rowing machine", "running up stairs", "running shoes", "home workout", "personal trainer coaching", "hiking uphill", "plank", "sunset run on the beach"]],
  [/\b(health|healthy|wellness|wellbeing|nutrition|diet|longevity|biohacking)\b/, ["healthy breakfast", "glass of water", "yoga", "fresh vegetables", "sleeping in bed", "morning walk", "supplements", "cold plunge", "smoothie", "salad bowl", "herbal tea", "sauna", "massage", "walking barefoot on grass", "fresh juice", "morning stretching", "pilates", "lemon water", "cooking a healthy meal", "oatmeal with berries", "deep breathing outdoors", "fruit bowl", "avocado toast", "sleep mask", "green tea", "sunlight in a bedroom", "swimming in the sea", "meal prep containers", "hiking trail", "bike ride"]],
  [/\b(food|cooking|cook|recipes?|chefs?|baking|bakers?|restaurants?|foodie|meal prep)\b/, ["cooking in a kitchen", "chef plating food", "fresh bread", "farmers market", "coffee being poured", "pasta", "restaurant table", "spices", "pizza oven", "sushi", "steak on a grill", "pouring wine", "chocolate dessert", "street food", "kneading dough", "chopping vegetables", "burger", "cheese board", "ramen", "tacos", "baking cookies", "olive oil pouring", "fresh herbs", "dinner party", "food truck", "ice cream", "breakfast in bed", "wok with flames", "pastries", "ripe tomatoes"]],
  [/\b(coffee|cafe|cafes|barista)\b/, ["coffee being poured", "latte art", "coffee beans", "cafe window", "espresso machine", "barista", "coffee and a book", "morning coffee", "pour over coffee", "french press", "iced coffee", "cappuccino", "cozy coffee shop interior", "roasting coffee beans", "croissant and coffee", "coffee cup in hands", "coffee grinder", "moka pot", "coffee plantation", "steam from a cup", "cafe terrace", "laptop in a cafe", "milk frothing", "takeaway cup in the street", "coffee in bed", "cold brew", "espresso shot", "barista tamping", "friends at a cafe", "rainy day cafe"]],
  [/\b(travel\w*|adventures?|vacations?|backpacking|tourism|digital nomads?|nomad)\b/, ["airplane window", "mountain road", "old european street", "beach with palm trees", "suitcase packing", "train window", "hotel room", "passport and map", "hiking trail", "road trip", "hot air balloons", "tropical island", "snowy mountains", "desert dunes", "backpacker", "night market", "ferry at sea", "airport at night", "old town alley", "waterfall", "camper van", "sunset beach", "ancient temple", "cable car", "cliffside village", "rice terraces", "scuba diving", "northern lights", "canal with boats", "bicycle in an old town"]],
  [/\b(fashion|outfits?|clothing|clothes|streetwear|style|stylists?)\b/, ["street style outfit", "clothing rack", "sneakers", "fashion runway", "getting dressed in a mirror", "handbag", "tailor sewing", "jewelry", "model posing in the street", "fabric close up", "vintage store", "fitting room", "sunglasses", "leather jacket", "silk dress", "denim jeans", "tailored suit", "walk in closet", "sewing machine", "wide brim hat", "trench coat", "boutique window", "folded knitwear", "fabric rolls", "high heels", "shopping street", "fashion photoshoot", "linen shirt", "boots on cobblestones", "cashmere sweater"]],
  [/\b(beauty|makeup|skincare|skin care|hair|nails?|cosmetics)\b/, ["skincare products", "makeup brushes", "getting ready in a mirror", "perfume bottle", "lipstick", "hair salon", "nail polish", "spa treatment", "sheet face mask", "serum dropper", "bath with petals", "curling hair", "vanity table", "facial roller", "blow dryer", "manicure", "bathroom shelf", "glowing skin close up", "foundation swatches", "eyeshadow palette", "hair braiding", "cotton pads", "body oil", "shower steam", "robe and towel", "mirror with lights", "lip gloss", "barber shop", "eyelashes close up", "cream texture"]],
  [/\b(productivity|study|studying|students?|school|college|university|exams?)\b/, ["desk setup", "notebook and pen", "library study", "laptop and coffee", "planner", "alarm clock", "students in a lecture hall", "sticky notes", "clean minimal desk", "hourglass", "person focused at a laptop", "sunrise from a window", "organized drawer", "kitchen timer", "phone face down on a desk", "study group", "highlighters", "desk lamp at night", "wall clock", "walk in the park", "commute on a train", "noise cancelling headphones", "desk plant", "books and laptop", "early morning run", "tidy bookshelf", "hands writing with a pencil", "focused woman in a library", "cafe study session", "glass of water on a desk"]],
  [/\b(self[- ]?improvement|mindset|motivation\w*|discipline|personal growth|success|habits?|confidence|glow ?up)\b/, ["running at sunrise", "journal writing", "mountain summit", "man in a gym", "person reading a book", "cold shower", "alarm clock", "city view from above", "meditation at sunrise", "running up stairs", "boxing bag", "cold plunge", "reading by a lamp at night", "person on a cliff edge", "sunset silhouette", "walking in the rain", "chess pieces", "empty road ahead", "rock climbing", "early morning gym", "person looking at a city skyline", "yoga at home", "looking in a mirror", "running alone at night", "lifting weights", "hiking up a trail", "empty city at dawn", "ocean waves crashing", "lighthouse", "person on a rooftop"]],
  [/\b(real estate|realtors?|houses?|homes?|property|properties|mortgages?|airbnb)\b/, ["modern house", "house keys", "luxury living room", "apartment balcony", "construction site", "city skyline", "signing a contract", "pool at a villa", "modern kitchen", "bedroom with a view", "aerial view of houses", "suburban street", "front door", "moving boxes", "realtor showing a house", "beach house", "cabin in the woods", "small house model", "renovation", "luxury bathroom", "backyard", "staircase", "apartment building", "sunlight through a window", "penthouse at night", "driveway", "dining room", "couple in an empty room", "townhouses", "lake house"]],
  [/\b(cars?|automotive|driving|racing|f1|formula 1|motorsport|motorcycles?|bikes?)\b/, ["sports car", "car interior at night", "race track", "highway at night", "classic car", "motorcycle", "garage workshop", "car engine", "headlights at night", "drifting with tire smoke", "hands on a steering wheel", "car wash", "mountain road drive", "parking garage", "supercar close up", "vintage dashboard", "electric car charging", "car keys", "racing helmet", "pit stop", "car show", "desert road", "rain on a windshield", "speedometer", "off road truck", "tunnel driving", "convertible on a coast road", "car detailing", "rally car", "city traffic at night"]],
  [/\b(music|musicians?|producers?|singers?|rap|rappers?|hip hop|djs?|bands?|songs?)\b/, ["recording studio", "microphone", "concert crowd", "vinyl records", "guitar", "piano keys", "headphones", "dj turntables", "mixing desk", "singer in a vocal booth", "drum kit", "bass guitar", "violin", "festival lights", "backstage", "record player", "synthesizer", "crowd with hands up", "acoustic guitar by a campfire", "producer at a laptop", "cassette tape", "saxophone", "orchestra", "street musician", "tour bus", "stage lights", "piano in a dark room", "studio monitors", "band rehearsal", "speaker close up"]],
  [/\b(gaming|games?|gamers?|esports|streamers?|twitch)\b/, ["gaming setup", "game controller", "neon gaming room", "arcade", "headset", "keyboard with rgb lights", "retro console", "stream setup", "esports arena", "pc build", "gaming chair", "vr gaming", "handheld console", "friends playing video games", "gaming monitor", "gaming mouse close up", "gaming cafe", "lan party", "face lit by a screen", "energy drinks", "collectible figures", "retro tv", "tournament crowd", "graphics card", "rgb pc fans", "bedroom gaming setup", "board game night", "pinball machine", "focused gamer", "cosplay"]],
  [/\b(film|films|movies?|cinema|filmmaking|filmmakers?|photography|photographers?|videography|cameras?)\b/, ["camera gear", "film set", "photographer at work", "film camera", "movie theatre", "editing on a computer", "camera lens close up", "darkroom", "film reel", "projector beam", "director chair", "behind the scenes crew", "camera on a slider", "gimbal shot", "lighting setup", "boom microphone", "actor on set", "film strip", "cinema seats", "color grading suite", "drone camera", "vintage camera", "super 8 camera", "green screen studio", "dolly track", "camera viewfinder", "outdoor film crew", "popcorn in a cinema", "cinematographer", "night shoot"]],
  [/\b(marketing|social media|branding|advertising|content creat\w*|creators?|influencers?|ugc|youtube|tiktok|instagram)\b/, ["creator filming with a phone", "ring light", "podcast microphone", "social media feed on a phone", "camera on a tripod", "billboards", "video editing", "notification on a phone", "phone on a gimbal", "content creator desk", "product flat lay", "team meeting", "creator vlogging in the street", "studio backdrop", "product photography", "branded packaging", "influencer unboxing", "shopping bags", "storefront", "camera and laptop", "photo shoot", "livestream setup", "mood board on a wall", "agency office", "filming food with a phone", "light box", "people scrolling phones", "crowd in a city square", "focus group", "creative studio"]],
  [/\b(podcasts?|interviews?)\b/, ["podcast microphone", "two people talking at a table", "recording studio", "headphones", "audio waveform", "studio lights", "coffee on a desk", "city at night", "podcast studio set", "two microphones", "host laughing", "video podcast cameras", "soundproof foam", "audio mixer", "listening with earbuds", "walking with headphones", "listening in the car", "guest walking in", "studio with plants", "cozy studio couch", "mouth speaking close up", "live audience", "recording on a phone", "vintage radio", "radio studio", "two coffee mugs", "microphone arm", "street interview", "camera operator", "dark studio with a lamp"]],
  [/\b(sports?|basketball|football|soccer|tennis|golf|baseball|hockey|boxing|mma|ufc)\b/, ["basketball court", "stadium lights", "soccer ball on grass", "boxing ring", "tennis court", "locker room", "crowd cheering", "golf course", "running track", "swimming pool lanes", "baseball field", "beach volleyball", "skateboarding", "cycling race", "marathon runners", "goal net", "athlete tying shoes", "ice hockey", "skiing", "climbing wall", "trophy", "coach on the sideline", "team huddle", "slow motion jump", "fans with flags", "training cones", "sprinter at the start", "ball in slow motion", "rowing team", "surfer on a wave"]],
  [/\b(nature|outdoors|hiking|camping|wildlife|mountains?|ocean)\b/, ["forest path", "mountain lake", "ocean waves", "camping tent", "waterfall", "wildflowers", "deer in a field", "misty valley", "sunrise over mountains", "autumn leaves", "snowy forest", "desert canyon", "river stream", "starry night sky", "sea cliffs", "moss close up", "rain on leaves", "lavender field", "eagle flying", "fox in the snow", "sunflowers", "glacier", "bamboo forest", "campfire at night", "lake reflection", "hiking boots on a trail", "storm clouds", "cherry blossoms", "butterfly", "volcano"]],
  [/\b(dating|relationships?|couples?|love|marriage|weddings?|breakups?)\b/, ["couple holding hands", "dinner date", "wedding", "love letter", "couple on a beach", "person alone by a window", "flowers", "two coffee cups", "first date at a cafe", "couple laughing", "slow dance", "kiss on the forehead", "couple in the rain", "picnic for two", "sunset walk", "cooking together", "red roses", "engagement ring", "heartbreak alone in bed", "couple on a road trip", "city date at night", "dancing in the kitchen", "cinema date", "ferris wheel", "couple laughing in bed", "love locks on a bridge", "wine for two", "hug at an airport", "proposal", "couple on a bench"]],
  [/\b(parenting|family|families|kids|children|moms?|dads?|motherhood|fatherhood|babies|baby|toddlers?)\b/, ["mother and child", "family dinner", "baby feet", "kids playing outside", "father and son", "family photos", "toys on the floor", "bedtime story", "newborn sleeping", "pregnant belly", "dad with kid on shoulders", "kids drawing", "swings in a park", "baby's first steps", "family walk", "packing lunch boxes", "bath time", "birthday party", "family on a couch", "grandparents with grandkids", "baking with kids", "kids at the beach", "kids in a car seat", "holding a baby's hand", "crayons", "playground", "family road trip", "nursery room", "school morning rush", "kids laughing"]],
  [/\b(spiritual\w*|manifest\w*|law of attraction|meditation|mindfulness|astrology|tarot|energy|crystals?)\b/, ["meditation", "candles", "crystals", "moon phases", "journal writing", "tarot cards", "sunrise", "incense smoke", "sage smoke", "ocean at dawn", "yoga at sunset", "singing bowl", "full moon", "altar with flowers", "prayer beads", "lotus flower", "eyes closed in the sun", "feathers", "starry sky", "temple", "sunlight through trees", "hands on heart", "ritual bath", "mountain top at dawn", "rose petals", "crystal ball", "palo santo", "water reflection", "dreamcatcher", "woman in a field of flowers"]],
  [/\b(architecture|architects?|interiors?|interior design|design|designers?|decor|home decor)\b/, ["architecture", "interior design", "modern building", "staircase", "blueprints", "cozy reading nook", "concrete building", "arched hallway", "brutalist building", "glass facade", "minimalist interior", "courtyard", "skyscrapers from below", "modern villa", "japanese house", "light through a window", "gothic cathedral", "bridge", "museum interior", "tiled floor", "stone columns", "city rooftops", "library interior", "loft apartment", "curved building", "geometric facade", "designer kitchen", "marble bathroom", "dome ceiling", "architect model"]],
  [/\b(art|artists?|painting|painters?|drawing|illustration|sculpture|crafts?|diy)\b/, ["painting on a canvas", "art gallery", "artist studio", "sketchbook drawing", "paint brushes", "sculpture", "pottery wheel", "hands making something", "oil paint close up", "watercolor painting", "museum visitors", "gallery wall", "charcoal drawing", "clay sculpting", "printmaking", "artist in an apron", "paint splatter", "easel by a window", "ceramics on a shelf", "art supplies", "paint-stained hands", "embroidery", "glassblowing", "woodcarving", "art class", "spray painting", "framing a painting", "paint tubes", "mixing paint on a palette", "abstract painting"]],
  [/\b(books?|reading|readers?|writing|writers?|authors?|poetry|poets?|journaling)\b/, ["person reading a book", "typewriter", "library shelves", "fountain pen writing", "stack of books", "cozy reading nook", "old books", "journal and coffee", "bookstore", "reading in bed", "reading in the park", "book and tea by a window", "writer at a desk", "library ladder", "reading on a train", "book club", "open book with flowers", "candle and a book", "antique library", "bookshelf wall", "reading under a blanket", "rainy day reading", "hands holding a book", "reading on a beach", "old leather books", "desk lamp at night", "cafe with books", "writer's cabin", "person writing in a notebook", "quiet reading room"]],
  [/\b(luxury|lifestyle|rich|millionaires?|billionaires?|old money)\b/, ["luxury watch", "yacht", "private jet", "penthouse view", "sports car", "champagne", "designer handbag", "villa pool", "five star hotel lobby", "infinity pool", "luxury shopping street", "diamond ring", "fine dining", "first class cabin", "supercar garage", "marble bathroom", "wine cellar", "luxury spa", "rooftop bar", "golf club", "horse riding", "cigar and whiskey", "chandelier", "beach club", "helicopter", "mansion", "caviar", "hotel suite", "private island", "tailored suit"]],
  [/\b(philosoph\w*|stoic\w*|wisdom|thinkers?|ethics|existential\w*)\b/, ["ancient greek statue", "old books", "candle lit desk", "person walking alone", "chess board", "marble sculpture", "hourglass", "misty mountains", "old library", "person deep in thought", "ocean horizon", "ancient ruins", "starry sky", "quill and ink", "skull on a desk", "forest walk", "monk", "fog over a city", "rain on a window", "sunset alone", "roman columns", "person on a mountain top", "old clock", "stone steps", "labyrinth", "empty bench", "lighthouse", "fireplace", "temple at dawn", "statue in the rain"]],
  [/\b(psycholog\w*|mental health|therapy|therapists?|anxiety|depression|brain|neuroscience|trauma)\b/, ["person by a rainy window", "brain model", "empty room", "therapy couch", "person journaling", "walk in nature", "person crying", "lonely city at night", "anxious hands", "crowded street blur", "awake in bed at night", "mirror reflection", "support group", "hug", "head in hands", "sunrise", "calm lake", "deep breathing", "overthinking at a desk", "alone in a hoodie", "foggy road", "scrolling a phone at night", "therapist office", "smiling friends", "maze", "shadow on a wall", "puzzle pieces", "sitting on the floor", "light from an open window", "hand reaching out"]],
  [/\b(history|historical|historians?|ancient|war|wars|empires?|medieval|rome|roman|greece|greek)\b/, ["ancient ruins", "old map", "museum hall", "castle", "old photographs", "marble statue", "old manuscripts", "battlefield", "roman colosseum", "pyramids", "medieval armor", "old sword", "gothic cathedral", "tall ship", "black and white city street", "ancient coins", "fortress walls", "old town square", "knight on a horse", "pharaoh mask", "cobblestone street", "antique globe", "war memorial", "jungle temple ruins", "oil lamp", "horse and carriage", "viking ship", "ancient pottery", "great wall", "castle at night"]],
  [/\b(science|scientists?|physics|chemistry|biology|research|experiments?)\b/, ["laboratory", "microscope", "test tubes", "scientist at work", "dna model", "chalkboard equations", "cells under a microscope", "lab glassware", "petri dish", "chemical reaction", "telescope", "particle accelerator", "pipette close up", "safety goggles", "crystals under light", "bunsen burner flame", "magnifying glass", "plant growing timelapse", "brain scan", "electric sparks", "iron filings and magnet", "liquid nitrogen", "field research", "solar eclipse", "beakers with colored liquid", "clean room", "radio telescope array", "fossils", "lightning storm", "scientist in a lab coat"]],
  [/\b(space|astronomy|universe|cosmos|planets?|nasa|stars|galaxy|galaxies)\b/, ["night sky stars", "telescope", "planet earth from space", "rocket launch", "galaxy", "astronaut", "moon surface", "observatory", "milky way over mountains", "nebula", "mars landscape", "space station", "satellite in orbit", "aurora", "saturn rings", "comet", "astronaut helmet reflection", "launch pad", "mission control", "meteor shower", "eclipse", "sun flare", "spacesuit", "desert at night with stars", "black hole", "planetarium", "crescent moon", "star trails", "rocket in the sky", "crater"]],
  [/\b(faith|religion|religious|christian\w*|god|jesus|church|bible|prayer|catholic|muslim|islam)\b/, ["church interior", "candles", "praying hands", "old bible", "stained glass window", "sunlight through clouds", "cross on a hill", "choir", "rosary", "chapel in the mountains", "open hands to the sky", "baptism in water", "worship with raised hands", "cathedral ceiling", "church bells", "dove", "sunrise over a field", "person kneeling", "mosque", "temple", "candle in the dark", "family praying at a table", "monastery", "light rays in a church", "wedding in a church", "old church door", "lantern", "church pews", "olive tree", "starry night over a church"]],
  [/\b(pets?|dogs?|cats?|animals?|puppy|puppies|kittens?|vets?)\b/, ["dog", "cat", "puppy", "pet and owner", "dog on a walk", "cat by a window", "horse", "birds flying", "kitten playing", "dog at the beach", "dog running in a field", "cat sleeping in the sun", "golden retriever", "dog in a car window", "bunny", "parrot", "fish tank", "dog in the snow", "cat on a bed", "puppy eyes close up", "dog with a ball", "horse in a field", "guinea pig", "dog in a cafe", "cat stretching", "paw close up", "pet grooming", "hamster", "dog park", "cat in a box"]],
  [/\b(education|teaching|teachers?|lessons?|learning|tutors?|courses?)\b/, ["classroom", "chalkboard", "books on a desk", "student writing", "online class on a laptop", "library", "graduation caps", "teacher at a whiteboard", "school hallway", "backpack", "university campus", "lecture hall", "kids raising hands", "pencils", "globe", "science class", "studying at night", "teacher reading to kids", "college dorm", "graduation ceremony", "microscope in class", "art class", "exam room", "school lockers", "laptop with headphones", "tutor with a student", "school garden", "student on a bike", "campus lawn", "school library"]],
  [/\b(medicine|medical|doctors?|nurses?|hospital|healthcare|dentists?|dental)\b/, ["hospital hallway", "doctor", "stethoscope", "medical lab", "pills and medicine", "surgery room", "x-ray", "heart monitor", "nurse", "ambulance at night", "hospital bed", "blood test", "syringe", "scrubs", "operating lights", "mri scanner", "pharmacy shelves", "wheelchair", "doctor with a tablet", "hand washing", "face mask", "dentist chair", "physiotherapy", "baby in an incubator", "microscope slide", "emergency room", "iv drip", "medical team", "hospital window", "recovery walk"]],
  [/\b(law|lawyers?|legal|justice|crime|true crime|police|detectives?)\b/, ["courtroom", "police lights", "detective board", "handcuffs", "old case files", "dark alley at night", "gavel", "newspaper headlines", "flashlight in the dark", "fingerprint", "prison bars", "interrogation room", "lawyer in a suit", "courthouse steps", "scales of justice", "magnifying glass", "security camera", "police car", "rain at night", "evidence bag", "abandoned house", "shadow in a doorway", "typewriter", "jury box", "old phone", "car headlights in fog", "law library", "locked door", "footprints in mud", "cigarette smoke"]],
  [/\b(politics|political|politicians?|news|journalism|journalists?|government|elections?)\b/, ["city hall", "press conference", "newspaper", "flags", "crowd at a rally", "voting booth", "microphones on a podium", "capitol building", "parliament", "protest crowd", "leaders shaking hands", "ballot box", "debate stage", "motorcade", "government building columns", "people queuing to vote", "world map", "diplomats meeting", "crowd with candles", "town hall meeting", "news studio", "cameras at an event", "street march", "courthouse", "police line", "national monument", "conference table with flags", "reporter with a camera", "speech from a balcony", "embassy"]],
  [/\b(comedy|funny|humou?r|memes?|comedians?|pranks?)\b/, ["people laughing", "friends having fun", "stand up comedy stage", "party with friends", "funny dog", "road trip with friends", "popcorn", "karaoke", "microphone under a spotlight", "audience laughing", "friends laughing at dinner", "pillow fight", "water balloon fight", "funny cat", "goofy faces", "clown", "theatre curtains", "friends on a couch", "cake in the face", "dancing badly", "carnival", "bumper cars", "game night", "friends in a photo booth", "slipping on ice", "baby laughing", "bowling with friends", "comedy club", "improv theatre", "silly costumes"]],
  [/\b(dance|dancers?|dancing|ballet)\b/, ["dance studio", "ballet shoes", "dancers on a stage", "dancing in the street", "mirror in a studio", "club lights", "feet dancing", "theatre stage", "ballerina en pointe", "hip hop dancers", "salsa couple", "tango", "contemporary dance", "dance rehearsal", "spinning dress", "breakdancing", "dancing in the rain", "ballroom", "dancer stretching", "silhouette dancing", "festival dancing", "tap shoes", "dance battle", "dancer jumping", "hands in motion", "backstage dancers", "dancing at a wedding", "dance class", "street dance crew", "skirt in slow motion"]],
  [/\b(garden\w*|plants?|houseplants?|farming|farmers?|agriculture)\b/, ["garden", "houseplants", "hands in soil", "greenhouse", "flowers in bloom", "vegetable garden", "watering can", "farm field", "seedlings", "harvest basket", "tractor", "orchard", "beehive", "compost", "potting plants", "herb garden", "sunflower field", "tomato plants", "garden shed", "raised beds", "monstera leaf", "succulents", "lavender", "rain on plants", "chickens", "wheat field", "flower market", "pruning shears", "garden path", "fruit picking"]],
  [/\b(construction|trades?|plumb\w*|electricians?|carpent\w*|woodwork\w*|builders?)\b/, ["construction site", "woodworking", "tools on a workbench", "building frame", "hard hat", "power tools", "blueprints", "sawdust", "welding sparks", "crane", "concrete pour", "excavator", "scaffolding", "bricklaying", "measuring tape", "electrician wiring", "plumber with pipes", "roofing", "carpenter hands", "drill close up", "steel beams", "safety vest", "workers at sunrise", "toolbox", "sanding wood", "tiling a floor", "painting a wall", "skyscraper under construction", "workshop at night", "hammer and nails"]],
  [/\b(aviation|pilots?|planes?|airplanes?|flying|airlines?)\b/, ["airplane window", "cockpit", "airport terminal", "plane taking off", "clouds from above", "runway lights", "private jet", "pilot", "plane landing at sunset", "jet engine close up", "flight attendant", "boarding gate", "hangar", "small propeller plane", "helicopter", "airplane wing view", "air traffic control tower", "departure lounge", "luggage carousel", "contrails in the sky", "fighter jet", "hot air balloon", "seaplane", "night flight cabin", "pilot hands on the controls", "airplane at the gate", "aerial view of a city", "plane over the ocean", "vintage plane", "airport at night"]],
  [/\b(sailing|boats?|yachts?|fishing|surfing|surfers?|diving)\b/, ["ocean waves", "sailboat", "surfing", "fishing boat", "underwater", "harbor", "beach at sunrise", "yacht", "sails in the wind", "kayaking", "fishing rod at dawn", "lighthouse", "dock at sunset", "scuba diver", "sea turtle", "whale", "catamaran", "coiled rope on a deck", "boat wake", "marina at night", "paddle board", "surfboard on a beach", "stormy sea", "fish market", "coral reef", "sailor at the helm", "anchor", "cliff diving", "dolphins", "island from a boat"]],
  [/\b(weddings?|brides?|events?|party|parties|planners?)\b/, ["wedding", "flower arrangement", "party with friends", "table setting", "champagne toast", "string lights", "dancing", "cake", "bride getting ready", "wedding dress", "exchanging rings", "first dance", "confetti", "bouquet", "wedding venue", "candles on tables", "dj at a party", "guests laughing", "sparklers", "balloons", "rooftop party", "garden party", "outdoor ceremony", "veil in the wind", "wedding car", "cocktail bar", "fireworks", "birthday candles", "dinner party table", "groom in a suit"]],
];
function topicSubjects(text) {
  const t = String(text || '').toLowerCase(), hits = [], out = [];
  for (const [re, subs] of TOPICS) { const m = t.match(re); if (m) hits.push([m.index, subs]); }
  hits.sort((a, b) => a[0] - b[0]);
  for (let k = 0; k < 30 && out.length < 30; k++) for (const [, subs] of hits) if (subs[k] && !out.includes(subs[k]) && out.length < 30) out.push(subs[k]);
  if (!out.length) {  // a topic not in the list: its own words, 3 ways each ("pottery", "pottery aesthetic", "pottery close up")
    const ws = t.split(/,|\/|&|\+|\band\b|\bor\b/).map(x => x.replace(/[^\w' -]/g, ' ').replace(/\s+/g, ' ').trim()).filter(x => x.length > 1).slice(0, 3);
    for (const v of ['', ' aesthetic', ' close up', ' at night', ' cinematic', ' detail', ' lifestyle', ' outdoors', ' people', ' hands']) for (const w of ws) if (out.length < 30) out.push(w + v);
  }
  return out;
}
const lookWord = a => a.name.toLowerCase().replace(/&/g, 'and').replace(/\s+/g, ' ');
function buildPlan() {
  const top = scores().filter(x => x.s.keep + x.s.love > 0).slice(0, 4), tot = top.reduce((s, x) => s + x.v, 0) || 1;
  return top.map(x => ({ a: x.a, share: x.v / tot }));
}
// Every subject x every style you kept (up to 6), in a sweep so that the first searches already cover every style and every
// subject. Order: round r pairs subject i with style (i + r); the budget takes the first ones.
const TOPIC_LOOKS = 6;
function topicLooks() {
  const top = scores().filter(x => x.s.keep + x.s.love > 0).slice(0, TOPIC_LOOKS), tot = top.reduce((s, x) => s + x.v, 0) || 1;
  return top.map(x => ({ a: x.a, share: x.v / tot }));
}
function topicPairs(looks, subs) {
  const out = [], nL = looks.length, nS = subs.length;
  for (let k = 0; k < nL * nS; k++) {
    const si = k % nS, li = (Math.floor(k / nS) + si) % nL, p = looks[li];
    out.push({ p, s: subs[si], q: `${lookWord(p.a)} ${subs[si]}` });
  }
  return out;
}
function topicPreview() {
  $('#tgo').textContent = $('#topicin').value.trim() ? 'Find my assets' : 'Find my assets (only my look)';
}
function openTopic() {
  if (S.keeps.length < 5) return toast('Keep at least 5 pieces first');
  $('#topicin').value = S.topic ?? ''; topicPreview();
  show('topic'); setTimeout(() => $('#topicin').focus(), 520);
}
$('#topicin').addEventListener('input', topicPreview);
$('#topicin').addEventListener('keydown', e => { if (e.key === 'Enter') $('#tgo').click(); });
$('#tsugs').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; $('#topicin').value = b.dataset.t; topicPreview(); $('#topicin').focus(); });
$('#tgo').addEventListener('click', () => { S.topic = $('#topicin').value.trim(); moreLikeThese(); });
$('#tskip').addEventListener('click', () => { S.topic = ''; moreLikeThese(); });
$('#tback').addEventListener('click', () => show('dna'));

async function moreLikeThese() {
  const sc = $('#testrun')?.checked ? TEST_SCALE : 1, topic = S.topic || '';
  if (M.ready && M.keepN === S.keeps.length && M.sc === sc && M.topic === topic) return show('morescr');
  if (S.keeps.length < 5) return toast('Keep at least 5 pieces first');
  MORE = Math.round(FULL_MORE * sc); MAX_SEARCHES = Math.max(4, Math.round(FULL_SEARCHES * sc));
  Object.assign(M, { cands: [], ready: false, filter: 'all', bycolour: false, keepN: S.keeps.length, sc, topic, t0: Date.now(), searches: 0, slow: [], dry: new Set(), ok: new Set() });
  $('#mgrid').innerHTML = ''; $('#mgrid').className = 'mgrid'; $('#mactions').hidden = true; $('#mhint').hidden = true;
  $('#mfilter').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x.dataset.f === 'all'));
  $('#mtopicf').hidden = !topic;
  $('#mtitle').innerHTML = (sc < 1 ? 'Test run (10%). ' : '') + 'Building your assets: <b id="mcount">0</b> pieces';
  const lookPart = topic ? 1 - TOPIC_SHARE : 1;
  const plan = buildPlan().map(p => ({ ...p, want: Math.ceil(MORE * CAND_X * lookPart * p.share / 2), got: 0, got_v: 0, got_s: 0 }));
  M.share = Object.fromEntries(plan.map(p => [p.a.id, p.share]));
  const subs = topic ? topicSubjects(topic) : [], tlooks = topicLooks(), pairs = topicPairs(tlooks, subs);
  const TP = { want: Math.ceil(MORE * CAND_X * TOPIC_SHARE / 2), got: 0, got_v: 0, got_s: 0 };   // the topic pieces (half of the build)
  M.subs = subs; M.texts = topic ? [...subs.map(x => `a photo of ${x}`), `a photo about ${topic}`] : [];
  if (S.picked) setProgColours(plan);
  $('#msub').textContent = topic ? `Half in the ${plan.length} looks you kept the most, half in those looks + “${topic}”.`
    : `Deeper searches in the ${plan.length} looks you kept the most, shared by how much you kept of each.`;
  $('#mchips').innerHTML = plan.map(p => `<span class="chip" id="m-${p.a.id}"><i>${p.a.palette.map(c => `<s style="background:${c}"></s>`).join('')}</i>${esc(p.a.name)} <em>${Math.round(p.share * lookPart * 100)}% · <b>0</b></em></span>`).join('')
    + (topic ? `<span class="chip tchip" id="m-topic"><i><s></s></i>Your look + ${esc(topic)} <em>${Math.round(TOPIC_SHARE * 100)}% · <b>0</b></em></span>` : '');
  await show('morescr');
  const seen = new Set(S.deck.map(it => it.thumb)), sigs = new Set(S.deck.map(it => it.sig).filter(Boolean));
  const lookJobs = [], topicJobs = [];
  for (const page of [1, 2, 3]) for (let qi = 0; qi < 12; qi++) for (const p of plan) if (qi < p.a.phrases.length) for (const scope of ['videos', 'pins'])
    lookJobs.push({ p, pool: p, k: p.a.id + '|' + qi, phrase: p.a.phrases[qi], qi, page, scope });
  // THE FULL BUILD searches EVERY subject: one still
  // search for each subject in one of the kept styles ("moody dark data center"), and a video search for every second subject with
  // the subject alone ("data center aesthetic": a style + subject video search often finds nothing); the look ranking then keeps
  // the videos that are in the look. Order: two still searches, then a video search, so the first searches are already varied.
  const tPairs = pairs.slice(0, subs.length);
  tPairs.forEach((tp, i) => {
    topicJobs.push({ p: tp.p, pool: TP, k: 'T|' + tp.q, phrase: tp.q, q: tp.q, subj: tp.s, page: 1, scope: 'pins', topic: true });
    if (i % 2 === 1) { const v = tPairs[i - 1], q = `${v.s} aesthetic`; topicJobs.push({ p: v.p, pool: TP, k: 'TV|' + q, phrase: q, q, subj: v.s, page: 1, scope: 'videos', topic: true }); }
  });
  const nT = topic ? (sc < 1 ? Math.round(MAX_SEARCHES * TOPIC_SHARE) : topicJobs.length) : 0;
  M.budget = { look: topic ? Math.round(MAX_SEARCHES * (1 - TOPIC_SHARE)) : MAX_SEARCHES, topic: nT }; M.used = { look: 0, topic: 0 };
  let lj = lookJobs, tj = topicJobs;
  if (sc < 1) {
    const st = Math.round(1 / sc);
    lj = lookJobs.slice(0, M.budget.look * st).filter((j, k) => k % st === Math.floor(k / st) % 2);
    //: 4 subjects, each in another kept style
    tj = topic ? topicJobs.filter(j => j.page === 1 && j.scope === 'pins').slice(0, 4) : [];
    M.budget = { look: lj.length, topic: tj.length }; MAX_SEARCHES = lj.length + tj.length;
  }
  const jobs = [];   // the topic searches and the look searches in turn, so both halves fill from the start
  for (let i = 0; i < Math.max(lj.length, tj.length); i++) { if (tj[i]) jobs.push(tj[i]); if (lj[i]) jobs.push(lj[i]); }
  const goal = sc < 1 || topic ? 1e9 : Math.ceil(MORE * CAND_X);   // the test run and a topic build: every planned search
  let searches = 0;
  // the progress:
  // the searches fill 86 % of the bar (a search in flight counts half), the picture check and the ranking the rest
  let inflight = 0;
  const planned = Math.max(1, Math.min(jobs.length, M.budget.look + M.budget.topic));
  const tick = () => setProg(.86 * Math.min(1, Math.max(M.cands.length / goal, (searches - inflight / 2) / planned)),
    'Finding pieces in your look', `${M.cands.length} found · ${mmss(Date.now() - M.t0)}`);
  tick(); clearInterval(M.clock); M.clock = setInterval(tick, 1000);
  // 3 jobs at a time: the server still runs one Pinterest search at a time, but the text check of one page
  // runs while the next search waits (2026-12-11: one at a time took 4-7 minutes with the text filter)
  let next = 0;
  async function worker() {
    while (next < jobs.length) {
      const j = jobs[next++], kind = j.topic ? 'topic' : 'look', jk = j.k + '|' + j.scope;
      if (M.cands.length >= goal || M.blocked) return;
      const gk = j.scope === 'videos' ? 'got_v' : 'got_s';
      // the test run makes every search it planned (4 topic subjects); the full build stops a pool when it has enough
      const skip = () => (sc === 1 && !j.topic && j.pool[gk] >= j.pool.want) || M.dry.has(jk) || M.used[kind] >= M.budget[kind];
      if (skip()) continue;
      // page n needs page n-1 (its bookmark); when page n-1 is still in flight, wait for it here
      for (let w = 0; sc === 1 && j.page > 1 && !M.ok.has(jk + '|' + (j.page - 1)) && w < SEARCH_TIMEOUT / 200; w++) await sleep(200);
      if (M.cands.length >= goal || M.blocked) return;
      if (skip()) continue;
      M.used[kind]++; searches++;
      const chip = $(j.topic ? '#m-topic' : '#m-' + j.p.a.id); chip.classList.add('live');
      inflight++; tick();
      let r = { items: [] };
      // a search that takes longer than a minute is dropped: the build goes on with the other searches
      const ctl = new AbortController(), kill = setTimeout(() => ctl.abort(), SEARCH_TIMEOUT), t1 = Date.now();
      const url = `api/search?id=${encodeURIComponent(j.p.a.id)}&page=${j.page}&scope=${j.scope}` + (j.q ? `&q=${encodeURIComponent(j.q)}` : `&qi=${j.qi}`);
      try { r = await (await fetch(url, { signal: ctl.signal })).json(); }
      catch (e) { if (ctl.signal.aborted) M.slow.push(j.phrase); }
      clearTimeout(kill); inflight--;
      console.log(`search ${j.scope} “${j.phrase}” p${j.page}: ${(r.items || []).length} items in ${((Date.now() - t1) / 1000).toFixed(1)} s`);
      if (!r.more) M.dry.add(jk);                               // no next page for this phrase
      M.ok.add(jk + '|' + j.page);
      chip.classList.remove('live'); chip.classList.add('done');
      if (r.blocked) { if (!M.blocked) toast('Pinterest paused the searches. Ranking what we have.'); M.blocked = true; return; }
      for (const it of r.items || []) {
        const key = it.sig || it.thumb;
        if (seen.has(it.thumb) || sigs.has(key)) continue;
        seen.add(it.thumb); sigs.add(key);
        if (j.topic) { it.topic = topic; it.subj = j.subj; }
        const el = document.createElement('button'); el.className = 'mtile cand' + (j.topic ? ' tp' : ''); el.dataset.v = it.video ? 1 : 0; el.innerHTML = tileHTML(it);
        const c = { it, el, f: featOf(it.thumb) }; el._c = c;
        M.cands.push(c); $('#mgrid').appendChild(el); j.pool.got++; j.pool[it.video ? 'got_v' : 'got_s']++;
      }
      chip.querySelector('b').textContent = j.pool.got;
      $('#mcount').textContent = M.cands.length;
    }
  }
  M.blocked = false;
  await Promise.all([worker(), worker(), worker()]);
  clearInterval(M.clock); M.searches = searches; M.tSearch = Date.now() - M.t0;
  await rank();
}

async function rank() {
  const loved = new Set(S.hist.filter(h => h.v === 'love').map(h => h.it));
  const trash = S.hist.filter(h => h.v === 'trash').map(h => h.it);
  setProg(.86, 'Matching every piece to your look', `${M.cands.length} found`);
  const K = (await Promise.all(S.keeps.map(async k => ({ f: await featOf(k.it.thumb), w: loved.has(k.it) ? 2 : 1 })))).filter(x => x.f);
  const T = (await Promise.all(trash.map(async it => ({ f: await featOf(it.thumb) })))).filter(x => x.f);
  for (const c of M.cands) c.f = await c.f;
  M.cands = M.cands.filter(c => { if (!c.f) c.el.remove(); return !!c.f; });
  // standardise every feature over everything we have, then weight the groups (tone, colour, texture) evenly
  const all = [...K, ...T, ...M.cands].map(x => x.f), D = all[0].length;
  const mu = Array.from({ length: D }, (_, i) => all.reduce((s, f) => s + f[i], 0) / all.length);
  const sd = Array.from({ length: D }, (_, i) => Math.sqrt(all.reduce((s, f) => s + (f[i] - mu[i]) ** 2, 0) / all.length) || 1);
  const z = f => f.map((v, i) => (v - mu[i]) / sd[i]);
  const per = GROUPS.reduce((o, g) => (o[g] = (o[g] || 0) + 1, o), {});
  M.w = GROUPS.map(g => W[g] / per[g]);
  M.K = K.map(k => ({ z: z(k.f), w: k.w })); M.T = T.map(t => ({ z: z(t.f) }));
  M.cands.forEach(c => c.z = z(c.f));
  const near = M.cands.map(c => Math.min(...M.K.map(k => dist2(c.z, k.z)))).sort((a, b) => a - b);
  M.tau = near[near.length >> 1] || 1;
  M.cands.forEach(scoreC);
  // WHAT is in each picture: the server's picture model (SigLIP 2, on the Mac) says how close each piece's
  // content is to the exact pictures you kept and to the ones you trashed. The order = 45 % look (above) + 55 % content.
  // No model on this machine (or it takes over 3 minutes) = the look ranking alone, as before.
  // The TOPIC half: its pieces are ranked by how well they show the topic (the picture model reads the
  // topic as text: "a photo of a server room") 40 %, their look 40 %, and how close their content is to the keeps 20 %.
  M.content = false;
  const lookC = M.cands.filter(c => !c.it.topic), topicC = M.cands.filter(c => c.it.topic);
  const cs = await contentScores(S.keeps.map(k => k.it.raw_thumb), trash.map(it => it.raw_thumb), M.cands.map(c => c.it.raw_thumb), M.texts || [], topicC.map(c => c.it.raw_thumb));
  const zs = v => { const m = v.reduce((a, b) => a + b, 0) / v.length, d = Math.sqrt(v.reduce((a, b) => a + (b - m) ** 2, 0) / v.length) || 1; return v.map(x => (x - m) / d); };
  for (const pool of [lookC, topicC]) {
    if (!pool.length) continue;
    const zl = zs(pool.map(c => c.s));
    const pc = pool.map(c => cs?.scores?.[c.it.raw_thumb]), hc = pc.filter(Boolean), zc = hc.length ? zs(hc.map(([p, n]) => p - .6 * n)) : [];
    // a topic piece is scored against ITS OWN search's subject ("a photo of a drone"), not the best of all of them: with the best of
    // all, every robot scored high for "ai"
    const own = c => { const all = cs?.textall?.[c.it.raw_thumb], i = (M.subs || []).indexOf(c.it.subj); return all && i >= 0 && all[i] != null ? all[i] : cs?.text?.[c.it.raw_thumb]; };
    const pt = pool === topicC ? pool.map(own) : [], ht = pt.filter(x => x != null), zt = ht.length ? zs(ht) : [];
    let j = 0, k = 0;
    pool.forEach((c, i) => {
      const vc = pc[i] ? zc[j++] : null, vt = pt[i] != null ? zt[k++] : null;
      if (pool === topicC) c.tsim = pt[i];
      if (vt != null) c.s = .4 * zl[i] + .4 * vt + (vc != null ? .2 * vc : 0);
      else c.s = vc != null ? .45 * zl[i] + .55 * vc : zl[i];
      if (vc != null) M.content = true;
    });
  }
  const ts = topicC.map(c => c.tsim).filter(x => x != null).sort((a, b) => a - b);
  const floor = ts.length ? Math.min(TOPIC_MIN, ts[Math.floor(ts.length * .4)]) : TOPIC_MIN;
  const onTopic = c => c.tsim == null || c.tsim >= floor;
  if (topicC.length) console.log(`topic pieces: ${topicC.length}, ${topicC.filter(c => !onTopic(c)).length} under the floor`);
  M.maxS = Math.max(...M.cands.map(c => c.s)); M.minS = Math.min(...M.cands.map(c => c.s));
  // ONE list by score: a video goes in only when it ranks with the stills, at most half. The topic pool takes its subjects
  // in turn, best first, so one subject cannot fill it.
  const pick = (pool, n, bySubject) => {
    pool.sort((a, b) => b.s - a.s);
    const lists = bySubject ? [...pool.reduce((m, c) => m.set(c.it.subj || '', [...(m.get(c.it.subj || '') || []), c]), new Map()).values()] : [pool.slice()];
    const out = [], vmax = Math.floor(n / 2); let nv = 0;
    while (out.length < n && lists.some(l => l.length))
      for (const l of lists) {
        if (out.length >= n) break;
        while (l.length) { const c = l.shift(); if (c.it.video && nv >= vmax) continue; out.push(c); if (c.it.video) nv++; break; }
      }
    out.sort((a, b) => b.s - a.s); out.forEach(c => c.shown = true); return out;
  };
  // WORDS INSIDE A VIDEO: the search's text check reads only a video's cover. The videos that can be shown (the best 1.5 x of each pool, by
  // subject for the topic) are downloaded once and 4 frames inside each are read; a video with words is dropped.
  const vurl = it => it.video_hls || it.video_url, vcheck = [];
  const addTop = (list, n) => [...list].sort((a, b) => b.s - a.s).slice(0, n).forEach(c => { if (c.it.video && vurl(c.it) && !vcheck.includes(c)) vcheck.push(c); });
  addTop(lookC, Math.round((M.topic ? MORE * (1 - TOPIC_SHARE) : MORE) * 1.3));
  const bySub = topicC.filter(onTopic).reduce((m, c) => m.set(c.it.subj || '', [...(m.get(c.it.subj || '') || []), c]), new Map());
  for (const l of bySub.values()) addTop(l, Math.ceil(MORE * TOPIC_SHARE / Math.max(1, bySub.size) * 1.3));
  for (let i = 0; i < vcheck.length; i += 24) {
    setProg(.98 + .015 * i / vcheck.length, 'Checking the videos for words', `${i} of ${vcheck.length} videos · ${mmss(Date.now() - M.t0)}`);
    const part = vcheck.slice(i, i + 24);
    try {
      const r = await (await fetch('api/vtext', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ urls: part.map(c => vurl(c.it)) }) })).json();
      const bad = new Set(r.text || []); part.forEach(c => { c.vok = true; if (bad.has(vurl(c.it))) c.vtext = true; });
    } catch (e) { }
  }
  const vbad = M.cands.filter(c => c.vtext); vbad.forEach(c => c.el.remove());
  if (vcheck.length) console.log(`videos checked inside: ${vcheck.length}, with words: ${vbad.length}`);
  M.cands = M.cands.filter(c => !c.vtext);
  M.cands.forEach(c => { c.shown = false; c.removed = false; });
  const topicOk = topicC.filter(c => onTopic(c) && !c.vtext && (!c.it.video || c.vok));
  const lookOk = lookC.filter(c => !c.vtext && (!c.it.video || c.vok));
  const shownL = pick(lookOk, Math.min(lookOk.length, MORE - Math.min(topicOk.length, Math.round(MORE * (M.topic ? TOPIC_SHARE : 0)))));
  const shownT = pick(topicOk, Math.min(topicOk.length, MORE - shownL.length), true);
  // the grid shows the two halves in turn, best first; the reserve after them
  const mixed = [...shownL.map((c, i) => [i / shownL.length, c]), ...shownT.map((c, i) => [(i + .5) / shownT.length, c])].sort((a, b) => a[0] - b[0]).map(x => x[1]);
  M.cands = [...mixed, ...M.cands.filter(c => !c.shown).sort((a, b) => b.s - a.s)];
  layout(true);
  M.ready = true;
  const n = mixed.length, vids = M.cands.filter(c => c.shown && c.it.video).length;
  $('#mtitle').innerHTML = (M.sc < 1 ? 'Test run (10%): ' : '') + `<b>${n}</b> assets in your look` + (shownT.length ? `, <b>${shownT.length}</b> of them in “${esc(M.topic)}”` : '');
  $('#mtop').textContent = shownT.length;
  $('#msub').textContent = `Ranked by how close each one is to what you kept${M.content ? ' (what is in it and how it looks)' : ''}, and how far it is from what you trashed`
    + (shownT.length ? `; the “${M.topic}” half also by how well it shows your topic` : '') + `. ${M.cands.length - n} more wait in reserve. `
    + `Built in ${mmss(Date.now() - M.t0)} (${M.searches} searches in ${mmss(M.tSearch)}, ranking ${mmss(Date.now() - M.t0 - M.tSearch)})`
    + (M.slow.length ? `; ${M.slow.length} slow search${M.slow.length > 1 ? 'es' : ''} skipped.` : '.');
  $('#mprog').hidden = true; $('#mactions').hidden = false; $('#mhint').hidden = false; $('#mgrid').classList.add('ready');
  $('#mvid').textContent = vids;
}

async function contentScores(keeps, trash, cands, texts = [], tcands = []) {
  const body = JSON.stringify({ keeps: keeps.filter(Boolean), trash: trash.filter(Boolean), cands: cands.filter(Boolean), texts, tcands: tcands.filter(Boolean) }), t1 = Date.now();
  for (;;) {
    let r;
    try { r = await (await fetch('api/rank', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body })).json(); }
    catch (e) { return null; }
    if (r.scores) return r;
    if (!r.pending || Date.now() - t1 > 180000) { if (r.off) console.log('picture model off:', r.off); return null; }
    setProg(.86 + .12 * (r.total - r.pending) / r.total, 'Matching every piece to your look', `${r.total - r.pending} of ${r.total} · ${mmss(Date.now() - M.t0)}`);
    await sleep(700);
  }
}

function layout(animate) {
  const g = $('#mgrid'), shown = M.cands.filter(c => c.shown && !c.removed);
  if (M.bycolour) shown.forEach(c => { if (c.hk === undefined) c.hk = hueKey(pixels(c.el.querySelector('img'))); });
  const order = M.bycolour ? shown.slice().sort((a, b) => a.hk - b.hk) : shown;
  const els = order.map(c => c.el), first = animate ? new Map(els.map(e => [e, e.getBoundingClientRect()])) : null;
  order.forEach(c => { c.el.classList.remove('cand', 'cut'); c.el.querySelector('.pct').textContent = pct(c) + '% match'; g.appendChild(c.el); });
  M.cands.filter(c => !c.shown || c.removed).forEach(c => c.el.classList.add('cut'));
  if (animate) els.forEach((e, i) => {
    const f = first.get(e), l = e.getBoundingClientRect();
    if (!f.width) return;
    e.animate([{ transform: `translate(${f.left - l.left}px,${f.top - l.top}px)` }, { transform: 'none' }], { duration: 900, delay: Math.min(i * 2, 500), easing: 'cubic-bezier(.6,0,.2,1)', fill: 'backwards' });
  });
}

function removeTile(c) {
  if (!M.ready || c.removed) return;
  c.removed = true; c.el.classList.add('gone');
  M.T.push({ z: c.z });                                   // a removed piece counts as a trash from now on
  // (an unchecked video never comes in: its frames were not read for words)
  let pool = M.cands.filter(x => !x.shown && !x.removed && (!x.it.video || x.vok) && !!x.it.video === !!c.it.video && !!x.it.topic === !!c.it.topic && (x.tsim == null || x.tsim >= TOPIC_MIN));   // keep the mix
  if (!pool.length) pool = M.cands.filter(x => !x.shown && !x.removed && (!x.it.video || x.vok) && !!x.it.video === !!c.it.video && (x.tsim == null || x.tsim >= TOPIC_MIN));
  if (!pool.length) pool = M.cands.filter(x => !x.shown && !x.removed && (!x.it.video || x.vok));
  pool.forEach(scoreC);
  const next = pool.sort((a, b) => b.s - a.s)[0];
  setTimeout(() => {
    c.el.classList.remove('gone'); c.el.classList.add('cut');
    if (next) { next.shown = true; next.el.classList.remove('cand', 'cut'); next.el.querySelector('.pct').textContent = pct(next) + '% match'; $('#mgrid').appendChild(next.el); }
    const left = M.cands.filter(x => !x.shown && !x.removed).length;
    $('#mtitle').innerHTML = `<b>${M.cands.filter(x => x.shown && !x.removed).length}</b> assets in your look`;
    $('#msub').textContent = `Ranked by how close each one is to what you kept, and how far it is from what you trashed. ${left} more wait in reserve.`;
    $('#mvid').textContent = M.cands.filter(x => x.shown && !x.removed && x.it.video).length;
    $('#mtop').textContent = M.cands.filter(x => x.shown && !x.removed && x.it.topic).length;
  }, 340);
}
// a click on a piece shows it big; the ✕ in its corner removes it
$('#mgrid').addEventListener('click', e => {
  const t = e.target.closest('.mtile'); if (!t || !t._c || !M.ready) return;
  if (e.target.closest('.x')) removeTile(t._c); else openBig(t._c);
});
const LB = { c: null };
function bigList() { return [...$('#mgrid').querySelectorAll('.mtile')].filter(el => el._c && el._c.shown && !el._c.removed && el.offsetParent).map(el => el._c); }
function openBig(c) {
  LB.c = c; const it = c.it, box = $('#lbmedia'), v = vsrc(it);
  box.innerHTML = v ? `<video src="${esc(v)}" poster="${esc(it.src || it.thumb)}" autoplay loop muted playsinline controls></video>` : `<img src="${esc(it.src || it.thumb)}" alt="">`;
  const a = S.byId[it.aesthetic], list = bigList(), i = list.indexOf(c);
  $('#lbcap').textContent = [it.topic ? `Your look + ${it.topic}` : a?.name, it.video ? 'video' : 'still', `${pct(c)} % match`, list.length ? `${i + 1} of ${list.length}` : ''].filter(Boolean).join(' · ');
  $('#lbpin').href = `https://www.pinterest.com/pin/${it.pin}/`;
  $('#lightbox').hidden = false; requestAnimationFrame(() => $('#lightbox').classList.add('on'));
}
function closeBig() { $('#lightbox').classList.remove('on'); $('#lbmedia').innerHTML = ''; $('#lightbox').hidden = true; LB.c = null; }
function stepBig(d) { const list = bigList(), i = list.indexOf(LB.c); if (list.length) openBig(list[(i + d + list.length) % list.length]); }
$('#lightbox').addEventListener('click', e => {
  if (e.target.closest('#lbprev')) stepBig(-1); else if (e.target.closest('#lbnext')) stepBig(1);
  else if (e.target.closest('#lbremove')) { const c = LB.c, list = bigList(), nx = list[list.indexOf(c) + 1]; removeTile(c); nx ? openBig(nx) : closeBig(); }
  else if (!e.target.closest('#lbmedia, #lbbar')) closeBig();
});
document.addEventListener('keydown', e => {
  if ($('#lightbox').hidden) return;
  if (e.key === 'Escape') closeBig(); else if (e.key === 'ArrowRight') stepBig(1); else if (e.key === 'ArrowLeft') stepBig(-1);
}, true);
// point at a video to play it (muted, straight from Pinterest's CDN)
$('#mgrid').addEventListener('mouseover', e => {
  const t = e.target.closest('.mtile'); if (!t || !t._c || !vsrc(t._c.it) || t.querySelector('video')) return;
  const v = document.createElement('video'); Object.assign(v, { src: vsrc(t._c.it), poster: t._c.it.thumb, muted: true, loop: true, playsInline: true, autoplay: true });
  v.onerror = () => v.remove();
  t.appendChild(v); v.play().catch(() => { });
});
$('#mgrid').addEventListener('mouseout', e => {
  const t = e.target.closest('.mtile'); if (!t || t.contains(e.relatedTarget)) return; t.querySelector('video')?.remove();
});
$('#mfilter').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  M.filter = b.dataset.f; $('#mfilter').querySelectorAll('button').forEach(x => x.setAttribute('aria-pressed', x === b));
  $('#mgrid').classList.remove('f-video', 'f-still', 'f-topic'); if (M.filter !== 'all') $('#mgrid').classList.add('f-' + M.filter);
});
$('#msort').addEventListener('click', () => { M.bycolour = !M.bycolour; $('#msort').textContent = M.bycolour ? 'Sort by match' : 'Sort by colour'; layout(true); });
$('#mback').addEventListener('click', () => show('dna'));
$('#more').addEventListener('click', openTopic);
if (new URLSearchParams(location.search).get('test')) { $('#testrun').checked = true; $('#testrunl').hidden = false; $('#more').textContent = 'Build my aesthetic assets (test: 10%)'; }
$('#testrun')?.addEventListener('change', e => { $('#more').textContent = e.target.checked ? 'Build my aesthetic assets (test: 10%)' : 'Build my aesthetic assets'; });
function libraryItems() {
  return M.cands.filter(c => c.shown && !c.removed).map(c => ({ pin: c.it.pin, aesthetic: c.it.aesthetic, url: c.it.url, orig: c.it.orig, video: c.it.video, video_url: c.it.video_url, video_hls: c.it.video_hls, color: c.it.color, match: pct(c) / 100, query: c.it.query, topic: c.it.topic || null }));
}
$('#msave').addEventListener('click', async () => { const p = await saveProfile(); toast(`Saved to ${p}`); });
function aiSkill(folder) {
  const sc = scores(), kept = sc.filter(x => x.s.keep + x.s.love > 0), tot = kept.reduce((t, x) => t + x.s.keep + x.s.love, 0) || 1;
  const trashed = sc.filter(x => x.s.trash > 0 && x.s.keep + x.s.love === 0).sort((x, y) => y.s.trash - x.s.trash);
  const topic = S.topic || M.topic || '', subs = topic ? (M.subs?.length ? M.subs : topicSubjects(topic)) : [];
  const name = $('#s2name')?.textContent.trim() || kept[0]?.a.name || 'My look';
  const q = t => `"${t}"`, phr = a => (a.phrases || a.search || []);
  const words = kept.slice(0, 4).map(x => lookWord(x.a)).filter(Boolean);
  const w1 = words[0] || 'my style words';
  const L = [];
  L.push('---', 'name: b-roll-finder',
    `description: My B-roll Finder, my video look ("${name}") from Build Your Visual Aesthetic (kallawayai.com/visual-aesthetic). Use it whenever I ask for B-roll, footage or images for a video, or ask you to add B-roll to my video. It has my styles, where to search for each kind of line, and how to put the B-roll in my video.`,
    '---', '', `# My B-roll Finder: ${name}`, '',
    `I made this on ${new Date().toISOString().slice(0, 10)} by swiping ${S.hist.length} pictures: ${S.keeps.length} kept, ${S.hist.length - S.keeps.length} trashed.`
      + (topic ? ` My videos are about: **${topic}**.` : ''), '',
    '## Do this now (the first time I paste this)', '',
    '1. **Check that you can work on my computer.** If you cannot open my files or run commands (a normal ChatGPT chat, or chatgpt.com',
    '   in a browser), tell me in one line: "To find and download B-roll for you, paste this in the **Codex** tab of the ChatGPT app."',
    '   Then help as well as you can from this text.',
    '2. **Save this whole file as a skill:** `~/.codex/skills/b-roll-finder/SKILL.md` (Windows: `%USERPROFILE%\\.codex\\skills\\b-roll-finder\\SKILL.md`).',
    '   Then you can use it again in every project.',
    folder ? `3. **Learn my look.** Open my folder \`${folder}\` and look at about 12 pictures in \`Your picks/\`. They ARE my look.`
      : '3. **Learn my look** from "My styles" below.',
    '   Do not search, download or tag anything now.',
    '4. **Send me this message, and then stop and wait for my answer.** Keep it this short and this simple:', '',
    '> Done! I saved your style as your **B-roll Finder**. Now I can find B-roll in your look for any video you make.',
    '>',
    "> **What's your next video about?**",
    '>',
    "> When it's ready, pick one:",
    '> 1. **Find my B-roll.** I download clips in your style, and you add them to your edit yourself.',
    "> 2. **Add it for me.** Send me your video or your script, and I'll put the right clip on each line.", '');
  L.push('## When I tell you about my next video', '',
    '1. **Get the words.** I give you a topic, a script or a video. With a video, write down what I say first (see "Add it for me").',
    '   With only a topic, ask once for the script; if I have none, find B-roll for the topic and its main subjects.',
    '2. **Split the script into lines and give each line a type.** The type decides how stylized its B-roll is:',
    '   - **SPECIFIC:** the line names ONE real thing the viewer must recognise: a named company, product, person, place or event',
    '     ("Starlink\'s new dish", "Elon Musk", "the 2018 Santo Domingo trash wave"). Stock footage in my style cannot stand in for it,',
    '     so find footage of THAT exact thing. It often looks less stylized, and that is right.',
    '   - **GENERAL:** the line talks about a KIND of thing ("satellites", "plastic bottles", "a busy morning", "money"). The SUBJECT',
    '     must be right: the shot must show that thing. My style decides which good shots come first: a great shot of the right subject',
    '     beats a stylized shot of something else.',
    '   - **IDEA or FEELING:** the line is an idea, a metaphor or a feeling ("it\'s a race nobody can win", "it\'s pretty wild"). The STYLE',
    '     must be right; the subject is free (any shot that carries the feeling: a storm, a shadow, an empty street). My aesthetic, from Pinterest.',
    '   The more specific the line, the less stylized its B-roll. The more abstract the line, the more it looks like my style.',
    '3. **Videos or images.** Follow my style and my answer. Ask me once if I want more video clips (more motion) or more still',
    '   images, unless I already said it.',
    '4. **Tell me the plan in 2 or 3 short lines before you search.** Change the words to fit my video, for example:', '',
    '> Your B-roll depends on what each line says. Lines that name a real thing, like Starlink itself, get real footage of it, so they',
    '> look less stylized. Lines about a kind of thing get the best footage of that thing, the closest to your look first. Lines that are an idea or a feeling get your',
    '> full look. Do you want more video clips or more still images?', '',
    '   If a line is SPECIFIC, also say: "Instagram and TikTok often have the best real clips of this, but I can\'t search them well.',
    '   Search them yourself and paste me links to the good ones." Download those links with yt-dlp, without a login.',
    '5. **Search** (see "Where to search"), **check** what you find (see "Check what you found"), and **download** the good ones.',
    '6. **Save** everything for this video in one folder: `B-roll/<video name>/` in my folder (or a folder I name). Start each file name',
    '   with the line number and say what it shows: `03 landfill from above.mp4`. Add `sources.txt` with the link of every file.',
    '7. **Finish with one short message:** where the files are, and: "Want me to add them to your video? Send me the video or the script."', '');
  L.push('## Where to search, for each type of line', '',
    '### SPECIFIC lines: footage of that exact thing', '',
    'Search in this order:', '',
    '1. The thing\'s own YouTube channel (the company, the person, the event): launch, keynote, product and B-roll videos.',
    '2. Its newsroom or press kit, which often has a B-roll pack. Sites often block scripts: then give me the link and ask me to save the files.',
    '3. Instagram and TikTok: the links I paste you.',
    '4. Posts on X by the company and its leaders: find them with a web search; download with yt-dlp, without a login.',
    '5. News videos LAST: at most 2 for each thing, and never a shot with a channel logo or a news banner. News footage looks flat.', '',
    '- **Check the date.** A video from before the event can show an older product or another event.',
    '- Download 4K when it exists.', '',
    '### GENERAL lines: the right subject first, then my style', '',
    `- **Pinterest:** search "<subject> + my style words" (for example "plastic bottles ${w1}"). Pinterest understands a look.`,
    '- **YouTube:** search the PLAIN subject ("landfill aerial", "plastic bottles recycling plant") and the named places from your',
    '  research. Style words do not work on YouTube: it does not sort by look. Good sources: documentaries, drone channels, B-roll and',
    '  stock-footage channels, and the official organisations of the topic (space agencies, museums, the groups that work on it).',
    '- **Then pick by my look:** among the good shots of the right subject, put the ones closest to my kept pictures first (colour, light,',
    '  grain), and drop the ones that look like the styles I trashed.',
    '- **Research first.** Use what you know plus a web search to find the real, named places, events and facts behind the subject:',
    '  footage I would never know to search for. Example for plastic waste: the biggest landfills by name, famous rivers full of trash,',
    '  the cleanup projects and what they caught. Search for those by name.',
    '- Do not stop at Pinterest: it is one source, not the only one.', '',
    '### IDEA or FEELING lines: my aesthetic', '',
    '- Pinterest, logged out, with my style words (see "My styles" and "The Pinterest method").', '',
    '### What Pinterest is good and bad at', '',
    '- **Good:** close-ups, mood, texture, still images, one consistent look.',
    '- **Bad:** big wide shots, anything named or specific, news topics.',
    '- Niche searches give few videos, and often 40 to 60 % of the results drop out (fast-cut edits, text on the picture, small or short',
    '  files). Fill a thin line from YouTube or Pixabay, and tell me where the files came from.', '',
    '### How to find the good shots inside a YouTube video', '',
    '1. Search with `yt-dlp "ytsearch20:<words>"`, and also list the uploads of the official channel. Use MANY source videos (about 10',
    '   for each thing) and take only a FEW shots from each (about 4; up to 8 from a B-roll or drone video; 2 from news). Variety wins.',
    '2. Download a small copy (480p) of each video. Split it into shots (PySceneDetect, or the scene detection of ffmpeg). Keep shots',
    '   of about 2 to 12 seconds.',
    '3. Drop shots with burned-in text or subtitles, talking heads, corner logos, black or blown-out frames, blur, and near copies of',
    '   a shot you already have.',
    '4. Sort the rest: does the shot show what the line needs (an open picture model like SigLIP 2 helps, if you can install it), plus',
    '   motion and sharpness. The sort only puts them in order: looking at the contact sheet decides.',
    '5. Download only the chosen parts at full size (`yt-dlp --download-sections "*START-END"`), 4K when there is one.', '',
    '### AI-made footage', '',
    'Many YouTube channels post AI-made videos on new topics. Do not drop them automatically: keep them, add "(maybe AI)" to the file',
    'name, and let me judge.', '');
  L.push('## Check what you found', '',
    '- Look at what you found as contact sheets (12 to a sheet; for a video, frames from the start, middle and end). Drop the misses.',
    '- Show me a contact sheet before you download hundreds of files.',
    '- The same picture in another size or crop counts once.', '');
  L.push('## When a source blocks you', '',
    '- **Pinterest blocks the logged-out searches:** wait a few minutes and search more slowly. If it stays blocked, offer me Apify (below).',
    '- **YouTube says "Sign in to confirm you\'re not a bot":** skip that video. Never use my login or my browser cookies, on any site.',
    '- **Pixabay (free):** free stock videos to fill a thin line. Ask me to make a free account at pixabay.com; my key is on',
    '  pixabay.com/api/docs once I am logged in. I paste it to you.',
    '- **Apify (a paid backup for Pinterest):** it runs the Pinterest searches from its own servers. It costs money, so ASK ME FIRST,',
    '  and tell me: the free plan gives $5 of credit a month (about 50 searches); Starter is $19 a month (about 190 searches). Use it',
    '  only for the searches that failed. My steps: make an account at apify.com, open console.apify.com/settings/integrations',
    '  (Settings > API & Integrations), create a personal API token, copy it (Apify shows it only once) and paste it to you. On a paid',
    '  plan, also set a maximum monthly usage under Billing, so it can never cost more than I expect. A cheap Pinterest search actor',
    '  is "shahidirfan/Pinterest-Search-Scraper" (about $0.001 a result; add " video" to the search for videos).', '');
  L.push('## Add it for me (I want you to put the B-roll in my video)', '',
    '1. **Tools, all free.** You need ffmpeg (it cuts and joins video), yt-dlp (it downloads clips) and faster-whisper (it writes down',
    '   what I say, with the time of every word). Before you install anything, tell me what you install and why, for example:', '',
    "> To edit your video I'll install 3 free tools: ffmpeg (cuts video), yt-dlp (downloads clips) and faster-whisper (writes down",
    "> what you say, with the time of each word). faster-whisper runs on your own computer, so there's no account, no upload and no",
    '> cost. The first time, it downloads its "small" speech model (about 500 MB), only once. OK?', '',
    '   Install: ffmpeg with `brew install ffmpeg` (Mac) or `winget install --id Gyan.FFmpeg -e` (Windows); then',
    '   `python3 -m pip install yt-dlp faster-whisper` (Windows: `py -m pip install ...`). Use the model "small" with',
    '   `word_timestamps=True` and `compute_type="int8"` (fine on a normal laptop). "base" is faster; "medium" is more exact.',
    '2. **Write down what I say,** with the time of every word. Split it into lines (a sentence, or a clear part of one).',
    '3. **Pick B-roll for each line:** the clips I picked first; else the best clips you found for that line; if a line has none yet,',
    '   find some first (see "When I tell you about my next video").',
    '4. **Tag only the clips of this video** (see "Tags") so the right clip lands on the right words.',
    '5. **Build the rough cut** with ffmpeg:',
    '   - My video and my voice stay as they are, from start to end. The B-roll is muted and covers the whole frame, cropped to the',
    '     shape of my video (9:16 for a vertical video), with no black bars.',
    '   - A clip starts on the first word of its line and lasts about 1.5 to 4 seconds. A still image moves a little (a slow zoom).',
    '   - Stay on my face for about the first second, and do not cover more than about 60 % of the video.',
    '   - No clip twice. Change the shot size from one clip to the next (wide, close, detail).',
    '   - No music, sound effects, titles or text: this is a rough cut.',
    '6. **Deliver** `<video name> rough cut.mp4` and a folder `B-roll in order/` with the clips numbered in the order they play',
    '   (`01 0m03s Starlink dish on a roof.mp4`). Then tell me:', '',
    '> Your rough cut is ready. The clips are in "B-roll in order", numbered in the order they play, so you can drop them into your own',
    "> editor and change anything. Want a different clip somewhere? Tell me the line.", '');
  L.push('## Tags (only for "Add it for me")', '',
    'For each clip, write one entry in `tags.json`: `file`; `kind` (still or video) and `seconds`; `shape` (vertical, square, horizontal);',
    '`style` (which of my styles); `subject` (what it shows, in plain words: "a man typing on a laptop at night"); `people` (none, hands,',
    'one person, a group; a face or not); `shot` (extreme close-up, close-up, medium, wide, aerial); `motion` (still, slow, fast; the',
    'camera move); `mood` (2 to 3 words); `ideas` (3 to 6 things it can show in a script: "working late", "focus", "money").',
    'Match each line to the clips whose `subject` and `ideas` fit its words and whose `mood` fits how it feels.', '');
  if (folder) L.push('## My files', '',
    `My B-roll pictures and videos are in this folder on my computer: \`${folder}\``, '',
    '- One file for each piece, the best match first: `001-<style>.jpg` or `.mp4`.',
    '- `Your picks/` = the pictures I kept while swiping. They show my look best.' + (topic ? ` \`Your look in ${topic}/\` = the pieces in my topic.` : ''),
    '- `manifest.json` = for each file: its Pinterest link, its style and how close it is to my look.',
    '- Use these files when they fit a line. Do not download them again.', '');
  L.push('## My styles (the ones I kept, the most first)', '');
  kept.slice(0, 8).forEach((x, i) => {
    const a = x.a, n = x.s.keep + x.s.love;
    L.push(`### ${i + 1}. ${a.name} (${Math.round(n / tot * 100)} % of my keeps: ${n} kept, ${x.s.trash} trashed)`, '', a.look || '', '',
      `- Colours: ${(a.palette || []).join(', ')}`, `- Light: ${a.light || ''}`, `- Grade: ${a.grade || ''}`,
      `- Mood: ${(a.mood || []).join(', ')}`, `- Family: ${a.family || ''}`,
      `- My style words: ${lookWord(a)}`,
      `- Pinterest searches for this style: ${phr(a).map(q).join(', ')}`, '');
  });
  if (trashed.length) L.push('## The styles I trashed (stay away from these)', '', trashed.slice(0, 12).map(x => `- ${x.a.name}: ${x.a.look || ''}`).join('\n'), '');
  if (topic) {
    L.push(`## My topic: ${topic}`, '', 'Things a camera can film for it (start with these, then add more):', '', subs.map(x => `- ${x}`).join('\n'), '',
      'For a general line on Pinterest, put my style words with each subject (on YouTube, search the plain subject). For example:', '');
    kept.slice(0, 6).forEach(x => subs.slice(0, 3).forEach(su => L.push(`- "${lookWord(x.a)} ${su}"`)));
    L.push('');
  }
  L.push('## The pictures I kept', '', ...S.keeps.map(k => `- https://www.pinterest.com/pin/${k.it.pin}/ (${S.byId[k.it.aesthetic]?.name || ''})`), '');
  L.push('## The Pinterest method', '',
    '1. **Search logged out.** Run each search as a picture search and as a video search (pinterest.com/search/pins/?q=... and',
    '   pinterest.com/search/videos/?q=...). Take 2 to 3 pages of each. Keep a pause between searches.',
    '2. **Drop pictures with words on them.** Read each picture with OCR: two or more words (quotes, ads, watermarks, subtitles) = out.',
    '   Also drop tutorials, presets, templates and mockups (words like these in the pin title), and stock photos with a watermark',
    '   (Adobe Stock, Shutterstock, Dreamstime, iStock, Getty, Alamy, 123RF, Depositphotos). For a video, read 4 frames inside it',
    '   (at 15, 40, 65 and 90 % of its length), not only its cover: captions often come in later.',
    '3. **Drop near copies.**',
    '4. **Rank by look:** compare each picture with the pictures I kept (brightness, contrast, warm or cool colour, how colourful,',
    '   grain, softness). Close to my keeps = up; close to the styles I trashed = down.',
    '5. **Rank by content** if you can run an open picture model (we use SigLIP 2: google/siglip2-so400m-patch14-384): the mean',
    '   similarity to my 6 closest kept pictures minus 0.6 x the same for my 4 closest trashed ones. Order = 45 % look + 55 % content.',
    '6. **Keep variety:** take the subjects in turn, so one subject cannot fill the list.', '');
  return L.join('\n');
}
function saveText(text, fn) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/markdown' })); a.download = fn;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
// SEND TO CHATGPT:
// a site cannot attach a file to ChatGPT, so the click copies the whole file (with a first line for ChatGPT) and shows a panel with
// "Open ChatGPT". chatgpt.com/?q= is not documented and too short for the file.
// THE FILES TOO: the same click
// saves every piece in a folder in the browser's downloads folder (api/folder), and the text names that folder: Codex can open it; ChatGPT cannot, so the
// panel says to drag a few pictures into the chat.
const GPT = { text: '', poll: 0 };
function gptText(folder) {
  return 'Here is my B-roll style from Build Your Visual Aesthetic (kallawayai.com/visual-aesthetic). Read all of it, then follow "Do this now".\n'
    + (folder ? `My B-roll pictures and videos are in this folder on my computer: ${folder}\n` : '') + '\n' + aiSkill(folder);
}
async function copyText(t) {
  try { await navigator.clipboard.writeText(t); return true; } catch (e) {
    const ta = document.createElement('textarea'); ta.value = t; ta.style.cssText = 'position:fixed;opacity:0'; document.body.appendChild(ta); ta.select();
    let ok = false; try { ok = document.execCommand('copy'); } catch (e2) { } ta.remove(); return ok;
  }
}
const shortPath = p => String(p || '').replace(/^\/Users\/[^/]+\//, '~/').replace(/^[A-Z]:\\Users\\[^\\]+\\/i, '');
function gptSave(st) {
  const box = $('#gptsave'); box.hidden = false;
  if (!st || st.error || !st.path) {
    $('#gptsavet').textContent = 'Your pieces could not be saved' + (st && st.error ? `: ${st.error}` : '') + '. The text is copied without them.';
    $('#gptbar').style.width = '0'; $('#gptpath').textContent = ''; return;
  }
  const n = st.done + st.failed, all = Math.max(1, st.total);
  $('#gptbar').style.width = `${Math.round((st.running ? n / all : 1) * 100)}%`;
  $('#gptsavet').textContent = st.running ? `Saving your ${st.total} pieces: ${n} / ${st.total}`
    : `Saved: ${st.done} pieces${st.failed ? ` (${st.failed} could not be fetched)` : ''}`;
  $('#gptpath').textContent = shortPath(st.path);
  $('#gptshow').hidden = st.running;
}
async function sendToGpt() {
  const title = $('#s2name')?.textContent.trim() || scores()[0]?.a.name || 'my look';   // the folder is named after the look on screen
  const picks = S.keeps.map(k => ({ pin: k.it.pin, aesthetic: k.it.aesthetic, url: k.it.url, orig: k.it.orig, video: false, picked: true }));
  const items = [...libraryItems(), ...picks];
  $('#gpth').textContent = 'Copying your style…'; $('#gptsave').hidden = true; $('#gptshow').hidden = true; $('#gptpanel').hidden = false;
  clearTimeout(GPT.poll);
  const stP = items.length ? fetch('api/folder', { method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: S.name, title, items, skill: aiSkill('{{FOLDER}}') }) }).then(r => r.json()).catch(e => ({ error: String(e) }))
    : Promise.resolve(null);
  const textP = stP.then(st => gptText(st && !st.error && st.path ? st.path : ''));
  // the copy starts in the click itself (Safari copies only then); the text follows when the folder is known
  let ok = false;
  try {
    if (window.ClipboardItem && navigator.clipboard?.write) {
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': textP.then(t => new Blob([t], { type: 'text/plain' })) })]); ok = true;
    }
  } catch (e) { ok = false; }
  const st = await stP; GPT.text = await textP;
  if (!ok) ok = await copyText(GPT.text);
  $('#gpth').textContent = ok ? 'Your style is copied' : 'Press “Copy again” to copy your style';
  $('#gptpics').hidden = !(st && st.path);
  if (!items.length || !st || st.hosted) return;
  gptSave(st);
  const watch = async () => {
    const s = await (await fetch('api/folder?name=' + encodeURIComponent(S.name))).json().catch(() => null);
    if (s) gptSave(s);
    if (s && s.running) GPT.poll = setTimeout(watch, 800);
  };
  if (st && st.running) GPT.poll = setTimeout(watch, 800);
}
$('#mai').addEventListener('click', sendToGpt);
$('#gptshow').addEventListener('click', () => fetch('api/reveal', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: S.name }) }));
$('#gptopen').addEventListener('click', () => window.open('https://chatgpt.com/download', '_blank', 'noopener'));   // the ChatGPT app (its Codex tab can open the folder)
$('#gptcopy').addEventListener('click', async () => { toast((await copyText(GPT.text || gptText(''))) ? 'Copied again' : 'Copy did not work: use the file in the folder'); });
$('#gptclose').addEventListener('click', () => { $('#gptpanel').hidden = true; });
// the paste key: ⌘V on a Mac, Ctrl+V on Windows and Linux
if (!/mac/i.test((navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '')) document.querySelectorAll('.pastekey').forEach(e => { e.textContent = 'Ctrl+V'; });
$('#gptpanel').addEventListener('click', e => { if (e.target.id === 'gptpanel') $('#gptpanel').hidden = true; });
document.addEventListener('keydown', e => { if (e.key === 'Escape' && !$('#gptpanel').hidden) $('#gptpanel').hidden = true; });
$('#mdl').addEventListener('click', async () => {
  const items = libraryItems(); if (!items.length) return;
  $('#mdl').disabled = true;
  const saved = await saveProfile();
  const title = scores()[0]?.a.name || 'my look';
  // the pieces you kept in the swipe deck come too, in "Your picks"
  const picks = S.keeps.map(k => ({ pin: k.it.pin, aesthetic: k.it.aesthetic, url: k.it.url, orig: k.it.orig, video: false, picked: true }));
  let st = await (await fetch('api/download', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: S.name, title, items: [...items, ...picks], skill: aiSkill() }) })).json();
  while (st.running) {
    setProg((st.done + st.failed) / Math.max(1, st.total), `Getting ${st.done + st.failed} / ${st.total} pieces`);
    await sleep(800);
    st = await (await fetch('api/download?name=' + encodeURIComponent(S.name))).json();
  }
  if (st.zip) {
    const a = document.createElement('a'); a.href = 'api/download/file?name=' + encodeURIComponent(S.name); a.download = st.zip;
    document.body.appendChild(a); a.click(); a.remove();
    setProg(1, `Done: ${st.done} files in “${st.zip}”, in your browser's downloads${st.failed ? ` (${st.failed} could not be fetched)` : ''}.`);
    toast('Downloading your assets');
  } else setProg(1, 'The download failed. Try again.');
  $('#mdl').disabled = false;
});

// autoplay for screenshots / demos: ?auto=swipe, ?auto=dna or ?auto=more
async function auto(to) {
  await sleep(300); $('#name').value = 'Demo'; $('#start').click(); await sleep(900);
  while (cur.id !== 'swipe') await sleep(200);
  if (to !== 'dna' && to !== 'more') return;
  if (to === 'more') {                    // a coherent test taste: keep two looks, trash the rest
    for (let k = 0; k < 60 && S.i < S.deck.length; k++) { await sleep(380); decide(S.byId[S.deck[S.i].aesthetic].axes.tone === 'D' ? 'keep' : 'trash'); }
    await sleep(600); await finish(); await sleep(1500);
    const tp = new URLSearchParams(location.search).get('topic');
    if (tp !== null) { openTopic(); await sleep(900); $('#topicin').value = tp; topicPreview(); await sleep(1500); S.topic = tp; }
    return moreLikeThese();
  }
  for (let k = 0; k < 30; k++) { await sleep(420); decide(Math.random() < .55 ? 'keep' : 'trash'); }
  await sleep(600); finish();
}
boot().then(() => { const a = new URLSearchParams(location.search).get('auto'); if (a) auto(a); });
}
