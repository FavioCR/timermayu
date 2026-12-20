import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { execFile } from 'node:child_process';
import { mkdtemp, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { promisify } from 'node:util';
import { createApp, PERMITIDO_AL_DELEGADO } from '../src/server.mjs';
import { descripcionATexto, HERRAMIENTAS, textoADescripcion } from '../src/mcp.mjs';
import { comoActualizar, huellaDe, NOVEDADES, VERSION_ACTUAL } from '../src/novedades-mcp.mjs';
import { redireccionValida } from '../src/oauth.mjs';

const password = 'test-password';
const basic = (usuario, contrasena) => `Basic ${Buffer.from(`${usuario}:${contrasena}`).toString('base64')}`;
const equipo = basic('pendientes', password);
const PUBLICA = 'https://pendientes.example.com';

async function startServer(t, opciones = {}) {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'timermayu-mcp-test-'));
  const server = createApp({ dataDir, authPassword: password, urlPublica: PUBLICA, urlTablero: `${PUBLICA}/pendientes/`, ...opciones });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const api = async (method, ruta, body, headers = { Authorization: equipo }) => {
    const respuesta = await fetch(`${base}/api/pendientes${ruta}`, {
      method, headers: body ? { ...headers, 'Content-Type': 'application/json' } : headers, body: body ? JSON.stringify(body) : undefined,
    });
    return { status: respuesta.status, datos: await respuesta.json().catch(() => null) };
  };
  // Le pone contraseña a un perfil desde la cuenta del equipo.
  const conContrasena = async (nombre) => {
    const { datos } = await api('GET', '/perfiles');
    const perfil = datos.perfiles.find((p) => p.nombre === nombre);
    const contrasena = `clave-de-${nombre}`;
    assert.equal((await api('PUT', `/perfiles/${perfil.id}/contrasena`, { contrasena })).status, 200);
    return { perfil, contrasena, auth: basic(nombre, contrasena) };
  };
  let siguiente = 1;
  const mcp = async (autorizacion, method, params, { notificacion = false } = {}) => fetch(`${base}/api/pendientes/mcp`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream', ...(autorizacion && { Authorization: autorizacion }) },
    body: JSON.stringify({ jsonrpc: '2.0', method, ...(params && { params }), ...(!notificacion && { id: siguiente++ }) }),
  });
  // Llama a una herramienta y devuelve { error, datos } (datos: el JSON que devolvió, o el texto si fue un error).
  const herramienta = async (autorizacion, name, args = {}) => {
    const respuesta = await mcp(autorizacion, 'tools/call', { name, arguments: args });
    assert.equal(respuesta.status, 200);
    const { result } = await respuesta.json();
    const texto = result.content[0].text;
    return { error: result.isError, datos: result.isError ? texto : JSON.parse(texto), contenido: result.content };
  };
  return { base, dataDir, api, conContrasena, mcp, herramienta, server };
}

test('la descripción va y vuelve entre Markdown y el documento del editor', () => {
  const perfiles = [{ id: 'p1', nombre: 'Ana' }, { id: 'p2', nombre: 'Ana María' }];
  const texto = [
    '# Objetivo',
    'Que **funcione** con _cuidado_ y `código`, ver [la guía](https://ejemplo.com). Avísale a @Ana María y a @ana.',
    '- uno',
    '  - uno punto uno',
    '- [x] hecho',
    '- [ ] por hacer',
    '1. primero',
    '2. segundo',
    '```js',
    'const a = 1;',
    '```',
  ].join('\n');
  const bloques = JSON.parse(textoADescripcion(texto, perfiles));
  assert.equal(bloques[0].type, 'heading');
  assert.equal(bloques[0].props.level, 1);
  const parrafo = bloques[1].content;
  assert.deepEqual(parrafo.filter((p) => p.type === 'mencion').map((p) => p.props.id), ['p2', 'p1']);
  assert.ok(parrafo.some((p) => p.type === 'link' && p.href === 'https://ejemplo.com'));
  assert.ok(parrafo.some((p) => p.styles?.bold && p.text === 'funcione'));
  assert.equal(bloques[2].type, 'bulletListItem');
  assert.equal(bloques[2].children[0].content[0].text, 'uno punto uno');
  assert.deepEqual(bloques.filter((b) => b.type === 'checkListItem').map((b) => b.props.checked), [true, false]);
  assert.equal(bloques.at(-1).type, 'codeBlock');
  assert.ok(bloques.every((b) => typeof b.id === 'string'));
  // Y de vuelta, igual (salvo la mención en minúsculas, que queda con el nombre del perfil).
  assert.equal(descripcionATexto(JSON.stringify(bloques)), texto.replace('@ana.', '@Ana.'));
  assert.equal(descripcionATexto(null), '');
  assert.equal(descripcionATexto('no es json'), '');
});

test('solo se aceptan redirecciones https, o http a la propia máquina', () => {
  assert.ok(redireccionValida('https://chatgpt.com/connector_platform_oauth_redirect'));
  assert.ok(redireccionValida('http://localhost:33418/callback'));
  assert.ok(redireccionValida('http://127.0.0.1:5000/cb'));
  assert.ok(!redireccionValida('http://ejemplo.com/cb'));
  assert.ok(!redireccionValida('javascript:alert(1)'));
  assert.ok(!redireccionValida('https://ejemplo.com/cb#x'));
  assert.ok(!redireccionValida(42));
});

test('el MCP pide credenciales y dice dónde conseguirlas', async (t) => {
  const { base, mcp } = await startServer(t);
  const sin = await mcp(null, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'x', version: '1' } });
  assert.equal(sin.status, 401);
  assert.equal(sin.headers.get('access-control-allow-origin'), '*');
  assert.match(sin.headers.get('access-control-expose-headers'), /WWW-Authenticate/);
  assert.equal(sin.headers.get('www-authenticate'), `Bearer resource_metadata="${PUBLICA}/api/pendientes/.well-known/oauth-protected-resource"`);
  assert.equal((await mcp('Bearer token-que-no-existe', 'ping')).status, 401);
  assert.equal((await mcp(basic('pendientes', 'otra'), 'ping')).status, 401);

  // Los metadatos, bajo /api/pendientes y en la raíz (como los buscan los clientes).
  for (const ruta of ['/api/pendientes/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/api/pendientes/mcp']) {
    const recurso = await (await fetch(`${base}${ruta}`)).json();
    assert.equal(recurso.resource, `${PUBLICA}/api/pendientes/mcp`);
    assert.deepEqual(recurso.authorization_servers, [`${PUBLICA}/api/pendientes`]);
  }
  for (const ruta of ['/api/pendientes/.well-known/oauth-authorization-server', '/.well-known/oauth-authorization-server/api/pendientes']) {
    const servidor = await (await fetch(`${base}${ruta}`)).json();
    assert.equal(servidor.issuer, `${PUBLICA}/api/pendientes`);
    assert.equal(servidor.token_endpoint, `${PUBLICA}/api/pendientes/oauth/token`);
    assert.equal(servidor.registration_endpoint, `${PUBLICA}/api/pendientes/oauth/registro`);
    assert.deepEqual(servidor.code_challenge_methods_supported, ['S256']);
  }
  // Sin flujo por GET.
  assert.equal((await fetch(`${base}/api/pendientes/mcp`, { headers: { Authorization: equipo } })).status, 405);
});

test('las llamadas internas del MCP no se pueden hacer desde afuera', async (t) => {
  const { base } = await startServer(t);
  const respuesta = await fetch(`${base}/api/pendientes`, { headers: { 'X-Interno': 'a'.repeat(64), 'X-Interno-Perfil': '' } });
  assert.equal(respuesta.status, 401);
});

test('con el MCP se crean, listan, ven, mueven y comentan pendientes como la persona', async (t) => {
  const { api, conContrasena, mcp, herramienta } = await startServer(t);
  const diego = await conContrasena('Diego');
  const favio = await conContrasena('Favio');

  const inicio = await mcp(diego.auth, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'prueba', version: '1' } });
  assert.equal(inicio.status, 200);
  assert.equal(inicio.headers.get('access-control-allow-origin'), '*');
  const { result } = await inicio.json();
  assert.equal(result.protocolVersion, '2025-06-18');
  assert.equal(result.serverInfo.name, 'pendientes');
  assert.ok(result.capabilities.tools);
  // Una versión que no conoce: contesta con la última.
  const otra = await (await mcp(diego.auth, 'initialize', { protocolVersion: '1999-01-01' })).json();
  assert.equal(otra.result.protocolVersion, '2025-11-25');

  const notificacion = await mcp(diego.auth, 'notifications/initialized', undefined, { notificacion: true });
  assert.equal(notificacion.status, 202);
  assert.equal((await (await mcp(diego.auth, 'ping')).json()).result.constructor, Object);
  assert.equal((await (await mcp(diego.auth, 'no/existe')).json()).error.code, -32601);

  const { result: { tools } } = await (await mcp(diego.auth, 'tools/list')).json();
  const nombres = tools.map((h) => h.name);
  for (const nombre of ['ver_contexto', 'mi_bandeja', 'listar_pendientes', 'ver_pendiente', 'crear_pendiente', 'actualizar_pendiente', 'comentar_pendiente']) {
    assert.ok(nombres.includes(nombre), nombre);
  }
  // Lo único que borra son los mensajes propios del chat.
  assert.deepEqual(nombres.filter((n) => n.includes('borrar')), ['borrar_comentario', 'borrar_mensaje']);
  assert.deepEqual(tools.filter((h) => h.annotations.destructiveHint).map((h) => h.name), ['borrar_comentario', 'olvidar', 'borrar_mensaje']);
  assert.ok(tools.every((h) => h.inputSchema.type === 'object' && typeof h.annotations.readOnlyHint === 'boolean'));
  // Los parámetros de archivo de ChatGPT: declaran las cuatro propiedades y exigen solo download_url y file_id.
  for (const herramientaConArchivos of tools.filter((h) => h._meta?.['openai/fileParams'])) {
    for (const campo of herramientaConArchivos._meta['openai/fileParams']) {
      const esquema = herramientaConArchivos.inputSchema.properties[campo];
      assert.deepEqual(Object.keys(esquema.properties).sort(), ['download_url', 'file_id', 'file_name', 'mime_type']);
      assert.deepEqual(esquema.required, ['download_url', 'file_id']);
      assert.equal(esquema.additionalProperties, false);
    }
  }

  const contexto = await herramienta(diego.auth, 'ver_contexto');
  assert.equal(contexto.datos.yo.nombre, 'Diego');
  assert.deepEqual(contexto.datos.perfiles.map((p) => p.nombre).sort(), ['Diego', 'Favio', 'Junior']);
  assert.deepEqual(contexto.datos.memoria_del_equipo, { texto: '(vacía: nadie escribió todavía)', version: 0 });

  // La memoria del equipo: el agente agrega notas o la reescribe sobre la versión que leyó, y la ven todos en ver_contexto.
  assert.equal((await herramienta(diego.auth, 'escribir_memoria', { agregar: '- Junior sabe más de frontend' })).datos.version, 1);
  await api('PUT', '/memoria', { texto: '- Junior sabe más de frontend\n- Favio: pagos', version: 1 });
  const vieja = await herramienta(diego.auth, 'escribir_memoria', { reemplazar: 'pisado', version: 1 });
  assert.equal(vieja.error, true);
  assert.match(vieja.datos, /Alguien cambió la memoria/);
  const { memoria_del_equipo: memoria } = (await herramienta(diego.auth, 'ver_contexto')).datos;
  assert.deepEqual([memoria.texto, memoria.version, memoria.ultima_edicion.de], ['- Junior sabe más de frontend\n- Favio: pagos', 2, 'Equipo']);
  assert.equal((await herramienta(diego.auth, 'escribir_memoria', { reemplazar: '- Junior: frontend y diseño', version: 2 })).datos.version, 3);
  assert.equal((await herramienta(diego.auth, 'escribir_memoria', {})).error, true);
  assert.equal((await herramienta(diego.auth, 'escribir_memoria', { reemplazar: 'x' })).error, true);

  const { datos: { proyecto } } = await api('POST', '/proyectos', { nombre: 'Web' });
  assert.ok(proyecto);
  await api('POST', '/etiquetas', { nombre: 'Urgente' });

  const creado = await herramienta(diego.auth, 'crear_pendiente', {
    titulo: 'Arreglar el login',
    descripcion: '## Pasos\n- reproducir\n- arreglar\n\nRevisa esto @Favio',
    responsable: 'yo',
    proyecto: 'web',
    tipo: 'fix',
    etiquetas: ['urgente'],
    revisores: ['Favio'],
  });
  assert.equal(creado.error, false);
  const nuevo = creado.datos.creado;
  assert.equal(nuevo.titulo, 'Arreglar el login');
  assert.equal(nuevo.responsable, 'Diego');
  assert.equal(nuevo.proyecto, 'Web');
  assert.equal(nuevo.tipo, 'fix');
  assert.deepEqual(nuevo.etiquetas, ['Urgente']);
  assert.deepEqual(nuevo.revisores, ['Favio']);
  assert.equal(nuevo.creado_por, 'Diego');
  assert.equal(nuevo.enlace, `${PUBLICA}/pendientes/?p=${nuevo.id}`);

  // Quedó a nombre de Diego en el historial, y la mención le avisó a Favio.
  const { datos: { actividad } } = await api('GET', `/${nuevo.id}/actividad`, undefined, { Authorization: diego.auth });
  assert.ok(actividad.some((a) => a.tipo === 'creado' && a.autor === 'Diego'));
  const { datos: avisosFavio } = await api('GET', '/notificaciones', undefined, { Authorization: favio.auth });
  assert.ok(avisosFavio.notificaciones.some((n) => n.actividad.pendiente_id === nuevo.id));

  const lista = await herramienta(diego.auth, 'listar_pendientes', { responsable: 'Diego' });
  assert.equal(lista.datos.total, 1);
  assert.equal((await herramienta(diego.auth, 'listar_pendientes', { buscar: `#${nuevo.numero}` })).datos.pendientes[0].id, nuevo.id);
  assert.equal((await herramienta(diego.auth, 'listar_pendientes', { buscar: 'LOGIN' })).datos.total, 1);
  assert.equal((await herramienta(diego.auth, 'listar_pendientes', { responsable: 'nadie' })).datos.total, 0);

  const visto = await herramienta(diego.auth, 'ver_pendiente', { pendiente: `#${nuevo.numero}` });
  assert.equal(visto.datos.descripcion, '## Pasos\n- reproducir\n- arreglar\nRevisa esto @Favio');

  const comentado = await herramienta(diego.auth, 'comentar_pendiente', { pendiente: String(nuevo.numero), texto: 'Ya casi @Favio' });
  assert.equal(comentado.datos.mensaje.autor, 'Diego');

  const agregado = await herramienta(diego.auth, 'actualizar_pendiente', { pendiente: nuevo.id, agregar_a_descripcion: '- [ ] probar en el celular' });
  assert.equal(agregado.error, false);
  const conAgregado = await herramienta(diego.auth, 'ver_pendiente', { pendiente: nuevo.id });
  assert.match(conAgregado.datos.descripcion, /- arreglar\nRevisa esto @Favio\n- \[ \] probar en el celular$/);
  assert.equal(conAgregado.datos.chat.mensajes.at(-1).texto, 'Ya casi @Favio');

  // A Hecho: se le pide la revisión a Favio, que la ve en su bandeja y lo aprueba.
  const hecho = await herramienta(diego.auth, 'actualizar_pendiente', { pendiente: nuevo.id, estado: 'hecho' });
  assert.equal(hecho.datos.actualizado.estado, 'hecho');
  assert.deepEqual(hecho.datos.actualizado.revision_pedida_a, ['Favio']);
  const bandeja = await herramienta(favio.auth, 'mi_bandeja');
  assert.deepEqual(bandeja.datos.me_piden_revisar.map((p) => p.id), [nuevo.id]);
  const aprobado = await herramienta(favio.auth, 'aprobar_pendiente', { pendiente: nuevo.id });
  assert.deepEqual(aprobado.datos.aprobado.aprobado_por, ['Favio']);
  assert.equal((await herramienta(diego.auth, 'listar_pendientes', {})).datos.total, 0);
  assert.equal((await herramienta(diego.auth, 'listar_pendientes', { incluir_hechos: true })).datos.total, 1);

  // Rebotarlo lo devuelve a Haciendo; traspasarlo cambia el responsable.
  const rebotado = await herramienta(favio.auth, 'rebotar_pendiente', { pendiente: nuevo.id, nota: 'Falta el celular' });
  assert.equal(rebotado.datos.rebotado.estado, 'haciendo');
  const traspasado = await herramienta(diego.auth, 'traspasar_pendiente', { pendiente: nuevo.id, a: 'junior', nota: 'Te toca' });
  assert.equal(traspasado.datos.traspasado.responsable, 'Junior');

  // Los errores vuelven como texto para que el modelo corrija.
  const sinProyecto = await herramienta(diego.auth, 'crear_pendiente', { titulo: 'X', proyecto: 'No existe' });
  assert.equal(sinProyecto.error, true);
  assert.match(sinProyecto.datos, /No hay un proyecto "No existe"\. Proyectos: Web/);
  const sinPendiente = await herramienta(diego.auth, 'ver_pendiente', { pendiente: '#9999' });
  assert.match(sinPendiente.datos, /No encontré el pendiente #9999/);
  const invalido = await herramienta(diego.auth, 'crear_pendiente', { proyecto: 'ninguno', titulo: '' });
  assert.match(invalido.datos, /422: texto_invalido/);
  const desconocida = await (await mcp(diego.auth, 'tools/call', { name: 'borrar_todo', arguments: {} })).json();
  assert.equal(desconocida.error.code, -32602);

  const actividadReciente = await herramienta(diego.auth, 'actividad_reciente', { limite: 5 });
  assert.equal(actividadReciente.datos.actividad.length, 5);
});

