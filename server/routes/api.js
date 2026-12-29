import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import express, { Router } from 'express';
const apiRouter = Router();
import { Readable } from 'node:stream';
import rateLimit from 'express-rate-limit';
import { config } from '../config.js';
import { QUALITIES, RATIOS, RESOLUTIONS, STYLES, publicCatalog } from '../catalog.js';
import { requireAccess, requireClient } from '../middleware/auth.js';
import { UpstreamError } from '../services/fal.js';
import { chat, takeChatSlot } from '../services/chat.js';
import { generate } from '../services/generator.js';
import { checkPrompt } from '../services/moderation.js';
import { clearItems, deleteItem, listItems } from '../services/store.js';
import { presignUrl, putStream, r2Enabled } from '../services/r2.js';
import { addWallpaper, detectImage, listWallpapers, reactWallpaper, recordView, removeWallpaper, statsCsv, updateWallpaperMeta, groupWallpapers } from '../services/wallpapers.js';
import { addVideo, addYoutube, detectVideo, extractYoutubeId, listVideos, registerVideo, removeVideo, setVideoMetaIfMissing, addVideoView, extractStreamableId } from '../services/videos.js';

// Instagram es una función pública del sitio: no debe depender del ID del
// dispositivo ni del código de acceso usado por las funciones privadas.
const instagramLimiter = rateLimit({
  windowMs: 60 * 1000,
  limit: 12,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Demasiadas consultas a Instagram. Espera un minuto.' },
});
const instagramMediaHostAllowed = (value) => {
  try {
    const url = new URL(value);
    const host = url.hostname.toLowerCase();
    return url.protocol === 'https:' && (host === 'fbcdn.net' || host.endsWith('.fbcdn.net') || host === 'cdninstagram.com' || host.endsWith('.cdninstagram.com'));
  } catch { return false; }
};

// Caché corta por publicación: evita preguntarle dos veces lo mismo a Instagram,
// que es lo que provoca los 429 (y por eso a veces sí y a veces no).
// 5 minutos porque las URLs del CDN son firmadas y caducan.
const cacheInstagram = new Map();
const CACHE_MS = 5 * 60 * 1000;
const CACHE_MAX = 120;

function leerCache(codigo) {
  const guardado = cacheInstagram.get(codigo);
  if (!guardado) return null;
  if (Date.now() - guardado.at > CACHE_MS) {
    cacheInstagram.delete(codigo);
    return null;
  }
  return guardado.url;
}

function guardarCache(codigo, url) {
  if (cacheInstagram.size >= CACHE_MAX) {
    const primero = cacheInstagram.keys().next().value;
    cacheInstagram.delete(primero);
  }
  cacheInstagram.set(codigo, { url, at: Date.now() });
}

// ── TikTok ──
const tiktokHostAllowed = (value) => /^https:\/\/[a-z0-9.-]*(tiktok|tiktokcdn)[a-z0-9.-]*\//i.test(value);

apiRouter.post('/tiktok', instagramLimiter, async (req, res) => {
  let url;
  try { url = new URL(String(req.body?.url || '').trim()); } catch { /* enlace no válido */ }
  if (!url || url.protocol !== 'https:' || !/(^|\.)tiktok\.com$/i.test(url.hostname)) {
    return res.status(400).json({ error: 'Enlace no válido de TikTok.' });
  }
  try {
    const r = await fetch(url.toString(), {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120 Safari/537.36',
        'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
      },
      redirect: 'follow',
      signal: AbortSignal.timeout(12000),
    });
    const html = await r.text();
    const m = html.match(/"playAddr":"([^"]+)"/) || html.match(/"downloadAddr":"([^"]+)"/);
    if (!m) return res.status(404).json({ error: 'No se encontró el video de TikTok. Puede ser privado o no estar disponible.' });
    const video = m[1].replace(/\\u002F/g, '/').replace(/\\\//g, '/').replace(/&amp;/g, '&');
    if (!tiktokHostAllowed(video)) return res.status(404).json({ error: 'No se encontró un video descargable en ese enlace de TikTok.' });
    return res.json({ ok: true, videoUrl: `/api/tiktok/download?url=${encodeURIComponent(video)}` });
  } catch {
    return res.status(502).json({ error: 'No se pudo consultar TikTok. Inténtalo más tarde.' });
  }
});

