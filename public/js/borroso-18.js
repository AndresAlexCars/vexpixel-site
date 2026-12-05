// Pone borrosas en la galería las miniaturas de lo marcado +18. No oculta nada: al abrir el fondo se ve normal en su página.
const SB_URL = 'https://mimwoqvbssiexkstvqbo.supabase.co/rest/v1/adult_wallpapers?select=wallpaper_id';
const SB_KEY = 'sb_publishable_JRWU4J2TrpVF5eahhVBxaA_8JB4633R';

const estilo = document.createElement('style');
estilo.textContent = '.vx-blur-18 { filter: blur(22px) saturate(.85) !important; }';
document.head.appendChild(estilo);

let urls = new Set();

async function cargar() {
  try {
    const filas = await (await fetch(SB_URL, { headers: { apikey: SB_KEY } })).json();
    const adultos = new Set(filas.map((f) => f.wallpaper_id));
    const cab = { headers: { 'X-Client-Id': localStorage.getItem('sakuga.clientId') || 'web' } };
    const [fotos, videos] = await Promise.all([
      fetch('/api/wallpapers', cab).then((r) => r.json()).catch(() => ({ items: [] })),
      fetch('/api/videos', cab).then((r) => r.json()).catch(() => ({ items: [] })),
    ]);
    [...(fotos.items || []), ...(videos.items || [])].forEach((i) => {
      if (!adultos.has(i.id)) return;
      [i.url, i.thumb].filter(Boolean).forEach((u) => urls.add(u));
    });
    aplicar();
  } catch { /* si falla, no se aplica el borroso */ }
}

function aplicar() {
  if (!urls.size) return;
  document.querySelectorAll('img, video').forEach((el) => {
    if (el.closest('#frame, .stage, #settings')) return; // el reproductor de arriba no cambia
    const src = el.getAttribute('src');
    if (src && urls.has(src)) el.classList.add('vx-blur-18');
  });
}

new MutationObserver(() => aplicar()).observe(document.body, { childList: true, subtree: true });
cargar();