test('con el MCP se ven y se atienden las observaciones que la IA anotó del chat de lo que está en Hecho', async (t) => {
  // Una IA falsa: anota como observación el último mensaje de Favio.
  const ia = http.createServer(async (req, res) => {
    const partes = [];
    for await (const parte of req) partes.push(parte);
    const cuerpo = JSON.parse(Buffer.concat(partes).toString('utf8'));
    const texto = typeof cuerpo.input === 'string' ? cuerpo.input : cuerpo.input[0].text;
    const alias = [...texto.matchAll(/\[(m\d+)\] [^\n]* · Favio \(después de Hecho\)/g)].map((m) => m[1]);
    const respuesta = /sin tipo/.test(cuerpo.system_instruction) ? { tipo: 'fix' } : {
      observaciones: alias.length ? [{
        existente: null, titulo: 'Redirigir al pago después del login', detalle: 'Hoy se queda en el panel.', responsable: 'Diego',
        mensajes: alias, estado: 'abierta', resuelta_en: null, pendiente: null, motivo: null,
      }] : [],
    };
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify(respuesta) }] }] }));
  });
  await new Promise((resolve) => ia.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => ia.close(resolve)));
  const { api, conContrasena, herramienta } = await startServer(t, { basesIA: { gemini: `http://127.0.0.1:${ia.address().port}` }, esperaObservacionesMs: 30 });
  await api('PUT', '/ia', { proveedor: 'gemini', claves: { gemini: 'AIza-falsa-mcp' } });
  const diego = await conContrasena('Diego');
  const favio = await conContrasena('Favio');

  const { datos: { creado } } = await herramienta(diego.auth, 'crear_pendiente', { proyecto: 'ninguno', titulo: 'Compra de planes', responsable: 'yo', tipo: 'feat' });
  assert.match((await herramienta(diego.auth, 'leer_observaciones', { pendiente: `#${creado.numero}` })).datos, /422: observaciones_solo_hechos/);
  await herramienta(diego.auth, 'actualizar_pendiente', { pendiente: creado.numero, estado: 'hecho' });
  await herramienta(favio.auth, 'comentar_pendiente', { pendiente: creado.numero, texto: 'Inicio sesión y no me lleva a pagar' });
  for (let i = 0; i < 200; i++) {
    const { datos } = await api('GET', `/${creado.id}/observaciones`, undefined, { Authorization: diego.auth });
    if (datos.observaciones.length && !datos.lectura) break;
    await new Promise((listo) => setTimeout(listo, 10));
  }

  // En la bandeja de Diego (es el responsable), en el pendiente y en la lista.
  const { datos: bandeja } = await herramienta(diego.auth, 'mi_bandeja');
  assert.equal(bandeja.observaciones_abiertas.length, 1);
  const [observacion] = bandeja.observaciones_abiertas;
  assert.equal(observacion.titulo, 'Redirigir al pago después del login');
  assert.equal(observacion.sugerida_para, 'Diego');
  assert.deepEqual(observacion.pedida_por, ['Favio']);
  assert.equal(observacion.mensajes[0].texto, 'Inicio sesión y no me lleva a pagar');
  assert.equal(observacion.pendiente.numero, creado.numero);
  assert.equal((await herramienta(favio.auth, 'mi_bandeja')).datos.observaciones_abiertas, undefined);
  const { datos: visto } = await herramienta(favio.auth, 'ver_pendiente', { pendiente: creado.numero });
  assert.equal(visto.observaciones_abiertas, 1);
  assert.deepEqual(visto.observaciones.map((o) => [o.titulo, o.estado]), [['Redirigir al pago después del login', 'abierta']]);
  assert.equal((await herramienta(favio.auth, 'listar_observaciones')).datos.total, 1);
  assert.equal((await herramienta(favio.auth, 'listar_observaciones', { responsable: 'Favio' })).datos.total, 0);

  // Crear el pendiente que la atiende: queda enlazado y la observación, derivada.
  assert.match((await herramienta(diego.auth, 'atender_observacion', { observacion: 'la primera', accion: 'descartar' })).datos, /por su id/);
  const { datos: atendida } = await herramienta(diego.auth, 'atender_observacion', {
    observacion: observacion.id, accion: 'crear_pendiente', responsable: 'Favio',
  });
  assert.equal(atendida.creado.titulo, 'Redirigir al pago después del login');
  assert.equal(atendida.creado.responsable, 'Favio');
  assert.equal(atendida.observacion.estado, 'derivada');
  assert.equal(atendida.observacion.pendiente_creado.numero, atendida.creado.numero);
  const { datos: nuevo } = await herramienta(diego.auth, 'ver_pendiente', { pendiente: atendida.creado.numero });
  assert.match(nuevo.descripcion, new RegExp(`A partir de \\[#${creado.numero} Compra de planes\\]`));
  assert.match(nuevo.descripcion, /> Favio: Inicio sesión y no me lleva a pagar/);
  assert.equal((await herramienta(diego.auth, 'listar_observaciones')).datos.total, 0);
  assert.equal((await herramienta(diego.auth, 'listar_observaciones', { estado: 'derivada' })).datos.total, 1);
  assert.match((await herramienta(diego.auth, 'atender_observacion', { observacion: observacion.id, accion: 'descartar' })).datos, /409: observacion_derivada/);
});

test('con el MCP se usan las áreas y se ven y publican anuncios', async (t) => {
  const { api, conContrasena, herramienta } = await startServer(t);
  const diego = await conContrasena('Diego');
  const favio = await conContrasena('Favio');
  const { datos: { area: rrhh } } = await api('POST', '/areas', { nombre: 'RRHH', miembros: [favio.perfil.id] });
  await api('POST', '/areas', { nombre: 'Desarrollo', usa_tipos: true, miembros: [diego.perfil.id] });

  const contexto = (await herramienta(favio.auth, 'ver_contexto')).datos;
  assert.deepEqual(contexto.yo.areas, ['RRHH']);
  assert.deepEqual(contexto.areas.map((a) => [a.nombre, a.personas, a.tipos[0].split(' ')[0]]), [['Desarrollo', ['Diego'], 'feat'], ['RRHH', ['Favio'], 'selección']]);

  // Sin decir el área, la de quien lo hace; se puede cambiar y filtrar por área.
  const creado = (await herramienta(favio.auth, 'crear_pendiente', { proyecto: 'ninguno', titulo: 'Contratar diseñador', responsable: 'yo' })).datos.creado;
  assert.equal(creado.area, 'RRHH');
  const otro = (await herramienta(favio.auth, 'crear_pendiente', { proyecto: 'ninguno', titulo: 'Arreglar el login', area: 'desarrollo' })).datos.creado;
  assert.equal(otro.area, 'Desarrollo');
  assert.equal((await herramienta(favio.auth, 'actualizar_pendiente', { pendiente: `#${otro.numero}`, area: 'ninguna' })).datos.actualizado.area, undefined);
  assert.deepEqual((await herramienta(favio.auth, 'listar_pendientes', { area: 'RRHH' })).datos.pendientes.map((p) => p.titulo), ['Contratar diseñador']);
  const mala = await herramienta(favio.auth, 'crear_pendiente', { proyecto: 'ninguno', titulo: 'X', area: 'Ventas' });
  assert.equal(mala.error, true);
  assert.match(mala.datos, /No hay un área "Ventas". Áreas: Desarrollo, RRHH/);

  // Publicar: para todos o para un área.
  const publicado = (await herramienta(favio.auth, 'publicar_anuncio', { texto: 'Feriado el lunes', fijar: true })).datos;
  assert.deepEqual([publicado.publicado.para, publicado.publicado.fijado, publicado.avisados], ['Todo el equipo', true, 2]);
  assert.equal((await herramienta(diego.auth, 'publicar_anuncio', { texto: 'Entrevistas el martes', area: 'RRHH' })).datos.publicado.para, 'Área RRHH');
  assert.equal((await herramienta(diego.auth, 'publicar_anuncio', { texto: '  ' })).error, true);

  // Lo sin leer sale en la bandeja; verlo lo deja leído.
  assert.deepEqual((await herramienta(diego.auth, 'mi_bandeja')).datos.anuncios_sin_leer.map((a) => a.texto), ['Feriado el lunes']);
  const vistos = (await herramienta(diego.auth, 'ver_anuncios', { solo_sin_leer: true })).datos.anuncios;
  assert.deepEqual(vistos.map((a) => [a.de, a.texto, a.falta_leer]), [['Favio', 'Feriado el lunes', ['Junior']]]);
  assert.equal((await herramienta(diego.auth, 'mi_bandeja')).datos.anuncios_sin_leer, undefined);
  const todos = (await herramienta(favio.auth, 'ver_anuncios')).datos.anuncios;
  assert.deepEqual(todos.map((a) => [a.texto, a.leido_por]), [['Feriado el lunes', ['Diego']], ['Entrevistas el martes', ['Favio']]]);
  assert.deepEqual((await herramienta(favio.auth, 'ver_anuncios', { area: 'rrhh' })).datos.anuncios.map((a) => a.texto), ['Entrevistas el martes']);
  assert.equal(rrhh.nombre, 'RRHH');
});

