// Temporada navideña: nieve suave sobre la página. No bloquea nada (pointer-events: none).
(() => {
  const c = document.createElement('canvas');
  c.id = 'vx-nieve';
  c.setAttribute('aria-hidden', 'true');
  c.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:9998;';
  document.body.appendChild(c);
  const ctx = c.getContext('2d');
  let w = 0, h = 0, copos = [];
  const cuantos = () => (window.innerWidth < 700 ? 45 : 90);

  function ajustar() {
    w = c.width = window.innerWidth;
    h = c.height = window.innerHeight;
    copos = Array.from({ length: cuantos() }, () => nuevo(true));
  }
  function nuevo(enAlgunLado) {
    return {
      x: Math.random() * w,
      y: enAlgunLado ? Math.random() * h : -10,
      r: 1 + Math.random() * 2.5,
      v: 0.4 + Math.random() * 1.1,
      d: Math.random() * Math.PI * 2,
    };
  }
  function dibujar() {
    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.85)';
    copos.forEach((p) => {
      p.d += 0.01;
      p.y += p.v;
      p.x += Math.sin(p.d) * 0.4;
      if (p.y > h + 5) Object.assign(p, nuevo(false));
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    });
    requestAnimationFrame(dibujar);
  }
  window.addEventListener('resize', ajustar);
  ajustar();
  dibujar();
})();
