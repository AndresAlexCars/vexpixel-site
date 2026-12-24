// Muestra en una página de categoría los fondos cuyo campo "category" coincide.
// Excluye los +18 para que estas páginas sean seguras para Google.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.57.4/+esm';

const sb = createClient(
  'https://mimwoqvbssiexkstvqbo.supabase.co',
  'sb_publishable_JRWU4J2TrpVF5eahhVBxaA_8JB4633R',
  { auth: { persistSession: false } },
);

async function main() {
  const categoria = (document.body.dataset.cat || '').toLowerCase().trim();
  const grid = document.getElementById('grid');
  const vacio = document.getElementById('vacio');
  if (!categoria) return;

  const cab = { headers: { 'X-Client-Id': localStorage.getItem('sakuga.clientId') || 'web' } };
  const data = await fetch('/api/wallpapers', cab).then((r) => r.json()).catch(() => ({ items: [] }));
  const { data: adultos } = await sb.from('adult_wallpapers').select('wallpaper_id');
  const adultosSet = new Set((adultos || []).map((a) => a.wallpaper_id));

  const items = (data.items || []).filter((i) =>
    !adultosSet.has(i.id) && (i.category || '').toLowerCase().includes(categoria));

  if (!items.length) { vacio.hidden = false; return; }
  grid.innerHTML = items.map((i) =>
    `<a href="/fondo?id=${encodeURIComponent(i.id)}"><img src="${i.thumb || i.url}" alt="${(i.title || 'Fondo').replace(/"/g, '')} - ${categoria}" loading="lazy"><span>${(i.title || 'Fondo').replace(/</g, '')}</span></a>`
  ).join('');
}
main();