test('ChatGPT o Claude se conectan con OAuth: registro, acceso con el perfil, PKCE, renovación y revocación', async (t) => {
  const { base, dataDir, api, conContrasena, mcp, herramienta } = await startServer(t);
  const diego = await conContrasena('Diego');
  const redirect = 'https://chatgpt.com/connector_platform_oauth_redirect';
  const post = (ruta, cuerpo, tipo = 'form') => fetch(`${base}/api/pendientes/oauth/${ruta}`, {
    method: 'POST',
    redirect: 'manual',
    headers: { 'Content-Type': tipo === 'json' ? 'application/json' : 'application/x-www-form-urlencoded' },
    body: tipo === 'json' ? JSON.stringify(cuerpo) : new URLSearchParams(cuerpo),
  });

  // Registro dinámico: solo clientes públicos con redirecciones https (o localhost).
  assert.equal((await post('registro', { redirect_uris: ['http://malo.com/cb'] }, 'json')).status, 400);
  assert.equal((await post('registro', { redirect_uris: [redirect], token_endpoint_auth_method: 'client_secret_basic' }, 'json')).status, 400);
  const registro = await post('registro', { redirect_uris: [redirect], client_name: 'ChatGPT', token_endpoint_auth_method: 'none' }, 'json');
  assert.equal(registro.status, 201);
  const { client_id: clientId } = await registro.json();

  const verificador = randomBytes(48).toString('base64url');
  const reto = createHash('sha256').update(verificador).digest('base64url');
  const pedido = {
    response_type: 'code', client_id: clientId, redirect_uri: redirect, code_challenge: reto, code_challenge_method: 'S256',
    state: 'estado-123', resource: `${PUBLICA}/api/pendientes/mcp`, scope: 'pendientes',
  };

  // La página de acceso dice qué app es; una redirección que no registró no se usa nunca.
  const pagina = await fetch(`${base}/api/pendientes/oauth/autorizar?${new URLSearchParams(pedido)}`);
  assert.equal(pagina.status, 200);
  assert.equal(pagina.headers.get('x-frame-options'), 'DENY');
  const html = await pagina.text();
  assert.match(html, /ChatGPT/);
  assert.match(html, /chatgpt\.com/);
  const ajena = await fetch(`${base}/api/pendientes/oauth/autorizar?${new URLSearchParams({ ...pedido, redirect_uri: 'https://malo.com/cb' })}`, { redirect: 'manual' });
  assert.equal(ajena.status, 400);
  const sinPkce = await fetch(`${base}/api/pendientes/oauth/autorizar?${new URLSearchParams({ ...pedido, code_challenge_method: 'plain' })}`, { redirect: 'manual' });
  assert.equal(sinPkce.status, 303);
  assert.equal(new URL(sinPkce.headers.get('location')).searchParams.get('error'), 'invalid_request');

  // Contraseña equivocada, cuenta del equipo, y por fin la buena.
  assert.equal((await post('autorizar', { ...pedido, usuario: 'Diego', contrasena: 'mala' })).status, 401);
  assert.equal((await post('autorizar', { ...pedido, usuario: 'pendientes', contrasena: password })).status, 403);
  const permitido = await post('autorizar', { ...pedido, usuario: 'diego', contrasena: diego.contrasena });
  assert.equal(permitido.status, 303);
  const vuelta = new URL(permitido.headers.get('location'));
  assert.equal(vuelta.origin + vuelta.pathname, redirect);
  assert.equal(vuelta.searchParams.get('state'), 'estado-123');
  assert.equal(vuelta.searchParams.get('iss'), `${PUBLICA}/api/pendientes`);
  const codigo = vuelta.searchParams.get('code');

  // El código solo con el verificador correcto, y una sola vez.
  assert.equal((await post('token', { grant_type: 'authorization_code', code: codigo, client_id: clientId, redirect_uri: redirect, code_verifier: 'x'.repeat(43) })).status, 400);
  // Si mandó redirect_uri al autorizar, tiene que repetirla al cambiar el código.
  const sinRedireccion = new URL((await post('autorizar', { ...pedido, usuario: 'Diego', contrasena: diego.contrasena })).headers.get('location')).searchParams.get('code');
  assert.equal((await post('token', { grant_type: 'authorization_code', code: sinRedireccion, client_id: clientId, code_verifier: verificador })).status, 400);
  const otroCodigo = new URL((await post('autorizar', { ...pedido, usuario: 'Diego', contrasena: diego.contrasena })).headers.get('location')).searchParams.get('code');
  const token = await post('token', { grant_type: 'authorization_code', code: otroCodigo, client_id: clientId, redirect_uri: redirect, code_verifier: verificador });
  assert.equal(token.status, 200);
  const tokens = await token.json();
  assert.equal(tokens.token_type, 'Bearer');
  assert.equal(tokens.expires_in, 3600);
  assert.equal((await post('token', { grant_type: 'authorization_code', code: otroCodigo, client_id: clientId, code_verifier: verificador })).status, 400);

  // Con el token, el MCP es Diego.
  const bearer = `Bearer ${tokens.access_token}`;
  assert.equal((await herramienta(bearer, 'ver_contexto')).datos.yo.nombre, 'Diego');
  // El token del MCP no sirve para el resto del API.
  assert.equal((await api('GET', '', undefined, { Authorization: bearer })).status, 401);

  // Renovar da tokens nuevos y gasta el de renovación.
  const renovado = await post('token', { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: clientId });
  assert.equal(renovado.status, 200);
  const nuevos = await renovado.json();
  assert.notEqual(nuevos.access_token, tokens.access_token);
  assert.equal((await post('token', { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: clientId })).status, 400);
  assert.equal((await herramienta(`Bearer ${nuevos.access_token}`, 'ver_contexto')).datos.yo.nombre, 'Diego');

  // Si se quedó con las herramientas de antes, el aviso trae los pasos de esa app; renovar el acceso no la pone al día.
  const db = new DatabaseSync(path.join(dataDir, 'pendientes.db'));
  t.after(() => db.close());
  assert.equal(db.prepare('SELECT COUNT(*) AS n FROM mcp_apps WHERE app = ?').get(clientId).n, 1);
  db.exec('UPDATE mcp_apps SET version = 0');
  assert.match((await herramienta(`Bearer ${nuevos.access_token}`, 'listar_pendientes')).contenido[1].text, /configuración de ChatGPT/);

  // Cambiar la contraseña desconecta la app.
  assert.equal((await api('PUT', `/perfiles/${diego.perfil.id}/contrasena`, { contrasena: 'otra-clave-nueva' }, { Authorization: diego.auth })).status, 200);
  assert.equal((await mcp(`Bearer ${nuevos.access_token}`, 'ping')).status, 401);
  assert.equal((await post('token', { grant_type: 'refresh_token', refresh_token: nuevos.refresh_token, client_id: clientId })).status, 400);
});

// Un sitio "de internet" con archivos para adjuntar.
async function startSitio(t, archivos) {
  const server = http.createServer((req, res) => {
    const archivo = archivos[req.url];
    if (!archivo) return res.writeHead(404).end();
    res.writeHead(200, { 'Content-Type': archivo.tipo ?? 'application/octet-stream', ...archivo.headers });
    return res.end(archivo.contenido);
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return `http://127.0.0.1:${server.address().port}`;
}

const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
const GRANDE = Buffer.alloc(9 * 1024 * 1024, 7); // más de una parte de 8 MB

test('el MCP adjunta desde una dirección y deja ver imágenes y archivos, sin pasar el contenido por el modelo', async (t) => {
  const sitio = await startSitio(t, {
    '/captura.png': { contenido: PNG, tipo: 'image/png' },
    '/docs/notas.md': { contenido: Buffer.from('# Notas\nTodo bien ✅\n'), tipo: 'text/markdown' },
    '/descarga': { contenido: GRANDE, headers: { 'Content-Disposition': "attachment; filename*=UTF-8''video%20largo.bin" } },
  });
  const { base, herramienta } = await startServer(t, { imagenesDeRedesInternas: true });
  const { herramienta: sinRedesInternas } = await startServer(t);
  const crear = async (h, auth) => (await h(auth, 'crear_pendiente', { proyecto: 'ninguno', titulo: 'Con archivos', tipo: null })).datos.creado;
  const pendiente = await crear(herramienta, equipo);

  // Un archivo de texto a la lista del pendiente; se lee con ver_archivo.
  const md = await herramienta(equipo, 'adjuntar_desde_url', { pendiente: `#${pendiente.numero}`, url: `${sitio}/docs/notas.md` });
  assert.equal(md.error, false, md.datos);
  assert.equal(md.datos.archivo.nombre, 'notas.md');
  assert.equal(md.datos.en, 'archivos del pendiente');
  const leido = await herramienta(equipo, 'ver_archivo', { archivo: md.datos.archivo.id });
  assert.equal(leido.datos.contenido, '# Notas\nTodo bien ✅\n');
  assert.equal(leido.datos.nombre, 'notas.md');

  // Uno grande (va en dos partes), con el nombre que dice el servidor.
  const grande = await herramienta(equipo, 'adjuntar_desde_url', { pendiente: pendiente.id, url: `${sitio}/descarga` });
  assert.equal(grande.error, false, grande.datos);
  assert.equal(grande.datos.archivo.nombre, 'video largo.bin');
  assert.equal(grande.datos.archivo.bytes, GRANDE.length);
  // No se puede mostrar: vuelve un enlace firmado que descarga sin contraseña.
  const enlace = await herramienta(equipo, 'ver_archivo', { archivo: grande.datos.archivo.id });
  assert.ok(enlace.datos.enlace.startsWith(`${PUBLICA}/api/pendientes/archivos/${grande.datos.archivo.id}?t=`));
  assert.match(enlace.datos.descargar, /^curl -sSfL -o 'video largo\.bin' '/);
  const bajado = await fetch(enlace.datos.enlace.replace(PUBLICA, base));
  assert.equal(bajado.status, 200);
  assert.ok(Buffer.from(await bajado.arrayBuffer()).equals(GRANDE));

  // Una imagen al final de la descripción, que el modelo puede ver.
  const enDescripcion = await herramienta(equipo, 'adjuntar_desde_url', { pendiente: pendiente.id, url: `${sitio}/captura.png`, donde: 'descripcion' });
  assert.equal(enDescripcion.error, false, enDescripcion.datos);
  const conImagen = await herramienta(equipo, 'ver_pendiente', { pendiente: pendiente.id });
  const direccion = conImagen.datos.descripcion.match(/!\[captura\.png\]\((\/api\/pendientes\/imagenes\/[0-9a-f-]{36})\)/)?.[1];
  assert.ok(direccion, conImagen.datos.descripcion);
  const vista = await herramienta(equipo, 'ver_archivo', { archivo: direccion });
  const imagen = vista.contenido.find((parte) => parte.type === 'image');
  assert.equal(imagen.mimeType, 'image/png');
  assert.ok(Buffer.from(imagen.data, 'base64').equals(PNG));
  // En la descripción solo van imágenes.
  const noImagen = await herramienta(equipo, 'adjuntar_desde_url', { pendiente: pendiente.id, url: `${sitio}/docs/notas.md`, donde: 'descripcion' });
  assert.match(noImagen.datos, /solo van imágenes/);

  // Al chat, en un mensaje; y un archivo adjuntado en ChatGPT llega como { download_url, file_id, file_name? }.
  const alChat = await herramienta(equipo, 'adjuntar_desde_url', {
    pendiente: pendiente.id, archivo: { download_url: `${sitio}/captura.png`, file_id: 'file_1', file_name: 'pantalla.png', mime_type: 'image/png' },
    donde: 'chat', mensaje: 'Mira esto',
  });
  assert.equal(alChat.datos.en, 'chat');
  const chat = (await herramienta(equipo, 'ver_pendiente', { pendiente: pendiente.id })).datos.chat.mensajes;
  assert.equal(chat.at(-1).texto, 'Mira esto');
  assert.deepEqual(chat.at(-1).archivos.map((a) => a.nombre), ['pantalla.png']);

  // Si el servidor del archivo no lo deja bajar, el error dice qué respondió y quién.
  const vencido = await herramienta(equipo, 'adjuntar_desde_url', {
    pendiente: pendiente.id, archivo: { download_url: `${sitio}/no-existe?sig=secreto`, file_id: 'file_2' },
  });
  assert.equal(vencido.error, true);
  assert.match(vencido.datos, /127\.0\.0\.1 respondió 404\./);
  assert.match(vencido.datos, /vuelva a adjuntar/);
  assert.doesNotMatch(vencido.datos, /secreto/);

  // Responder a un mensaje.
  const respuesta = await herramienta(equipo, 'comentar_pendiente', { pendiente: pendiente.id, texto: 'Visto', responde_a: chat.at(-1).id });
  assert.equal(respuesta.error, false, respuesta.datos);
  assert.equal((await herramienta(equipo, 'ver_pendiente', { pendiente: pendiente.id })).datos.chat.mensajes.at(-1).responde_a, chat.at(-1).id);

  // Sin el permiso de las pruebas, nunca descarga de la propia máquina ni de redes internas.
  const otro = await crear(sinRedesInternas, equipo);
  const interna = await sinRedesInternas(equipo, 'adjuntar_desde_url', { pendiente: otro.id, url: `${sitio}/captura.png` });
  assert.match(interna.datos, /red interna/);
});

test('preparar_subida da un enlace de un solo uso y un comando que sube un archivo local por partes', async (t) => {
  const { base, conContrasena, herramienta } = await startServer(t);
  const diego = await conContrasena('Diego');
  const pendiente = (await herramienta(diego.auth, 'crear_pendiente', { proyecto: 'ninguno', titulo: 'Subir cosas', tipo: null })).datos.creado;
  const preparar = async (args) => (await herramienta(diego.auth, 'preparar_subida', { pendiente: pendiente.id, ...args })).datos;
  const subirParte = (url, parte, { tamano, desde }) => fetch(url.replace(PUBLICA, base), {
    method: 'PUT', headers: { 'X-Tamano': String(tamano), 'X-Desde': String(desde) }, body: parte,
  });

  // Por partes, a mano: en orden, y el enlace se gasta al terminar.
  const subida = await preparar({ nombre: 'carpeta/datos.bin', donde: 'chat', mensaje: 'Los datos' });
  assert.match(subida.comando, /^f='RUTA_DEL_ARCHIVO'/);
  const url = subida.comando.match(/'(https:\/\/[^']+)'/)[1];
  const parte = 8 * 1024 * 1024;
  assert.equal((await subirParte(url, GRANDE.subarray(parte), { tamano: GRANDE.length, desde: parte })).status, 409);
  const primera = await (await subirParte(url, GRANDE.subarray(0, parte), { tamano: GRANDE.length, desde: 0 })).json();
  assert.deepEqual(primera, { listo: false, recibido: parte, tamano: GRANDE.length });
  const ultima = await (await subirParte(url, GRANDE.subarray(parte), { tamano: GRANDE.length, desde: parte })).json();
  assert.equal(ultima.listo, true);
  assert.equal(ultima.archivo.nombre, 'datos.bin');
  assert.equal(ultima.en, 'chat');
  assert.equal((await subirParte(url, PNG, { tamano: PNG.length, desde: 0 })).status, 404);
  const visto = (await herramienta(diego.auth, 'ver_pendiente', { pendiente: pendiente.id })).datos;
  assert.equal(visto.chat.mensajes.at(-1).texto, 'Los datos');
  assert.equal(visto.chat.mensajes.at(-1).autor, 'Diego');

  // Una imagen para la descripción, entera.
  const imagen = await preparar({ nombre: 'pantalla.png', donde: 'descripcion' });
  const urlImagen = imagen.comando.match(/'(https:\/\/[^']+)'/)[1];
  const lista = await (await subirParte(urlImagen, PNG, { tamano: PNG.length, desde: 0 })).json();
  assert.equal(lista.listo, true);
  assert.match((await herramienta(diego.auth, 'ver_pendiente', { pendiente: pendiente.id })).datos.descripcion, /!\[pantalla\.png\]\(\/api\/pendientes\/imagenes\//);

  // Un enlace que no existe.
  assert.equal((await fetch(`${base}/api/pendientes/subidas/${'x'.repeat(43)}`, { method: 'PUT', body: 'hola', headers: { 'X-Tamano': '4' } })).status, 404);

  // De una vez, sin X-Tamano ni X-Desde (curl -T, también en Windows): el archivo entero en un pedido.
  const simple = await preparar({ nombre: 'notas.txt', donde: 'chat', mensaje: 'De una' });
  assert.equal(simple.comando_simple, `curl -sS --fail-with-body -T 'RUTA_DEL_ARCHIVO' '${simple.url}'`);
  assert.match(simple.python, /urllib\.request/);
  const deUna = await (await fetch(simple.url.replace(PUBLICA, base), { method: 'PUT', body: 'hola mundo' })).json();
  assert.equal(deUna.listo, true);
  assert.equal(deUna.archivo.bytes, 10);
  assert.equal((await herramienta(diego.auth, 'ver_pendiente', { pendiente: pendiente.id })).datos.chat.mensajes.at(-1).texto, 'De una');

  // El comando de verdad, si hay bash y curl (en la imagen alpine del despliegue no hay).
  const run = promisify(execFile);
  const hay = await run('sh', ['-c', 'command -v bash && command -v curl']).then(() => true, () => false);
  if (!hay) return t.diagnostic('sin bash o curl: no se prueba el comando');
  const archivo = path.join(await mkdtemp(path.join(tmpdir(), 'timermayu-mcp-subida-')), 'grande.bin');
  await writeFile(archivo, GRANDE);
  const conComando = await preparar({ nombre: 'grande.bin' });
  const comando = conComando.comando.replace('RUTA_DEL_ARCHIVO', archivo).replace(PUBLICA, base);
  const { stdout } = await run('bash', ['-c', comando], { maxBuffer: 1024 * 1024 });
  const respuestas = stdout.trim().split('\n').map((linea) => JSON.parse(linea));
  assert.equal(respuestas.length, 2);
  assert.equal(respuestas.at(-1).listo, true);
  assert.equal(respuestas.at(-1).archivo.bytes, GRANDE.length);
  const archivos = (await herramienta(diego.auth, 'ver_pendiente', { pendiente: pendiente.id })).datos.archivos;
  assert.ok(archivos.some((a) => a.nombre === 'grande.bin' && a.bytes === GRANDE.length));

  // El script de Python, si hay python3: por partes, como el de bash.
  const hayPython = await run('sh', ['-c', 'command -v python3']).then(() => true, () => false);
  if (!hayPython) return t.diagnostic('sin python3: no se prueba el script');
  const conPython = await preparar({ nombre: 'desde-python.bin' });
  const script = conPython.python.replace('RUTA_DEL_ARCHIVO', archivo).replace(PUBLICA, base);
  const salida = (await run('python3', ['-I', '-c', script], { maxBuffer: 1024 * 1024 })).stdout.trim().split('\n').map((linea) => JSON.parse(linea));
  assert.equal(salida.length, 2);
  assert.equal(salida.at(-1).listo, true);
  assert.equal(salida.at(-1).archivo.bytes, GRANDE.length);
});

test('adjuntar_base64: para agentes sin internet ni terminal, un archivo chico va en la llamada', async (t) => {
  const { conContrasena, herramienta } = await startServer(t);
  const diego = await conContrasena('Diego');
  const pendiente = (await herramienta(diego.auth, 'crear_pendiente', { proyecto: 'ninguno', titulo: 'Base64', tipo: null })).datos.creado;
  const adjuntar = (args) => herramienta(diego.auth, 'adjuntar_base64', { pendiente: `#${pendiente.numero}`, ...args });

  const alChat = await adjuntar({ nombre: 'captura.png', contenido_base64: PNG.toString('base64'), donde: 'chat', mensaje: 'Así se ve' });
  assert.equal(alChat.error, false, alChat.datos);
  assert.equal(alChat.datos.archivo.tipo, 'image/png');
  const chat = (await herramienta(diego.auth, 'ver_pendiente', { pendiente: pendiente.id })).datos.chat.mensajes;
  assert.equal(chat.at(-1).texto, 'Así se ve');
  assert.deepEqual(chat.at(-1).archivos.map((a) => a.nombre), ['captura.png']);

  // Una dirección data: y con saltos de línea, a la descripción.
  const base64 = PNG.toString('base64').replace(/(.{20})/g, '$1\n');
  const enDescripcion = await adjuntar({ nombre: 'otra.png', contenido_base64: `data:image/png;base64,${base64}`, donde: 'descripcion' });
  assert.equal(enDescripcion.error, false, enDescripcion.datos);
  assert.match((await herramienta(diego.auth, 'ver_pendiente', { pendiente: pendiente.id })).datos.descripcion, /!\[otra\.png\]/);

  const texto = await adjuntar({ nombre: 'notas.md', contenido_base64: Buffer.from('# Hola').toString('base64') });
  assert.equal(texto.datos.en, 'archivos del pendiente');
  assert.match((await adjuntar({ nombre: 'x.txt', contenido_base64: 'no es base64!' })).datos, /no es base64/);
  assert.match((await adjuntar({ nombre: 'x.md', contenido_base64: Buffer.from('hola').toString('base64'), donde: 'descripcion' })).datos, /solo van imágenes/);
});

test('OAuth: demasiados intentos muestran la página (no JSON) y un cuerpo enorme es 413', async (t) => {
  const { base } = await startServer(t);
  const post = (ruta, cuerpo) => fetch(`${base}/api/pendientes/oauth/${ruta}`, {
    method: 'POST', redirect: 'manual', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: cuerpo,
  });
  const registro = await fetch(`${base}/api/pendientes/oauth/registro`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ redirect_uris: ['https://claude.ai/api/mcp/auth_callback'], client_name: 'Claude' }),
  });
  const { client_id: clientId } = await registro.json();
  const pedido = new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: 'https://claude.ai/api/mcp/auth_callback',
    code_challenge: createHash('sha256').update('v'.repeat(43)).digest('base64url'), code_challenge_method: 'S256',
  });
  for (let i = 0; i < 10; i++) {
    assert.equal((await post('autorizar', `${pedido}&usuario=Junior&contrasena=mala`)).status, 401);
  }
  const bloqueado = await post('autorizar', `${pedido}&usuario=Junior&contrasena=mala`);
  assert.equal(bloqueado.status, 429);
  assert.match(bloqueado.headers.get('content-type'), /^text\/html/);
  assert.match(await bloqueado.text(), /Demasiados intentos/);

  const enorme = await post('token', `grant_type=authorization_code&code=${'x'.repeat(70 * 1024)}`);
  assert.equal(enorme.status, 413);
});