apiRouter.get('/tiktok/download', instagramLimiter, async (req, res) => {
  const target = String(req.query.url || '');
  if (!tiktokHostAllowed(target)) return res.status(400).json({ error: 'Dirección de video no válida.' });
  try {
    const up = await fetch(target, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36',
        'Accept': 'video/webm,video/mp4,video/*;q=0.9,*/*;q=0.5',
        'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
        'Accept-Encoding': 'identity',
        'Range': 'bytes=0-',
        'Referer': 'https://www.tiktok.com/',
        'Origin': 'https://www.tiktok.com',
        'Sec-Fetch-Dest': 'video',
        'Sec-Fetch-Mode': 'no-cors',
        'Sec-Fetch-Site': 'cross-site',
      },
      signal: AbortSignal.timeout(30000),
    });
    if (!up.ok) return res.status(502).json({ error: 'TikTok no entregó el video.' });
    const buf = Buffer.from(await up.arrayBuffer());
    res.set({
      'Content-Type': up.headers.get('content-type') || 'video/mp4',
      'Content-Disposition': `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="tiktok.mp4"`,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    return res.send(buf);
  } catch {
    return res.status(502).json({ error: 'No se pudo descargar el video de TikTok.' });
  }
});

apiRouter.post('/instagram', instagramLimiter, async (req, res) => {
  let post;
  try {
    const url = new URL(String(req.body?.url || '').trim());
    const host = url.hostname.toLowerCase();
    const match = url.protocol === 'https:' && ['instagram.com', 'www.instagram.com', 'm.instagram.com'].includes(host)
      ? url.pathname.match(/^\/(p|reel|tv)\/([A-Za-z0-9_-]+)\/?$/) : null;
    if (match) post = { type: match[1], shortcode: match[2] };
  } catch { /* enlace no válido */ }
  if (!post) return res.status(400).json({ error: 'Enlace no válido. Usa un Reel o una publicación pública de Instagram.' });

  const cacheado = leerCache(post.shortcode);
  if (cacheado) return res.json({ ok: true, videoUrl: `/api/instagram/download?url=${encodeURIComponent(cacheado)}` });

  try {
    // Se prueban varias formas de la misma publicación: Instagram devuelve el
    // video en unas y en otras no, según el tipo de post y la sesión del visitante.
    const formas = [
      `https://www.instagram.com/${post.type}/${post.shortcode}/embed/captioned/`,
      `https://www.instagram.com/${post.type}/${post.shortcode}/embed/`,
      `https://www.instagram.com/p/${post.shortcode}/embed/captioned/`,
    ];
    let html = '';
    let ultimoEstado = 0;
    for (const forma of formas) {
      const upstream = await fetch(forma, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (compatible; JORDVEX/1.0; +https://jordvex.xyz)',
          'Accept': 'text/html,application/xhtml+xml',
          'Accept-Language': 'es-ES,es;q=0.9,en;q=0.8',
          'Referer': 'https://www.instagram.com/',
        },
        signal: AbortSignal.timeout(12000),
        redirect: 'follow',
      });
      ultimoEstado = upstream.status;
      if (!upstream.ok) continue;
      html = await upstream.text();
      if (html.includes('video_url') || html.includes('og:video') || html.includes('playable_url')) break;
    }
    if (!html) {
      if (ultimoEstado === 429) {
        return res.status(429).json({ error: 'Instagram está limitando las consultas desde el servidor. Espera un minuto y vuelve a intentar.' });
      }
      return res.status(502).json({ error: `Instagram no respondió a esta publicación (${ultimoEstado}). Comprueba que sea pública e inténtalo más tarde.` });
    }
    const candidates = [];
    // El JSON del embed llega doble-escapado: \"video_url\":\"https:\\\/\\\/...
    // Por eso se aceptan barras invertidas antes de las comillas y se limpian del valor
    // (una URL válida nunca contiene barras invertidas).
    const añadir = (valor) => {
      if (!valor) return;
      const limpio = valor.replace(/\\+/g, '').replace(/&amp;/g, '&');
      if (instagramMediaHostAllowed(limpio)) candidates.push(limpio);
    };
    const directo = html.match(/video_url\\*"\s*:\s*\\*"([^"]+)"/);
    if (directo) añadir(directo[1]);
    for (const m of html.matchAll(/<meta\b[^>]*(?:property|name)=["']og:video(?::secure_url)?["'][^>]*content=["']([^"']+)["'][^>]*>/gi)) añadir(m[1]);
    for (const m of html.matchAll(/<meta\b[^>]*content=["']([^"']+)["'][^>]*(?:property|name)=["']og:video(?::secure_url)?["'][^>]*>/gi)) añadir(m[1]);
    for (const m of html.matchAll(/playable_url(?:_quality_hd)?\\*"\s*:\s*\\*"([^"]+)"/g)) añadir(m[1]);
    const mediaUrl = candidates[0] || null;
    if (!mediaUrl) {
      // Publicación con fotos (o carrusel): se devuelven las imágenes
      const imagenes = [];
      const añadirImg = (v) => {
        if (!v) return;
        const l = v.replace(/\\+/g, '').replace(/&amp;/g, '&');
        if (instagramMediaHostAllowed(l) && !imagenes.includes(l)) imagenes.push(l);
      };
      for (const m of html.matchAll(/<meta\b[^>]*(?:property|name)=["']og:image["'][^>]*content=["']([^"']+)["']/gi)) añadirImg(m[1]);
      for (const m of html.matchAll(/display_url\\*"\s*:\s*\\*"([^"]+)"/g)) añadirImg(m[1]);
      // Imagen principal del embed (la forma más común en publicaciones con fotos)
      for (const m of html.matchAll(/<img[^>]*class=["'][^"']*EmbeddedMediaImage[^"']*["'][^>]*src=["']([^"']+)["']/gi)) añadirImg(m[1].replace(/&amp;/g, '&'));
      for (const m of html.matchAll(/<img[^>]*src=["']([^"']+)["'][^>]*class=["'][^"']*EmbeddedMediaImage/gi)) añadirImg(m[1].replace(/&amp;/g, '&'));
      // Cualquier JPG de los servidores de Instagram que aparezca en el HTML
      for (const m of html.matchAll(/https?:\\?\/\\?\/[a-z0-9.\-]*(?:fbcdn\.net|cdninstagram\.com)\\?\/[^"'\s<>]+?\.jpg[^"'\s<>]*/gi)) añadirImg(m[0].replace(/\\/g, ''));
      if (imagenes.length) return res.json({ ok: true, images: imagenes.slice(0, 20) });
      return res.status(404).json({ error: 'Ese enlace no tiene video descargable. Puede ser una publicación de solo fotos, privada o con restricción de edad.' });
    }
    guardarCache(post.shortcode, mediaUrl);
    return res.json({ ok: true, videoUrl: `/api/instagram/download?url=${encodeURIComponent(mediaUrl)}` });
  } catch {
    return res.status(502).json({ error: 'No se pudo consultar Instagram. Inténtalo de nuevo más tarde.' });
  }
});

apiRouter.get('/instagram/download', instagramLimiter, async (req, res) => {
  let target = String(req.query.url || '');
  if (!instagramMediaHostAllowed(target)) return res.status(400).json({ error: 'Dirección de video no válida.' });
  const headers = { 'User-Agent': 'Mozilla/5.0 (compatible; JORDVEX/1.0)', 'Referer': 'https://www.instagram.com/', 'Accept': '*/*' };
  if (req.get('range')) headers.Range = req.get('range');
  try {
    let upstream;
    for (let attempt = 0; attempt < 4; attempt += 1) {
      upstream = await fetch(target, { headers, redirect: 'manual', signal: AbortSignal.timeout(600000) });
      if (![301, 302, 303, 307, 308].includes(upstream.status)) break;
      const location = upstream.headers.get('location');
      if (!location) return res.status(502).json({ error: 'Instagram devolvió una redirección incompleta.' });
      target = new URL(location, target).toString();
      if (!instagramMediaHostAllowed(target)) return res.status(502).json({ error: 'Redirección de video no permitida.' });
    }
    if (!upstream || ![200, 206].includes(upstream.status) || !upstream.body) return res.status(502).json({ error: 'No se pudo obtener el archivo de video desde Instagram.' });
    const contentType = upstream.headers.get('content-type') || '';
    if (!contentType.toLowerCase().startsWith('video/')) return res.status(502).json({ error: 'Instagram no devolvió un archivo de video.' });
    res.status(upstream.status);
    res.set({ 'Content-Type': contentType, 'Content-Disposition': `${req.query.download === '1' ? 'attachment' : 'inline'}; filename="jordvex-instagram.mp4"`, 'Cache-Control': 'private, no-store', 'Accept-Ranges': 'bytes', 'X-Content-Type-Options': 'nosniff' });
    for (const name of ['content-length', 'content-range']) if (upstream.headers.get(name)) res.set(name, upstream.headers.get(name));
    // El cuerpo llega en streaming: si el tiempo de espera o la red cortan a mitad,
    // el stream emite 'error'. Sin este manejador Node tumba el proceso entero.
    const cuerpo = Readable.fromWeb(upstream.body);
    cuerpo.on('error', () => {
      if (!res.headersSent) res.status(502).json({ error: 'Error transmitiendo el video. Inténtalo de nuevo.' });
      else res.destroy();
    });
    res.on('close', () => cuerpo.destroy());
    // Si el cliente corta la conexión, el propio res emite 'error': también se atiende.
    res.on('error', () => cuerpo.destroy());
    cuerpo.pipe(res);
  } catch {
    if (!res.headersSent) res.status(502).json({ error: 'Error transmitiendo el video. Inténtalo de nuevo.' });
    else res.destroy();
  }
});

// Solo el administrador (código ADMIN_CODE, comparado de forma segura) puede subir o borrar fondos.
function checkAdmin(req) {
  if (!config.adminCode) return 'off';
  const given = crypto.createHash('sha256').update(req.get('x-admin-code') || '').digest();
  const real = crypto.createHash('sha256').update(config.adminCode).digest();
  return crypto.timingSafeEqual(given, real);
}


// Tope global diario: protege tu gasto aunque alguien consiga acceso.
let slotDay = '';
let slotCount = 0;
function takeSlot() {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== slotDay) {
    slotDay = today;
    slotCount = 0;
  }
  if (slotCount >= config.dailyLimit) return false;
  slotCount += 1;
  return true;
}
const releaseSlot = () => {
  slotCount = Math.max(0, slotCount - 1);
};

const generateLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: config.rateLimitPer10Min,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Has generado muchas imágenes seguidas. Espera unos minutos.' },
});

// Pública: solo describe opciones y si hace falta código. Nunca incluye secretos.
apiRouter.get('/config', (_req, res) => res.json(publicCatalog()));

apiRouter.use(requireClient, requireAccess);

apiRouter.post('/generate', generateLimiter, async (req, res) => {
  const owner = checkAdmin(req);
  if (owner === 'off') return res.status(503).json({ error: 'Configura ADMIN_CODE en el servidor para habilitar la generación.' });
  if (!owner) return res.status(403).json({ error: 'La generación de imágenes está disponible solo para el administrador.' });
  const body = req.body ?? {};
  const prompt = typeof body.prompt === 'string' ? body.prompt.replace(/\s+/g, ' ').trim() : '';

  if (prompt.length < 3) return res.status(400).json({ error: 'Describe tu imagen con al menos 3 caracteres.' });
  if (prompt.length > config.maxPromptLength) {
    return res.status(400).json({ error: `El prompt admite hasta ${config.maxPromptLength} caracteres.` });
  }
  if (
    !Object.hasOwn(STYLES, body.style) ||
    !Object.hasOwn(RATIOS, body.ratio) ||
    !Object.hasOwn(RESOLUTIONS, body.resolution) ||
    !Object.hasOwn(QUALITIES, body.quality)
  ) {
    return res.status(400).json({ error: 'Alguna de las opciones elegidas no es válida.' });
  }

  const blocked = checkPrompt(prompt);
  if (blocked) return res.status(422).json({ error: blocked });

  if (body.imageProvider !== 'pollinations' && !config.providerReady) {
    const missing =
      config.provider === 'cloudflare' ? 'CLOUDFLARE_ACCOUNT_ID y CLOUDFLARE_API_TOKEN' : 'FAL_KEY';
    return res.status(503).json({ error: `El servidor aún no tiene configurado el proveedor (${missing}).` });
  }
  if (!takeSlot()) {
    return res.status(429).json({ error: 'Se alcanzó el límite diario de imágenes. Vuelve mañana.' });
  }

  try {
    const item = await generate({
      clientId: req.clientId,
      prompt,
      style: body.style,
      ratio: body.ratio,
      resolution: body.resolution,
      quality: body.quality,
      imageProvider: body.imageProvider === 'pollinations' ? 'pollinations' : 'default',
    });
    res.status(201).json(item);
  } catch (err) {
    releaseSlot();
    if (err instanceof UpstreamError) return res.status(err.status).json({ error: err.message });
    console.error('[generate]', err);
    res.status(500).json({ error: 'Error interno al generar la imagen.' });
  }
});

apiRouter.get('/history', async (req, res) => {
  res.json({ items: await listItems(req.clientId) });
});

apiRouter.delete('/history/:id', async (req, res) => {
  const ok = await deleteItem(req.clientId, req.params.id);
  if (!ok) return res.status(404).json({ error: 'No se encontró esa imagen.' });
  res.json({ ok: true });
});

apiRouter.delete('/history', async (req, res) => {
  res.json({ ok: true, removed: await clearItems(req.clientId) });
});

const chatLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 30,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Demasiados mensajes seguidos. Espera unos minutos.' },
});

apiRouter.post('/chat', chatLimiter, async (req, res) => {
  const list = Array.isArray(req.body?.messages) ? req.body.messages.slice(-12) : [];
  const messages = list
    .filter((m) => (m?.role === 'user' || m?.role === 'assistant') && typeof m.content === 'string' && m.content.trim())
    .map((m) => ({ role: m.role, content: m.content.slice(0, 1000) }));
  if (!messages.length || messages[messages.length - 1].role !== 'user') {
    return res.status(400).json({ error: 'Escribe un mensaje.' });
  }
  if (!takeChatSlot()) return res.status(429).json({ error: 'Se alcanzó el límite diario del asistente. Vuelve mañana.' });
  const provider = req.body?.provider === 'groq' ? 'groq' : 'cloudflare';
  try {
    res.json({ reply: await chat(messages, provider) });
  } catch (err) {
    if (err instanceof UpstreamError) return res.status(err.status).json({ error: err.message });
    console.error('[chat]', err);
    res.status(500).json({ error: 'Error interno del asistente.' });
  }
});

apiRouter.get('/wallpapers', async (req, res) => {
  res.json({ items: await listWallpapers(req.clientId) });
});

apiRouter.post('/wallpapers/:id/react', async (req, res) => {
  const emoji = typeof req.body?.emoji === 'string' ? req.body.emoji : '';
  try {
    const item = await reactWallpaper(req.params.id, req.clientId, emoji);
    if (!item) return res.status(404).json({ error: 'No se encontró ese fondo.' });
    res.json(item);
  } catch {
    res.status(400).json({ error: 'Esa reacción no está disponible.' });
  }
});

// Editar datos de un fondo ya subido (solo administrador)
apiRouter.post('/wallpapers/group', express.json({ limit: '20kb' }), async (req, res) => {
  const ok = checkAdmin(req);
  if (ok === 'off') return res.status(503).json({ error: 'El panel no está configurado (falta ADMIN_CODE).' });
  if (!ok) return res.status(401).json({ error: 'Código de administrador incorrecto.' });
  const { title, description, category, kind, ids } = req.body || {};
  if (!Array.isArray(ids) || ids.length < 2 || ids.length > 20) return res.status(400).json({ error: 'Elige entre 2 y 20 fotos.' });
  const item = await groupWallpapers(ids.map(String), { title, description, category, kind });
  if (!item) return res.status(400).json({ error: 'No se encontraron esas fotos.' });
  res.status(201).json({ ok: true, id: item.id });
});

apiRouter.post('/wallpapers/:id/meta', express.json({ limit: '10kb' }), async (req, res) => {
  const ok = checkAdmin(req);
  if (ok === 'off') return res.status(503).json({ error: 'El panel no está configurado (falta ADMIN_CODE).' });
  if (!ok) return res.status(401).json({ error: 'Código de administrador incorrecto.' });
  const { title, description, category } = req.body || {};
  const item = await updateWallpaperMeta(req.params.id, {
    title: String(title ?? '').trim() || 'Fondo',
    description: String(description ?? '').trim(),
    category: String(category ?? '').trim(),
  });
  if (!item) return res.status(404).json({ error: 'No se encontró ese fondo.' });
  res.json({ ok: true });
});

apiRouter.post('/wallpapers', express.raw({ type: ['image/png', 'image/jpeg', 'image/webp'], limit: '25mb' }), async (req, res) => {
  const ok = checkAdmin(req);
  if (ok === 'off') return res.status(503).json({ error: 'El panel de fondos no está configurado (falta ADMIN_CODE).' });
  if (!ok) return res.status(401).json({ error: 'Código de administrador incorrecto.' });
  if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'No llegó ninguna imagen.' });
  if (!detectImage(req.body)) return res.status(400).json({ error: 'Solo se permiten imágenes PNG, JPG o WEBP.' });
  const kind = req.get('x-kind') === 'pc' ? 'pc' : 'movil';
  let title = '';
  try { title = decodeURIComponent(req.get('x-title') || '').trim(); } catch { title = ''; }
  if (!title) title = kind === 'pc' ? 'Fondo para PC' : 'Fondo para móvil';
  let description = '';
  try { description = decodeURIComponent(req.get('x-description') || '').trim(); } catch { description = ''; }
  try {
    let category = '';
    try { category = decodeURIComponent(req.get('x-category') || '').trim(); } catch { category = ''; }
    const item = await addWallpaper({ buffer: req.body, title, kind, category, description });
    res.status(201).json({ ok: true, id: item.id });
  } catch (err) {
    console.error('[wallpapers]', err);
    res.status(500).json({ error: 'No se pudo guardar el fondo.' });
  }
});

apiRouter.delete('/wallpapers/:id', async (req, res) => {
  const ok = checkAdmin(req);
  if (ok === 'off') return res.status(503).json({ error: 'El panel de fondos no está configurado (falta ADMIN_CODE).' });
  if (!ok) return res.status(401).json({ error: 'Código de administrador incorrecto.' });
  const removed = await removeWallpaper(req.params.id);
  if (!removed) return res.status(404).json({ error: 'No se encontró ese fondo.' });
  res.json({ ok: true });
});

apiRouter.get('/videos', async (_req, res) => {
  res.json({ items: await listVideos() });
});

apiRouter.post('/videos', express.raw({ type: ['video/mp4', 'video/webm', 'video/quicktime'], limit: '300mb' }), async (req, res) => {
  const ok = checkAdmin(req);
  if (ok === 'off') return res.status(503).json({ error: 'El panel no está configurado (falta ADMIN_CODE).' });
  if (!ok) return res.status(401).json({ error: 'Código de administrador incorrecto.' });
  if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'No llegó ningún video.' });
  if (!detectVideo(req.body)) return res.status(400).json({ error: 'Formato no válido. Usa MP4, WEBM o MOV.' });
  let title = '';
  try { title = decodeURIComponent(req.get('x-title') || '').trim(); } catch { title = ''; }
  if (!title) title = 'Video';
  const width = Math.max(0, Math.round(Number(req.get('x-width')) || 0));
  const height = Math.max(0, Math.round(Number(req.get('x-height')) || 0));
  const duration = Math.max(0, Math.round((Number(req.get('x-duration')) || 0) * 10) / 10);
  try {
    const item = await addVideo({ buffer: req.body, title, width, height, duration });
    res.status(201).json({ ok: true, id: item.id });
  } catch (err) {
    console.error('[videos]', err);
    res.status(500).json({ error: 'No se pudo guardar el video.' });
  }
});

apiRouter.delete('/videos/:id', async (req, res) => {
  const ok = checkAdmin(req);
  if (ok === 'off') return res.status(503).json({ error: 'El panel no está configurado (falta ADMIN_CODE).' });
  if (!ok) return res.status(401).json({ error: 'Código de administrador incorrecto.' });
  const removed = await removeVideo(req.params.id);
  if (!removed) return res.status(404).json({ error: 'No se encontró ese video.' });
  res.json({ ok: true });
});

// Comprueba el código de administrador sin revelar nada más. Limitado para evitar intentos masivos.
const adminCheckLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  limit: 10,
  standardHeaders: 'draft-7',
  legacyHeaders: false,
  message: { error: 'Demasiados intentos. Espera unos minutos.' },
});
apiRouter.get('/admin/check', adminCheckLimiter, (req, res) => {
  const ok = checkAdmin(req);
  if (ok === 'off') return res.status(503).json({ error: 'Falta ADMIN_CODE en el servidor.' });
  res.status(ok ? 200 : 401).json({ ok: ok === true });
});

// Sonido de clic: lo sube el administrador y lo escuchan todos los visitantes.
const SOUND_TYPES = { 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/aac': 'm4a' };
const soundDir = path.join(config.dataDir, 'sound');
async function findClickSound() {
  try {
    const files = await fs.readdir(soundDir);
    return files.find((f) => /^click\.(mp3|wav|ogg|m4a)$/.test(f)) || null;
  } catch {
    return null;
  }
}
apiRouter.get('/sound', async (_req, res) => {
  const file = await findClickSound();
  res.json({ url: file ? `/sound/${file}` : null });
});
apiRouter.post('/sound', express.raw({ type: Object.keys(SOUND_TYPES), limit: '5mb' }), async (req, res) => {
  const ok = checkAdmin(req);
  if (ok === 'off') return res.status(503).json({ error: 'Falta ADMIN_CODE en el servidor.' });
  if (!ok) return res.status(401).json({ error: 'Código de administrador incorrecto.' });
  if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'No llegó ningún sonido.' });
  const ext = SOUND_TYPES[(req.get('content-type') || '').split(';')[0]];
  if (!ext) return res.status(400).json({ error: 'Usa MP3, WAV, OGG o M4A.' });
  await fs.mkdir(soundDir, { recursive: true });
  const old = await findClickSound();
  if (old) await fs.unlink(path.join(soundDir, old)).catch(() => {});
  await fs.writeFile(path.join(soundDir, `click.${ext}`), req.body);
  res.status(201).json({ ok: true });
});

// Música de fondo: la sube el administrador y la escuchan todos los visitantes que la activen.
const MUSIC_TYPES = { 'audio/mpeg': 'mp3', 'audio/mp3': 'mp3', 'audio/wav': 'wav', 'audio/x-wav': 'wav', 'audio/ogg': 'ogg', 'audio/mp4': 'm4a', 'audio/aac': 'm4a' };
const musicDir = path.join(config.dataDir, 'music');
async function findMusic() {
  try {
    const files = await fs.readdir(musicDir);
    return files.find((f) => /^music\.(mp3|wav|ogg|m4a)$/.test(f)) || null;
  } catch {
    return null;
  }
}
apiRouter.get('/music', async (_req, res) => {
  const file = await findMusic();
  res.json({ url: file ? `/music/${file}` : null });
});
apiRouter.post('/music', express.raw({ type: Object.keys(MUSIC_TYPES), limit: '30mb' }), async (req, res) => {
  const ok = checkAdmin(req);
  if (ok === 'off') return res.status(503).json({ error: 'Falta ADMIN_CODE en el servidor.' });
  if (!ok) return res.status(401).json({ error: 'Código de administrador incorrecto.' });
  if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'No llegó ninguna canción.' });
  const ext = MUSIC_TYPES[(req.get('content-type') || '').split(';')[0]];
  if (!ext) return res.status(400).json({ error: 'Usa MP3, WAV, OGG o M4A.' });
  await fs.mkdir(musicDir, { recursive: true });
  const old = await findMusic();
  if (old) await fs.unlink(path.join(musicDir, old)).catch(() => {});
  await fs.writeFile(path.join(musicDir, `music.${ext}`), req.body);
  res.status(201).json({ ok: true });
});

apiRouter.post('/wallpapers/:id/view', async (req, res) => {
  const views = await recordView(req.params.id);
  if (views === null) return res.status(404).json({ error: 'No se encontró ese fondo.' });
  res.json({ views });
});

apiRouter.get('/admin/stats.csv', async (req, res) => {
  const ok = checkAdmin(req);
  if (ok === 'off') return res.status(503).json({ error: 'Falta ADMIN_CODE en el servidor.' });
  if (!ok) return res.status(401).json({ error: 'Código de administrador incorrecto.' });
  res.type('text/csv');
  res.set('Content-Disposition', 'attachment; filename="jordvex-estadisticas.csv"');
  res.send('\uFEFF' + (await statsCsv()));
});

// Subida directa a R2: el servidor solo da permiso y registra el video; los bytes van directo a R2.
const VIDEO_EXT = { 'video/mp4': 'mp4', 'video/webm': 'webm', 'video/quicktime': 'mov' };
const VIDEO_MAX = 300 * 1024 * 1024;
apiRouter.post('/videos/presign', async (req, res) => {
  const ok = checkAdmin(req);
  if (ok === 'off') return res.status(503).json({ error: 'Falta ADMIN_CODE en el servidor.' });
  if (!ok) return res.status(401).json({ error: 'Código de administrador incorrecto.' });
  if (!r2Enabled()) return res.status(503).json({ error: 'R2 no está configurado en el servidor.' });
  const ext = VIDEO_EXT[req.body?.contentType];
  const size = Number(req.body?.size);
  if (!ext) return res.status(400).json({ error: 'Formato no válido. Usa MP4, WEBM o MOV.' });
  if (!(size > 0 && size <= VIDEO_MAX)) return res.status(400).json({ error: 'El video pasa de 300 MB.' });
  const id = crypto.randomUUID();
  res.json({ id, ext, uploadUrl: presignUrl('PUT', `videos/${id}.${ext}`, 1800) });
});

apiRouter.post('/videos/complete', async (req, res) => {
  const ok = checkAdmin(req);
  if (ok === 'off') return res.status(503).json({ error: 'Falta ADMIN_CODE en el servidor.' });
  if (!ok) return res.status(401).json({ error: 'Código de administrador incorrecto.' });
  try {
    const item = await registerVideo(req.body || {});
    res.status(201).json({ ok: true, id: item.id });
  } catch (err) {
    res.status(400).json({ error: err.message });
  }
});

// Subida en streaming: el video pasa por el servidor hacia R2 sin guardarse en memoria.
apiRouter.post('/videos/stream', async (req, res) => {
  const ok = checkAdmin(req);
  if (ok === 'off') return res.status(503).json({ error: 'Falta ADMIN_CODE en el servidor.' });
  if (!ok) return res.status(401).json({ error: 'Código de administrador incorrecto.' });
  if (!r2Enabled()) return res.status(503).json({ error: 'R2 no está configurado en el servidor.' });
  const mime = (req.get('content-type') || '').split(';')[0];
  const ext = VIDEO_EXT[mime];
  const size = Number(req.get('x-size'));
  if (!ext) return res.status(400).json({ error: 'Formato no válido. Usa MP4, WEBM o MOV.' });
  if (!(size > 0 && size <= VIDEO_MAX)) return res.status(400).json({ error: 'El video pasa de 300 MB.' });
  const id = crypto.randomUUID();
  try {
    await putStream(`videos/${id}.${ext}`, req, size, mime);
    let title = '';
    try { title = decodeURIComponent(req.get('x-title') || '').trim(); } catch { title = ''; }
    let meta = {};
    try { meta = JSON.parse(decodeURIComponent(req.get('x-meta') || '{}')); } catch { meta = {}; }
    const item = await registerVideo({ id, ext, title, ...meta, size, mime });
    res.status(201).json({ ok: true, id: item.id });
  } catch (err) {
    console.error('[video-stream]', err.message);
    res.status(502).json({ error: `No se pudo guardar el video: ${err.message}` });
  }
});

// Guarda las medidas reales de un video que llegó sin ellas (solo si aún no las tiene).
apiRouter.post('/videos/:id/meta', async (req, res) => {
  const saved = await setVideoMetaIfMissing(req.params.id, req.body ?? {});
  if (!saved) return res.status(404).json({ error: 'No se encontró ese video o ya tiene medidas.' });
  res.json({ ok: true });
});

// Añade un video de YouTube no listado (solo administrador).
apiRouter.post('/videos/youtube', async (req, res) => {
  const ok = checkAdmin(req);
  if (ok === 'off') return res.status(503).json({ error: 'Falta ADMIN_CODE en el servidor.' });
  if (!ok) return res.status(401).json({ error: 'Código de administrador incorrecto.' });
  const streamableId = extractStreamableId(req.body?.url);
  const youtubeId = streamableId ? '' : extractYoutubeId(req.body?.url);
  if (!youtubeId && !streamableId) return res.status(400).json({ error: 'Ese enlace no parece de YouTube ni de Streamable.' });
  const title = String(req.body?.title || '').trim().slice(0, 60) || 'Video de YouTube';
  const orientation = req.body?.orientation === 'vertical' ? 'vertical' : 'horizontal';
  const item = await addYoutube({ title, youtubeId, streamableId, orientation });
  res.status(201).json({ ok: true, id: item.id });
});

// Suma una reproducción al video (público: solo cuenta).
apiRouter.post('/videos/:id/view', async (req, res) => {
  const views = await addVideoView(req.params.id);
  if (views == null) return res.status(404).json({ error: 'No se encontró ese video.' });
  res.json({ ok: true, views });
});

apiRouter.use((_req, res) => res.status(404).json({ error: 'Ruta no encontrada.' }));

import igRouter from './instagram.js';
apiRouter.use('/ig', igRouter);

export default apiRouter;

