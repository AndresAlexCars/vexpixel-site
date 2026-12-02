// Oculta en la galería (Wallpaper y Videos Beta) todo lo marcado +18.
// Solo aparece en la página /adultos.
const SB_URL = 'https://mimwoqvbssiexkstvqbo.supabase.co/rest/v1/adult_wallpapers?select=wallpaper_id';
const SB_KEY = 'sb_publishable_JRWU4J2TrpVF5eahhVBxaA_8JB4633R';

let adultos = new Set();
let urlsAdultos = new Set();

async function cargar() {
  try {
    const r = await fetch(SB_URL, { headers: { apikey: SB_KEY } });
    const filas = await r.json();
    adultos = new Set(filas.map((f) => f.wallpaper_id));
  } catch { return; }

  const cabecera = { headers: { 'X-Client-Id': localStorage.getItem('sakuga.clientId') || 'web' } };
  const [fotos, videos] = await Promise.all([
    fetch('/api/wallpapers', cabecera).then((x) => x.json()).catch(() => ({ items: [] })),
    fetch('/api/videos', cabecera).then((x) => x.json()).catch(() => ({ items: [] })),
  ]);
  [...(fotos.items || []), ...(videos.items || [])].forEach((i) => {
    if (!adultos.has(i.id)) return;
    [i.url, i.thumb].filter(Boolean).forEach((u) => urlsAdultos.add(u));
  });
  ocultar();
}

function ocultar() {
  if (!urlsAdultos.size) return;
  document.querySelectorAll('img, video, source').forEach((el) => {
    if (el.closest('#adultos-no, #frame, .stage, #settings')) return;
    const src = el.getAttribute('src');
    if (!src || !urlsAdultos.has(src)) return;
    const tarjeta = el.closest('.wall-card, .thumb, .video-card, .vid-card') || el;
    tarjeta.style.setProperty('display', 'none', 'important');
  });
}

new MutationObserver(() => ocultar()).observe(document.body, { childList: true, subtree: true });
cargar();