test('ver_pendiente avisa de ver_archivo cuando la descripción tiene imágenes aunque no haya adjuntos', async (t) => {
  const sitio = await startSitio(t, { '/foto.png': { contenido: PNG, tipo: 'image/png' } });
  const { herramienta } = await startServer(t, { imagenesDeRedesInternas: true });
  const pendiente = (await herramienta(equipo, 'crear_pendiente', { proyecto: 'ninguno', titulo: 'Solo imagen', tipo: null })).datos.creado;
  const sinNada = (await herramienta(equipo, 'ver_pendiente', { pendiente: pendiente.id })).datos;
  assert.equal(sinNada.nota, undefined);
  await herramienta(equipo, 'adjuntar_desde_url', { pendiente: pendiente.id, url: `${sitio}/foto.png`, donde: 'descripcion' });
  const conImagen = (await herramienta(equipo, 'ver_pendiente', { pendiente: pendiente.id })).datos;
  assert.deepEqual(conImagen.archivos, []);
  assert.match(conImagen.nota, /ver_archivo/);
});

test('un agente actúa en nombre de otra persona solo con su permiso, y queda marcado', async (t) => {
  const { base, dataDir, api, conContrasena, mcp, herramienta } = await startServer(t);
  const favio = await conContrasena('Favio');
  const junior = await conContrasena('Junior');
  const { datos: { perfil: agente } } = await api('POST', '/perfiles', { nombre: 'Ayudante', tipo: 'agente' });
  assert.equal(agente.tipo, 'agente');
  const como = (quien) => ({ Authorization: quien.auth });
  const permitir = (quien, permisos, id = agente.id) => api('PUT', `/delegaciones/${id}`, permisos, como(quien));

  // Sin contraseña cualquiera podría entrar por el agente: no se le da permiso.
  assert.deepEqual((await permitir(favio, { ver_avisos: true, publicar: true })).datos, { error: 'agente_sin_contrasena' });
  const bot = await conContrasena('Ayudante');
  assert.equal((await permitir(favio, { ver_avisos: true, publicar: true }, junior.perfil.id)).status, 422);
  assert.equal((await api('PUT', `/delegaciones/${agente.id}`, { ver_avisos: true, publicar: true })).status, 403);
  assert.equal((await permitir(bot, { ver_avisos: true, publicar: true })).status, 403);

  // `como` y sus reglas solo los ve un agente.
  const esquema = async (auth) => (await (await mcp(auth, 'tools/list')).json()).result.tools;
  const conComo = (tools) => tools.filter((h) => h.inputSchema.properties.como).map((h) => h.name);
  assert.deepEqual(conComo(await esquema(favio.auth)), []);
  const deAgente = await esquema(bot.auth);
  assert.deepEqual(conComo(deAgente), ['mi_bandeja', 'crear_pendiente', 'actualizar_pendiente', 'comentar_pendiente', 'traspasar_pendiente', 'pedir_revision']);
  assert.match(deAgente.find((h) => h.name === 'comentar_pendiente').inputSchema.properties.como.description, /ordena explícitamente.*Nunca lo uses por tu cuenta/);
  const inicio = async (auth) => (await (await mcp(auth, 'initialize', { protocolVersion: '2025-06-18' })).json()).result.instructions;
  assert.match(await inicio(bot.auth), /ordena explícitamente/);
  assert.doesNotMatch(await inicio(favio.auth), /cuenta es de agente/);
  assert.match((await herramienta(favio.auth, 'comentar_pendiente', { pendiente: '#1', texto: 'x', como: 'Junior' })).datos, /No encontré|Solo una cuenta de agente/);

  const { creado } = (await herramienta(junior.auth, 'crear_pendiente', { proyecto: 'ninguno', titulo: 'Arreglar login', responsable: 'Favio', tipo: null })).datos;
  const comentar = (args = {}) => herramienta(bot.auth, 'comentar_pendiente', { pendiente: creado.id, texto: 'Listo, @Junior', como: 'Favio', ...args });
  const bandeja = () => herramienta(bot.auth, 'mi_bandeja', { como: 'Favio' });

  // Sin permiso, nada; y cada permiso abre solo lo suyo.
  assert.match((await comentar()).datos, /Favio no te dio permiso/);
  assert.match((await bandeja()).datos, /Favio no te dio permiso/);
  await permitir(favio, { ver_avisos: true, publicar: false });
  assert.equal((await comentar()).error, true);
  const vista = (await bandeja()).datos;
  assert.equal(vista.bandeja_de, 'Favio');
  assert.deepEqual(vista.mis_pendientes.map((p) => p.titulo), ['Arreglar login']);
  assert.equal(vista.avisos_sin_leer.length, 1);
  // Leerlos no los marca como leídos.
  assert.equal((await api('GET', '/notificaciones', undefined, como(favio))).datos.no_leidas, 1);

  await permitir(favio, { ver_avisos: false, publicar: true });
  assert.equal((await bandeja()).error, true);
  const hecho = await comentar();
  assert.equal(hecho.error, false, hecho.datos);
  assert.deepEqual([hecho.datos.mensaje.autor, hecho.datos.mensaje.via_agente], ['Favio', true]);
  // Sin `como`, es el agente quien habla.
  assert.equal((await comentar({ como: undefined })).datos.mensaje.autor, 'Ayudante');

  const { datos: { comentarios } } = await api('GET', `/${creado.id}/comentarios`);
  assert.deepEqual(comentarios.map((c) => [c.autor, c.via]), [['Favio', 'Ayudante'], ['Ayudante', null]]);
  // Le llega a quien mencionó, y también a Favio, que así se entera de lo que se hizo en su nombre.
  for (const quien of [junior, favio]) {
    const { datos } = await api('GET', '/notificaciones', undefined, como(quien));
    assert.ok(datos.notificaciones.some((n) => n.actividad.tipo === 'comentario' && n.actividad.autor === 'Favio' && n.actividad.via === 'Ayudante'));
  }

  // Lo demás no se hace en nombre de nadie, ni tampoco como el agente por descuido.
  assert.match((await herramienta(bot.auth, 'aprobar_pendiente', { pendiente: creado.id, como: 'Favio' })).datos, /no se puede usar en nombre de otra persona/);
  assert.deepEqual((await api('GET', `/${creado.id}`)).datos.pendiente.aprobaciones, []);

  // Crear, mover y pasar a otro también quedan marcados.
  const nuevo = (await herramienta(bot.auth, 'crear_pendiente', { proyecto: 'ninguno', titulo: 'En su nombre', tipo: null, como: 'Favio' })).datos.creado;
  assert.equal((await herramienta(bot.auth, 'actualizar_pendiente', { pendiente: nuevo.id, estado: 'haciendo', como: 'Favio' })).error, false);
  assert.equal((await herramienta(bot.auth, 'traspasar_pendiente', { pendiente: nuevo.id, a: 'Junior', como: 'Favio' })).error, false);
  const { datos: { actividad } } = await api('GET', `/${nuevo.id}/actividad`);
  assert.equal(actividad.length, 3);
  assert.ok(actividad.every((a) => a.autor === 'Favio' && a.via === 'Ayudante'));

  // Lo privado de Favio no existe para el agente: ni lo ve, ni lo toca, ni pone nada ahí.
  const privado = (await api('POST', '/organizaciones', { nombre: 'Solo mía', compartida: false }, como(favio))).datos.organizacion;
  const proyecto = (await api('POST', '/proyectos', { nombre: 'Secreto', organizacion_id: privado.id }, como(favio))).datos.proyecto;
  const secreto = (await api('POST', '', { texto: 'Privado', proyecto_id: proyecto.id, tipo: null }, como(favio))).datos.pendiente;
  assert.match((await comentar({ pendiente: secreto.id })).datos, /404/);
  assert.equal((await api('GET', `/${secreto.id}/comentarios`, undefined, como(favio))).datos.comentarios.length, 0);

  // "yo", hablando como Favio, es Favio.
  const deYo = (await herramienta(bot.auth, 'crear_pendiente', { proyecto: 'ninguno', titulo: 'Para mí', responsable: 'yo', tipo: null, como: 'Favio' })).datos.creado;
  assert.equal(deYo.responsable, 'Favio');

  // Al crear sin proyecto o sin responsable se crea igual, pero se recomienda completarlo.
  assert.match((await herramienta(bot.auth, 'crear_pendiente', { proyecto: 'ninguno', titulo: 'Suelto', tipo: null })).datos.recomendacion, /sin organización ni responsable/);
  const abierto = (await api('POST', '/proyectos', { nombre: 'Abierto' })).datos.proyecto;
  assert.equal((await herramienta(bot.auth, 'crear_pendiente', { titulo: 'Completo', tipo: null, proyecto: abierto.nombre, responsable: 'Favio' })).datos.recomendacion, undefined);

  // Dos ediciones seguidas son un solo aviso, salvo que Favio ya haya leído el primero.
  const describir = () => herramienta(bot.auth, 'actualizar_pendiente', { pendiente: creado.id, agregar_a_descripcion: 'algo', como: 'Favio' });
  const deDescripcion = async () => (await api('GET', '/notificaciones', undefined, como(favio))).datos.notificaciones
    .filter((n) => n.actividad.tipo === 'descripcion');
  await describir();
  await describir();
  const [primero, ...otros] = await deDescripcion();
  assert.equal(otros.length, 0);
  await api('POST', '/notificaciones/leidas', { ids: [primero.id] }, como(favio));
  await describir();
  assert.deepEqual((await deDescripcion()).map((n) => n.leida), [false, true]);

  // Muchos avisos privados recientes no le tapan al agente los compartidos, ni se le muestran.
  await permitir(favio, { ver_avisos: true, publicar: true });
  const antesDePrivados = (await bandeja()).datos;
  const db = new DatabaseSync(path.join(dataDir, 'pendientes.db'));
  const ahora = new Date(Date.now() + 60_000).toISOString();
  for (let i = 0; i < 60; i += 1) {
    db.prepare("INSERT INTO actividad (id, pendiente_id, texto_pendiente, perfil_id, autor, tipo, creado_en) VALUES (?, ?, 'Privado', NULL, 'X', 'texto', ?)").run(`p${i}`, secreto.id, ahora);
    db.prepare('INSERT INTO notificaciones (id, perfil_id, actividad_id, creado_en) VALUES (?, ?, ?, ?)').run(`n${i}`, favio.perfil.id, `p${i}`, ahora);
  }
  db.close();
  assert.deepEqual((await bandeja()).datos.avisos_sin_leer, antesDePrivados.avisos_sin_leer);
  assert.ok(antesDePrivados.avisos_sin_leer.length > 0);

  // Quitar el permiso corta al momento; y las cabeceras internas no sirven desde afuera.
  await permitir(favio, { ver_avisos: false, publicar: false });
  assert.match((await comentar()).datos, /no te dio permiso/);
  assert.deepEqual((await api('GET', '/delegaciones', undefined, como(favio))).datos, { dadas: [], recibidas: [] });
  await permitir(favio, { ver_avisos: true, publicar: true });
  const afuera = await fetch(`${base}/api/pendientes/notificaciones`, { headers: { ...como(bot), 'X-Interno-Como': favio.perfil.id } });
  assert.deepEqual((await afuera.json()).notificaciones, []);

  // Si deja de ser agente, pierde los permisos, y no vuelven al serlo otra vez.
  for (const tipo of ['persona', 'agente']) assert.equal((await api('PATCH', `/perfiles/${agente.id}`, { tipo }, como(bot))).status, 200);
  assert.match((await comentar()).datos, /no te dio permiso/);
});

