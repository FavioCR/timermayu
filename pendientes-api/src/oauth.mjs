// OAuth 2.1 para el servidor MCP: ChatGPT y Claude (web y escritorio) solo se conectan a un MCP remoto con OAuth. El
// propio API es el servidor de autorización: la app se registra sola (registro dinámico, RFC 7591), la persona entra
// con su perfil y su contraseña en una página de acá, y la app recibe un código que cambia por tokens (con PKCE S256).
//
// Solo con un perfil: la cuenta del equipo no es una persona y lo que haga la IA tiene que quedar a nombre de alguien.
// Los tokens se guardan como hash (sha256): quien lea la base no puede usarlos. Cambiar la contraseña los revoca todos.

import { createHash, randomBytes, randomUUID } from 'node:crypto';

const VIDA_CODIGO_MS = 5 * 60_000;
const VIDA_ACCESO_MS = 60 * 60_000;
const VIDA_RENOVACION_MS = 60 * 24 * 60 * 60_000;
const MAX_CUERPO = 64 * 1024;
const MAX_URIS = 10;
const MAX_URI = 2000;
const MAX_NOMBRE_CLIENTE = 100;
// Un registro que nunca llegó a dar tokens se borra a la semana; y no se aceptan más de tantos a la vez.
const VIDA_CLIENTE_SIN_USO_MS = 7 * 24 * 60 * 60_000;
const MAX_CLIENTES = 1000;

export const OAUTH_PREFIJO = '/api/pendientes/oauth';

const sha256 = (texto) => createHash('sha256').update(texto).digest('hex');
const nuevoToken = (prefijo) => `${prefijo}_${randomBytes(32).toString('base64url')}`;
const escapar = (texto) => String(texto ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

// Una redirección válida: https, o http solo a la propia máquina (Claude Code y otros clientes de escritorio escuchan ahí).
export function redireccionValida(uri) {
  if (typeof uri !== 'string' || uri.length > MAX_URI) return false;
  let url;
  try { url = new URL(uri); } catch { return false; }
  if (url.hash) return false;
  if (url.protocol === 'https:') return true;
  return url.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
}

async function leerCuerpo(req) {
  const trozos = [];
  let total = 0;
  for await (const trozo of req) {
    total += trozo.length;
    if (total > MAX_CUERPO) throw Object.assign(new Error('body_too_large'), { statusCode: 413 });
    trozos.push(trozo);
  }
  const crudo = Buffer.concat(trozos).toString('utf8');
  if (String(req.headers['content-type'] ?? '').includes('application/json')) {
    try { return JSON.parse(crudo || '{}'); } catch { return null; }
  }
  return Object.fromEntries(new URLSearchParams(crudo));
}

function enviarJson(res, status, cuerpo, extra = {}) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Access-Control-Allow-Origin': '*',
    ...extra,
  });
  res.end(JSON.stringify(cuerpo));
}

