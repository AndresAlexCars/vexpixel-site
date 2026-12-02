// Galería: cuenta vistas (como YouTube) y guarda los me gusta en la cuenta del usuario.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.57.4/+esm';

const sb = createClient(
  'https://mimwoqvbssiexkstvqbo.supabase.co',
  'sb_publishable_JRWU4J2TrpVF5eahhVBxaA_8JB4633R',
  { auth: { persistSession: true, autoRefreshToken: true, storage: window.localStorage,
            lock: async (_n, _t, fn) => await fn() } },
);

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

let mapa = new Map();   // url de imagen -> id del fondo
let videoMapa = new Map(); // url de video -> id del video
let sesion = null;
let mios = new Map();   // id del fondo -> emoji que di

function ponerBotonAdultos() {
  const sbtn = document.getElementById('signin-btn');
  if (!sbtn || document.getElementById('link-18')) return;
  const a = document.createElement('a');
  a.id = 'link-18';
  a.href = '/adultos';
  a.className = 'signin-btn';
  a.textContent = '+18';
  a.style.cssText = 'display:inline-flex;align-items:center;justify-content:center;min-width:64px;height:36px;padding:0 12px;text-decoration:none;';
  sbtn.before(a);
}

async function cargarMapa() {
  try {
    const r = await fetch('/api/wallpapers', { headers: { 'X-Client-Id': clientId() } });
    const { items = [] } = await r.json();
    mapa = new Map();
    items.forEach((w) => {
      if (w.url) mapa.set(w.url, w.id);
      if (w.thumb) mapa.set(w.thumb, w.id);
    });
    const rv = await fetch('/api/videos', { headers: { 'X-Client-Id': clientId() } });
    const { items: vids = [] } = await rv.json();
    videoMapa = new Map();
    vids.forEach((x) => {
      if (x.url) videoMapa.set(x.url, x.id);
      if (x.thumb) videoMapa.set(x.thumb, x.id);
    });
  } catch { /* sin lista no se cuentan vistas */ }
}

// ── Vistas ──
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
      method: 'POST', headers: { 'X-Client-Id': clientId() },
    });
    const d = await r.json();
    if (d.views != null) {
      const tag = [...card.querySelectorAll('.wall-card__tag')].find((t) => t.textContent.includes('👁'));
      if (tag) tag.textContent = `👁 ${d.views} vistas`;
    }
  } catch {}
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

// ── Me gusta de la cuenta ──
function marcarMios() {
  document.querySelectorAll('.wall-grid .wall-card').forEach((card) => {
    const src = card.querySelector('img')?.getAttribute('src');
    const id = src && mapa.get(src);
    const btn = card.querySelector('.wall-react__main');
    if (!btn || !id) return;
    const e = mios.get(id);
    btn.classList.toggle('is-on', !!e);
    btn.textContent = btn.textContent.replace(/^\S+/, e || '♡');
  });
}
async function cargarMios() {
  if (!sesion) { mios = new Map(); marcarMios(); return; }
  const { data } = await sb.from('wallpaper_likes').select('wallpaper_id,emoji').eq('user_id', sesion.user.id);
  mios = new Map((data || []).map((r) => [r.wallpaper_id, r.emoji]));
  marcarMios();
}

document.addEventListener('click', async (e) => {
  const main = e.target.closest('.wall-react__main');
  const opt = e.target.closest('.wall-react__opt');
  if (!main && !opt) return;
  if (!sesion) {
    e.preventDefault();
    e.stopImmediatePropagation();
    alert('Debes iniciar sesión para dar me gusta.');
    location.href = '/?login=1';
    return;
  }
  const card = (main || opt).closest('.wall-card');
  const src = card?.querySelector('img')?.getAttribute('src');
  const id = src && mapa.get(src);
  if (!id) return;
  try {
    if (main && mios.get(id)) {
      await sb.from('wallpaper_likes').delete().eq('user_id', sesion.user.id).eq('wallpaper_id', id).throwOnError();
      mios.delete(id);
    } else {
      const emoji = opt ? opt.querySelector('span').textContent : '👍';
      await sb.from('wallpaper_likes').upsert({ user_id: sesion.user.id, wallpaper_id: id, emoji }).throwOnError();
      mios.set(id, emoji);
    }
    marcarMios();
  } catch (err) {
    alert('No se pudo guardar tu me gusta: ' + (err?.message || err));
  }
}, true);