test('en nombre de otro, el API no deja aprobar, rebotar, borrar ni tocar su cuenta', () => {
  const reglas = PERMITIDO_AL_DELEGADO;
  const id = '1c612ea8-3ca3-4716-9c25-f05a2315aa9f';
  const permitido = (metodo, ruta) => reglas.some((r) => r.metodo === metodo && r.ruta.test(`/api/pendientes${ruta}`));
  for (const [metodo, ruta] of [['POST', `/${id}/aprobacion`], ['POST', `/${id}/rebote`], ['POST', `/${id}/revisado`], ['DELETE', `/${id}`],
    ['DELETE', `/comentarios/${id}`], ['GET', `/${id}`], ['GET', ''], ['GET', '/notas'], ['GET', '/yo'], ['PATCH', `/perfiles/${id}`],
    ['PUT', `/perfiles/${id}/contrasena`], ['PUT', `/delegaciones/${id}`], ['POST', '/notificaciones/leidas'], ['POST', `/${id}/archivos`]]) {
    assert.equal(permitido(metodo, ruta), false, `${metodo} ${ruta}`);
  }
  assert.ok(permitido('POST', `/${id}/comentarios`));
});

test('con el MCP se programan checklists diarios y se marcan sus casillas', async (t) => {
  const { api, conContrasena, herramienta } = await startServer(t);
  const diego = await conContrasena('Diego');
  const junior = await conContrasena('Junior');
  await api('POST', '/areas', { nombre: 'Operaciones', miembros: [junior.perfil.id] });

  const mal = await herramienta(diego.auth, 'programar_checklist', { proyecto: 'ninguno', titulo: 'Apertura', casillas: ['Abrir'], dias: ['feriado'] });
  assert.equal(mal.error, true);
  assert.match(mal.datos, /No entiendo el día "feriado"/);
  assert.equal((await herramienta(diego.auth, 'programar_checklist', { proyecto: 'ninguno', titulo: 'Apertura', casillas: [' '] })).error, true);

  const programado = (await herramienta(diego.auth, 'programar_checklist', { proyecto: 'ninguno', titulo: 'Apertura de tienda', casillas: ['Abrir caja', 'Limpiar vitrinas', 'Encender luces'], responsable: 'Junior',
  })).datos;
  assert.deepEqual([programado.programado.responsable, programado.programado.dias, programado.programado.programado_por], ['Junior', 'todos', 'Diego']);
  const numero = programado.pendiente_de_hoy.numero;

  // El de hoy: con sus casillas, en el área de Junior y con la etiqueta schedule.
  const deHoy = (await herramienta(junior.auth, 'ver_pendiente', { pendiente: `#${numero}` })).datos;
  assert.deepEqual(deHoy.casillas.map((c) => [c.n, c.texto, c.hecha]), [[1, 'Abrir caja', false], [2, 'Limpiar vitrinas', false], [3, 'Encender luces', false]]);
  assert.deepEqual([deHoy.area, deHoy.etiquetas, deHoy.responsable], ['Operaciones', ['schedule'], 'Junior']);
  assert.equal(typeof deHoy.checklist_del_dia, 'string');

  // Por número o por texto; al marcar todas, a Hecho.
  let marcado = (await herramienta(junior.auth, 'marcar_casilla', { pendiente: `#${numero}`, casilla: '1' })).datos.pendiente;
  assert.deepEqual([marcado.estado, marcado.casillas[0].hecha, marcado.casillas[0].por], ['haciendo', true, 'Junior']);
  marcado = (await herramienta(junior.auth, 'marcar_casilla', { pendiente: `#${numero}`, casilla: 'vitrinas' })).datos.pendiente;
  assert.equal(marcado.casillas[1].hecha, true);
  const noEsta = await herramienta(junior.auth, 'marcar_casilla', { pendiente: `#${numero}`, casilla: 'barrer' });
  assert.match(noEsta.datos, /No encontré esa casilla. Las de #\d+: 1\. Abrir caja; 2\. Limpiar vitrinas; 3\. Encender luces/);
  marcado = (await herramienta(junior.auth, 'marcar_casilla', { pendiente: `#${numero}`, casilla: 'Encender luces' })).datos.pendiente;
  assert.equal(marcado.estado, 'hecho');
  assert.equal((await herramienta(junior.auth, 'marcar_casilla', { pendiente: `#${numero}`, casilla: '3', hecha: false })).datos.pendiente.casillas[2].hecha, false);

  const { checklists } = (await herramienta(diego.auth, 'ver_checklists', { responsable: 'Junior' })).datos;
  assert.deepEqual(checklists.map((c) => [c.titulo, c.dias, c.programado_por, c.ultimos_dias[0].casillas]), [['Apertura de tienda', 'todos', 'Diego', '2/3']]);
  assert.deepEqual((await herramienta(diego.auth, 'ver_checklists', { responsable: 'yo' })).datos.checklists, []);

  const laborables = (await herramienta(diego.auth, 'programar_checklist', { proyecto: 'ninguno', titulo: 'Cierre', casillas: ['Cerrar caja'], dias: ['laborables'] })).datos;
  assert.deepEqual(laborables.programado.dias, ['lunes', 'martes', 'miercoles', 'jueves', 'viernes']);
  const fin = (await herramienta(diego.auth, 'programar_checklist', { proyecto: 'ninguno', titulo: 'Inventario', casillas: ['Contar'], dias: ['sáb', 'Domingo'] })).datos;
  assert.deepEqual(fin.programado.dias, ['sabado', 'domingo']);
});

test('con el MCP se editan las casillas, se cambia o pausa un checklist y la bandeja trae los de hoy y los incumplidos', async (t) => {
  const { server, api, conContrasena, herramienta } = await startServer(t, { zonaEquipo: 'UTC' });
  const diego = await conContrasena('Diego');
  const junior = await conContrasena('Junior');

  // Casillas en un pendiente cualquiera: agregar, cambiar y quitar (por número o por texto).
  const creado = (await herramienta(diego.auth, 'crear_pendiente', { proyecto: 'ninguno', titulo: 'Preparar la feria', responsable: 'yo' })).datos.creado;
  let editado = (await herramienta(diego.auth, 'editar_casillas', { pendiente: `#${creado.numero}`, agregar: ['Stand', 'Folletos', 'Banner'] })).datos.pendiente;
  assert.deepEqual(editado.casillas.map((c) => c.texto), ['Stand', 'Folletos', 'Banner']);
  editado = (await herramienta(diego.auth, 'editar_casillas', {
    pendiente: `#${creado.numero}`, cambiar: [{ casilla: '1', texto: 'Armar el stand' }], quitar: ['folletos'], agregar: ['Llevar agua'],
  })).datos.pendiente;
  assert.deepEqual(editado.casillas.map((c) => c.texto), ['Armar el stand', 'Banner', 'Llevar agua']);
  const nada = await herramienta(diego.auth, 'editar_casillas', { pendiente: `#${creado.numero}` });
  assert.match(nada.datos, /Indica qué casillas agregar, quitar o cambiar/);
  const ambigua = await herramienta(diego.auth, 'editar_casillas', { pendiente: `#${creado.numero}`, quitar: ['a'] });
  assert.match(ambigua.datos, /Hay varias casillas que dicen "a": indica su número/);
  assert.match((await herramienta(diego.auth, 'editar_casillas', { pendiente: `#${creado.numero}`, quitar: ['9'] })).datos, /no tiene la casilla 9/);
  // Las casillas de un pendiente suelto no lo meten en los checklists de la bandeja.
  assert.equal((await herramienta(diego.auth, 'mi_bandeja')).datos.checklists_de_hoy, undefined);

  // El checklist de hoy sale aparte en la bandeja de Junior (y no en mis_pendientes).
  const { pendiente_de_hoy: deHoy } = (await herramienta(diego.auth, 'programar_checklist', { proyecto: 'ninguno', titulo: 'Apertura de tienda', casillas: ['Abrir caja', 'Limpiar'], responsable: 'Junior',
  })).datos;
  let bandeja = (await herramienta(junior.auth, 'mi_bandeja')).datos;
  assert.deepEqual(bandeja.checklists_de_hoy.map((c) => [c.numero, c.marcadas, c.faltan, c.responsable]), [[deHoy.numero, '0/2', ['Abrir caja', 'Limpiar'], 'Junior']]);
  assert.equal(bandeja.mis_pendientes.some((p) => p.numero === deHoy.numero), false);

  // Cambiarlo: por parte del título; vale para los próximos.
  const cambiado = (await herramienta(diego.auth, 'actualizar_checklist', { checklist: 'apertura', casillas: ['Abrir caja', 'Limpiar', 'Encender luces'], dias: ['laborables'] })).datos;
  assert.deepEqual([cambiado.actualizado.casillas.length, cambiado.actualizado.dias], [3, ['lunes', 'martes', 'miercoles', 'jueves', 'viernes']]);
  assert.equal(cambiado.pendiente_de_hoy, undefined);
  assert.match((await herramienta(diego.auth, 'actualizar_checklist', { checklist: 'cierre', activo: false })).datos, /No hay un checklist "cierre". Checklists: Apertura de tienda/);
  assert.match((await herramienta(diego.auth, 'actualizar_checklist', { checklist: 'apertura' })).datos, /Indica qué cambiar/);

  // Al día siguiente lo de hoy queda incumplido: sale en la bandeja de Junior y en la de Diego, que lo programó.
  await herramienta(diego.auth, 'actualizar_checklist', { checklist: 'Apertura de tienda', dias: ['todos'] });
  server.revisarChecklists(Date.now() + 24 * 60 * 60_000);
  for (const quien of [junior, diego]) {
    bandeja = (await herramienta(quien.auth, 'mi_bandeja')).datos;
    assert.deepEqual(bandeja.checklists_incumplidos.map((c) => [c.numero, c.faltan.length]), [[deHoy.numero, 2]]);
  }
  assert.equal(bandeja.checklists_de_hoy, undefined);

  // Pausado no crea pendientes.
  const pausado = (await herramienta(diego.auth, 'actualizar_checklist', { checklist: 'Apertura de tienda', activo: false })).datos.actualizado;
  assert.equal(pausado.activo, false);
  assert.deepEqual(server.revisarChecklists(Date.now() + 2 * 24 * 60 * 60_000).creados, []);
  assert.equal((await api('GET', '/checklists')).datos.checklists[0].activo, false);
});

test('con el MCP se marcan urgentes y recordatorios, y la bandeja trae primero lo urgente', async (t) => {
  const { conContrasena, herramienta } = await startServer(t);
  const diego = await conContrasena('Diego');
  const junior = await conContrasena('Junior');
  const creado = (await herramienta(diego.auth, 'crear_pendiente', { proyecto: 'ninguno', titulo: 'Caja sin cambio', responsable: 'Junior', urgente: true })).datos.creado;
  assert.equal(creado.urgente.marcado_por, 'Diego');
  const bandeja = (await herramienta(junior.auth, 'mi_bandeja')).datos;
  assert.deepEqual(bandeja.urgentes.map((p) => p.numero), [creado.numero]);
  assert.equal(bandeja.mis_pendientes.some((p) => p.numero === creado.numero), false);

  const conHora = (await herramienta(diego.auth, 'actualizar_pendiente', { pendiente: `#${creado.numero}`, urgente: false, recordar_en: '2030-01-02T15:00:00-05:00' })).datos.actualizado;
  assert.deepEqual([conHora.urgente, conHora.recordar_en], [undefined, '2030-01-02T20:00:00.000Z']);
  assert.match((await herramienta(diego.auth, 'actualizar_pendiente', { pendiente: `#${creado.numero}`, recordar_en: 'mañana' })).datos, /ISO 8601/);
  assert.equal((await herramienta(diego.auth, 'actualizar_pendiente', { pendiente: `#${creado.numero}`, recordar_en: 'ninguno' })).datos.actualizado.recordar_en, undefined);

  const programado = (await herramienta(diego.auth, 'programar_checklist', { proyecto: 'ninguno', titulo: 'Apertura', casillas: ['Abrir'], hora: '8:30' })).datos.programado;
  assert.equal(programado.suena_a_las, '08:30');
  assert.match((await herramienta(diego.auth, 'actualizar_checklist', { checklist: 'Apertura', hora: '8 de la mañana' })).datos, /HH:MM/);
  assert.equal((await herramienta(diego.auth, 'actualizar_checklist', { checklist: 'Apertura', hora: null })).datos.actualizado.suena_a_las, undefined);
});

test('con el MCP, crear un pendiente o programar un checklist exige su organización y proyecto (o "ninguno")', async (t) => {
  const { conContrasena, herramienta } = await startServer(t);
  const diego = await conContrasena('Diego');
  const sinProyecto = await herramienta(diego.auth, 'crear_pendiente', { titulo: 'Algo' });
  assert.match(sinProyecto.datos, /Falta el proyecto/);
  assert.match((await herramienta(diego.auth, 'programar_checklist', { titulo: 'Rutina', casillas: ['a'] })).datos, /Organización \/ Proyecto/);
  assert.ok((await herramienta(diego.auth, 'crear_pendiente', { titulo: 'Algo', proyecto: 'ninguno' })).datos.creado);
});

test('con el MCP se ven los tipos de cada área, se crean o quitan, y un tipo que no es del área se explica', async (t) => {
  const { conContrasena, herramienta, api } = await startServer(t);
  const diego = await conContrasena('Diego');
  await api('POST', '/areas', { nombre: 'Marketing', miembros: [diego.perfil.id] });
  const contexto = (await herramienta(diego.auth, 'ver_contexto')).datos;
  assert.match(contexto.areas[0].tipos[0], /^post \(/);
  assert.ok(contexto.tipos_sin_area.some((tipo) => tipo.startsWith('fix')));

  const editado = (await herramienta(diego.auth, 'editar_tipos', { area: 'marketing', agregar: [{ clave: 'Podcast', descripcion: 'Episodio' }], quitar: ['ads'] })).datos;
  assert.ok(editado.tipos.includes('podcast (Episodio)'));
  assert.ok(!editado.tipos.some((tipo) => tipo.startsWith('ads')));
  assert.match((await herramienta(diego.auth, 'editar_tipos', { area: 'Marketing', quitar: ['nada'] })).datos, /no tiene nada/);

  assert.equal((await herramienta(diego.auth, 'crear_pendiente', { titulo: 'Grabar', proyecto: 'ninguno', area: 'Marketing', tipo: 'podcast' })).datos.creado.tipo, 'podcast');
  assert.match((await herramienta(diego.auth, 'crear_pendiente', { titulo: 'Arreglar', proyecto: 'ninguno', area: 'Marketing', tipo: 'fix' })).datos,
    /no es de los del área.*Marketing: post/s);
});

test('con el MCP se lee el buzón, se mandan mensajes (de a dos o en grupo) y se dejan sugerencias anónimas', async (t) => {
  const { api, conContrasena, herramienta } = await startServer(t);
  const diego = await conContrasena('Diego');
  const favio = await conContrasena('Favio');
  const junior = await conContrasena('Junior');
  await api('POST', '/areas', { nombre: 'RRHH', miembros: [favio.perfil.id] });

  assert.equal((await herramienta(diego.auth, 'ver_buzon')).datos.nota, 'Tu buzón está vacío.');
  const enviado = (await herramienta(diego.auth, 'enviar_mensaje', { para: 'Favio', texto: '¿Vemos #1 hoy?' })).datos;
  assert.equal(enviado.enviado.a, 'Favio');
  assert.match(enviado.enlace, /\?buzon=/);
  // A la misma persona va a la misma conversación.
  await herramienta(diego.auth, 'enviar_mensaje', { para: ['favio'], texto: 'Avísame' });

  const bandeja = (await herramienta(favio.auth, 'mi_bandeja')).datos;
  assert.deepEqual(bandeja.mensajes_sin_leer.map((c) => [c.nombre, c.sin_leer, c.ultimo]), [['Diego', 2, 'Diego: Avísame']]);
  const leida = (await herramienta(favio.auth, 'ver_buzon', { conversacion: 'diego' })).datos;
  assert.deepEqual(leida.mensajes.map((m) => [m.de, m.texto]), [['Diego', '¿Vemos #1 hoy?'], ['Diego', 'Avísame']]);
  assert.equal((await herramienta(favio.auth, 'mi_bandeja')).datos.mensajes_sin_leer, undefined);

  // A varias personas: hace falta el nombre del grupo; después se reusa el mismo grupo.
  const sinNombre = await herramienta(diego.auth, 'enviar_mensaje', { para: ['Favio', 'Junior'], texto: 'Hola a los dos' });
  assert.equal(sinNombre.error, true);
  await herramienta(diego.auth, 'enviar_mensaje', { para: ['Favio', 'Junior'], grupo: 'Lanzamiento', texto: 'Hola a los dos' });
  await herramienta(diego.auth, 'enviar_mensaje', { para: ['Junior', 'Favio'], texto: 'Mañana a las 10' });
  await herramienta(junior.auth, 'enviar_mensaje', { conversacion: 'lanzamiento', texto: 'Ok' });
  const grupo = (await herramienta(favio.auth, 'ver_buzon', { conversacion: 'Lanzamiento' })).datos;
  assert.deepEqual(grupo.mensajes.map((m) => m.texto ?? m.aviso), ['Diego creó el grupo con Favio y Junior', 'Hola a los dos', 'Mañana a las 10', 'Ok']);

  // Sugerencia anónima: quien la recibe no sabe quién fue.
  assert.equal((await herramienta(junior.auth, 'dejar_sugerencia', { asunto: 'Café', texto: 'Más café' })).error, true);
  const dejada = (await herramienta(junior.auth, 'dejar_sugerencia', { asunto: 'Horario', texto: 'Viernes hasta las 4', area: 'RRHH', anonima: true })).datos;
  assert.deepEqual([dejada.dejada.tipo, dejada.dejada.la_dejaste_tu, dejada.dejada.para], ['sugerencia anónima', true, 'RRHH']);
  const recibida = (await herramienta(favio.auth, 'ver_buzon', { conversacion: 'horario' })).datos;
  assert.deepEqual(recibida.mensajes.map((m) => m.de), ['Anónimo']);
  assert.equal(recibida.conversacion.la_dejo, undefined);
  assert.ok(!JSON.stringify(recibida).includes('Junior'));

  // También para toda una organización.
  await api('POST', '/organizaciones', { nombre: 'Mayugo', compartida: true, miembros: [diego.perfil.id, junior.perfil.id] });
  assert.equal((await herramienta(junior.auth, 'dejar_sugerencia', { asunto: 'Café', texto: 'Más café', organizacion: 'Otra' })).error, true);
  const general = (await herramienta(junior.auth, 'dejar_sugerencia', { asunto: 'Café', texto: 'Más café', organizacion: 'mayugo' })).datos;
  assert.deepEqual([general.dejada.para, general.dejada.miembros.sort()], ['Mayugo', ['Diego', 'Junior']]);
});

test('con el MCP se ponen esperas y fechas límite, y se lee qué está en espera y qué venció', async (t) => {
  const { conContrasena, herramienta } = await startServer(t);
  const diego = await conContrasena('Diego');
  const crear = async (titulo, extra = {}) => (await herramienta(diego.auth, 'crear_pendiente', { titulo, proyecto: 'ninguno', ...extra })).datos.creado;
  const padre = await crear('Integrar Instagram');
  const una = await crear('Conectar la cuenta', { parte_de: `#${padre.numero}`, fecha_limite: '2020-01-02' });
  const dos = await crear('Recibir los mensajes', { parte_de: `#${padre.numero}`, espera_a: [`#${una.numero}`], fecha_limite: '2099-12-31' });
  assert.deepEqual([una.fecha_limite, una.vencido, una.en_espera_de], ['2020-01-02', true, undefined]);
  assert.deepEqual([dos.vencido, dos.espera_a, dos.en_espera_de], [undefined, [`#${una.numero}`], [`#${una.numero}`]]);
  const { partes } = (await herramienta(diego.auth, 'ver_pendiente', { pendiente: `#${padre.numero}` })).datos;
  assert.deepEqual(partes.map((p) => [p.numero, p.vencido ?? false, p.en_espera_de ?? []]).sort((a, b) => a[0] - b[0]),
    [[una.numero, true, []], [dos.numero, false, [`#${una.numero}`]]]);
  const circulo = await herramienta(diego.auth, 'actualizar_pendiente', { pendiente: `#${una.numero}`, espera_a: [`#${dos.numero}`] });
  assert.equal(circulo.error, true);
  assert.match(circulo.datos, /círculo/);
  assert.equal((await herramienta(diego.auth, 'actualizar_pendiente', { pendiente: `#${una.numero}`, fecha_limite: 'mañana' })).error, true);
  const hecha = (await herramienta(diego.auth, 'actualizar_pendiente', { pendiente: `#${una.numero}`, estado: 'hecho' })).datos.actualizado;
  assert.equal(hecha.vencido, undefined);
  const libre = (await herramienta(diego.auth, 'actualizar_pendiente', { pendiente: `#${dos.numero}`, fecha_limite: 'ninguna' })).datos.actualizado;
  assert.deepEqual([libre.en_espera_de, libre.fecha_limite, libre.espera_a], [undefined, undefined, [`#${una.numero}`]]);
  assert.deepEqual((await herramienta(diego.auth, 'actualizar_pendiente', { pendiente: `#${dos.numero}`, espera_a: [] })).datos.actualizado.espera_a, undefined);
});

test('con el MCP se ordenan las partes, con o sin paso a paso', async (t) => {
  const { conContrasena, herramienta } = await startServer(t);
  const diego = await conContrasena('Diego');
  const crear = async (titulo, extra = {}) => `#${(await herramienta(diego.auth, 'crear_pendiente', { titulo, proyecto: 'ninguno', ...extra })).datos.creado.numero}`;
  const padre = await crear('Integrar Instagram');
  const suelto = await crear('Otra cosa');
  assert.match((await herramienta(diego.auth, 'ordenar_partes', { pendiente: padre, paso_a_paso: true })).datos, /no tiene partes/);
  const [a, b, c] = [await crear('A', { parte_de: padre }), await crear('B', { parte_de: padre }), await crear('C', { parte_de: padre })];
  await herramienta(diego.auth, 'actualizar_pendiente', { pendiente: c, espera_a: [a] });
  const ordenar = (args) => herramienta(diego.auth, 'ordenar_partes', { pendiente: padre, ...args });
  const vista = ({ datos }) => datos.partes.map((p) => [`#${p.numero}`, p.espera_a ?? []]);

  // Solo acomodar: las no nombradas van después y nadie cambia a quién espera.
  assert.deepEqual(vista(await ordenar({ partes: [c] })), [[c, [a]], [a, []], [b, []]]);
  assert.deepEqual((await herramienta(diego.auth, 'ver_pendiente', { pendiente: padre })).datos.partes.map((p) => `#${p.numero}`), [c, a, b]);
  // Paso a paso y, desde ahí, las esperas siguen al orden hasta que se quitan.
  assert.deepEqual(vista(await ordenar({ partes: [a, b, c], paso_a_paso: true })), [[a, []], [b, [a]], [c, [b]]]);
  assert.deepEqual(vista(await ordenar({ partes: [b, a] })), [[b, []], [a, [b]], [c, [a]]]);
  assert.deepEqual(vista(await ordenar({ paso_a_paso: false })), [[b, []], [a, []], [c, []]]);

  assert.match((await ordenar({ partes: [suelto, a] })).datos, /no es parte/);
  assert.match((await ordenar({})).datos, /Indica partes/);
});

test('con el MCP cada cuenta borra solo sus propios mensajes del chat', async (t) => {
  const { conContrasena, herramienta } = await startServer(t);
  const [diego, favio] = [await conContrasena('Diego'), await conContrasena('Favio')];
  const crear = async (titulo) => (await herramienta(diego.auth, 'crear_pendiente', { titulo, proyecto: 'ninguno' })).datos.creado.numero;
  const [uno, otro] = [await crear('Uno'), await crear('Otro')];
  const { mensaje } = (await herramienta(diego.auth, 'comentar_pendiente', { pendiente: uno, texto: 'Me equivoqué' })).datos;
  const borrar = (quien, pendiente, extra = {}) => herramienta(quien.auth, 'borrar_comentario', { pendiente, mensaje: mensaje.id, ...extra });
  const textos = async () => (await herramienta(diego.auth, 'ver_pendiente', { pendiente: uno })).datos.chat.mensajes.map((m) => m.texto);

  assert.match((await borrar(favio, uno)).datos, /es de Diego/);
  assert.match((await borrar(favio, uno, { como: 'Diego' })).datos, /en nombre de otra persona/);
  assert.match((await borrar(diego, otro)).datos, /no está en el chat/);
  assert.deepEqual(await textos(), ['Me equivoqué']);
  assert.equal((await borrar(diego, uno)).datos.borrado.texto, 'Me equivoqué');
  assert.deepEqual(await textos(), []);
});

test('con el MCP se escribe en el grupo de una organización o de un área, y se reacciona a los mensajes', async (t) => {
  const { api, conContrasena, herramienta } = await startServer(t);
  const [diego, favio] = [await conContrasena('Diego'), await conContrasena('Favio')];
  const miembros = [diego.perfil.id, favio.perfil.id];
  assert.equal((await api('POST', '/organizaciones', { nombre: 'Mayugo', compartida: true, miembros }, { Authorization: diego.auth })).status, 201);
  assert.equal((await api('POST', '/areas', { nombre: 'Ventas', miembros }, { Authorization: diego.auth })).status, 201);
  const usar = async (quien, nombre, args) => (await herramienta(quien.auth, nombre, args)).datos;

  // «Mayugo» es su General; «Ventas», el del área.
  assert.equal((await usar(diego, 'enviar_mensaje', { conversacion: 'Mayugo', texto: 'Hola a todos' })).enviado.a, 'Mayugo > General');
  assert.equal((await usar(diego, 'enviar_mensaje', { conversacion: 'ventas', texto: 'Hola, ventas' })).enviado.a, 'Mayugo > Ventas');
  const lista = (await usar(favio, 'ver_buzon', {})).conversaciones;
  assert.deepEqual(lista.map((c) => [c.nombre, c.tipo, c.sin_leer]).sort(), [['Mayugo > General', 'grupo de la organización', 1], ['Mayugo > Ventas', 'grupo del área', 1]]);

  const [mensaje] = (await usar(favio, 'ver_buzon', { conversacion: 'Mayugo > General' })).mensajes;
  assert.deepEqual((await usar(favio, 'reaccionar_mensaje', { mensaje: mensaje.id, emoji: '👍' })).reacciones, ['👍 Favio (tú)']);
  assert.deepEqual((await usar(diego, 'ver_buzon', { conversacion: 'Mayugo' })).mensajes[0].reacciones, ['👍 Favio']);
  assert.match(await usar(favio, 'reaccionar_mensaje', { mensaje: mensaje.id, emoji: 'bien' }), /un solo emoji/);
  assert.match(await usar(favio, 'reaccionar_mensaje', { mensaje: 'x', emoji: '👍' }), /no está en tu buzón/);
  assert.deepEqual((await usar(favio, 'reaccionar_mensaje', { mensaje: mensaje.id, emoji: 'ninguna' })).reacciones, []);
});

test('con el MCP el buzón entero: citar, adjuntos, mensajes anteriores, borrar lo propio, ajustar el grupo y atender sugerencias', async (t) => {
  const { api, conContrasena, herramienta } = await startServer(t);
  const [diego, favio, junior] = [await conContrasena('Diego'), await conContrasena('Favio'), await conContrasena('Junior')];
  const usar = async (quien, nombre, args) => (await herramienta(quien.auth, nombre, args)).datos;

  const { enviado } = await usar(diego, 'enviar_mensaje', { para: ['Favio'], texto: 'Hola' });
  await usar(favio, 'enviar_mensaje', { para: ['Diego'], texto: 'Qué tal', responde_a: enviado.id });
  assert.equal((await usar(diego, 'ver_buzon', { conversacion: 'Favio' })).mensajes.at(-1).responde_a, 'Diego: Hola');

  // Un adjunto va en un mensaje y quien lo recibe lo abre.
  const adjunto = await usar(diego, 'adjuntar_base64', { conversacion: 'Favio', nombre: 'nota.txt', contenido_base64: Buffer.from('lo acordado').toString('base64'), mensaje: 'Mira' });
  assert.equal(adjunto.en, 'buzón');
  const conAdjunto = (await usar(favio, 'ver_buzon', { conversacion: 'Diego' })).mensajes.at(-1);
  assert.deepEqual([conAdjunto.texto, conAdjunto.adjuntos[0].nombre], ['Mira', 'nota.txt']);
  assert.equal((await usar(favio, 'ver_archivo', { archivo: conAdjunto.adjuntos[0].archivo })).contenido, 'lo acordado');
  assert.equal((await herramienta(junior.auth, 'ver_archivo', { archivo: conAdjunto.adjuntos[0].archivo })).error, true);
  assert.match(await usar(diego, 'adjuntar_base64', { nombre: 'a.txt', contenido_base64: 'aG9sYQ==' }), /a qué pendiente/);

  // De 30 en 30 hacia atrás.
  for (let i = 1; i <= 32; i++) await usar(diego, 'enviar_mensaje', { para: ['Favio'], texto: `n${i}` });
  const ultimos = await usar(favio, 'ver_buzon', { conversacion: 'Diego' });
  assert.deepEqual([ultimos.mensajes.length, ultimos.mensajes[0].texto], [30, 'n3']);
  const anteriores = await usar(favio, 'ver_buzon', { conversacion: 'Diego', antes: ultimos.nota.match(/"(.+)"/)[1] });
  assert.equal(anteriores.mensajes.at(-1).texto, 'n2');

  // Se borra lo propio, no lo ajeno.
  assert.match(await usar(favio, 'borrar_mensaje', { mensaje: enviado.id }), /no es tuyo/);
  assert.deepEqual(await usar(diego, 'borrar_mensaje', { mensaje: enviado.id }), { borrado: enviado.id });

  await usar(diego, 'enviar_mensaje', { para: ['Favio', 'Junior'], grupo: 'Lanzamiento', texto: 'Hola' });
  const ajustada = (await usar(diego, 'ajustar_conversacion', { conversacion: 'Lanzamiento', nombre: 'Salida', silenciada: true })).conversacion;
  assert.deepEqual([ajustada.nombre, ajustada.silenciada], ['Salida', true]);
  assert.deepEqual(await usar(junior, 'ajustar_conversacion', { conversacion: 'Salida', salir: true }), { salio_de: 'Salida' });

  await api('POST', '/organizaciones', { nombre: 'Mayugo', compartida: true, miembros: [diego, favio, junior].map((p) => p.perfil.id) });
  await api('POST', '/proyectos', { nombre: 'Vendeizi', organizacion_id: (await api('GET', '/organizaciones')).datos.organizaciones[0].id });
  assert.match(await usar(diego, 'ajustar_conversacion', { conversacion: 'Mayugo', nombre: 'Otro' }), /lo lleva el tablero/);
  await usar(favio, 'dejar_sugerencia', { asunto: 'Pago con QR', texto: 'Que se pueda', proyecto: 'Vendeizi' });
  assert.match(await usar(favio, 'atender_sugerencia', { sugerencia: 'Pago con QR', accion: 'volver_pendiente' }), /la vuelve pendiente quien la recibió/);
  const vuelta = await usar(diego, 'atender_sugerencia', { sugerencia: 'Pago con QR', accion: 'volver_pendiente', responsable: 'Junior' });
  assert.deepEqual([vuelta.pendiente.responsable, vuelta.sugerencia.estado, vuelta.sugerencia.se_volvio], ['Junior', 'cerrada', `#${vuelta.pendiente.numero}`]);
  assert.equal((await usar(diego, 'atender_sugerencia', { sugerencia: 'Pago con QR', accion: 'reabrir' })).sugerencia.estado, 'abierta');
});

test('«Sin proyecto»: lo de la empresa que no es de un proyecto en particular, sin sacar lo privado de su organización', async (t) => {
  const { api, herramienta, conContrasena } = await startServer(t);
  const diego = await conContrasena('Diego');
  const favio = await conContrasena('Favio');
  const usar = async (quien, nombre, args) => (await herramienta(quien.auth, nombre, args)).datos;
  const comoDiego = { Authorization: diego.auth };
  await api('POST', '/organizaciones', { nombre: 'practidev', compartida: false }, comoDiego);
  const { datos: { organizacion: acme } } = await api('POST', '/organizaciones', { nombre: 'Acme' });
  await api('POST', '/proyectos', { nombre: 'Web', organizacion_id: acme.id });
  const suyos = (await usar(diego, 'ver_contexto', {})).organizaciones.find((o) => o.nombre === 'Acme').proyectos;
  assert.deepEqual(suyos.map((p) => [p.nombre, Boolean(p.para)]), [['Web', false], ['Sin proyecto', true]]);

  const crear = async (proyecto) => (await usar(diego, 'crear_pendiente', { titulo: 'X', tipo: null, proyecto })).creado;
  for (const dicho of ['ninguno', 'Sin proyecto', 'Acme / Sin proyecto', 'Acme', 'Acme / ninguno']) assert.equal((await crear(dicho)).proyecto, 'Acme / Sin proyecto', dicho);
  // Va uno solo: con dos, no crea nada y dice que se llame una vez por cada uno.
  const antes = (await usar(diego, 'listar_pendientes', {})).total;
  assert.match(await usar(diego, 'crear_pendiente', { titulo: 'X', tipo: null, proyecto: 'Web y Otro' }), /una vez por cada uno/);
  assert.equal((await usar(diego, 'listar_pendientes', {})).total, antes);
  const fuera = await crear('sin organización');
  assert.equal(fuera.proyecto, null);
  const privado = await crear('practidev');
  assert.equal(privado.proyecto, 'practidev / Sin proyecto');

  // Quitarle el proyecto lo deja en su organización: lo privado no pasa a verlo todo el equipo.
  assert.equal((await usar(diego, 'actualizar_pendiente', { pendiente: privado.numero, proyecto: 'ninguno' })).actualizado.proyecto, 'practidev / Sin proyecto');
  assert.equal((await usar(favio, 'listar_pendientes', { proyecto: 'ninguno' })).pendientes.some((p) => p.numero === privado.numero), false);
  const web = await crear('Web');
  assert.equal((await usar(diego, 'actualizar_pendiente', { pendiente: web.numero, proyecto: 'ninguno' })).actualizado.proyecto, 'Acme / Sin proyecto');
  // Y lo que estaba fuera se pasa a la empresa.
  assert.equal((await usar(diego, 'actualizar_pendiente', { pendiente: fuera.numero, proyecto: 'Acme / Sin proyecto' })).actualizado.proyecto, 'Acme / Sin proyecto');
  assert.equal((await usar(diego, 'listar_pendientes', { proyecto: 'sin organización' })).total, 0);
  assert.equal((await usar(diego, 'listar_pendientes', { proyecto: 'Acme / Sin proyecto' })).total, 7);
  assert.equal((await usar(diego, 'listar_pendientes', { proyecto: 'ninguno' })).total, 8);
});

// Una IA falsa con el formato de cada proveedor: `guion(pedido)` dice qué contesta a cada pedido, { llama: [nombre, args] } o { dice }.
async function iaConHerramientas(t, guion) {
  const pedidos = [];
  const servidor = http.createServer(async (req, res) => {
    const partes = [];
    for await (const parte of req) partes.push(parte);
    const cuerpo = JSON.parse(Buffer.concat(partes).toString('utf8'));
    const proveedor = req.url.includes('interactions') ? 'gemini' : req.url.includes('responses') ? 'openai' : 'openrouter';
    // Lo que no es la charla (elegir el tipo de un pendiente nuevo) se contesta con un error.
    const sistema = cuerpo.system_instruction ?? cuerpo.instructions ?? cuerpo.messages[0].content;
    if (!sistema.includes('buzón de mensajes')) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      return res.end('{}');
    }
    const historia = cuerpo.input ?? cuerpo.messages.filter((m) => m.role !== 'system');
    const resultados = historia.filter((m) => m.type === 'function_result' || m.type === 'function_call_output' || m.role === 'tool').map((m) => JSON.stringify(m));
    const pedido = {
      proveedor, cuerpo, resultados, sistema, herramientas: (cuerpo.tools ?? []).map((h) => h.name ?? h.function.name),
      texto: JSON.stringify(historia[0].content),
    };
    pedidos.push(pedido);
    let { llama, dice } = {};
    try {
      ({ llama, dice } = await guion(pedido));
    } catch (error) {
      dice = `El guion falló: ${error.message}`;
    }
    const args = llama && JSON.stringify(llama[1]);
    const respuesta = {
      gemini: () => ({ status: llama ? 'requires_action' : 'completed', steps: llama
        ? [{ type: 'thought', signature: 'firma' }, { type: 'function_call', id: 'l1', name: llama[0], arguments: llama[1] }]
        : [{ type: 'model_output', content: [{ type: 'text', text: dice }] }] }),
      openai: () => ({ status: 'completed', output: llama
        ? [{ type: 'reasoning', id: 'rs_1' }, { type: 'function_call', id: 'fc_1', call_id: 'l1', name: llama[0], arguments: args }]
        : [{ type: 'message', content: [{ type: 'output_text', text: dice }] }] }),
      openrouter: () => ({ choices: [{ message: llama
        ? { role: 'assistant', content: null, tool_calls: [{ id: 'l1', type: 'function', function: { name: llama[0], arguments: args } }] }
        : { role: 'assistant', content: dice } }] }),
    }[proveedor]();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(respuesta));
  });
  await new Promise((resolve) => servidor.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => servidor.close(resolve)));
  const url = `http://127.0.0.1:${servidor.address().port}`;
  return { pedidos, basesIA: { gemini: url, openai: url, openrouter: url } };
}
// Espera a que la IA termine de contestar en una conversación y devuelve sus mensajes.
async function alTerminar(api, auth, id) {
  for (let i = 0; i < 200; i++) {
    const { datos } = await api('GET', `/buzon/${id}`, undefined, { Authorization: auth });
    if (datos.ia === null) return datos.mensajes;
    await new Promise((resolve) => setTimeout(resolve, 15));
  }
  throw new Error('La IA no terminó');
}

