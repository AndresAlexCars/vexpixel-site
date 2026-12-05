// Botón "Marcar +18 / Quitar +18" en cada tarjeta. Solo se ve con ?admin=1 y sesión del administrador.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.57.4/+esm';

const ADMIN_EMAIL = 'jenniferfranco6012@gmail.com';
const sb = createClient(
  'https://mimwoqvbssiexkstvqbo.supabase.co',
  'sb_publishable_JRWU4J2TrpVF5eahhVBxaA_8JB4633R',
  { auth: { persistSession: true, autoRefreshToken: true, storage: window.localStorage,
            lock: async (_n, _t, fn) => await fn() } },
);

async function iniciar() {
  if (!new URLSearchParams(location.search).has('admin')) return;
  const { data: { session } } = await sb.auth.getSession();
  if (!session || session.user.email !== ADMIN_EMAIL) return;

  const cab = { headers: { 'X-Client-Id': localStorage.getItem('sakuga.clientId') || 'web' } };
  const [fotos, videos] = await Promise.all([
    fetch('/api/wallpapers', cab).then((r) => r.json()).catch(() => ({ items: [] })),
    fetch('/api/videos', cab).then((r) => r.json()).catch(() => ({ items: [] })),
  ]);
  const urlAId = new Map();
  [...(fotos.items || []), ...(videos.items || [])].forEach((i) => {
    [i.url, i.thumb].filter(Boolean).forEach((u) => urlAId.set(u, i.id));
  });

  let adultos = new Set();
  async function cargarAdultos() {
    const { data } = await sb.from('adult_wallpapers').select('wallpaper_id');
    adultos = new Set((data || []).map((r) => r.wallpaper_id));
  }

  async function pintar() {
    document.querySelectorAll('.wall-card, .video-card, .vid-card').forEach((card) => {
      const src = card.querySelector('img, video, source')?.getAttribute('src');
      const id = src && urlAId.get(src);
      if (!id) return;
      let btn = card.querySelector(':scope > .vx-admin-18');
      if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'vx-admin-18';
        btn.style.cssText = 'display:block;width:calc(100% - 24px);margin:8px 12px;height:36px;border-radius:10px;border:1px solid #8b3a4a;background:transparent;color:#ff9aaa;font:inherit;font-size:13px;cursor:pointer;';
        btn.addEventListener('click', async (e) => {
          e.preventDefault();
          e.stopPropagation();
          const marcado = adultos.has(id);
          const r = marcado
            ? await sb.from('adult_wallpapers').delete().eq('wallpaper_id', id)
            : await sb.from('adult_wallpapers').insert({ wallpaper_id: id });
          if (r.error) { alert('No se pudo: ' + r.error.message); return; }
          await cargarAdultos();
          pintar();
        });
        card.appendChild(btn);
      }
      btn.textContent = adultos.has(id) ? 'Quitar +18' : 'Marcar +18';
    });
  }

  await cargarAdultos();
  pintar();
  new MutationObserver(() => pintar()).observe(document.body, { childList: true, subtree: true });
}
iniciar();