// ── Vigilancia de tarjetas nuevas ──
let adultos = new Set();
async function cargarAdultos() {
  try {
    const { data } = await sb.from('adult_wallpapers').select('wallpaper_id');
    adultos = new Set((data || []).map((r) => r.wallpaper_id));
  } catch {}
}
// Busca la tarjeta que contiene el elemento: la clase conocida, o el elemento hijo de una lista/cuadrícula
function tarjetaDe(el) {
  const conocida = el.closest('.wall-card, .thumb, .video-card, .vid-card, article, li');
  if (conocida) return conocida;
  let n = el;
  for (let i = 0; i < 5 && n.parentElement && n.parentElement !== document.body; i++) {
    if (n.parentElement.children.length >= 2 && n.parentElement.clientWidth > 0) return n;
    n = n.parentElement;
  }
  return null;
}

function marcarAdultos() {
  document.querySelectorAll('img, video, source').forEach((el) => {
    if (el.closest('#frame, .stage, .create, #settings, #adultos-no')) return; // no tocar el reproductor de arriba
    const src = el.getAttribute('src');
    if (!src) return;
    const id = mapa.get(src) || videoMapa.get(src);
    if (!id || !adultos.has(id)) return;
    const tarjeta = tarjetaDe(el);
    if (tarjeta) tarjeta.classList.add('vx-adult-hidden');
  });
}

// Solo para administrador (?admin=1): muestra el ID de cada tarjeta para poder marcarlo como +18
function mostrarIds() {
  if (!new URLSearchParams(location.search).has('admin')) return;
  document.querySelectorAll('.wall-grid .wall-card').forEach((card) => {
    if (card.querySelector('.vx-id')) return;
    const src = card.querySelector('img, video, source')?.getAttribute('src');
    const id = src && (mapa.get(src) || videoMapa.get(src));
    if (!id) return;
    const etiqueta = document.createElement('small');
    etiqueta.className = 'vx-id';
    etiqueta.textContent = 'ID: ' + id;
    etiqueta.style.cssText = 'display:block;margin-top:6px;font-size:11px;opacity:.8;word-break:break-all;user-select:all;';
    card.appendChild(etiqueta);
  });
}

// Video destacado (arriba de la galería): borroso con aviso, pero sigue reproduciéndose
function marcarVideosDestacados() {
  document.querySelectorAll('video').forEach((v) => {
    if (v.closest('.wall-grid') || v._adultoChecked) return;
    const src = v.currentSrc || v.getAttribute('src');
    const id = src && videoMapa.get(src);
    if (!id || !adultos.has(id)) return;
    v._adultoChecked = true;
    v.style.filter = 'blur(22px) saturate(.85)';
    const cont = v.parentElement;
    if (!cont) return;
    if (getComputedStyle(cont).position === 'static') cont.style.position = 'relative';
    const aviso = document.createElement('div');
    aviso.className = 'adult-gate';
    aviso.style.pointerEvents = 'none';
    aviso.innerHTML = '<div><p>Esta imagen contiene 18+. ¿Quieres verlo?</p><button type="button">Ver</button></div>';
    const boton = aviso.querySelector('button');
    boton.style.pointerEvents = 'auto';
    boton.addEventListener('click', (e) => {
      e.stopPropagation();
      location.href = '/adultos';
    });
    cont.appendChild(aviso);
  });
}

function escanear() {
  document.querySelectorAll('.wall-grid .wall-card').forEach((card) => {
    if (!card._vigilada) { card._vigilada = true; observador.observe(card); }
  });
  marcarAdultos();
  marcarVideosDestacados();
  marcarMios();
  mostrarIds();
}
let t = null;
new MutationObserver(() => { clearTimeout(t); t = setTimeout(escanear, 150); })
  .observe(document.body, { childList: true, subtree: true });

sb.auth.onAuthStateChange(async (_e, s) => { sesion = s; await cargarMios(); });
(async () => {
  const { data } = await sb.auth.getSession();
  sesion = data.session;
  ponerBotonAdultos();
  await cargarMapa();
  await cargarAdultos();
  await cargarMios();
  escanear();
})();
