// Sección +18: solo fotos y videos marcados como +18.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.57.4/+esm';

const sb = createClient('https://mimwoqvbssiexkstvqbo.supabase.co', 'sb_publishable_JRWU4J2TrpVF5eahhVBxaA_8JB4633R', { auth: { persistSession: false } });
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
  const h = { headers: { 'X-Client-Id': clientId() } };
  const [w, v, m] = await Promise.all([
    fetch('/api/wallpapers', h).then((r) => r.json()).catch(() => ({ items: [] })),
    fetch('/api/videos', h).then((r) => r.json()).catch(() => ({ items: [] })),
    sb.from('adult_wallpapers').select('wallpaper_id'),
  ]);
  const marcados = new Set((m.data || []).map((r) => r.wallpaper_id));

  const fotos = (w.items || []).filter((x) => marcados.has(x.id));
  const videos = (v.items || []).filter((x) => marcados.has(x.id));

  document.getElementById('ad-fotos').innerHTML = fotos.length
    ? fotos.map((f) => `<a class="ad-card" href="/fondo?id=${esc(f.id)}"><img alt="" src="${esc(f.url)}"><span>${esc(f.title)}</span></a>`).join('')
    : '<p class="pv-empty">No hay fotos +18.</p>';

  document.getElementById('ad-videos').innerHTML = videos.length
    ? videos.map((x) => `<div class="ad-vid"><video controls preload="metadata" src="${esc(x.url)}"></video><p>${esc(x.title)}</p></div>`).join('')
    : '<p class="pv-empty">No hay videos +18.</p>';
}
iniciar();
