// Sección +18: solo fotos y videos marcados como +18.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.57.4/+esm';

const sb = createClient('https://mimwoqvbssiexkstvqbo.supabase.co', 'sb_publishable_JRWU4J2TrpVF5eahhVBxaA_8JB4633R', {
  auth: { persistSession: true, autoRefreshToken: true, storage: window.localStorage, lock: async (_n, _t, fn) => await fn() },
});
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const CLAVE_CLIENTE = 'sakuga.clientId';
function clientId() {
  try {
    let id = localStorage.getItem(CLAVE_CLIENTE);
    if (!id) { id = crypto.randomUUID(); localStorage.setItem(CLAVE_CLIENTE, id); }
    return id;
  } catch { return crypto.randomUUID(); }
}

async function iniciar() {
  const { data: { session } } = await sb.auth.getSession();
  if (!session) {
    document.querySelector('main').innerHTML = `
      <div class="pp-card">
        <p>Para ver el contenido +18 primero inicia sesión.</p>
        <a class="pv-btn pv-btn-main pp-btn" href="/?login=1">Iniciar sesión</a>
      </div>`;
    return;
  }
  if (sessionStorage.getItem('vx-18-ok') !== '1') {
    document.querySelector('main').innerHTML = `
      <div class="pp-card">
        <p>¿Quieres ver contenido +18?</p>
        <div class="ad-confirm">
          <button type="button" class="pv-btn pv-btn-main" id="ad-si">Sí, mostrar</button>
          <a class="pv-btn" href="/">No, volver</a>
        </div>
      </div>`;
    document.getElementById('ad-si').addEventListener('click', () => {
      sessionStorage.setItem('vx-18-ok', '1');
      location.reload();
    });
    return;
  }
  const h = { headers: { 'X-Client-Id': clientId() } };
  const [w, v, m] = await Promise.all([
    fetch('/api/wallpapers?adultos=1', h).then((r) => r.json()).catch(() => ({ items: [] })),
    fetch('/api/videos?adultos=1', h).then((r) => r.json()).catch(() => ({ items: [] })),
    sb.from('adult_wallpapers').select('wallpaper_id'),
  ]);
  const marcados = new Set((m.data || []).map((r) => r.wallpaper_id));

  const fotos = (w.items || []).filter((x) => marcados.has(x.id));
  const videos = (v.items || []).filter((x) => marcados.has(x.id));

  const aviso = '<div class="adult-gate"><div><p>Esta imagen contiene 18+. ¿Quieres verlo?</p><button type="button">Ver</button></div></div>';

  const fotosEl = document.getElementById('ad-fotos');
  fotosEl.innerHTML = fotos.length
    ? fotos.map((f) => `
      <div class="ad-card is-adult">
        <div class="ad-media"><img alt="" src="${esc(f.url)}">${aviso}</div>
        <a href="/fondo?id=${esc(f.id)}">${esc(f.title)}</a>
      </div>`).join('')
    : '<p class="pv-empty">No hay fotos +18.</p>';

  const videosEl = document.getElementById('ad-videos');
  videosEl.innerHTML = videos.length
    ? videos.map((x) => `
      <div class="ad-vid is-adult">
        <div class="ad-media"><video controls preload="metadata" src="${esc(x.url)}"></video>${aviso}</div>
        <p>${esc(x.title)}</p>
      </div>`).join('')
    : '<p class="pv-empty">No hay videos +18.</p>';

  // Botón Ver: quita el borroso de esa tarjeta
  document.querySelectorAll('.is-adult .adult-gate button').forEach((b) => b.addEventListener('click', () => {
    const card = b.closest('.is-adult');
    card.classList.remove('is-adult');
    card.querySelector('.adult-gate').remove();
  }));
}
iniciar();
