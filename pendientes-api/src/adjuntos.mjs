// Adjuntar desde el MCP, como lo hace el tablero: al pendiente (su lista de archivos), a su chat (en un mensaje) o, si es
// una imagen, al final de su descripción. Todo pasa por el API de la persona (`api`), en partes de 8 MB como el tablero.
//
// Para no gastar tokens, el contenido casi nunca pasa por el modelo: o el servidor lo descarga de una dirección
// (adjuntar_desde_url, también los adjuntos de ChatGPT), o el modelo pide un enlace de subida de un solo uso y su terminal
// o su entorno de código le manda el archivo (preparar_subida). Solo si no puede nada de eso, lo manda en base64
// (adjuntar_base64). Los enlaces viven en memoria: reiniciar el API los invalida y se pide otro.

import { randomBytes, randomUUID } from 'node:crypto';

export const DONDE = ['pendiente', 'chat', 'descripcion'];
export const TAMANO_PARTE = 8 * 1024 * 1024;
// Una imagen para la descripción va entera, en una sola parte.
export const MAX_IMAGEN_DESCRIPCION = TAMANO_PARTE;
const VIDA_SUBIDA_MS = 60 * 60_000;
const MAX_SUBIDAS = 1000;
export const SUBIDAS_PREFIJO = '/api/pendientes/subidas';
export const SUBIDA_PATH = /^\/api\/pendientes\/subidas\/([A-Za-z0-9_-]{43})$/;

// Un error que se le cuenta tal cual al modelo, para que corrija.
export class ErrorDeHerramienta extends Error {}

// La primera parte crea el archivo con su tamaño total; las siguientes siguen donde quedó. Devuelve el archivo:
// `subido` es null cuando ya está completo.
async function subirParte(api, { pendienteId, conversacionId, donde, nombre, tamano, desde, parte, archivoId }) {
  if (desde === 0) {
    const ruta = conversacionId ? `/buzon/${conversacionId}/archivos` : `/${pendienteId}/archivos${donde === 'chat' ? '?para=chat' : ''}`;
    const { archivo } = await api('POST', ruta, parte, {
      headers: { 'X-Nombre-Archivo': encodeURIComponent(nombre), 'X-Tamano': String(tamano) },
    });
    return archivo;
  }
  const { archivo } = await api('POST', `${conversacionId ? '/buzon' : ''}/archivos/${archivoId}/partes?desde=${desde}`, parte);
  return archivo;
}

// Ya completo: si va al chat o al buzón, el mensaje que lo lleva (el archivo queda como borrador hasta entonces).
async function terminar(api, { pendienteId, conversacionId, donde, archivo, mensaje }) {
  const listo = { id: archivo.id, nombre: archivo.nombre, tipo: archivo.tipo, bytes: archivo.tamano };
  if (conversacionId) {
    const { mensaje: enviado } = await api('POST', `/buzon/${conversacionId}/mensajes`, { texto: mensaje ?? '', archivos: [archivo.id] });
    return { archivo: listo, en: 'buzón', mensaje_id: enviado.id };
  }
  if (donde !== 'chat') return { archivo: listo, en: 'archivos del pendiente' };
  const { comentario } = await api('POST', `/${pendienteId}/comentarios`, { texto: mensaje ?? '', archivos: [archivo.id] });
  return { archivo: listo, en: 'chat', mensaje_id: comentario.id };
}

// Una imagen al final de la descripción, como si se pegara en el editor.
async function imagenEnDescripcion(api, { pendienteId, contenido, nombre }) {
  const { imagen } = await api('POST', `/${pendienteId}/imagenes`, contenido);
  const { pendiente } = await api('GET', `/${pendienteId}`);
  let bloques = [];
  try { bloques = pendiente.descripcion ? JSON.parse(pendiente.descripcion) : []; } catch { bloques = []; }
  bloques.push({
    id: randomUUID(),
    type: 'image',
    props: { backgroundColor: 'default', textAlignment: 'left', name: nombre, url: imagen.url, caption: '', showPreview: true },
    children: [],
  });
  await api('PATCH', `/${pendienteId}`, { descripcion: JSON.stringify(bloques) });
  return { imagen: imagen.url, en: 'descripcion' };
}

