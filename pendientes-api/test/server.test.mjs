import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, mkdtemp, unlink, writeFile } from 'node:fs/promises';
import http from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import test from 'node:test';
import { promisify } from 'node:util';
import {
  createApp,
  diaEnZona,
  extractoDe,
  instanteEnZona,
  nombreDeArchivo,
  openDb,
  parseAjustesIA,
  parseComentario,
  parseCurso,
  parseEtiqueta,
  parseLeidas,
  parseNota,
  parseOrden,
  parseOrganizacion,
  parsePedidoModelos,
  parsePendiente,
  parseSeguimiento,
  parsePerfil,
  parseProyecto,
  parseSugerencia,
  parseTraspaso,
  resumirDescripcion,
  tipoDeArchivo,
  tipoDeImagen,
} from '../src/server.mjs';

const password = 'test-password';
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(64, 1)]);
const basic = (usuario, contrasena) => `Basic ${Buffer.from(`${usuario}:${contrasena}`).toString('base64')}`;
const auth = basic('pendientes', password);

// Un proveedor de IA falso: anota lo que le piden y contesta lo que diga `responder(ruta, cuerpo, headers)`.
async function startProveedor(t, responder) {
  const pedidos = [];
  const server = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const cuerpo = chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : null;
    pedidos.push({ ruta: req.url, metodo: req.method, headers: req.headers, cuerpo });
    const { status = 200, json } = await responder(req.url, cuerpo, req.headers);
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(json));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return { url: `http://127.0.0.1:${server.address().port}`, pedidos };
}

// Lee los eventos de GET /eventos hasta juntar `cantidad` (o hasta que pase el tiempo) y cierra.
async function leerEventos(base, headers, { cliente = '', cantidad = 1, esperaMs = 1500, alConectar = async () => {} } = {}) {
  const control = new AbortController();
  const respuesta = await fetch(`${base}/api/pendientes/eventos?cliente=${cliente}`, { headers, signal: control.signal });
  assert.equal(respuesta.status, 200);
  assert.match(respuesta.headers.get('content-type'), /^text\/event-stream/);
  const eventos = [];
  const lector = respuesta.body.pipeThrough(new TextDecoderStream()).getReader();
  let resto = '';
  const temporizador = setTimeout(() => control.abort(), esperaMs);
  let conectado = false;
  try {
    while (eventos.length < cantidad) {
      const { value, done } = await lector.read();
      if (done) break;
      resto += value;
      const bloques = resto.split('\n\n');
      resto = bloques.pop();
      for (const bloque of bloques) {
        const datos = bloque.split('\n').find((linea) => linea.startsWith('data: '));
        if (!datos) continue;
        const evento = JSON.parse(datos.slice(6));
        if (evento.tipo === 'conectado' && !conectado) {
          conectado = true;
          await alConectar();
        } else {
          eventos.push(evento);
        }
      }
    }
  } catch (error) {
    if (error.name !== 'AbortError') throw error;
  } finally {
    clearTimeout(temporizador);
    control.abort();
  }
  return eventos;
}

// Los archivos se guardan por su contenido: DATA_DIR/blobs/<sha256>.
const sha = (contenido) => createHash('sha256').update(contenido).digest('hex');
const blobs = (dataDir) => readdirSync(path.join(dataDir, 'blobs'));

async function startServer(t, options = {}) {
  const dataDir = options.dataDir ?? await mkdtemp(path.join(tmpdir(), 'timermayu-pendientes-test-'));
  const server = createApp({ dataDir, authPassword: password, ...options });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = (method, ruta = '', body, headers = { Authorization: auth }) => fetch(`${base}/api/pendientes${ruta}`, {
    method,
    headers: body ? { ...headers, 'Content-Type': 'application/json' } : headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = async (method, ruta, body) => (await call(method, ruta, body)).json();
  // Le pone contraseña a un perfil (desde la cuenta del equipo) y devuelve funciones para llamar como ese perfil.
  const entrarComo = async (nombre) => {
    const { perfiles } = await data('GET', '/perfiles');
    const perfil = perfiles.find((p) => p.nombre === nombre);
    const contrasena = `clave-de-${nombre}`;
    assert.equal((await call('PUT', `/perfiles/${perfil.id}/contrasena`, { contrasena })).status, 200);
    const headers = { Authorization: basic(nombre, contrasena) };
    const llamar = (method, ruta, body) => call(method, ruta, body, headers);
    return { perfil, contrasena, headers, call: llamar, data: async (method, ruta, body) => (await llamar(method, ruta, body)).json() };
  };
  return { dataDir, base, call, data, entrarComo, server };
}

test('valida pendientes, perfiles, organizaciones, proyectos y orden', () => {
  assert.deepEqual(parsePendiente({ texto: '  Revisar logs  ', proyecto_id: null }), { texto: 'Revisar logs', proyecto_id: null });
  assert.deepEqual(parsePendiente({ estado: 'haciendo', perfil_id: null }, { partial: true }), { estado: 'haciendo', perfil_id: null });
  assert.throws(() => parsePendiente({ texto: '   ' }), /texto_invalido/);
  assert.throws(() => parsePendiente({ texto: 'x'.repeat(501) }), /texto_invalido/);
  assert.throws(() => parsePendiente({ estado: 'listo' }, { partial: true }), /estado_invalido/);
  assert.throws(() => parsePendiente({ perfil_id: 3 }, { partial: true }), /perfil_invalido/);
  assert.throws(() => parsePendiente({ proyecto_id: 3 }, { partial: true }), /proyecto_invalido/);
  assert.deepEqual(parsePerfil({ nombre: ' Ana ' }), { nombre: 'Ana' });
  assert.deepEqual(parsePerfil({ nombre: 'Ana', correo: ' ana@ejemplo.com ' }), { nombre: 'Ana', correo: 'ana@ejemplo.com' });
  assert.deepEqual(parsePerfil({ nombre: 'Ana', correo: '' }), { nombre: 'Ana', correo: null });
  assert.throws(() => parsePerfil({ nombre: 'Ana', correo: 'ana' }), /correo_invalido/);
  assert.throws(() => parsePerfil({ nombre: '' }), /nombre_invalido/);
  assert.throws(() => parsePerfil({ nombre: 'Ana', color: 'rojo' }), /color_invalido/);
  assert.deepEqual(parseOrganizacion({ nombre: ' Mayugo ', compartida: false }), { nombre: 'Mayugo', compartida: false });
  assert.throws(() => parseOrganizacion({ nombre: 'Mayugo', compartida: 'sí' }), /compartida_invalida/);
  assert.deepEqual(parseOrganizacion({ miembros: ['a', 'b', 'a'] }, { partial: true }), { miembros: ['a', 'b'] });
  assert.throws(() => parseOrganizacion({ miembros: 'a' }, { partial: true }), /miembros_invalidos/);
  assert.throws(() => parseOrganizacion({ miembros: [1] }, { partial: true }), /miembros_invalidos/);
  assert.deepEqual(parseProyecto({ nombre: ' Vendeizi ', organizacion_id: null }), { nombre: 'Vendeizi', organizacion_id: null });
  assert.throws(() => parseProyecto({ nombre: 'x'.repeat(61) }), /nombre_invalido/);
  assert.throws(() => parseOrden({ items: [{ id: 'a', estado: 'otro' }] }), /orden_invalido/);
  assert.deepEqual(parsePerfil({ nombre: 'Ana', telefono: '+506 8888-8888' }), { nombre: 'Ana', telefono: '50688888888' });
  assert.deepEqual(parsePerfil({ nombre: 'Ana', telefono: '00 1 (555) 123 4567' }), { nombre: 'Ana', telefono: '15551234567' });
  assert.deepEqual(parsePerfil({ nombre: 'Ana', telefono: '' }), { nombre: 'Ana', telefono: null });
  assert.throws(() => parsePerfil({ nombre: 'Ana', telefono: '8888 8888' }), /telefono_invalido/);
  assert.throws(() => parsePerfil({ nombre: 'Ana', telefono: '+506 8888 abcd' }), /telefono_invalido/);
  assert.deepEqual(parseComentario({ texto: '  hola  ' }), { texto: 'hola', archivos: [], respuesta_a: null });
  assert.deepEqual(parseComentario({ archivos: ['a', 'a'] }), { texto: '', archivos: ['a'], respuesta_a: null });
  assert.equal(parseComentario({ texto: 'sí', respuesta_a: 'abc' }).respuesta_a, 'abc');
  assert.throws(() => parseComentario({ texto: 'sí', respuesta_a: 5 }), /respuesta_invalida/);
  assert.throws(() => parseComentario({ texto: 'sí', respuesta_a: '' }), /respuesta_invalida/);
  assert.throws(() => parseComentario({ texto: '   ' }), /comentario_invalido/);
  assert.throws(() => parseComentario({ texto: 'x'.repeat(2001) }), /comentario_invalido/);
  assert.throws(() => parseComentario({ texto: 'hola', archivos: 'a' }), /archivos_invalidos/);
  assert.deepEqual(parseTraspaso({ perfil_id: 'p', nota: '  el frontend ' }), { perfil_id: 'p', nota: 'el frontend' });
  assert.deepEqual(parseTraspaso({ perfil_id: 'p', nota: '' }), { perfil_id: 'p', nota: null });
  assert.throws(() => parseTraspaso({ perfil_id: null }), /perfil_invalido/);
  assert.throws(() => parseTraspaso({ perfil_id: 'p', nota: 'x'.repeat(501) }), /nota_invalida/);
  assert.equal(nombreDeArchivo(encodeURIComponent('../carpeta\\Plano final.pdf')), 'Plano final.pdf');
  assert.equal(nombreDeArchivo(undefined), 'archivo');
  assert.equal(nombreDeArchivo(`${'a'.repeat(200)}.pdf`).length, 120);
  assert.match(nombreDeArchivo(`${'a'.repeat(200)}.pdf`), /\.pdf$/);
  assert.throws(() => nombreDeArchivo('%E0%A4%A'), /nombre_archivo_invalido/);
  assert.equal(tipoDeArchivo(Buffer.from('%PDF-1.7')), 'application/pdf');
  assert.equal(tipoDeArchivo(Buffer.from('<html>')), 'application/octet-stream');
  assert.deepEqual(parseLeidas({}), { ids: null });
  assert.deepEqual(parseLeidas({ ids: ['a'] }), { ids: ['a'] });
  assert.throws(() => parseLeidas({ ids: 'a' }), /ids_invalidos/);
  assert.deepEqual(parseLeidas({ pendiente_id: 'p' }), { pendienteId: 'p' });
  assert.throws(() => parseLeidas({ pendiente_id: 3 }), /pendiente_invalido/);
});

test('sin credenciales correctas responde 401 sin pedir la ventana del navegador', async (t) => {
  const { call } = await startServer(t);
  const response = await call('GET', '/perfiles', undefined, { Authorization: basic('pendientes', 'mala') });
  assert.equal(response.status, 401);
  assert.equal(response.headers.get('www-authenticate'), null);
});

test('sin contraseña configurada la cuenta del equipo no entra', async (t) => {
  const { call } = await startServer(t, { authPassword: '' });
  assert.equal((await call('GET', '', undefined, { Authorization: basic('pendientes', '') })).status, 401);
});

test('la base nueva trae a Favio, Diego y Junior una sola vez', async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'timermayu-pendientes-db-'));
  const db = openDb(dataDir);
  const nombres = () => db.prepare('SELECT nombre FROM perfiles ORDER BY nombre').all().map((row) => row.nombre);
  assert.deepEqual(nombres(), ['Diego', 'Favio', 'Junior']);
  db.prepare("DELETE FROM perfiles WHERE nombre = 'Junior'").run();
  db.close();
  const reopened = openDb(dataDir);
  assert.deepEqual(reopened.prepare('SELECT nombre FROM perfiles ORDER BY nombre').all().map((row) => row.nombre), ['Diego', 'Favio']);
  reopened.close();
});

test('cada perfil entra con su contraseña, por nombre o por correo', async (t) => {
  const { call, data, entrarComo } = await startServer(t);
  assert.deepEqual((await data('GET', '/yo')).usuario, { perfil_id: null, nombre: 'Equipo', notas: false, apariencia: null, avisos_por_correo: null });

  const diego = await entrarComo('Diego');
  assert.deepEqual((await diego.data('GET', '/yo')).usuario, { perfil_id: diego.perfil.id, nombre: 'Diego', notas: false, apariencia: null, avisos_por_correo: null });
  assert.equal((await call('GET', '/yo', undefined, { Authorization: basic('diego', diego.contrasena) })).status, 200);
  assert.equal((await call('GET', '/yo', undefined, { Authorization: basic('Diego', 'otra-clave') })).status, 401);
  assert.equal((await call('GET', '/yo', undefined, { Authorization: basic('Favio', '') })).status, 401);
  assert.equal((await data('GET', '/perfiles')).perfiles.find((p) => p.nombre === 'Diego').tiene_contrasena, true);
  assert.equal(JSON.stringify(await data('GET', '/perfiles')).includes('scrypt'), false);

  // Ya puesta, solo él la cambia; y la contraseña corta no vale.
  assert.equal((await call('PUT', `/perfiles/${diego.perfil.id}/contrasena`, { contrasena: 'la-pone-otro' })).status, 403);
  assert.equal((await diego.call('PUT', `/perfiles/${diego.perfil.id}/contrasena`, { contrasena: 'corta' })).status, 422);
  assert.equal((await diego.call('PUT', `/perfiles/${diego.perfil.id}/contrasena`, { contrasena: 'clave-nueva-1' })).status, 200);
  assert.equal((await diego.call('GET', '/yo')).status, 401);

  // Con correo también entra por correo.
  const nuevo = { Authorization: basic('Diego', 'clave-nueva-1') };
  assert.equal((await call('PATCH', `/perfiles/${diego.perfil.id}`, { correo: 'diego@ejemplo.com' }, nuevo)).status, 200);
  assert.equal((await call('GET', '/yo', undefined, { Authorization: basic('DIEGO@ejemplo.com', 'clave-nueva-1') })).status, 200);
});

test('tras muchos intentos fallidos con un usuario lo frena un rato', async (t) => {
  const { call, entrarComo } = await startServer(t);
  const junior = await entrarComo('Junior');
  for (let i = 0; i < 10; i++) assert.equal((await call('GET', '/yo', undefined, { Authorization: basic('Junior', 'adivinando') })).status, 401);
  assert.equal((await call('GET', '/yo', undefined, junior.headers)).status, 429);
  assert.equal((await call('GET', '/yo')).status, 200);
});

test('perfiles con correo opcional; uno con contraseña solo se edita o quita a sí mismo', async (t) => {
  const { call, data, entrarComo } = await startServer(t);
  const created = await call('POST', '/perfiles', { nombre: 'Ana' });
  assert.equal(created.status, 201);
  const { perfil: ana } = await created.json();
  assert.equal(ana.correo, null);
  assert.match(ana.color, /^#[0-9A-F]{6}$/);
  assert.equal((await call('POST', '/perfiles', { nombre: 'ana' })).status, 409);
  assert.equal((await call('POST', '/perfiles', { nombre: 'Pendientes' })).status, 422);
  assert.equal((await call('POST', '/perfiles', { nombre: 'Luis', correo: 'luis@ejemplo.com' })).status, 201);
  assert.equal((await call('POST', '/perfiles', { nombre: 'Luisa', correo: 'LUIS@ejemplo.com' })).status, 409);
  assert.equal((await data('PATCH', `/perfiles/${ana.id}`, { correo: 'ana@ejemplo.com' })).perfil.correo, 'ana@ejemplo.com');
  assert.equal((await data('PATCH', `/perfiles/${ana.id}`, { correo: null })).perfil.correo, null);

  const { pendiente } = await data('POST', '', { texto: 'Probar impresora', perfil_id: ana.id });
  assert.equal((await call('DELETE', `/perfiles/${ana.id}`)).status, 200);
  assert.equal((await call('DELETE', `/perfiles/${ana.id}`)).status, 404);
  assert.equal((await data('GET')).pendientes.find((p) => p.id === pendiente.id).perfil_id, null);

  const favio = await entrarComo('Favio');
  assert.equal((await call('PATCH', `/perfiles/${favio.perfil.id}`, { nombre: 'Otro' })).status, 403);
  assert.equal((await call('DELETE', `/perfiles/${favio.perfil.id}`)).status, 403);
});

test('crea, asigna, mueve, edita y borra un pendiente', async (t) => {
  const { call, data } = await startServer(t);
  const { perfiles } = await data('GET', '/perfiles');
  const favio = perfiles.find((perfil) => perfil.nombre === 'Favio');
  const { proyecto } = await data('POST', '/proyectos', { nombre: 'nginx' });

  const created = await call('POST', '', { texto: 'Rotar token de Cloudflare', proyecto_id: proyecto.id, perfil_id: favio.id });
  assert.equal(created.status, 201);
  const { pendiente } = await created.json();
  assert.deepEqual([pendiente.estado, pendiente.proyecto_id, pendiente.perfil_id], ['pendiente', proyecto.id, favio.id]);

  const moved = await data('PATCH', `/${pendiente.id}`, { estado: 'hecho', perfil_id: null, proyecto_id: null });
  assert.deepEqual([moved.pendiente.estado, moved.pendiente.perfil_id, moved.pendiente.proyecto_id], ['hecho', null, null]);

  const edited = await data('PATCH', `/${pendiente.id}`, { texto: 'Rotar token del túnel' });
  assert.equal(edited.pendiente.texto, 'Rotar token del túnel');

  assert.equal((await call('PATCH', `/${pendiente.id}`, { perfil_id: crypto.randomUUID() })).status, 422);
  assert.equal((await call('PATCH', `/${pendiente.id}`, { proyecto_id: crypto.randomUUID() })).status, 422);
  assert.equal((await call('PATCH', `/${crypto.randomUUID()}`, { texto: 'nada' })).status, 404);

  assert.equal((await call('DELETE', `/${pendiente.id}`)).status, 200);
  assert.equal((await call('DELETE', `/${pendiente.id}`)).status, 404);
  assert.deepEqual((await data('GET')).pendientes, []);
});

test('cada pendiente lleva un número único que no se reusa al borrar', async (t) => {
  const { call, data } = await startServer(t);
  const crear = async (texto) => (await data('POST', '', { texto })).pendiente;
  const uno = await crear('Uno');
  const dos = await crear('Dos');
  assert.deepEqual([uno.numero, dos.numero], [1, 2]);
  assert.equal((await call('DELETE', `/${dos.id}`)).status, 200);
  const tres = await crear('Tres');
  assert.equal(tres.numero, 3);
  assert.equal((await data('GET', `/${tres.id}`)).pendiente.numero, 3);
});

test('organizaciones con proyectos: nombres únicos dentro de cada una, mover, renombrar y borrar vacíos', async (t) => {
  const { call, data } = await startServer(t);
  const { organizacion: mayugo } = await data('POST', '/organizaciones', { nombre: 'Mayugo' });
  assert.deepEqual([mayugo.duenio_id, mayugo.compartida], [null, true]);
  assert.equal((await call('POST', '/organizaciones', { nombre: 'mayugo' })).status, 409);
  const { organizacion: otra } = await data('POST', '/organizaciones', { nombre: 'Otra' });

  const crear = (nombre, organizacionId) => call('POST', '/proyectos', { nombre, organizacion_id: organizacionId });
  const vendeizi = (await (await crear('Vendeizi', mayugo.id)).json()).proyecto;
  assert.equal(vendeizi.organizacion_id, mayugo.id);
  assert.equal((await crear('vendeizi', mayugo.id)).status, 409);
  assert.equal((await crear('Vendeizi', otra.id)).status, 201);
  assert.equal((await crear('Vendeizi', null)).status, 201);
  assert.equal((await crear('Fantasma', crypto.randomUUID())).status, 422);
  const instituto = (await (await crear('Instituto de Ingeniería', mayugo.id)).json()).proyecto;

  assert.equal((await data('PATCH', `/proyectos/${instituto.id}`, { nombre: 'Instituto de ingeniería' })).proyecto.nombre, 'Instituto de ingeniería');
  assert.equal((await call('PATCH', `/proyectos/${vendeizi.id}`, { organizacion_id: otra.id })).status, 409);
  assert.equal((await data('PATCH', `/proyectos/${instituto.id}`, { organizacion_id: otra.id })).proyecto.organizacion_id, otra.id);

  const { pendiente } = await data('POST', '', { texto: 'Facturación', proyecto_id: vendeizi.id });
  assert.equal((await call('DELETE', `/proyectos/${vendeizi.id}`)).status, 409);
  assert.equal((await call('DELETE', `/organizaciones/${mayugo.id}`)).status, 409);
  await data('DELETE', `/${pendiente.id}`);
  assert.equal((await call('DELETE', `/organizaciones/${mayugo.id}`)).status, 200);
  assert.equal((await data('GET', '/proyectos')).proyectos.some((p) => p.id === vendeizi.id), false);
  assert.equal((await call('DELETE', `/proyectos/${instituto.id}`)).status, 200);
});

test('cada organización tiene su «Sin proyecto» fijo, y ahí cae lo que se crea sin decir el proyecto', async (t) => {
  const { call, data, entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  // Sin organizaciones no hay dónde: queda sin proyecto.
  assert.equal((await diego.data('POST', '', { texto: 'Antes' })).pendiente.proyecto_id, null);

  // Una privada no es la empresa del equipo, aunque sea la primera.
  const privada = await diego.data('POST', '/organizaciones', { nombre: 'practidev', compartida: false });
  assert.deepEqual([privada.proyecto.nombre, privada.proyecto.organizacion_id, privada.proyecto.sin_proyecto], ['Sin proyecto', privada.organizacion.id, true]);
  assert.equal((await diego.data('POST', '', { texto: 'Solo hay una privada' })).pendiente.proyecto_id, null);
  const { organizacion: mayugo, proyecto: fijo } = await data('POST', '/organizaciones', { nombre: 'Mayugo' });
  await data('POST', '/organizaciones', { nombre: 'Otra' });
  const { proyecto: web } = await data('POST', '/proyectos', { nombre: 'Web', organizacion_id: mayugo.id });
  assert.equal(web.sin_proyecto, false);
  assert.deepEqual((await favio.data('GET', '/proyectos')).proyectos.filter((p) => p.organizacion_id === mayugo.id).map((p) => p.nombre), ['Web', 'Sin proyecto']);

  // Sin decirlo va a la empresa (la compartida más antigua); con null, fuera de todas, y con uno, a ese.
  const crear = async (quien, extra) => (await quien.data('POST', '', { texto: 'X', ...extra })).pendiente.proyecto_id;
  assert.deepEqual([await crear(favio), await crear(diego, { proyecto_id: null }), await crear(diego, { proyecto_id: privada.proyecto.id })], [fijo.id, null, privada.proyecto.id]);
  // Lo de la privada sigue siendo privado.
  assert.equal((await favio.data('GET')).pendientes.some((p) => p.proyecto_id === privada.proyecto.id), false);

  // No se renombra, no se mueve, no se borra ni se repite; tampoco quien manda.
  for (const cambio of [{ nombre: 'General' }, { organizacion_id: null }]) assert.equal((await call('PATCH', `/proyectos/${fijo.id}`, cambio)).status, 409);
  assert.deepEqual(await data('DELETE', `/proyectos/${fijo.id}`), { error: 'proyecto_fijo' });
  assert.equal((await call('POST', '/proyectos', { nombre: 'sin proyecto', organizacion_id: mayugo.id })).status, 409);

  // Un checklist sin proyecto también va ahí, y el de un proyecto que se borra sigue en su organización.
  const lista = { titulo: 'Abrir', casillas: ['Luces'], dias: [1, 2, 3, 4, 5, 6, 7], activo: false };
  assert.equal((await diego.data('POST', '/checklists', lista)).checklist.proyecto_id, fijo.id);
  const { checklist } = await diego.data('POST', '/checklists', { ...lista, titulo: 'Cerrar', proyecto_id: web.id });
  assert.equal((await call('DELETE', `/proyectos/${web.id}`)).status, 200);
  assert.equal((await diego.data('GET', '/checklists')).checklists.find((c) => c.id === checklist.id).proyecto_id, fijo.id);

  // Una sugerencia para toda una organización se vuelve un pendiente de ella.
  const { conversacion } = await favio.data('POST', '/buzon', { tipo: 'sugerencia', titulo: 'Idea', texto: 'Una idea', organizacion_id: mayugo.id });
  assert.equal((await diego.data('POST', `/buzon/${conversacion.id}/pendiente`, {})).pendiente.proyecto_id, fijo.id);

  // Se va con su organización.
  await diego.data('DELETE', `/${(await diego.data('GET')).pendientes.find((p) => p.proyecto_id === privada.proyecto.id).id}`);
  assert.equal((await diego.call('DELETE', `/organizaciones/${privada.organizacion.id}`)).status, 200);
});

test('al actualizar, las organizaciones que ya estaban reciben su «Sin proyecto» y nada más cambia', async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'timermayu-pendientes-test-'));
  const db = openDb(dataDir);
  const { user_version: version } = db.prepare('PRAGMA user_version').get();
  // Como estaba antes de esta versión.
  db.exec(`DROP INDEX proyectos_sin_proyecto; DELETE FROM proyectos; ALTER TABLE proyectos DROP COLUMN sin_proyecto; PRAGMA user_version = ${version - 3};
    INSERT INTO organizaciones (id, nombre, color, compartida, creado_en) VALUES ('o1', 'Mayugo', '#000000', 1, '2026'), ('o2', 'Otra', '#000000', 1, '2026');
    INSERT INTO proyectos (id, nombre, organizacion_id, creado_en) VALUES ('p1', 'Web', 'o1', '2026'), ('p2', 'sin proyecto', 'o2', '2026'), ('p3', 'Sin proyecto', NULL, '2026');
    INSERT INTO pendientes (id, texto, estado, posicion, creado_en, actualizado_en) VALUES ('t1', 'Suelto', 'pendiente', 0, '2026', '2026');`);
  db.close();
  const nueva = openDb(dataDir);
  const filas = nueva.prepare('SELECT organizacion_id AS o, nombre, sin_proyecto AS fijo FROM proyectos ORDER BY o, fijo').all().map((f) => Object.values(f));
  assert.deepEqual(filas, [[null, 'Sin proyecto', 0], ['o1', 'Web', 0], ['o1', 'Sin proyecto', 1], ['o2', 'Sin proyecto', 1]]);
  assert.equal(nueva.prepare("SELECT id FROM proyectos WHERE organizacion_id = 'o2'").get().id, 'p2');
  assert.equal(nueva.prepare('SELECT proyecto_id FROM pendientes').get().proyecto_id, null);
  nueva.close();
});

test('al actualizar se cierra una sola vez la sesión de las apps del MCP, sin perder su registro', async () => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'timermayu-pendientes-test-'));
  const db = openDb(dataDir);
  const { user_version: version } = db.prepare('PRAGMA user_version').get();
  const { id: perfilId } = db.prepare('SELECT id FROM perfiles LIMIT 1').get();
  const sesion = (base) => base.prepare("INSERT INTO oauth_tokens (hash, tipo, cliente_id, perfil_id, vence_en, creado_en) VALUES ('h', 'renovacion', 'usada', ?, '2999', '2026')").run(perfilId);
  db.exec(`INSERT INTO oauth_clientes (id, nombre, redirect_uris, creado_en) VALUES ('usada', 'Claude', '[]', '2020'), ('vieja', 'Otra', '[]', '2020');
    PRAGMA user_version = ${version - 2};`);
  sesion(db);
  db.close();
  const total = (base) => base.prepare('SELECT COUNT(*) AS n FROM oauth_tokens').get().n;
  const nueva = openDb(dataDir);
  assert.equal(total(nueva), 0);
  const fechas = Object.fromEntries(nueva.prepare('SELECT id, creado_en FROM oauth_clientes').all().map((c) => [c.id, c.creado_en]));
  assert.ok(Date.now() - Date.parse(fechas.usada) < 60_000);
  assert.equal(fechas.vieja, '2020');
  // Quien vuelve a entrar sigue dentro en el próximo reinicio.
  sesion(nueva);
  nueva.close();
  const otra = openDb(dataDir);
  assert.equal(total(otra), 1);
  otra.close();
});

test('lo de una organización privada solo lo ve su dueño hasta que la comparte', async (t) => {
  const { base, call, data, entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');

  const { organizacion: personal } = await diego.data('POST', '/organizaciones', { nombre: 'Personal', compartida: false });
  assert.deepEqual([personal.duenio_id, personal.compartida], [diego.perfil.id, false]);
  const { proyecto: casa } = await diego.data('POST', '/proyectos', { nombre: 'Casa', organizacion_id: personal.id });
  const { pendiente: secreto } = await diego.data('POST', '', { texto: 'Pagar luz', proyecto_id: casa.id });
  const { pendiente: publico } = await diego.data('POST', '', { texto: 'Para todos' });
  const imagen = (await (await fetch(`${base}/api/pendientes/${secreto.id}/imagenes`, { method: 'POST', headers: diego.headers, body: PNG })).json()).imagen;

  // Favio y la cuenta del equipo no ven nada de Personal: ni la organización, ni el proyecto, ni el pendiente.
  for (const otro of [favio, { call, data, headers: { Authorization: auth } }]) {
    assert.equal((await otro.data('GET', '/organizaciones')).organizaciones.some((o) => o.id === personal.id), false);
    assert.equal((await otro.data('GET', '/proyectos')).proyectos.some((p) => p.id === casa.id), false);
    assert.deepEqual((await otro.data('GET')).pendientes.map((p) => p.texto), ['Para todos']);
    assert.equal((await otro.call('GET', `/${secreto.id}`)).status, 404);
    assert.equal((await otro.call('PATCH', `/${secreto.id}`, { texto: 'visto' })).status, 404);
    assert.equal((await otro.call('DELETE', `/${secreto.id}`)).status, 404);
    assert.equal((await otro.call('POST', '', { texto: 'colado', proyecto_id: casa.id })).status, 422);
    assert.equal((await otro.call('POST', '/proyectos', { nombre: 'colado', organizacion_id: personal.id })).status, 422);
    assert.equal((await fetch(`${base}${imagen.url}`, { headers: otro.headers })).status, 404);
    assert.equal((await otro.call('PATCH', `/organizaciones/${personal.id}`, { nombre: 'Mía' })).status, 404);
    // Si manda el orden, lo privado no se mueve.
    await otro.call('PUT', '/orden', { items: [{ id: secreto.id, estado: 'hecho' }, { id: publico.id, estado: 'haciendo' }] });
  }
  assert.equal((await diego.data('GET', `/${secreto.id}`)).pendiente.estado, 'pendiente');
  assert.equal((await fetch(`${base}${imagen.url}`, { headers: diego.headers })).status, 200);

  // La cuenta del equipo no crea privadas, y una del equipo no se vuelve privada.
  const { organizacion: delEquipo } = await data('POST', '/organizaciones', { nombre: 'Equipo', compartida: false });
  assert.deepEqual([delEquipo.duenio_id, delEquipo.compartida], [null, true]);
  assert.equal((await diego.call('PATCH', `/organizaciones/${delEquipo.id}`, { compartida: false })).status, 422);

  // Al compartirla la ve Favio, que puede agregar proyectos, pero no renombrarla ni volverla privada.
  assert.equal((await diego.data('PATCH', `/organizaciones/${personal.id}`, { compartida: true })).organizacion.compartida, true);
  assert.deepEqual((await favio.data('GET')).pendientes.map((p) => p.texto).sort(), ['Pagar luz', 'Para todos']);
  assert.equal((await favio.call('POST', '/proyectos', { nombre: 'Jardín', organizacion_id: personal.id })).status, 201);
  assert.equal((await favio.call('PATCH', `/organizaciones/${personal.id}`, { compartida: false })).status, 403);
  assert.equal((await favio.call('DELETE', `/organizaciones/${personal.id}`)).status, 403);

  // Con una privada no se puede quitar el perfil; las compartidas pasan al equipo.
  await diego.call('PATCH', `/organizaciones/${personal.id}`, { compartida: false });
  assert.equal((await diego.call('DELETE', `/perfiles/${diego.perfil.id}`)).status, 409);
  await diego.call('PATCH', `/organizaciones/${personal.id}`, { compartida: true });
  assert.equal((await diego.call('DELETE', `/perfiles/${diego.perfil.id}`)).status, 200);
  assert.equal((await favio.data('GET', '/organizaciones')).organizaciones.find((o) => o.id === personal.id).duenio_id, null);
});

test('cada organización tiene sus involucrados: en una compartida los cambia cualquiera, una privada solo tiene a su dueño', async (t) => {
  const { call, data, entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const junior = await entrarComo('Junior');
  const ids = (...perfiles) => perfiles.map((perfil) => perfil.perfil.id).sort();

  // Sin decirlo, en una compartida están todos y en una privada solo su dueño.
  const { organizacion: mayugo } = await data('POST', '/organizaciones', { nombre: 'Mayugo' });
  assert.deepEqual(mayugo.miembros, ids(diego, favio, junior));
  const { organizacion: personal } = await diego.data('POST', '/organizaciones', { nombre: 'Personal', compartida: false, miembros: [favio.perfil.id] });
  assert.deepEqual(personal.miembros, ids(diego));
  const { organizacion: vendeizi } = await diego.data('POST', '/organizaciones', { nombre: 'Vendeizi', miembros: [diego.perfil.id, junior.perfil.id] });
  assert.deepEqual(vendeizi.miembros, ids(diego, junior));

  // Cualquiera que la ve cambia los involucrados de una compartida, aunque no sea su dueño; renombrarla, no.
  assert.deepEqual((await favio.data('PATCH', `/organizaciones/${vendeizi.id}`, { miembros: [favio.perfil.id, diego.perfil.id] })).organizacion.miembros,
    ids(diego, favio));
  assert.equal((await favio.call('PATCH', `/organizaciones/${vendeizi.id}`, { nombre: 'Mía', miembros: [] })).status, 403);
  assert.deepEqual((await data('PATCH', `/organizaciones/${mayugo.id}`, { miembros: [junior.perfil.id] })).organizacion.miembros, ids(junior));
  assert.equal((await call('PATCH', `/organizaciones/${mayugo.id}`, { miembros: [crypto.randomUUID()] })).status, 422);
  assert.deepEqual((await data('GET', '/organizaciones')).organizaciones.find((o) => o.id === mayugo.id).miembros, ids(junior));

  // En una privada no se agregan; al volverla privada queda solo su dueño, y al compartirla se agregan de nuevo.
  assert.equal((await diego.call('PATCH', `/organizaciones/${personal.id}`, { miembros: ids(diego, favio) })).status, 422);
  assert.equal((await favio.call('PATCH', `/organizaciones/${personal.id}`, { miembros: [] })).status, 404);
  assert.deepEqual((await diego.data('PATCH', `/organizaciones/${vendeizi.id}`, { compartida: false })).organizacion.miembros, ids(diego));
  const compartida = await diego.data('PATCH', `/organizaciones/${vendeizi.id}`, { compartida: true, miembros: ids(diego, junior) });
  assert.deepEqual(compartida.organizacion.miembros, ids(diego, junior));

  // Al quitar un perfil sale de las organizaciones.
  assert.equal((await junior.call('DELETE', `/perfiles/${junior.perfil.id}`)).status, 200);
  assert.deepEqual((await diego.data('GET', '/organizaciones')).organizaciones.find((o) => o.id === vendeizi.id).miembros, ids(diego));
});

test('una organización de solo involucrados la ven sus involucrados y su dueño, no el resto del equipo', async (t) => {
  const { call, data, entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const junior = await entrarComo('Junior');
  const ids = (...perfiles) => perfiles.map((perfil) => perfil.perfil.id).sort();
  const equipo = { call, data };
  const ve = async (quien, id) => (await quien.data('GET', '/organizaciones')).organizaciones.some((o) => o.id === id);

  // La cuenta del equipo no la crea así (dejaría de verla); quien la crea queda entre los involucrados.
  assert.equal((await call('POST', '/organizaciones', { nombre: 'X', solo_involucrados: true })).status, 422);
  const { organizacion: practi } = await diego.data('POST', '/organizaciones', { nombre: 'Practi', solo_involucrados: true, miembros: [favio.perfil.id] });
  assert.deepEqual([practi.compartida, practi.solo_involucrados, practi.miembros], [true, true, ids(diego, favio)]);
  const { proyecto: kimba } = await diego.data('POST', '/proyectos', { nombre: 'Kimba', organizacion_id: practi.id });
  const { pendiente: secreto } = await diego.data('POST', '', { texto: 'Lanzar Kimba', proyecto_id: kimba.id, perfil_id: favio.perfil.id });
  await diego.data('POST', `/${secreto.id}/comentarios`, { texto: '@Junior @Favio miren esto' });

  // Favio la ve; Franklin y la cuenta del equipo no ven nada de ella, ni les llega aviso.
  assert.equal(await ve(favio, practi.id), true);
  assert.equal((await favio.data('GET', `/${secreto.id}`)).pendiente.texto, 'Lanzar Kimba');
  for (const otro of [junior, equipo]) {
    assert.equal(await ve(otro, practi.id), false);
    assert.equal((await otro.data('GET', '/proyectos')).proyectos.some((p) => p.id === kimba.id), false);
    assert.equal((await otro.call('GET', `/${secreto.id}`)).status, 404);
    assert.equal((await otro.call('POST', '/proyectos', { nombre: 'colado', organizacion_id: practi.id })).status, 422);
    assert.equal((await otro.data('GET', '/actividad')).actividad.some((a) => a.pendiente_id === secreto.id), false);
  }
  assert.equal((await favio.data('GET', '/notificaciones')).notificaciones.some((n) => n.actividad.pendiente_id === secreto.id), true);
  assert.equal((await junior.data('GET', '/notificaciones')).notificaciones.some((n) => n.actividad.pendiente_id === secreto.id), false);

  // Un involucrado suma a otro, que desde entonces la ve; al sacarlo deja de verla.
  await favio.data('PATCH', `/organizaciones/${practi.id}`, { miembros: ids(diego, favio, junior) });
  assert.equal(await ve(junior, practi.id), true);
  await diego.data('PATCH', `/organizaciones/${practi.id}`, { miembros: ids(favio) });
  assert.equal(await ve(junior, practi.id), false);
  // Su dueño la sigue viendo aunque no esté entre los involucrados.
  assert.equal(await ve(diego, practi.id), true);

  // Lo borrado guarda en el historial la organización: lo siguen viendo solo quienes la ven.
  await diego.data('DELETE', `/${secreto.id}`);
  const borrado = (quien) => quien.data('GET', '/actividad').then(({ actividad }) => actividad.some((a) => a.texto_pendiente === 'Lanzar Kimba'));
  assert.deepEqual([await borrado(diego), await borrado(favio), await borrado(junior), await borrado(equipo)], [true, true, false, false]);

  // Una del equipo se vuelve de solo involucrados con un perfil, que queda entre ellos; sin involucrados no queda.
  const { organizacion: mayugo } = await data('POST', '/organizaciones', { nombre: 'Mayugo', miembros: [favio.perfil.id] });
  assert.equal((await call('PATCH', `/organizaciones/${mayugo.id}`, { solo_involucrados: true })).status, 422);
  const restringida = (await diego.data('PATCH', `/organizaciones/${mayugo.id}`, { solo_involucrados: true })).organizacion;
  assert.deepEqual([restringida.solo_involucrados, restringida.miembros], [true, ids(diego, favio)]);
  assert.deepEqual([await ve(junior, mayugo.id), await ve(equipo, mayugo.id)], [false, false]);
  assert.equal((await diego.call('PATCH', `/organizaciones/${mayugo.id}`, { miembros: [] })).status, 422);
  // Y al abrirla de nuevo la ve todo el equipo.
  assert.equal((await diego.data('PATCH', `/organizaciones/${mayugo.id}`, { solo_involucrados: false })).organizacion.solo_involucrados, false);
  assert.deepEqual([await ve(junior, mayugo.id), await ve(equipo, mayugo.id)], [true, true]);

  // Quien es el único que ve una de solo involucrados no se puede quitar: nadie más la vería.
  const { organizacion: sola } = await favio.data('POST', '/organizaciones', { nombre: 'Sola', solo_involucrados: true });
  assert.equal((await favio.call('DELETE', `/perfiles/${favio.perfil.id}`)).status, 409);
  await favio.data('PATCH', `/organizaciones/${sola.id}`, { miembros: ids(favio, junior) });
  // (En Practi es el único involucrado, pero también la ve Diego, su dueño.)
  assert.equal((await favio.call('DELETE', `/perfiles/${favio.perfil.id}`)).status, 200);
});

test('buscador: todos los pendientes que uno ve, de una organización, por título, número, descripción y chat', async (t) => {
  const { call, data, entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const buscar = async (quien, q, organizacion) => quien.data('GET',
    `/buscar?q=${encodeURIComponent(q)}${organizacion ? `&organizacion=${organizacion}` : ''}`);
  const titulos = async (...args) => (await buscar(...args)).resultados.map((r) => r.texto);

  const { organizacion: mayugo } = await data('POST', '/organizaciones', { nombre: 'Mayugo' });
  const { organizacion: otra } = await data('POST', '/organizaciones', { nombre: 'Otra' });
  const { proyecto: vendeizi } = await data('POST', '/proyectos', { nombre: 'Vendeizi', organizacion_id: mayugo.id });
  const { proyecto: lejos } = await data('POST', '/proyectos', { nombre: 'Lejos', organizacion_id: otra.id });
  const { pendiente: pagos } = await data('POST', '', { texto: 'Arreglar los pagos', proyecto_id: vendeizi.id });
  const { pendiente: login } = await data('POST', '', { texto: 'Pantalla de login', proyecto_id: vendeizi.id });
  await data('PATCH', `/${login.id}`, {
    descripcion: JSON.stringify([{ type: 'paragraph', content: [{ type: 'text', text: 'Falla la conexión con el banco al pagar' }], children: [] }]),
  });
  const { pendiente: correo } = await data('POST', '', { texto: 'Correo de bienvenida', proyecto_id: vendeizi.id });
  await diego.data('POST', `/${correo.id}/comentarios`, { texto: 'Ojo: el botón de PAGOS no se ve en el celular' });
  await data('PATCH', `/${correo.id}`, { estado: 'hecho' });
  await data('POST', '', { texto: 'Pagos de la otra empresa', proyecto_id: lejos.id });
  await data('POST', '', { texto: 'Pagos sueltos', proyecto_id: null });

  // Sin tildes ni mayúsculas, en todo el pendiente; primero lo que lo dice en el título, y lo hecho también aparece.
  const todos = await buscar(diego, 'pagos');
  assert.equal(todos.total, 4);
  assert.deepEqual(todos.resultados.map((r) => r.texto).slice(-1), ['Correo de bienvenida']);
  const enChat = todos.resultados.find((r) => r.id === correo.id);
  assert.deepEqual([enChat.donde, enChat.estado], ['chat', 'hecho']);
  assert.match(enChat.extracto, /^Diego: .*PAGOS/);
  const enDescripcion = (await buscar(diego, 'conexion banco')).resultados;
  assert.deepEqual(enDescripcion.map((r) => [r.texto, r.donde]), [['Pantalla de login', 'descripcion']]);
  assert.match(enDescripcion[0].extracto, /conexión con el banco/);
  assert.equal((await buscar(diego, 'arreglar pagos')).resultados[0].donde, 'titulo');
  // Todas las palabras: «pagos celular» solo está en el chat del correo.
  assert.deepEqual(await titulos(diego, 'pagos celular'), ['Correo de bienvenida']);
  // Un número se busca entero.
  assert.deepEqual(await titulos(diego, `#${pagos.numero}`), ['Arreglar los pagos']);

  // Solo los de la organización elegida, o los que no tienen ninguna.
  assert.deepEqual((await titulos(diego, 'pagos', mayugo.id)).sort(), ['Arreglar los pagos', 'Correo de bienvenida']);
  assert.deepEqual(await titulos(diego, 'pagos', otra.id), ['Pagos de la otra empresa']);
  assert.deepEqual(await titulos(diego, 'pagos', 'sin'), ['Pagos sueltos']);
  assert.equal((await diego.call('GET', `/buscar?q=pagos&organizacion=${crypto.randomUUID()}`)).status, 422);
  assert.equal((await diego.call('GET', '/buscar?q=pagos&organizacion=cualquiera')).status, 422);
  assert.deepEqual(await buscar(diego, '   '), { resultados: [], total: 0 });

  // Lo de una organización que uno no ve no aparece, ni buscándola por su id.
  const { organizacion: secreta } = await diego.data('POST', '/organizaciones', { nombre: 'Secreta', solo_involucrados: true });
  const { proyecto: oculto } = await diego.data('POST', '/proyectos', { nombre: 'Oculto', organizacion_id: secreta.id });
  await diego.data('POST', '', { texto: 'Pagos secretos', proyecto_id: oculto.id });
  assert.equal((await buscar(diego, 'secretos')).total, 1);
  assert.equal((await buscar(favio, 'secretos')).total, 0);
  assert.equal((await buscar({ data }, 'secretos')).total, 0);
  assert.equal((await favio.call('GET', `/buscar?q=pagos&organizacion=${secreta.id}`)).status, 422);
  assert.equal((await call('GET', '/buscar?q=pagos')).status, 200);
});

test('las altas simultáneas no se pierden y lo nuevo queda arriba', async (t) => {
  const { data } = await startServer(t);
  await Promise.all(Array.from({ length: 20 }, (_, i) => data('POST', '', { texto: `Pendiente ${i}` })));
  await data('POST', '', { texto: 'El último' });
  const { pendientes } = await data('GET');
  assert.equal(pendientes.length, 21);
  assert.equal(pendientes[0].texto, 'El último');
});

test('guarda el orden del tablero y deja al final lo que el tablero no conocía', async (t) => {
  const { call, data } = await startServer(t);
  const a = (await data('POST', '', { texto: 'A' })).pendiente;
  const b = (await data('POST', '', { texto: 'B' })).pendiente;
  const c = (await data('POST', '', { texto: 'C' })).pendiente;
  const response = await call('PUT', '/orden', { items: [
    { id: a.id, estado: 'hecho' },
    { id: c.id, estado: 'pendiente' },
    { id: crypto.randomUUID(), estado: 'haciendo' },
  ] });
  assert.equal(response.status, 200);
  const { pendientes } = await data('GET');
  assert.deepEqual(pendientes.map((p) => [p.texto, p.estado]), [['A', 'hecho'], ['C', 'pendiente'], ['B', 'pendiente']]);
  assert.notEqual(pendientes[0].actualizado_en, a.actualizado_en);
  assert.equal(pendientes[1].actualizado_en, c.actualizado_en);
  assert.equal(b.id, pendientes[2].id);
});

test('acepta el orden de un tablero grande', async (t) => {
  const { call } = await startServer(t);
  const items = Array.from({ length: 5000 }, () => ({ id: crypto.randomUUID(), estado: 'hecho' }));
  assert.equal((await call('PUT', '/orden', { items })).status, 200);
});

test('importa una sola vez los pendientes de la versión con archivo JSON', async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), 'timermayu-pendientes-json-'));
  const now = new Date().toISOString();
  await writeFile(path.join(dataDir, 'pendientes.json'), JSON.stringify([
    { id: crypto.randomUUID(), texto: 'Primero', proyecto: 'kimba', estado: 'haciendo', creado_en: now, actualizado_en: now },
    { id: crypto.randomUUID(), texto: 'Segundo', proyecto: null, estado: 'pendiente', creado_en: now, actualizado_en: now },
  ]));
  const { data } = await startServer(t, { dataDir });
  const { proyectos } = await data('GET', '/proyectos');
  assert.deepEqual(proyectos.map((p) => [p.nombre, p.organizacion_id]), [['kimba', null]]);
  assert.deepEqual((await data('GET')).pendientes.map((p) => [p.texto, p.estado, p.proyecto_id]),
    [['Primero', 'haciendo', proyectos[0].id], ['Segundo', 'pendiente', null]]);
  assert.deepEqual((await data('GET')).pendientes.map((p) => p.numero).sort(), [1, 2]);
  assert.equal(existsSync(path.join(dataDir, 'pendientes.json')), false);
  assert.equal(existsSync(path.join(dataDir, 'pendientes.json.importado')), true);
});

test('quitar-contrasena deja a un perfil sin contraseña para que la vuelva a poner', async (t) => {
  const { dataDir, call, entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const servidor = new URL('../src/server.mjs', import.meta.url).pathname;
  const { stdout } = await promisify(execFile)(process.execPath, ['--disable-warning=ExperimentalWarning', servidor, 'quitar-contrasena', 'Diego'], {
    env: { ...process.env, DATA_DIR: dataDir },
  });
  assert.match(stdout, /Se quitó la contraseña de Diego/);
  assert.equal((await call('GET', '/yo', undefined, diego.headers)).status, 401);
  assert.equal((await call('PUT', `/perfiles/${diego.perfil.id}/contrasena`, { contrasena: 'otra-clave-1' })).status, 200);
});

test('reconoce las imágenes por su contenido y no por el nombre', () => {
  assert.equal(tipoDeImagen(PNG), 'image/png');
  assert.equal(tipoDeImagen(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0])), 'image/jpeg');
  assert.equal(tipoDeImagen(Buffer.from('GIF89a......')), 'image/gif');
  assert.equal(tipoDeImagen(Buffer.from('RIFF\0\0\0\0WEBPVP8 ')), 'image/webp');
  assert.equal(tipoDeImagen(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"></svg>')), null);
  assert.equal(tipoDeImagen(Buffer.alloc(0)), null);
});

test('resume la descripción en texto plano y cuenta sus imágenes', () => {
  const bloques = [
    { type: 'heading', content: [{ type: 'text', text: 'Pasos' }], children: [] },
    { type: 'paragraph', content: [{ type: 'text', text: 'Revisar ' }, { type: 'link', href: 'https://x', content: [{ type: 'text', text: 'el log' }] }],
      children: [{ type: 'image', props: { url: '/api/pendientes/imagenes/abc' }, children: [] }] },
    { type: 'image', props: { url: '' }, children: [] },
    { type: 'table', content: { type: 'tableContent', rows: [{ cells: [[{ type: 'text', text: 'celda' }]] }] }, children: [] },
  ];
  assert.deepEqual(resumirDescripcion(bloques), { resumen: 'Pasos Revisar el log celda', num_imagenes: 1 });
  assert.deepEqual(resumirDescripcion([{ type: 'paragraph', content: [], children: [] }]), { resumen: null, num_imagenes: 0 });
});

test('guarda la descripción, la devuelve en el detalle y deja un resumen en la lista', async (t) => {
  const { call, data } = await startServer(t);
  const { pendiente } = await data('POST', '', { texto: 'Con descripción' });
  const descripcion = JSON.stringify([{ type: 'paragraph', content: [{ type: 'text', text: 'Hay que revisar el túnel' }], children: [] }]);
  const saved = await data('PATCH', `/${pendiente.id}`, { descripcion });
  assert.equal(saved.pendiente.resumen, 'Hay que revisar el túnel');
  assert.equal((await data('GET', `/${pendiente.id}`)).pendiente.descripcion, descripcion);
  const enLista = (await data('GET')).pendientes[0];
  assert.equal(enLista.resumen, 'Hay que revisar el túnel');
  assert.equal('descripcion' in enLista, false);
  assert.equal((await call('PATCH', `/${pendiente.id}`, { descripcion: '{"no":"es lista"}' })).status, 422);
  assert.equal((await call('PATCH', `/${pendiente.id}`, { descripcion: 'x'.repeat(450 * 1024) })).status, 422);
  assert.equal((await call('GET', `/${crypto.randomUUID()}`)).status, 404);
});

test('sube imágenes, las sirve con contraseña y rechaza lo que no es imagen', async (t) => {
  const { base, data } = await startServer(t);
  const { pendiente } = await data('POST', '', { texto: 'Con captura' });
  const subir = (cuerpo, id = pendiente.id) => fetch(`${base}/api/pendientes/${id}/imagenes`, {
    method: 'POST', headers: { Authorization: auth, 'Content-Type': 'image/png' }, body: cuerpo,
  });

  const subida = await subir(PNG);
  assert.equal(subida.status, 201);
  const { imagen } = await subida.json();
  assert.match(imagen.url, /^\/api\/pendientes\/imagenes\/[0-9a-f-]{36}$/);

  const servida = await fetch(`${base}${imagen.url}`, { headers: { Authorization: auth } });
  assert.equal(servida.status, 200);
  assert.equal(servida.headers.get('content-type'), 'image/png');
  assert.equal(servida.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(Buffer.from(await servida.arrayBuffer()), PNG);
  assert.equal((await fetch(`${base}${imagen.url}`)).status, 401);

  assert.equal((await subir(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>'))).status, 415);
  assert.equal((await subir(PNG, crypto.randomUUID())).status, 404);
  assert.equal((await subir(Buffer.alloc(10 * 1024 * 1024 + 1))).status, 413);
});

test('trae la imagen de otra página para pegarla: solo de internet y solo si es una imagen', async (t) => {
  // Una página "de afuera", en la propia máquina.
  const sitio = http.createServer((req, res) => {
    const responder = (status, tipo, cuerpo, extra = {}) => {
      res.writeHead(status, { ...(tipo && { 'Content-Type': tipo }), ...extra });
      res.end(cuerpo);
    };
    if (req.url === '/foto.png') return responder(200, 'image/png', PNG);
    if (req.url === '/vuelta') return responder(302, null, '', { Location: '/foto.png' });
    if (req.url === '/pagina') return responder(200, 'text/html', '<html></html>');
    if (req.url === '/dibujo.svg') return responder(200, 'image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg"/>');
    if (req.url === '/enorme.png') return responder(200, 'image/png', Buffer.concat([PNG, Buffer.alloc(15 * 1024 * 1024)]));
    return responder(404, null, '');
  });
  await new Promise((resolve) => sitio.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => sitio.close(resolve)));
  const { port } = sitio.address();
  const origen = `http://127.0.0.1:${port}`;
  const traer = (call, url) => call('POST', '/imagenes/traer', { url });

  // Nada de la propia máquina ni de las redes internas (por dirección o por nombre), ni lo que no es http(s).
  const { base, call } = await startServer(t);
  for (const url of [`${origen}/foto.png`, `http://localhost:${port}/foto.png`, 'http://10.0.0.1/x.png', 'http://192.168.1.10/x.png',
    'http://[::1]/x.png', 'http://[::ffff:127.0.0.1]/x.png', 'http://169.254.169.254/latest/meta-data', 'http://100.100.100.100/x.png',
    'file:///etc/passwd', 'data:image/png;base64,iVBORw0KGgo=', 'ftp://ejemplo.com/x.png', 'http://usuario:clave@ejemplo.com/x.png', 'no es una url']) {
    assert.equal((await traer(call, url)).status, 422, url);
  }
  assert.equal((await call('POST', '/imagenes/traer', { url: 3 })).status, 422);
  assert.equal((await fetch(`${base}/api/pendientes/imagenes/traer`, { method: 'POST', body: JSON.stringify({ url: `${origen}/foto.png` }) })).status, 401);

  // Las pruebas sí pueden pedir a la propia máquina: llega la imagen (también tras una redirección), y nada más.
  const local = await startServer(t, { imagenesDeRedesInternas: true });
  const foto = await traer(local.call, `${origen}/foto.png`);
  assert.equal(foto.status, 200);
  assert.equal(foto.headers.get('content-type'), 'image/png');
  assert.equal(foto.headers.get('x-content-type-options'), 'nosniff');
  assert.deepEqual(Buffer.from(await foto.arrayBuffer()), PNG);
  const diego = await local.entrarComo('Diego');
  const redirigida = await traer(diego.call, `${origen}/vuelta`);
  assert.equal(redirigida.status, 200);
  assert.deepEqual(Buffer.from(await redirigida.arrayBuffer()), PNG);
  assert.equal((await traer(local.call, `${origen}/pagina`)).status, 415);
  assert.equal((await traer(local.call, `${origen}/dibujo.svg`)).status, 415);
  assert.equal((await traer(local.call, `${origen}/no-esta.png`)).status, 422);
  assert.equal((await traer(local.call, `${origen}/enorme.png`)).status, 413);
});

test('borra las imágenes que salen de la descripción, salvo si otra tarjeta las usa', async (t) => {
  const { base, dataDir, data } = await startServer(t, { graciaImagenesMs: 0 });
  const subir = async (id, contenido) => (await (await fetch(`${base}/api/pendientes/${id}/imagenes`, {
    method: 'POST', headers: { Authorization: auth }, body: contenido,
  })).json()).imagen;
  const conImagenes = (...urls) => JSON.stringify(urls.map((url) => ({ type: 'image', props: { url }, children: [] })));
  // Cada una con su contenido, para seguir su archivo en el disco.
  const png = (n) => Buffer.concat([PNG, Buffer.alloc(n)]);
  const enDisco = (contenido) => existsSync(path.join(dataDir, 'blobs', sha(contenido)));

  const a = (await data('POST', '', { texto: 'A' })).pendiente;
  const b = (await data('POST', '', { texto: 'B' })).pendiente;
  const queda = await subir(a.id, png(1));
  const sale = await subir(a.id, png(2));
  const copiada = await subir(a.id, png(3));
  await data('PATCH', `/${b.id}`, { descripcion: conImagenes(copiada.url) });

  const saved = await data('PATCH', `/${a.id}`, { descripcion: conImagenes(queda.url) });
  assert.equal(saved.pendiente.num_imagenes, 1);
  assert.equal(enDisco(png(1)), true);
  assert.equal(enDisco(png(2)), false);
  assert.equal(enDisco(png(3)), true);
  assert.equal((await fetch(`${base}${sale.url}`, { headers: { Authorization: auth } })).status, 404);

  await data('DELETE', `/${a.id}`);
  assert.equal(enDisco(png(1)), false);
});

test('el historial anota quién cambió qué; avisa a quien recibe el pendiente y a quien lo creó si otro lo cambia', async (t) => {
  const { data, entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const junior = await entrarComo('Junior');
  const { organizacion } = await diego.data('POST', '/organizaciones', { nombre: 'Mayugo' });
  const { proyecto } = await diego.data('POST', '/proyectos', { nombre: 'Vendeizi', organizacion_id: organizacion.id });

  const { pendiente } = await diego.data('POST', '', { texto: 'Facturación', perfil_id: favio.perfil.id, proyecto_id: proyecto.id });
  assert.equal(pendiente.creado_por, diego.perfil.id);
  assert.equal(pendiente.num_comentarios, 0);
  const avisos = async (quien) => quien.data('GET', '/notificaciones');
  assert.equal((await avisos(diego)).no_leidas, 0);
  let deFavio = await avisos(favio);
  assert.equal(deFavio.no_leidas, 1);
  assert.deepEqual([deFavio.notificaciones[0].actividad.tipo, deFavio.notificaciones[0].actividad.autor], ['creado', 'Diego']);
  assert.deepEqual(deFavio.notificaciones[0].actividad.datos, { estado: 'pendiente', asignado: 'Favio', asignado_id: favio.perfil.id, proyecto: 'Mayugo › Vendeizi' });

  // Favio lo empieza: le avisa a Diego (quien lo creó), no a sí mismo.
  await favio.data('PATCH', `/${pendiente.id}`, { estado: 'haciendo' });
  assert.equal((await avisos(diego)).notificaciones[0].actividad.tipo, 'estado');
  assert.equal((await avisos(favio)).no_leidas, 1);
  // Diego se lo pasa a Junior y lo renombra: solo Junior (lo recibe) tiene aviso; a Favio ya no le toca, y el
  // cambio de título lo hizo quien lo creó.
  await diego.data('PATCH', `/${pendiente.id}`, { perfil_id: junior.perfil.id, texto: 'Facturación electrónica' });
  deFavio = await avisos(favio);
  assert.deepEqual(deFavio.notificaciones.map((n) => n.actividad.tipo), ['creado']);
  const deJunior = await avisos(junior);
  assert.deepEqual(deJunior.notificaciones.map((n) => n.actividad.tipo), ['asignado']);
  assert.deepEqual(deJunior.notificaciones[0].actividad.datos, { de: 'Favio', a: 'Junior', a_id: junior.perfil.id });
  // Lo que cambia otro en lo que Diego creó (tipo, etiquetas) le avisa a Diego; a Junior, que lo tiene, no.
  const { etiqueta } = await junior.data('POST', '/etiquetas', { nombre: 'Sprint 3' });
  await junior.data('PATCH', `/${pendiente.id}`, { tipo: 'feat', etiquetas: [etiqueta.id] });
  assert.deepEqual((await avisos(diego)).notificaciones.slice(0, 2).map((n) => n.actividad.tipo).sort(), ['etiquetas', 'tipo']);
  await junior.data('PATCH', `/${pendiente.id}`, { tipo: null, etiquetas: [] });

  // La descripción que se guarda sola cuenta una vez por racha; guardar lo mismo no anota nada.
  const descripcion = JSON.stringify([{ type: 'paragraph', content: [{ type: 'text', text: 'a' }], children: [] }]);
  await junior.data('PATCH', `/${pendiente.id}`, { descripcion });
  await junior.data('PATCH', `/${pendiente.id}`, { descripcion: descripcion.replace('"a"', '"ab"') });
  await diego.data('PATCH', `/${pendiente.id}`, { descripcion: descripcion.replace('"a"', '"ab"') });
  const { actividad } = await diego.data('GET', `/${pendiente.id}/actividad`);
  assert.deepEqual(actividad.map((a) => `${a.autor}:${a.tipo}`).filter((a) => !/:(tipo|etiquetas)$/.test(a)),
    ['Junior:descripcion', 'Diego:asignado', 'Diego:texto', 'Favio:estado', 'Diego:creado']);
  assert.equal((await avisos(diego)).notificaciones[0].actividad.tipo, 'descripcion');
  assert.deepEqual(actividad.find((a) => a.tipo === 'texto').datos, { de: 'Facturación', a: 'Facturación electrónica' });

  // Arrastrar a Hecho también queda; el tablero general ve todo, el más nuevo primero.
  await junior.call('PUT', '/orden', { items: [{ id: pendiente.id, estado: 'hecho' }] });
  const general = (await data('GET', '/actividad')).actividad;
  assert.deepEqual([general[0].tipo, general[0].datos, general[0].autor], ['estado', { de: 'haciendo', a: 'hecho' }, 'Junior']);
  assert.equal((await data('GET', `/actividad?antes=${encodeURIComponent(general[0].creado_en)}&limite=2`)).actividad.length, 2);
  assert.equal((await data('GET', '/actividad?antes=ayer')).error, 'antes_invalido');

  // Leer avisos: unos o todos. La cuenta del equipo no tiene.
  const ids = (await avisos(favio)).notificaciones.map((n) => n.id);
  assert.equal((await favio.data('POST', '/notificaciones/leidas', { ids: [ids[0]] })).no_leidas, (await avisos(favio)).no_leidas);
  assert.equal((await avisos(favio)).notificaciones.find((n) => n.id === ids[0]).leida, true);
  assert.equal((await favio.data('POST', '/notificaciones/leidas', {})).no_leidas, 0);
  assert.deepEqual(await data('GET', '/notificaciones'), { notificaciones: [], no_leidas: 0, sin_leer: [] });

  // Al borrarlo queda en el historial con su título. Lo borró quien lo creó: nadie recibe aviso.
  await diego.data('DELETE', `/${pendiente.id}`);
  assert.deepEqual([(await data('GET', '/actividad')).actividad[0].tipo, (await data('GET', '/actividad')).actividad[0].texto_pendiente],
    ['borrado', 'Facturación electrónica']);
  assert.ok(!(await avisos(junior)).notificaciones.some((n) => n.actividad.tipo === 'borrado'));
  // Si lo borra otro, se le avisa a quien lo creó.
  const { pendiente: otro } = await diego.data('POST', '', { texto: 'Otro de Diego' });
  await junior.data('DELETE', `/${otro.id}`);
  assert.equal((await avisos(diego)).notificaciones[0].actividad.tipo, 'borrado');
});

test('cada tarjeta sabe sus avisos sin leer (las menciones aparte) y al abrirla se leen', async (t) => {
  const { entrarComo, data } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const junior = await entrarComo('Junior');
  const { pendiente: asignado } = await diego.data('POST', '', { texto: 'Solo asignado', perfil_id: favio.perfil.id });
  const { pendiente: charlado } = await diego.data('POST', '', { texto: 'Con mención' });
  const sinLeer = async (quien) => (await quien.data('GET', '/notificaciones')).sin_leer;

  // Asignarle algo es un aviso; mencionarlo en el chat o responderle un mensaje, una mención.
  await junior.data('POST', `/${charlado.id}/comentarios`, { texto: '@Favio mira esto' });
  const { comentario } = await favio.data('POST', `/${charlado.id}/comentarios`, { texto: 'Ya lo veo' });
  await diego.data('POST', `/${charlado.id}/comentarios`, { texto: 'Gracias', respuesta_a: comentario.id });
  assert.deepEqual(await sinLeer(favio), [
    { pendiente_id: charlado.id, avisos: 2, menciones: 2 },
    { pendiente_id: asignado.id, avisos: 1, menciones: 0 },
  ]);
  // A Diego, que lo creó, los mensajes que no lo mencionan no le avisan.
  assert.deepEqual(await sinLeer(diego), []);

  // Abrir la tarjeta lee sus avisos; los de las demás siguen.
  assert.equal((await favio.data('POST', '/notificaciones/leidas', { pendiente_id: charlado.id })).no_leidas, 1);
  assert.deepEqual(await sinLeer(favio), [{ pendiente_id: asignado.id, avisos: 1, menciones: 0 }]);
  // Solo los propios: que Junior "abra" la de Favio no le lee nada a Favio.
  await junior.data('POST', '/notificaciones/leidas', { pendiente_id: asignado.id });
  assert.equal((await sinLeer(favio)).length, 1);
  assert.equal((await favio.data('POST', '/notificaciones/leidas', { pendiente_id: 42 })).error, 'pendiente_invalido');
  assert.deepEqual(await data('GET', '/notificaciones'), { notificaciones: [], no_leidas: 0, sin_leer: [] });
});

test('chat por pendiente: avisa a los @mencionados y a quienes ya están en la conversación; cada quien borra solo lo suyo', async (t) => {
  const { call, entrarComo, data } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const junior = await entrarComo('Junior');
  const { pendiente } = await diego.data('POST', '', { texto: 'Revisar túnel', perfil_id: favio.perfil.id });

  // Un mensaje sin mención no avisa a nadie, ni a quien creó el pendiente ni a quien lo tiene.
  await junior.call('POST', `/${pendiente.id}/comentarios`, { texto: 'Hola' });
  assert.equal((await diego.data('GET', '/notificaciones')).no_leidas, 0);
  assert.equal((await favio.data('GET', '/notificaciones')).notificaciones.length, 1);
  await junior.data('DELETE', `/comentarios/${(await diego.data('GET', `/${pendiente.id}/comentarios`)).comentarios[0].id}`);

  const primero = await favio.call('POST', `/${pendiente.id}/comentarios`, { texto: '  @Diego ya lo vi, falta el certificado  ' });
  assert.equal(primero.status, 201);
  const { comentario } = await primero.json();
  assert.deepEqual([comentario.autor, comentario.texto, comentario.perfil_id], ['Favio', '@Diego ya lo vi, falta el certificado', favio.perfil.id]);
  assert.equal((await diego.data('GET', '/notificaciones')).notificaciones[0].actividad.tipo, 'comentario');
  assert.equal((await junior.data('GET', '/notificaciones')).no_leidas, 0);

  // Una palabra que solo empieza con el nombre no es una mención. Favio ya escribió en el chat: está en la conversación y
  // le llega aunque no lo etiqueten.
  await diego.call('POST', `/${pendiente.id}/comentarios`, { texto: 'Esto es para los @juniors del equipo' });
  assert.equal((await junior.data('GET', '/notificaciones')).no_leidas, 0);
  const deFavio = (await favio.data('GET', '/notificaciones')).notificaciones;
  assert.deepEqual([deFavio.length, deFavio[0].actividad.datos.extracto, deFavio[0].actividad.datos.menciones], [2, 'Esto es para los @juniors del equipo', undefined]);

  await diego.call('POST', `/${pendiente.id}/comentarios`, { texto: '@junior ¿lo puedes revisar?, @Favio.' });
  const deJunior = await junior.data('GET', '/notificaciones');
  assert.equal(deJunior.no_leidas, 1);
  assert.deepEqual(deJunior.notificaciones[0].actividad.datos.extracto, '@junior ¿lo puedes revisar?, @Favio.');
  assert.deepEqual(deJunior.notificaciones[0].actividad.datos.menciones.sort(), [favio.perfil.id, junior.perfil.id].sort());
  assert.equal((await favio.data('GET', '/notificaciones')).notificaciones[0].actividad.autor, 'Diego');
  // A Junior lo mencionaron: desde ahora también le llega lo que se escriba.
  await data('POST', `/${pendiente.id}/comentarios`, { texto: 'Desde la cuenta del equipo' });
  assert.equal((await junior.data('GET', '/notificaciones')).notificaciones[0].actividad.datos.extracto, 'Desde la cuenta del equipo');

  const { comentarios } = await diego.data('GET', `/${pendiente.id}/comentarios`);
  assert.deepEqual(comentarios.map((c) => c.autor), ['Favio', 'Diego', 'Diego', 'Equipo']);
  assert.equal((await diego.data('GET')).pendientes[0].num_comentarios, 4);
  assert.equal((await call('POST', `/${pendiente.id}/comentarios`, { texto: ' ' })).status, 422);
  assert.equal((await call('POST', `/${crypto.randomUUID()}/comentarios`, { texto: 'nada' })).status, 404);

  assert.equal((await diego.call('DELETE', `/comentarios/${comentario.id}`)).status, 403);
  assert.equal((await call('DELETE', `/comentarios/${comentario.id}`)).status, 403);
  assert.equal((await favio.call('DELETE', `/comentarios/${comentario.id}`)).status, 200);
  assert.equal((await call('DELETE', `/comentarios/${comentarios[3].id}`)).status, 200);
  assert.deepEqual((await diego.data('GET', `/${pendiente.id}/comentarios`)).comentarios.map((c) => c.autor), ['Diego', 'Diego']);
  // Con el mensaje se fue su aviso.
  assert.equal((await diego.data('GET', '/notificaciones')).notificaciones.some((n) => n.actividad.tipo === 'comentario'), false);

  // Al borrar el pendiente se van sus mensajes.
  await diego.call('DELETE', `/${pendiente.id}`);
  assert.equal((await diego.call('GET', `/${pendiente.id}/comentarios`)).status, 404);
});

test('responder a un mensaje: queda enlazado, avisa "te respondió" y sobrevive al borrado del original', async (t) => {
  const { entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const junior = await entrarComo('Junior');
  const { pendiente } = await diego.data('POST', '', { texto: 'Login con Google' });
  const { pendiente: otro } = await diego.data('POST', '', { texto: 'Otro' });

  const { comentario: pregunta } = await junior.data('POST', `/${pendiente.id}/comentarios`, { texto: '¿Uso el SDK nuevo?' });
  assert.equal(pregunta.respuesta_a, null);
  const respuesta = await diego.call('POST', `/${pendiente.id}/comentarios`, { texto: 'Sí, el nuevo', respuesta_a: pregunta.id });
  assert.equal(respuesta.status, 201);
  const { comentario } = await respuesta.json();
  assert.equal(comentario.respuesta_a, pregunta.id);
  const aviso = (await junior.data('GET', '/notificaciones')).notificaciones[0];
  assert.deepEqual([aviso.actividad.autor, aviso.actividad.datos.respondido_id], ['Diego', junior.perfil.id]);

  // Solo se responde a un mensaje del mismo pendiente.
  assert.equal((await diego.call('POST', `/${otro.id}/comentarios`, { texto: 'x', respuesta_a: pregunta.id })).status, 422);
  assert.equal((await diego.call('POST', `/${pendiente.id}/comentarios`, { texto: 'x', respuesta_a: crypto.randomUUID() })).status, 422);

  // Si el original se borra, la respuesta queda y sigue apuntándolo.
  assert.equal((await junior.call('DELETE', `/comentarios/${pregunta.id}`)).status, 200);
  const { comentarios } = await diego.data('GET', `/${pendiente.id}/comentarios`);
  assert.deepEqual(comentarios.map((c) => [c.texto, c.respuesta_a]), [['Sí, el nuevo', pregunta.id]]);
});

test('el historial, el chat y los avisos de lo privado solo los ve su dueño, también después de borrarlo', async (t) => {
  const { data, entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const { organizacion } = await diego.data('POST', '/organizaciones', { nombre: 'Personal', compartida: false });
  const { proyecto } = await diego.data('POST', '/proyectos', { nombre: 'Casa', organizacion_id: organizacion.id });
  // Asignado a Favio, pero Favio no lo ve: no se le avisa.
  const { pendiente } = await diego.data('POST', '', { texto: 'Pagar luz', proyecto_id: proyecto.id, perfil_id: favio.perfil.id });
  await diego.data('POST', `/${pendiente.id}/comentarios`, { texto: '@Favio mira' });
  assert.equal((await favio.data('GET', '/notificaciones')).no_leidas, 0);
  for (const otro of [favio, { data }]) {
    assert.equal((await otro.data('GET', '/actividad')).actividad.length, 0);
  }
  assert.equal((await favio.call('GET', `/${pendiente.id}/actividad`)).status, 404);
  assert.equal((await favio.call('GET', `/${pendiente.id}/comentarios`)).status, 404);
  assert.equal((await favio.call('POST', `/${pendiente.id}/comentarios`, { texto: 'colado' })).status, 404);
  assert.equal((await diego.data('GET', '/actividad')).actividad.length, 2);

  await diego.data('DELETE', `/${pendiente.id}`);
  assert.equal((await favio.data('GET', '/actividad')).actividad.length, 0);
  assert.equal((await data('GET', '/actividad')).actividad.length, 0);
  assert.deepEqual((await diego.data('GET', '/actividad')).actividad.map((a) => a.tipo), ['borrado', 'comentario', 'creado']);
});

test('archivos: se adjuntan al pendiente o a un mensaje, se sirven con contraseña y se van con lo suyo', async (t) => {
  const { dataDir, base, entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const { pendiente } = await favio.data('POST', '', { texto: 'Contrato', perfil_id: favio.perfil.id });
  const subir = (quien, contenido, nombre, para = '') => fetch(`${base}/api/pendientes/${pendiente.id}/archivos${para}`, {
    method: 'POST',
    headers: { ...quien.headers, 'X-Nombre-Archivo': encodeURIComponent(nombre) },
    body: contenido,
  });
  const bajar = (id, quien = diego) => fetch(`${base}/api/pendientes/archivos/${id}`, { headers: quien.headers });
  const enDisco = (contenido) => existsSync(path.join(dataDir, 'blobs', sha(contenido)));
  const PDF = Buffer.from('%PDF-1.4\n%prueba\n');
  const HTML = Buffer.from('<script>alert(1)</script>');

  // Adjunto al pendiente: queda en el historial y avisa a quien lo creó.
  const subido = await subir(diego, PDF, '../Contrato firmado.pdf');
  assert.equal(subido.status, 201);
  const { archivo: contrato } = await subido.json();
  assert.deepEqual([contrato.nombre, contrato.tipo, contrato.tamano, contrato.autor, contrato.comentario_id],
    ['Contrato firmado.pdf', 'application/pdf', PDF.length, 'Diego', null]);
  assert.equal(enDisco(PDF), true);
  assert.deepEqual((await favio.data('GET', '/notificaciones')).notificaciones[0].actividad.datos, { archivo_id: contrato.id, nombre: 'Contrato firmado.pdf' });
  const pdf = await bajar(contrato.id, favio);
  assert.equal(pdf.headers.get('content-type'), 'application/pdf');
  assert.equal(pdf.headers.get('content-disposition'), "inline; filename*=UTF-8''Contrato%20firmado.pdf");
  assert.deepEqual(Buffer.from(await pdf.arrayBuffer()), PDF);
  assert.equal((await fetch(`${base}/api/pendientes/archivos/${contrato.id}`)).status, 401);

  // Lo que no es imagen ni PDF solo se descarga, aunque diga ser una página.
  const { archivo: pagina } = await (await subir(diego, HTML, 'pagina.html')).json();
  const html = await bajar(pagina.id);
  assert.deepEqual([html.headers.get('content-type'), html.headers.get('content-disposition').split(';')[0]], ['application/octet-stream', 'attachment']);
  assert.equal((await subir(diego, Buffer.alloc(0), 'vacio.txt')).status, 422);
  assert.equal((await subir(diego, Buffer.alloc(10 * 1024 * 1024 + 1), 'enorme.bin')).status, 413);

  // Para el chat queda como borrador hasta que se envía el mensaje, y solo lo usa quien lo subió.
  const { archivo: plano } = await (await subir(favio, PDF, 'plano.pdf', '?para=chat')).json();
  assert.deepEqual((await diego.data('GET', `/${pendiente.id}/archivos`)).archivos.map((a) => a.nombre), ['Contrato firmado.pdf', 'pagina.html']);
  assert.equal((await diego.call('POST', `/${pendiente.id}/comentarios`, { archivos: [plano.id] })).status, 422);
  const { comentario } = await favio.data('POST', `/${pendiente.id}/comentarios`, { archivos: [plano.id] });
  assert.deepEqual([comentario.texto, comentario.archivos.map((a) => a.nombre)], ['', ['plano.pdf']]);
  assert.equal((await favio.call('POST', `/${pendiente.id}/comentarios`, { archivos: [plano.id] })).status, 422);
  assert.deepEqual((await diego.data('GET', `/${pendiente.id}/comentarios`)).comentarios[0].archivos.map((a) => a.id), [plano.id]);
  assert.deepEqual((await diego.data('GET', `/${pendiente.id}/actividad`)).actividad[0].datos.adjuntos, ['plano.pdf']);
  assert.equal((await diego.data('GET')).pendientes[0].num_archivos, 3);

  // Cada quien quita lo suyo; lo de un mensaje se va con el mensaje, y todo se va con el pendiente.
  assert.equal((await favio.call('DELETE', `/archivos/${contrato.id}`)).status, 403);
  assert.equal((await favio.call('DELETE', `/archivos/${plano.id}`)).status, 409);
  assert.equal((await diego.call('DELETE', `/archivos/${contrato.id}`)).status, 200);
  // plano.pdf tiene el mismo contenido: el archivo sigue en el disco hasta que se va el último que lo usa.
  assert.equal(enDisco(PDF), true);
  assert.equal((await diego.data('GET', '/actividad')).actividad.some((a) => a.datos?.archivo_id === contrato.id), false);
  assert.equal((await favio.call('DELETE', `/comentarios/${comentario.id}`)).status, 200);
  assert.deepEqual([(await bajar(plano.id)).status, enDisco(PDF)], [404, false]);
  await diego.call('DELETE', `/${pendiente.id}`);
  assert.deepEqual([(await bajar(pagina.id)).status, enDisco(HTML)], [404, false]);
});

test('archivos grandes: llegan por partes, se reproducen por rangos y con un enlace firmado', async (t) => {
  const { dataDir, base, entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const { pendiente } = await favio.data('POST', '', { texto: 'Demo del login', perfil_id: favio.perfil.id });
  // Un MP4 de mentira: la caja ftyp al principio y bytes que se distinguen.
  const VIDEO = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(12), Buffer.from(Array.from({ length: 40 }, (_, i) => i))]);
  const empezar = (quien, parte, tamano = VIDEO.length) => fetch(`${base}/api/pendientes/${pendiente.id}/archivos`, {
    method: 'POST', headers: { ...quien.headers, 'X-Nombre-Archivo': encodeURIComponent('demo.mp4'), 'X-Tamano': String(tamano) }, body: parte,
  });
  const seguir = (quien, id, desde, parte) => fetch(`${base}/api/pendientes/archivos/${id}/partes?desde=${desde}`, {
    method: 'POST', headers: quien.headers, body: parte,
  });
  const parcial = (id) => path.join(dataDir, 'subidas', `${id}.parcial`);

  const primera = await empezar(diego, VIDEO.subarray(0, 30));
  assert.equal(primera.status, 201);
  const { archivo } = await primera.json();
  assert.deepEqual([archivo.tipo, archivo.tamano, archivo.subido], ['video/mp4', VIDEO.length, 30]);
  // Mientras se sube no se lista, no se cuenta y no se puede abrir.
  assert.deepEqual((await diego.data('GET', `/${pendiente.id}/archivos`)).archivos, []);
  assert.equal((await diego.data('GET')).pendientes[0].num_archivos, 0);
  assert.equal((await fetch(`${base}/api/pendientes/archivos/${archivo.id}`, { headers: diego.headers })).status, 404);
  assert.equal((await seguir(diego, archivo.id, 10, VIDEO.subarray(10))).status, 409);
  assert.equal((await seguir(favio, archivo.id, 30, VIDEO.subarray(30))).status, 403);
  assert.equal((await seguir(diego, archivo.id, 30, Buffer.concat([VIDEO.subarray(30), Buffer.from('de más')]))).status, 422);
  assert.equal((await empezar(diego, VIDEO.subarray(0, 10), 501 * 1024 * 1024)).status, 413);

  const ultima = await seguir(diego, archivo.id, 30, VIDEO.subarray(30));
  assert.equal(ultima.status, 200);
  assert.equal((await ultima.json()).archivo.subido, null);
  assert.equal(existsSync(parcial(archivo.id)), false);
  assert.equal(existsSync(path.join(dataDir, 'blobs', sha(VIDEO))), true);
  const [enLista] = (await diego.data('GET', `/${pendiente.id}/archivos`)).archivos;
  assert.deepEqual([enLista.id, enLista.tipo, enLista.subido, enLista.tambien_en], [archivo.id, 'video/mp4', null, []]);
  assert.deepEqual([(await diego.data('GET')).pendientes[0].num_archivos, (await diego.data('GET')).pendientes[0].num_videos], [1, 1]);
  // Al completarse queda en el historial y le avisa a quien creó el pendiente.
  assert.deepEqual((await favio.data('GET', '/notificaciones')).notificaciones[0].actividad.datos, { archivo_id: archivo.id, nombre: 'demo.mp4' });

  // Entero, o el rango que pida el navegador.
  const entero = await fetch(`${base}/api/pendientes/archivos/${archivo.id}`, { headers: favio.headers });
  assert.deepEqual([entero.status, entero.headers.get('accept-ranges'), Buffer.from(await entero.arrayBuffer()).equals(VIDEO)], [200, 'bytes', true]);
  const pedazo = await fetch(`${base}/api/pendientes/archivos/${archivo.id}`, { headers: { ...favio.headers, Range: 'bytes=24-33' } });
  assert.equal(pedazo.status, 206);
  assert.equal(pedazo.headers.get('content-range'), `bytes 24-33/${VIDEO.length}`);
  assert.ok(Buffer.from(await pedazo.arrayBuffer()).equals(VIDEO.subarray(24, 34)));
  const cola = await fetch(`${base}/api/pendientes/archivos/${archivo.id}`, { headers: { ...favio.headers, Range: 'bytes=-5' } });
  assert.ok(Buffer.from(await cola.arrayBuffer()).equals(VIDEO.subarray(-5)));
  assert.equal((await fetch(`${base}/api/pendientes/archivos/${archivo.id}`, { headers: { ...favio.headers, Range: 'bytes=999-' } })).status, 416);

  // El enlace firmado sirve sin contraseña (también por rangos), solo para ese archivo, y no se puede adulterar.
  const { url } = await favio.data('GET', `/archivos/${archivo.id}/enlace`);
  assert.match(url, /^\/api\/pendientes\/archivos\/[0-9a-f-]{36}\?t=[\w-]+\.[\w-]+$/);
  const firmado = await fetch(`${base}${url}`, { headers: { Range: 'bytes=0-9' } });
  assert.deepEqual([firmado.status, firmado.headers.get('content-type')], [206, 'video/mp4']);
  assert.equal((await fetch(`${base}${url}&descargar=1`)).headers.get('content-disposition'), "attachment; filename*=UTF-8''demo.mp4");
  assert.equal((await fetch(`${base}${url.replace(/.$/, (c) => (c === 'A' ? 'B' : 'A'))}`)).status, 404);
  const otro = (await (await fetch(`${base}/api/pendientes/${pendiente.id}/archivos`, {
    method: 'POST', headers: { ...favio.headers, 'X-Nombre-Archivo': 'otro.pdf' }, body: Buffer.from('%PDF-1.4 otro'),
  })).json()).archivo;
  assert.equal((await fetch(`${base}${url.replace(archivo.id, otro.id)}`)).status, 404);
  assert.equal((await fetch(`${base}/api/pendientes/archivos/${archivo.id}`)).status, 401);

  // Lo que queda a medias se va con el pendiente.
  const { archivo: aMedias } = await (await empezar(diego, VIDEO.subarray(0, 8))).json();
  assert.equal(existsSync(parcial(aMedias.id)), true);
  await favio.data('DELETE', `/${pendiente.id}`);
  assert.equal(existsSync(parcial(aMedias.id)), false);
  assert.equal(existsSync(path.join(dataDir, 'blobs', sha(VIDEO))), false);
});

test('archivos: uno ya subido se usa en otros pendientes sin volver a subirlo, y sin ver lo ajeno', async (t) => {
  const { dataDir, base, entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const nuevo = async (quien, texto, extra = {}) => (await quien.data('POST', '', { texto, ...extra })).pendiente;
  const login = await nuevo(diego, 'Login');
  const pagos = await nuevo(diego, 'Pagos');
  const subir = async (quien, id, contenido, nombre) => (await (await fetch(`${base}/api/pendientes/${id}/archivos`, {
    method: 'POST', headers: { ...quien.headers, 'X-Nombre-Archivo': encodeURIComponent(nombre) }, body: contenido,
  })).json()).archivo;
  const reusar = (quien, id, archivoId, para = '') => fetch(`${base}/api/pendientes/${id}/archivos/reusar${para}`, {
    method: 'POST', headers: { ...quien.headers, 'Content-Type': 'application/json' }, body: JSON.stringify({ archivo_id: archivoId }),
  });
  const repetido = (quien, id, contenido, nombre) => fetch(`${base}/api/pendientes/${id}/archivos/repetido`, {
    method: 'POST', headers: { ...quien.headers, 'X-Sha256': sha(contenido), 'X-Tamano': String(contenido.length), 'X-Nombre-Archivo': nombre },
  });
  const enDisco = (contenido) => existsSync(path.join(dataDir, 'blobs', sha(contenido)));
  const GUIA = Buffer.from('%PDF-1.4 la guía de estilos');

  const guia = await subir(diego, login.id, GUIA, 'Guía de estilos.pdf');
  // Favio la usa también en Pagos: otra fila, el mismo contenido, y cada una sabe dónde más está.
  const usada = await reusar(favio, pagos.id, guia.id);
  assert.equal(usada.status, 201);
  const { archivo: enPagos } = await usada.json();
  assert.notEqual(enPagos.id, guia.id);
  assert.deepEqual([enPagos.nombre, enPagos.tipo, enPagos.tamano, enPagos.autor], ['Guía de estilos.pdf', 'application/pdf', GUIA.length, 'Favio']);
  assert.deepEqual((await diego.data('GET', `/${login.id}/archivos`)).archivos[0].tambien_en, [{ pendiente_id: pagos.id, texto: 'Pagos' }]);
  assert.deepEqual((await diego.data('GET', `/${pagos.id}/archivos`)).archivos[0].tambien_en, [{ pendiente_id: login.id, texto: 'Login' }]);
  assert.deepEqual((await diego.data('GET', `/${pagos.id}/actividad`)).actividad[0].datos, { archivo_id: enPagos.id, nombre: 'Guía de estilos.pdf' });
  // Usarlo otra vez en el mismo pendiente no lo duplica.
  assert.equal((await (await reusar(favio, pagos.id, guia.id)).json()).archivo.id, enPagos.id);
  assert.equal((await diego.data('GET', `/${pagos.id}/archivos`)).archivos.length, 1);

  // El buscador junta lo mismo en un renglón y dice dónde está; no distingue tildes.
  const encontrados = (await favio.data('GET', `/archivos?q=${encodeURIComponent('GUIA')}`)).archivos;
  assert.equal(encontrados.length, 1);
  assert.deepEqual(encontrados[0].usado_en.map((p) => p.texto).sort(), ['Login', 'Pagos']);
  assert.equal((await favio.data('GET', '/archivos?q=nada')).archivos.length, 0);

  // Subir otra vez algo que ya está: se agrega sin mandar los bytes. Lo que no está se sube como siempre (200, null).
  const otraVez = await repetido(favio, login.id, GUIA, 'copia.pdf');
  assert.equal(otraVez.status, 201);
  assert.equal((await otraVez.json()).archivo.id, guia.id, 'en el mismo pendiente devuelve el que estaba');
  const desconocido = await repetido(favio, login.id, Buffer.from('nunca subido'), 'x.bin');
  assert.deepEqual([desconocido.status, await desconocido.json()], [200, { archivo: null }]);

  // Quitarlo de un pendiente no lo quita del otro; del disco se va con el último.
  assert.equal((await diego.call('DELETE', `/archivos/${guia.id}`)).status, 200);
  assert.equal((await fetch(`${base}/api/pendientes/archivos/${enPagos.id}`, { headers: diego.headers })).status, 200);
  assert.equal(enDisco(GUIA), true);
  assert.equal((await favio.call('DELETE', `/archivos/${enPagos.id}`)).status, 200);
  assert.equal(enDisco(GUIA), false);

  // Lo de una organización privada de Diego: Favio no lo encuentra, no lo puede reusar ni averiguar que existe.
  const { organizacion } = await diego.data('POST', '/organizaciones', { nombre: 'Personal', compartida: false });
  const { proyecto } = await diego.data('POST', '/proyectos', { nombre: 'Casa', organizacion_id: organizacion.id });
  const privado = await nuevo(diego, 'Privado', { proyecto_id: proyecto.id });
  const SECRETO = Buffer.from('%PDF-1.4 secreto');
  const secreto = await subir(diego, privado.id, SECRETO, 'secreto.pdf');
  const publico = await nuevo(favio, 'Público');
  assert.deepEqual((await favio.data('GET', '/archivos?q=secreto')).archivos, []);
  assert.equal((await reusar(favio, publico.id, secreto.id)).status, 422);
  assert.deepEqual(await (await repetido(favio, publico.id, SECRETO, 'x.pdf')).json(), { archivo: null });
  assert.equal((await favio.call('GET', `/archivos/${secreto.id}/enlace`)).status, 404);
  // Diego sí puede llevarlo a uno compartido (es suyo).
  assert.equal((await reusar(diego, publico.id, secreto.id)).status, 201);
  assert.equal((await diego.call('POST', `/${crypto.randomUUID()}/archivos/reusar`, { archivo_id: secreto.id })).status, 404);
});

test('pasar un pendiente hecho a otra persona: vuelve a Por hacer y conserva su historial y su chat', async (t) => {
  const { call, entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const junior = await entrarComo('Junior');
  const { pendiente } = await favio.data('POST', '', { texto: 'Login con Google', perfil_id: diego.perfil.id });
  await favio.data('POST', '', { texto: 'Otro' });
  await diego.data('PATCH', `/${pendiente.id}`, { estado: 'hecho' });
  await diego.data('POST', `/${pendiente.id}/comentarios`, { texto: 'Backend listo' });

  const { pendiente: pasado } = await diego.data('POST', `/${pendiente.id}/traspaso`, { perfil_id: junior.perfil.id, nota: ' El frontend ' });
  assert.deepEqual([pasado.id, pasado.estado, pasado.perfil_id, pasado.num_comentarios], [pendiente.id, 'pendiente', junior.perfil.id, 2]);
  // El traspaso queda en el chat, a nombre de quien lo pasó, con su nota y la mención a quien lo recibe.
  const chat = (await diego.data('GET', `/${pendiente.id}/comentarios`)).comentarios;
  assert.deepEqual(chat.map((c) => [c.autor, c.texto, c.traspaso]), [
    ['Diego', 'Backend listo', false],
    ['Diego', 'Terminé mi parte y se lo paso a @Junior.\nEl frontend', true],
  ]);
  assert.equal((await diego.data('GET')).pendientes.at(-1).id, pendiente.id, 'al final de la cola');
  const historial = (await diego.data('GET', `/${pendiente.id}/actividad`)).actividad;
  assert.deepEqual(historial.map((a) => a.tipo), ['traspaso', 'comentario', 'estado', 'creado']);
  assert.deepEqual(historial[0].datos, { de: 'Diego', de_id: diego.perfil.id, a: 'Junior', a_id: junior.perfil.id, estado: 'hecho', nota: 'El frontend' });
  assert.deepEqual((await junior.data('GET', '/notificaciones')).notificaciones.map((n) => n.actividad.tipo), ['traspaso']);
  assert.equal((await favio.data('GET', '/notificaciones')).notificaciones[0].actividad.tipo, 'traspaso');

  // Quien no lo tenía lo pasa: se dice de quién era. Sin nota, el mensaje va solo.
  await favio.data('POST', `/${pendiente.id}/traspaso`, { perfil_id: diego.perfil.id });
  assert.equal((await favio.data('GET', `/${pendiente.id}/comentarios`)).comentarios.at(-1).texto, 'Se lo paso a @Diego (lo tenía Junior).');

  assert.equal((await call('POST', `/${pendiente.id}/traspaso`, { perfil_id: crypto.randomUUID() })).status, 422);
  assert.equal((await call('POST', `/${pendiente.id}/traspaso`, {})).status, 422);
  assert.equal((await call('POST', `/${crypto.randomUUID()}/traspaso`, { perfil_id: junior.perfil.id })).status, 404);
});

test('memoria del equipo: un documento de notas que escriben todos, sin pisarse, con sus versiones', async (t) => {
  const { call, entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  assert.deepEqual((await favio.data('GET', '/memoria')).memoria, { texto: '', version: 0, editado_por: null, via: null, actualizado_en: null });

  // Se guarda completa sobre la versión que se leyó.
  let { memoria } = await diego.data('PUT', '/memoria', { texto: '# Quién sabe qué\n- Junior: frontend\n\n', version: 0 });
  assert.deepEqual([memoria.texto, memoria.version, memoria.editado_por], ['# Quién sabe qué\n- Junior: frontend', 1, 'Diego']);
  // Quien la leyó antes no pisa lo nuevo.
  const pisar = await favio.call('PUT', '/memoria', { texto: 'otra cosa', version: 0 });
  assert.equal(pisar.status, 409);
  assert.equal((await pisar.json()).error, 'memoria_cambio');
  // Agregar suma al final sin pedir versión (lo que hacen las IAs).
  ({ memoria } = await favio.data('POST', '/memoria', { agregar: '  - Favio: pagos  ' }));
  assert.deepEqual([memoria.texto, memoria.version, memoria.editado_por], ['# Quién sabe qué\n- Junior: frontend\n- Favio: pagos', 2, 'Favio']);
  // Guardar lo mismo no hace otra versión.
  assert.equal((await diego.data('PUT', '/memoria', { texto: memoria.texto, version: 2 })).memoria.version, 2);
  assert.equal((await call('GET', '/memoria')).status, 200);

  for (const cuerpo of [{ texto: 'x' }, { texto: 3, version: 2 }, { texto: 'x'.repeat(20001), version: 2 }, { texto: 'x', version: -1 }]) {
    assert.equal((await favio.call('PUT', '/memoria', cuerpo)).status, 422, JSON.stringify(cuerpo).slice(0, 40));
  }
  assert.equal((await favio.call('POST', '/memoria', { agregar: '  ' })).status, 422);
  // Vaciarla también es una versión.
  assert.deepEqual((await favio.data('PUT', '/memoria', { texto: '', version: 2 })).memoria.texto, '');
});

test('áreas: cada persona está en las suyas y cada pendiente es de una, que sale de quien lo hace o de quien lo crea', async (t) => {
  const { call, data, entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  await data('POST', '/perfiles', { nombre: 'Kenny' });
  const { perfiles } = await data('GET', '/perfiles');
  const id = (nombre) => perfiles.find((p) => p.nombre === nombre).id;

  // Sin áreas, todo sigue como antes.
  assert.deepEqual((await data('GET', '/areas')).areas, []);
  assert.equal((await diego.data('POST', '', { texto: 'De antes' })).pendiente.area_id, null);

  const { area: desarrollo } = await data('POST', '/areas', { nombre: ' Desarrollo ', usa_tipos: true, miembros: [id('Junior'), id('Diego'), id('Diego')] });
  const { area: marketing } = await diego.data('POST', '/areas', { nombre: 'Marketing', miembros: [id('Favio')] });
  assert.deepEqual([desarrollo.nombre, desarrollo.usa_tipos, desarrollo.miembros], ['Desarrollo', true, [id('Diego'), id('Junior')].sort()]);
  // Marketing se llama como una plantilla: tiene sus tipos.
  assert.deepEqual([marketing.usa_tipos, marketing.tipos[0].clave, marketing.miembros], [true, 'post', [id('Favio')]]);
  assert.match(marketing.color, /^#[0-9A-F]{6}$/i);
  assert.equal((await call('POST', '/areas', { nombre: 'marketing' })).status, 409);
  assert.equal((await call('POST', '/areas', { nombre: 'Ventas', miembros: ['00000000-0000-0000-0000-000000000000'] })).status, 422);
  assert.equal((await call('POST', '/areas', { nombre: 'Ventas', usa_tipos: 'si' })).status, 422);
  assert.deepEqual((await favio.data('GET', '/areas')).areas.map((a) => a.nombre), ['Desarrollo', 'Marketing']);

  // Sin decir el área: la de quien lo va a hacer; si no tiene responsable, la de quien lo crea. Se puede dejar sin área.
  const campana = (await favio.data('POST', '', { texto: 'Campaña de enero' })).pendiente;
  assert.equal(campana.area_id, marketing.id);
  assert.equal((await favio.data('POST', '', { texto: 'La landing', perfil_id: id('Junior') })).pendiente.area_id, desarrollo.id);
  assert.equal((await favio.data('POST', '', { texto: 'Para Kenny', perfil_id: id('Kenny') })).pendiente.area_id, marketing.id);
  assert.equal((await favio.data('POST', '', { texto: 'Sin área', area_id: null })).pendiente.area_id, null);
  assert.equal((await favio.call('POST', '', { texto: 'X', area_id: '00000000-0000-0000-0000-000000000000' })).status, 422);
  assert.equal((await favio.call('POST', '', { texto: 'X', area_id: 3 })).status, 422);

  // Cambiarlo de área queda en el historial y le avisa a quien lo creó.
  assert.equal((await diego.data('PATCH', `/${campana.id}`, { area_id: desarrollo.id })).pendiente.area_id, desarrollo.id);
  const { actividad } = await diego.data('GET', `/${campana.id}/actividad`);
  assert.deepEqual(actividad.find((a) => a.tipo === 'area').datos, { de: 'Marketing', a: 'Desarrollo' });
  assert.ok((await favio.data('GET', '/notificaciones')).notificaciones.some((n) => n.actividad.tipo === 'area'));

  // Cualquiera cambia sus personas; al borrarla, sus pendientes quedan sin área.
  const { area } = await favio.data('PATCH', `/areas/${marketing.id}`, { miembros: [id('Favio'), id('Kenny')], color: '#123456' });
  assert.deepEqual([area.miembros, area.color], [[id('Favio'), id('Kenny')].sort(), '#123456']);
  assert.equal((await favio.call('PATCH', `/areas/${marketing.id}`, { nombre: 'desarrollo' })).status, 409);
  assert.equal((await favio.call('DELETE', `/areas/${desarrollo.id}`)).status, 200);
  assert.equal((await favio.call('DELETE', `/areas/${desarrollo.id}`)).status, 404);
  const { pendientes } = await diego.data('GET', '');
  assert.equal(pendientes.find((p) => p.id === campana.id).area_id, null);
  assert.deepEqual((await data('GET', '/areas')).areas.map((a) => a.nombre), ['Marketing']);
});

test('anuncios: cualquiera publica para todos o para un área, les llega a la campana y se sabe quién los leyó', async (t) => {
  const { call, data, entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const junior = await entrarComo('Junior');
  await data('POST', '/perfiles', { nombre: 'Kenny' });
  const { perfiles } = await data('GET', '/perfiles');
  const id = (nombre) => perfiles.find((p) => p.nombre === nombre).id;
  const { area: rrhh } = await data('POST', '/areas', { nombre: 'RRHH', miembros: [id('Favio'), id('Kenny')] });
  const avisosDe = async (quien) => (await quien.data('GET', '/notificaciones')).notificaciones.filter((n) => n.actividad.tipo === 'anuncio');

  // Para todos: les llega a todas las personas menos a quien lo publicó.
  const { anuncio } = await favio.data('POST', '/anuncios', { texto: '  ## Feriado el lunes\nNo se trabaja.  ' });
  assert.deepEqual([anuncio.texto, anuncio.area_id, anuncio.autor, anuncio.fijado, anuncio.leido, anuncio.para_mi],
    ['## Feriado el lunes\nNo se trabaja.', null, 'Favio', false, true, false]);
  assert.deepEqual(anuncio.destinatarios.sort(), [id('Diego'), id('Junior'), id('Kenny')].sort());
  const [aviso] = await avisosDe(diego);
  assert.deepEqual([aviso.leida, aviso.actividad.texto_pendiente, aviso.actividad.pendiente_id, aviso.actividad.datos.anuncio_id, aviso.actividad.datos.area],
    [false, 'Feriado el lunes', null, anuncio.id, null]);
  assert.equal((await avisosDe(favio)).length, 0);

  // Para un área: solo a los suyos.
  const { anuncio: deArea } = await diego.data('POST', '/anuncios', { texto: 'Entrevistas el martes', area_id: rrhh.id, fijado: true });
  assert.deepEqual(deArea.destinatarios.sort(), [id('Favio'), id('Kenny')].sort());
  assert.equal((await avisosDe(junior)).length, 1);
  assert.equal((await avisosDe(favio))[0].actividad.datos.area, 'RRHH');

  // Todos los ven; los fijados primero. Leerlos deja leído su aviso.
  let { anuncios } = await junior.data('GET', '/anuncios');
  assert.deepEqual(anuncios.map((a) => [a.id, a.para_mi, a.leido]), [[deArea.id, false, false], [anuncio.id, true, false]]);
  assert.equal((await junior.call('POST', '/anuncios/leidos', { ids: [anuncio.id, anuncio.id, '00000000-0000-0000-0000-000000000000'] })).status, 200);
  ({ anuncios } = await favio.data('GET', '/anuncios'));
  assert.deepEqual(anuncios.find((a) => a.id === anuncio.id).lecturas.map((l) => l.perfil_id), [id('Junior')]);
  assert.equal((await avisosDe(junior))[0].leida, true);
  assert.equal((await diego.data('GET', '/anuncios')).anuncios.find((a) => a.id === anuncio.id).leido, false);

  // Su autor lo corrige (y el aviso dice lo nuevo); fijarlo o soltarlo, cualquiera; borrarlo, solo su autor.
  const editado = (await favio.data('PATCH', `/anuncios/${anuncio.id}`, { texto: 'Feriado el martes' })).anuncio;
  assert.ok(editado.editado_en);
  assert.equal((await avisosDe(diego))[0].actividad.texto_pendiente, 'Feriado el martes');
  assert.equal((await diego.call('PATCH', `/anuncios/${anuncio.id}`, { texto: 'Otra cosa' })).status, 403);
  assert.equal((await junior.data('PATCH', `/anuncios/${anuncio.id}`, { fijado: true })).anuncio.fijado, true);
  assert.equal((await diego.call('DELETE', `/anuncios/${anuncio.id}`)).status, 403);
  assert.equal((await favio.call('DELETE', `/anuncios/${anuncio.id}`)).status, 200);
  assert.equal((await avisosDe(diego)).length, 0);
  assert.equal((await favio.call('PATCH', `/anuncios/${anuncio.id}`, { fijado: false })).status, 404);

  for (const cuerpo of [{ texto: '  ' }, { texto: 'x'.repeat(5001) }, { texto: 'A', area_id: '00000000-0000-0000-0000-000000000000' }, { texto: 'A', fijado: 'si' }]) {
    assert.equal((await favio.call('POST', '/anuncios', cuerpo)).status, 422, JSON.stringify(cuerpo).slice(0, 40));
  }
  assert.equal((await favio.call('POST', '/anuncios/leidos', { ids: 'x' })).status, 422);
  // Al borrar el área se van sus anuncios.
  await call('DELETE', `/areas/${rrhh.id}`);
  assert.deepEqual((await data('GET', '/anuncios')).anuncios, []);
});

test('rechaza JSON roto y rutas desconocidas', async (t) => {
  const { base, call } = await startServer(t);
  const broken = await fetch(`${base}/api/pendientes`, { method: 'POST', headers: { Authorization: auth, 'Content-Type': 'application/json' }, body: '{' });
  assert.equal(broken.status, 400);
  assert.equal((await call('PUT')).status, 405);
  assert.equal((await call('PATCH', '/perfiles')).status, 405);
  assert.equal((await call('PUT', '/organizaciones')).status, 405);
  assert.equal((await call('DELETE', '/actividad')).status, 405);
  assert.equal((await fetch(`${base}/otra-cosa`)).status, 404);
});

test('valida etiquetas, ajustes de IA y textos para la IA', () => {
  assert.deepEqual(parseEtiqueta({ nombre: ' Sprint 12 ' }), { nombre: 'Sprint 12' });
  assert.throws(() => parseEtiqueta({ nombre: 'x'.repeat(41) }), { message: 'nombre_invalido' });
  assert.throws(() => parseEtiqueta({ nombre: 'Sprint', color: 'rojo' }), { message: 'color_invalido' });
  assert.deepEqual(parsePendiente({ texto: 'A', etiquetas: ['a', 'a', 'b'] }).etiquetas, ['a', 'b']);
  assert.throws(() => parsePendiente({ texto: 'A', etiquetas: 'a' }), { message: 'etiquetas_invalidas' });
  assert.equal(parsePendiente({ texto: 'A', tipo: 'feat' }).tipo, 'feat');
  assert.equal(parsePendiente({ texto: 'A', tipo: null }, { partial: true }).tipo, null);
  assert.throws(() => parsePendiente({ texto: 'A', tipo: 7 }), { message: 'tipo_invalido' });
  assert.equal(parsePendiente({ texto: 'A', tipo: ' Post ' }).tipo, 'post');

  assert.deepEqual(parseAjustesIA({ proveedor: 'openai', claves: { openai: ' sk-1234 ' }, modelos: { gemini: null } }),
    { proveedor: 'openai', claves: { openai: 'sk-1234' }, modelos: { gemini: null } });
  assert.deepEqual(parseAjustesIA({ instrucciones: '  ' }), { instrucciones: null });
  assert.throws(() => parseAjustesIA({ proveedor: 'anthropic' }), { message: 'proveedor_invalido' });
  assert.throws(() => parseAjustesIA({ claves: { otro: 'x' } }), { message: 'proveedor_invalido' });
  assert.throws(() => parseAjustesIA({ claves: { openai: 'con espacio' } }), { message: 'clave_invalida' });
  assert.throws(() => parseAjustesIA({ modelos: { openai: '' } }), { message: 'modelo_invalido' });
  assert.throws(() => parseAjustesIA({ instrucciones: 'x'.repeat(2001) }), { message: 'instrucciones_invalidas' });
  assert.deepEqual(parseAjustesIA({ tipo_automatico: false }), { tipo_automatico: false });
  assert.deepEqual(parseAjustesIA({ redaccion: { proveedor: 'openai', modelo: ' gpt-6-chispa ' } }), { redaccion: { proveedor: 'openai', modelo: 'gpt-6-chispa' } });
  assert.deepEqual(parseAjustesIA({ redaccion: null }), { redaccion: null });
  assert.throws(() => parseAjustesIA({ redaccion: { proveedor: 'anthropic', modelo: 'x' } }), { message: 'proveedor_invalido' });
  assert.throws(() => parseAjustesIA({ redaccion: { proveedor: 'openai' } }), { message: 'modelo_invalido' });
  assert.throws(() => parseAjustesIA({ redaccion: 'openai' }), { message: 'proveedor_invalido' });
  assert.throws(() => parseAjustesIA({ tipo_automatico: 'no' }), { message: 'tipo_automatico_invalido' });
  assert.deepEqual(parsePedidoModelos({ proveedor: 'gemini', clave: ' AIza-1 ' }), { proveedor: 'gemini', clave: 'AIza-1' });
  assert.deepEqual(parsePedidoModelos({ proveedor: 'openrouter' }), { proveedor: 'openrouter', clave: null });
  assert.throws(() => parsePedidoModelos({ proveedor: 'otro' }), { message: 'proveedor_invalido' });
  assert.throws(() => parsePedidoModelos({ proveedor: 'openai', clave: 'con espacio' }), { message: 'clave_invalida' });

  assert.deepEqual(parseSugerencia({ texto: ' hola ' }), { texto: 'hola', imagenes: [], proyecto_id: null });
  assert.throws(() => parseSugerencia({ texto: ' ' }), { message: 'texto_ia_invalido' });
  // Con imágenes el texto puede faltar; el tipo sale del contenido y solo vale lo que aceptan los tres proveedores.
  const png = PNG.toString('base64');
  assert.deepEqual(parseSugerencia({ imagenes: [{ datos: png }] }).imagenes, [{ tipo: 'image/png', datos: png }]);
  const gif = Buffer.from('GIF89a-animado').toString('base64');
  assert.throws(() => parseSugerencia({ imagenes: [{ datos: gif }] }), { message: 'imagenes_ia_invalidas' });
  assert.throws(() => parseSugerencia({ imagenes: [{ datos: Buffer.from('hola').toString('base64') }] }), { message: 'imagenes_ia_invalidas' });
  assert.throws(() => parseSugerencia({ imagenes: [{ datos: `data:image/png;base64,${png}` }] }), { message: 'imagenes_ia_invalidas' });
  assert.throws(() => parseSugerencia({ imagenes: { datos: png } }), { message: 'imagenes_ia_invalidas' });
  assert.throws(() => parseSugerencia({ imagenes: Array(7).fill({ datos: png }) }), { message: 'imagenes_ia_invalidas' });
  const grande = Buffer.concat([PNG, Buffer.alloc(4 * 1024 * 1024)]).toString('base64');
  assert.throws(() => parseSugerencia({ imagenes: [{ datos: grande }, { datos: grande }] }), { message: 'imagenes_ia_muy_grandes' });
  assert.throws(() => parseSugerencia({ texto: 'x'.repeat(20001) }), { message: 'texto_ia_invalido' });
});

test('hecho_en: se anota al pasar a Hecho por cualquier camino y se borra al salir', async (t) => {
  const { data, entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const junior = await entrarComo('Junior');
  const { pendiente: creado } = await data('POST', '', { texto: 'Ya estaba', estado: 'hecho' });
  assert.ok(creado.hecho_en);
  const { pendiente: otro } = await data('POST', '', { texto: 'Nuevo' });
  assert.equal(otro.hecho_en, null);

  const { pendiente: terminado } = await data('PATCH', `/${otro.id}`, { estado: 'hecho' });
  assert.ok(terminado.hecho_en >= otro.creado_en);
  // Cambiar otra cosa no mueve la fecha; salir de Hecho la borra.
  assert.equal((await data('PATCH', `/${otro.id}`, { texto: 'Nuevo 2', estado: 'hecho' })).pendiente.hecho_en, terminado.hecho_en);
  assert.equal((await data('PATCH', `/${otro.id}`, { estado: 'haciendo' })).pendiente.hecho_en, null);

  const { pendientes } = await data('PUT', '/orden', { items: [{ id: otro.id, estado: 'hecho' }, { id: creado.id, estado: 'hecho' }] });
  const porId = new Map(pendientes.map((p) => [p.id, p]));
  assert.ok(porId.get(otro.id).hecho_en);
  assert.equal(porId.get(creado.id).hecho_en, creado.hecho_en);

  const { pendiente: pasado } = await diego.data('POST', `/${otro.id}/traspaso`, { perfil_id: junior.perfil.id });
  assert.equal(pasado.hecho_en, null);
});

test('etiquetas: se crean una vez, se ponen y quitan de los pendientes y quedan en el historial', async (t) => {
  const { call, data, entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const { etiqueta: sprint } = await diego.data('POST', '/etiquetas', { nombre: 'Sprint 12' });
  assert.match(sprint.color, /^#[0-9A-F]{6}$/);
  assert.equal((await call('POST', '/etiquetas', { nombre: 'sprint 12' })).status, 409);
  const { etiqueta: urgente } = await diego.data('POST', '/etiquetas', { nombre: 'Urgente', color: '#DC2626' });
  assert.deepEqual((await data('GET', '/etiquetas')).etiquetas.map((e) => e.nombre), ['Sprint 12', 'Urgente']);

  const descripcion = JSON.stringify([{ type: 'paragraph', content: [{ type: 'text', text: 'Con detalle' }] }]);
  const { pendiente } = await diego.data('POST', '', { texto: 'Login', etiquetas: [sprint.id], descripcion });
  assert.deepEqual(pendiente.etiquetas, [sprint.id]);
  assert.equal(pendiente.resumen, 'Con detalle');
  assert.equal((await data('GET', `/${pendiente.id}`)).pendiente.descripcion, descripcion);

  const { pendiente: cambiado } = await diego.data('PATCH', `/${pendiente.id}`, { etiquetas: [urgente.id], tipo: 'feat' });
  assert.deepEqual([cambiado.etiquetas, cambiado.tipo], [[urgente.id], 'feat']);
  const historial = (await data('GET', `/${pendiente.id}/actividad`)).actividad;
  assert.deepEqual(historial.slice(0, 2).map((a) => [a.tipo, a.datos]), [
    ['etiquetas', { agregadas: ['Urgente'], quitadas: ['Sprint 12'] }],
    ['tipo', { de: null, a: 'feat' }],
  ]);
  assert.equal((await call('PATCH', `/${pendiente.id}`, { etiquetas: [crypto.randomUUID()] })).status, 422);

  assert.equal((await diego.data('PATCH', `/etiquetas/${urgente.id}`, { nombre: 'Prioridad' })).etiqueta.nombre, 'Prioridad');
  assert.equal((await call('PATCH', `/etiquetas/${urgente.id}`, { nombre: 'Sprint 12' })).status, 409);
  assert.equal((await call('DELETE', `/etiquetas/${urgente.id}`)).status, 200);
  assert.deepEqual((await data('GET')).pendientes[0].etiquetas, []);
  assert.equal((await call('DELETE', `/etiquetas/${urgente.id}`)).status, 404);
});

test('IA: las claves nunca salen del servidor y se configuran por proveedor', async (t) => {
  const { call, data } = await startServer(t);
  const inicial = (await data('GET', '/ia')).ia;
  assert.equal(inicial.proveedor, null);
  assert.equal(inicial.lista, false);
  assert.deepEqual(inicial.proveedores.map((p) => p.id), ['gemini', 'openai', 'openrouter']);

  const clave = 'sk-proj-secreta-abcd1234';
  const { ia } = await data('PUT', '/ia', { proveedor: 'openai', claves: { openai: clave }, modelos: { openai: 'gpt-6-astra' }, instrucciones: 'En español' });
  const openai = ia.proveedores.find((p) => p.id === 'openai');
  assert.deepEqual([ia.lista, openai.tiene_clave, openai.clave_final, openai.modelo], [true, true, '1234', 'gpt-6-astra']);
  assert.ok(!JSON.stringify(await data('GET', '/ia')).includes('secreta'));

  // Sin clave en el cambio, la clave se queda; null la borra y el modelo vuelve al de siempre.
  await data('PUT', '/ia', { instrucciones: null });
  assert.equal((await data('GET', '/ia')).ia.proveedores.find((p) => p.id === 'openai').tiene_clave, true);
  const { ia: sinClave } = await data('PUT', '/ia', { claves: { openai: null }, modelos: { openai: null } });
  const vacio = sinClave.proveedores.find((p) => p.id === 'openai');
  assert.deepEqual([sinClave.lista, vacio.tiene_clave, vacio.modelo], [false, false, vacio.modelo_por_defecto]);
  assert.equal((await call('POST', '/ia/sugerir', { texto: 'algo' })).status, 422);
  assert.equal((await (await call('POST', '/ia/sugerir', { texto: 'algo' })).json()).error, 'ia_sin_clave');
  assert.equal((await (await call('POST', '/ia/modelos', { proveedor: 'openai' })).json()).error, 'ia_sin_clave');
  assert.equal((await call('POST', '/ia/modelos', { proveedor: 'otro' })).status, 422);
});

test('IA: arma el pedido de cada proveedor y pasa los nombres que contesta a ids', async (t) => {
  const propuesta = {
    pendientes: [
      { titulo: 'Arreglar el login', detalle: 'Falla con Google', responsable: 'diego', proyecto: 'Mayugo › Web', etiquetas: ['sprint 12', 'Inventada'], tipo: 'fix', estado: 'haciendo' },
      { titulo: 'Escribir la nota', detalle: null, responsable: 'Alguien', proyecto: 'Web', etiquetas: [], tipo: 'otro', estado: 'raro' },
      { titulo: '  ', detalle: null, responsable: null, proyecto: null, etiquetas: [], estado: 'pendiente' },
    ],
  };
  const texto = JSON.stringify(propuesta);
  const proveedor = await startProveedor(t, (ruta) => {
    if (ruta === '/v1beta/interactions') return { json: { status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: texto }] }] } };
    if (ruta === '/v1/responses') return { json: { status: 'completed', output: [{ type: 'reasoning' }, { type: 'message', content: [{ type: 'output_text', text: texto }] }] } };
    if (ruta === '/api/v1/chat/completions') return { json: { choices: [{ message: { content: `\`\`\`json\n${texto}\n\`\`\`` } }] } };
    if (ruta.startsWith('/v1beta/models')) return { json: { models: [{ name: 'models/gemini-3.5-flash-lite', displayName: 'Gemini 3.5 Flash-Lite' }, { name: 'models/text-embedding-005' }] } };
    return { status: 404, json: { error: { message: 'no' } } };
  });
  const bases = { gemini: proveedor.url, openai: proveedor.url, openrouter: proveedor.url };
  const { data, entrarComo } = await startServer(t, { basesIA: bases });
  const diego = await entrarComo('Diego');
  const { organizacion } = await diego.data('POST', '/organizaciones', { nombre: 'Mayugo', compartida: true });
  const { proyecto: web } = await diego.data('POST', '/proyectos', { nombre: 'Web', organizacion_id: organizacion.id });
  const { proyecto: otro } = await diego.data('POST', '/proyectos', { nombre: 'Otro', organizacion_id: organizacion.id });
  const { etiqueta: sprint } = await diego.data('POST', '/etiquetas', { nombre: 'Sprint 12' });
  await diego.data('POST', '/memoria', { agregar: '- Junior sabe más de frontend' });

  for (const [id, clave] of [['gemini', 'AIza-falsa-1'], ['openai', 'sk-falsa-2'], ['openrouter', 'sk-or-falsa-3']]) {
    await data('PUT', '/ia', { proveedor: id, claves: { [id]: clave } });
    const { sugerencias } = await diego.data('POST', '/ia/sugerir', { texto: 'Diego arregla el login', proyecto_id: otro.id });
    assert.deepEqual(sugerencias, [
      { texto: 'Arreglar el login', detalle: 'Falla con Google', perfil_id: diego.perfil.id, proyecto_id: web.id, tipo: 'fix', etiquetas: [sprint.id], estado: 'haciendo', imagenes: [] },
      // Responsable desconocido: nadie. Estado raro: pendiente. Proyecto "Web" a secas vale porque no se repite.
      { texto: 'Escribir la nota', detalle: null, perfil_id: null, proyecto_id: web.id, tipo: null, etiquetas: [], estado: 'pendiente', imagenes: [] },
    ], id);
    const pedido = proveedor.pedidos.at(-1);
    const sistema = pedido.cuerpo.system_instruction ?? pedido.cuerpo.instructions ?? pedido.cuerpo.messages?.[0].content;
    assert.match(sistema, /Personas: Favio, Diego, Junior/);
    assert.match(sistema, /Mayugo › Otro \| Mayugo › Sin proyecto \| Mayugo › Web/);
    assert.match(sistema, /si no, "Mayugo › Otro"/);
    assert.match(sistema, /Etiquetas: Sprint 12/);
    assert.match(sistema, /Memoria del equipo .*elegir el responsable.*:\n- Junior sabe más de frontend$/);
    assert.ok(sistema.includes('[mm:ss–mm:ss]'), 'los minutos de una grabación van como marcas');
    assert.ok(!sistema.includes('@'), 'no se mandan correos');
    if (id === 'gemini') {
      assert.equal(pedido.headers['x-goog-api-key'], clave);
      assert.equal(pedido.cuerpo.input, 'Diego arregla el login');
      assert.equal(pedido.cuerpo.response_format.mime_type, 'application/json');
      assert.equal(pedido.cuerpo.model, 'gemini-3.5-flash-lite');
    } else {
      assert.equal(pedido.headers.authorization, `Bearer ${clave}`);
    }
    if (id === 'openai') {
      assert.deepEqual([pedido.cuerpo.text.format.type, pedido.cuerpo.text.format.strict], ['json_schema', true]);
      assert.equal(pedido.cuerpo.input, 'Diego arregla el login');
    }
    if (id === 'openrouter') {
      assert.equal(pedido.cuerpo.response_format.json_schema.strict, true);
      assert.equal(pedido.cuerpo.messages[1].content, 'Diego arregla el login');
      assert.equal(pedido.headers['x-openrouter-title'], 'Pendientes');
    }
  }

  // Con imágenes (y sin texto), cada proveedor las recibe en su formato, después del texto y cada una con su rótulo.
  const png = PNG.toString('base64');
  for (const id of ['gemini', 'openai', 'openrouter']) {
    await data('PUT', '/ia', { proveedor: id });
    await diego.data('POST', '/ia/sugerir', { texto: '', imagenes: [{ datos: png }] });
    const { cuerpo } = proveedor.pedidos.at(-1);
    if (id === 'gemini') {
      assert.deepEqual(cuerpo.input, [
        { type: 'text', text: 'Saca los pendientes de las imágenes.' },
        { type: 'text', text: 'Imagen 1:' },
        { type: 'image', data: png, mime_type: 'image/png' },
      ]);
    }
    if (id === 'openai') {
      assert.deepEqual(cuerpo.input, [{
        role: 'user',
        content: [
          { type: 'input_text', text: 'Saca los pendientes de las imágenes.' },
          { type: 'input_text', text: 'Imagen 1:' },
          { type: 'input_image', image_url: `data:image/png;base64,${png}` },
        ],
      }]);
    }
    if (id === 'openrouter') {
      assert.deepEqual(cuerpo.messages[1].content, [
        { type: 'text', text: 'Saca los pendientes de las imágenes.' },
        { type: 'text', text: 'Imagen 1:' },
        { type: 'image_url', image_url: { url: `data:image/png;base64,${png}` } },
      ]);
    }
  }

  // Los modelos se listan con la clave guardada o con la que se está escribiendo, que no se guarda.
  await data('PUT', '/ia', { proveedor: 'gemini' });
  const geminiFlash = [{ id: 'gemini-3.5-flash-lite', nombre: 'Gemini 3.5 Flash-Lite' }];
  assert.deepEqual((await data('POST', '/ia/modelos', { proveedor: 'gemini' })).modelos, geminiFlash);
  assert.equal(proveedor.pedidos.at(-1).headers['x-goog-api-key'], 'AIza-falsa-1');
  assert.deepEqual((await data('POST', '/ia/modelos', { proveedor: 'gemini', clave: 'AIza-recien-escrita' })).modelos, geminiFlash);
  assert.equal(proveedor.pedidos.at(-1).headers['x-goog-api-key'], 'AIza-recien-escrita');
  assert.ok(!JSON.stringify(await data('GET', '/ia')).includes('recien'));
  assert.equal((await data('GET', '/ia')).ia.proveedores.find((p) => p.id === 'gemini').clave_final, 'sa-1');
});

test('mencionar con @ en la descripción avisa una vez a quien se menciona', async (t) => {
  const { entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const junior = await entrarComo('Junior');
  const favio = await entrarComo('Favio');
  const mencion = (perfil) => ({ type: 'mencion', props: { id: perfil.id, nombre: perfil.nombre } });
  const documento = (...contenido) => JSON.stringify([{ type: 'paragraph', content: contenido }]);
  const { pendiente } = await diego.data('POST', '', { texto: 'Revisar planos' });

  const { pendiente: conMencion } = await diego.data('PATCH', `/${pendiente.id}`, {
    descripcion: documento({ type: 'text', text: 'Mira esto ', styles: {} }, mencion(junior.perfil)),
  });
  assert.equal(conMencion.resumen, 'Mira esto @Junior');
  const avisos = async (quien) => (await quien.data('GET', '/notificaciones')).notificaciones.map((n) => n.actividad);
  const [aviso] = await avisos(junior);
  assert.deepEqual([aviso.tipo, aviso.autor, aviso.datos], ['descripcion', 'Diego', { menciones: [junior.perfil.id] }]);
  assert.equal((await avisos(favio)).length, 0);

  // Seguir editando no vuelve a avisar a Junior; mencionar a Favio le avisa solo a él. Mencionarse a uno mismo no avisa.
  await diego.data('PATCH', `/${pendiente.id}`, { descripcion: documento({ type: 'text', text: 'Mira esto bien ', styles: {} }, mencion(junior.perfil)) });
  await diego.data('PATCH', `/${pendiente.id}`, {
    descripcion: documento(mencion(junior.perfil), { type: 'text', text: ' y ', styles: {} }, mencion(favio.perfil), mencion(diego.perfil)),
  });
  assert.equal((await avisos(junior)).length, 1);
  assert.deepEqual((await avisos(favio)).map((a) => a.datos), [{ menciones: [favio.perfil.id] }]);
  assert.equal((await avisos(diego)).length, 0);

  // Al crear con la descripción ya escrita, también avisa.
  await diego.data('POST', '', { texto: 'Otro', descripcion: documento(mencion(junior.perfil)) });
  assert.equal((await avisos(junior)).length, 2);
});

test('IA: elige el tipo de lo que se crea sin tipo, sin pisar lo que se pone a mano', async (t) => {
  const espera = (ms) => new Promise((listo) => setTimeout(listo, ms));
  // Contesta según el título: "falla" es un fix, "manual" tarda, "reunión" no es software y "roto" da error.
  const proveedor = await startProveedor(t, async (ruta, cuerpo) => {
    const texto = cuerpo.input;
    if (texto.includes('roto')) return { status: 500, json: { error: { message: 'caído' } } };
    if (texto.includes('manual')) await espera(300);
    const tipo = texto.includes('falla') ? 'fix' : texto.includes('manual') ? 'feat' : null;
    return { json: { status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify({ tipo }) }] }] } };
  });
  const { base, call, data, entrarComo } = await startServer(t, { basesIA: { gemini: proveedor.url } });
  const diego = await entrarComo('Diego');
  const crear = async (cuerpo, headers = {}) => {
    const res = await fetch(`${base}/api/pendientes`, {
      method: 'POST',
      headers: { ...diego.headers, 'Content-Type': 'application/json', ...headers },
      body: JSON.stringify(cuerpo),
    });
    assert.equal(res.status, 201);
    return res.json();
  };
  const tipoDe = async (id) => (await diego.data('GET', '')).pendientes.find((p) => p.id === id).tipo;

  // Sin IA configurada, no se intenta.
  assert.equal((await crear({ texto: 'Antes de configurar' })).eligiendo_tipo, false);
  await data('PUT', '/ia', { proveedor: 'gemini', claves: { gemini: 'AIza-falsa-tipo' } });
  const { organizacion } = await diego.data('POST', '/organizaciones', { nombre: 'Mayugo', compartida: true });
  const { proyecto } = await diego.data('POST', '/proyectos', { nombre: 'Web', organizacion_id: organizacion.id });

  // La pestaña que lo creó también se entera cuando la IA termina (el aviso de la creación no le llega a ella).
  let creado;
  const eventos = await leerEventos(base, diego.headers, {
    cliente: 'pestana-1',
    esperaMs: 3000,
    alConectar: async () => {
      creado = await crear({ texto: 'El login falla en Safari', proyecto_id: proyecto.id }, { 'X-Cliente': 'pestana-1' });
    },
  });
  assert.equal(creado.eligiendo_tipo, true);
  assert.equal(creado.pendiente.tipo, null);
  assert.deepEqual(eventos, [{ tipo: 'pendientes', pendiente_id: creado.pendiente.id }]);
  assert.equal(await tipoDe(creado.pendiente.id), 'fix');
  const { actividad } = await diego.data('GET', `/${creado.pendiente.id}/actividad`);
  const anotado = actividad.find((a) => a.tipo === 'tipo');
  assert.deepEqual([anotado.autor, anotado.perfil_id, anotado.datos], ['IA', null, { de: null, a: 'fix', ia: true }]);

  // Solo viajan el título y el proyecto, con un esquema que solo pide el tipo.
  const pedido = proveedor.pedidos.at(-1);
  assert.equal(pedido.cuerpo.input, 'Pendiente: El login falla en Safari\nProyecto: Mayugo › Web');
  assert.match(pedido.cuerpo.system_instruction, /commits convencionales/);
  assert.deepEqual(pedido.cuerpo.response_format.schema.required, ['tipo']);

  // Con tipo, o con null a propósito ("sin tipo"), no se le pregunta a la IA.
  const pedidos = proveedor.pedidos.length;
  assert.equal((await crear({ texto: 'Ya trae tipo', tipo: 'docs' })).eligiendo_tipo, false);
  assert.equal((await crear({ texto: 'Sin tipo a propósito', tipo: null })).eligiendo_tipo, false);
  await espera(100);
  assert.equal(proveedor.pedidos.length, pedidos);

  // Si alguien le pone el tipo mientras la IA piensa, se queda el suyo.
  const manual = await crear({ texto: 'Cambio manual' });
  await diego.data('PATCH', `/${manual.pendiente.id}`, { tipo: 'chore' });
  await espera(500);
  assert.equal(await tipoDe(manual.pendiente.id), 'chore');

  // Si la IA no sabe (null) o falla, queda sin tipo y sin nada en el historial.
  const reunion = await crear({ texto: 'Reunión con el cliente' });
  const roto = await crear({ texto: 'Esto está roto' });
  await espera(200);
  for (const { pendiente } of [reunion, roto]) {
    assert.equal(await tipoDe(pendiente.id), null);
    assert.ok(!(await diego.data('GET', `/${pendiente.id}/actividad`)).actividad.some((a) => a.tipo === 'tipo'));
  }

  // En un área sin tipos no se le pregunta; en una con tipos, sí, con los suyos.
  const { area: legal } = await data('POST', '/areas', { nombre: 'Legal' });
  const { area: desarrollo } = await data('POST', '/areas', { nombre: 'Desarrollo', usa_tipos: true });
  assert.equal((await crear({ texto: 'Campaña de verano', area_id: legal.id })).eligiendo_tipo, false);
  assert.equal((await crear({ texto: 'El carrito falla', area_id: desarrollo.id })).eligiendo_tipo, true);

  // El equipo lo puede apagar.
  assert.equal((await data('PUT', '/ia', { tipo_automatico: false })).ia.tipo_automatico, false);
  assert.equal((await crear({ texto: 'El otro login falla' })).eligiendo_tipo, false);
  assert.equal((await call('GET', '/ia')).status, 200);
});

test('observaciones: la IA lee el chat de lo que está en Hecho y anota lo que se pide, lo resuelto y lo repetido', async (t) => {
  // Cada lectura contesta lo siguiente de la cola; se anota qué se le pidió.
  const respuestas = [];
  const proveedor = await startProveedor(t, async (ruta, cuerpo) => {
    // El tipo del pendiente que se crea con una observación también lo elige la IA.
    if (/sin tipo/.test(cuerpo.system_instruction)) {
      return { json: { status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: '{"tipo":"feat"}' }] }] } };
    }
    const observaciones = respuestas.shift() ?? [];
    return { json: { status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify({ observaciones }) }] }] } };
  });
  const textoDe = (pedido) => (typeof pedido.cuerpo.input === 'string' ? pedido.cuerpo.input : pedido.cuerpo.input[0].text);
  const espera = (ms) => new Promise((listo) => setTimeout(listo, ms));
  const leidas = () => proveedor.pedidos.filter((p) => !/sin tipo/.test(p.cuerpo.system_instruction));
  const esperarPedidos = async (cuantos) => {
    for (let i = 0; i < 300 && leidas().length < cuantos; i++) await espera(10);
    assert.equal(leidas().length, cuantos);
    await espera(80);
  };
  const { data, entrarComo } = await startServer(t, { basesIA: { gemini: proveedor.url }, esperaObservacionesMs: 400, urlTablero: 'https://tablero.test/pendientes/' });
  const diego = await entrarComo('Diego');
  const franklin = await entrarComo('Favio');
  const { organizacion } = await diego.data('POST', '/organizaciones', { nombre: 'Mayugo', compartida: true });
  const { proyecto } = await diego.data('POST', '/proyectos', { nombre: '3i', organizacion_id: organizacion.id });
  const { pendiente } = await diego.data('POST', '', {
    texto: 'Tipo de cambio en 3i', proyecto_id: proyecto.id, perfil_id: diego.perfil.id, tipo: 'fix', revisores: [franklin.perfil.id],
  });
  const id = pendiente.id;
  const comentar = (quien, texto) => quien.data('POST', `/${id}/comentarios`, { texto });
  const observaciones = async () => (await diego.data('GET', `/${id}/observaciones`)).observaciones;

  // Sin IA configurada, nada; y en Haciendo tampoco se lee.
  await comentar(diego, 'Empiezo hoy');
  await data('PUT', '/ia', { proveedor: 'gemini', claves: { gemini: 'AIza-falsa-obs' } });
  await comentar(diego, 'Sigo con esto');
  await espera(150);
  assert.equal(proveedor.pedidos.length, 0);
  assert.equal((await diego.call('POST', `/${id}/observaciones`)).status, 422);

  // En Hecho: dos mensajes seguidos se leen juntos, una sola vez, un rato después del último.
  await diego.data('PATCH', `/${id}`, { estado: 'hecho' });
  await franklin.data('POST', `/${id}/aprobacion`);
  respuestas.push([
    { existente: null, titulo: 'Llevar a pagar después de iniciar sesión', detalle: 'Al elegir un plan e iniciar sesión, queda en el panel.', responsable: 'Diego',
      mensajes: ['m5'], estado: 'abierta', resuelta_en: null, pendiente: null, motivo: null },
    { existente: null, titulo: 'Mostrar el plan anual al actualizar', detalle: null, responsable: null,
      mensajes: ['m6'], estado: 'abierta', resuelta_en: null, pendiente: null, motivo: null },
    // Inventada: sale de un mensaje anterior a Hecho, no se anota.
    { existente: null, titulo: 'Empezar hoy', detalle: null, responsable: null, mensajes: ['m1'], estado: 'abierta', resuelta_en: null, pendiente: null, motivo: null },
  ]);
  const primero = await comentar(franklin, 'Cuando elijo un plan, luego inicio sesión y solo me lleva al panel');
  assert.equal((await diego.data('GET', `/${id}/observaciones`)).lectura, 'en_espera');
  await comentar(franklin, 'Y tampoco aparece en los planes para actualizar de mes a anual');
  await esperarPedidos(1);
  const pedido = textoDe(leidas()[0]);
  assert.match(leidas()[0].cuerpo.system_instruction, /observación/);
  assert.deepEqual(leidas()[0].cuerpo.response_format.schema.required, ['observaciones']);
  assert.match(pedido, /Pendiente #\d+: «Tipo de cambio en 3i»/);
  assert.match(pedido, /Proyecto: Mayugo › 3i/);
  assert.match(pedido, /Responsable: Diego/);
  assert.match(pedido, /Lo aprobaron: Favio/);
  assert.match(pedido, /\[m1\] .* · Diego \(antes de Hecho\): Empiezo hoy/);
  assert.match(pedido, /\[m3\] .* · Diego \(después de Hecho, pedido de revisión\): @Favio/);
  assert.match(pedido, /\[m4\] .* · Favio \(después de Hecho, aprobación\): 👍 Lo aprobé/);
  assert.match(pedido, /\[m5\] .* · Favio \(después de Hecho\): Cuando elijo un plan/);
  assert.match(pedido, /Observaciones ya anotadas:\n\(ninguna\)/);
  assert.doesNotMatch(pedido, /AIza/);
  let lista = await observaciones();
  assert.deepEqual(lista.map((o) => [o.titulo, o.estado, o.perfil_id]), [
    ['Llevar a pagar después de iniciar sesión', 'abierta', diego.perfil.id],
    ['Mostrar el plan anual al actualizar', 'abierta', null],
  ]);
  assert.deepEqual(lista[0].mensajes, [primero.comentario.id]);
  assert.equal(lista[0].origen[0].autor, 'Favio');
  // En la tarjeta, cuántas quedan abiertas; al responsable le llega el aviso.
  const tarjeta = (await diego.data('GET', '')).pendientes.find((p) => p.id === id);
  assert.equal(tarjeta.num_observaciones, 2);
  const { notificaciones } = await diego.data('GET', '/notificaciones');
  const aviso = notificaciones.find((n) => n.actividad.tipo === 'observaciones');
  assert.equal(aviso.actividad.autor, 'IA');
  assert.deepEqual(aviso.actividad.datos.nuevas, ['Llevar a pagar después de iniciar sesión', 'Mostrar el plan anual al actualizar']);

  // La segunda lectura recibe las ya anotadas; lo resuelto en el hilo queda resuelto y lo repetido no se duplica (por alias
  // o por título).
  respuestas.push([
    { existente: 'o1', titulo: 'Llevar a pagar después de iniciar sesión', detalle: 'otro detalle', responsable: null,
      mensajes: ['m5'], estado: 'resuelta', resuelta_en: 'm7', pendiente: null, motivo: 'Diego dice que ya redirige al pago.' },
    { existente: null, titulo: 'mostrar el plan ANUAL al actualizar', detalle: null, responsable: 'Favio',
      mensajes: ['m6', 'm8'], estado: 'abierta', resuelta_en: null, pendiente: null, motivo: null },
  ]);
  const arreglo = await comentar(diego, 'Listo, ahora después del login redirige al pago');
  await comentar(franklin, 'Lo del plan anual sigue sin salir');
  await esperarPedidos(2);
  assert.match(textoDe(leidas()[1]), /\[o1\] \(abierta\) Llevar a pagar después de iniciar sesión — Al elegir un plan/);
  lista = await observaciones();
  assert.equal(lista.length, 2);
  assert.deepEqual(lista.map((o) => [o.estado, o.mensajes.length]), [['resuelta', 1], ['abierta', 2]]);
  assert.equal(lista[0].resuelta_con, arreglo.comentario.id);
  assert.equal(lista[0].motivo, 'Diego dice que ya redirige al pago.');
  // El detalle y el responsable que ya tenía no cambian; el que faltaba, sí.
  assert.equal(lista[0].detalle, 'Al elegir un plan e iniciar sesión, queda en el panel.');
  assert.equal(lista[1].perfil_id, franklin.perfil.id);

  // Lo que decide una persona la IA no lo cambia, salvo que alguien lo vuelva a pedir después.
  const descartada = await franklin.data('PATCH', `/observaciones/${lista[1].id}`, { estado: 'descartada' });
  assert.equal(descartada.observacion.estado, 'descartada');
  assert.equal(descartada.observacion.decidido_por, franklin.perfil.id);
  const conAnual = [
    { existente: 'o1', titulo: 'x', detalle: null, responsable: null, mensajes: ['m5'], estado: 'resuelta', resuelta_en: 'm7', pendiente: null, motivo: null },
    { existente: 'o2', titulo: 'x', detalle: null, responsable: null, mensajes: ['m6', 'm8'], estado: 'abierta', resuelta_en: null, pendiente: null, motivo: null },
  ];
  respuestas.push(conAnual);
  await comentar(diego, 'Gracias');
  await esperarPedidos(3);
  assert.equal((await observaciones())[1].estado, 'descartada');
  respuestas.push([conAnual[0], { ...conAnual[1], mensajes: ['m6', 'm8', 'm10'] }]);
  await comentar(franklin, 'Insisto: falta lo del plan anual');
  await esperarPedidos(4);
  lista = await observaciones();
  assert.equal(lista[1].estado, 'abierta');
  assert.equal(lista[1].decidido_por, null);
  assert.deepEqual((await diego.data('GET', `/${id}/actividad`)).actividad.find((a) => a.tipo === 'observaciones').datos.reabiertas, ['Mostrar el plan anual al actualizar']);

  // Crear el pendiente de una observación: enlazado al original, en su proyecto, con sus revisores y los mensajes citados.
  const creado = await diego.data('POST', `/observaciones/${lista[1].id}/pendiente`, { texto: 'Plan anual en Actualizar', perfil_id: franklin.perfil.id });
  assert.equal(creado.pendiente.texto, 'Plan anual en Actualizar');
  assert.equal(creado.pendiente.proyecto_id, proyecto.id);
  assert.equal(creado.pendiente.perfil_id, franklin.perfil.id);
  assert.deepEqual(creado.pendiente.revisores, [franklin.perfil.id]);
  assert.equal(creado.observacion.estado, 'derivada');
  assert.equal(creado.observacion.derivado_numero, creado.pendiente.numero);
  const { pendiente: detalle } = await diego.data('GET', `/${creado.pendiente.id}`);
  const bloques = JSON.parse(detalle.descripcion);
  assert.equal(bloques[0].content[1].href, `https://tablero.test/pendientes/?p=${id}`);
  assert.deepEqual(bloques.filter((b) => b.type === 'quote').map((b) => b.content[0].text), [
    'Favio: Y tampoco aparece en los planes para actualizar de mes a anual', 'Favio: Lo del plan anual sigue sin salir', 'Favio: Insisto: falta lo del plan anual',
  ]);
  assert.equal((await diego.call('POST', `/observaciones/${lista[1].id}/pendiente`, {})).status, 409);
  assert.equal((await diego.call('PATCH', `/observaciones/${lista[1].id}`, { estado: 'descartada' })).status, 409);
  const derivada = (await diego.data('GET', `/${id}/actividad`)).actividad.find((a) => a.tipo === 'observacion' && a.datos.accion === 'derivada');
  assert.equal(derivada.datos.numero, creado.pendiente.numero);
  assert.equal((await diego.data('GET', '')).pendientes.find((p) => p.id === id).num_observaciones, 0);

  // La lectura siguiente ve el pendiente creado a partir de este.
  respuestas.push([]);
  assert.equal((await diego.call('POST', `/${id}/observaciones`)).status, 202);
  await esperarPedidos(5);
  assert.match(textoDe(leidas()[4]), new RegExp(`Creados a partir de este:\\n#${creado.pendiente.numero} «Plan anual en Actualizar» \\(Por hacer\\)`));
  assert.match(textoDe(leidas()[4]), new RegExp(`\\(ya tiene pendiente: #${creado.pendiente.numero}\\) Mostrar el plan anual`));

  // Todas las abiertas del tablero (para el MCP), y validaciones.
  const { observaciones: resueltas } = await diego.data('GET', '/observaciones?estado=resuelta');
  assert.deepEqual(resueltas.map((o) => [o.titulo, o.pendiente.numero]), [['Llevar a pagar después de iniciar sesión', pendiente.numero]]);
  assert.equal((await diego.call('GET', '/observaciones?estado=rara')).status, 422);
  assert.equal((await diego.call('PATCH', `/observaciones/${resueltas[0].id}`, { estado: 'derivada' })).status, 422);

  // Apagada la lectura automática, escribir no la dispara.
  await data('PUT', '/ia', { observaciones_automaticas: false });
  await comentar(franklin, 'Otra cosa más');
  await espera(200);
  assert.equal(leidas().length, 5);
});

test('IA: redacta mejor un borrador del chat o de la descripción, con el pendiente de contexto', async (t) => {
  const pedidos = [];
  const proveedor = await startProveedor(t, async (ruta, cuerpo) => {
    pedidos.push(cuerpo);
    const texto = cuerpo.input.includes('largo') ? 'x'.repeat(2500) : '@Junior, ¿puedes revisar el botón «Aceptar invitación»? Redirige a localhost.';
    return { json: { status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify({ texto }) }] }] } };
  });
  const { base, call, data, entrarComo } = await startServer(t, { basesIA: { gemini: proveedor.url } });
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const junior = await entrarComo('Junior');
  await data('PATCH', `/perfiles/${junior.perfil.id}`, { correo: 'junior@example.com', telefono: '+50688887777' });
  const { organizacion } = await diego.data('POST', '/organizaciones', { nombre: 'Mayugo', compartida: true });
  const { proyecto } = await diego.data('POST', '/proyectos', { nombre: 'Vendeizi', organizacion_id: organizacion.id });
  const { pendiente } = await diego.data('POST', '', { texto: 'Corregir la redirección del botón', perfil_id: junior.perfil.id, proyecto_id: proyecto.id });
  const descripcion = JSON.stringify([{ type: 'paragraph', content: [{ type: 'text', text: 'En el correo de invitación el botón lleva a localhost.' }], children: [] }]);
  await diego.data('PATCH', `/${pendiente.id}`, { descripcion });
  await favio.data('POST', `/${pendiente.id}/comentarios`, { texto: 'Ya lo vi en staging' });
  const redactar = (quien, cuerpo) => quien.call('POST', '/ia/redactar', cuerpo);

  assert.equal((await (await redactar(diego, { texto: 'hola', donde: 'chat', pendiente_id: pendiente.id })).json()).error, 'ia_no_configurada');
  await data('PUT', '/ia', { proveedor: 'gemini', claves: { gemini: 'AIza-falsa-redactar' } });

  const res = await redactar(diego, { texto: '  dile a junior que lo revise  ', donde: 'chat', pendiente_id: pendiente.id });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { redaccion: { texto: '@Junior, ¿puedes revisar el botón «Aceptar invitación»? Redirige a localhost.' } });
  const [chat] = pedidos;
  assert.equal(chat.input, 'dile a junior que lo revise');
  for (const parte of ['mensaje del chat', '«Corregir la redirección del botón», proyecto Mayugo › Vendeizi, estado pendiente, responsable Junior',
    'Descripción (el principio): En el correo de invitación el botón lleva a localhost.', 'Favio: Ya lo vi en staging']) {
    assert.ok(chat.system_instruction.includes(parte), parte);
  }
  assert.match(chat.system_instruction, /Personas: (?=.*Diego)(?=.*Favio)(?=.*Junior)/);
  // Nunca correos ni teléfonos.
  assert.ok(!/junior@example|88887777/.test(JSON.stringify(chat)));

  assert.ok(!chat.system_instruction.includes('[mm:ss]'), 'en el chat no hay marcas de tiempo');

  // En la descripción puede usar Markdown, marcas de tiempo de sus videos (van sus nombres) y no van los mensajes del chat.
  // Lo que vuelve se recorta: 2000 en el chat.
  const VIDEO = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from('ftypisom'), Buffer.alloc(12)]);
  await fetch(`${base}/api/pendientes/${pendiente.id}/archivos`, {
    method: 'POST', headers: { ...diego.headers, 'X-Nombre-Archivo': encodeURIComponent('Reunión con el cliente.mp4') }, body: VIDEO,
  });
  await redactar(diego, { texto: 'pasos para probar', donde: 'descripcion', pendiente_id: pendiente.id });
  assert.ok(pedidos[1].system_instruction.includes('Markdown') && !pedidos[1].system_instruction.includes('Ya lo vi'));
  assert.ok(pedidos[1].system_instruction.includes('[mm:ss–mm:ss]'));
  assert.ok(pedidos[1].system_instruction.includes('Videos y audios adjuntos: Reunión con el cliente.mp4'));
  assert.equal((await diego.data('POST', '/ia/redactar', { texto: 'algo largo', donde: 'chat', pendiente_id: pendiente.id })).redaccion.texto.length, 2000);
  assert.equal((await diego.data('POST', '/ia/redactar', { texto: 'algo largo', donde: 'descripcion', pendiente_id: pendiente.id })).redaccion.texto.length, 2500);

  assert.equal((await diego.data('POST', '/ia/redactar', { texto: 'hola', donde: 'titulo', pendiente_id: pendiente.id })).error, 'donde_invalido');
  assert.equal((await diego.data('POST', '/ia/redactar', { texto: '   ', donde: 'chat', pendiente_id: pendiente.id })).error, 'texto_ia_invalido');
  assert.equal((await diego.data('POST', '/ia/redactar', { texto: 'x'.repeat(4001), donde: 'chat', pendiente_id: pendiente.id })).error, 'texto_ia_invalido');
  // Lo que no se ve no se redacta (ni deja saber que existe).
  const { organizacion: privada } = await favio.data('POST', '/organizaciones', { nombre: 'Lo mío', compartida: false });
  const { proyecto: suyo } = await favio.data('POST', '/proyectos', { nombre: 'Secreto', organizacion_id: privada.id });
  const { pendiente: ajeno } = await favio.data('POST', '', { texto: 'Privado', proyecto_id: suyo.id });
  assert.equal((await redactar(diego, { texto: 'hola', donde: 'chat', pendiente_id: ajeno.id })).status, 404);
  // (El pendiente privado se creó sin tipo y la IA eligió uno: ese pedido no es de redactar.)
  assert.equal(pedidos.filter((p) => p.response_format.schema.required.join() === 'texto').length, 4);
});

test('IA: "Escribir con IA" puede usar otro proveedor y modelo que el resto', async (t) => {
  const proveedor = await startProveedor(t, (ruta, cuerpo) => {
    // Como OpenAI: los modelos que no razonan no aceptan cuánto razonar.
    if (ruta === '/v1/responses' && cuerpo.model === 'gpt-4.1-mini' && cuerpo.reasoning) {
      return { status: 400, json: { error: { message: "Unsupported parameter: 'reasoning.effort' is not supported with this model.", type: 'invalid_request_error', param: 'reasoning.effort', code: 'unsupported_parameter' } } };
    }
    if (ruta === '/v1/responses') return { json: { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: JSON.stringify({ texto: 'Desde OpenAI' }) }] }] } };
    const texto = JSON.stringify({ texto: 'Desde Gemini', pendientes: [] });
    return { json: { status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: texto }] }] } };
  });
  const { data, entrarComo } = await startServer(t, { basesIA: { gemini: proveedor.url, openai: proveedor.url } });
  const diego = await entrarComo('Diego');
  const { pendiente } = await diego.data('POST', '', { texto: 'Algo', tipo: 'chore' });
  const redactar = async () => (await diego.data('POST', '/ia/redactar', { texto: 'hola', donde: 'chat', pendiente_id: pendiente.id }));

  // Solo para redactar: no hace falta haber elegido la IA del equipo.
  const { ia } = await data('PUT', '/ia', { claves: { openai: 'sk-falsa-redactar' }, redaccion: { proveedor: 'openai', modelo: 'gpt-6-chispa' } });
  assert.deepEqual([ia.lista, ia.redaccion], [false, { proveedor: 'openai', modelo: 'gpt-6-chispa', lista: true }]);
  assert.equal((await redactar()).redaccion.texto, 'Desde OpenAI');
  const alOpenAI = proveedor.pedidos.at(-1);
  assert.deepEqual([alOpenAI.ruta, alOpenAI.cuerpo.model, alOpenAI.headers.authorization], ['/v1/responses', 'gpt-6-chispa', 'Bearer sk-falsa-redactar']);
  // Redactar no necesita razonar mucho: así contesta antes.
  assert.deepEqual(alOpenAI.cuerpo.reasoning, { effort: 'low' });

  // Un modelo que no razona: se vuelve a pedir sin eso, y la próxima vez ya no se intenta.
  await data('PUT', '/ia', { redaccion: { proveedor: 'openai', modelo: 'gpt-4.1-mini' } });
  const antes = proveedor.pedidos.length;
  assert.equal((await redactar()).redaccion.texto, 'Desde OpenAI');
  assert.equal((await redactar()).redaccion.texto, 'Desde OpenAI');
  assert.deepEqual(proveedor.pedidos.slice(antes).map((p) => Boolean(p.cuerpo.reasoning)), [true, false, false]);
  await data('PUT', '/ia', { redaccion: { proveedor: 'openai', modelo: 'gpt-6-chispa' } });

  // Lo demás sigue con la del equipo; cambiarla no toca la de redactar.
  await data('PUT', '/ia', { proveedor: 'gemini', claves: { gemini: 'AIza-falsa-equipo' }, modelos: { openai: 'gpt-6-astra' } });
  await diego.data('POST', '/ia/sugerir', { texto: 'algo' });
  assert.equal(proveedor.pedidos.at(-1).ruta, '/v1beta/interactions');
  assert.equal((await redactar()).redaccion.texto, 'Desde OpenAI');
  assert.equal(proveedor.pedidos.at(-1).cuerpo.model, 'gpt-6-chispa');

  // Sin la clave de su proveedor no redacta (aunque la del equipo sí tenga), y lo dice.
  const { ia: sinClave } = await data('PUT', '/ia', { claves: { openai: null } });
  assert.equal(sinClave.redaccion.lista, false);
  assert.equal((await redactar()).error, 'ia_sin_clave');

  // null: vuelve a usar la del equipo.
  assert.equal((await data('PUT', '/ia', { redaccion: null })).ia.redaccion, null);
  assert.equal((await redactar()).redaccion.texto, 'Desde Gemini');
  assert.equal(proveedor.pedidos.at(-1).cuerpo.model, 'gemini-3.5-flash-lite');
});

test('cada persona elige su fuente y su tamaño de letra, y le llegan con /yo', async (t) => {
  const { data, entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');

  assert.deepEqual(await diego.data('PUT', '/yo/apariencia', { fuente: 'atkinson', tamano: 112 }), { apariencia: { fuente: 'atkinson', tamano: 112 } });
  assert.deepEqual((await diego.data('GET', '/yo')).usuario.apariencia, { fuente: 'atkinson', tamano: 112 });
  // Es de cada uno: Favio sigue con la de siempre, y la cuenta del equipo tiene la suya.
  assert.equal((await favio.data('GET', '/yo')).usuario.apariencia, null);
  await data('PUT', '/yo/apariencia', { fuente: 'serif', tamano: 90 });
  assert.deepEqual((await data('GET', '/yo')).usuario.apariencia, { fuente: 'serif', tamano: 90 });
  assert.deepEqual((await diego.data('GET', '/yo')).usuario.apariencia, { fuente: 'atkinson', tamano: 112 });

  for (const malo of [{ fuente: 'comic-sans', tamano: 100 }, { fuente: 'inter', tamano: 200 }, { fuente: 'inter', tamano: 99.5 }, { fuente: 'inter' }, {}]) {
    assert.equal((await diego.data('PUT', '/yo/apariencia', malo)).error, 'apariencia_invalida', JSON.stringify(malo));
  }
  assert.equal((await diego.call('GET', '/yo/apariencia')).status, 405);
});

test('IA: «Crear con IA» queda trabajando en el servidor y se pregunta hasta que termina', async (t) => {
  let soltar;
  const proveedor = await startProveedor(t, async (ruta, cuerpo) => {
    // Tarda lo que diga la prueba: más de lo que nginx espera una respuesta.
    await new Promise((listo) => { soltar = listo; });
    if (cuerpo.input.includes('falla')) return { status: 400, json: { error: { code: 400, message: 'API key not valid.', status: 'INVALID_ARGUMENT', details: [{ reason: 'API_KEY_INVALID' }] } } };
    const propuesta = { pendientes: [{ titulo: 'Revisar el login', detalle: null, responsable: 'Diego', proyecto: null, etiquetas: [], tipo: 'fix', estado: 'pendiente', imagenes: [] }] };
    return { json: { status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify(propuesta) }] }] } };
  });
  const { data, entrarComo } = await startServer(t, { basesIA: { gemini: proveedor.url } });
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  await data('PUT', '/ia', { proveedor: 'gemini', claves: { gemini: 'AIza-falsa-trabajo' } });
  const esperarPedido = async (cuantos) => { while (proveedor.pedidos.length < cuantos) await new Promise((listo) => setTimeout(listo, 10)); };

  const empezado = await diego.call('POST', '/ia/sugerir?trabajo', { texto: 'el login no deja entrar' });
  assert.equal(empezado.status, 202);
  const { trabajo } = await empezado.json();
  await esperarPedido(1);
  assert.deepEqual(await diego.data('GET', `/ia/sugerir/${trabajo}`), { estado: 'pensando' });
  // Es de quien lo pidió.
  assert.equal((await favio.call('GET', `/ia/sugerir/${trabajo}`)).status, 404);
  soltar();
  let listo;
  do listo = await diego.data('GET', `/ia/sugerir/${trabajo}`); while (listo.estado === 'pensando');
  assert.deepEqual(listo.sugerencias.map((s) => [s.texto, s.perfil_id, s.tipo]), [['Revisar el login', diego.perfil.id, 'fix']]);
  // El resultado se entrega una vez.
  assert.equal((await diego.call('GET', `/ia/sugerir/${trabajo}`)).status, 404);

  // Si la IA falla, la pregunta siguiente trae el error con lo que dijo el proveedor.
  const { trabajo: otro } = await diego.data('POST', '/ia/sugerir?trabajo', { texto: 'esto falla' });
  await esperarPedido(2);
  soltar();
  let fallo;
  do fallo = await diego.call('GET', `/ia/sugerir/${otro}`); while ((await fallo.clone().json()).estado === 'pensando');
  assert.equal(fallo.status, 422);
  assert.equal((await fallo.json()).error, 'ia_clave_invalida');

  // Lo que se valida antes (sin texto) responde al momento, como siempre.
  assert.equal((await diego.call('POST', '/ia/sugerir?trabajo', { texto: '' })).status, 422);
  assert.equal((await diego.call('GET', '/ia/sugerir/00000000-0000-0000-0000-000000000000')).status, 404);
});

test('IA: reescribe lo seleccionado, con una indicación si viene', async (t) => {
  const pedidos = [];
  const proveedor = await startProveedor(t, async (ruta, cuerpo) => {
    pedidos.push(cuerpo);
    return { json: { status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify({ texto: 'Más corto' }) }] }] } };
  });
  const { data, entrarComo } = await startServer(t, { basesIA: { gemini: proveedor.url } });
  const diego = await entrarComo('Diego');
  await data('PUT', '/ia', { proveedor: 'gemini', claves: { gemini: 'AIza-falsa-seleccion' } });
  const { pendiente } = await diego.data('POST', '', { texto: 'Algo', tipo: 'chore' });
  const redactar = (extra) => diego.data('POST', '/ia/redactar', { texto: 'el texto que se seleccionó', donde: 'descripcion', pendiente_id: pendiente.id, ...extra });

  assert.equal((await redactar({ seleccion: true, indicacion: '  más corto  ' })).redaccion.texto, 'Más corto');
  const [conIndicacion] = pedidos;
  assert.equal(conIndicacion.input, 'el texto que se seleccionó');
  assert.match(conIndicacion.system_instruction, /fragmento que la persona seleccionó/);
  assert.match(conIndicacion.system_instruction, /siguiendo esta indicación de la persona: «más corto»/);
  // Sin indicación: solo mejorarlo. Y lo de siempre no lleva nada de esto.
  await redactar({ seleccion: true });
  assert.ok(pedidos[1].system_instruction.includes('fragmento') && !pedidos[1].system_instruction.includes('indicación de la persona'));
  await redactar({});
  assert.ok(!pedidos[2].system_instruction.includes('fragmento'));

  assert.equal((await redactar({ seleccion: 'sí' })).error, 'seleccion_invalida');
  assert.equal((await redactar({ indicacion: 'x'.repeat(301) })).error, 'indicacion_invalida');
  assert.equal((await redactar({ indicacion: 5 })).error, 'indicacion_invalida');
});

test('IA: los errores del proveedor se traducen y no repiten la clave', async (t) => {
  let respuesta;
  const proveedor = await startProveedor(t, () => respuesta);
  const { call, data } = await startServer(t, { basesIA: { gemini: proveedor.url, openai: proveedor.url, openrouter: proveedor.url } });
  const clave = 'sk-muy-secreta-9999';
  await data('PUT', '/ia', { proveedor: 'openai', claves: { openai: clave } });
  const sugerir = async () => {
    const res = await call('POST', '/ia/sugerir', { texto: 'algo' });
    return { status: res.status, ...(await res.json()) };
  };

  respuesta = { status: 401, json: { error: { message: `Incorrect API key provided: ${clave}`, code: 'invalid_api_key' } } };
  assert.deepEqual(await sugerir(), { status: 422, error: 'ia_clave_invalida' });
  respuesta = { status: 429, json: { error: { message: 'Rate limit reached' } } };
  assert.deepEqual(await sugerir(), { status: 429, error: 'ia_limite', detalle: 'Rate limit reached' });
  respuesta = { status: 500, json: { error: { message: `Algo raro con ${clave}` } } };
  const fallo = await sugerir();
  assert.equal(fallo.error, 'ia_fallo');
  assert.ok(!fallo.detalle.includes('secreta'));
  respuesta = { json: { status: 'completed', output: [{ type: 'message', content: [{ type: 'refusal', refusal: 'No puedo' }] }] } };
  assert.equal((await sugerir()).error, 'ia_se_nego');
  respuesta = { json: { status: 'completed', output: [{ type: 'message', content: [{ type: 'output_text', text: 'no es json' }] }] } };
  assert.equal((await sugerir()).error, 'ia_respuesta_invalida');
  // Un modelo que no lee imágenes (así lo dice OpenRouter, con 404).
  respuesta = { status: 404, json: { error: { message: 'No endpoints found that support image input' } } };
  assert.equal((await sugerir()).error, 'ia_sin_imagenes');
  respuesta = { status: 400, json: { error: { message: 'Invalid content type. image_url is only supported by certain models.' } } };
  assert.equal((await sugerir()).error, 'ia_sin_imagenes');
});

test('IA: dice qué imágenes son de cada pendiente; con uno solo, se lleva todas', async (t) => {
  let pendientes;
  const proveedor = await startProveedor(t, () => ({
    json: { status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify({ pendientes }) }] }] },
  }));
  const { data } = await startServer(t, { basesIA: { gemini: proveedor.url, openai: proveedor.url, openrouter: proveedor.url } });
  await data('PUT', '/ia', { proveedor: 'gemini', claves: { gemini: 'AIza-falsa' } });
  const base = { detalle: null, responsable: null, proyecto: null, etiquetas: [], tipo: null, estado: 'pendiente' };
  const png = { datos: PNG.toString('base64') };
  const sugerir = async (cantidad) => (await data('POST', '/ia/sugerir', { texto: 'mira', imagenes: Array(cantidad).fill(png) })).sugerencias;

  // Números de 1 en adelante → posiciones desde 0; los que no existen se ignoran y no se repiten.
  pendientes = [{ ...base, titulo: 'Uno', imagenes: [2, 9, 0, 2] }, { ...base, titulo: 'Dos', imagenes: [] }, { ...base, titulo: 'Tres', imagenes: [1, 3] }];
  assert.deepEqual((await sugerir(3)).map((s) => s.imagenes), [[1], [], [0, 2]]);
  // Una sola tarea sin imágenes elegidas: todas son suyas. Si eligió alguna, solo esas.
  pendientes = [{ ...base, titulo: 'Única', imagenes: [] }];
  assert.deepEqual((await sugerir(2))[0].imagenes, [0, 1]);
  pendientes = [{ ...base, titulo: 'Única', imagenes: [2] }];
  assert.deepEqual((await sugerir(2))[0].imagenes, [1]);
  // Sin imágenes enviadas no hay nada que adjuntar, diga lo que diga la IA.
  assert.deepEqual((await data('POST', '/ia/sugerir', { texto: 'sin imágenes' })).sugerencias[0].imagenes, []);
});

test('lo nuevo va arriba, tenga o no responsable; al asignar un pendiente va al final de la cola de su columna', async (t) => {
  const { entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const columna = async (estado) => (await diego.data('GET')).pendientes.filter((p) => p.estado === estado).map((p) => p.texto);
  const crear = async (texto, extra = {}) => (await diego.data('POST', '', { texto, ...extra })).pendiente;
  const a = await crear('A');
  await crear('Hecho', { estado: 'hecho' });
  const b = await crear('B');
  const c = await crear('C');
  assert.deepEqual(await columna('pendiente'), ['C', 'B', 'A']);

  // Creado ya con responsable: arriba también.
  const d = await crear('D', { perfil_id: favio.perfil.id });
  assert.deepEqual(await columna('pendiente'), ['D', 'C', 'B', 'A']);
  // Asignar uno que estaba arriba lo manda al final; volver a mandar el mismo responsable o quitarlo no lo mueve.
  await diego.data('PATCH', `/${c.id}`, { perfil_id: favio.perfil.id });
  assert.deepEqual(await columna('pendiente'), ['D', 'B', 'A', 'C']);
  await diego.data('PATCH', `/${d.id}`, { perfil_id: favio.perfil.id, texto: 'D2' });
  await diego.data('PATCH', `/${a.id}`, { perfil_id: null });
  assert.deepEqual(await columna('pendiente'), ['D2', 'B', 'A', 'C']);
  // Reasignar a otra persona también, y en la columna a la que va si cambia de estado a la vez.
  await diego.data('PATCH', `/${d.id}`, { perfil_id: diego.perfil.id });
  assert.deepEqual(await columna('pendiente'), ['B', 'A', 'C', 'D2']);
  await diego.data('PATCH', `/${b.id}`, { perfil_id: favio.perfil.id, estado: 'hecho' });
  assert.deepEqual(await columna('hecho'), ['Hecho', 'B']);
  // Pasarlo a otra persona: vuelve a Por hacer, al final.
  await diego.data('POST', `/${b.id}/traspaso`, { perfil_id: diego.perfil.id });
  assert.deepEqual(await columna('pendiente'), ['A', 'C', 'D2', 'B']);
});

test('escribir la descripción enseguida de crearlo es parte de crearlo; después sí queda en el historial', async (t) => {
  const { entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const { pendiente } = await diego.data('POST', '', { texto: 'Con imágenes' });
  const descripcion = JSON.stringify([{ type: 'paragraph', content: [{ type: 'text', text: 'Mira la captura', styles: {} }] }]);
  await diego.data('PATCH', `/${pendiente.id}`, { descripcion });
  const tipos = async () => (await diego.data('GET', `/${pendiente.id}/actividad`)).actividad.map((a) => `${a.autor}:${a.tipo}`);
  assert.deepEqual(await tipos(), ['Diego:creado']);
  // Si la edita otra persona, sí.
  await favio.data('PATCH', `/${pendiente.id}`, { descripcion: JSON.stringify([]) });
  assert.deepEqual(await tipos(), ['Favio:descripcion', 'Diego:creado']);
});

test('cambios en tiempo real: avisa a las otras pestañas lo que cambió, sin colar lo privado', async (t) => {
  const { base, data, entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const { organizacion } = await diego.data('POST', '/organizaciones', { nombre: 'Personal', compartida: false });
  const { proyecto } = await diego.data('POST', '/proyectos', { nombre: 'Casa', organizacion_id: organizacion.id });
  const { pendiente: privado } = await diego.data('POST', '', { texto: 'Pagar luz', proyecto_id: proyecto.id });
  const { pendiente: compartido } = await diego.data('POST', '', { texto: 'Login' });

  const cambiar = async () => {
    await diego.data('PATCH', `/${privado.id}`, { texto: 'Pagar agua' });
    await diego.data('POST', `/${compartido.id}/comentarios`, { texto: 'listo' });
    await data('POST', '/etiquetas', { nombre: 'Sprint 1' });
  };
  const deFavio = await leerEventos(base, favio.headers, { cantidad: 2, alConectar: cambiar });
  assert.deepEqual(deFavio, [{ tipo: 'comentarios', pendiente_id: compartido.id }, { tipo: 'catalogo' }]);

  // La misma pestaña que hace el cambio no se avisa a sí misma; otra pestaña del mismo perfil sí.
  const llamarComo = (cliente) => fetch(`${base}/api/pendientes/${compartido.id}`, {
    method: 'PATCH',
    headers: { ...diego.headers, 'Content-Type': 'application/json', 'X-Cliente': cliente },
    body: JSON.stringify({ estado: 'haciendo' }),
  });
  const propios = await leerEventos(base, diego.headers, { cliente: 'pestana-1', esperaMs: 600, alConectar: () => llamarComo('pestana-1') });
  assert.deepEqual(propios, []);
  const otraPestana = await leerEventos(base, diego.headers, { cliente: 'pestana-2', alConectar: () => llamarComo('pestana-1') });
  assert.deepEqual(otraPestana, [{ tipo: 'pendientes', pendiente_id: compartido.id }]);

  assert.equal((await fetch(`${base}/api/pendientes/eventos`)).status, 401);
});

// Las notas privadas: Diego tiene su correo en NOTAS_CORREOS. Favio también, para ver que cada quien ve solo lo suyo.
async function conNotas(t, opciones = {}) {
  const servidor = await startServer(t, { notasCorreos: 'Diego@Ejemplo.com, favio@ejemplo.com', ...opciones });
  const diego = await servidor.entrarComo('Diego');
  const favio = await servidor.entrarComo('Favio');
  const junior = await servidor.entrarComo('Junior');
  assert.equal((await diego.call('PATCH', `/perfiles/${diego.perfil.id}`, { correo: 'diego@ejemplo.com' })).status, 200);
  assert.equal((await favio.call('PATCH', `/perfiles/${favio.perfil.id}`, { correo: 'favio@ejemplo.com' })).status, 200);
  assert.equal((await junior.call('PATCH', `/perfiles/${junior.perfil.id}`, { correo: 'junior@ejemplo.com' })).status, 200);
  // Para mandar el cuerpo tal cual (imágenes y partes de un recurso).
  const subir = (quien, ruta, cuerpo, headers = {}) => fetch(`${servidor.base}/api/pendientes${ruta}`, { method: 'POST', headers: { ...quien.headers, ...headers }, body: cuerpo });
  return { ...servidor, diego, favio, junior, subir };
}

const documento = (...textos) => JSON.stringify(textos.map((text) => ({ type: 'paragraph', content: [{ type: 'text', text }], children: [] })));

test('valida cursos y notas', () => {
  assert.deepEqual(parseCurso({ nombre: '  Cálculo II ', icono: ' 📐 ' }), { nombre: 'Cálculo II', icono: '📐' });
  assert.deepEqual(parseCurso({ icono: '🧪' }, { partial: true }), { icono: '🧪' });
  assert.throws(() => parseCurso({ nombre: '' }), /nombre_curso_invalido/);
  assert.throws(() => parseCurso({ nombre: 'x'.repeat(81) }), /nombre_curso_invalido/);
  assert.throws(() => parseCurso({ nombre: 'A', icono: '' }), /icono_invalido/);
  assert.throws(() => parseCurso({ nombre: 'A', icono: 'x'.repeat(17) }), /icono_invalido/);
  assert.deepEqual(parseNota({}), { titulo: '' });
  assert.deepEqual(parseNota({ titulo: '  Clase   1 ' }), { titulo: 'Clase 1' });
  assert.deepEqual(parseNota({ contenido: '[]' }, { partial: true }), { contenido: '[]' });
  assert.throws(() => parseNota({ titulo: 'x'.repeat(201) }), /titulo_nota_invalido/);
  assert.throws(() => parseNota({ contenido: '{}' }, { partial: true }), /contenido_nota_invalido/);
  assert.throws(() => parseNota({ contenido: 'no es json' }, { partial: true }), /contenido_nota_invalido/);
  assert.throws(() => parseNota({ curso_id: '' }, { partial: true }), /curso_invalido/);
  assert.equal(extractoDe('La derivada de una función mide su cambio', 'funcion'), 'La derivada de una función mide su cambio');
  assert.equal(extractoDe(`${'a'.repeat(100)} integral ${'b'.repeat(300)}`, 'integral').startsWith('…'), true);
});

test('notas: solo las tiene quien entra con su perfil y su correo está en la lista; para los demás no existen', async (t) => {
  const { base, call, data, diego, favio, junior } = await conNotas(t);
  assert.equal((await diego.data('GET', '/yo')).usuario.notas, true);
  assert.equal((await junior.data('GET', '/yo')).usuario.notas, false);
  assert.equal((await data('GET', '/yo')).usuario.notas, false);

  const { curso } = await diego.data('POST', '/notas/cursos', { nombre: 'Cálculo II', icono: '📐' });
  assert.equal(curso.icono, '📐');
  const { nota } = await diego.data('POST', `/notas/cursos/${curso.id}/notas`, { titulo: 'Integrales por partes' });
  assert.equal(nota.curso_id, curso.id);
  const contenido = documento('La fórmula es ∫u dv = uv − ∫v du.', 'Ecuación de ejemplo con logaritmos.');
  assert.equal((await diego.call('PATCH', `/notas/${nota.id}`, { contenido })).status, 200);
  assert.equal((await diego.data('GET', `/notas/${nota.id}`)).nota.contenido, contenido);
  const arbol = await diego.data('GET', '/notas');
  assert.deepEqual(arbol.cursos.map((c) => c.nombre), ['Cálculo II']);
  assert.deepEqual(arbol.notas.map((n) => n.titulo), ['Integrales por partes']);
  assert.deepEqual(arbol.recursos, []);
  // Se busca sin tildes ni mayúsculas, en el título y en el texto.
  const { notas: halladas } = await diego.data('GET', `/notas/buscar?q=${encodeURIComponent('ecuacion LOGARITMOS')}`);
  assert.deepEqual(halladas.map((n) => n.id), [nota.id]);
  assert.match(halladas[0].extracto, /Ecuación de ejemplo/);
  assert.deepEqual((await diego.data('GET', '/notas/buscar?q=derivadas')).notas, []);

  // La cuenta del equipo y un perfil sin el correo en la lista no las ven, ni lo que hay dentro.
  for (const [quien, headers] of [['equipo', { Authorization: auth }], ['junior', junior.headers]]) {
    for (const [method, ruta] of [['GET', '/notas'], ['GET', `/notas/${nota.id}`], ['GET', '/notas/buscar?q=ecuacion'], ['POST', '/notas/cursos'],
      ['PATCH', `/notas/${nota.id}`], ['DELETE', `/notas/cursos/${curso.id}`]]) {
      assert.equal((await call(method, ruta, method === 'GET' || method === 'DELETE' ? undefined : { nombre: 'X' }, headers)).status, 404, `${quien} ${method} ${ruta}`);
    }
  }
  // Favio también tiene notas, pero solo las suyas.
  assert.deepEqual(await favio.data('GET', '/notas'), { cursos: [], notas: [], recursos: [] });
  assert.equal((await favio.call('GET', `/notas/${nota.id}`)).status, 404);
  assert.equal((await favio.call('PATCH', `/notas/${nota.id}`, { titulo: 'Mía' })).status, 404);
  assert.equal((await favio.call('DELETE', `/notas/${nota.id}`)).status, 404);
  assert.equal((await favio.call('POST', `/notas/cursos/${curso.id}/notas`, {})).status, 404);
  assert.equal((await favio.call('PATCH', `/notas/cursos/${curso.id}`, { nombre: 'Mío' })).status, 404);
  assert.deepEqual((await favio.data('GET', '/notas/buscar?q=ecuacion')).notas, []);
  // Tampoco puede mover una nota suya a un curso ajeno.
  const { curso: deFavio } = await favio.data('POST', '/notas/cursos', { nombre: 'Inglés' });
  const { nota: suya } = await favio.data('POST', `/notas/cursos/${deFavio.id}/notas`, {});
  assert.equal(suya.titulo, '');
  assert.equal((await favio.data('PATCH', `/notas/${suya.id}`, { curso_id: curso.id })).error, 'curso_invalido');
  assert.equal((await diego.data('PATCH', `/notas/${nota.id}`, { curso_id: deFavio.id })).error, 'curso_invalido');

  // Si Diego cambia su correo por uno que no está en la lista, deja de verlas (y siguen ahí si lo vuelve a poner).
  await diego.call('PATCH', `/perfiles/${diego.perfil.id}`, { correo: 'otro@ejemplo.com' });
  assert.equal((await diego.call('GET', '/notas')).status, 404);
  await diego.call('PATCH', `/perfiles/${diego.perfil.id}`, { correo: 'DIEGO@ejemplo.com' });
  assert.equal((await diego.data('GET', '/notas')).notas.length, 1);

  // Un perfil con notas no se puede borrar sin borrarlas antes.
  assert.equal((await diego.data('DELETE', `/perfiles/${diego.perfil.id}`)).error, 'perfil_con_notas');

  // Nada de esto viaja por los cambios en tiempo real.
  const cambiar = async () => {
    await diego.data('POST', `/notas/cursos/${curso.id}/notas`, { titulo: 'Clase 2' });
    await diego.data('PATCH', `/notas/cursos/${curso.id}`, { nombre: 'Cálculo 2' });
  };
  assert.deepEqual(await leerEventos(base, favio.headers, { esperaMs: 600, alConectar: cambiar }), []);
  assert.deepEqual(await leerEventos(base, diego.headers, { cliente: 'otra', esperaMs: 600, alConectar: cambiar }), []);

  // Sin NOTAS_CORREOS nadie las tiene.
  const sinLista = await startServer(t);
  const otro = await sinLista.entrarComo('Diego');
  await otro.call('PATCH', `/perfiles/${otro.perfil.id}`, { correo: 'diego@ejemplo.com' });
  assert.equal((await otro.data('GET', '/yo')).usuario.notas, false);
  assert.equal((await otro.call('GET', '/notas')).status, 404);
});

test('notas: las imágenes son de su dueño y se borran cuando ninguna nota las usa', async (t) => {
  const { call, diego, favio, subir } = await conNotas(t, { graciaImagenesMs: 0 });
  const { curso } = await diego.data('POST', '/notas/cursos', { nombre: 'Química' });
  const { nota: primera } = await diego.data('POST', `/notas/cursos/${curso.id}/notas`, { titulo: 'Enlaces' });
  const { nota: segunda } = await diego.data('POST', `/notas/cursos/${curso.id}/notas`, { titulo: 'Repaso' });
  const res = await subir(diego, `/notas/${primera.id}/imagenes`, PNG, { 'Content-Type': 'image/png' });
  assert.equal(res.status, 201);
  const { imagen } = await res.json();
  assert.equal(imagen.url, `/api/pendientes/notas/imagenes/${imagen.id}`);
  assert.equal((await subir(diego, `/notas/${primera.id}/imagenes`, Buffer.from('<svg/>'))).status, 415);
  assert.equal((await subir(favio, `/notas/${primera.id}/imagenes`, PNG)).status, 404);

  const ver = (quien) => call('GET', `/notas/imagenes/${imagen.id}`, undefined, quien.headers);
  const vista = await ver(diego);
  assert.equal(vista.status, 200);
  assert.equal(vista.headers.get('content-type'), 'image/png');
  assert.deepEqual(Buffer.from(await vista.arrayBuffer()), PNG);
  assert.equal((await ver(favio)).status, 404);
  assert.equal((await call('GET', `/notas/imagenes/${imagen.id}`)).status, 404);

  // Copiada a otra nota sigue viva aunque se quite (o se borre) la primera.
  const conImagen = JSON.stringify([{ type: 'image', props: { url: imagen.url }, children: [] }]);
  await diego.data('PATCH', `/notas/${primera.id}`, { contenido: conImagen });
  await diego.data('PATCH', `/notas/${segunda.id}`, { contenido: conImagen });
  await diego.data('DELETE', `/notas/${primera.id}`);
  assert.equal((await ver(diego)).status, 200);
  await diego.data('PATCH', `/notas/${segunda.id}`, { contenido: documento('Sin imagen') });
  assert.equal((await ver(diego)).status, 404);
});

test('notas: los recursos se suben por partes, en orden, y se abren con su tipo', async (t) => {
  const { base, dataDir, diego, favio, subir } = await conNotas(t);
  const { curso } = await diego.data('POST', '/notas/cursos', { nombre: 'Física', icono: '🧲' });
  const pdf = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(3000, 0x41), Buffer.from('\n%%EOF\n')]);
  const partes = [pdf.subarray(0, 1000), pdf.subarray(1000, 2000), pdf.subarray(2000)];
  const nombre = encodeURIComponent('Guía de ejercicios.pdf');

  const primera = await subir(diego, `/notas/cursos/${curso.id}/recursos`, partes[0], { 'X-Nombre-Archivo': nombre, 'X-Tamano': String(pdf.length) });
  assert.equal(primera.status, 201);
  const { recurso } = await primera.json();
  assert.equal(recurso.nombre, 'Guía de ejercicios.pdf');
  assert.equal(recurso.tipo, 'application/pdf');
  assert.equal(recurso.subido, 1000);
  // A medias no aparece ni se abre.
  assert.deepEqual((await diego.data('GET', '/notas')).recursos, []);
  assert.equal((await diego.call('GET', `/notas/recursos/${recurso.id}`)).status, 404);
  // Una parte fuera de orden, o de otro perfil, no entra.
  assert.equal((await subir(diego, `/notas/recursos/${recurso.id}/partes?desde=2000`, partes[2])).status, 409);
  assert.equal((await subir(favio, `/notas/recursos/${recurso.id}/partes?desde=1000`, partes[1])).status, 404);
  assert.equal((await subir(diego, `/notas/recursos/${recurso.id}/partes?desde=1000`, Buffer.alloc(5000))).status, 422);
  assert.equal((await (await subir(diego, `/notas/recursos/${recurso.id}/partes?desde=1000`, partes[1])).json()).recurso.subido, 2000);
  const ultima = await (await subir(diego, `/notas/recursos/${recurso.id}/partes?desde=2000`, partes[2])).json();
  assert.equal(ultima.recurso.subido, pdf.length);
  assert.equal((await subir(diego, `/notas/recursos/${recurso.id}/partes?desde=${pdf.length}`, Buffer.from('x'))).status, 409);

  assert.deepEqual((await diego.data('GET', '/notas')).recursos.map((r) => r.nombre), ['Guía de ejercicios.pdf']);
  const abierto = await diego.call('GET', `/notas/recursos/${recurso.id}`);
  assert.equal(abierto.status, 200);
  assert.equal(abierto.headers.get('content-type'), 'application/pdf');
  assert.match(abierto.headers.get('content-disposition'), /^inline; filename\*=UTF-8''Gu%C3%ADa/);
  assert.match(abierto.headers.get('content-security-policy'), /sandbox/);
  assert.deepEqual(Buffer.from(await abierto.arrayBuffer()), pdf);
  assert.equal((await favio.call('GET', `/notas/recursos/${recurso.id}`)).status, 404);
  assert.deepEqual((await diego.data('GET', '/notas/buscar?q=guia')).recursos.map((r) => r.id), [recurso.id]);

  // Lo que no es imagen ni PDF se descarga.
  const ZIP = Buffer.from('PK\x03\x04datos');
  const zip = await (await subir(diego, `/notas/cursos/${curso.id}/recursos`, ZIP, { 'X-Nombre-Archivo': 'a.zip', 'X-Tamano': '9' })).json();
  assert.equal(zip.recurso.subido, 9);
  assert.match((await diego.call('GET', `/notas/recursos/${zip.recurso.id}`)).headers.get('content-disposition'), /^attachment/);

  // Límites: el tamaño total, una parte más grande que lo que queda y una parte de más de 8 MB.
  const nuevo = (cuerpo, tamano) => subir(diego, `/notas/cursos/${curso.id}/recursos`, cuerpo, { 'X-Nombre-Archivo': 'x.pdf', 'X-Tamano': String(tamano) });
  assert.equal((await (await nuevo(Buffer.from('%PDF-'), 301 * 1024 * 1024)).json()).error, 'recurso_muy_grande');
  assert.equal((await (await nuevo(Buffer.from('%PDF-'), 2)).json()).error, 'parte_invalida');
  assert.equal((await (await nuevo(Buffer.from('%PDF-'), 'mucho')).json()).error, 'parte_invalida');
  assert.equal((await nuevo(Buffer.alloc(8 * 1024 * 1024 + 1), 9 * 1024 * 1024)).status, 413);
  assert.equal((await (await nuevo(Buffer.alloc(0), 5)).json()).error, 'archivo_vacio');
  assert.equal((await subir(favio, `/notas/cursos/${curso.id}/recursos`, Buffer.from('%PDF-'), { 'X-Tamano': '5' })).status, 404);

  // Se renombra; al borrarlo (o al borrar el curso) se va también del disco.
  assert.equal((await diego.data('PATCH', `/notas/recursos/${recurso.id}`, { nombre: 'Guía 1.pdf' })).recurso.nombre, 'Guía 1.pdf');
  assert.equal((await favio.call('PATCH', `/notas/recursos/${recurso.id}`, { nombre: 'Mía.pdf' })).status, 404);
  assert.equal((await favio.call('DELETE', `/notas/recursos/${recurso.id}`)).status, 404);
  const enDisco = (contenido) => existsSync(path.join(dataDir, 'blobs', sha(contenido)));
  assert.ok(enDisco(pdf));
  assert.ok(!existsSync(path.join(dataDir, 'notas', 'recursos', `${recurso.id}.parcial`)));
  assert.equal((await diego.call('DELETE', `/notas/recursos/${recurso.id}`)).status, 200);
  assert.ok(!enDisco(pdf));
  assert.ok(enDisco(ZIP));
  const { nota } = await diego.data('POST', `/notas/cursos/${curso.id}/notas`, { titulo: 'Clase 1' });
  assert.equal((await diego.call('DELETE', `/notas/cursos/${curso.id}`)).status, 200);
  assert.ok(!enDisco(ZIP));
  assert.equal((await diego.call('GET', `/notas/${nota.id}`)).status, 404);
  assert.deepEqual(await diego.data('GET', '/notas'), { cursos: [], notas: [], recursos: [] });
  assert.ok(base);
});

test('cada contenido se guarda una vez: lo repetido apunta al mismo archivo y se borra con el último que lo usa', async (t) => {
  const { base, dataDir, diego, favio, subir } = await conNotas(t);
  const PDF = Buffer.from('%PDF-1.4\n%repetido\n');
  const { pendiente: a } = await diego.data('POST', '', { texto: 'A' });
  const { pendiente: b } = await favio.data('POST', '', { texto: 'B' });
  const adjuntar = async (quien, pendienteId, nombre) => (await (await fetch(`${base}/api/pendientes/${pendienteId}/archivos`, {
    method: 'POST', headers: { ...quien.headers, 'X-Nombre-Archivo': nombre }, body: PDF,
  })).json()).archivo;

  // Dos adjuntos (de dos personas, en dos pendientes) y un recurso de las notas con el mismo contenido: un solo archivo.
  const uno = await adjuntar(diego, a.id, 'uno.pdf');
  const otro = await adjuntar(favio, b.id, 'otro.pdf');
  const { curso } = await diego.data('POST', '/notas/cursos', { nombre: 'Física' });
  const { recurso } = await (await subir(diego, `/notas/cursos/${curso.id}/recursos`, PDF, { 'X-Nombre-Archivo': 'guia.pdf', 'X-Tamano': String(PDF.length) })).json();
  assert.deepEqual(blobs(dataDir), [sha(PDF)]);
  assert.deepEqual([uno.nombre, otro.nombre, recurso.nombre], ['uno.pdf', 'otro.pdf', 'guia.pdf']);

  // Borrar uno no le quita el archivo a los demás.
  assert.equal((await diego.call('DELETE', `/archivos/${uno.id}`)).status, 200);
  assert.deepEqual(blobs(dataDir), [sha(PDF)]);
  assert.deepEqual(Buffer.from(await (await favio.call('GET', `/archivos/${otro.id}`)).arrayBuffer()), PDF);
  assert.equal((await favio.call('DELETE', `/${b.id}`)).status, 200);
  assert.deepEqual(blobs(dataDir), [sha(PDF)]);
  assert.deepEqual(Buffer.from(await (await diego.call('GET', `/notas/recursos/${recurso.id}`)).arrayBuffer()), PDF);
  // Con el último se va del disco.
  assert.equal((await diego.call('DELETE', `/notas/recursos/${recurso.id}`)).status, 200);
  assert.deepEqual(blobs(dataDir), []);
});

test('notas: un recurso que su dueño ya tiene se agrega sin volver a subirlo; lo de otro perfil no cuenta', async (t) => {
  const { dataDir, diego, favio, subir } = await conNotas(t);
  const pdf = Buffer.from(`%PDF-1.4\n${'x'.repeat(5000)}`);
  const { curso: fisica } = await diego.data('POST', '/notas/cursos', { nombre: 'Física' });
  const { curso: quimica } = await diego.data('POST', '/notas/cursos', { nombre: 'Química' });
  const { curso: deFavio } = await favio.data('POST', '/notas/cursos', { nombre: 'Lo de Favio' });
  const repetido = (quien, cursoId, cabeceras = {}) => subir(quien, `/notas/cursos/${cursoId}/recursos/repetido`, undefined, {
    'X-Nombre-Archivo': encodeURIComponent('Copia de la guía.pdf'), 'X-Tamano': String(pdf.length), 'X-Sha256': sha(pdf), ...cabeceras,
  });

  const noLoTiene = async (respuesta) => {
    assert.equal(respuesta.status, 200);
    assert.deepEqual(await respuesta.json(), { recurso: null });
  };
  // Todavía no lo tiene: se sube como siempre.
  await noLoTiene(await repetido(diego, quimica.id));
  await subir(diego, `/notas/cursos/${fisica.id}/recursos`, pdf, { 'X-Nombre-Archivo': 'guia.pdf', 'X-Tamano': String(pdf.length) });
  const agregado = await repetido(diego, quimica.id);
  assert.equal(agregado.status, 201);
  const { recurso } = await agregado.json();
  assert.deepEqual([recurso.curso_id, recurso.nombre, recurso.tipo, recurso.subido, recurso.tamano],
    [quimica.id, 'Copia de la guía.pdf', 'application/pdf', pdf.length, pdf.length]);
  assert.deepEqual(Buffer.from(await (await diego.call('GET', `/notas/recursos/${recurso.id}`)).arrayBuffer()), pdf);
  assert.deepEqual(blobs(dataDir), [sha(pdf)]);

  // Para Favio es como si nadie lo tuviera: no puede averiguar qué archivos tiene Diego mandando un hash.
  await noLoTiene(await repetido(favio, deFavio.id));
  assert.equal((await repetido(favio, quimica.id)).status, 404);
  // Otro tamaño no es el mismo archivo; un hash mal formado no se acepta.
  await noLoTiene(await repetido(diego, quimica.id, { 'X-Tamano': '10' }));
  assert.equal((await repetido(diego, quimica.id, { 'X-Sha256': 'abc' })).status, 422);
});

test('lo guardado antes (un archivo por fila) pasa a guardarse por contenido al arrancar', async (t) => {
  const primero = await startServer(t);
  const { dataDir } = primero;
  const diego = await primero.entrarComo('Diego');
  const { pendiente } = await diego.data('POST', '', { texto: 'De antes' });
  const PDF = Buffer.from('%PDF-1.4\n%de antes\n');
  const adjuntar = async (nombre) => (await (await fetch(`${primero.base}/api/pendientes/${pendiente.id}/archivos`, {
    method: 'POST', headers: { ...diego.headers, 'X-Nombre-Archivo': nombre }, body: PDF,
  })).json()).archivo;
  const archivos = [await adjuntar('a.pdf'), await adjuntar('b.pdf')];

  // Como antes de v10: cada fila con su propio archivo (archivos/<id>) y sin sha256.
  const db = new DatabaseSync(path.join(dataDir, 'pendientes.db'));
  db.exec('UPDATE archivos SET sha256 = NULL');
  db.close();
  await mkdir(path.join(dataDir, 'archivos'), { recursive: true });
  for (const { id } of archivos) await writeFile(path.join(dataDir, 'archivos', id), PDF);
  await unlink(path.join(dataDir, 'blobs', sha(PDF)));

  // Con la misma base, Diego entra con la contraseña que ya tiene.
  const segundo = await startServer(t, { dataDir });
  for (const { id } of archivos) {
    assert.deepEqual(Buffer.from(await (await segundo.call('GET', `/archivos/${id}`, undefined, diego.headers)).arrayBuffer()), PDF);
    assert.equal(existsSync(path.join(dataDir, 'archivos', id)), false);
  }
  assert.deepEqual(blobs(dataDir), [sha(PDF)]);
});

test('aprobaciones: otros perfiles aprueban un pendiente hecho; se pierden si vuelve a trabajarse', async (t) => {
  const { call, data, entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const junior = await entrarComo('Junior');
  const { pendiente } = await favio.data('POST', '', { texto: 'Login con Google', perfil_id: diego.perfil.id });
  assert.deepEqual(pendiente.aprobaciones, []);
  const ruta = `/${pendiente.id}/aprobacion`;
  const aprobar = async (quien) => (await quien.data('POST', ruta)).pendiente.aprobaciones;

  // Solo lo que está en Hecho, y no lo aprueba su responsable ni la cuenta del equipo.
  assert.equal((await junior.call('POST', ruta)).status, 409);
  await diego.data('PATCH', `/${pendiente.id}`, { estado: 'hecho' });
  assert.equal((await diego.call('POST', ruta)).status, 409);
  assert.equal((await call('POST', ruta)).status, 403);
  assert.equal((await call('DELETE', ruta)).status, 403);
  assert.equal((await junior.call('POST', `/${crypto.randomUUID()}/aprobacion`)).status, 404);

  assert.deepEqual(await aprobar(junior), [junior.perfil.id]);
  assert.deepEqual(await aprobar(junior), [junior.perfil.id], 'aprobar dos veces cuenta una');
  assert.deepEqual(await aprobar(favio), [junior.perfil.id, favio.perfil.id]);
  assert.deepEqual((await data('GET')).pendientes.find((p) => p.id === pendiente.id).aprobaciones, [junior.perfil.id, favio.perfil.id]);
  // Se avisa a su responsable y a quien lo creó, no a quien aprueba.
  const avisos = async (quien) => (await quien.data('GET', '/notificaciones')).notificaciones
    .filter((n) => n.actividad.tipo === 'aprobado').map((n) => n.actividad.autor);
  assert.deepEqual(await avisos(diego), ['Favio', 'Junior']);
  assert.deepEqual(await avisos(favio), ['Junior']);
  assert.deepEqual(await avisos(junior), []);

  // Cada quien quita la suya; quitarla otra vez no anota nada.
  assert.deepEqual((await junior.data('DELETE', ruta)).pendiente.aprobaciones, [favio.perfil.id]);
  assert.deepEqual((await junior.data('DELETE', ruta)).pendiente.aprobaciones, [favio.perfil.id]);
  assert.deepEqual((await diego.data('GET', `/${pendiente.id}/actividad`)).actividad.slice(0, 3).map((a) => [a.tipo, a.autor]),
    [['aprobacion_quitada', 'Junior'], ['aprobado', 'Favio'], ['aprobado', 'Junior']]);

  // Cada aprobación deja un mensaje en el chat; quitarla lo borra, y borrar el mensaje quita la aprobación.
  const mensajes = async () => (await diego.data('GET', `/${pendiente.id}/comentarios`)).comentarios
    .filter((c) => c.aprobacion).map((c) => [c.autor, c.texto]);
  assert.deepEqual(await mensajes(), [['Favio', '👍 Lo aprobé']]);
  await aprobar(junior);
  assert.deepEqual(await mensajes(), [['Favio', '👍 Lo aprobé'], ['Junior', '👍 Lo aprobé']]);
  const deFavio = (await favio.data('GET', `/${pendiente.id}/comentarios`)).comentarios.find((c) => c.aprobacion && c.autor === 'Favio');
  assert.equal((await junior.call('DELETE', `/comentarios/${deFavio.id}`)).status, 403);
  await favio.data('DELETE', `/comentarios/${deFavio.id}`);
  assert.deepEqual(await mensajes(), [['Junior', '👍 Lo aprobé']]);
  assert.deepEqual((await data('GET')).pendientes.find((p) => p.id === pendiente.id).aprobaciones, [junior.perfil.id]);
  await junior.data('DELETE', ruta);
  assert.deepEqual(await mensajes(), []);
  await aprobar(favio);

  // Si queda a cargo de quien lo aprobó, su aprobación se va.
  await aprobar(junior);
  assert.deepEqual((await diego.data('PATCH', `/${pendiente.id}`, { perfil_id: favio.perfil.id })).pendiente.aprobaciones, [junior.perfil.id]);
  assert.deepEqual(await aprobar(diego), [junior.perfil.id, diego.perfil.id]);

  // Al volver a trabajarse, sea cambiándolo o arrastrándolo, las aprobaciones se pierden.
  assert.deepEqual((await favio.data('PATCH', `/${pendiente.id}`, { estado: 'haciendo' })).pendiente.aprobaciones, []);
  await favio.data('PATCH', `/${pendiente.id}`, { estado: 'hecho' });
  await aprobar(junior);
  await favio.data('PUT', '/orden', { items: [{ id: pendiente.id, estado: 'pendiente' }] });
  assert.deepEqual((await favio.data('GET')).pendientes.find((p) => p.id === pendiente.id).aprobaciones, []);
  // Pasarlo a otra persona también lo devuelve a Por hacer.
  await favio.data('PATCH', `/${pendiente.id}`, { estado: 'hecho' });
  await aprobar(junior);
  assert.deepEqual((await favio.data('POST', `/${pendiente.id}/traspaso`, { perfil_id: diego.perfil.id })).pendiente.aprobaciones, []);
});

test('rebotes: quien revisa un pendiente hecho lo devuelve a Haciendo, primero y marcado hasta que vuelva a Hecho', async (t) => {
  const { call, entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const junior = await entrarComo('Junior');
  await favio.data('POST', '', { texto: 'Ya en Haciendo', perfil_id: diego.perfil.id, estado: 'haciendo' });
  const { pendiente } = await favio.data('POST', '', { texto: 'Pago con tarjeta', perfil_id: diego.perfil.id });
  const ruta = `/${pendiente.id}/rebote`;
  const leer = async (quien = diego) => (await quien.data('GET')).pendientes.find((p) => p.id === pendiente.id);
  assert.equal(pendiente.rebotado_en, null);

  // Solo lo que está en Hecho, y no lo rebota su responsable ni la cuenta del equipo.
  assert.equal((await junior.call('POST', ruta, {})).status, 409);
  await diego.data('POST', `/${pendiente.id}/comentarios`, { texto: 'Listo, ya cobra.' });
  await diego.data('PATCH', `/${pendiente.id}`, { estado: 'hecho' });
  await junior.data('POST', `/${pendiente.id}/aprobacion`);
  assert.equal((await diego.call('POST', ruta, {})).status, 409);
  assert.equal((await call('POST', ruta, {})).status, 403);
  assert.equal((await junior.call('POST', `/${crypto.randomUUID()}/rebote`, {})).status, 404);
  assert.equal((await junior.call('POST', ruta, { nota: 5 })).status, 422);
  assert.equal((await junior.call('POST', ruta, { nota: 'x'.repeat(501) })).status, 422);

  const rebotado = (await junior.data('POST', ruta, { nota: '  Falla con tarjetas Visa.  ' })).pendiente;
  assert.equal(rebotado.estado, 'haciendo');
  assert.equal(rebotado.hecho_en, null);
  assert.deepEqual(rebotado.aprobaciones, []);
  assert.equal(rebotado.rebotado_por, junior.perfil.id);
  assert.equal(rebotado.rebote_nota, 'Falla con tarjetas Visa.');
  assert.ok(rebotado.rebotado_en);
  assert.equal(rebotado.rebote_visto_en, null);
  // Queda primero en Haciendo.
  assert.equal((await diego.data('GET')).pendientes.filter((p) => p.estado === 'haciendo')[0].id, pendiente.id);
  // Ya no está en Hecho: no se rebota dos veces.
  assert.equal((await favio.call('POST', ruta, {})).status, 409);

  // Se avisa a su responsable y a quien lo creó, con la nota.
  const avisos = async (quien) => (await quien.data('GET', '/notificaciones')).notificaciones
    .filter((n) => n.actividad.tipo === 'rebotado').map((n) => [n.actividad.autor, n.actividad.datos?.nota]);
  assert.deepEqual(await avisos(diego), [['Junior', 'Falla con tarjetas Visa.']]);
  assert.deepEqual(await avisos(favio), [['Junior', 'Falla con tarjetas Visa.']]);
  assert.deepEqual(await avisos(junior), []);

  // Lo que escribió antes del rebote no es la evidencia de lo que termine después.
  await diego.data('PATCH', `/${pendiente.id}`, { estado: 'hecho' });
  assert.equal((await diego.data('GET', `/${pendiente.id}/evidencia`)).evidencia.sin_evidencia[0]?.id, pendiente.id);
  // Al volver a Hecho deja de estar rebotado.
  const terminado = await leer();
  assert.deepEqual([terminado.rebotado_en, terminado.rebotado_por, terminado.rebote_nota, terminado.rebote_visto_en], [null, null, null, null]);

  // Lo ve su responsable al abrirlo, no otro. Si se lo dan a otra persona, ella todavía no lo vio.
  await junior.data('POST', ruta, {});
  assert.equal((await leer()).rebote_nota, null);
  await favio.data('GET', `/${pendiente.id}`);
  assert.equal((await leer()).rebote_visto_en, null);
  const visto = (await diego.data('GET', `/${pendiente.id}`)).pendiente.rebote_visto_en;
  assert.ok(visto);
  await diego.data('GET', `/${pendiente.id}`);
  assert.equal((await leer()).rebote_visto_en, visto, 'abrirlo otra vez no cambia cuándo lo vio');
  assert.equal((await diego.data('PATCH', `/${pendiente.id}`, { perfil_id: favio.perfil.id })).pendiente.rebote_visto_en, null);
  assert.ok((await leer()).rebotado_en, 'sigue rebotado con su nuevo responsable');

  // Arrastrarlo a Hecho también le quita la marca.
  await favio.data('PUT', '/orden', { items: [{ id: pendiente.id, estado: 'hecho' }] });
  assert.equal((await leer()).rebotado_en, null);
});

test('revisiones: pedirle a un compañero que revise un pendiente hecho; queda sin leer hasta abrirlo y abierto hasta aprobarlo o rebotarlo', async (t) => {
  const { call, entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const junior = await entrarComo('Junior');
  for (const nombre of ['Franklin', 'Kenny']) assert.equal((await call('POST', '/perfiles', { nombre })).status, 201);
  const franklin = await entrarComo('Franklin');
  const kenny = await entrarComo('Kenny');
  const { pendiente } = await favio.data('POST', '', { texto: 'Pago con tarjeta', perfil_id: diego.perfil.id });
  const ruta = `/${pendiente.id}/revision`;
  const leer = async (quien = diego) => (await quien.data('GET')).pendientes.find((p) => p.id === pendiente.id);
  const revisores = async () => (await leer()).revisiones.map((r) => r.revisor_id);
  assert.deepEqual(pendiente.revisiones, []);

  // Solo lo que está en Hecho, lo pide un perfil y a quien puede revisarlo.
  assert.equal((await diego.call('POST', ruta, { revisores: [franklin.perfil.id] })).status, 409);
  await diego.data('PATCH', `/${pendiente.id}`, { estado: 'hecho' });
  assert.equal((await call('POST', ruta, { revisores: [franklin.perfil.id] })).status, 403);
  assert.equal((await diego.call('POST', ruta, { revisores: [] })).status, 422);
  assert.equal((await diego.call('POST', ruta, { revisores: 'Franklin' })).status, 422);
  assert.equal((await diego.call('POST', ruta, { revisores: [crypto.randomUUID()] })).status, 422);
  assert.equal((await diego.call('POST', ruta, { revisores: [diego.perfil.id] })).status, 422, 'no a sí mismo');

  // Junior se lo pide a Franklin: un mensaje en el chat que lo menciona, el aviso y el pedido sin leer.
  const pedido = (await junior.data('POST', ruta, { revisores: [franklin.perfil.id], nota: ' Prueba con Visa. ' })).pendiente;
  assert.deepEqual(pedido.revisiones.map(({ revisor_id, pedido_por, abierto_en }) => ({ revisor_id, pedido_por, abierto_en })),
    [{ revisor_id: franklin.perfil.id, pedido_por: junior.perfil.id, abierto_en: null }]);
  assert.equal(pedido.num_comentarios, 1);
  const [mensaje] = (await diego.data('GET', `/${pendiente.id}/comentarios`)).comentarios;
  assert.deepEqual([mensaje.autor, mensaje.texto, mensaje.revision], ['Junior', '@Franklin ¿lo revisas?\nPrueba con Visa.', true]);
  const avisos = async (quien, tipo) => (await quien.data('GET', '/notificaciones')).notificaciones
    .filter((n) => n.actividad.tipo === tipo).map((n) => [n.actividad.autor, n.actividad.datos?.nota ?? null]);
  assert.deepEqual(await avisos(franklin, 'revision'), [['Junior', 'Prueba con Visa.']]);
  assert.deepEqual(await avisos(diego, 'revision'), [], 'solo a quien se lo piden');
  assert.deepEqual((await franklin.data('GET', '/notificaciones')).notificaciones[0].actividad.datos.revisores, ['Franklin']);

  // Lo abre otro: sigue sin leer. Lo abre Franklin: leído, pero sigue pedido.
  await kenny.data('GET', `/${pendiente.id}`);
  assert.equal((await leer()).revisiones[0].abierto_en, null);
  await franklin.data('GET', `/${pendiente.id}`);
  assert.ok((await leer()).revisiones[0].abierto_en);
  // Pedírselo otra vez lo deja sin leer de nuevo (y a dos, en plural).
  await diego.data('POST', ruta, { revisores: [franklin.perfil.id, kenny.perfil.id] });
  assert.deepEqual((await leer()).revisiones.map((r) => [r.revisor_id, r.pedido_por, r.abierto_en]),
    [[franklin.perfil.id, diego.perfil.id, null], [kenny.perfil.id, diego.perfil.id, null]]);
  assert.equal((await diego.data('GET', `/${pendiente.id}/comentarios`)).comentarios.at(-1).texto, '@Franklin @Kenny ¿lo revisan?');

  // Aprobarlo cierra su pedido y le avisa a quien lo pidió.
  await franklin.data('POST', `/${pendiente.id}/aprobacion`);
  assert.deepEqual(await revisores(), [kenny.perfil.id]);
  assert.deepEqual(await avisos(junior, 'aprobado'), [], 'Junior ya no es quien lo pidió');
  assert.deepEqual((await avisos(diego, 'aprobado')).map(([autor]) => autor), ['Franklin']);

  // Rebotarlo los cierra todos (sale de Hecho) y le avisa a quienes lo pidieron.
  await kenny.data('POST', `/${pendiente.id}/rebote`, {});
  assert.deepEqual(await revisores(), []);
  assert.deepEqual((await avisos(diego, 'rebotado')).map(([autor]) => autor), ['Kenny']);

  // A cualquiera menos a uno mismo: también a su responsable y a quien ya lo aprobó. Como no pueden cerrarlo aprobándolo,
  // lo dan por revisado (y a quien lo pidió le llega el aviso). Quien no tiene el pedido no puede.
  await diego.data('PATCH', `/${pendiente.id}`, { estado: 'hecho' });
  await kenny.data('POST', `/${pendiente.id}/aprobacion`);
  await junior.data('POST', ruta, { revisores: [diego.perfil.id, kenny.perfil.id] });
  assert.deepEqual(await revisores(), [diego.perfil.id, kenny.perfil.id]);
  assert.equal((await franklin.call('POST', `/${pendiente.id}/revisado`)).status, 409);
  assert.equal((await call('POST', `/${pendiente.id}/revisado`)).status, 403);
  assert.deepEqual((await diego.data('POST', `/${pendiente.id}/revisado`)).pendiente.revisiones.map((r) => r.revisor_id), [kenny.perfil.id]);
  await kenny.data('POST', `/${pendiente.id}/revisado`);
  assert.deepEqual(await revisores(), []);
  assert.deepEqual(await avisos(junior, 'revisado'), [['Kenny', null], ['Diego', null]]);
  assert.deepEqual(await avisos(favio, 'revisado'), [], 'solo a quien lo pidió');

  // Volver a trabajarlo también los cierra; pasárselo a quien debía revisarlo, no.
  await diego.data('POST', ruta, { revisores: [kenny.perfil.id, junior.perfil.id] });
  await favio.data('PATCH', `/${pendiente.id}`, { perfil_id: kenny.perfil.id });
  assert.deepEqual(await revisores(), [kenny.perfil.id, junior.perfil.id]);
  await kenny.data('PUT', '/orden', { items: [{ id: pendiente.id, estado: 'haciendo' }] });
  assert.deepEqual(await revisores(), []);

  // Borrar el mensaje del pedido lo cancela, con su aviso.
  await kenny.data('PATCH', `/${pendiente.id}`, { estado: 'hecho' });
  await diego.data('POST', ruta, { revisores: [junior.perfil.id] });
  const pedidoMensaje = (await diego.data('GET', `/${pendiente.id}/comentarios`)).comentarios.at(-1);
  const antes = (await avisos(junior, 'revision')).length;
  assert.equal((await junior.call('DELETE', `/comentarios/${pedidoMensaje.id}`)).status, 403);
  assert.equal((await diego.call('DELETE', `/comentarios/${pedidoMensaje.id}`)).status, 200);
  assert.deepEqual(await revisores(), []);
  assert.equal((await avisos(junior, 'revision')).length, antes - 1);
});

test('revisores: se eligen al crear o en el detalle y se les pide revisarlo cada vez que llega a Hecho', async (t) => {
  const { call, entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const junior = await entrarComo('Junior');
  const leer = async () => (await diego.data('GET')).pendientes.find((p) => p.id === pendiente.id);
  const pedidos = async () => (await leer()).revisiones.map((r) => [r.revisor_id, r.pedido_por]);
  const avisos = async (quien, tipo) => (await quien.data('GET', '/notificaciones')).notificaciones.filter((n) => n.actividad.tipo === tipo);

  // Se validan: una lista de perfiles que existen.
  assert.equal((await diego.call('POST', '', { texto: 'x', revisores: 'Favio' })).status, 422);
  assert.equal((await diego.call('POST', '', { texto: 'x', revisores: [crypto.randomUUID()] })).status, 422);

  // Al crearlo: quedan en el pendiente, en el historial y al revisor le llega el aviso.
  const { pendiente } = await diego.data('POST', '', { texto: 'Login', perfil_id: diego.perfil.id, revisores: [favio.perfil.id, favio.perfil.id] });
  assert.deepEqual(pendiente.revisores, [favio.perfil.id]);
  assert.deepEqual(pendiente.revisiones, [], 'todavía no está hecho');
  assert.deepEqual((await avisos(favio, 'revisores')).map((n) => n.actividad.datos.agregados_ids), [[favio.perfil.id]]);

  // Pasarlo a Hecho desde el detalle se lo pide, a nombre de quien lo movió, con su mensaje en el chat.
  await diego.data('PATCH', `/${pendiente.id}`, { estado: 'hecho' });
  assert.deepEqual(await pedidos(), [[favio.perfil.id, diego.perfil.id]]);
  const [mensaje] = (await diego.data('GET', `/${pendiente.id}/comentarios`)).comentarios;
  assert.deepEqual([mensaje.autor, mensaje.texto, mensaje.revision], ['Diego', '@Favio ¿lo revisas?', true]);
  assert.equal((await avisos(favio, 'revision')).length, 1);

  // Editarlo ya hecho no lo vuelve a pedir.
  await diego.data('PATCH', `/${pendiente.id}`, { texto: 'Login con Google', estado: 'hecho' });
  assert.equal((await avisos(favio, 'revision')).length, 1);

  // En el detalle se suma Junior (no a quien lo mueve: Junior lo arrastra a Hecho y solo se le pide a Favio).
  const conJunior = (await diego.data('PATCH', `/${pendiente.id}`, { revisores: [favio.perfil.id, junior.perfil.id] })).pendiente;
  assert.deepEqual(conJunior.revisores, [favio.perfil.id, junior.perfil.id]);
  await favio.data('POST', `/${pendiente.id}/rebote`, { nota: 'Falta el logout' });
  assert.deepEqual(await pedidos(), [], 'el rebote cierra los pedidos');
  await junior.data('PUT', '/orden', { items: [{ id: pendiente.id, estado: 'hecho' }] });
  assert.deepEqual(await pedidos(), [[favio.perfil.id, junior.perfil.id]]);
  assert.equal((await avisos(favio, 'revision')).length, 2, 'cada vez que vuelve a Hecho');

  // La cuenta del equipo también lo pide al moverlo; quitar a todos los revisores ya no pide nada.
  await call('PATCH', `/${pendiente.id}`, { estado: 'haciendo' });
  await call('PATCH', `/${pendiente.id}`, { estado: 'hecho' });
  assert.deepEqual(await pedidos(), [[favio.perfil.id, null], [junior.perfil.id, null]]);
  await diego.data('PATCH', `/${pendiente.id}`, { revisores: [], estado: 'haciendo' });
  await diego.data('PATCH', `/${pendiente.id}`, { estado: 'hecho' });
  assert.deepEqual(await pedidos(), []);
  const historial = (await diego.data('GET', `/${pendiente.id}/actividad`)).actividad.filter((a) => a.tipo === 'revisores');
  assert.deepEqual(historial.map((a) => [a.datos.agregados, a.datos.quitados]).sort(),
    [[['Favio'], []], [['Junior'], []], [[], ['Favio', 'Junior']]].sort());

  // Creado directamente en Hecho, también.
  const hecho = (await diego.data('POST', '', { texto: 'Ya estaba', estado: 'hecho', revisores: [junior.perfil.id] })).pendiente;
  assert.deepEqual(hecho.revisiones.map((r) => r.revisor_id), [junior.perfil.id]);
});

test('equipo: quién está en línea (con el tablero a la vista) y su última conexión', async (t) => {
  const { call, data, entrarComo } = await startServer(t, { enLineaMs: 300 });
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const estado = async () => Object.fromEntries((await data('GET', '/equipo')).equipo
    .map(({ perfil_id, en_linea, visto_en }) => [perfil_id, { en_linea, visto: Boolean(visto_en) }]));
  assert.deepEqual((await estado())[favio.perfil.id], { en_linea: false, visto: false });

  // La cuenta del equipo no es una persona; el aviso dice si está o se va.
  assert.equal((await call('POST', '/yo/presencia', { activo: true })).status, 403);
  assert.equal((await favio.call('POST', '/yo/presencia', { activo: 'si' })).status, 422);
  const avisar = (quien, pestana, activo) => call('POST', '/yo/presencia', { activo }, { ...quien.headers, 'X-Cliente': pestana });
  assert.equal((await avisar(favio, 'a', true)).status, 200);
  assert.deepEqual((await estado())[favio.perfil.id], { en_linea: true, visto: true });
  assert.deepEqual((await estado())[diego.perfil.id], { en_linea: false, visto: false });

  // Con dos pestañas, cerrar una no lo saca; cerrar las dos sí, y queda su última conexión.
  await avisar(favio, 'b', true);
  await avisar(favio, 'a', false);
  assert.equal((await estado())[favio.perfil.id].en_linea, true);
  await avisar(favio, 'b', false);
  assert.deepEqual((await estado())[favio.perfil.id], { en_linea: false, visto: true });

  // Si deja de avisar, al rato ya no está en línea.
  await avisar(diego, 'c', true);
  assert.equal((await estado())[diego.perfil.id].en_linea, true);
  await new Promise((listo) => setTimeout(listo, 350));
  assert.deepEqual((await estado())[diego.perfil.id], { en_linea: false, visto: true });
});

test('valida el seguimiento: dónde anda y por dónde va su mouse', () => {
  const id = '0f8fad5b-d9cb-469f-a165-70867728950e';
  assert.equal(parseSeguimiento({ lugar: null }), null);
  assert.deepEqual(parseSeguimiento({ lugar: 'tablero' }), { lugar: 'tablero', pendiente_id: null, seccion: null, puntero: null });
  assert.deepEqual(parseSeguimiento({ lugar: 'pendiente', pendiente_id: id, puntero: { ancla: `chat:${id}`, x: 0.123456, y: 1 } }),
    { lugar: 'pendiente', pendiente_id: id, seccion: null, puntero: { ancla: `chat:${id}`, x: 0.1235, y: 1 } });
  // Lo que tiene abierto encima del tablero, o el historial de un pendiente.
  assert.deepEqual(parseSeguimiento({ lugar: 'tablero', seccion: 'actividad', puntero: { ancla: 'seccion:actividad', x: 0.5, y: 0.5 } }),
    { lugar: 'tablero', pendiente_id: null, seccion: 'actividad', puntero: { ancla: 'seccion:actividad', x: 0.5, y: 0.5 } });
  assert.equal(parseSeguimiento({ lugar: 'pendiente', pendiente_id: id, seccion: 'historial' }).seccion, 'historial');
  assert.deepEqual(parseSeguimiento({ lugar: 'tablero', puntero: { ancla: 'columna:haciendo', x: 0, y: 0.5 } }).puntero,
    { ancla: 'columna:haciendo', x: 0, y: 0.5 });
  assert.equal(parseSeguimiento({ lugar: 'tablero', puntero: { ancla: 'pagina', x: 0.5, y: 0.5 } }).puntero.ancla, 'pagina');
  for (const malo of [
    {},
    { lugar: 'perfiles' },
    { lugar: 'pendiente' },
    { lugar: 'pendiente', pendiente_id: 'abc' },
    { lugar: 'tablero', pendiente_id: id },
    // En las notas, que son privadas, no va el mouse.
    { lugar: 'notas', puntero: { ancla: 'pagina', x: 0, y: 0 } },
    { lugar: 'tablero', puntero: { ancla: 'columna:archivo', x: 0, y: 0 } },
    { lugar: 'tablero', puntero: { ancla: 'tarjeta:abc', x: 0, y: 0 } },
    { lugar: 'tablero', puntero: { ancla: `tarjeta:${id}:x`, x: 0, y: 0 } },
    { lugar: 'tablero', puntero: { ancla: 'pagina:1', x: 0, y: 0 } },
    { lugar: 'tablero', puntero: { ancla: 'pagina', x: 1.5, y: 0 } },
    { lugar: 'tablero', puntero: { ancla: 'pagina', x: '0.5', y: 0 } },
    { lugar: 'tablero', puntero: 'pagina' },
    { lugar: 'tablero', seccion: 'apariencia' },
    { lugar: 'tablero', seccion: 'historial' },
    { lugar: 'pendiente', pendiente_id: id, seccion: 'actividad' },
    { lugar: 'notas', seccion: 'actividad' },
    { lugar: 'tablero', puntero: { ancla: 'seccion:ia', x: 0, y: 0 } },
  ]) {
    assert.throws(() => parseSeguimiento(malo), (error) => error.statusCode === 422, JSON.stringify(malo));
  }
});

test('seguimiento: a los demás les llega dónde anda cada uno y su mouse, sin colar lo privado', async (t) => {
  const { base, call, entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const junior = await entrarComo('Junior');
  const { organizacion } = await diego.data('POST', '/organizaciones', { nombre: 'Personal', compartida: false });
  const { proyecto } = await diego.data('POST', '/proyectos', { nombre: 'Casa', organizacion_id: organizacion.id });
  const { pendiente: privado } = await diego.data('POST', '', { texto: 'Pagar luz', proyecto_id: proyecto.id });
  const { pendiente: compartido } = await diego.data('POST', '', { texto: 'Login' });

  const seguir = (quien, cuerpo, pestana = 'pestana-1') => call('POST', '/yo/seguimiento', cuerpo, { ...quien.headers, 'X-Cliente': pestana });
  assert.equal((await call('POST', '/yo/seguimiento', { lugar: 'tablero' })).status, 403);
  assert.equal((await seguir(favio, { lugar: 'cocina' })).status, 422);

  // Quien se conecta recibe dónde anda cada uno ahora; después, cada movimiento.
  assert.equal((await seguir(favio, { lugar: 'tablero', puntero: { ancla: 'columna:pendiente', x: 0.5, y: 0.25 } })).status, 200);
  const deDiego = await leerEventos(base, diego.headers, {
    cantidad: 3,
    alConectar: async () => {
      await seguir(favio, { lugar: 'pendiente', pendiente_id: compartido.id, seccion: 'historial', puntero: { ancla: `detalle:${compartido.id}`, x: 0.1, y: 0.2 } });
      // Lo propio no se avisa a uno mismo.
      await seguir(diego, { lugar: 'tablero' });
      await seguir(favio, { lugar: null });
    },
  });
  assert.deepEqual(deDiego, [
    { tipo: 'seguimiento', perfil_id: favio.perfil.id, lugar: 'tablero', pendiente_id: null, seccion: null, puntero: { ancla: 'columna:pendiente', x: 0.5, y: 0.25 } },
    {
      tipo: 'seguimiento',
      perfil_id: favio.perfil.id,
      lugar: 'pendiente',
      pendiente_id: compartido.id,
      seccion: 'historial',
      puntero: { ancla: `detalle:${compartido.id}`, x: 0.1, y: 0.2 },
    },
    { tipo: 'seguimiento', perfil_id: favio.perfil.id, lugar: null, pendiente_id: null, seccion: null, puntero: null },
  ]);

  // De un pendiente privado ajeno no se sabe cuál es ni se ve el mouse, tampoco si pasa sobre su tarjeta en el tablero.
  const deJunior = await leerEventos(base, junior.headers, {
    cantidad: 4,
    alConectar: async () => {
      await seguir(diego, { lugar: 'pendiente', pendiente_id: privado.id, puntero: { ancla: `chat:${privado.id}`, x: 0.5, y: 0.5 } });
      await seguir(diego, { lugar: 'tablero', puntero: { ancla: `tarjeta:${privado.id}`, x: 0.5, y: 0.5 } });
      await seguir(diego, { lugar: 'notas' });
    },
  });
  // El primero es la foto al conectarse: Diego ya estaba en el tablero.
  assert.deepEqual(deJunior.map(({ lugar, pendiente_id, puntero }) => ({ lugar, pendiente_id, puntero })), [
    { lugar: 'tablero', pendiente_id: null, puntero: null },
    { lugar: 'pendiente', pendiente_id: null, puntero: null },
    { lugar: 'tablero', pendiente_id: null, puntero: null },
    { lugar: 'notas', pendiente_id: null, puntero: null },
  ]);

  // Una pestaña vieja que se va no borra a la nueva; al salir de línea la que manda, se va su seguimiento.
  await seguir(favio, { lugar: 'tablero' }, 'a');
  await seguir(favio, { lugar: 'tablero' }, 'b');
  const alSalir = await leerEventos(base, diego.headers, {
    cantidad: 2,
    alConectar: async () => {
      await seguir(favio, { lugar: null }, 'a');
      await call('POST', '/yo/presencia', { activo: false }, { ...favio.headers, 'X-Cliente': 'b' });
    },
  });
  assert.deepEqual(alSalir.map(({ perfil_id, lugar }) => ({ perfil_id, lugar })), [
    { perfil_id: favio.perfil.id, lugar: 'tablero' },
    { perfil_id: favio.perfil.id, lugar: null },
  ]);
});

test('evidencia: al tercer pendiente seguido que alguien termina sin escribir en su chat, se le recuerda', async (t) => {
  const { call, entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  // Cada paso en su propio milisegundo, para que el orden de hecho_en y del chat sea claro.
  const pausa = () => new Promise((listo) => setTimeout(listo, 5));
  const nuevo = async (texto) => (await diego.data('POST', '', { texto, perfil_id: diego.perfil.id })).pendiente;
  const terminar = async (quien, item) => {
    await pausa();
    await quien.data('PATCH', `/${item.id}`, { estado: 'hecho' });
  };
  const comentar = async (item, texto = 'Probé los tres casos; en la captura se ve el resultado.') => {
    await pausa();
    await diego.data('POST', `/${item.id}/comentarios`, { texto });
  };
  const evidencia = async (item, quien = diego) => (await quien.data('GET', `/${item.id}/evidencia`)).evidencia;
  const sinEvidencia = async (item) => (await evidencia(item)).sin_evidencia.map((p) => p.texto);

  // Con un mensaje suyo en el chat, tiene evidencia.
  const a = await nuevo('A');
  await comentar(a);
  await terminar(diego, a);
  assert.deepEqual(await evidencia(a), { recordar: false, seguidos: 0, sin_evidencia: [] });

  // Dos seguidos sin mensaje todavía no; al tercero, sí (y al cuarto también).
  const b = await nuevo('B');
  await terminar(diego, b);
  const c = await nuevo('C');
  await terminar(diego, c);
  assert.deepEqual(await evidencia(c), { recordar: false, seguidos: 2, sin_evidencia: [
    { id: c.id, texto: 'C', hecho_en: (await diego.data('GET', `/${c.id}`)).pendiente.hecho_en },
    { id: b.id, texto: 'B', hecho_en: (await diego.data('GET', `/${b.id}`)).pendiente.hecho_en },
  ] });
  const d = await nuevo('D');
  await terminar(diego, d);
  assert.equal((await evidencia(d)).recordar, true);
  assert.deepEqual(await sinEvidencia(d), ['D', 'C', 'B']);
  // Arrastrarlo a Hecho cuenta igual.
  const e = await nuevo('E');
  await pausa();
  assert.equal((await diego.call('PUT', '/orden', { items: [{ id: e.id, estado: 'hecho' }] })).status, 200);
  assert.equal((await evidencia(e)).recordar, true);
  assert.deepEqual(await sinEvidencia(e), ['E', 'D', 'C', 'B']);
  // Solo lo dice del recién terminado: preguntar por uno anterior no lo recuerda otra vez.
  assert.equal((await evidencia(d)).recordar, false);

  // Lo que otro pasó a Hecho no cuenta (ni corta la racha); a ese otro tampoco se le recuerda lo ajeno.
  const f = await nuevo('F');
  await terminar(favio, f);
  assert.deepEqual(await sinEvidencia(f), ['E', 'D', 'C', 'B']);
  assert.equal((await evidencia(f)).recordar, false);
  assert.equal((await evidencia(f, favio)).recordar, false);
  assert.deepEqual(await (await call('GET', `/${f.id}/evidencia`)).json(), { evidencia: { recordar: false, seguidos: 0, sin_evidencia: [] } });

  // Un mensaje de antes de empezarlo no vale como evidencia: tiene que ser desde que pasó a Haciendo.
  const g = await nuevo('G');
  await comentar(g, 'Voy con esto mañana.');
  await pausa();
  await diego.data('PATCH', `/${g.id}`, { estado: 'haciendo' });
  await terminar(diego, g);
  assert.equal((await evidencia(g)).recordar, true);
  assert.deepEqual((await sinEvidencia(g))[0], 'G');

  // Si después deja la evidencia, la racha se corta.
  await comentar(g);
  assert.deepEqual(await evidencia(g), { recordar: false, seguidos: 0, sin_evidencia: [] });
  const h = await nuevo('H');
  await terminar(diego, h);
  assert.deepEqual(await evidencia(h), { recordar: false, seguidos: 1, sin_evidencia: [{ id: h.id, texto: 'H', hecho_en: (await diego.data('GET', `/${h.id}`)).pendiente.hecho_en }] });

  assert.equal((await diego.call('GET', `/${crypto.randomUUID()}/evidencia`)).status, 404);
});

// Momentos de prueba para los avisos por correo (en UTC): `dias` después de hoy, a la hora dada.
const HOY = new Date();
const enDias = (dias, hora = 9, minuto = 10) => Date.UTC(HOY.getUTCFullYear(), HOY.getUTCMonth(), HOY.getUTCDate() + dias, hora, minuto);

test('avisos por correo: a las 9 le llega a quien no vio sus avisos un resumen, como mucho cada 2 días, y lo puede apagar', async (t) => {
  const enviados = [];
  let fallar = false;
  const correo = { enviar: async (mensaje) => {
    if (fallar) throw new Error('SMTP caído');
    enviados.push(mensaje);
  } };
  // En UTC y sin límite de antigüedad, para que la prueba no dependa de la hora en que corre.
  const reglasCorreo = { zona: 'UTC', antiguedadMs: 30 * 24 * 60 * 60_000 };
  const { server, call, entrarComo } = await startServer(t, { correo, reglasCorreo, urlTablero: 'https://tablero.ejemplo/pendientes/' });
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  assert.equal((await favio.call('PATCH', `/perfiles/${favio.perfil.id}`, { correo: 'favio@ejemplo.com' })).status, 200);
  const vuelta = (momento) => server.mandarAvisosPorCorreo(momento);

  const yo = async (quien) => (await (await call('GET', '/yo', undefined, quien.headers)).json()).usuario.avisos_por_correo;
  assert.deepEqual(await yo(favio), { activo: true, correo: 'favio@ejemplo.com' });
  assert.deepEqual(await yo(diego), { activo: true, correo: null });
  assert.equal((await call('GET', '/yo').then((r) => r.json())).usuario.avisos_por_correo, null);

  const { pendiente } = await diego.data('POST', '', { texto: 'Facturación <octubre>', perfil_id: favio.perfil.id });
  await diego.data('POST', `/${pendiente.id}/comentarios`, { texto: '@Favio revisa el total & avísame' });

  // Fuera de la hora de envío no se manda nada; a las 9, un solo correo con los dos avisos (lo más nuevo primero).
  await vuelta(enDias(1, 8, 59));
  await vuelta(enDias(1, 10, 0));
  assert.equal(enviados.length, 0);
  await vuelta(enDias(1));
  assert.equal(enviados.length, 1);
  const [primero] = enviados;
  assert.equal(primero.to, 'favio@ejemplo.com');
  assert.equal(primero.subject, 'Tienes 2 avisos sin ver en Pendientes');
  const enlace = `https://tablero.ejemplo/pendientes/?p=${pendiente.id}`;
  for (const parte of ['Hola, Favio:', '• Diego te mencionó en «Facturación <octubre>»', '> @Favio revisa el total & avísame',
    '• Diego creó «Facturación <octubre>» y te lo asignó', enlace, 'Abrir el tablero: https://tablero.ejemplo/pendientes/', 'Avisos por correo']) {
    assert.ok(primero.text.includes(parte), parte);
  }
  assert.ok(primero.text.indexOf('te mencionó') < primero.text.indexOf('te lo asignó'));
  assert.ok(primero.html.includes('Facturación &lt;octubre&gt;') && !primero.html.includes('<octubre>'));
  assert.ok(primero.html.includes(`href="${enlace}"`));
  // Lo que ya llegó por correo no se repite.
  await vuelta(enDias(1, 9, 40));
  assert.equal(enviados.length, 1);

  // Lo que ya vio no se manda, aunque ya pasaron los 2 días.
  await diego.data('POST', `/${pendiente.id}/comentarios`, { texto: 'Otra cosa, @Favio' });
  await favio.call('POST', '/notificaciones/leidas', {});
  await vuelta(enDias(3));
  assert.equal(enviados.length, 1);

  // Apagado no le llega nada; tampoco a la cuenta del equipo, que no es un perfil.
  assert.equal((await favio.call('PUT', '/yo/avisos-por-correo', { activo: 'no' })).status, 422);
  assert.deepEqual(await favio.data('PUT', '/yo/avisos-por-correo', { activo: false }), { activo: false });
  assert.equal((await call('PUT', '/yo/avisos-por-correo', { activo: false })).status, 404);
  assert.deepEqual(await yo(favio), { activo: false, correo: 'favio@ejemplo.com' });
  await diego.data('POST', `/${pendiente.id}/comentarios`, { texto: '¿Lo viste, @Favio?' });
  await vuelta(enDias(3, 9, 15));
  assert.equal(enviados.length, 1);

  // Encendido otra vez le llega lo nuevo; si falla el envío, se reintenta en la vuelta siguiente.
  await favio.data('PUT', '/yo/avisos-por-correo', { activo: true });
  fallar = true;
  await vuelta(enDias(3, 9, 20));
  assert.equal(enviados.length, 1);
  fallar = false;
  await vuelta(enDias(3, 9, 25));
  assert.equal(enviados.length, 2);
  assert.equal(enviados[1].subject, 'Diego te mencionó en «Facturación <octubre>»');
  assert.ok(!enviados[1].text.includes('te lo asignó'));

  // Si le llegó un día, al siguiente no: recién al otro, a las 9.
  await diego.data('POST', `/${pendiente.id}/comentarios`, { texto: 'Y otra, @Favio' });
  await vuelta(enDias(4));
  assert.equal(enviados.length, 2);
  await vuelta(enDias(5, 9, 0));
  assert.equal(enviados.length, 3);
  assert.ok(enviados[2].text.includes('Y otra'));
});

test('avisos por correo: esperan una hora sin verse y lo de más de 3 días ya no se manda', async (t) => {
  const enviados = [];
  const correo = { enviar: async (mensaje) => enviados.push(mensaje) };
  // La hora de envío es la de ahora mismo, para probar la espera de una hora.
  const ahora = Date.now() + 1000;
  const { server, entrarComo } = await startServer(t, { correo, reglasCorreo: { zona: 'UTC', hora: new Date(ahora).getUTCHours() } });
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  await favio.call('PATCH', `/perfiles/${favio.perfil.id}`, { correo: 'favio@ejemplo.com' });
  await diego.data('POST', '', { texto: 'Contrato', perfil_id: favio.perfil.id });
  await server.mandarAvisosPorCorreo(ahora);
  assert.equal(enviados.length, 0);

  const otro = await startServer(t, { correo, reglasCorreo: { zona: 'UTC' } });
  const diego2 = await otro.entrarComo('Diego');
  const favio2 = await otro.entrarComo('Favio');
  await favio2.call('PATCH', `/perfiles/${favio2.perfil.id}`, { correo: 'favio@ejemplo.com' });
  await diego2.data('POST', '', { texto: 'Contrato', perfil_id: favio2.perfil.id });
  await otro.server.mandarAvisosPorCorreo(enDias(4));
  assert.equal(enviados.length, 0);
  await otro.server.mandarAvisosPorCorreo(enDias(1));
  assert.equal(enviados.length, 1);
});

test('avisos por correo: un rebotado que su responsable no abrió va destacado en cada correo hasta que lo abra', async (t) => {
  const enviados = [];
  const correo = { enviar: async (mensaje) => enviados.push(mensaje) };
  const reglasCorreo = { zona: 'UTC', antiguedadMs: 30 * 24 * 60 * 60_000 };
  const { server, entrarComo } = await startServer(t, { correo, reglasCorreo, urlTablero: 'https://tablero.ejemplo/pendientes/' });
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  await favio.call('PATCH', `/perfiles/${favio.perfil.id}`, { correo: 'favio@ejemplo.com' });
  const vuelta = (momento) => server.mandarAvisosPorCorreo(momento);
  const { organizacion } = await diego.data('POST', '/organizaciones', { nombre: 'Mayugo' });
  const { proyecto } = await diego.data('POST', '/proyectos', { nombre: 'Vendeizi', organizacion_id: organizacion.id });
  const { pendiente } = await diego.data('POST', '', { texto: 'Pago <Visa>', perfil_id: favio.perfil.id, proyecto_id: proyecto.id });
  await favio.data('PATCH', `/${pendiente.id}`, { estado: 'hecho' });
  await diego.data('POST', `/${pendiente.id}/rebote`, { nota: 'Falla con tarjetas Visa.' });

  // Primero el rebotado, destacado; su aviso no se repite en la lista de lo que no vio.
  await vuelta(enDias(1));
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].subject, '⚠️ Rebotaron «Pago <Visa>» y todavía no lo abres');
  const { text, html } = enviados[0];
  // Cada pendiente con su organización y su proyecto.
  for (const parte of ['REBOTADO SIN ABRIR', '• «Pago <Visa>» (Mayugo › Vendeizi)', '> Falla con tarjetas Visa.', 'Lo rebotó Diego', `?p=${pendiente.id}`,
    'Diego creó «Pago <Visa>» y te lo asignó', 'Lo rebotado se repite en cada resumen']) {
    assert.ok(text.includes(parte), parte);
  }
  assert.match(text, /te lo asignó \([^)]+\)\n {2}Mayugo › Vendeizi\n/);
  assert.ok(text.indexOf('REBOTADO SIN ABRIR') < text.indexOf('te lo asignó'));
  assert.ok(!text.includes('rebotó «'));
  assert.ok(html.includes('Pago &lt;Visa&gt;') && !html.includes('<Visa>'));
  for (const parte of ['Rebotado sin abrir', 'Mayugo › Vendeizi', 'Otras actividades relacionadas', 'https://tablero.ejemplo/pendientes/correo/robot.png']) {
    assert.ok(html.includes(parte), parte);
  }

  // Aunque ya vio todos sus avisos, se le recuerda en cada correo (como mucho cada 2 días) mientras no lo abra.
  await favio.call('POST', '/notificaciones/leidas', {});
  await vuelta(enDias(2));
  assert.equal(enviados.length, 1);
  await vuelta(enDias(3));
  assert.equal(enviados.length, 2);
  assert.equal(enviados[1].subject, '⚠️ Rebotaron «Pago <Visa>» y todavía no lo abres');
  assert.ok(!enviados[1].text.includes('OTRAS ACTIVIDADES'));

  // Con dos, el asunto los cuenta.
  const otro = (await diego.data('POST', '', { texto: 'Exportar reporte', perfil_id: favio.perfil.id })).pendiente;
  await favio.data('PATCH', `/${otro.id}`, { estado: 'hecho' });
  await diego.data('POST', `/${otro.id}/rebote`, {});
  await favio.call('POST', '/notificaciones/leidas', {});
  await vuelta(enDias(5));
  assert.equal(enviados[2].subject, '⚠️ Tienes 2 pendientes rebotados sin abrir');

  // Abiertos, ya no llegan.
  await favio.data('GET', `/${pendiente.id}`);
  await favio.data('GET', `/${otro.id}`);
  await vuelta(enDias(7));
  assert.equal(enviados.length, 3);
});

test('avisos por correo: lo que te pidieron revisar y no abriste va en su caja en cada correo hasta que lo abras', async (t) => {
  const enviados = [];
  const correo = { enviar: async (mensaje) => enviados.push(mensaje) };
  const reglasCorreo = { zona: 'UTC', antiguedadMs: 30 * 24 * 60 * 60_000 };
  const { server, entrarComo } = await startServer(t, { correo, reglasCorreo, urlTablero: 'https://tablero.ejemplo/pendientes/' });
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  await favio.call('PATCH', `/perfiles/${favio.perfil.id}`, { correo: 'favio@ejemplo.com' });
  const vuelta = (momento) => server.mandarAvisosPorCorreo(momento);
  const { pendiente } = await diego.data('POST', '', { texto: 'Login con Google', perfil_id: diego.perfil.id, estado: 'hecho' });
  await diego.data('POST', `/${pendiente.id}/revision`, { revisores: [favio.perfil.id] });

  await vuelta(enDias(1));
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].subject, '🔍 Diego te pidió revisar «Login con Google»');
  for (const parte of ['TE PIDIERON REVISAR', '• «Login con Google»\n  Te lo pidió Diego', `?p=${pendiente.id}`, 'Lo que te pidieron revisar se repite']) {
    assert.ok(enviados[0].text.includes(parte), parte);
  }
  assert.ok(!enviados[0].text.includes('te pidió revisar «'), 'su aviso no se repite en la lista');

  // Leer la campana no basta: llega otra vez hasta que lo abra.
  await favio.call('POST', '/notificaciones/leidas', {});
  await vuelta(enDias(3));
  assert.equal(enviados.length, 2);
  await favio.data('GET', `/${pendiente.id}`);
  await vuelta(enDias(5));
  assert.equal(enviados.length, 2);
});

test('avisos por correo: sin configurar no se mandan ni aparecen', async (t) => {
  const { call, entrarComo } = await startServer(t);
  const favio = await entrarComo('Favio');
  assert.equal((await favio.data('GET', '/yo')).usuario.avisos_por_correo, null);
  assert.equal((await favio.call('PUT', '/yo/avisos-por-correo', { activo: false })).status, 404);
  assert.ok(call);
});

test('IA: en una nota redacta como apuntes del curso, y solo en las notas propias', async (t) => {
  const pedidos = [];
  const proveedor = await startProveedor(t, async (ruta, cuerpo) => {
    pedidos.push(cuerpo);
    const texto = cuerpo.input.includes('largo') ? 'x'.repeat(9000) : '## Integración por partes\n\n- Se elige **u** y dv.';
    return { json: { status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify({ texto }) }] }] } };
  });
  const { data, diego, favio, junior } = await conNotas(t, { basesIA: { gemini: proveedor.url } });
  await data('PUT', '/ia', { proveedor: 'gemini', claves: { gemini: 'AIza-falsa-notas' } });
  const { curso } = await diego.data('POST', '/notas/cursos', { nombre: 'Cálculo II' });
  const { nota } = await diego.data('POST', `/notas/cursos/${curso.id}/notas`, { titulo: 'Integrales' });
  await diego.data('PATCH', `/notas/${nota.id}`, { contenido: documento('Hoy vimos sustitución.') });

  const { redaccion } = await diego.data('POST', '/ia/redactar', { texto: 'resume integracion por partes', donde: 'nota', nota_id: nota.id });
  assert.equal(redaccion.texto, '## Integración por partes\n\n- Se elige **u** y dv.');
  const [pedido] = pedidos;
  assert.equal(pedido.input, 'resume integracion por partes');
  for (const parte of ['apuntes de estudio', 'Curso: Cálculo II', 'Nota: Integrales', 'La nota hasta ahora (el principio): Hoy vimos sustitución.']) {
    assert.ok(pedido.system_instruction.includes(parte), parte);
  }
  assert.ok(!/Personas:|diego@ejemplo/.test(pedido.system_instruction));
  assert.equal((await diego.data('POST', '/ia/redactar', { texto: 'algo largo', donde: 'nota', nota_id: nota.id })).redaccion.texto.length, 8000);

  assert.equal((await favio.call('POST', '/ia/redactar', { texto: 'hola', donde: 'nota', nota_id: nota.id })).status, 404);
  assert.equal((await junior.call('POST', '/ia/redactar', { texto: 'hola', donde: 'nota', nota_id: nota.id })).status, 404);
  assert.equal((await data('POST', '/ia/redactar', { texto: 'hola', donde: 'nota', nota_id: nota.id })).error, 'not_found');
  assert.equal((await diego.data('POST', '/ia/redactar', { texto: 'hola', donde: 'nota' })).error, 'nota_id_invalido');
  assert.equal(pedidos.length, 2);
});

test('checklists diarios: crean un pendiente por día con sus casillas, marcarlas lo avanza y lo que falta queda incumplido', async (t) => {
  const { server, call, data, entrarComo } = await startServer(t, { zonaEquipo: 'UTC' });
  const diego = await entrarComo('Diego');
  const junior = await entrarComo('Junior');
  const hoy = new Date().toISOString().slice(0, 10);
  const enDias = (dias) => Date.now() + dias * 24 * 60 * 60_000;
  const deChecklist = async (id) => (await data('GET', '')).pendientes.filter((p) => p.checklist_id === id).sort((a, b) => a.fecha.localeCompare(b.fecha));

  // Validaciones.
  assert.equal((await diego.call('POST', '/checklists', { titulo: 'Apertura', casillas: [] })).status, 422);
  assert.equal((await diego.call('POST', '/checklists', { titulo: 'Apertura', casillas: ['  '] })).status, 422);
  assert.equal((await diego.call('POST', '/checklists', { titulo: 'Apertura', casillas: ['Abrir'], dias: [0] })).status, 422);
  assert.equal((await diego.call('POST', '/checklists', { titulo: 'Apertura', casillas: ['Abrir'], perfil_id: crypto.randomUUID() })).status, 422);

  // Al crearlo, si hoy le toca, ya está el pendiente de hoy: para Junior, con sus casillas y la etiqueta «schedule».
  const respuesta = await diego.call('POST', '/checklists', { titulo: 'Apertura de tienda', casillas: ['Abrir caja', 'Limpiar vitrinas'], perfil_id: junior.perfil.id });
  assert.equal(respuesta.status, 201);
  const { checklist } = await respuesta.json();
  assert.deepEqual([checklist.dias, checklist.activo, checklist.creado_por, checklist.casillas], [[1, 2, 3, 4, 5, 6, 7], true, diego.perfil.id, ['Abrir caja', 'Limpiar vitrinas']]);
  assert.equal(checklist.dias.length, 7);
  let [deHoy] = await deChecklist(checklist.id);
  assert.match(deHoy.texto, /^Apertura de tienda · \S+ \d+ \S+$/);
  assert.deepEqual([deHoy.fecha, deHoy.perfil_id, deHoy.creado_por, deHoy.estado, deHoy.incumplido_en], [hoy, junior.perfil.id, diego.perfil.id, 'pendiente', null]);
  assert.deepEqual(deHoy.casillas.map((c) => [c.texto, c.hecho_en]), [['Abrir caja', null], ['Limpiar vitrinas', null]]);
  const { etiquetas } = await data('GET', '/etiquetas');
  assert.deepEqual(deHoy.etiquetas, [etiquetas.find((e) => e.nombre === 'schedule').id]);
  const [aviso] = (await junior.data('GET', '/notificaciones')).notificaciones;
  assert.deepEqual([aviso.actividad.tipo, aviso.actividad.datos.checklist], ['creado', true]);
  // Una vuelta más no lo repite.
  assert.deepEqual(server.revisarChecklists(), { creados: [], incumplidos: [] });
  assert.equal((await deChecklist(checklist.id)).length, 1);
  assert.deepEqual((await diego.data('GET', '/checklists')).checklists[0].historial.map((d) => [d.fecha, d.total, d.hechas]), [[hoy, 2, 0]]);

  // Marcar la primera lo pasa a Haciendo; la segunda, a Hecho. Queda en el historial quién la marcó, sin avisar a nadie.
  const [abrir, limpiar] = deHoy.casillas;
  let marcado = await junior.data('PATCH', `/casillas/${abrir.id}`, { hecha: true });
  assert.equal(marcado.pendiente.estado, 'haciendo');
  assert.equal(marcado.pendiente.casillas[0].hecho_por, 'Junior');
  marcado = await junior.data('PATCH', `/casillas/${limpiar.id}`, { hecha: true });
  assert.equal(marcado.pendiente.estado, 'hecho');
  const { actividad } = await data('GET', `/${deHoy.id}/actividad`);
  assert.equal(actividad.filter((a) => a.tipo === 'casilla').length, 2);
  assert.deepEqual(actividad.find((a) => a.tipo === 'casilla').datos.hecha, true);
  assert.equal((await diego.data('GET', '/notificaciones')).notificaciones.filter((n) => n.actividad.tipo === 'casilla').length, 0);
  // Desmarcar la deja sin hacer (el estado no vuelve atrás solo).
  marcado = await junior.data('PATCH', `/casillas/${limpiar.id}`, { hecha: false });
  assert.deepEqual([marcado.pendiente.casillas[1].hecho_en, marcado.pendiente.estado], [null, 'hecho']);
  await junior.data('PATCH', `/casillas/${limpiar.id}`, { hecha: true });

  // Al día siguiente hay uno nuevo; el de hoy, completo, no queda incumplido.
  const manana = server.revisarChecklists(enDias(1));
  assert.deepEqual([manana.creados.length, manana.incumplidos], [1, []]);
  // Al otro día, el de mañana (sin marcar nada) queda incumplido y se le avisa a Diego, que hizo el checklist.
  const pasado = server.revisarChecklists(enDias(2));
  assert.equal(pasado.creados.length, 1);
  assert.equal(pasado.incumplidos.length, 1);
  const dias = await deChecklist(checklist.id);
  assert.deepEqual(dias.map((p) => Boolean(p.incumplido_en)), [false, true, false]);
  const incumplido = (await diego.data('GET', '/notificaciones')).notificaciones.find((n) => n.actividad.tipo === 'incumplido');
  assert.deepEqual(incumplido.actividad.datos, {
    checklist: 'Apertura de tienda', fecha: dias[1].fecha, responsable: 'Junior', faltan: ['Abrir caja', 'Limpiar vitrinas'], hechas: 0, total: 2,
  });
  assert.equal((await junior.data('GET', '/notificaciones')).notificaciones.some((n) => n.actividad.tipo === 'incumplido'), false);
  // Solo una vez.
  assert.deepEqual(server.revisarChecklists(enDias(3)).incumplidos.length, 1);
  assert.deepEqual(server.revisarChecklists(enDias(3)).incumplidos, []);

  // Solo los días que le tocan, y nada si está pausado. Lo que se cambia vale para los próximos.
  const manianaEs = new Date(enDias(4)).getUTCDay() || 7;
  await diego.data('PATCH', `/checklists/${checklist.id}`, { dias: [1, 2, 3, 4, 5, 6, 7].filter((d) => d !== manianaEs), casillas: ['Abrir caja'] });
  assert.deepEqual(server.revisarChecklists(enDias(4)).creados, []);
  await diego.data('PATCH', `/checklists/${checklist.id}`, { dias: [manianaEs], activo: false });
  assert.deepEqual(server.revisarChecklists(enDias(4)).creados, []);
  await diego.data('PATCH', `/checklists/${checklist.id}`, { activo: true });
  const [nuevo] = server.revisarChecklists(enDias(4)).creados;
  assert.deepEqual((await data('GET', `/${nuevo}`)).pendiente.casillas.map((c) => c.texto), ['Abrir caja']);

  // Las casillas van en cualquier pendiente.
  const { pendiente: suelto } = await diego.data('POST', '', { texto: 'Preparar la feria' });
  let { pendiente } = await diego.data('POST', `/${suelto.id}/casillas`, { texto: 'Stand' });
  ({ pendiente } = await diego.data('POST', `/${suelto.id}/casillas`, { texto: 'Folletos' }));
  assert.deepEqual(pendiente.casillas.map((c) => c.texto), ['Stand', 'Folletos']);
  ({ pendiente } = await diego.data('PATCH', `/casillas/${pendiente.casillas[0].id}`, { texto: 'Armar el stand' }));
  ({ pendiente } = await diego.data('DELETE', `/casillas/${pendiente.casillas[1].id}`));
  assert.deepEqual(pendiente.casillas.map((c) => c.texto), ['Armar el stand']);
  assert.equal((await diego.call('POST', `/${suelto.id}/casillas`, { texto: '' })).status, 422);
  assert.equal((await diego.call('PATCH', `/casillas/${crypto.randomUUID()}`, { hecha: true })).status, 404);

  // Al borrarlo, sus pendientes se quedan (sin checklist).
  assert.equal((await diego.call('DELETE', `/checklists/${checklist.id}`)).status, 200);
  assert.deepEqual((await diego.data('GET', '/checklists')).checklists, []);
  assert.equal((await data('GET', '')).pendientes.filter((p) => p.etiquetas.length && p.texto.startsWith('Apertura de tienda')).length, 5);
  assert.equal((await call('DELETE', `/checklists/${checklist.id}`)).status, 404);
});

test('urgentes y recordatorios: suenan a su responsable cada hora (en horario) o a su hora, hasta que pasa a Hecho', async (t) => {
  const { server, call, data, entrarComo } = await startServer(t, { zonaEquipo: 'UTC', horarioUrgentes: { desde: 0, hasta: 24 } });
  const diego = await entrarComo('Diego');
  const junior = await entrarComo('Junior');
  const avisosDe = async (quien, tipo) => (await quien.data('GET', '/notificaciones')).notificaciones.filter((n) => n.actividad.tipo === tipo);
  const enHoras = (horas) => Date.now() + horas * 60 * 60_000 + 1000;

  assert.equal((await diego.call('POST', '', { texto: 'X', urgente: 'si' })).status, 422);
  assert.equal((await diego.call('POST', '', { texto: 'X', recordar_en: 'mañana' })).status, 422);

  // Marcarlo urgente le avisa a su responsable enseguida, y queda en el historial.
  const { pendiente } = await diego.data('POST', '', { texto: 'Caja sin cambio', perfil_id: junior.perfil.id });
  const { pendiente: urgente } = await diego.data('PATCH', `/${pendiente.id}`, { urgente: true });
  assert.ok(urgente.urgente_en);
  assert.equal(urgente.urgente_por, diego.perfil.id);
  assert.deepEqual((await avisosDe(junior, 'urgente')).map((n) => n.actividad.datos), [{ urgente: true }]);

  // Antes de la hora no suena; a la hora, sí (y una sola vez por hora).
  assert.deepEqual(server.avisarConHora(Date.now()), []);
  assert.deepEqual(server.avisarConHora(enHoras(1)), [pendiente.id]);
  assert.deepEqual(server.avisarConHora(enHoras(1.5)), []);
  assert.deepEqual(server.avisarConHora(enHoras(2.1)), [pendiente.id]);
  const sinCumplir = await avisosDe(junior, 'urgente_sin_cumplir');
  assert.equal(sinCumplir.length, 2);
  // Solo el último queda sin leer, y no le llega a quien lo marcó.
  assert.deepEqual(sinCumplir.map((n) => [n.leida, n.actividad.datos.horas]), [[false, 2], [true, 1]]);
  assert.deepEqual(await avisosDe(diego, 'urgente_sin_cumplir'), []);

  // Fuera del horario no suena.
  const fueraDeHora = await startServer(t, { zonaEquipo: 'UTC', horarioUrgentes: { desde: 0, hasta: 0 } });
  const { pendiente: otro } = await fueraDeHora.data('POST', '', { texto: 'Otro', urgente: true });
  assert.equal(Boolean(otro.urgente_en), true);
  assert.deepEqual(fueraDeHora.server.avisarConHora(enHoras(3)), []);

  // Al pasar a Hecho se calla; quitarlo de urgente también.
  await junior.data('PATCH', `/${pendiente.id}`, { estado: 'hecho' });
  assert.deepEqual(server.avisarConHora(enHoras(4)), []);
  const { pendiente: calmado } = await diego.data('PATCH', `/${pendiente.id}`, { urgente: false, estado: 'haciendo' });
  assert.equal(calmado.urgente_en, null);
  assert.deepEqual(server.avisarConHora(enHoras(6)), []);
  const { actividad } = await data('GET', `/${pendiente.id}/actividad`);
  assert.deepEqual(actividad.filter((a) => a.tipo === 'urgente').map((a) => a.datos.urgente), [false, true]);

  // Recordatorio: suena una vez, a su hora, a su responsable; sin responsable, a quien lo creó.
  const dentroDeUnaHora = new Date(enHoras(1)).toISOString();
  const { pendiente: conHora } = await diego.data('POST', '', { texto: 'Llamar al proveedor', perfil_id: junior.perfil.id, recordar_en: dentroDeUnaHora });
  const { pendiente: sinResponsable } = await diego.data('POST', '', { texto: 'Pagar luz', recordar_en: dentroDeUnaHora });
  assert.equal(conHora.recordar_en, dentroDeUnaHora);
  assert.deepEqual(server.avisarConHora(Date.now()), []);
  assert.deepEqual(server.avisarConHora(enHoras(1.1)).sort(), [conHora.id, sinResponsable.id].sort());
  assert.deepEqual(server.avisarConHora(enHoras(2.2)), []);
  assert.equal((await avisosDe(junior, 'recordatorio')).length, 1);
  assert.deepEqual((await avisosDe(diego, 'recordatorio')).map((n) => n.actividad.texto_pendiente), ['Pagar luz']);
  // Cambiarle la hora lo vuelve a programar; ponerle null lo quita.
  const { pendiente: reprogramado } = await diego.data('PATCH', `/${conHora.id}`, { recordar_en: new Date(enHoras(3)).toISOString() });
  assert.equal(reprogramado.recordado_en, null);
  assert.deepEqual(server.avisarConHora(enHoras(3.1)), [conHora.id]);
  assert.equal((await diego.data('PATCH', `/${conHora.id}`, { recordar_en: null })).pendiente.recordar_en, null);
  assert.equal((await call('GET', `/${conHora.id}/actividad`)).status, 200);
});

test('un checklist con hora le suena a su responsable a esa hora cada día', async (t) => {
  const { server, data, entrarComo } = await startServer(t, { zonaEquipo: 'America/Lima' });
  const diego = await entrarComo('Diego');
  const junior = await entrarComo('Junior');
  assert.equal((await diego.call('POST', '/checklists', { titulo: 'X', casillas: ['a'], hora: '25:00' })).status, 422);
  const { checklist } = await diego.data('POST', '/checklists', { titulo: 'Apertura', casillas: ['Abrir caja'], perfil_id: junior.perfil.id, hora: '08:30' });
  assert.equal(checklist.hora, '08:30');
  // El de pasado mañana (revisado a las 00:05 de ese día) suena a las 8:30 de Lima (13:30 UTC).
  const { fecha } = diaEnZona(Date.now() + 2 * 24 * 60 * 60_000, 'America/Lima');
  const [id] = server.revisarChecklists(Date.parse(instanteEnZona(fecha, '00:05', 'America/Lima'))).creados;
  const { pendiente } = await data('GET', `/${id}`);
  assert.equal(pendiente.recordar_en, `${pendiente.fecha}T13:30:00.000Z`);
  server.avisarConHora(Date.parse(pendiente.recordar_en) + 1000);

  // Si sigue sin completarse, le recuerda cada hora (en horario) hasta que pase a Hecho; solo el último queda sin leer.
  const sonó = Date.parse(pendiente.recordar_en) + 1000;
  assert.deepEqual(server.avisarConHora(sonó + 30 * 60_000), []);
  const enHoraDe = (h) => {
    const { hora } = { hora: Number(new Intl.DateTimeFormat('en-US', { timeZone: 'America/Lima', hour: 'numeric', hourCycle: 'h23' }).format(h)) };
    return hora >= 8 && hora < 20;
  };
  assert.equal(enHoraDe(sonó + 60 * 60_000), true);
  assert.deepEqual(server.avisarConHora(sonó + 60 * 60_000), [id]);
  assert.deepEqual(server.avisarConHora(sonó + 2 * 60 * 60_000 + 1000), [id]);
  const sinTerminar = (await junior.data('GET', '/notificaciones')).notificaciones.filter((n) => n.actividad.tipo === 'checklist_sin_terminar');
  assert.deepEqual(sinTerminar.map((n) => [n.leida, n.actividad.datos.hechas, n.actividad.datos.total, n.actividad.datos.faltan]),
    [[false, 0, 1, ['Abrir caja']], [true, 0, 1, ['Abrir caja']]]);
  // Al completarlo (pasa a Hecho), se calla.
  const { pendiente: conCasillas } = await data('GET', `/${id}`);
  await junior.data('PATCH', `/casillas/${conCasillas.casillas[0].id}`, { hecha: true });
  assert.deepEqual(server.avisarConHora(sonó + 4 * 60 * 60_000), []);

  // Al ponerle hora a un checklist, el pendiente de hoy la toma (si todavía no pasó); sin hora, deja de sonar.
  const { checklist: otro } = await diego.data('POST', '/checklists', { titulo: 'Cierre', casillas: ['Cerrar caja'], perfil_id: junior.perfil.id });
  const hoy = (await data('GET', '')).pendientes.find((p) => p.checklist_id === otro.id);
  assert.equal(hoy.recordar_en, null);
  await diego.data('PATCH', `/checklists/${otro.id}`, { hora: '23:59' });
  const conHora = (await data('GET', `/${hoy.id}`)).pendiente.recordar_en;
  assert.equal(conHora, instanteEnZona(hoy.fecha, '23:59', 'America/Lima'));
  await diego.data('PATCH', `/checklists/${otro.id}`, { hora: null });
  assert.equal((await data('GET', `/${hoy.id}`)).pendiente.recordar_en, null);
  // Sonó el de pasado mañana y no el de Cierre. (El de hoy de Apertura también suena si a esta hora todavía no eran
  // las 8:30 de Lima: por eso no se compara la lista entera.)
  const avisos = (await junior.data('GET', '/notificaciones')).notificaciones.filter((n) => n.actividad.tipo === 'recordatorio');
  const sonaron = avisos.map((n) => n.actividad.pendiente_id);
  assert.ok(sonaron.includes(id));
  assert.ok(!sonaron.includes(hoy.id));
});

test('un anuncio puede ir a varias áreas: le llega a las personas de cada una, y sigue si se borra una de ellas', async (t) => {
  const { data, call, entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const junior = await entrarComo('Junior');
  const favio = await entrarComo('Favio');
  const { area: marketing } = await data('POST', '/areas', { nombre: 'Marketing', miembros: [junior.perfil.id] });
  const { area: ops } = await data('POST', '/areas', { nombre: 'Operaciones', miembros: [favio.perfil.id] });
  assert.equal((await diego.call('POST', '/anuncios', { texto: 'X', areas: ['no-existe'] })).status, 422);
  const { anuncio } = await diego.data('POST', '/anuncios', { texto: 'Reunión el viernes', areas: [marketing.id, ops.id] });
  assert.deepEqual(anuncio.areas, [marketing.id, ops.id]);
  assert.equal(anuncio.area_id, null);
  assert.deepEqual(anuncio.destinatarios.sort(), [junior.perfil.id, favio.perfil.id].sort());
  for (const persona of [junior, favio]) {
    const avisos = (await persona.data('GET', '/notificaciones')).notificaciones.filter((n) => n.actividad.tipo === 'anuncio');
    assert.equal(avisos[0].actividad.datos.area, 'Marketing, Operaciones');
  }
  // area_id, como antes, es una sola.
  const { anuncio: deUna } = await diego.data('POST', '/anuncios', { texto: 'Solo marketing', area_id: marketing.id });
  assert.deepEqual([deUna.areas, deUna.area_id], [[marketing.id], marketing.id]);
  const { anuncio: cambiado } = await diego.data('PATCH', `/anuncios/${deUna.id}`, { areas: [] });
  assert.deepEqual([cambiado.areas, cambiado.area_id], [[], null]);

  // Al borrar Marketing, el de las dos áreas queda para Operaciones.
  assert.equal((await call('DELETE', `/areas/${marketing.id}`)).status, 200);
  const { anuncios } = await data('GET', '/anuncios');
  const quedo = anuncios.find((a) => a.id === anuncio.id);
  assert.deepEqual([quedo.areas, quedo.area_id, quedo.destinatarios], [[ops.id], ops.id, [favio.perfil.id]]);
});

test('avisos de la IA: de un mensaje suelto en Haciendo, la IA avisa a quien debe saberlo, y su autor lo puede deshacer', async (t) => {
  const respuestas = [];
  const proveedor = await startProveedor(t, async () => {
    const mensajes = respuestas.shift() ?? [];
    return { json: { status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify({ mensajes }) }] }] } };
  });
  const espera = (ms) => new Promise((listo) => setTimeout(listo, ms));
  const esperarPedidos = async (cuantos) => {
    for (let i = 0; i < 300 && proveedor.pedidos.length < cuantos; i++) await espera(10);
    assert.equal(proveedor.pedidos.length, cuantos);
    await espera(80);
  };
  const textoDe = (pedido) => (typeof pedido.cuerpo.input === 'string' ? pedido.cuerpo.input : pedido.cuerpo.input[0].text);
  const { data, entrarComo } = await startServer(t, { basesIA: { gemini: proveedor.url }, esperaAvisosIAMs: 250 });
  const diego = await entrarComo('Diego');
  const junior = await entrarComo('Junior');
  const favio = await entrarComo('Favio');
  await diego.data('PUT', '/memoria', { texto: '- Favio revisa los pagos', version: 0 });
  const { pendiente } = await diego.data('POST', '', { texto: 'Checkout de Vendeizi', perfil_id: junior.perfil.id, revisores: [favio.perfil.id], estado: 'haciendo' });
  const id = pendiente.id;
  const comentar = (quien, texto) => quien.data('POST', `/${id}/comentarios`, { texto });
  const avisosIA = async (quien) => (await quien.data('GET', '/notificaciones')).notificaciones.filter((n) => n.actividad.tipo === 'aviso_ia');

  // Sin IA configurada, nada.
  await comentar(junior, 'Empiezo');
  await data('PUT', '/ia', { proveedor: 'gemini', claves: { gemini: 'AIza-falsa-avisos' } });

  // Un mensaje suelto: la IA lee el pendiente, el chat y la memoria, y avisa al revisor (nunca a quien escribió ni a un
  // nombre que no existe).
  respuestas.push([{ mensaje: 'm2', intencion: 'pide_revision', avisar: [
    { persona: 'favio', motivo: 'Pide revisión y es el revisor' }, { persona: 'Junior', motivo: 'x' }, { persona: 'Nadie', motivo: 'x' },
  ] }]);
  const { comentario } = await comentar(junior, 'Ya está en producción. ¿Me ayudan a revisarlo?');
  await esperarPedidos(1);
  const pedido = textoDe(proveedor.pedidos[0]);
  assert.match(proveedor.pedidos[0].cuerpo.system_instruction, /Favio revisa los pagos/);
  assert.match(pedido, /Pendiente #\d+: «Checkout de Vendeizi» \(Haciendo\)/);
  assert.match(pedido, /Revisores: Favio/);
  assert.match(pedido, /\[m2\] .* · Junior \(A ANALIZAR\): Ya está en producción/);
  assert.match(pedido, /Mensajes a analizar: m1, m2/);
  // "Empiezo" es de antes de configurar la IA, pero es reciente: también se mira (y la IA no lo nombró: nadie).
  const deFavio = await avisosIA(favio);
  assert.equal(deFavio.length, 1);
  assert.deepEqual(deFavio[0].actividad.datos.avisados, [{ nombre: 'Favio', motivo: 'Pide revisión y es el revisor' }]);
  assert.deepEqual([deFavio[0].actividad.autor, deFavio[0].actividad.datos.de, deFavio[0].leida], ['IA', 'Junior', false]);
  let { comentarios } = await junior.data('GET', `/${id}/comentarios`);
  assert.deepEqual(comentarios.find((c) => c.id === comentario.id).avisos_ia,
    { intencion: 'pide_revision', avisados: [{ perfil_id: favio.perfil.id, nombre: 'Favio', motivo: 'Pide revisión y es el revisor' }] });

  // Favio ya está en la conversación: el siguiente mensaje suelto le llega solo, y la IA no se lo vuelve a avisar.
  respuestas.push([{ mensaje: 'm3', intencion: 'pregunta', avisar: [{ persona: 'Favio', motivo: 'otra vez' }] }]);
  await comentar(junior, '¿Lo pudiste ver?');
  assert.equal((await favio.data('GET', '/notificaciones')).notificaciones[0].actividad.datos.extracto, '¿Lo pudiste ver?');
  await esperarPedidos(2);
  assert.match(textoDe(proveedor.pedidos[1]), /Ya están en la conversación .*: Junior, Favio/);
  assert.equal((await avisosIA(favio)).length, 1);

  // Si quien escribe etiqueta a alguien en el mensaje siguiente, ya avisó él: la IA no lo mira.
  await comentar(junior, 'Falta el logo');
  await comentar(junior, '@Diego ¿me pasas el logo?');
  await espera(400);
  assert.equal(proveedor.pedidos.length, 2);

  // Solo su autor lo deshace; se va el aviso.
  assert.equal((await favio.call('DELETE', `/comentarios/${comentario.id}/avisos-ia`)).status, 403);
  const { comentario: deshecho } = await junior.data('DELETE', `/comentarios/${comentario.id}/avisos-ia`);
  assert.ok(deshecho.avisos_ia.deshecho_en);
  assert.deepEqual(await avisosIA(favio), []);

  // Fuera de Haciendo no se mira.
  await junior.data('PATCH', `/${id}`, { estado: 'pendiente' });
  await comentar(junior, 'Lo dejo para mañana');
  await espera(400);
  assert.equal(proveedor.pedidos.length, 2);
  // Y el equipo lo puede apagar.
  await data('PUT', '/ia', { avisos_automaticos: false });
  assert.equal((await data('GET', '/ia')).ia.avisos_automaticos, false);
});

test('tipos por área: cada una tiene los suyos (de una plantilla o creados), y un pendiente solo lleva los de su área', async (t) => {
  const { call, data } = await startServer(t);
  const { areas, plantillas } = await data('GET', '/areas');
  assert.deepEqual(areas, []);
  assert.deepEqual(plantillas.map((p) => p.id), ['desarrollo', 'marketing', 'operaciones', 'rrhh']);

  // Al crearla: con plantilla, la que se llama como ella o, si no hay, sin tipos.
  const { area: desarrollo } = await data('POST', '/areas', { nombre: 'Desarrollo', plantilla: 'desarrollo' });
  const { area: operaciones } = await data('POST', '/areas', { nombre: 'Operaciones' });
  const { area: legal } = await data('POST', '/areas', { nombre: 'Legal' });
  assert.deepEqual(desarrollo.tipos.map((tipo) => tipo.clave).slice(0, 2), ['feat', 'fix']);
  assert.equal(operaciones.tipos[0].clave, 'compra');
  assert.deepEqual([legal.tipos, legal.usa_tipos], [[], false]);
  assert.equal((await call('POST', '/areas', { nombre: 'Ventas', plantilla: 'nada' })).status, 422);

  // Se crean, cambian y borran; la clave va sin espacios ni repetirse en el área.
  const conContrato = (await data('POST', `/areas/${legal.id}/tipos`, { clave: 'Contrato:', descripcion: 'Redactar o revisar un contrato', color: '#2563EB' })).area;
  const contrato = conContrato.tipos[0];
  assert.deepEqual([contrato.clave, contrato.descripcion, contrato.color, conContrato.usa_tipos], ['contrato', 'Redactar o revisar un contrato', '#2563EB', true]);
  assert.equal((await call('POST', `/areas/${legal.id}/tipos`, { clave: 'contrato' })).status, 409);
  assert.equal((await call('POST', `/areas/${legal.id}/tipos`, { clave: 'dos palabras' })).status, 422);
  // Una plantilla agrega los que faltan, sin repetir.
  const conPlantilla = (await data('POST', `/areas/${legal.id}/tipos`, { plantilla: 'rrhh' })).area;
  assert.deepEqual(conPlantilla.tipos.map((tipo) => tipo.clave).slice(0, 3), ['contrato', 'selección', 'ingreso']);
  assert.equal((await data('POST', `/areas/${legal.id}/tipos`, { plantilla: 'rrhh' })).area.tipos.length, conPlantilla.tipos.length);

  // Un pendiente lleva los de su área; sin área, los de siempre.
  assert.equal((await data('POST', '', { texto: 'Revisar el contrato', area_id: legal.id, tipo: 'contrato' })).pendiente.tipo, 'contrato');
  assert.equal((await call('POST', '', { texto: 'Arreglar el login', area_id: legal.id, tipo: 'fix' })).status, 422);
  assert.equal((await data('POST', '', { texto: 'Arreglar el login', area_id: null, tipo: 'fix' })).pendiente.tipo, 'fix');
  const { pendiente } = await data('POST', '', { texto: 'Pedir cajas', area_id: operaciones.id, tipo: 'compra' });
  // Al pasar a un área que no lo tiene, se le cae el tipo.
  assert.equal((await data('PATCH', `/${pendiente.id}`, { area_id: desarrollo.id })).pendiente.tipo, null);
  assert.equal((await call('PATCH', `/${pendiente.id}`, { tipo: 'compra' })).status, 422);

  // Cambiar la clave la cambia en sus pendientes; borrarlo se la quita.
  const { pendiente: otro } = await data('POST', '', { texto: 'Firmar el acuerdo', area_id: legal.id, tipo: 'contrato' });
  await data('PATCH', `/areas/${legal.id}/tipos/${contrato.id}`, { clave: 'acuerdo', color: '#DC2626' });
  assert.equal((await data('GET', `/${otro.id}`)).pendiente.tipo, 'acuerdo');
  const sinAcuerdo = (await data('DELETE', `/areas/${legal.id}/tipos/${contrato.id}`)).area;
  assert.ok(!sinAcuerdo.tipos.some((tipo) => tipo.clave === 'acuerdo'));
  assert.equal((await data('GET', `/${otro.id}`)).pendiente.tipo, null);
  assert.equal((await call('DELETE', `/areas/${desarrollo.id}/tipos/${contrato.id}`)).status, 404);
});

test('IA: /recomendar deja en el chat cómo abordar el pendiente y cada acción que propone se hace con un clic', async (t) => {
  let respuesta = null;
  const proveedor = await startProveedor(t, async (ruta, cuerpo) => {
    if (/sin tipo/.test(cuerpo.system_instruction)) {
      return { json: { status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: '{"tipo":null}' }] }] } };
    }
    return { json: { status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify(respuesta) }] }] } };
  });
  const { data, entrarComo } = await startServer(t, { basesIA: { gemini: proveedor.url }, urlTablero: 'https://tablero.test/pendientes/' });
  const diego = await entrarComo('Diego');
  const alberto = await entrarComo('Favio');
  const franklin = await entrarComo('Junior');
  const { organizacion } = await diego.data('POST', '/organizaciones', { nombre: 'Mayugo', compartida: true });
  const { proyecto } = await diego.data('POST', '/proyectos', { nombre: 'Instituto', organizacion_id: organizacion.id });
  const descripcion = JSON.stringify([{ type: 'paragraph', content: [{ type: 'text', text: 'A partir de hoy, como mínimo 5 videos diarios para el Instituto.', styles: {} }] }]);
  const { pendiente } = await diego.data('POST', '', {
    texto: 'Producción diaria de videos', proyecto_id: proyecto.id, perfil_id: alberto.perfil.id, revisores: [franklin.perfil.id], descripcion,
  });
  const id = pendiente.id;
  const esperar = async (trabajo, quien = diego) => {
    let listo;
    do listo = await quien.call('GET', `/ia/sugerir/${trabajo}`); while ((await listo.clone().json()).estado === 'pensando');
    return listo;
  };

  // Sin IA configurada, el trabajo termina con el error.
  const { trabajo: sinIA } = await diego.data('POST', `/${id}/recomendacion`);
  assert.equal((await (await esperar(sinIA)).json()).error, 'ia_no_configurada');
  await data('PUT', '/ia', { proveedor: 'gemini', claves: { gemini: 'AIza-falsa-rec' } });
  assert.equal((await diego.call('POST', '/00000000-0000-0000-0000-000000000000/recomendacion')).status, 404);

  respuesta = {
    mensaje: 'Es trabajo diario: conviene un checklist programado para Alberto.\n- Este pendiente puede quedar como guía.',
    acciones: [
      { tipo: 'programar_checklist', titulo: 'Videos del Instituto', detalle: null, casillas: ['Video 1', 'Video 2', 'Registrar los enlaces'], dias: [1, 2, 3, 4, 5],
        hora: '17:00', responsable: 'favio', proyecto: 'Mayugo / Instituto', motivo: 'Se crea solo cada día y le avisa.' },
      { tipo: 'crear_pendiente', titulo: 'Definir la línea gráfica', detalle: 'Colores y logos del 3i.\nCon ejemplos.', casillas: [], dias: [], hora: null,
        responsable: 'Junior', proyecto: null, motivo: 'Lo necesitan todos los videos.' },
      { tipo: 'agregar_casillas', titulo: null, detalle: null, casillas: ['Pedir los logos'], dias: [], hora: null, responsable: null, proyecto: null, motivo: 'Para empezar.' },
      // Sin casillas no se puede hacer: no queda.
      { tipo: 'agregar_casillas', titulo: null, detalle: null, casillas: [], dias: [], hora: null, responsable: null, proyecto: null, motivo: '' },
    ],
  };
  const empezado = await diego.call('POST', `/${id}/recomendacion`);
  assert.equal(empezado.status, 202);
  const listo = await esperar((await empezado.json()).trabajo);
  assert.equal(listo.status, 200);
  const { comentario } = await listo.json();
  const pedido = proveedor.pedidos.at(-1).cuerpo;
  assert.match(pedido.system_instruction, /Checklist programado/);
  assert.match(pedido.system_instruction, /Proyectos: .*Mayugo › Instituto/);
  const texto = typeof pedido.input === 'string' ? pedido.input : pedido.input[0].text;
  assert.match(texto, /Pendiente #\d+: «Producción diaria de videos» \(Por hacer\)/);
  assert.match(texto, /Responsable: Favio/);
  assert.match(texto, /Revisores: Junior/);
  assert.match(texto, /como mínimo 5 videos diarios/);
  assert.match(texto, /Checklists programados que ya existen:\n\(ninguno\)/);
  assert.doesNotMatch(texto, /AIza/);

  // El mensaje es de la IA, con quién lo pidió y las acciones ya con ids.
  assert.equal(comentario.autor, 'IA');
  assert.equal(comentario.perfil_id, null);
  assert.match(comentario.texto, /checklist programado/);
  assert.equal(comentario.recomendacion.pedida_por_id, diego.perfil.id);
  assert.deepEqual(comentario.recomendacion.acciones.map((a) => [a.tipo, a.responsable, a.perfil_id, a.proyecto_id]), [
    ['programar_checklist', 'Favio', alberto.perfil.id, proyecto.id],
    ['crear_pendiente', 'Junior', franklin.perfil.id, proyecto.id],
    ['agregar_casillas', null, null, null],
  ]);
  const chat = await alberto.data('GET', `/${id}/comentarios`);
  assert.equal(chat.comentarios.at(-1).id, comentario.id);
  // Un mensaje de la IA no avisa a nadie.
  assert.equal((await alberto.data('GET', '/notificaciones')).notificaciones.filter((n) => n.actividad.pendiente_id === id && n.actividad.tipo === 'comentario').length, 0);

  // Programar el checklist: con los días, la hora, el área y los revisores de este pendiente.
  const accion = (quien, n) => quien.call('POST', `/comentarios/${comentario.id}/acciones/${n}`);
  const programado = await accion(alberto, 0);
  assert.equal(programado.status, 201);
  const { checklist, comentario: marcado } = await programado.json();
  assert.deepEqual([checklist.titulo, checklist.casillas, checklist.dias, checklist.hora, checklist.perfil_id, checklist.proyecto_id, checklist.revisores],
    ['Videos del Instituto', ['Video 1', 'Video 2', 'Registrar los enlaces'], [1, 2, 3, 4, 5], '17:00', alberto.perfil.id, proyecto.id, [franklin.perfil.id]]);
  assert.equal(marcado.recomendacion.acciones[0].hecha.por, 'Favio');
  assert.equal(marcado.recomendacion.acciones[0].hecha.checklist_id, checklist.id);
  // Cada acción se hace una vez.
  assert.equal((await accion(diego, 0)).status, 409);
  assert.equal((await accion(diego, 7)).status, 404);

  // Crear el pendiente: con el enlace a este en la descripción.
  const { pendiente: nuevo, comentario: conNuevo } = await (await accion(diego, 1)).json();
  assert.deepEqual([nuevo.texto, nuevo.perfil_id, nuevo.proyecto_id, nuevo.revisores], ['Definir la línea gráfica', franklin.perfil.id, proyecto.id, [franklin.perfil.id]]);
  assert.deepEqual(conNuevo.recomendacion.acciones[1].hecha.numero, nuevo.numero);
  const detalle = await diego.data('GET', `/${nuevo.id}`);
  assert.match(detalle.pendiente.descripcion, /A partir de .*https:\/\/tablero\.test\/pendientes\/\?p=/);
  assert.match(detalle.pendiente.descripcion, /Colores y logos del 3i/);

  // Agregar las casillas a este pendiente.
  const { pendiente: conCasillas } = await (await accion(diego, 2)).json();
  assert.deepEqual(conCasillas.casillas.map((c) => c.texto), ['Pedir los logos']);

  // Lo que ya está programado viaja en el siguiente pedido, para no repetirlo.
  respuesta = { mensaje: 'Ya está bien planteado.', acciones: [] };
  const { trabajo } = await diego.data('POST', `/${id}/recomendacion`);
  const { comentario: otro } = await (await esperar(trabajo)).json();
  const segundo = proveedor.pedidos.at(-1).cuerpo;
  assert.match(typeof segundo.input === 'string' ? segundo.input : segundo.input[0].text,
    /«Videos del Instituto» \(lun, mar, mié, jue, vie a las 17:00; responsable Favio; proyecto Mayugo › Instituto\): Video 1 · Video 2 · Registrar los enlaces/);
  assert.deepEqual(otro.recomendacion.acciones, []);

  // El mensaje de la IA lo borra quien la pidió.
  assert.equal((await alberto.call('DELETE', `/comentarios/${otro.id}`)).status, 403);
  assert.equal((await diego.call('DELETE', `/comentarios/${otro.id}`)).status, 200);
});

test('IA: al crear un pendiente, la IA lo mira una vez y solo recomienda cómo abordarlo si hace falta', async (t) => {
  const respuestas = [];
  const proveedor = await startProveedor(t, async (ruta, cuerpo) => {
    const texto = /sin tipo/.test(cuerpo.system_instruction) ? '{"tipo":null}' : JSON.stringify(respuestas.shift());
    return { json: { status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: texto }] }] } };
  });
  const { data, entrarComo } = await startServer(t, { basesIA: { gemini: proveedor.url }, esperaRecomendacionMs: 50 });
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const espera = (ms) => new Promise((listo) => setTimeout(listo, ms));
  const recomendaciones = () => proveedor.pedidos.filter((p) => /Checklist programado/.test(p.cuerpo.system_instruction));
  const esperarPedidos = async (cuantos) => {
    for (let i = 0; i < 300 && recomendaciones().length < cuantos; i++) await espera(10);
    assert.equal(recomendaciones().length, cuantos);
    await espera(60);
  };
  const crear = async (quien, texto, extra = {}) => (await quien.data('POST', '', { texto, tipo: null, ...extra })).pendiente;
  const chat = async (id) => (await diego.data('GET', `/${id}/comentarios`)).comentarios;

  // Sin IA configurada, nada.
  await crear(diego, 'Sin IA');
  await espera(150);
  assert.equal(proveedor.pedidos.length, 0);
  await data('PUT', '/ia', { proveedor: 'gemini', claves: { gemini: 'AIza-falsa-auto' } });
  assert.equal((await data('GET', '/ia')).ia.recomendaciones_automaticas, true);

  // Bien planteado: la IA no dice nada.
  respuestas.push({ hace_falta: false, mensaje: '', acciones: [] });
  const simple = await crear(diego, 'Arreglar el botón de pagar');
  await esperarPedidos(1);
  assert.match(recomendaciones()[0].cuerpo.system_instruction, /Nadie te lo pidió/);
  assert.equal((await chat(simple.id)).length, 0);

  // Hace falta: deja la recomendación automática y a quien lo creó le llega un aviso (al responsable, no).
  respuestas.push({ hace_falta: true, mensaje: 'Es diario: conviene un checklist programado.', acciones: [
    { tipo: 'programar_checklist', titulo: 'Videos', detalle: null, casillas: ['Video 1'], dias: [], hora: null, responsable: 'Favio', proyecto: null, motivo: '' },
  ] });
  const diario = await crear(diego, 'Hacer 5 videos diarios', { perfil_id: favio.perfil.id });
  await esperarPedidos(2);
  const [mensaje] = await chat(diario.id);
  assert.equal(mensaje.recomendacion.automatica, true);
  assert.equal(mensaje.recomendacion.pedida_por_id, diego.perfil.id);
  assert.deepEqual(mensaje.recomendacion.acciones[0].dias, [1, 2, 3, 4, 5, 6, 7]);
  const avisosDe = async (quien) => (await quien.data('GET', '/notificaciones')).notificaciones
    .filter((n) => n.actividad.pendiente_id === diario.id && n.actividad.tipo === 'recomendacion_ia');
  assert.equal((await avisosDe(diego)).length, 1);
  assert.equal((await avisosDe(favio)).length, 0);
  // Quien lo creó la puede borrar, y con ella se va su aviso.
  assert.equal((await diego.call('DELETE', `/comentarios/${mensaje.id}`)).status, 200);
  assert.equal((await avisosDe(diego)).length, 0);

  // Lo que se crea ya en Hecho no se mira; con el interruptor apagado, tampoco.
  await crear(diego, 'Ya hecho', { estado: 'hecho' });
  await data('PUT', '/ia', { recomendaciones_automaticas: false });
  await crear(diego, 'Con el interruptor apagado');
  await espera(200);
  assert.equal(recomendaciones().length, 2);
});

test('partes: un pendiente puede ser parte de otro (un solo nivel); el padre muestra su avance, empieza con la primera y avisa al terminar todas', async (t) => {
  const { entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const junior = await entrarComo('Junior');
  const crear = async (quien, texto, extra = {}) => (await quien.data('POST', '', { texto, tipo: null, ...extra })).pendiente;
  const ver = async (id) => (await diego.data('GET', `/${id}`)).pendiente;

  const lanzamiento = await crear(diego, 'Lanzamiento', { perfil_id: favio.perfil.id });
  const formulario = await crear(diego, 'Validar el formulario', { perfil_id: junior.perfil.id, padre_id: lanzamiento.id });
  assert.equal(formulario.padre_id, lanzamiento.id);
  assert.equal(formulario.padre_numero, lanzamiento.numero);
  const suelto = await crear(diego, 'Aprobar las piezas');
  await diego.data('PATCH', `/${suelto.id}`, { padre_id: lanzamiento.id });
  let padre = await ver(lanzamiento.id);
  assert.equal(padre.partes_total, 2);
  assert.equal(padre.partes_hechas, 0);
  assert.equal(padre.estado, 'pendiente');

  // Un solo nivel, y nada es parte de sí mismo.
  assert.equal((await diego.data('POST', '', { texto: 'Nieto', tipo: null, padre_id: formulario.id })).error, 'padre_es_parte');
  const otro = await crear(diego, 'Otro');
  assert.equal((await diego.data('PATCH', `/${lanzamiento.id}`, { padre_id: otro.id })).error, 'tiene_partes');
  assert.equal((await diego.data('PATCH', `/${otro.id}`, { padre_id: otro.id })).error, 'padre_invalido');

  // La primera parte que empieza pasa al padre a Haciendo (arrastrándola también).
  await diego.data('PUT', '/orden', { items: [{ id: formulario.id, estado: 'haciendo' }] });
  assert.equal((await ver(lanzamiento.id)).estado, 'haciendo');

  // Al terminar la última, a su responsable y a quien lo creó les llega que ya se puede cerrar; el padre no se cierra solo.
  await junior.data('PATCH', `/${formulario.id}`, { estado: 'hecho' });
  await junior.data('PATCH', `/${suelto.id}`, { estado: 'hecho' });
  padre = await ver(lanzamiento.id);
  assert.equal(padre.partes_hechas, 2);
  assert.equal(padre.estado, 'haciendo');
  const terminadas = async (quien) => (await quien.data('GET', '/notificaciones')).notificaciones
    .filter((n) => n.actividad.pendiente_id === lanzamiento.id && n.actividad.tipo === 'partes_terminadas');
  assert.equal((await terminadas(favio)).length, 1);
  assert.equal((await terminadas(diego)).length, 1);
  const historial = (await diego.data('GET', `/${lanzamiento.id}/actividad`)).actividad.map((a) => a.tipo);
  assert.equal(historial.filter((tipo) => tipo === 'parte').length, 2);

  // Soltar una parte la saca del avance; borrar el padre deja sus partes sueltas.
  await diego.data('PATCH', `/${suelto.id}`, { padre_id: null });
  assert.equal((await ver(lanzamiento.id)).partes_total, 1);
  assert.equal((await diego.call('DELETE', `/${lanzamiento.id}`)).status, 200);
  assert.equal((await ver(formulario.id)).padre_id, null);
});

test('buzón: mensajes de a dos y en grupo, con no leídos, respuestas y avisos solo a sus miembros', async (t) => {
  const { base, call, entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const junior = await entrarComo('Junior');
  const ninguno = '00000000-0000-0000-0000-000000000000';

  // La cuenta del equipo no tiene buzón; uno no se escribe a sí mismo.
  assert.equal((await call('POST', '/buzon', { tipo: 'directa', con: favio.perfil.id })).status, 403);
  assert.equal((await diego.call('POST', '/buzon', { tipo: 'directa', con: diego.perfil.id })).status, 422);
  assert.equal((await diego.call('POST', '/buzon', { tipo: 'directa', con: ninguno })).status, 422);

  // De a dos: abrirla otra vez devuelve la misma. Solo Favio se entera del mensaje (Junior no).
  const { conversacion } = await diego.data('POST', '/buzon', { tipo: 'directa', con: favio.perfil.id, texto: 'Hola, ¿viste #1?' });
  assert.equal((await favio.data('POST', '/buzon', { tipo: 'directa', con: diego.perfil.id })).conversacion.id, conversacion.id);
  const [eventosFavio, eventosJunior] = await Promise.all([
    leerEventos(base, favio.headers, {
      alConectar: () => diego.call('POST', `/buzon/${conversacion.id}/mensajes`, { texto: '¿Tienes un minuto?' }),
    }),
    leerEventos(base, junior.headers, { esperaMs: 800 }),
  ]);
  assert.deepEqual(eventosFavio, [{ tipo: 'buzon', conversacion_id: conversacion.id }]);
  assert.equal(eventosJunior.filter((e) => e.tipo === 'buzon').length, 0);

  let [deFavio] = (await favio.data('GET', '/buzon')).conversaciones;
  assert.deepEqual([deFavio.tipo, deFavio.sin_leer, deFavio.ultimo.texto, deFavio.ultimo.autor], ['directa', 2, '¿Tienes un minuto?', 'Diego']);
  assert.deepEqual((await junior.data('GET', '/buzon')).conversaciones, []);
  assert.equal((await junior.call('GET', `/buzon/${conversacion.id}`)).status, 404);
  assert.equal((await junior.call('POST', `/buzon/${conversacion.id}/mensajes`, { texto: 'Hola' })).status, 404);

  // Responder un mensaje; leer deja en cero los no leídos.
  const leida = await favio.data('GET', `/buzon/${conversacion.id}`);
  assert.deepEqual(leida.mensajes.map((m) => [m.autor, m.mio]), [['Diego', false], ['Diego', false]]);
  const { mensaje } = await favio.data('POST', `/buzon/${conversacion.id}/mensajes`, { texto: 'Sí, dime', respuesta_a: leida.mensajes[1].id });
  assert.deepEqual(mensaje.respuesta, { id: leida.mensajes[1].id, perfil_id: diego.perfil.id, autor: 'Diego', extracto: '¿Tienes un minuto?' });
  assert.equal(mensaje.mio, true);
  [deFavio] = (await favio.data('GET', '/buzon')).conversaciones;
  assert.equal(deFavio.sin_leer, 0);
  assert.equal((await diego.data('GET', '/buzon')).conversaciones[0].sin_leer, 1);
  assert.equal((await diego.call('POST', `/buzon/${conversacion.id}/leida`)).status, 200);
  assert.equal((await diego.data('GET', '/buzon')).conversaciones[0].sin_leer, 0);

  // Cada uno borra solo lo suyo; la respuesta queda con la cita borrada.
  assert.equal((await diego.call('DELETE', `/buzon/mensajes/${mensaje.id}`)).status, 403);
  assert.equal((await diego.call('DELETE', `/buzon/mensajes/${leida.mensajes[1].id}`)).status, 200);
  const despues = await diego.data('GET', `/buzon/${conversacion.id}`);
  assert.deepEqual(despues.mensajes.at(-1).respuesta, { id: leida.mensajes[1].id, borrado: true });

  // Archivar y silenciar son de cada uno; un mensaje nuevo la saca del archivo.
  await favio.data('PATCH', `/buzon/${conversacion.id}`, { archivada: true, silenciada: true });
  [deFavio] = (await favio.data('GET', '/buzon')).conversaciones;
  assert.deepEqual([deFavio.archivada, deFavio.silenciada], [true, true]);
  assert.equal((await diego.data('GET', '/buzon')).conversaciones[0].archivada, false);
  await diego.data('POST', `/buzon/${conversacion.id}/mensajes`, { texto: 'Otra cosa' });
  [deFavio] = (await favio.data('GET', '/buzon')).conversaciones;
  assert.deepEqual([deFavio.archivada, deFavio.silenciada], [false, true]);

  // Grupo: con nombre; cualquiera suma gente o le cambia el nombre (queda un aviso) y cada uno se puede salir.
  assert.equal((await diego.call('POST', '/buzon', { tipo: 'grupo', titulo: 'Solo yo', miembros: [diego.perfil.id] })).status, 422);
  const { conversacion: grupo } = await diego.data('POST', '/buzon', { tipo: 'grupo', titulo: 'Lanzamiento', miembros: [favio.perfil.id], texto: 'Arrancamos' });
  assert.deepEqual(grupo.miembros.map((m) => m.perfil_id), [diego.perfil.id, favio.perfil.id]);
  assert.equal((await favio.call('PATCH', `/buzon/${conversacion.id}`, { titulo: 'X' })).status, 422);
  await favio.data('PATCH', `/buzon/${grupo.id}`, { agregar: [junior.perfil.id], titulo: 'Lanzamiento Vendeizi' });
  const delGrupo = await junior.data('GET', `/buzon/${grupo.id}`);
  assert.equal(delGrupo.conversacion.titulo, 'Lanzamiento Vendeizi');
  assert.deepEqual(delGrupo.mensajes.map((m) => [m.tipo, m.autor, m.texto]), [
    ['aviso', 'Diego', 'creó el grupo con Favio'],
    ['mensaje', 'Diego', 'Arrancamos'],
    ['aviso', 'Favio', 'le cambió el nombre al grupo: «Lanzamiento Vendeizi»'],
    ['aviso', 'Favio', 'agregó a Junior'],
  ]);
  // Los avisos no cuentan como no leídos.
  assert.equal((await junior.data('GET', '/buzon')).conversaciones[0].sin_leer, 1);
  assert.deepEqual(await junior.data('PATCH', `/buzon/${grupo.id}`, { salir: true }), { ok: true });
  assert.equal((await junior.call('GET', `/buzon/${grupo.id}`)).status, 404);
  assert.equal((await diego.data('GET', `/buzon/${grupo.id}`)).mensajes.at(-1).texto, 'salió del grupo');
});

test('buzón: cada organización compartida tiene su grupo y uno por área, con sus personas siempre al día', async (t) => {
  const { data, call, entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const junior = await entrarComo('Junior');
  const [d, f, j] = [diego, favio, junior].map((quien) => quien.perfil.id);
  const grupos = async (quien) => Object.fromEntries((await quien.data('GET', '/buzon')).conversaciones.filter((c) => c.tipo === 'grupo').map((c) => [c.titulo, c]));
  const nombres = async (quien) => Object.keys(await grupos(quien)).sort();
  const { area } = await data('POST', '/areas', { nombre: 'Ventas', color: '#DB2777', miembros: [d, f, j] });
  assert.deepEqual(await nombres(diego), []);

  // Solo lo ven sus involucrados; el del área, quienes están en las dos. Una privada no tiene grupo.
  const { organizacion } = await diego.data('POST', '/organizaciones', { nombre: 'Mayugo', color: '#6366F1', compartida: true, solo_involucrados: true, miembros: [d, f] });
  await diego.data('POST', '/organizaciones', { nombre: 'Personal', compartida: false });
  const deFavio = await grupos(favio);
  assert.deepEqual(Object.keys(deFavio).sort(), ['Mayugo > General', 'Mayugo > Ventas']);
  const { 'Mayugo > General': general, 'Mayugo > Ventas': ventas } = deFavio;
  assert.deepEqual([general.automatico, general.organizacion, general.color], ['general', { id: organizacion.id, nombre: 'Mayugo', color: '#6366F1' }, '#6366F1']);
  assert.deepEqual([ventas.automatico, ventas.organizacion.id, ventas.area_id, ventas.color], ['area', organizacion.id, area.id, '#DB2777']);
  assert.deepEqual(ventas.miembros.map((m) => m.perfil_id).sort(), [d, f].sort());
  assert.deepEqual(await nombres(junior), []);

  // Quien entra ve lo anterior, ya leído.
  await diego.data('POST', `/buzon/${ventas.id}/mensajes`, { texto: 'Hola, ventas' });
  assert.equal((await grupos(favio))['Mayugo > Ventas'].sin_leer, 1);
  await diego.data('PATCH', `/organizaciones/${organizacion.id}`, { miembros: [d, f, j] });
  assert.equal((await grupos(junior))['Mayugo > Ventas'].sin_leer, 0);
  assert.equal((await junior.data('GET', `/buzon/${ventas.id}`)).mensajes[0].texto, 'Hola, ventas');

  // A quien sacan del área le desaparece ese chat; a quien sacan de la organización, todos los de ella.
  await data('PATCH', `/areas/${area.id}`, { miembros: [d, j], nombre: 'Comercial' });
  assert.deepEqual(await nombres(favio), ['Mayugo > General']);
  assert.equal((await favio.call('GET', `/buzon/${ventas.id}`)).status, 404);
  assert.equal((await favio.call('POST', `/buzon/${ventas.id}/mensajes`, { texto: 'x' })).status, 404);
  await diego.data('PATCH', `/organizaciones/${organizacion.id}`, { miembros: [d, f] });
  assert.deepEqual(await nombres(junior), []);

  // Su gente y su nombre no se tocan a mano; silenciarlo sí.
  for (const cambio of [{ salir: true }, { titulo: 'Otro' }, { agregar: [j] }]) assert.equal((await diego.call('PATCH', `/buzon/${general.id}`, cambio)).status, 422);
  assert.equal((await diego.data('PATCH', `/buzon/${general.id}`, { silenciada: true })).conversacion.silenciada, true);

  // Si se borra el área, lo conversado queda como un grupo común. Al volverla privada solo queda su dueño.
  assert.equal((await call('DELETE', `/areas/${area.id}`)).status, 200);
  assert.deepEqual([(await grupos(diego))['Mayugo > Comercial'].automatico, (await diego.data('GET', `/buzon/${ventas.id}`)).mensajes.length], [null, 1]);
  await diego.data('PATCH', `/organizaciones/${organizacion.id}`, { compartida: false });
  assert.deepEqual(await nombres(favio), []);
});

test('buzón: una sugerencia para toda una organización o sobre un proyecto', async (t) => {
  const { entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const junior = await entrarComo('Junior');
  const { organizacion } = await diego.data('POST', '/organizaciones', { nombre: 'Mayugo', compartida: true, miembros: [diego.perfil.id, favio.perfil.id] });
  const { proyecto } = await diego.data('POST', '/proyectos', { nombre: 'Vendeizi', organizacion_id: organizacion.id });
  const dejar = async (quien, datos) => (await quien.data('POST', '/buzon', { tipo: 'sugerencia', titulo: 'Idea', texto: 'Una idea', ...datos })).conversacion;
  const sugerencias = async (quien) => (await quien.data('GET', '/buzon')).conversaciones.filter((c) => c.tipo === 'sugerencia');

  // Les llega a sus involucrados, y a nadie más. Siendo anónima, la lista de personas no delata a quien falta.
  const anonima = await dejar(diego, { organizacion_id: organizacion.id, anonima: true });
  assert.deepEqual([anonima.para, anonima.miembros.length], ['Mayugo', 2]);
  const [recibida] = await sugerencias(favio);
  assert.deepEqual([recibida.para, recibida.creado_por, recibida.miembros.map((m) => m.perfil_id)], ['Mayugo', null, [favio.perfil.id]]);
  assert.ok(!JSON.stringify(recibida).includes(diego.perfil.id));
  assert.deepEqual(await sugerencias(junior), []);

  // Sobre un proyecto: al volverse pendiente, va a ese proyecto.
  const sobre = await dejar(diego, { proyecto_id: proyecto.id });
  assert.equal(sobre.para, 'Mayugo › Vendeizi');
  const { pendiente } = await favio.data('POST', `/buzon/${sobre.id}/pendiente`, { texto: 'Hacer la idea' });
  assert.equal(pendiente.proyecto_id, proyecto.id);

  // Una privada de otra persona no se puede elegir.
  const { organizacion: privada } = await diego.data('POST', '/organizaciones', { nombre: 'Mía', compartida: false });
  assert.equal((await favio.call('POST', '/buzon', { tipo: 'sugerencia', titulo: 'A', texto: 'B', organizacion_id: privada.id })).status, 422);
});

test('buzón: cuenta en cuántos mensajes sin leer lo mencionan, también si la silenció', async (t) => {
  const { entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const junior = await entrarComo('Junior');
  const { conversacion } = await diego.data('POST', '/buzon', { tipo: 'grupo', titulo: 'Lanzamiento', miembros: [favio.perfil.id, junior.perfil.id] });
  await favio.data('PATCH', `/buzon/${conversacion.id}`, { silenciada: true });
  for (const texto of ['Hola a todos', '@favio, ¿ves #1?', 'Para @Faviola no', 'Gracias @Favio']) await diego.data('POST', `/buzon/${conversacion.id}/mensajes`, { texto });
  const de = async (quien) => { const [c] = (await quien.data('GET', '/buzon')).conversaciones; return [c.sin_leer, c.menciones]; };
  assert.deepEqual([await de(favio), await de(junior), await de(diego)], [[4, 2], [4, 0], [0, 0]]);
  await favio.data('POST', `/buzon/${conversacion.id}/leida`);
  assert.deepEqual(await de(favio), [0, 0]);
});

test('buzón: cada quien reacciona una vez a un mensaje, la cambia o la quita, sin revelar a quien es anónimo', async (t) => {
  const { base, entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const junior = await entrarComo('Junior');
  const { conversacion } = await diego.data('POST', '/buzon', { tipo: 'directa', con: favio.perfil.id, texto: 'Listo el deploy' });
  const { mensajes: [mensaje] } = await favio.data('GET', `/buzon/${conversacion.id}`);
  assert.deepEqual(mensaje.reacciones, []);
  const ruta = `/buzon/mensajes/${mensaje.id}/reaccion`;

  // Le llega al instante a la otra persona, y no cuenta como mensaje sin leer.
  await diego.data('POST', `/buzon/${conversacion.id}/leida`);
  const eventos = await leerEventos(base, diego.headers, { alConectar: () => favio.call('PUT', ruta, { emoji: '👍' }) });
  assert.deepEqual(eventos, [{ tipo: 'buzon', conversacion_id: conversacion.id }]);
  assert.equal((await diego.data('GET', '/buzon')).conversaciones[0].sin_leer, 0);
  await favio.data('PUT', ruta, { emoji: '❤️' });
  const { mensaje: conDos } = await diego.data('PUT', ruta, { emoji: '😂' });
  assert.deepEqual(conDos.reacciones, [
    { emoji: '❤️', perfil_id: favio.perfil.id, autor: 'Favio', mia: false },
    { emoji: '😂', perfil_id: diego.perfil.id, autor: 'Diego', mia: true },
  ]);
  assert.deepEqual((await favio.data('PUT', ruta, { emoji: null })).mensaje.reacciones.map((r) => r.autor), ['Diego']);

  // Solo un emoji, solo quien está en la conversación y solo a mensajes.
  for (const emoji of ['hola', '👍👍', '', 5, undefined]) assert.equal((await favio.call('PUT', ruta, { emoji })).status, 422);
  assert.equal((await junior.call('PUT', ruta, { emoji: '👍' })).status, 404);
  const { conversacion: grupo } = await diego.data('POST', '/buzon', { tipo: 'grupo', titulo: 'G', miembros: [favio.perfil.id] });
  const { mensajes: [aviso] } = await diego.data('GET', `/buzon/${grupo.id}`);
  assert.equal((await diego.call('PUT', `/buzon/mensajes/${aviso.id}/reaccion`, { emoji: '👍' })).status, 422);

  // Quien dejó una sugerencia anónima reacciona sin que se sepa quién es.
  const { conversacion: anonima } = await junior.data('POST', '/buzon', { tipo: 'sugerencia', titulo: 'Café', texto: 'Más café', anonima: true, personas: [diego.perfil.id] });
  const { mensaje: respuesta } = await diego.data('POST', `/buzon/${anonima.id}/mensajes`, { texto: 'Va' });
  assert.equal((await junior.data('PUT', `/buzon/mensajes/${respuesta.id}/reaccion`, { emoji: '🙏' })).mensaje.reacciones[0].mia, true);
  const vista = await diego.data('GET', `/buzon/${anonima.id}`);
  assert.deepEqual(vista.mensajes.at(-1).reacciones, [{ emoji: '🙏', perfil_id: null, autor: 'Anónimo', mia: false }]);
  assert.ok(!JSON.stringify(vista).includes(junior.perfil.id));
});

test('buzón: una sugerencia anónima no dice quién la dejó, se responde y se vuelve pendiente', async (t) => {
  const { data, entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const junior = await entrarComo('Junior');
  const { area } = await data('POST', '/areas', { nombre: 'RRHH', miembros: [favio.perfil.id, diego.perfil.id] });

  assert.equal((await junior.call('POST', '/buzon', { tipo: 'sugerencia', titulo: 'Algo', texto: 'Algo' })).status, 422);
  const { conversacion } = await junior.data('POST', '/buzon', {
    tipo: 'sugerencia', titulo: 'Horario flexible', texto: 'Que los viernes se pueda salir a las 4', anonima: true, area_id: area.id,
  });
  assert.deepEqual([conversacion.estado, conversacion.mia, conversacion.creado_por], ['abierta', true, junior.perfil.id]);

  // Quienes la reciben no ven quién fue: ni en la conversación, ni en sus miembros (solo se ven a sí), ni en los mensajes.
  const vista = await favio.data('GET', `/buzon/${conversacion.id}`);
  assert.deepEqual([vista.conversacion.creado_por, vista.conversacion.mia, vista.conversacion.anonima], [null, false, true]);
  assert.deepEqual(vista.conversacion.miembros.map((m) => m.perfil_id), [favio.perfil.id]);
  assert.deepEqual(vista.mensajes.map((m) => [m.autor, m.perfil_id, m.anonimo]), [['Anónimo', null, true]]);
  assert.ok(!JSON.stringify(vista).includes(junior.perfil.id));
  assert.ok(!JSON.stringify(vista).includes('Junior'));

  // Responder la marca respondida; quien la dejó contesta y sigue anónimo para los demás (pero sabe que es suyo).
  await favio.data('POST', `/buzon/${conversacion.id}/mensajes`, { texto: 'Buena idea, lo vemos el lunes' });
  const { mensaje } = await junior.data('POST', `/buzon/${conversacion.id}/mensajes`, { texto: 'Gracias' });
  assert.deepEqual([mensaje.autor, mensaje.mio, mensaje.perfil_id], ['Anónimo', true, junior.perfil.id]);
  const deDiego = await diego.data('GET', `/buzon/${conversacion.id}`);
  assert.equal(deDiego.conversacion.estado, 'respondida');
  assert.ok(!JSON.stringify(deDiego).includes(junior.perfil.id));

  // Quien la dejó no la vuelve pendiente; quien la recibió sí, y queda cerrada con un aviso.
  assert.equal((await junior.call('POST', `/buzon/${conversacion.id}/pendiente`, {})).status, 403);
  const { pendiente, conversacion: cerrada } = await favio.data('POST', `/buzon/${conversacion.id}/pendiente`, { perfil_id: favio.perfil.id });
  assert.deepEqual([pendiente.texto, pendiente.area_id, pendiente.perfil_id, pendiente.creado_por], ['Horario flexible', area.id, favio.perfil.id, favio.perfil.id]);
  assert.deepEqual([cerrada.estado, cerrada.pendiente_numero], ['cerrada', pendiente.numero]);
  assert.ok(!JSON.stringify(pendiente).includes('Junior'));
  assert.equal((await favio.call('POST', `/buzon/${conversacion.id}/pendiente`, {})).status, 409);
  const final = await junior.data('GET', `/buzon/${conversacion.id}`);
  assert.equal(final.mensajes.at(-1).texto, `creó el pendiente #${pendiente.numero} a partir de esta sugerencia`);

  // Una sugerencia con nombre, para una persona: la ven quien la dejó y esa persona.
  const { conversacion: conNombre } = await junior.data('POST', '/buzon', { tipo: 'sugerencia', titulo: 'Más café', texto: 'Por favor', personas: [diego.perfil.id] });
  assert.equal((await diego.data('GET', `/buzon/${conNombre.id}`)).mensajes[0].autor, 'Junior');
  assert.equal((await favio.call('GET', `/buzon/${conNombre.id}`)).status, 404);
  assert.equal((await diego.data('PATCH', `/buzon/${conNombre.id}`, { estado: 'cerrada' })).conversacion.estado, 'cerrada');
});

test('avisos por correo: los mensajes del buzón sin leer van en su caja, una vez, y no los de una conversación silenciada', async (t) => {
  const enviados = [];
  const correo = { enviar: async (mensaje) => enviados.push(mensaje) };
  const { server, entrarComo } = await startServer(t, { correo, reglasCorreo: { zona: 'UTC' }, urlTablero: 'https://tablero.ejemplo/pendientes/' });
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const junior = await entrarComo('Junior');
  await favio.call('PATCH', `/perfiles/${favio.perfil.id}`, { correo: 'favio@ejemplo.com' });
  const vuelta = (momento) => server.mandarAvisosPorCorreo(momento);
  const { conversacion } = await diego.data('POST', '/buzon', { tipo: 'directa', con: favio.perfil.id, texto: '¿Revisas lo del login hoy?' });
  const { conversacion: silenciada } = await junior.data('POST', '/buzon', { tipo: 'directa', con: favio.perfil.id, texto: 'Nada urgente' });
  await favio.data('PATCH', `/buzon/${silenciada.id}`, { silenciada: true });

  await vuelta(enDias(1));
  assert.equal(enviados.length, 1);
  assert.equal(enviados[0].subject, '💬 Diego te escribió en el buzón');
  for (const parte of ['UN MENSAJE SIN LEER', '• «Diego»\n  > Diego: ¿Revisas lo del login hoy?', `?buzon=${conversacion.id}`]) {
    assert.ok(enviados[0].text.includes(parte), parte);
  }
  assert.ok(!enviados[0].text.includes('Nada urgente'));
  // Lo mismo no se repite en el próximo correo.
  await vuelta(enDias(3));
  assert.equal(enviados.length, 1);
});

test('buzón: adjuntos (fotos y archivos, también por partes) que solo ven sus miembros y se van al borrar el mensaje', async (t) => {
  const { base, dataDir, entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const junior = await entrarComo('Junior');
  const { conversacion } = await diego.data('POST', '/buzon', { tipo: 'directa', con: favio.perfil.id });
  const subir = (quien, cuerpo, headers = {}) => fetch(`${base}/api/pendientes/buzon/${conversacion.id}/archivos`, {
    method: 'POST', headers: { ...quien.headers, 'X-Nombre-Archivo': encodeURIComponent('captura 1.png'), ...headers }, body: cuerpo,
  });

  // Un borrador lo ve solo quien lo subió; alguien que no está en la conversación no puede subir.
  assert.equal((await subir(junior, PNG)).status, 404);
  const { archivo: foto } = await (await subir(diego, PNG)).json();
  assert.deepEqual([foto.nombre, foto.tipo, foto.tamano, foto.mensaje_id], ['captura 1.png', 'image/png', PNG.length, null]);
  assert.equal((await diego.call('GET', `/buzon/archivos/${foto.id}`)).status, 200);
  assert.equal((await favio.call('GET', `/buzon/archivos/${foto.id}`)).status, 404);

  // Lo grande, por partes.
  const grande = Buffer.from('%PDF-1.4 un pdf de prueba');
  let { archivo: pdf } = await (await subir(diego, grande.subarray(0, 10), { 'X-Tamano': String(grande.length), 'X-Nombre-Archivo': 'informe.pdf' })).json();
  assert.equal(pdf.subido, 10);
  const parte = await fetch(`${base}/api/pendientes/buzon/archivos/${pdf.id}/partes?desde=10`, { method: 'POST', headers: diego.headers, body: grande.subarray(10) });
  ({ archivo: pdf } = await parte.json());
  assert.deepEqual([pdf.subido, pdf.tipo], [null, 'application/pdf']);

  // Un mensaje puede ser solo adjuntos; un adjunto no se usa dos veces ni se adjunta el de otro.
  assert.equal((await favio.call('POST', `/buzon/${conversacion.id}/mensajes`, { archivos: [foto.id] })).status, 422);
  const { mensaje } = await diego.data('POST', `/buzon/${conversacion.id}/mensajes`, { archivos: [foto.id, pdf.id] });
  assert.deepEqual([mensaje.texto, mensaje.archivos.map((a) => a.nombre)], ['', ['captura 1.png', 'informe.pdf']]);
  assert.equal((await diego.call('POST', `/buzon/${conversacion.id}/mensajes`, { texto: 'otra vez', archivos: [foto.id] })).status, 422);
  assert.equal((await diego.call('POST', `/buzon/${conversacion.id}/mensajes`, {})).status, 422);
  assert.equal((await favio.data('GET', '/buzon')).conversaciones[0].ultimo.texto, '📎 2 archivos');
  const vista = await favio.call('GET', `/buzon/archivos/${foto.id}`);
  assert.deepEqual([vista.status, vista.headers.get('content-type'), Buffer.from(await vista.arrayBuffer()).equals(PNG)], [200, 'image/png', true]);
  assert.equal((await junior.call('GET', `/buzon/archivos/${foto.id}`)).status, 404);
  // Ya en un mensaje no se quita suelto.
  assert.equal((await diego.call('DELETE', `/buzon/archivos/${foto.id}`)).status, 409);

  // Un enlace firmado (para el <video>) sirve sin contraseña.
  const { url } = await favio.data('GET', `/buzon/archivos/${pdf.id}/enlace`);
  assert.equal((await fetch(`${base}${url}`)).status, 200);

  // Responder una foto cita «📷 Foto»; borrar el mensaje se lleva sus adjuntos y su contenido del disco.
  const { conversacion: otra } = await diego.data('POST', '/buzon', { tipo: 'directa', con: junior.perfil.id });
  const sola = (await (await fetch(`${base}/api/pendientes/buzon/${otra.id}/archivos`, { method: 'POST', headers: { ...diego.headers, 'X-Nombre-Archivo': 'x.png' }, body: PNG })).json()).archivo;
  const { mensaje: conFoto } = await diego.data('POST', `/buzon/${otra.id}/mensajes`, { archivos: [sola.id] });
  const { mensaje: respuesta } = await junior.data('POST', `/buzon/${otra.id}/mensajes`, { texto: '¡Linda!', respuesta_a: conFoto.id });
  assert.equal(respuesta.respuesta.extracto, '📷 Foto');
  assert.ok(blobs(dataDir).includes(sha(PNG)));
  assert.equal((await diego.call('DELETE', `/buzon/mensajes/${mensaje.id}`)).status, 200);
  assert.equal((await favio.call('GET', `/buzon/archivos/${foto.id}`)).status, 404);
  assert.ok(blobs(dataDir).includes(sha(PNG)), 'la misma foto sigue en el otro mensaje');
  assert.ok(!blobs(dataDir).includes(sha(grande)));
  await diego.call('DELETE', `/buzon/mensajes/${conFoto.id}`);
  assert.ok(!blobs(dataDir).includes(sha(PNG)));
});

test('esperas: un pendiente espera a otros, le avisa a su responsable cuando le toca y no deja círculos', async (t) => {
  const { entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const crear = async (texto, extra = {}) => (await diego.data('POST', '', { texto, tipo: null, ...extra })).pendiente;
  const ver = async (id) => (await diego.data('GET', `/${id}`)).pendiente;
  const toques = async (id) => (await favio.data('GET', '/notificaciones')).notificaciones
    .filter((n) => n.actividad.pendiente_id === id && n.actividad.tipo === 'ya_te_toca');

  const padre = await crear('Integrar Instagram');
  const a = await crear('Conectar la cuenta', { padre_id: padre.id, fecha_limite: '2026-12-20' });
  const b = await crear('Recibir los mensajes', { padre_id: padre.id });
  const c = await crear('Responder', { padre_id: padre.id, perfil_id: favio.perfil.id, espera_a: [a.id, b.id] });
  assert.equal(a.fecha_limite, '2026-12-20');
  assert.deepEqual(c.espera_a, [{ id: a.id, numero: a.numero, hecha: false }, { id: b.id, numero: b.numero, hecha: false }]);

  // Ni a sí mismo, ni en círculo, ni a su padre, ni algo que no existe; la fecha tiene que existir.
  const error = async (id, cambios) => (await diego.data('PATCH', `/${id}`, cambios)).error;
  assert.equal(await error(a.id, { espera_a: [a.id] }), 'espera_invalida');
  assert.equal(await error(a.id, { espera_a: [c.id] }), 'espera_circular');
  assert.deepEqual((await ver(a.id)).espera_a, []);
  assert.equal(await error(a.id, { espera_a: [padre.id] }), 'espera_a_su_padre');
  assert.equal(await error(padre.id, { espera_a: [a.id] }), 'espera_a_su_padre');
  assert.equal(await error(a.id, { espera_a: ['no-existe'] }), 'espera_invalida');
  assert.equal(await error(a.id, { fecha_limite: '2026-02-30' }), 'fecha_limite_invalida');
  const suelto = await crear('Suelto', { espera_a: [padre.id] });
  assert.equal(await error(suelto.id, { padre_id: padre.id }), 'espera_a_su_padre');

  // Solo al terminar el último le toca, una vez. En espera no impide empezarlo.
  await diego.data('PATCH', `/${a.id}`, { estado: 'hecho' });
  assert.equal((await toques(c.id)).length, 0);
  assert.equal((await favio.data('PATCH', `/${c.id}`, { estado: 'haciendo' })).pendiente.estado, 'haciendo');
  await diego.data('PUT', '/orden', { items: [{ id: b.id, estado: 'hecho' }] });
  assert.equal((await toques(c.id)).length, 1);
  assert.equal((await toques(c.id))[0].actividad.datos.numero, b.numero);

  // Si uno vuelve a abrirse, vuelve a esperar; al borrarlo, le toca otra vez.
  await diego.data('PATCH', `/${b.id}`, { estado: 'haciendo' });
  assert.deepEqual((await ver(c.id)).espera_a.map((e) => e.hecha), [true, false]);
  assert.equal((await diego.call('DELETE', `/${b.id}`)).status, 200);
  assert.deepEqual((await ver(c.id)).espera_a.map((e) => e.id), [a.id]);
  assert.equal((await toques(c.id)).length, 2);

  // Arrastrar a Hecho a varios de los que espera avisa una sola vez; completar las casillas también cuenta.
  const d = await crear('Uno'); const e = await crear('Dos');
  const f = await crear('Después de los dos', { perfil_id: favio.perfil.id, espera_a: [d.id, e.id] });
  await diego.data('PUT', '/orden', { items: [{ id: d.id, estado: 'hecho' }, { id: e.id, estado: 'hecho' }] });
  assert.equal((await toques(f.id)).length, 1);
  const g = await crear('Con casillas');
  const h = await crear('Después de las casillas', { perfil_id: favio.perfil.id, espera_a: [g.id] });
  const { pendiente: conCasilla } = await diego.data('POST', `/${g.id}/casillas`, { texto: 'Única' });
  await diego.data('PATCH', `/casillas/${conCasilla.casillas[0].id}`, { hecha: true });
  assert.equal((await ver(g.id)).estado, 'hecho');
  assert.equal((await toques(h.id)).length, 1);
});

test('en orden: las partes quedan una detrás de otra y se les puede quitar; lo de fuera no se toca', async (t) => {
  const { entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const crear = async (texto, extra = {}) => (await diego.data('POST', '', { texto, tipo: null, ...extra })).pendiente;
  const padre = await crear('Funcionalidad');
  const fuera = await crear('De otro lado');
  const [uno, dos, tres] = [await crear('Uno', { padre_id: padre.id, espera_a: [fuera.id] }), await crear('Dos', { padre_id: padre.id }), await crear('Tres', { padre_id: padre.id })];
  // Antes estaba al revés: se reemplaza sin chocar con el círculo.
  await diego.data('PATCH', `/${uno.id}`, { espera_a: [fuera.id, tres.id] });
  const esperas = ({ partes }) => Object.fromEntries(partes.map((p) => [p.texto, p.espera_a.map((e) => e.numero)]));
  assert.deepEqual(esperas(await diego.data('PUT', `/${padre.id}/en-orden`, { partes: [uno.id, dos.id, tres.id] })),
    { Uno: [fuera.numero], Dos: [uno.numero], Tres: [dos.numero] });
  assert.equal((await diego.data('PUT', `/${padre.id}/en-orden`, { partes: [uno.id, fuera.id] })).error, 'espera_invalida');
  assert.deepEqual(esperas(await diego.data('PUT', `/${padre.id}/en-orden`, { partes: [] })), { Uno: [fuera.numero], Dos: [], Tres: [] });

  // Solo acomodarlas no cambia a quién espera cada una; una nueva va al final y, al salir del padre, pierde su lugar.
  await diego.data('PATCH', `/${tres.id}`, { espera_a: [uno.id] });
  const acomodadas = await diego.data('PUT', `/${padre.id}/en-orden`, { partes: [tres.id, uno.id, dos.id], esperas: false });
  assert.deepEqual(esperas(acomodadas), { Uno: [fuera.numero], Dos: [], Tres: [uno.numero] });
  const lugares = async () => Object.fromEntries((await diego.data('GET', '')).pendientes.filter((p) => p.padre_id === padre.id).map((p) => [p.texto, p.orden_parte]));
  await crear('Cuatro', { padre_id: padre.id });
  assert.deepEqual(await lugares(), { Tres: 1, Uno: 2, Dos: 3, Cuatro: null });
  await diego.data('PATCH', `/${uno.id}`, { padre_id: null });
  await diego.data('PATCH', `/${uno.id}`, { padre_id: padre.id });
  assert.equal((await lugares()).Uno, null);
});

test('traspasos: al terminar una parte, la IA le escribe a quien le toca la siguiente con lo que dejó la anterior', async (t) => {
  const respuestas = [];
  const proveedor = await startProveedor(t, async () => {
    const siguiente = respuestas.shift();
    if (siguiente === 'falla') return { status: 500, json: { error: { message: 'caída' } } };
    return { json: { status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify({ mensaje: siguiente }) }] }] } };
  });
  const espera = (ms) => new Promise((listo) => setTimeout(listo, ms));
  const esperarPedidos = async (cuantos) => {
    for (let i = 0; i < 300 && proveedor.pedidos.length < cuantos; i++) await espera(10);
    assert.equal(proveedor.pedidos.length, cuantos);
    await espera(80);
  };
  const textoDe = (pedido) => (typeof pedido.cuerpo.input === 'string' ? pedido.cuerpo.input : pedido.cuerpo.input[0].text);
  const { data, entrarComo } = await startServer(t, { basesIA: { gemini: proveedor.url }, esperaTraspasoMs: 30 });
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const junior = await entrarComo('Junior');
  const crear = async (texto, extra = {}) => (await diego.data('POST', '', { texto, tipo: null, ...extra })).pendiente;
  const padre = await crear('Checkout de Vendeizi', { perfil_id: diego.perfil.id });
  const api = await crear('API de pagos', { padre_id: padre.id, perfil_id: favio.perfil.id });
  const pantalla = await crear('Pantalla de pago', { padre_id: padre.id, perfil_id: junior.perfil.id });
  const pruebas = await crear('Pruebas con el banco', { padre_id: padre.id });
  await diego.data('PUT', `/${padre.id}/en-orden`, { partes: [api.id, pantalla.id, pruebas.id] });
  await favio.data('POST', `/${api.id}/comentarios`, { texto: 'Quedó en /v2/pagos; falta el reintento cuando el banco no responde' });
  const chatDe = async (quien, id) => (await quien.data('GET', `/${id}/comentarios`)).comentarios;
  const tocaA = async (quien, id) => (await quien.data('GET', '/notificaciones')).notificaciones
    .filter((n) => n.actividad.tipo === 'ya_te_toca' && n.actividad.pendiente_id === id);

  // La IA, sin los otros automáticos: así solo habla el traspaso.
  await data('PUT', '/ia', { proveedor: 'gemini', claves: { gemini: 'AIza-falsa-traspasos' }, tipo_automatico: false,
    recomendaciones_automaticas: false, avisos_automaticos: false, observaciones_automaticas: false });

  // Favio termina la API: a Junior le llega el aviso al instante y, un momento después, la IA le escribe en el chat de su
  // parte con lo que dejó Favio (lee el trabajo, la parte terminada con su chat y la que sigue).
  respuestas.push('@Junior ya te toca: Favio terminó la API (#x), quedó en /v2/pagos. Ojo, falta el reintento.');
  await favio.data('PATCH', `/${api.id}`, { estado: 'hecho' });
  assert.equal((await tocaA(junior, pantalla.id)).length, 1);
  await esperarPedidos(1);
  const pedido = textoDe(proveedor.pedidos[0]);
  assert.match(proveedor.pedidos[0].cuerpo.system_instruction, /mensaje de traspaso/);
  assert.match(pedido, new RegExp(`Trabajo: #${padre.numero} «Checkout de Vendeizi»`));
  assert.match(pedido, new RegExp(`PARTE TERMINADA: #${api.numero} «API de pagos»`));
  assert.match(pedido, /la pasó a Hecho: Favio/);
  assert.match(pedido, /Favio: Quedó en \/v2\/pagos/);
  assert.match(pedido, new RegExp(`PARTE QUE SIGUE \\(tu mensaje va en su chat\\): #${pantalla.numero} «Pantalla de pago»\nResponsable: Junior`));
  const [traspaso] = await chatDe(junior, pantalla.id);
  assert.deepEqual([traspaso.autor, traspaso.perfil_id], ['IA', null]);
  assert.match(traspaso.texto, /^@Junior ya te toca/);
  const [aviso] = await tocaA(junior, pantalla.id);
  assert.equal(aviso.actividad.datos.comentario_id, traspaso.id);
  assert.match(aviso.actividad.datos.extracto, /^@Junior ya te toca/);
  assert.equal(aviso.actividad.datos.numero, api.numero);

  // La parte que sigue no tiene responsable: el aviso le llega al responsable del trabajo y, si la IA falla, queda un
  // mensaje simple que lo nombra.
  respuestas.push('falla');
  await junior.data('PATCH', `/${pantalla.id}`, { estado: 'hecho' });
  const [sinNadie] = await tocaA(diego, pruebas.id);
  assert.equal(sinNadie.actividad.datos.sin_responsable, true);
  await esperarPedidos(2);
  const [respaldo] = await chatDe(diego, pruebas.id);
  assert.equal(respaldo.texto,
    `@Diego #${pruebas.numero} ya se puede empezar y no tiene responsable: Junior terminó #${pantalla.numero} «Pantalla de pago», lo último que esperaba esta parte.`);

  // Si la vuelven a abrir antes de que la IA escriba, ya no hace falta; y apagado, no escribe.
  await junior.data('PATCH', `/${pantalla.id}`, { estado: 'haciendo' });
  await data('PUT', '/ia', { traspasos_automaticos: false });
  assert.equal((await data('GET', '/ia')).ia.traspasos_automaticos, false);
  await junior.data('PATCH', `/${pantalla.id}`, { estado: 'hecho' });
  await espera(150);
  assert.equal(proveedor.pedidos.length, 2);
  assert.equal((await chatDe(diego, pruebas.id)).length, 1);
});

test('esperas: de lo que es de una organización privada no se dice el número ni el título', async (t) => {
  const { entrarComo } = await startServer(t);
  const diego = await entrarComo('Diego');
  const favio = await entrarComo('Favio');
  const { organizacion } = await diego.data('POST', '/organizaciones', { nombre: 'Secreta', compartida: false });
  const { proyecto } = await diego.data('POST', '/proyectos', { nombre: 'Oculto', organizacion_id: organizacion.id });
  const { pendiente: oculto } = await diego.data('POST', '', { texto: 'Nadie lo sabe', tipo: null, proyecto_id: proyecto.id });
  const { pendiente: visible } = await diego.data('POST', '', { texto: 'Visible', tipo: null, perfil_id: favio.perfil.id, espera_a: [oculto.id] });
  assert.deepEqual((await favio.data('GET', `/${visible.id}`)).pendiente.espera_a, [{ id: oculto.id, numero: null, hecha: false }]);
  // Quien no lo ve no lo puede poner, y al cambiar las demás no lo quita sin saberlo.
  const { pendiente: otro } = await favio.data('POST', '', { texto: 'Otro', tipo: null });
  assert.equal((await favio.data('PATCH', `/${otro.id}`, { espera_a: [oculto.id] })).error, 'espera_invalida');
  assert.equal((await favio.data('PATCH', `/${visible.id}`, { espera_a: [otro.id] })).pendiente.espera_a.length, 2);
  await favio.data('PATCH', `/${visible.id}`, { espera_a: [] });
  await diego.data('PATCH', `/${oculto.id}`, { estado: 'hecho' });
  const [aviso] = (await favio.data('GET', '/notificaciones')).notificaciones.filter((n) => n.actividad.tipo === 'ya_te_toca');
  assert.deepEqual(aviso.actividad.datos, {});
  assert.doesNotMatch(JSON.stringify(await favio.data('GET', `/${visible.id}/actividad`)), /Nadie lo sabe/);
});

test('IA: conoce las partes, esperas y fechas; lo que sale de una parte queda en el mismo trabajo, y las partes no se miran solas', async (t) => {
  let respuesta = null;
  const proveedor = await startProveedor(t, async () => (
    { json: { status: 'completed', steps: [{ type: 'model_output', content: [{ type: 'text', text: JSON.stringify(respuesta) }] }] } }));
  const { data, entrarComo } = await startServer(t, { basesIA: { gemini: proveedor.url }, esperaRecomendacionMs: 20 });
  const diego = await entrarComo('Diego');
  await data('PUT', '/ia', { proveedor: 'gemini', claves: { gemini: 'AIza-falsa-partes' } });
  await data('PUT', '/memoria', { texto: 'Junior sabe de frontend', version: 0 });
  const { organizacion } = await diego.data('POST', '/organizaciones', { nombre: 'Secreta', compartida: false });
  const { proyecto } = await diego.data('POST', '/proyectos', { nombre: 'Oculto', organizacion_id: organizacion.id });
  const crear = async (texto, extra = {}) => (await diego.data('POST', '', { texto, tipo: null, ...extra })).pendiente;
  respuesta = { hace_falta: false, mensaje: '', acciones: [] };
  const padre = await crear('Integrar Instagram');
  const una = await crear('Conectar la cuenta', { padre_id: padre.id, perfil_id: diego.perfil.id, fecha_limite: '2026-12-20' });
  const dos = await crear('Recibir los mensajes', { padre_id: padre.id, espera_a: [una.id] });
  await crear('Parte reservada', { padre_id: padre.id, proyecto_id: proyecto.id });
  await new Promise((resolve) => setTimeout(resolve, 250));
  // La automática miró una sola vez: el trabajo entero.
  const recomendaciones = () => proveedor.pedidos.filter((p) => /recomiendes cómo abordarlo/.test(p.cuerpo.system_instruction)).map((p) => p.cuerpo);
  assert.equal(recomendaciones().length, 1);

  const recomendar = async (id) => {
    const { trabajo } = await diego.data('POST', `/${id}/recomendacion`);
    let listo;
    do listo = await diego.data('GET', `/ia/sugerir/${trabajo}`); while (listo.estado === 'pensando');
    const pedido = recomendaciones().at(-1);
    return { comentario: listo.comentario, instruccion: pedido.system_instruction, texto: typeof pedido.input === 'string' ? pedido.input : pedido.input[0].text };
  };
  respuesta = { hace_falta: true, mensaje: 'Falta responder.', acciones: [
    { tipo: 'crear_pendiente', titulo: 'Que el agente responda', detalle: null, casillas: [], dias: [], hora: null, responsable: null, proyecto: null, motivo: '' }] };
  const delPadre = await recomendar(padre.id);
  assert.match(delPadre.instruccion, /Junior sabe de frontend/);
  assert.match(delPadre.texto, /Ya está dividido en partes \(0 de 3 hechas\):/);
  assert.match(delPadre.texto, new RegExp(`- #${una.numero} «Conectar la cuenta» \\(Por hacer; Diego; para el 2026-12-20\\)`));
  assert.match(delPadre.texto, new RegExp(`- #${dos.numero} «Recibir los mensajes» \\(Por hacer; sin responsable; en espera de #${una.numero}\\)`));
  assert.doesNotMatch(delPadre.texto, /Parte reservada/);
  const deLaParte = await recomendar(dos.id);
  assert.match(deLaParte.texto, new RegExp(`En espera de: #${una.numero}\\nEs una parte de #${padre.numero} «Integrar Instagram»`));
  // La acción aceptada desde el padre o desde una parte queda como otra parte del mismo padre.
  for (const { comentario } of [delPadre, deLaParte]) {
    const { pendiente } = await diego.data('POST', `/comentarios/${comentario.id}/acciones/0`);
    assert.equal(pendiente.padre_id, padre.id);
  }
});
