// Descripciones de fondos guardadas en Supabase (no depende del servidor).
// Admin: botón "Descripción" debajo de cada fondo (con ?admin=1 y sesión de administrador).
// Visitantes: la descripción aparece en la página de cada fondo.
import { createClient } from 'https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.57.4/+esm';

const ADMIN_EMAIL = 'jenniferfranco6012@gmail.com';
const sb = createClient(
  'https://mimwoqvbssiexkstvqbo.supabase.co',
  'sb_publishable_JRWU4J2TrpVF5eahhVBxaA_8JB4633R',
  { auth: { persistSession: true, autoRefreshToken: true, storage: window.localStorage,
            lock: async (_n, _t, fn) => await fn() } },
);

async function main() {
  const { data: { session } } = await sb.auth.getSession();
  const esAdmin = !!session && session.user.email === ADMIN_EMAIL;
  const cab = { headers: { 'X-Client-Id': localStorage.getItem('sakuga.clientId') || 'web' } };

  // Lista de fondos: url -> id
  const fotos = await fetch('/api/wallpapers', cab).then((r) => r.json()).catch(() => ({ items: [] }));
  const urlAId = new Map();
  (fotos.items || []).forEach((i) => [i.url, i.thumb].filter(Boolean).forEach((u) => urlAId.set(u, i.id)));

  // Descripciones guardadas
  const { data: filas } = await sb.from('wallpaper_info').select('wallpaper_id, description');
  const desc = new Map((filas || []).map((f) => [f.wallpaper_id, f.description]));

  // Página de un fondo: mostrar la descripción
  if (location.pathname === '/fondo') {
    const id = new URLSearchParams(location.search).get('id');
    const titulo = document.querySelector('.fd-info h1');
    if (id && titulo && desc.get(id) && !document.querySelector('.fd-desc-v2')) {
      const p = document.createElement('p');
      p.className = 'fd-desc-v2';
      p.style.cssText = 'color:#cfd3f5;font-size:15px;line-height:1.5;margin:8px 0 0;';
      p.textContent = desc.get(id);
      titulo.after(p);
    }
  }

  // Galería (solo admin): botón Descripción en cada fondo
  if (esAdmin && new URLSearchParams(location.search).has('admin')) {
    const poner = () => {
      document.querySelectorAll('.wall-card').forEach((card) => {
        if (card.querySelector(':scope > .vx-desc')) return;
        const src = card.querySelector('img')?.getAttribute('src');
        const id = src && urlAId.get(src);
        if (!id) return;
        const b = document.createElement('button');
        b.type = 'button';
        b.className = 'vx-desc';
        b.textContent = desc.get(id) ? 'Editar descripción' : 'Agregar descripción';
        b.style.cssText = 'display:block;width:calc(100% - 24px);margin:0 12px 8px;height:36px;border-radius:10px;border:1px solid #3a4170;background:transparent;color:#cfd3f5;font:inherit;font-size:13px;cursor:pointer;';
        b.addEventListener('click', async (e) => {
          e.preventDefault();
          e.stopPropagation();
          const texto = prompt('Descripción del fondo (máx. 300 caracteres)', desc.get(id) || '');
          if (texto === null) return;
          const limpio = texto.trim().slice(0, 300);
          const { error } = await sb.from('wallpaper_info').upsert({ wallpaper_id: id, description: limpio });
          if (error) { alert('No se pudo guardar: ' + error.message); return; }
          desc.set(id, limpio);
          b.textContent = limpio ? 'Editar descripción' : 'Agregar descripción';
          alert('Guardado.');
        });
        card.appendChild(b);
      });
    };
    poner();
    new MutationObserver(() => poner()).observe(document.body, { childList: true, subtree: true });
  }
}
main();