// Un archivo entero ya en memoria (descargado de una dirección).
export async function adjuntar(api, { pendienteId, conversacionId, donde, nombre, contenido, tipo, mensaje }) {
  if (donde === 'descripcion') {
    if (!/^image\/(png|jpeg|gif|webp)$/.test(tipo)) throw new ErrorDeHerramienta('En la descripción solo van imágenes (PNG, JPEG, GIF o WebP). Adjúntalo al pendiente o al chat.');
    return imagenEnDescripcion(api, { pendienteId, contenido, nombre });
  }
  let archivo = null;
  for (let desde = 0; desde < contenido.length; desde += TAMANO_PARTE) {
    archivo = await subirParte(api, {
      pendienteId, conversacionId, donde, nombre, tamano: contenido.length, desde, parte: contenido.subarray(desde, desde + TAMANO_PARTE), archivoId: archivo?.id,
    });
  }
  return terminar(api, { pendienteId, conversacionId, donde, archivo, mensaje });
}

// Las formas de subir un archivo local a un enlace de subida, para cualquier agente con terminal o con un entorno que
// ejecute código: bash por partes (macOS, Linux, Git Bash), curl de una vez (también el curl.exe de Windows; hasta 8 MB)
// y Python solo con la biblioteca estándar, por partes.
export function formasDeSubir(url) {
  const comillas = (valor) => `'${valor.replace(/'/g, "'\\''")}'`;
  return {
    comando: comandoDeSubida(url),
    comando_simple: `curl -sS --fail-with-body -T 'RUTA_DEL_ARCHIVO' ${comillas(url)}`,
    python: [
      'import os, urllib.request',
      "ruta = 'RUTA_DEL_ARCHIVO'",
      `url = ${JSON.stringify(url)}`,
      'total = os.path.getsize(ruta)',
      'with open(ruta, "rb") as f:',
      '    desde = 0',
      '    while desde < total:',
      `        parte = f.read(${TAMANO_PARTE})`,
      '        pedido = urllib.request.Request(url, data=parte, method="PUT", headers={"X-Tamano": str(total), "X-Desde": str(desde), "Content-Type": "application/octet-stream"})',
      '        print(urllib.request.urlopen(pedido).read().decode())',
      '        desde += len(parte)',
    ].join('\n'),
  };
}

// El comando que sube un archivo local a un enlace de subida, por partes (bash: macOS, Linux, Git Bash).
export function comandoDeSubida(url) {
  return `f='RUTA_DEL_ARCHIVO'; t=$(wc -c < "$f" | tr -d ' '); o=0; while [ "$o" -lt "$t" ]; do `
    + `tail -c +$((o+1)) "$f" | head -c ${TAMANO_PARTE} | curl -sS --fail-with-body -X PUT -H "X-Tamano: $t" -H "X-Desde: $o" `
    + `-H 'Content-Type: application/octet-stream' --data-binary @- '${url}' || break; echo; o=$((o+${TAMANO_PARTE})); done`;
}

