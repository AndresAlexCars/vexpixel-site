// Cuenta vistas como YouTube: si el fondo se ve en pantalla un momento, suma una vista y actualiza el número.
const CLAVE_CLIENTE = 'sakuga.clientId';
const CLAVE_CONTADOS = 'vx-contados';
const SEGUNDOS_VISTO = 1500;

function clientId() {
  try {
    let id = localStorage.getItem(CLAVE_CLIENTE);
    if (!id) { id = crypto.randomUUID(); localStorage.setItem(CLAVE_CLIENTE, id); }
    return id;
  } catch { return crypto.randomUUID(); }
}

let mapa = new Map(); // url de imagen -> id del fondo

async function cargarMapa() {
  try {
    const r = await fetch('/api/wallpapers', { headers: { 'X-Client-Id': clientId() } });
    const { items = [] } = await r.json();
    mapa = new Map(items.map((w) => [w.url, w.id]));
  } catch { /* sin lista, no se cuentan vistas */ }
}

function contados() {
  try { return new Set(JSON.parse(localStorage.getItem(CLAVE_CONTADOS) || '[]')); } catch { return new Set(); }
}
function guardarContado(id) {
  const s = contados();
  s.add(id);
  try { localStorage.setItem(CLAVE_CONTADOS, JSON.stringify([...s].slice(-3000))); } catch {}
}

async function contar(card, id) {
  if (contados().has(id)) return;
  guardarContado(id);
  try {
    const r = await fetch(`/api/wallpapers/${encodeURIComponent(id)}/view`, {
      method: 'POST',
      headers: { 'X-Client-Id': clientId() },
    });
    const d = await r.json();
    if (d.views != null) {
      const tag = [...card.querySelectorAll('.wall-card__tag')].find((t) => t.textContent.includes('👁'));
      if (tag) tag.textContent = `👁 ${d.views} vistas`;
    }
  } catch { /* si falla, se intenta la próxima vez */ }
}

const observador = new IntersectionObserver((entradas) => {
  entradas.forEach((e) => {
    const card = e.target;
    clearTimeout(card._vistaT);
    if (!e.isIntersecting) return;
    card._vistaT = setTimeout(() => {
      const src = card.querySelector('img')?.getAttribute('src');
      const id = src && mapa.get(src);
      if (id) contar(card, id);
    }, SEGUNDOS_VISTO);
  });
}, { threshold: 0.6 });

function escanear() {
  document.querySelectorAll('.wall-grid .wall-card').forEach((card) => {
    if (!card._vigilada) {
      card._vigilada = true;
      observador.observe(card);
    }
  });
}

let t = null;
new MutationObserver(() => { clearTimeout(t); t = setTimeout(escanear, 150); })
  .observe(document.body, { childList: true, subtree: true });

cargarMapa().then(escanear);