for (const proveedor of ['gemini', 'openai', 'openrouter']) {
  test(`la IA del buzón contesta a solas usando las herramientas del tablero (${proveedor})`, async (t) => {
    const { pedidos, basesIA } = await iaConHerramientas(t, ({ resultados }) => (resultados.length === 0
      ? { llama: ['crear_pendiente', { titulo: 'Comprar café', proyecto: 'ninguno', responsable: 'yo' }] }
      : { dice: `Listo: creé el #${resultados[0].match(/numero[^0-9]+(\d+)/)[1]}.` }));
    const { api, conContrasena } = await startServer(t, { basesIA });
    const diego = await conContrasena('Diego');
    const como = { Authorization: diego.auth };
    const chat = async () => (await api('GET', '/buzon', undefined, como)).datos.conversaciones.find((c) => c.automatico === 'ia');
    // Sin IA configurada, su chat no aparece.
    assert.equal(await chat(), undefined);
    await api('PUT', '/ia', { proveedor, claves: { [proveedor]: 'clave-falsa-123456' } });
    const { id } = await chat();
    await api('POST', `/buzon/${id}/mensajes`, { texto: 'Crea un pendiente para comprar café' }, como);
    const respuesta = (await alTerminar(api, diego.auth, id)).at(-1);
    const { datos: { pendientes } } = await api('GET', '', undefined, como);
    const creado = pendientes.find((p) => p.texto === 'Comprar café');
    assert.deepEqual([respuesta.autor, respuesta.texto, respuesta.ia.acciones], ['IA', `Listo: creé el #${creado.numero}.`, ['Crear un pendiente']]);
    assert.equal(creado.creado_por, diego.perfil.id);
    // Tiene todas las herramientas del MCP, menos las dos que piden una terminal.
    assert.ok(['ver_buzon', 'rebotar_pendiente', 'atender_sugerencia', 'programar_checklist'].every((h) => pedidos[0].herramientas.includes(h)));
    assert.ok(!pedidos[0].herramientas.includes('preparar_subida'));
    assert.ok(!JSON.stringify(pedidos[0].cuerpo.tools).includes('["string","array"]'));
    // Lo suyo vuelve como lo pide cada proveedor.
    const segundo = JSON.stringify(pedidos[1].cuerpo);
    if (proveedor === 'gemini') assert.ok(segundo.includes('"signature":"firma"') && segundo.includes('"call_id":"l1"'));
    if (proveedor === 'openai') assert.ok(!segundo.includes('rs_1') && !segundo.includes('fc_1') && segundo.includes('"call_id":"l1"'));
    if (proveedor === 'openrouter') assert.ok(segundo.includes('"tool_call_id":"l1"'));
    // Quien la llamó puede borrar su respuesta.
    assert.equal((await api('DELETE', `/buzon/mensajes/${respuesta.id}`, undefined, como)).status, 200);
  });
}

