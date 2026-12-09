// Feed deslizable estilo Instagram para VexPixel.
// Mezcla fondos (imágenes) y videos en una sola tira vertical: cada uno ocupa la
// pantalla, se desliza con el dedo y los videos se reproducen solos al quedar a la vista.
// No toca el resto del sitio: se monta encima y se cierra sin recargar.

const API_WALLPAPERS = '/api/wallpapers';
const API_VIDEOS = '/api/videos';
const CLAVE_CLIENTE = 'sakuga.clientId';
const CLAVE_CODIGO = 'sakuga.accessCode';

// Lista de fondos +18 (misma fuente que usa el sitio). Si falla, no se filtra.
const SB_ADULTOS = 'https://mimwoqvbssiexkstvqbo.supabase.co/rest/v1/adult_wallpapers?select=wallpaper_id';
const SB_KEY = 'sb_publishable_JRWU4J2TrpVF5eahhVBxaA_8JB4633R';

// ---------- utilidades ----------

function nuevoUuid() {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

function idCliente() {
  try {
    let id = localStorage.getItem(CLAVE_CLIENTE);
    if (!id) {
      id = nuevoUuid();
      localStorage.setItem(CLAVE_CLIENTE, id);
    }
    return id;
  } catch {
    return nuevoUuid();
  }
}

function el(tag, props = {}, ...hijos) {
  const nodo = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') nodo.className = v;
    else if (k === 'dataset') Object.assign(nodo.dataset, v);
    else if (k === 'text') nodo.textContent = v;
    else if (k in nodo) nodo[k] = v;
    else nodo.setAttribute(k, v);
  }
  for (const h of hijos) if (h) nodo.append(h);
  return nodo;
}

async function pedir(url, opciones = {}) {
  const headers = { 'x-client-id': idCliente() };
  try {
    const codigo = localStorage.getItem(CLAVE_CODIGO);
    if (codigo) headers['x-access-code'] = codigo;
  } catch { /* sin almacenamiento */ }
  const res = await fetch(url, { ...opciones, headers: { ...headers, ...(opciones.headers || {}) } });
  if (!res.ok) throw new Error(`Error ${res.status}`);
  return res.json();
}

async function idsAdultos() {
  try {
    const res = await fetch(SB_ADULTOS, { headers: { apikey: SB_KEY } });
    if (!res.ok) return new Set();
    const filas = await res.json();
    return new Set(filas.map((f) => f.wallpaper_id));
  } catch {
    return new Set();
  }
}

// ---------- datos ----------

function esVideoDescargable(v) {
  return Boolean(v.url) && !v.youtubeId && !v.streamableId;
}

async function cargarElementos() {
  const [fondos, videos, adultos] = await Promise.all([
    pedir(API_WALLPAPERS).catch(() => ({ items: [] })),
    pedir(API_VIDEOS).catch(() => ({ items: [] })),
    idsAdultos(),
  ]);

  const imagenes = (fondos.items || [])
    .filter((f) => f.url)
    .map((f) => ({
      id: f.id,
      tipo: 'imagen',
      titulo: f.title || 'Fondo',
      meta: [f.kind === 'pc' ? 'PC' : 'Móvil', f.category].filter(Boolean).join(' · '),
      url: f.url,
      descarga: f.downloadName || `vexpixel-${f.id.slice(0, 8)}.jpg`,
      fecha: f.createdAt || '',
      enlace: `/fondo?id=${encodeURIComponent(f.id)}`,
    }));

  const clips = (videos.items || [])
    .filter((v) => v.url || v.youtubeId || v.streamableId)
    .map((v) => ({
      id: v.id,
      tipo: 'video',
      titulo: v.title || 'Video',
      meta: [v.orientation === 'vertical' ? 'Vertical' : 'Horizontal', v.duration ? `${Math.round(v.duration)}s` : '']
        .filter(Boolean)
        .join(' · '),
      url: esVideoDescargable(v) ? v.url : '',
      youtubeId: v.youtubeId || '',
      streamableId: v.streamableId || '',
      descarga: v.downloadName || '',
      fecha: v.createdAt || '',
      enlace: '',
    }));

  return [...imagenes, ...clips]
    .filter((i) => !adultos.has(i.id))
    .sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)));
}

// ---------- reproductor de cada diapositiva ----------

// play() devuelve una promesa en navegadores modernos, pero no en todos los
// entornos (o la política de autoplay la rechaza): se atiende sin romper nada.
function reproducir(video) {
  const intento = video.play();
  if (intento && typeof intento.catch === 'function') intento.catch(() => {});
}

