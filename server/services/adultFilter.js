// Separa el contenido +18: la galería no recibe fotos ni videos +18.
// La página /adultos los pide con ?adultos=1.
const SB_URL = 'https://mimwoqvbssiexkstvqbo.supabase.co/rest/v1/adult_wallpapers?select=wallpaper_id';
const SB_KEY = 'sb_publishable_JRWU4J2TrpVF5eahhVBxaA_8JB4633R';
let cache = { ids: new Set(), at: 0 };

async function idsAdultos() {
  if (Date.now() - cache.at < 60000) return cache.ids;
  try {
    const r = await fetch(SB_URL, { headers: { apikey: SB_KEY } });
    if (r.ok) {
      const rows = await r.json();
      cache = { ids: new Set(rows.map((x) => x.wallpaper_id)), at: Date.now() };
    }
  } catch { /* si falla, se usa la última lista conocida */ }
  return cache.ids;
}

export async function adultFilter(req, res, next) {
  if (req.method !== 'GET') return next();
  const ruta = req.path;
  if (ruta !== '/api/wallpapers' && ruta !== '/api/videos') return next();
  try {
    const ids = await idsAdultos();
    const soloAdultos = req.query.adultos === '1';
    const json = res.json.bind(res);
    res.json = (body) => {
      if (body && Array.isArray(body.items)) {
        body = { ...body, items: body.items.filter((i) => ids.has(i.id) === soloAdultos) };
      }
      return json(body);
    };
  } catch { /* sigue sin filtrar */ }
  next();
}
