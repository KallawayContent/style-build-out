(() => {
  // THE FINAL INTRO = DESIGN 6:
  // no ?hero = 6; ?hero=0 = the old picture wall; ?hero=1..8 = the other designs
  const q = new URLSearchParams(location.search).get('hero'), n = q === null ? '6' : q;
  if (!n || n === '0') return;
  const intro = document.getElementById('intro'); if (!intro) return;
  intro.dataset.hero = n;
  const pics = Array.from({ length: 13 }, (_, i) => `intro/f${String(i + 1).padStart(2, '0')}.jpg`);
  const big = Array.from({ length: 8 }, (_, i) => `intro/big/b0${i + 1}.jpg`);
  const el = (tag, cls, html = '') => { const e = document.createElement(tag); e.className = cls; e.innerHTML = html; e.setAttribute('aria-hidden', 'true'); return e; };
  if (n === '1') {          // 1. calm columns: two neat columns of pictures drift slowly at the sides, a soft warm-grey room
    const side = (list, cls) => `<div class="h1col ${cls}">${[...list, ...list].map(p => `<img src="${p}" alt="">`).join('')}</div>`;
    intro.prepend(el('div', 'h1cols', side(pics.slice(0, 6), 'l') + side(pics.slice(6, 12), 'r')));
  }
  if (n === '2') {          // 2. one picture at a time: full screen, a slow push-in, a soft cross-fade every 3.5 s
    const box = el('div', 'h2show', big.map((p, i) => `<img src="${p}" alt="" style="animation-delay:${(i * 3.5).toFixed(1)}s">`).join(''));
    box.style.setProperty('--n', big.length);
    intro.prepend(box);
  }
  if (n === '3') {          // 3. the product itself: a small deck that keeps and trashes cards next to the title
    const deck = el('div', 'h3deck');
    intro.append(deck);
    let i = 0;
    const card = p => { const c = document.createElement('div'); c.className = 'h3card'; c.innerHTML = `<img src="${p}" alt=""><b class="ok">✓</b><b class="no">✕</b>`; return c; };
    for (let k = 0; k < 3; k++) deck.prepend(card(pics[(i++) % pics.length]));
    setInterval(() => {
      const top = deck.lastElementChild; if (!top) return;
      top.classList.add(Math.random() < .62 ? 'keep' : 'trash');
      setTimeout(() => top.remove(), 700);
      deck.prepend(card(pics[(i++) % pics.length]));
    }, 1500);
  }
  if (n === '4') {          // 4. colour only: slow washes of the styles' colours, no pictures at all
    intro.prepend(el('div', 'h4wash', '<i></i><i></i><i></i><i></i>'));
  }
  if (n === '5') {          // 5. light and editorial: a cream page, dark type, one slow strip of pictures along the bottom
    intro.append(el('div', 'h5strip', `<div>${[...pics, ...pics].map(p => `<img src="${p}" alt="">`).join('')}</div>`));
  }

  // ROUND 3: 6, 7 and 8 = the swipe deck, less dark (the page takes the colour of the card on top), more going on.
  const CARDS = window.HERO_CARDS || [];
  if (!['6', '7', '8'].includes(n) || !CARDS.length) return;
  const PATTERN = [1, 1, 0, 1, 0, 1, 1, 0, 1];        // keep / trash in a fixed order (no randomness: the same every time)
  function deck(box, onTop, onSwipe, every = 1700) {
    let i = 0, k = 0;
    const make = () => { const c = CARDS[(i++) % CARDS.length], el = document.createElement('div'); el.className = 'hcard'; el._c = c;
      el.innerHTML = `<img src="${c.src}" alt=""><em>${c.name}</em><b class="ok">✓</b><b class="no">✕</b>`; return el; };
    for (let j = 0; j < 3; j++) box.prepend(make());
    onTop(box.lastElementChild._c, true);
    setInterval(() => {
      const top = box.lastElementChild; if (!top) return;
      const keep = PATTERN[(k++) % PATTERN.length] === 1;
      top.classList.add(keep ? 'keep' : 'trash');
      if (onSwipe) onSwipe(top._c, keep);
      const next = top.previousElementSibling; if (next) onTop(next._c);
      setTimeout(() => top.remove(), 750);
      box.prepend(make());
    }, every);
  }
  const card = intro.querySelector('.intro-card'), h1 = intro.querySelector('h1');
  if (n === '6') {          // 6. design 3, more alive: the page glows in the top card's colours, "aesthetic." takes its colour,
                            // and under the deck "Your aesthetic" fills up with what was kept, with a name
    h1.innerHTML = 'Create your<br><span class="acc">aesthetic.</span>';
    const bg = el('div', 'h6bg', '<img alt=""><img alt="">'); intro.prepend(bg);
    const wrap = el('div', 'h6right', '<div class="hdeck"></div><div class="h6board"><small>Your aesthetic</small><div class="h6thumbs"></div><b class="h6name">&nbsp;</b></div>');
    intro.append(wrap);
    const imgs = bg.querySelectorAll('img'); let cur = 0; const kept = [];
    deck(wrap.querySelector('.hdeck'), (c, first) => {
      const nx = imgs[cur ^ 1]; nx.src = c.src; nx.classList.add('on'); imgs[cur].classList.remove('on'); cur ^= 1;
      intro.style.setProperty('--glow', c.glow); intro.style.setProperty('--mid', c.mid);
    }, (c, keep) => {
      if (!keep) return;
      kept.push(c);
      const t = wrap.querySelector('.h6thumbs'), im = document.createElement('img'); im.src = c.src; im.alt = ''; t.append(im);
      requestAnimationFrame(() => im.classList.add('in'));
      while (t.children.length > 6) t.firstElementChild.remove();
      const last = [...new Set(kept.slice(-4).map(x => x.name))].slice(-2);
      const nm = wrap.querySelector('.h6name'); nm.classList.add('swap');
      setTimeout(() => { nm.textContent = last.join(' + '); nm.classList.remove('swap'); }, 180);
    });
  }
  if (n === '7') {          // 7. the app in a phone: the real swipe screen, its ✕ / ✓ buttons press, a kept count; the page colour follows
    const ph = el('div', 'h7phone', `<div class="h7screen"><div class="h7top"><span>Style Build Out</span><span class="h7count">0 kept</span></div>
      <div class="hdeck"></div><div class="h7btns"><i class="no">✕</i><i class="ok">✓</i></div></div>`);
    intro.append(ph);
    let kept = 0;
    deck(ph.querySelector('.hdeck'), c => { intro.style.setProperty('--mid', c.mid); intro.style.setProperty('--glow', c.glow); }, (c, keep) => {
      const b = ph.querySelector(keep ? '.h7btns .ok' : '.h7btns .no'); b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 380);
      if (keep) ph.querySelector('.h7count').textContent = `${++kept} kept`;
    });
  }
  if (n === '8') {          // 8. split screen: the left half is the top card's colour, the right half is the card, full height
    intro.append(el('div', 'h8deck hdeck'));
    deck(intro.querySelector('.h8deck'), c => { intro.style.setProperty('--panel', c.panel); intro.style.setProperty('--glow', c.glow); }, null, 1900);
  }
})();