function crearMedia(item) {
  if (item.tipo === 'imagen') {
    return el('img', {
      class: 'vxp-media vxp-media--imagen',
      src: item.url,
      alt: item.titulo,
      loading: 'lazy',
      decoding: 'async',
    });
  }

  if (item.url) {
    const video = el('video', {
      class: 'vxp-media vxp-media--video',
      muted: true,
      loop: true,
      playsInline: true,
      preload: 'none',
      controls: false,
      dataset: { fuente: item.url },
    });
    const aviso = el('button', { class: 'vxp-play', type: 'button', 'aria-label': 'Reproducir', hidden: true }, '▶');
    aviso.addEventListener('click', () => {
      reproducir(video);
      aviso.hidden = true;
    });
    video.addEventListener('playing', () => {
      aviso.hidden = true;
    });
    video.addEventListener('error', () => {
      aviso.hidden = true;
    });
    const envoltorio = el('div', { class: 'vxp-video-caja' }, video, aviso);
    envoltorio.dataset.aviso = '1';
    return envoltorio;
  }

  // YouTube o Streamable: se monta el iframe solo cuando la diapositiva está a la vista.
  const contenedor = el('div', { class: 'vxp-embed' });
  contenedor.dataset.youtube = item.youtubeId;
  contenedor.dataset.streamable = item.streamableId;
  return contenedor;
}

function montarEmbed(contenedor) {
  if (contenedor.dataset.montado === '1') return;
  const yt = contenedor.dataset.youtube;
  const st = contenedor.dataset.streamable;
  const src = st
    ? `https://streamable.com/e/${encodeURIComponent(st)}?autoplay=1&muted=1`
    : `https://www.youtube-nocookie.com/embed/${encodeURIComponent(yt)}?autoplay=1&mute=1&playsinline=1&rel=0`;
  const marco = el('iframe', {
    class: 'vxp-media vxp-media--embed',
    src,
    title: 'Video',
    allow: 'autoplay; encrypted-media; picture-in-picture',
    allowFullscreen: true,
    frameBorder: '0',
  });
  contenedor.replaceChildren(marco);
  contenedor.dataset.montado = '1';
}

function desmontarEmbed(contenedor) {
  if (contenedor.dataset.montado !== '1') return;
  contenedor.replaceChildren();
  contenedor.dataset.montado = '0';
}

// ---------- control del feed ----------

let estado = null;

function activar(slide, item) {
  const video = slide.querySelector('video');
  if (video) {
    if (!video.src) {
      video.src = video.dataset.fuente;
      // Un frame al inicio sirve de miniatura mientras carga.
      video.currentTime = 0.1;
    }
    const intento = video.play();
    if (intento && typeof intento.catch === 'function') {
      intento.catch(() => {
        const aviso = slide.querySelector('.vxp-play');
        if (aviso) aviso.hidden = false;
      });
    }
  }
  const embed = slide.querySelector('.vxp-embed');
  if (embed) montarEmbed(embed);
  slide.dataset.activo = '1';
  actualizarContador(item);
}

function desactivar(slide) {
  const video = slide.querySelector('video');
  if (video && !video.paused) video.pause();
  const embed = slide.querySelector('.vxp-embed');
  if (embed) desmontarEmbed(embed);
  slide.dataset.activo = '0';
}

function actualizarContador(item) {
  if (!estado) return;
  estado.contador.textContent = `${estado.indiceActual + 1} / ${estado.items.length}`;
  estado.titulo.textContent = item ? item.titulo : '';
  estado.meta.textContent = item ? item.meta : '';
}

function crearSlide(item, indice) {
  const slide = el('section', {
    class: 'vxp-slide',
    dataset: { indice: String(indice), tipo: item.tipo },
    'aria-label': `${item.titulo} (${indice + 1} de ${estado.items.length})`,
  });

  const media = crearMedia(item);
  slide.append(media);

  const pie = el('div', { class: 'vxp-pie' });
  if (item.enlace) {
    pie.append(el('a', { class: 'vxp-accion', href: item.enlace, text: 'Ver en el sitio' }));
  }
  if (item.descarga && (item.url || item.tipo === 'imagen')) {
    pie.append(el('a', {
      class: 'vxp-accion vxp-accion--principal',
      href: item.url,
      download: item.descarga,
      rel: 'noopener',
      text: 'Descargar',
    }));
  }
  if (item.tipo === 'video' && item.url) {
    const botonSonido = el('button', { class: 'vxp-accion', type: 'button', text: 'Sonido' });
    botonSonido.addEventListener('click', () => {
      const v = slide.querySelector('video');
      if (!v) return;
      v.muted = !v.muted;
      botonSonido.textContent = v.muted ? 'Sonido' : 'Silenciar';
    });
    pie.append(botonSonido);
  }
  slide.append(pie);

  const info = el('div', { class: 'vxp-info' },
    el('p', { class: 'vxp-info__titulo', text: item.titulo }),
    item.meta ? el('p', { class: 'vxp-info__meta', text: item.meta }) : null,
  );
  slide.append(info);

  return slide;
}

function observar() {
  const opciones = { root: estado.contenedor, threshold: 0.6 };
  if (typeof IntersectionObserver === 'undefined') {
    // Sin soporte: se activa solo la primera y se deja navegar a mano.
    const primera = estado.slides[0];
    if (primera) activar(primera, estado.items[0]);
    return;
  }
  estado.observador = new IntersectionObserver((entradas) => {
    for (const entrada of entradas) {
      const indice = Number(entrada.target.dataset.indice);
      if (entrada.isIntersecting) {
        estado.indiceActual = indice;
        activar(entrada.target, estado.items[indice]);
      } else {
        desactivar(entrada.target);
      }
    }
  }, opciones);
  estado.slides.forEach((s) => estado.observador.observe(s));
}