function enviarHtml(res, status, html) {
  res.writeHead(status, {
    'Content-Type': 'text/html; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Frame-Options': 'DENY',
    'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
    'Referrer-Policy': 'no-referrer',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(html);
}

function pagina(titulo, cuerpo) {
  return `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>${escapar(titulo)} · Pendientes</title>
<style>
  :root { color-scheme: light dark; font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
  body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: Canvas; color: CanvasText; }
  main { width: min(24rem, calc(100% - 2rem)); padding: 2rem 0; }
  h1 { font-size: 1.25rem; margin: 0 0 .5rem; }
  p { line-height: 1.5; margin: 0 0 1rem; color: color-mix(in srgb, CanvasText 75%, Canvas); }
  label { display: block; font-size: .875rem; font-weight: 600; margin: 1rem 0 .25rem; }
  input { box-sizing: border-box; width: 100%; padding: .625rem .75rem; font: inherit; border: 1px solid color-mix(in srgb, CanvasText 25%, Canvas);
    border-radius: .5rem; background: Canvas; color: CanvasText; }
  button { margin-top: 1.5rem; width: 100%; padding: .7rem; font: inherit; font-weight: 600; border: 0; border-radius: .5rem;
    background: #2563EB; color: white; cursor: pointer; }
  .error { color: #DC2626; font-weight: 600; }
  .app { font-weight: 600; color: CanvasText; }
  small { display: block; margin-top: 1rem; color: color-mix(in srgb, CanvasText 60%, Canvas); line-height: 1.4; }
</style></head>
<body><main>${cuerpo}</main></body></html>`;
}

// `db`: la base (con las tablas oauth_clientes y oauth_tokens); `urlPublica`: el origen con el que se ve desde afuera
// (https://timer.practi.dev); `entrar(usuario, contrasena)`: { perfil_id, nombre } si la contraseña es la correcta, o
// null (lanza un error con status 429 si hubo demasiados intentos).
export function crearOAuth({ db, urlPublica, entrar }) {
  const emisor = `${urlPublica}/api/pendientes`;
  const recurso = `${urlPublica}/api/pendientes/mcp`;
  const rutas = {
    autorizar: `${OAUTH_PREFIJO}/autorizar`,
    token: `${OAUTH_PREFIJO}/token`,
    registro: `${OAUTH_PREFIJO}/registro`,
  };
  const metadatosRecurso = {
    resource: recurso,
    authorization_servers: [emisor],
    bearer_methods_supported: ['header'],
    scopes_supported: ['pendientes'],
    resource_name: 'Pendientes',
  };
  const metadatosServidor = {
    issuer: emisor,
    authorization_endpoint: `${urlPublica}${rutas.autorizar}`,
    token_endpoint: `${urlPublica}${rutas.token}`,
    registration_endpoint: `${urlPublica}${rutas.registro}`,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: ['pendientes'],
    authorization_response_iss_parameter_supported: true,
  };
  // Dónde se publican los metadatos: bajo /api/pendientes (llega directo al API) y en la raíz del dominio, como los busca
  // la mayoría de los clientes (RFC 8414 y RFC 9728 con la ruta del emisor o del recurso al final); la raíz la pasa al API
  // el nginx de timer-app.
  const RUTAS_RECURSO = ['/api/pendientes/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/api/pendientes/mcp',
    '/.well-known/oauth-protected-resource'];
  const RUTAS_SERVIDOR = ['/api/pendientes/.well-known/oauth-authorization-server', '/.well-known/oauth-authorization-server/api/pendientes',
    '/.well-known/oauth-authorization-server'];
  const urlMetadatosRecurso = `${urlPublica}${RUTAS_RECURSO[0]}`;

  // Códigos de autorización: viven 5 minutos y se usan una vez. En memoria: reiniciar el API solo corta un acceso a medias.
  const codigos = new Map();

  const cliente = (id) => {
    const fila = typeof id === 'string' && db.prepare('SELECT id, nombre, redirect_uris FROM oauth_clientes WHERE id = ?').get(id);
    return fila ? { ...fila, redirect_uris: JSON.parse(fila.redirect_uris) } : null;
  };

  function emitirTokens(clienteId, perfilId) {
    const ahora = Date.now();
    const acceso = nuevoToken('pnd_at');
    const renovacion = nuevoToken('pnd_rt');
    const guardar = db.prepare('INSERT INTO oauth_tokens (hash, tipo, cliente_id, perfil_id, vence_en, creado_en) VALUES (?, ?, ?, ?, ?, ?)');
    guardar.run(sha256(acceso), 'acceso', clienteId, perfilId, new Date(ahora + VIDA_ACCESO_MS).toISOString(), new Date(ahora).toISOString());
    guardar.run(sha256(renovacion), 'renovacion', clienteId, perfilId, new Date(ahora + VIDA_RENOVACION_MS).toISOString(), new Date(ahora).toISOString());
    db.prepare('DELETE FROM oauth_tokens WHERE vence_en < ?').run(new Date(ahora).toISOString());
    return { access_token: acceso, token_type: 'Bearer', expires_in: VIDA_ACCESO_MS / 1000, refresh_token: renovacion, scope: 'pendientes' };
  }

  // Lo que se pide en /autorizar, revisado. Si el cliente o la redirección no valen no se puede volver a la app: se
  // muestra el error acá (error_pagina). Lo demás vuelve a la app con ?error= (error_app).
  function revisarPedido(datos) {
    const app = cliente(datos.client_id);
    if (!app) return { error_pagina: 'Esta app no está registrada en Pendientes. Vuelve a conectarla desde la app.' };
    const redireccion = datos.redirect_uri ?? (app.redirect_uris.length === 1 ? app.redirect_uris[0] : undefined);
    if (!redireccion || !app.redirect_uris.includes(redireccion)) return { error_pagina: 'La dirección de regreso no es la que registró esta app.' };
    const pedido = { app, redireccion, state: datos.state };
    if (datos.response_type !== 'code') return { ...pedido, error_app: 'unsupported_response_type' };
    if (datos.code_challenge_method !== 'S256' || !/^[A-Za-z0-9_-]{43,128}$/.test(datos.code_challenge ?? '')) {
      return { ...pedido, error_app: 'invalid_request', descripcion: 'PKCE con S256 es obligatorio' };
    }
    if (datos.resource && datos.resource.replace(/\/$/, '') !== recurso) return { ...pedido, error_app: 'invalid_target' };
    return { ...pedido, code_challenge: datos.code_challenge, scope: datos.scope, redireccion_dicha: datos.redirect_uri !== undefined };
  }

  function volverALaApp(res, { redireccion, state }, parametros) {
    const url = new URL(redireccion);
    for (const [clave, valor] of Object.entries({ ...parametros, ...(state && { state }), iss: emisor })) url.searchParams.set(clave, valor);
    res.writeHead(303, { Location: url.toString(), 'Cache-Control': 'no-store' });
    res.end();
  }

  function formulario(res, status, datos, pedido, { error, usuario = '' } = {}) {
    const ocultos = ['response_type', 'client_id', 'redirect_uri', 'code_challenge', 'code_challenge_method', 'state', 'resource', 'scope']
      .filter((clave) => datos[clave] !== undefined)
      .map((clave) => `<input type="hidden" name="${clave}" value="${escapar(datos[clave])}">`).join('');
    const destino = new URL(pedido.redireccion).host;
    enviarHtml(res, status, pagina('Conectar una app', `
      <h1>Conectar a Pendientes</h1>
      <p><span class="app">${escapar(pedido.app.nombre || 'Una app')}</span> (${escapar(destino)}) quiere ver y cambiar tus pendientes como tú:
        crear, mover, asignar, comentar, aprobar y rebotar. Solo puede borrar tus propios mensajes (del chat y del buzón) y notas de la memoria de la IA; pendientes, no.</p>
      ${error ? `<p class="error">${escapar(error)}</p>` : ''}
      <form method="post" action="${rutas.autorizar}">
        ${ocultos}
        <label for="usuario">Tu perfil o correo</label>
        <input id="usuario" name="usuario" autocomplete="username" required value="${escapar(usuario)}" autofocus>
        <label for="contrasena">Contraseña</label>
        <input id="contrasena" name="contrasena" type="password" autocomplete="current-password" required>
        <button type="submit">Permitir</button>
      </form>
      <small>Lo que haga la app queda a tu nombre en el historial. Para desconectarla, cambia tu contraseña en Perfiles.</small>`));
  }

  async function atenderAutorizar(req, res, url) {
    const datos = req.method === 'GET' ? Object.fromEntries(url.searchParams) : await leerCuerpo(req);
    if (!datos) return enviarHtml(res, 400, pagina('Error', '<h1>Pedido inválido</h1>'));
    const pedido = revisarPedido(datos);
    if (pedido.error_pagina) return enviarHtml(res, 400, pagina('Error', `<h1>No se puede conectar</h1><p>${escapar(pedido.error_pagina)}</p>`));
    if (pedido.error_app) return volverALaApp(res, pedido, { error: pedido.error_app, ...(pedido.descripcion && { error_description: pedido.descripcion }) });
    if (req.method === 'GET') return formulario(res, 200, datos, pedido);

    const usuario = String(datos.usuario ?? '').trim();
    let quien;
    try {
      quien = usuario && datos.contrasena ? await entrar(usuario, String(datos.contrasena)) : null;
    } catch (error) {
      if (error.statusCode === 429) return formulario(res, 429, datos, pedido, { usuario, error: 'Demasiados intentos. Espera unos minutos.' });
      throw error;
    }
    if (!quien) return formulario(res, 401, datos, pedido, { usuario, error: 'El perfil o la contraseña no son correctos.' });
    if (!quien.perfil_id) return formulario(res, 403, datos, pedido, { usuario, error: 'Entra con tu perfil, no con la cuenta del equipo.' });

    for (const [codigo, guardado] of codigos) if (guardado.vence < Date.now()) codigos.delete(codigo);
    const codigo = randomBytes(32).toString('base64url');
    codigos.set(codigo, {
      cliente_id: pedido.app.id,
      redireccion: pedido.redireccion,
      redireccion_dicha: pedido.redireccion_dicha,
      code_challenge: pedido.code_challenge,
      perfil_id: quien.perfil_id,
      vence: Date.now() + VIDA_CODIGO_MS,
    });
    return volverALaApp(res, pedido, { code: codigo });
  }

  async function atenderToken(req, res) {
    const datos = await leerCuerpo(req);
    const error = (codigo, descripcion, status = 400) => enviarJson(res, status, { error: codigo, ...(descripcion && { error_description: descripcion }) });
    if (!datos) return error('invalid_request');
    // Un cliente público puede mandar su client_id en Basic (sin secreto) en vez de en el cuerpo.
    const basic = String(req.headers.authorization ?? '').match(/^Basic (.+)$/)?.[1];
    const clienteId = datos.client_id ?? (basic && Buffer.from(basic, 'base64').toString('utf8').split(':')[0]);
    if (!cliente(clienteId)) return error('invalid_client', null, 401);

    if (datos.grant_type === 'authorization_code') {
      const guardado = codigos.get(String(datos.code ?? ''));
      codigos.delete(String(datos.code ?? ''));
      if (!guardado || guardado.vence < Date.now() || guardado.cliente_id !== clienteId) return error('invalid_grant');
      // Si la mandó al autorizar, tiene que volver a mandarla igual (OAuth 2.1).
      if (guardado.redireccion_dicha ? datos.redirect_uri !== guardado.redireccion
        : datos.redirect_uri !== undefined && datos.redirect_uri !== guardado.redireccion) return error('invalid_grant');
      const verificador = String(datos.code_verifier ?? '');
      if (!/^[A-Za-z0-9._~-]{43,128}$/.test(verificador)
        || createHash('sha256').update(verificador).digest('base64url') !== guardado.code_challenge) return error('invalid_grant', 'PKCE');
      if (!db.prepare('SELECT 1 FROM perfiles WHERE id = ? AND password_hash IS NOT NULL').get(guardado.perfil_id)) return error('invalid_grant');
      return enviarJson(res, 200, emitirTokens(clienteId, guardado.perfil_id));
    }

    if (datos.grant_type === 'refresh_token') {
      // El de renovación se usa una vez: se cambia por uno nuevo junto con el de acceso.
      const fila = db.prepare(`DELETE FROM oauth_tokens WHERE hash = ? AND tipo = 'renovacion' AND cliente_id = ? RETURNING perfil_id, vence_en`)
        .get(sha256(String(datos.refresh_token ?? '')), clienteId);
      if (!fila || fila.vence_en < new Date().toISOString()) return error('invalid_grant');
      if (!db.prepare('SELECT 1 FROM perfiles WHERE id = ? AND password_hash IS NOT NULL').get(fila.perfil_id)) return error('invalid_grant');
      return enviarJson(res, 200, emitirTokens(clienteId, fila.perfil_id));
    }

    return error('unsupported_grant_type');
  }

  async function atenderRegistro(req, res) {
    const datos = await leerCuerpo(req);
    const error = (descripcion) => enviarJson(res, 400, { error: 'invalid_client_metadata', error_description: descripcion });
    if (!datos || typeof datos !== 'object') return error('JSON inválido');
    const uris = datos.redirect_uris;
    if (!Array.isArray(uris) || uris.length === 0 || uris.length > MAX_URIS) return error('redirect_uris es obligatorio');
    if (!uris.every(redireccionValida)) {
      return enviarJson(res, 400, { error: 'invalid_redirect_uri', error_description: 'Solo https, o http a localhost' });
    }
    const metodo = datos.token_endpoint_auth_method ?? 'none';
    if (metodo !== 'none') return error('Solo clientes públicos (token_endpoint_auth_method "none", con PKCE)');
    const nombre = typeof datos.client_name === 'string' ? datos.client_name.trim().slice(0, MAX_NOMBRE_CLIENTE) : null;

    const ahora = Date.now();
    db.prepare('DELETE FROM oauth_clientes WHERE creado_en < ? AND NOT EXISTS (SELECT 1 FROM oauth_tokens t WHERE t.cliente_id = oauth_clientes.id)')
      .run(new Date(ahora - VIDA_CLIENTE_SIN_USO_MS).toISOString());
    if (db.prepare('SELECT COUNT(*) AS total FROM oauth_clientes').get().total >= MAX_CLIENTES) {
      return enviarJson(res, 503, { error: 'temporarily_unavailable' });
    }
    const id = randomUUID();
    db.prepare('INSERT INTO oauth_clientes (id, nombre, redirect_uris, creado_en) VALUES (?, ?, ?, ?)')
      .run(id, nombre || null, JSON.stringify(uris), new Date(ahora).toISOString());
    return enviarJson(res, 201, {
      client_id: id,
      client_id_issued_at: Math.floor(ahora / 1000),
      client_name: nombre || undefined,
      redirect_uris: uris,
      grant_types: ['authorization_code', 'refresh_token'],
      response_types: ['code'],
      token_endpoint_auth_method: 'none',
    });
  }

  return {
    urlMetadatosRecurso,
    recurso,

    // true si la ruta es de OAuth (y ya se contestó).
    async atender(req, res, url) {
      const { pathname } = url;
      if (req.method === 'OPTIONS' && (RUTAS_RECURSO.includes(pathname) || RUTAS_SERVIDOR.includes(pathname) || pathname === rutas.token || pathname === rutas.registro)) {
        res.writeHead(204, {
          'Access-Control-Allow-Origin': '*',
          'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
          'Access-Control-Allow-Headers': 'Content-Type, Authorization, MCP-Protocol-Version',
          'Access-Control-Max-Age': '86400',
        });
        res.end();
        return true;
      }
      if (RUTAS_RECURSO.includes(pathname) && req.method === 'GET') return enviarJson(res, 200, metadatosRecurso, { 'Cache-Control': 'public, max-age=3600' }), true;
      if (RUTAS_SERVIDOR.includes(pathname) && req.method === 'GET') return enviarJson(res, 200, metadatosServidor, { 'Cache-Control': 'public, max-age=3600' }), true;
      if (pathname === rutas.autorizar && ['GET', 'POST'].includes(req.method)) return await atenderAutorizar(req, res, url), true;
      if (pathname === rutas.token && req.method === 'POST') return await atenderToken(req, res), true;
      if (pathname === rutas.registro && req.method === 'POST') return await atenderRegistro(req, res), true;
      if (pathname.startsWith(`${OAUTH_PREFIJO}/`) || RUTAS_RECURSO.includes(pathname) || RUTAS_SERVIDOR.includes(pathname)) {
        return enviarJson(res, 405, { error: 'method_not_allowed' }), true;
      }
      return false;
    },

    // { perfil_id, nombre } del token de acceso, o null si no vale (no existe, venció o el perfil ya no tiene contraseña).
    usuarioDeToken(token) {
      const fila = db.prepare(`SELECT p.id AS perfil_id, p.nombre, t.cliente_id, c.nombre AS app
        FROM oauth_tokens t JOIN perfiles p ON p.id = t.perfil_id JOIN oauth_clientes c ON c.id = t.cliente_id
        WHERE t.hash = ? AND t.tipo = 'acceso' AND t.vence_en > ? AND p.password_hash IS NOT NULL`).get(sha256(token), new Date().toISOString());
      return fila ? { perfil_id: fila.perfil_id, nombre: fila.nombre, app: { id: fila.cliente_id, nombre: fila.app ?? '' } } : null;
    },
  };
}
