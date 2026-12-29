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
  const datos = new Map();
  const idsFotos = new Set((fotos.items || []).map((i) => i.id));
  [...(fotos.items || []), ...(videos.items || [])].forEach((i) => {
    [i.url, i.thumb].filter(Boolean).forEach((u) => urlAId.set(u, i.id));
    datos.set(i.id, i);
  });

  let adultos = new Set();
  async function cargarAdultos() {
    const { data } = await sb.from('adult_wallpapers').select('wallpaper_id');
    adultos = new Set((data || []).map((r) => r.wallpaper_id));
  }

  function ponerCampoDescripcion() {
    const campo = document.querySelector('input[placeholder="Título del fondo"]');
    if (!campo) return;
    if (!document.getElementById('wall-desc')) {
      const d = document.createElement('input');
      d.id = 'wall-desc';
      d.placeholder = 'Descripción (opcional)';
      d.maxLength = 300;
      d.className = campo.className;
      d.style.cssText = campo.style.cssText;
      campo.after(d);
    }
    if (!document.getElementById('wall-grupo')) {
      const lbl = document.createElement('label');
      lbl.style.cssText = 'display:flex;align-items:center;gap:8px;margin:8px 0;font-size:14px;color:#cfd3f5;';
      lbl.innerHTML = '<input type="checkbox" id="wall-grupo"> Publicar las fotos seleccionadas como una sola tarjeta deslizable';
      document.getElementById('wall-desc').after(lbl);
    }
  }

  async function pintar() {
    ponerCampoDescripcion();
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
      const texto = adultos.has(id) ? 'Quitar +18' : 'Marcar +18';
      if (btn.textContent !== texto) btn.textContent = texto;
      if (idsFotos.has(id) && !card.querySelector(':scope > .vx-editar')) {
        const ed = document.createElement('button');
        ed.type = 'button';
        ed.className = 'vx-editar';
        ed.textContent = 'Editar';
        ed.style.cssText = 'display:block;width:calc(100% - 24px);margin:0 12px 8px;height:36px;border-radius:10px;border:1px solid #3a4170;background:transparent;color:#cfd3f5;font:inherit;font-size:13px;cursor:pointer;';
        ed.addEventListener('click', async (e) => {
          e.preventDefault();
          e.stopPropagation();
          const actual = datos.get(id) || {};
          const titulo = prompt('Título del fondo', actual.title || '');
          if (titulo === null) return;
          const descripcion = prompt('Descripción', actual.description || '');
          if (descripcion === null) return;
          const codigo = prompt('Código de administrador');
          if (!codigo) return;
          const r = await fetch(`/api/wallpapers/${encodeURIComponent(id)}/meta`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', 'X-Admin-Code': codigo },
            body: JSON.stringify({ title: titulo, description: descripcion, category: actual.category || '' }),
          });
          const d = await r.json().catch(() => ({}));
          if (!r.ok) { alert(d.error || 'No se pudo guardar.'); return; }
          alert('Guardado. Recarga la página para verlo.');
        });
        card.appendChild(ed);
      }
    });
  }

  await cargarAdultos();
  pintar();
  new MutationObserver(() => pintar()).observe(document.body, { childList: true, subtree: true });
}
iniciar();