async function abrirFeed() {
  if (estado) return;
  const anterior = document.getElementById('vxp-feed');
  if (anterior) anterior.remove();

  const contenedor = el('div', { class: 'vxp-feed', id: 'vxp-feed', role: 'dialog', 'aria-label': 'Feed de fondos y videos' });
  const progreso = el('div', { class: 'vxp-progreso' }, el('span'));
  const contador = el('span', { class: 'vxp-contador', text: 'Cargando…' });
  const titulo = el('p', { class: 'vxp-cabecera__titulo', text: '' });
  const meta = el('p', { class: 'vxp-cabecera__meta', text: '' });
  const cerrar = el('button', { class: 'vxp-cerrar', type: 'button', 'aria-label': 'Cerrar' }, '✕');
  const cabecera = el('div', { class: 'vxp-cabecera' }, progreso, el('div', { class: 'vxp-cabecera__fila' }, contador, cerrar));
  const pista = el('div', { class: 'vxp-pista' }, 'Desliza hacia arriba · desliza para cerrar');
  const escenario = el('div', { class: 'vxp-escenario' });
  contenedor.append(cabecera, escenario, pista);
  contenedor.append(el('div', { class: 'vxp-pie-fijo' }, titulo, meta));

  document.body.append(contenedor);
  document.body.classList.add('vxp-feed-abierto');

  estado = {
    contenedor,
    escenario,
    contador,
    titulo,
    meta,
    progreso: progreso.firstElementChild,
    slides: [],
    items: [],
    indiceActual: 0,
    observador: null,
  };

  const cerrarFeed = () => {
    if (!estado) return;
    if (estado.observador) estado.observador.disconnect();
    estado.slides.forEach((s) => desactivar(s));
    contenedor.remove();
    document.body.classList.remove('vxp-feed-abierto');
    document.removeEventListener('keydown', alTeclear);
    if (location.hash === '#feed') history.replaceState(null, '', location.pathname + location.search);
    estado = null;
  };

  const irA = (indice) => {
    const destino = estado.slides[Math.max(0, Math.min(estado.slides.length - 1, indice))];
    if (destino) destino.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  function alTeclear(evento) {
    if (evento.key === 'Escape') cerrarFeed();
    else if (evento.key === 'ArrowDown' || evento.key === 'PageDown') { evento.preventDefault(); irA(estado.indiceActual + 1); }
    else if (evento.key === 'ArrowUp' || evento.key === 'PageUp') { evento.preventDefault(); irA(estado.indiceActual - 1); }
  }

  cerrar.addEventListener('click', cerrarFeed);
  document.addEventListener('keydown', alTeclear);
  contenedor.addEventListener('scroll', () => {
    const total = contenedor.scrollHeight - contenedor.clientHeight;
    estado.progreso.style.width = `${total > 0 ? Math.round((contenedor.scrollTop / total) * 100) : 0}%`;
    pista.style.opacity = contenedor.scrollTop > 60 ? '0' : '1';
  }, { passive: true });

  try {
    const items = await cargarElementos();
    if (!items.length) throw new Error('vacío');
    estado.items = items;
    estado.slides = items.map((item, i) => crearSlide(item, i));
    escenario.append(...estado.slides);
    contador.textContent = `1 / ${items.length}`;
    actualizarContador(items[0]);
    try {
      observar();
    } catch (err) {
      // Si el navegador no deja observar, se activa la primera y se sigue igual.
      console.warn('[feed] observer', err);
      activar(estado.slides[0], items[0]);
    }
  } catch (err) {
    contador.textContent = 'Sin contenido';
    escenario.append(el('div', { class: 'vxp-vacio' },
      el('p', { text: 'No se pudo cargar el feed.' }),
      el('p', { class: 'vxp-vacio__nota', text: 'Comprueba tu conexión y vuelve a intentar.' }),
    ));
  }

  estado.cerrar = cerrarFeed;
  return estado;
}

// ---------- arranque ----------

function botonFlotante() {
  if (document.getElementById('vxp-feed-btn')) return;
  const boton = el('button', { class: 'vxp-feed-btn', id: 'vxp-feed-btn', type: 'button', 'aria-label': 'Abrir feed deslizable' },
    el('span', { class: 'vxp-feed-btn__icono', text: '▶' }),
    el('span', { class: 'vxp-feed-btn__texto', text: 'Feed' }),
  );
  boton.addEventListener('click', () => abrirFeed());
  document.body.append(boton);
}

export { abrirFeed };

window.abrirFeed = abrirFeed;
document.addEventListener('vxp:feed', () => abrirFeed());

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', botonFlotante);
} else {
  botonFlotante();
}

if (location.hash === '#feed' || new URLSearchParams(location.search).has('feed')) {
  abrirFeed();
}