// Enlaces de subida de un solo uso: quien los pidió por el MCP, a qué pendiente (y dónde) o a qué conversación del buzón. `apiComo(usuario)` da el API
// como esa persona.
export function crearSubidas({ apiComo, urlPublica }) {
  const subidas = new Map();
  const limpiar = () => {
    for (const [token, subida] of subidas) if (subida.vence < Date.now() && !subida.ocupada) subidas.delete(token);
  };

  return {
    // Para no leer el cuerpo de un pedido a un enlace que no existe o ya venció.
    existe(token) {
      const subida = subidas.get(token);
      return Boolean(subida && subida.vence >= Date.now());
    },

    preparar(usuario, { pendienteId, conversacionId, donde, nombre, mensaje }) {
      limpiar();
      if (subidas.size >= MAX_SUBIDAS) throw new ErrorDeHerramienta('Hay demasiadas subidas abiertas: prueba en un rato.');
      const token = randomBytes(32).toString('base64url');
      const vence = Date.now() + VIDA_SUBIDA_MS;
      subidas.set(token, { usuario, pendienteId, conversacionId, donde, nombre, mensaje, vence, tamano: null, archivo: null, ocupada: false });
      return { url: `${urlPublica}${SUBIDAS_PREFIJO}/${token}`, vence_en: new Date(vence).toISOString() };
    },

    // Una parte de lo que se sube a un enlace. Devuelve { status, cuerpo } para contestarle a curl. Sin X-Tamano, lo que
    // llega es el archivo entero (curl -T, hasta una parte).
    async recibir(token, { tamano, desde, parte }) {
      if (tamano === undefined) {
        tamano = parte.length;
        desde = 0;
      }
      limpiar();
      const subida = subidas.get(token);
      if (!subida || subida.vence < Date.now()) {
        return { status: 404, cuerpo: { error: 'subida_no_encontrada', detalle: 'El enlace venció o ya se usó: pide otro con preparar_subida.' } };
      }
      if (subida.ocupada) return { status: 409, cuerpo: { error: 'parte_en_curso', detalle: 'Las partes van de una en una, en orden.' } };
      if (!Number.isInteger(tamano) || tamano < 1 || !Number.isInteger(desde) || desde < 0 || parte.length === 0) {
        return { status: 422, cuerpo: { error: 'parte_invalida', detalle: 'X-Tamano (el total) o X-Desde (dónde empieza esta parte) no son válidos, o la parte vino vacía.' } };
      }
      if (subida.tamano !== null && tamano !== subida.tamano) return { status: 422, cuerpo: { error: 'parte_invalida', detalle: 'X-Tamano cambió.' } };
      subida.ocupada = true;
      const api = apiComo(subida.usuario);
      try {
        if (subida.donde === 'descripcion') {
          if (desde !== 0 || parte.length !== tamano) {
            return { status: 422, cuerpo: { error: 'imagen_en_una_parte', detalle: `Una imagen para la descripción va entera, de hasta ${MAX_IMAGEN_DESCRIPCION / 1024 / 1024} MB.` } };
          }
          const hecho = await imagenEnDescripcion(api, { pendienteId: subida.pendienteId, contenido: parte, nombre: subida.nombre });
          subidas.delete(token);
          return { status: 200, cuerpo: { listo: true, ...hecho } };
        }
        if (desde > 0 && !subida.archivo) return { status: 409, cuerpo: { error: 'empieza_desde_cero', detalle: 'La primera parte va con X-Desde: 0.' } };
        const archivo = await subirParte(api, {
          pendienteId: subida.pendienteId, conversacionId: subida.conversacionId, donde: subida.donde, nombre: subida.nombre, tamano, desde, parte, archivoId: subida.archivo?.id,
        });
        subida.tamano = tamano;
        subida.archivo = archivo;
        // Mientras sube, el enlace no vence.
        subida.vence = Date.now() + VIDA_SUBIDA_MS;
        if (archivo.subido !== null) return { status: 200, cuerpo: { listo: false, recibido: archivo.subido, tamano } };
        const hecho = await terminar(api, { pendienteId: subida.pendienteId, conversacionId: subida.conversacionId, donde: subida.donde, archivo, mensaje: subida.mensaje });
        subidas.delete(token);
        return { status: 200, cuerpo: { listo: true, ...hecho } };
      } catch (error) {
        // Si una parte falla, el API borra lo que llevaba: hay que empezar de nuevo desde 0.
        subida.archivo = null;
        subida.tamano = null;
        if (error.codigo) return { status: error.status, cuerpo: { error: error.codigo } };
        throw error;
      } finally {
        subida.ocupada = false;
      }
    },
  };
}
