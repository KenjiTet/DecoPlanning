// Agrandir une photo au clic (flèches, clavier et balayage pour passer à la suivante)
(function () {
  const css = document.createElement('style');
  css.textContent = `.photos img{cursor:zoom-in}
.zoom{position:fixed;inset:0;background:rgba(0,0,0,.92);display:flex;align-items:center;justify-content:center;z-index:10;cursor:zoom-out}
.zoom img{max-width:100%;max-height:100%;object-fit:contain}
.zoom .x{position:absolute;top:14px;right:16px;color:#fff;font-size:15px;cursor:pointer}
.zoom .nav{position:absolute;bottom:16px;color:#fff;font-size:15px;padding:8px 16px;cursor:pointer;user-select:none}
.zoom .prev{left:8px} .zoom .next{right:8px}`;
  document.head.append(css);

  document.addEventListener('click', e => {
    const img = e.target.closest('.photos img');
    if (!img) return;
    e.preventDefault();
    const list = [...img.closest('.photos').querySelectorAll('img')];
    let i = list.indexOf(img);
    const z = document.createElement('div'); z.className = 'zoom';
    const big = document.createElement('img');
    const x = document.createElement('span'); x.className = 'x'; x.textContent = 'Fermer';
    z.append(big, x);
    const showAt = n => { i = (n + list.length) % list.length; big.src = list[i].src; };
    if (list.length > 1) {
      const p = document.createElement('span'); p.className = 'nav prev'; p.textContent = 'Précédente';
      const n = document.createElement('span'); n.className = 'nav next'; n.textContent = 'Suivante';
      p.onclick = ev => { ev.stopPropagation(); showAt(i - 1); };
      n.onclick = ev => { ev.stopPropagation(); showAt(i + 1); };
      z.append(p, n);
      let sx = null;
      z.addEventListener('touchstart', ev => sx = ev.touches[0].clientX, { passive: true });
      z.addEventListener('touchend', ev => {
        if (sx === null) return;
        const dx = ev.changedTouches[0].clientX - sx;
        if (Math.abs(dx) > 50) showAt(i + (dx < 0 ? 1 : -1));
        sx = null;
      });
    }
    const close = () => { z.remove(); document.removeEventListener('keydown', key); };
    const key = ev => {
      if (ev.key === 'Escape') close();
      if (ev.key === 'ArrowRight') showAt(i + 1);
      if (ev.key === 'ArrowLeft') showAt(i - 1);
    };
    z.addEventListener('click', ev => { if (ev.target === z || ev.target === x || ev.target === big) close(); });
    document.addEventListener('keydown', key);
    showAt(i);
    document.body.append(z);
  });
})();