test('la IA del buzón contesta en un grupo si la etiquetan, sin mostrar lo que los demás no pueden ver', async (t) => {
  let guion = () => ({ dice: 'Aquí estoy' });
  const { pedidos, basesIA } = await iaConHerramientas(t, (pedido) => guion(pedido));
  const { api, conContrasena } = await startServer(t, { basesIA });
  const [diego, favio] = [await conContrasena('Diego'), await conContrasena('Favio')];
  const comoDiego = { Authorization: diego.auth };
  await api('PUT', '/ia', { proveedor: 'gemini', claves: { gemini: 'AIza-falsa-123' } });
  const { datos: { organizacion } } = await api('POST', '/organizaciones', { nombre: 'Secreta', compartida: false }, comoDiego);
  const { datos: { proyecto } } = await api('POST', '/proyectos', { nombre: 'Oculto', organizacion_id: organizacion.id }, comoDiego);
  const { datos: { pendiente: privado } } = await api('POST', '', { texto: 'Plan privado', proyecto_id: proyecto.id }, comoDiego);
  await api('POST', '', { texto: 'Plan abierto' }, comoDiego);
  const { datos: { conversacion } } = await api('POST', '/buzon', { tipo: 'grupo', titulo: 'Equipo', miembros: [favio.perfil.id] }, comoDiego);
  const decir = (quien, cuerpo) => api('POST', `/buzon/${conversacion.id}/mensajes`, cuerpo, { Authorization: quien.auth });

  // Sin etiquetarla no contesta; tampoco por un correo que se le parece.
  for (const texto of ['La IA ayuda mucho, escribe a hola@ia.com', 'Pregúntale a la ia', 'IA es el futuro', 'Vimos varios temas: ia, pagos', '¿Usamos la IA?', 'Iago, ¿vienes?', 'Había ido. Iba tarde', 'ia.com está caído']) {
    await decir(diego, { texto });
    assert.equal((await alTerminar(api, diego.auth, conversacion.id)).at(-1).autor, 'Diego', texto);
  }
  assert.equal(pedidos.length, 0);

  // Con o sin @, y en mayúsculas o minúsculas, si le hablan a ella.
  guion = () => ({ dice: 'Aquí estoy' });
  for (const texto of ['ia resume esto', 'Ia, resume esto', 'IA ¿qué falta?', '@Ia hola', 'ya @ia', 'Oye ia, ayúdanos', 'Listo equipo. Ia, crea el pendiente', '¿Qué opinas, iA?', '¿Qué opinas ia?', 'IA']) {
    await decir(diego, { texto });
    assert.equal((await alTerminar(api, diego.auth, conversacion.id)).at(-1).autor, 'IA', texto);
  }

  guion = ({ resultados }) => [
    { llama: ['listar_pendientes', {}] },
    { llama: ['ver_pendiente', { pendiente: String(privado.numero) }] },
    { llama: ['ver_contexto', {}] },
    { dice: 'Hay uno: Plan abierto' },
  ][resultados.length];
  const { datos: { mensaje } } = await decir(diego, { texto: '@IA ¿qué planes hay?' });
  const respuesta = (await alTerminar(api, favio.auth, conversacion.id)).at(-1);
  assert.deepEqual([respuesta.texto, respuesta.ia.pedida_por, respuesta.ia.acciones, respuesta.respuesta.id], ['Hay uno: Plan abierto', 'Diego', [], mensaje.id]);
  const visto = pedidos.at(-1).resultados.join(' ');
  assert.ok(visto.includes('Plan abierto'));
  for (const secreto of ['Plan privado', 'Secreta', 'Oculto']) assert.ok(!visto.includes(secreto), secreto);

  // Una lista larga le llega entera.
  for (let i = 0; i < 150; i++) await api('POST', '', { texto: `Tarea número ${i} con un título de largo normal para el equipo` }, comoDiego);
  guion = ({ resultados }) => (resultados.length ? { dice: `Son ${JSON.parse(JSON.parse(resultados[0]).result[0].text).pendientes.length}` } : { llama: ['listar_pendientes', { limite: 200 }] });
  await decir(diego, { texto: '@IA ¿cuántos hay?' });
  assert.equal((await alTerminar(api, diego.auth, conversacion.id)).at(-1).texto, 'Son 151');

  // Responder a un mensaje suyo también la llama. Lo que ella manda a nombre de alguien no la vuelve a llamar.
  const antes = pedidos.length;
  guion = ({ resultados }) => (resultados.length ? { dice: 'Avisado' } : { llama: ['enviar_mensaje', { conversacion: 'Equipo', texto: 'Ojo @IA' }] });
  await decir(favio, { texto: 'Avisa al grupo', respuesta_a: respuesta.id });
  const final = await alTerminar(api, diego.auth, conversacion.id);
  assert.deepEqual(final.slice(-2).map((m) => [m.autor, m.texto]), [['Favio', 'Ojo @IA'], ['IA', 'Avisado']]);
  assert.equal(pedidos.length, antes + 2);

  // Si falla, lo dice en la conversación.
  guion = () => ({ dice: '' });
  await decir(diego, { texto: '@ia hola' });
  assert.match((await alTerminar(api, diego.auth, conversacion.id)).at(-1).texto, /No pude contestar/);
});

