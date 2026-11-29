// Página de un fondo (/fondo?id=...): imagen grande, descargar y compartir. Marca el fondo como visto.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.57.4/+esm';
const sb = createClient('https://mimwoqvbssiexkstvqbo.supabase.co', 'sb_publishable_JRWU4J2TrpVF5eahhVBxaA_8JB4633R', { auth: { persistSession: false } });
const root = document.getElementById('fondo-root');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const KIND = { pc: 'PC · Horizontal', movil: 'Móvil · Vertical' };
const CLAVE_VISTOS = 'vx-vistos';
const CLAVE_CLIENTE = 'sakuga.clientId';
function clientId() {
  try {
    let id = localStorage.getItem(CLAVE_CLIENTE);
    if (!id) { id = crypto.randomUUID(); localStorage.setItem(CLAVE_CLIENTE, id); }
    return id;
  } catch { return crypto.randomUUID(); }
}

function marcarVisto(url) {
  let lista = [];
  try { lista = JSON.parse(localStorage.getItem(CLAVE_VISTOS) || '[]'); } catch { lista = []; }
  if (!lista.includes(url)) lista.push(url);
  if (lista.length > 1000) lista = lista.slice(-1000);
  try { localStorage.setItem(CLAVE_VISTOS, JSON.stringify(lista)); } catch {}
}

async function iniciar() {
  const id = new URLSearchParams(location.search).get('id');
  if (!id) { root.innerHTML = '<p class="pp-empty">Fondo no encontrado.</p>'; return; }
  try {
    const res = await fetch('/api/wallpapers', { headers: { 'X-Client-Id': clientId() } });
    const { items = [] } = await res.json();
    const item = items.find((w) => w.id === id);
    if (!item) { root.innerHTML = '<p class="pp-empty">Fondo no encontrado.</p>'; return; }

    document.title = `${item.title || 'Fondo'} · VexPixel`;
    marcarVisto(item.url);
    root.innerHTML = `
      <section class="fd">
        <div class="fd-img ${item.kind === 'pc' ? 'fd-pc' : 'fd-movil'}">
          <img src="${esc(item.url)}" alt="${esc(item.title)}">
        </div>
        <div class="fd-info">
          <h1>${esc(item.title)}</h1>
          <p class="fd-kind">${esc(KIND[item.kind] || '')}</p>
          <div class="fd-actions">
            <a class="pv-btn pv-btn-main" href="${esc(item.url)}" download="${esc(item.downloadName || '')}">Descargar original</a>
            <button type="button" class="pv-btn" id="fd-share">Compartir</button>
          </div>
        </div>
      </section>`;

    const { data: marcado } = await sb.from('adult_wallpapers').select('wallpaper_id').eq('wallpaper_id', item.id).maybeSingle();
    if (marcado) {
      const caja = root.querySelector('.fd-img');
      caja.classList.add('is-adult');
      const aviso = document.createElement('div');
      aviso.className = 'adult-gate';
      aviso.innerHTML = '<div><p>Esta imagen contiene 18+. ¿Quieres verlo?</p><button type="button">Ver</button></div>';
      aviso.querySelector('button').addEventListener('click', () => { caja.classList.remove('is-adult'); aviso.remove(); });
      caja.appendChild(aviso);
    }

    document.getElementById('fd-share').addEventListener('click', async () => {
      const link = `${location.origin}/fondo?id=${item.id}`;
      try {
        if (navigator.share) await navigator.share({ title: item.title, url: link });
        else { await navigator.clipboard.writeText(link); alert('Enlace copiado.'); }
      } catch {}
    });
  } catch {
    root.innerHTML = '<p class="pp-error">No se pudo cargar el fondo.</p>';
  }
}
iniciar();