test('en una sugerencia anónima, la IA contesta a quien la dejó sin herramientas y sin decir quién es', async (t) => {
  const { pedidos, basesIA } = await iaConHerramientas(t, () => ({ dice: 'Buena idea' }));
  const { api, conContrasena } = await startServer(t, { basesIA });
  const [diego, junior] = [await conContrasena('Diego'), await conContrasena('Junior')];
  await api('PUT', '/ia', { proveedor: 'gemini', claves: { gemini: 'AIza-falsa-123' } });
  const { datos: { conversacion } } = await api('POST', '/buzon', {
    tipo: 'sugerencia', titulo: 'Idea', texto: '@IA ¿qué opinas?', anonima: true, personas: [diego.perfil.id],
  }, { Authorization: junior.auth });
  const mensajes = await alTerminar(api, diego.auth, conversacion.id);
  assert.deepEqual([mensajes.at(-1).texto, mensajes.at(-1).ia.pedida_por, mensajes.at(-1).ia.pedida_por_id], ['Buena idea', 'Anónimo', null]);
  assert.ok(!JSON.stringify(mensajes).includes('Junior') && !JSON.stringify(mensajes).includes(junior.perfil.id));
  assert.deepEqual(pedidos[0].herramientas, []);
  assert.ok(!pedidos[0].sistema.includes('Junior') && !pedidos[0].texto.includes('Junior'));
});

test('la IA del buzón adjunta al pendiente las fotos del chat, y el MCP también', async (t) => {
  let foto;
  const { pedidos, basesIA } = await iaConHerramientas(t, ({ resultados }) => (resultados.length
    ? { dice: 'Creado con su foto' }
    : { llama: ['crear_pendiente', { titulo: 'Arreglar el banner', proyecto: 'ninguno', responsable: 'yo', adjuntos: [`buzon/archivos/${foto}`, 'buzon/archivos/00000000-0000-4000-8000-000000000000'] }] }));
  const { api, conContrasena, herramienta } = await startServer(t, { basesIA });
  const [diego, favio] = [await conContrasena('Diego'), await conContrasena('Favio')];
  const como = { Authorization: diego.auth };
  await api('PUT', '/ia', { proveedor: 'gemini', claves: { gemini: 'AIza-falsa-123' } });
  const { id } = (await api('GET', '/buzon', undefined, como)).datos.conversaciones.find((c) => c.automatico === 'ia');
  const enviado = (await herramienta(diego.auth, 'adjuntar_base64', { conversacion: id, nombre: 'banner.png', contenido_base64: PNG.toString('base64'), mensaje: 'Crea un pendiente con esto' })).datos;
  foto = enviado.archivo.id;
  await alTerminar(api, diego.auth, id);
  // La IA ve la foto y su dirección.
  assert.ok(pedidos[0].texto.includes(`buzon/archivos/${foto}`));
  const resultado = pedidos.at(-1).resultados[0];
  assert.ok(resultado.includes('banner.png') && resultado.includes('no_se_adjuntaron'));
  const { pendientes } = (await api('GET', '', undefined, como)).datos;
  const creado = pendientes.find((p) => p.texto === 'Arreglar el banner');
  const { archivos } = (await herramienta(diego.auth, 'ver_pendiente', { pendiente: creado.id })).datos;
  assert.deepEqual(archivos.map((a) => a.nombre), ['banner.png']);
  // Es una copia: borrar el mensaje no la quita.
  assert.equal((await api('DELETE', `/buzon/mensajes/${enviado.mensaje_id}`, undefined, como)).status, 200);
  const vista = await herramienta(favio.auth, 'ver_archivo', { archivo: archivos[0].id });
  assert.ok(Buffer.from(vista.contenido.find((parte) => parte.type === 'image').data, 'base64').equals(PNG));

  // Por el MCP, a uno que ya existe y en un mensaje de su chat. Lo de una conversación ajena, no.
  const otra = (await herramienta(diego.auth, 'adjuntar_base64', { conversacion: id, nombre: 'nota.txt', contenido_base64: 'aG9sYQ==' })).datos.archivo.id;
  const pedir = (quien, args) => herramienta(quien.auth, 'adjuntar_del_buzon', { pendiente: `#${creado.numero}`, archivos: [`buzon/archivos/${otra}`], ...args });
  assert.equal((await pedir(favio)).error, true);
  assert.deepEqual((await pedir(diego, { donde: 'chat', mensaje: 'La nota' })).datos.adjuntados, ['nota.txt']);
  const { chat } = (await herramienta(diego.auth, 'ver_pendiente', { pendiente: creado.id })).datos;
  assert.equal(chat.mensajes.at(-1).texto, 'La nota');
});

test('la memoria de la IA: la privada es de cada quien, la general la ven los del grupo, y nada privado sale en uno', async (t) => {
  let guion = () => ({ dice: 'Ok' });
  const { pedidos, basesIA } = await iaConHerramientas(t, (pedido) => guion(pedido));
  const { api, conContrasena, herramienta } = await startServer(t, { basesIA });
  const [diego, favio, junior] = [await conContrasena('Diego'), await conContrasena('Favio'), await conContrasena('Junior')];
  const de = (quien) => ({ Authorization: quien.auth });
  await api('PUT', '/ia', { proveedor: 'gemini', claves: { gemini: 'AIza-falsa-123' } });
  const aSolas = async (quien) => (await api('GET', '/buzon', undefined, de(quien))).datos.conversaciones.find((c) => c.automatico === 'ia').id;
  const grupo = async (titulo, miembros) => (await api('POST', '/buzon', { tipo: 'grupo', titulo, miembros: miembros.map((m) => m.perfil.id) }, de(diego))).datos.conversacion.id;
  const decir = async (quien, id, texto) => {
    await api('POST', `/buzon/${id}/mensajes`, { texto }, de(quien));
    return (await alTerminar(api, quien.auth, id)).at(-1);
  };
  const memoria = async (quien) => (await herramienta(quien.auth, 'ver_memoria_ia', {})).datos;
  const anota = (nota, mas) => ({ resultados }) => (resultados.length ? { dice: 'Anotado' } : { llama: ['recordar', { nota, ...mas }] });
  const [privado, dos, tres] = [await aSolas(diego), await grupo('Dos', [favio]), await grupo('Tres', [favio, junior])];

  guion = anota('Diego prefiere respuestas cortas');
  assert.deepEqual((await decir(diego, privado, 'Me gustan las respuestas cortas')).ia.acciones, ['Anotar en la memoria de la IA']);
  guion = anota('Favio lleva los pagos');
  await decir(diego, dos, '@IA los pagos los ve Favio');
  // Desde un grupo no se escribe en otro lado, aunque el modelo lo intente, ni se corrige la nota de otra conversación.
  const notaDeDos = (await memoria(diego)).general[0].id;
  guion = anota('Junior entra el lunes', { conversacion: 'Dos', reemplaza: notaDeDos });
  await decir(diego, tres, '@IA Junior entra el lunes');

  const suya = await memoria(diego);
  assert.deepEqual(suya.privada.map((n) => n.nota), ['Diego prefiere respuestas cortas']);
  assert.deepEqual(suya.general.map((n) => [n.nota, n.de]), [['Junior entra el lunes', 'Tres'], ['Favio lleva los pagos', 'Dos']]);
  assert.deepEqual((await memoria(favio)).privada, []);
  assert.deepEqual((await memoria(junior)).general.map((n) => n.nota), ['Junior entra el lunes']);

  // Qué recuerda en cada lugar: a solas, todo lo suyo; en un grupo, solo lo que todos los de ahí pueden ver.
  guion = () => ({ dice: 'Ok' });
  const recuerda = async (quien, id) => {
    await decir(quien, id, '@IA hola');
    return ['respuestas cortas', 'lleva los pagos', 'entra el lunes'].filter((nota) => pedidos.at(-1).sistema.includes(nota));
  };
  assert.deepEqual(await recuerda(diego, privado), ['respuestas cortas', 'lleva los pagos', 'entra el lunes']);
  assert.deepEqual(await recuerda(diego, dos), ['lleva los pagos', 'entra el lunes']);
  assert.deepEqual(await recuerda(diego, tres), ['entra el lunes']);
  assert.deepEqual(await recuerda(junior, await aSolas(junior)), ['entra el lunes']);

  // Se corrige y se olvida; lo ajeno, no. Una igual no se repite.
  const [{ id: nota }] = suya.privada;
  await herramienta(diego.auth, 'recordar', { nota: 'Diego prefiere listas', reemplaza: nota });
  await herramienta(diego.auth, 'recordar', { nota: 'diego prefiere LISTAS' });
  assert.deepEqual((await memoria(diego)).privada.map((n) => n.nota), ['Diego prefiere listas']);
  assert.equal((await herramienta(favio.auth, 'olvidar', { nota })).error, true);
  const completa = (await api('GET', '/memoria/ia', undefined, de(diego))).datos.memoria.privada[0].id;
  assert.equal((await api('DELETE', `/memoria/ia/${completa}`, undefined, de(favio))).status, 404);
  assert.equal((await api('PATCH', `/memoria/ia/${completa}`, { texto: 'x' }, de(favio))).status, 404);
  assert.equal((await api('POST', '/memoria/ia', { texto: 'x', conversacion_id: privado }, de(favio))).status, 422);
  assert.deepEqual((await herramienta(diego.auth, 'olvidar', { nota })).datos, { olvidado: 'Diego prefiere listas' });
  assert.deepEqual((await memoria(diego)).privada, []);
  // Quien sale del grupo deja de ver lo que se aprendió ahí.
  await api('PATCH', `/buzon/${tres}`, { salir: true }, de(junior));
  assert.deepEqual((await memoria(junior)).general, []);
});

test('si cambian las herramientas del MCP o sus parámetros, hay que anotar la novedad', () => {
  assert.equal(NOVEDADES.at(-1).huella, huellaDe(HERRAMIENTAS),
    `Cambiaron las herramientas: agrega una entrada a NOVEDADES (src/novedades-mcp.mjs) con la versión ${VERSION_ACTUAL + 1} y la huella ${huellaDe(HERRAMIENTAS)}`);
  NOVEDADES.forEach((n, i) => assert.ok(n.version === i + 1 && n.textos.length > 0));
});

test('una app del MCP con las herramientas de antes recibe el aviso una vez al día, hasta que las vuelve a cargar', async (t) => {
  const { base, dataDir, conContrasena, mcp, herramienta } = await startServer(t);
  const { auth: diego } = await conContrasena('Diego');
  const { auth: favio } = await conContrasena('Favio');
  const db = new DatabaseSync(path.join(dataDir, 'pendientes.db'));
  t.after(() => db.close());
  const avisoDe = (contenido) => contenido.find((parte) => /actualización del MCP/.test(parte.text ?? ''))?.text;
  const usar = async (quien) => avisoDe((await herramienta(quien, 'listar_pendientes')).contenido);
  const atrasar = () => db.exec('UPDATE mcp_apps SET version = 0, avisado_en = NULL');

  // Recién vista: no se sabe qué cargó, no se avisa.
  assert.equal(await usar(diego), undefined);
  assert.equal(await usar(favio), undefined);
  assert.deepEqual((await herramienta(diego, 'ver_contexto')).datos.mcp, { al_dia: true });

  atrasar();
  const { contenido } = await herramienta(diego, 'listar_pendientes');
  assert.equal(contenido.length, 2);
  assert.equal(JSON.parse(contenido[0].text).total, 0);
  assert.ok(contenido[1].text.includes(NOVEDADES[0].textos[0]));
  // Una vez al día por persona; ver_contexto lo dice siempre.
  assert.equal(await usar(diego), undefined);
  const { mcp: estado } = (await herramienta(diego, 'ver_contexto')).datos;
  assert.equal(estado.al_dia, false);
  assert.ok(estado.novedades.length > 0 && estado.como_actualizar);
  assert.ok(await usar(favio));
  db.prepare('UPDATE mcp_apps SET avisado_en = ?').run(new Date(Date.now() - 25 * 60 * 60 * 1000).toISOString());
  assert.ok(await usar(diego));

  // También va con un error; y al pedir otra vez la lista, queda al día.
  atrasar();
  const conError = await herramienta(diego, 'ver_pendiente', { pendiente: '#999' });
  assert.ok(conError.error && avisoDe(conError.contenido));
  atrasar();
  assert.equal((await mcp(diego, 'tools/list')).status, 200);
  assert.equal(await usar(diego), undefined);
  assert.ok(await usar(favio));

  // Dos apps de la misma persona van por separado.
  const desde = async (agente, method, params) => (await (await fetch(`${base}/api/pendientes/mcp`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: diego, 'User-Agent': agente },
    body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
  })).json()).result;
  const listar = { name: 'listar_pendientes', arguments: {} };
  await desde('claude-code/2.1 (cli)', 'tools/call', listar);
  await desde('codex/1.0', 'tools/call', listar);
  atrasar();
  await desde('codex/1.0', 'tools/list');
  assert.equal(avisoDe((await desde('codex/1.1', 'tools/call', listar)).content), undefined);
  assert.match(avisoDe((await desde('claude-code/2.2 (cli)', 'tools/call', listar)).content), /\/mcp/);

  assert.match(comoActualizar('ChatGPT'), /Refresh/);
  assert.match(comoActualizar('Claude'), /Conectores/);
  assert.match(comoActualizar(), /volver a conectar/);
});
