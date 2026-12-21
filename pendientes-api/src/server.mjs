import { createHash, createHmac, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto';
import {
  closeSync, copyFileSync, createReadStream, existsSync, linkSync, mkdirSync, openSync, readFileSync, readSync, renameSync, unlinkSync,
} from 'node:fs';
import { appendFile, readFile, rename, stat, unlink, writeFile } from 'node:fs/promises';
import { lookup } from 'node:dns';
import http from 'node:http';
import https from 'node:https';
import { BlockList, isIP } from 'node:net';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

import {
  indicacionesDeSeleccion,
  instruccionesApuntes,
  instruccionesIA,
  instruccionesObservaciones,
  instruccionesRecomendacion,
  instruccionesRedaccion,
  instruccionesTipo,
  listarModelos,
  MAX_SUGERENCIAS,
  instruccionesAvisos,
  MAX_AVISADOS_IA,
  pedirAvisos,
  pedirObservaciones,
  pedirPendientes,
  pedirRecomendacion,
  pedirRedaccion,
  pedirTipo,
  pedirTraspaso,
  instruccionesTraspaso,
  PROVEEDORES_IA,
  TIPOS_CONVENCIONALES,
  conversar, instruccionesCharla,
} from './ia.mjs';
import { armarResumen, crearCorreo } from './correo.mjs';
import { crearSubidas, SUBIDA_PATH } from './adjuntos.mjs';
import { HERRAMIENTAS, INSTRUCCIONES, atenderMensaje, descripcionATexto } from './mcp.mjs';
import { versionDeApp } from './novedades-mcp.mjs';
import { crearOAuth } from './oauth.mjs';

// Alcanza para el orden completo del tablero (hasta 5000 pendientes de ~60 bytes cada uno).
const MAX_BODY_BYTES = 512 * 1024;
// Un pedido al MCP puede traer un archivo en base64 (adjuntar_base64): hasta 8 MB, que en base64 son ~10,7 MB.
const MAX_BODY_MCP_BYTES = 12 * 1024 * 1024;
// "Crear con IA" puede llevar imágenes (en base64): hasta 6 y 7 MB entre todas, bajo los 11 MB que deja pasar nginx.
const MAX_BODY_IA_BYTES = 10 * 1024 * 1024;
const MAX_IMAGENES_IA = 6;
const MAX_BYTES_IMAGENES_IA = 7 * 1024 * 1024;
// Los formatos que aceptan los tres proveedores.
const TIPOS_IMAGEN_IA = ['image/png', 'image/jpeg', 'image/webp'];
const MAX_IMAGEN_BYTES = 10 * 1024 * 1024;
// Una imagen de otra página que se trae al pegar (después se achica en el navegador antes de subirla): lo que puede
// pesar, lo que puede tardar (bajo los 12 s que espera nginx) y cuántas redirecciones se siguen.
const MAX_IMAGEN_EXTERNA_BYTES = 15 * 1024 * 1024;
const TIEMPO_IMAGEN_EXTERNA_MS = 8000;
const MAX_REDIRECCIONES_IMAGEN = 3;
const MAX_TEXTO = 500;
const MAX_PROYECTO = 60;
const MAX_NOMBRE = 40;
const MAX_CORREO = 120;
const MAX_COMENTARIO = 2000;
const MAX_ARCHIVO_BYTES = 10 * 1024 * 1024;
// Lo más grande (videos, sobre todo) llega en partes de hasta MAX_PARTE_BYTES, como los recursos de las notas.
const MAX_ARCHIVO_GRANDE_BYTES = 500 * 1024 * 1024;
// Lo que vale el enlace firmado a un archivo: un <video> lo pide por rangos sin poder mandar la contraseña.
const VIDA_ENLACE_MS = 4 * 60 * 60 * 1000;
const MAX_NOMBRE_ARCHIVO = 120;
const MAX_ADJUNTOS = 10;
const MAX_NOTA = 500;
// La memoria del equipo: lo que cabe en las instrucciones de la IA; de sus versiones se guardan las últimas.
const MAX_MEMORIA = 20000;
const VERSIONES_DE_MEMORIA = 100;
// La memoria de la IA: cuánto mide una nota, cuántas hay por conversación y cuánto de ellas lee al contestar.
const MAX_NOTA_DE_IA = 400;
const MAX_NOTAS_DE_IA = 80;
const MAX_MEMORIA_EN_CHARLA = 12_000;
const MAX_ANUNCIO = 5000;
// Checklists diarios: cuántas casillas puede tener uno y lo largo de cada una.
const MAX_CASILLAS = 50;
const MAX_CASILLA = 300;
// Lo que se muestra de cómo le fue a cada checklist en sus últimos días.
const DIAS_DE_HISTORIAL_CHECKLIST = 14;
// La etiqueta que lleva cada pendiente que crea un checklist diario.
const ETIQUETA_DE_CHECKLIST = 'schedule';
// Los anuncios que se listan (los fijados siempre van, aunque sean viejos).
const ANUNCIOS_LISTADOS = 50;
// Lo que se sube para un mensaje y no se llega a enviar se borra pasado un día.
const VIDA_BORRADOR_MS = 24 * 60 * 60 * 1000;
const MAX_MIEMBROS = 100;
// A cuántos se les pide revisar un pendiente de una vez (y cuántos revisores puede tener).
const MAX_REVISORES = 10;
// Lo que se guarda de un mensaje en el historial y en los avisos.
const MAX_EXTRACTO = 140;
// Lo que la IA lee para buscar observaciones: los últimos mensajes del chat, cada uno recortado, la descripción y hasta
// unas pocas imágenes de los mensajes posteriores a Hecho.
const MAX_MENSAJES_OBSERVACIONES = 150;
const MAX_MENSAJE_OBSERVACIONES = 2000;
const MAX_DESCRIPCION_OBSERVACIONES = 8000;
const MAX_IMAGENES_OBSERVACIONES = 4;
const MAX_IMAGEN_OBSERVACIONES_BYTES = 4 * 1024 * 1024;
const IMAGENES_PARA_IA = ['image/png', 'image/jpeg', 'image/gif', 'image/webp'];
// Tras el último mensaje se espera esto antes de leer el hilo: así varios mensajes seguidos van en una sola lectura.
const ESPERA_OBSERVACIONES_MS = 90_000;
// Avisos de la IA: espera un rato después del último mensaje (por si quien escribe etiqueta a alguien en el siguiente) y
// solo mira los mensajes sueltos recientes.
const ESPERA_AVISOS_IA_MS = 120_000;
// Lo que espera la IA después de crear un pendiente para mirarlo (a que quien lo crea termine la descripción).
const ESPERA_RECOMENDACION_MS = 120_000;
// El traspaso a la parte que sigue espera un momento después de terminar una parte, por si quien la terminó deja una nota
// en su chat; y lee como mucho estos mensajes de ese chat.
const ESPERA_TRASPASO_MS = 60_000;
const MAX_MENSAJES_TRASPASO = 40;
const RECIENTES_AVISOS_IA_MS = 30 * 60_000;
const MAX_MENSAJES_AVISOS_IA = 60;
// Al arrancar, se leen los hilos que quedaron sin leer (por un reinicio) si su último mensaje es de estos días.
const RETOMAR_OBSERVACIONES_MS = 7 * 24 * 60 * 60_000;
const ESTADOS_OBSERVACION = ['abierta', 'resuelta', 'derivada', 'descartada'];
const MAX_DETALLE_OBSERVACION = 4000;
const MAX_DESCRIPCION = 400 * 1024;
const MAX_RESUMEN = 200;
const MIN_CONTRASENA = 8;
const MAX_CONTRASENA = 200;
// Lo que se le puede pasar a la IA de una vez y las indicaciones propias del equipo.
const MAX_TEXTO_IA = 20000;
// Lo que se manda a redactar, lo que vuelve para la descripción y cuánto de ella va de contexto.
const MAX_REDACCION = 4000;
const MAX_CONTEXTO_REDACCION = 1500;
// Cómo reescribir lo seleccionado ("más corto", "en inglés"…).
const MAX_INDICACION = 300;
// La fuente y el tamaño de letra de cada perfil: las fuentes que ofrece el tablero y el tamaño en % del normal.
const FUENTES = ['geist', 'sistema', 'inter', 'roboto', 'nunito', 'atkinson', 'lexend', 'serif'];
const TAMANO_MIN = 75;
const TAMANO_MAX = 150;
const MAX_INSTRUCCIONES_IA = 2000;
const MAX_CLAVE_IA = 500;
const MAX_MODELO_IA = 200;
const MAX_ETIQUETA = 40;
const MAX_ETIQUETAS_POR_PENDIENTE = 20;
// Las notas: apuntes de cursos, como en Notion, privados de quien las escribe.
const MAX_NOMBRE_CURSO = 80;
const MAX_ICONO = 16;
const MAX_TITULO_NOTA = 200;
const MAX_CONTENIDO_NOTA = 3 * 1024 * 1024;
const MAX_BODY_NOTA_BYTES = 4 * 1024 * 1024;
// Un recurso (un PDF del curso, por ejemplo) puede pesar más de lo que nginx deja pasar en una petición (11 MB):
// se sube por partes de hasta 8 MB.
const MAX_RECURSO_BYTES = 300 * 1024 * 1024;
const MAX_PARTE_BYTES = 8 * 1024 * 1024;
const MAX_RESULTADOS_NOTAS = 30;
// En las notas, /ia puede devolver más que en una descripción (un resumen, una explicación).
const MAX_REDACCION_NOTA = 8000;
// Cambios en tiempo real: nginx corta una respuesta que pasa 12 s sin datos, así que el flujo manda un latido antes.
const LATIDO_MS = 9000;
const MAX_CONEXIONES = 500;
// Avisos por correo, como pidió el usuario: a las 9 de la mañana (hora de Lima, la del equipo) le llega un resumen de lo
// que no vio a quien tenga avisos de hace más de una hora sin ver, como mucho uno cada 2 días por persona. Lo de más de
// 3 días ya no se manda: al encenderlo no le llega a nadie todo lo atrasado. Un pendiente que rebotó y su responsable
// no abrió, o uno que le pidieron revisar y no abrió, va destacado arriba en cada correo (y basta para mandarlo) hasta que lo abra.
const REGLAS_CORREO = { hora: 9, zona: 'America/Lima', dias: 2, esperaMs: 60 * 60_000, antiguedadMs: 3 * 24 * 60 * 60_000 };
const REVISAR_CORREOS_MS = 5 * 60_000;
// Cada cuánto se miran los checklists diarios: si ya toca crear los de hoy y si alguno de ayer quedó sin terminar.
const REVISAR_CHECKLISTS_MS = 5 * 60_000;
// Urgentes y recordatorios: cada minuto se mira si a alguno le toca sonar. Un urgente sin cumplir le suena a su
// responsable cada hora, solo en el horario del equipo (hora de Lima): fuera de él espera a que empiece.
const REVISAR_AVISOS_CON_HORA_MS = 60_000;
const HORA_MS = 60 * 60_000;
const HORARIO_URGENTES = { desde: 8, hasta: 20 };
// Presencia: cada pestaña a la vista y en uso avisa cada minuto; quien no avisó en este tiempo ya no está en línea.
const EN_LINEA_MS = 150_000;
const REVISAR_PRESENCIA_MS = 30_000;
const DIA_MS = 24 * 60 * 60_000;
const URL_TABLERO = 'https://timer.practi.dev/pendientes/';
// Al tercer pendiente seguido que alguien termina sin dejar un mensaje en su chat, el tablero le recuerda dejar la
// evidencia (las pruebas y los resultados).
const SIN_EVIDENCIA_PARA_RECORDAR = 3;
// Tras tantos intentos fallidos seguidos con un mismo usuario, se rechaza ese usuario durante la ventana.
const MAX_FALLOS = 10;
const VENTANA_FALLOS_MS = 15 * 60 * 1000;
// Una imagen que ya no aparece en la descripción se borra pasado este tiempo, para no
// pisar una subida en curso cuyo bloque todavía no llegó a guardarse.
const GRACIA_IMAGENES_MS = 60 * 60 * 1000;
// La descripción se guarda sola mientras se escribe: si la misma persona sigue editando dentro de
// este tiempo, el historial actualiza su última entrada en vez de sumar una nueva.
const UNIR_DESCRIPCION_MS = 10 * 60 * 1000;
// Escribir la descripción enseguida de crearlo ("Crear con IA" pone así sus imágenes) es parte de crearlo.
const DESCRIBIR_AL_CREAR_MS = 2 * 60 * 1000;
const ESTADOS = ['pendiente', 'haciendo', 'hecho'];
// Los tipos de trabajo de siempre (commits convencionales): los de un pendiente sin área.
export const TIPOS = TIPOS_CONVENCIONALES.map((tipo) => tipo.clave);
// Cada área tiene sus tipos (fix, feat… en Desarrollo; post, campaña… en Marketing), que se crean y borran. Las plantillas
// los ponen de una vez. La clave es lo que se ve en la tarjeta y lo que se escribe antes del título ("post: …").
export const PLANTILLAS_DE_TIPOS = [
  { id: 'desarrollo', nombre: 'Desarrollo', tipos: TIPOS_CONVENCIONALES },
  {
    id: 'marketing',
    nombre: 'Marketing',
    tipos: [
      { clave: 'post', descripcion: 'Publicación en redes', color: '#DB2777' },
      { clave: 'campaña', descripcion: 'Campaña', color: '#7C3AED' },
      { clave: 'diseño', descripcion: 'Pieza gráfica', color: '#EA580C' },
      { clave: 'video', descripcion: 'Video o reel', color: '#DC2626' },
      { clave: 'copy', descripcion: 'Textos', color: '#2563EB' },
      { clave: 'email', descripcion: 'Correo o newsletter', color: '#0891B2' },
      { clave: 'ads', descripcion: 'Publicidad pagada', color: '#CA8A04' },
      { clave: 'evento', descripcion: 'Evento o activación', color: '#059669' },
      { clave: 'métricas', descripcion: 'Reportes y métricas', color: '#64748B' },
    ],
  },
  {
    id: 'operaciones',
    nombre: 'Operaciones',
    tipos: [
      { clave: 'compra', descripcion: 'Compra o pedido', color: '#059669' },
      { clave: 'proveedor', descripcion: 'Proveedores', color: '#7C3AED' },
      { clave: 'logística', descripcion: 'Envíos y entregas', color: '#2563EB' },
      { clave: 'inventario', descripcion: 'Stock e inventario', color: '#CA8A04' },
      { clave: 'soporte', descripcion: 'Atención a clientes', color: '#DB2777' },
      { clave: 'incidencia', descripcion: 'Algo que falló', color: '#DC2626' },
      { clave: 'trámite', descripcion: 'Trámites y documentos', color: '#0891B2' },
      { clave: 'pago', descripcion: 'Pagos y cobros', color: '#EA580C' },
      { clave: 'proceso', descripcion: 'Mejorar un proceso', color: '#64748B' },
    ],
  },
  {
    id: 'rrhh',
    nombre: 'RRHH',
    tipos: [
      { clave: 'selección', descripcion: 'Buscar y contratar', color: '#2563EB' },
      { clave: 'ingreso', descripcion: 'Bienvenida de alguien nuevo', color: '#059669' },
      { clave: 'nómina', descripcion: 'Sueldos y pagos', color: '#CA8A04' },
      { clave: 'capacitación', descripcion: 'Formación', color: '#7C3AED' },
      { clave: 'evaluación', descripcion: 'Desempeño', color: '#EA580C' },
      { clave: 'bienestar', descripcion: 'Clima y bienestar', color: '#DB2777' },
      { clave: 'trámite', descripcion: 'Contratos y documentos', color: '#0891B2' },
      { clave: 'salida', descripcion: 'Alguien que se va', color: '#64748B' },
    ],
  },
];
const MAX_CLAVE_TIPO = 20;
const MAX_DESCRIPCION_TIPO = 80;
const MAX_TIPOS_POR_AREA = 40;
const sinTildes = (texto) => texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();
const COLORES = ['#2563EB', '#DB2777', '#059669', '#7C3AED', '#EA580C', '#0891B2', '#CA8A04', '#DC2626'];
const PERFILES_INICIALES = ['Favio', 'Diego', 'Junior'];
const UUID = '([0-9a-f-]{36})';
const API_PATH = '/api/pendientes';
const ORDER_PATH = '/api/pendientes/orden';
const YO_PATH = '/api/pendientes/yo';
const APARIENCIA_PATH = '/api/pendientes/yo/apariencia';
const AVISOS_POR_CORREO_PATH = '/api/pendientes/yo/avisos-por-correo';
const PRESENCIA_PATH = '/api/pendientes/yo/presencia';
const SEGUIMIENTO_PATH = '/api/pendientes/yo/seguimiento';
const EQUIPO_PATH = '/api/pendientes/equipo';
const PERFILES_PATH = '/api/pendientes/perfiles';
const DELEGACIONES_PATH = '/api/pendientes/delegaciones';
const ORGANIZACIONES_PATH = '/api/pendientes/organizaciones';
const PROYECTOS_PATH = '/api/pendientes/proyectos';
const ACTIVIDAD_PATH = '/api/pendientes/actividad';
const NOTIFICACIONES_PATH = '/api/pendientes/notificaciones';
const LEIDAS_PATH = '/api/pendientes/notificaciones/leidas';
const IA_PATH = '/api/pendientes/ia';
const IA_MODELOS_PATH = '/api/pendientes/ia/modelos';
const IA_SUGERIR_PATH = '/api/pendientes/ia/sugerir';
const IA_REDACTAR_PATH = '/api/pendientes/ia/redactar';
const ETIQUETAS_PATH = '/api/pendientes/etiquetas';
const EVENTOS_PATH = '/api/pendientes/eventos';
// El servidor MCP (para Claude Code, Claude, ChatGPT…); ver mcp.mjs y, para entrar desde esas apps, oauth.mjs.
const MCP_PATH = '/api/pendientes/mcp';
const NOTAS_PATH = '/api/pendientes/notas';
const TODOS_LOS_ARCHIVOS_PATH = '/api/pendientes/archivos';
const NOTAS_BUSCAR_PATH = '/api/pendientes/notas/buscar';
// El buscador: todos los pendientes que uno ve (de una organización, si se elige), por su título, número, descripción
// y chat.
const BUSCAR_PATH = '/api/pendientes/buscar';
const CURSOS_PATH = '/api/pendientes/notas/cursos';
const ITEM_PATH = new RegExp(`^/api/pendientes/${UUID}$`);
const PERFIL_PATH = new RegExp(`^/api/pendientes/perfiles/${UUID}$`);
const CONTRASENA_PATH = new RegExp(`^/api/pendientes/perfiles/${UUID}/contrasena$`);
const DELEGACION_PATH = new RegExp(`^/api/pendientes/delegaciones/${UUID}$`);
const ORGANIZACION_PATH = new RegExp(`^/api/pendientes/organizaciones/${UUID}$`);
const PROYECTO_PATH = new RegExp(`^/api/pendientes/proyectos/${UUID}$`);
const SUBIR_IMAGEN_PATH = new RegExp(`^/api/pendientes/${UUID}/imagenes$`);
const IMAGEN_PATH = new RegExp(`^/api/pendientes/imagenes/${UUID}$`);
const TRAER_IMAGEN_PATH = '/api/pendientes/imagenes/traer';
const ACTIVIDAD_ITEM_PATH = new RegExp(`^/api/pendientes/${UUID}/actividad$`);
const COMENTARIOS_PATH = new RegExp(`^/api/pendientes/${UUID}/comentarios$`);
const COMENTARIO_PATH = new RegExp(`^/api/pendientes/comentarios/${UUID}$`);
// Deshacer los avisos que la IA mandó por un mensaje suelto.
const AVISOS_IA_PATH = new RegExp(`^/api/pendientes/comentarios/${UUID}/avisos-ia$`);
// /recomendar: la IA deja en el chat cómo abordar el pendiente; cada acción que propone se hace con un clic.
const RECOMENDACION_PATH = new RegExp(`^/api/pendientes/${UUID}/recomendacion$`);
const ACCION_RECOMENDADA_PATH = new RegExp(`^/api/pendientes/comentarios/${UUID}/acciones/(\\d{1,2})$`);
const ARCHIVOS_PATH = new RegExp(`^/api/pendientes/${UUID}/archivos$`);
const ARCHIVO_PATH = new RegExp(`^/api/pendientes/archivos/${UUID}$`);
const PARTES_DE_ARCHIVO_PATH = new RegExp(`^/api/pendientes/archivos/${UUID}/partes$`);
const ENLACE_DE_ARCHIVO_PATH = new RegExp(`^/api/pendientes/archivos/${UUID}/enlace$`);
const ARCHIVO_REPETIDO_PATH = new RegExp(`^/api/pendientes/${UUID}/archivos/repetido$`);
const REUSAR_ARCHIVO_PATH = new RegExp(`^/api/pendientes/${UUID}/archivos/reusar$`);
const TRASPASO_PATH = new RegExp(`^/api/pendientes/${UUID}/traspaso$`);
const EVIDENCIA_PATH = new RegExp(`^/api/pendientes/${UUID}/evidencia$`);
const APROBACION_PATH = new RegExp(`^/api/pendientes/${UUID}/aprobacion$`);
const REBOTE_PATH = new RegExp(`^/api/pendientes/${UUID}/rebote$`);
const REVISION_PATH = new RegExp(`^/api/pendientes/${UUID}/revision$`);
const REVISADO_PATH = new RegExp(`^/api/pendientes/${UUID}/revisado$`);
// Las partes de un pendiente, una detrás de otra (cada una espera a la anterior).
const EN_ORDEN_PATH = new RegExp(`^/api/pendientes/${UUID}/en-orden$`);
const ETIQUETA_PATH = new RegExp(`^/api/pendientes/etiquetas/${UUID}$`);
// La memoria del equipo: un documento de notas que escriben personas e IAs (quién sabe más de qué, cómo se trabaja…).
const MEMORIA_PATH = '/api/pendientes/memoria';
// Lo que la IA del buzón fue anotando de las conversaciones.
const MEMORIA_IA_PATH = '/api/pendientes/memoria/ia';
const NOTA_DE_IA_PATH = new RegExp(`^/api/pendientes/memoria/ia/${UUID}$`);
const AREAS_PATH = '/api/pendientes/areas';
const AREA_PATH = new RegExp(`^/api/pendientes/areas/${UUID}$`);
const TIPOS_DE_AREA_PATH = new RegExp(`^/api/pendientes/areas/${UUID}/tipos$`);
const TIPO_DE_AREA_PATH = new RegExp(`^/api/pendientes/areas/${UUID}/tipos/${UUID}$`);
const ANUNCIOS_PATH = '/api/pendientes/anuncios';
const ANUNCIOS_LEIDOS_PATH = '/api/pendientes/anuncios/leidos';
const ANUNCIO_PATH = new RegExp(`^/api/pendientes/anuncios/${UUID}$`);
// Checklists diarios: cada día que les toca crean un pendiente con sus casillas. Las casillas van en cualquier pendiente.
const CHECKLISTS_PATH = '/api/pendientes/checklists';
const CHECKLIST_PATH = new RegExp(`^/api/pendientes/checklists/${UUID}$`);
const CASILLAS_PATH = new RegExp(`^/api/pendientes/${UUID}/casillas$`);
const CASILLA_PATH = new RegExp(`^/api/pendientes/casillas/${UUID}$`);
const CURSO_PATH = new RegExp(`^/api/pendientes/notas/cursos/${UUID}$`);
const NOTAS_DE_CURSO_PATH = new RegExp(`^/api/pendientes/notas/cursos/${UUID}/notas$`);
const RECURSOS_DE_CURSO_PATH = new RegExp(`^/api/pendientes/notas/cursos/${UUID}/recursos$`);
const NOTA_PATH = new RegExp(`^/api/pendientes/notas/${UUID}$`);
const IMAGENES_DE_NOTA_PATH = new RegExp(`^/api/pendientes/notas/${UUID}/imagenes$`);
const IMAGEN_DE_NOTA_PATH = new RegExp(`^/api/pendientes/notas/imagenes/${UUID}$`);
const RECURSO_PATH = new RegExp(`^/api/pendientes/notas/recursos/${UUID}$`);
const PARTES_DE_RECURSO_PATH = new RegExp(`^/api/pendientes/notas/recursos/${UUID}/partes$`);
const IA_TRABAJO_PATH = new RegExp(`^/api/pendientes/ia/sugerir/${UUID}$`);
// Las observaciones: lo que se pide en el chat de un pendiente después de que pasó a Hecho (ver revisarObservaciones).
const TODAS_LAS_OBSERVACIONES_PATH = '/api/pendientes/observaciones';
const OBSERVACIONES_PATH = new RegExp(`^/api/pendientes/${UUID}/observaciones$`);
const OBSERVACION_PATH = new RegExp(`^/api/pendientes/observaciones/${UUID}$`);
const PENDIENTE_DE_OBSERVACION_PATH = new RegExp(`^/api/pendientes/observaciones/${UUID}/pendiente$`);
const RECURSO_REPETIDO_PATH = new RegExp(`^/api/pendientes/notas/cursos/${UUID}/recursos/repetido$`);
// Buzón: conversaciones entre personas y sugerencias.
const BUZON_PATH = '/api/pendientes/buzon';
const CONVERSACION_PATH = new RegExp(`^/api/pendientes/buzon/${UUID}$`);
const MENSAJES_PATH = new RegExp(`^/api/pendientes/buzon/${UUID}/mensajes$`);
const LEIDA_PATH = new RegExp(`^/api/pendientes/buzon/${UUID}/leida$`);
const PENDIENTE_DE_SUGERENCIA_PATH = new RegExp(`^/api/pendientes/buzon/${UUID}/pendiente$`);
const MENSAJE_PATH = new RegExp(`^/api/pendientes/buzon/mensajes/${UUID}$`);
const REACCION_PATH = new RegExp(`^/api/pendientes/buzon/mensajes/${UUID}/reaccion$`);
const ARCHIVOS_DEL_BUZON_PATH = new RegExp(`^/api/pendientes/buzon/${UUID}/archivos$`);
const ARCHIVO_DEL_BUZON_PATH = new RegExp(`^/api/pendientes/buzon/archivos/${UUID}$`);
const PARTES_DEL_BUZON_PATH = new RegExp(`^/api/pendientes/buzon/archivos/${UUID}/partes$`);
const ENLACE_DEL_BUZON_PATH = new RegExp(`^/api/pendientes/buzon/archivos/${UUID}/enlace$`);
// Lo único que un agente puede hacer en nombre de otra persona (ver `delegaciones`), con el permiso que pide cada cosa.
// Lo que no está aquí no se puede: ni aprobar, rebotar o borrar, ni tocar su perfil, sus notas o sus avisos leídos.
export const PERMITIDO_AL_DELEGADO = [
  { metodo: 'GET', ruta: new RegExp(`^${NOTIFICACIONES_PATH}$`), permiso: 'ver_avisos' },
  { metodo: 'POST', ruta: new RegExp(`^${API_PATH}$`), permiso: 'publicar' },
  ...[['PATCH', ITEM_PATH], ['POST', COMENTARIOS_PATH], ['POST', TRASPASO_PATH], ['POST', REVISION_PATH]]
    .map(([metodo, ruta]) => ({ metodo, ruta, permiso: 'publicar' })),
];
// Lo que se guarda el resultado de un trabajo de la IA que nadie vino a buscar.
const VIDA_TRABAJO_IA_MS = 10 * 60_000;
const RUTAS_FIJAS = [API_PATH, ORDER_PATH, YO_PATH, APARIENCIA_PATH, AVISOS_POR_CORREO_PATH, PRESENCIA_PATH, SEGUIMIENTO_PATH, EQUIPO_PATH, PERFILES_PATH, DELEGACIONES_PATH, ORGANIZACIONES_PATH, PROYECTOS_PATH, ACTIVIDAD_PATH, NOTIFICACIONES_PATH, LEIDAS_PATH,
  IA_PATH, IA_MODELOS_PATH, IA_SUGERIR_PATH, IA_REDACTAR_PATH, ETIQUETAS_PATH, EVENTOS_PATH, NOTAS_PATH, NOTAS_BUSCAR_PATH, BUSCAR_PATH, CURSOS_PATH, TODOS_LOS_ARCHIVOS_PATH,
  TRAER_IMAGEN_PATH, TODAS_LAS_OBSERVACIONES_PATH, MEMORIA_PATH, MEMORIA_IA_PATH, AREAS_PATH, ANUNCIOS_PATH, ANUNCIOS_LEIDOS_PATH, CHECKLISTS_PATH, BUZON_PATH];
const RUTAS_CON_ID = [ITEM_PATH, PERFIL_PATH, CONTRASENA_PATH, DELEGACION_PATH, ORGANIZACION_PATH, PROYECTO_PATH, SUBIR_IMAGEN_PATH, IMAGEN_PATH,
  ACTIVIDAD_ITEM_PATH, COMENTARIOS_PATH, COMENTARIO_PATH, AVISOS_IA_PATH, RECOMENDACION_PATH, ACCION_RECOMENDADA_PATH, ARCHIVOS_PATH, ARCHIVO_PATH, TRASPASO_PATH, EVIDENCIA_PATH, APROBACION_PATH, REBOTE_PATH, REVISION_PATH, REVISADO_PATH, EN_ORDEN_PATH, ETIQUETA_PATH,
  CURSO_PATH, NOTAS_DE_CURSO_PATH, RECURSOS_DE_CURSO_PATH, NOTA_PATH, IMAGENES_DE_NOTA_PATH, IMAGEN_DE_NOTA_PATH, RECURSO_PATH, PARTES_DE_RECURSO_PATH, IA_TRABAJO_PATH, RECURSO_REPETIDO_PATH,
  PARTES_DE_ARCHIVO_PATH, ENLACE_DE_ARCHIVO_PATH, ARCHIVO_REPETIDO_PATH, REUSAR_ARCHIVO_PATH, OBSERVACIONES_PATH, OBSERVACION_PATH,
  PENDIENTE_DE_OBSERVACION_PATH, AREA_PATH, TIPOS_DE_AREA_PATH, TIPO_DE_AREA_PATH, ANUNCIO_PATH, CHECKLIST_PATH, CASILLAS_PATH, CASILLA_PATH,
  CONVERSACION_PATH, MENSAJES_PATH, LEIDA_PATH, PENDIENTE_DE_SUGERENCIA_PATH, MENSAJE_PATH, REACCION_PATH, ARCHIVOS_DEL_BUZON_PATH, ARCHIVO_DEL_BUZON_PATH,
  PARTES_DEL_BUZON_PATH, ENLACE_DEL_BUZON_PATH, NOTA_DE_IA_PATH];
// Las filas que apuntan a un archivo guardado por su contenido (DATA_DIR/blobs/<sha256>).
const TABLAS_CON_BLOB = ['imagenes', 'archivos', 'nota_imagenes', 'recursos'];
// Las que llegaron después (ya con sha256): aparte, porque la migración de arriba recorre TABLAS_CON_BLOB.
const TABLAS_CON_BLOB_NUEVAS = ['mensaje_archivos'];
const SHA256 = /^[0-9a-f]{64}$/;
// A cuántos pendientes puede esperar uno, y cuántas partes de un trabajo se le cuentan a la IA.
const MAX_ESPERAS = 20;
const MAX_PARTES_PARA_IA = 40;
// La organización de un pendiente, si no la ve todo el equipo.
const organizacionCerrada = (tabla) => `(SELECT o.id FROM proyectos pr JOIN organizaciones o ON o.id = pr.organizacion_id
      WHERE pr.id = ${tabla}.proyecto_id AND (o.compartida = 0 OR o.solo_involucrados = 1))`;
const COLUMNAS_PENDIENTE = `id, numero, texto, proyecto_id, area_id, estado, tipo, perfil_id, creado_por, resumen, num_imagenes, creado_en, actualizado_en, hecho_en,
  checklist_id, fecha, incumplido_en, urgente_en, urgente_por, urgente_avisado_en, recordar_en, recordado_en, fecha_limite, padre_id, orden_parte,
  (SELECT json_group_array(json_object('id', w.id,
      'numero', CASE WHEN ${organizacionCerrada('w')} IS NULL OR ${organizacionCerrada('w')} = ${organizacionCerrada('pendientes')} THEN w.numero END, 'hecha', json(CASE WHEN w.estado = 'hecho' THEN 'true' ELSE 'false' END)) ORDER BY w.numero)
    FROM esperas e JOIN pendientes w ON w.id = e.espera_a_id WHERE e.pendiente_id = pendientes.id) AS espera_a,
  (SELECT pa.numero FROM pendientes pa WHERE pa.id = pendientes.padre_id) AS padre_numero,
  (SELECT COUNT(*) FROM pendientes h WHERE h.padre_id = pendientes.id) AS partes_total,
  (SELECT COUNT(*) FROM pendientes h WHERE h.padre_id = pendientes.id AND h.estado = 'hecho') AS partes_hechas,
  (SELECT json_group_array(json_object('id', c.id, 'texto', c.texto, 'hecho_en', c.hecho_en, 'hecho_por', c.hecho_por) ORDER BY c.orden, c.rowid)
    FROM casillas c WHERE c.pendiente_id = pendientes.id) AS casillas,
  rebotado_en, rebotado_por, rebote_nota, rebote_visto_en,
  (SELECT COUNT(*) FROM comentarios c WHERE c.pendiente_id = pendientes.id) AS num_comentarios,
  (SELECT COUNT(*) FROM archivos a WHERE a.pendiente_id = pendientes.id AND a.borrador = 0 AND a.subido IS NULL) AS num_archivos,
  (SELECT COUNT(*) FROM archivos a WHERE a.pendiente_id = pendientes.id AND a.borrador = 0 AND a.subido IS NULL AND a.tipo LIKE 'video/%') AS num_videos,
  (SELECT json_group_array(pe.etiqueta_id) FROM pendiente_etiquetas pe WHERE pe.pendiente_id = pendientes.id) AS etiquetas,
  (SELECT json_group_array(ap.perfil_id ORDER BY ap.creado_en, ap.rowid) FROM aprobaciones ap WHERE ap.pendiente_id = pendientes.id) AS aprobaciones,
  (SELECT json_group_array(json_object('revisor_id', r.revisor_id, 'pedido_por', r.pedido_por, 'pedido_en', r.pedido_en, 'abierto_en', r.abierto_en)
    ORDER BY r.pedido_en, r.rowid) FROM revisiones r WHERE r.pendiente_id = pendientes.id) AS revisiones,
  (SELECT json_group_array(rv.perfil_id ORDER BY rv.rowid) FROM pendiente_revisores rv WHERE rv.pendiente_id = pendientes.id) AS revisores,
  (SELECT COUNT(*) FROM observaciones ob WHERE ob.pendiente_id = pendientes.id AND ob.estado = 'abierta') AS num_observaciones,
  (SELECT MAX(ob.actualizado_en) FROM observaciones ob WHERE ob.pendiente_id = pendientes.id) AS observaciones_en`;
const SELECT_AREA = `SELECT id, nombre, color, creado_en,
  (SELECT json_group_array(perfil_id) FROM area_miembros m WHERE m.area_id = areas.id) AS miembros,
  (SELECT json_group_array(json_object('id', t.id, 'clave', t.clave, 'descripcion', t.descripcion, 'color', t.color))
    FROM (SELECT * FROM tipos_de_area WHERE area_id = areas.id ORDER BY posicion, creado_en) t) AS tipos FROM areas`;
const SELECT_ANUNCIO = 'SELECT id, texto, area_id, areas, perfil_id, autor, via, fijado, creado_en, editado_en FROM anuncios';
const MAX_AREAS_DE_ANUNCIO = 50;
// Buzón: lo largo de un mensaje y del nombre de un grupo o el asunto de una sugerencia, cuántos van en una conversación
// y cuántos mensajes se traen de una vez (los anteriores, con ?antes=).
const MAX_MENSAJE = 4000;
const MAX_TITULO_CONVERSACION = 120;
const MAX_MIEMBROS_CONVERSACION = 50;
const MENSAJES_POR_VEZ = 100;
// La IA en el buzón: cuántos mensajes lee de la conversación, cuántas imágenes mira y qué herramientas del MCP no le sirven ahí
// (son para una terminal o un entorno de código).
const MENSAJES_PARA_CHARLA = 30;
const MAX_MENSAJE_DE_IA = 8000;
// «@IA» suelto (no «correo@ia.com»).
const ETIQUETA_IA = /(?<![\p{L}\p{N}_.@/-])@IA(?![\p{L}\p{N}_]|\.\p{L})/iu;
// O le hablan por su nombre, sin @: al empezar una frase («ia, resume esto», «oye Ia…») o al terminarla («¿qué opinas, IA?»).
// Hablar de ella no la llama («la IA ayuda mucho», «IA es el futuro»).
const LE_HABLAN_A_LA_IA = [
  /(?:^|[\n.!?¿¡])[\s¿¡]*(?:(?:oye|oe|hey|ey|hola|buenas|buenos días|buenas tardes|a ver|ok|listo|gracias|porfa|por favor)[\s,]+)*ia(?![\p{L}\p{N}_@/-]|\.\p{L}|\s+(?:es|era|fue|son|será|y|o|generativa)(?!\p{L}))/iu,
  /,\s*ia\s*[.!?…]*\s*$/iu,
  /(?<!(?<!\p{L})(?:la|una|de|con|sin|por|para|a|en|y|o|esa|esta|nuestra|otra|más|mucha|usar|usa|usan|usamos)\s+)(?<![\p{L}\p{N}_.@/-])ia\s*\?+\s*$/iu,
];
const llamaALaIA = (texto) => ETIQUETA_IA.test(texto) || LE_HABLAN_A_LA_IA.some((forma) => forma.test(texto));
const MAX_IMAGENES_CHARLA = 6;
// ver_memoria_ia tampoco: lo que puede recordar ahí ya va en sus instrucciones.
const SIN_USO_EN_CHARLA = ['preparar_subida', 'adjuntar_base64', 'ver_memoria_ia'];
const ERRORES_DE_CHARLA = {
  ia_no_configurada: 'La IA del tablero todavía no está configurada.',
  ia_sin_clave: 'La IA del tablero todavía no tiene su clave.',
  ia_clave_invalida: 'La clave de la IA del tablero ya no sirve: hay que cambiarla en su configuración.',
  ia_sin_saldo: 'La cuenta de la IA del tablero se quedó sin saldo.',
  ia_limite: 'La IA llegó a su límite de uso. Prueba en un rato.',
  ia_modelo_invalido: 'El modelo de IA elegido no está disponible: hay que cambiarlo en su configuración.',
  ia_tardo: 'Tardé demasiado y no alcancé a contestar. Prueba otra vez, o con algo más concreto.',
};
const MAX_ADJUNTOS_MENSAJE = 30;
const SELECT_CHECKLIST = `SELECT id, titulo, casillas, perfil_id, area_id, proyecto_id, revisores, dias, hora, activo, creado_por, creado_en, actualizado_en
  FROM checklists`;
const SELECT_PERFIL = 'SELECT id, nombre, correo, telefono, color, tipo, password_hash IS NOT NULL AS tiene_contrasena, creado_en FROM perfiles';
const SELECT_ORGANIZACION = `SELECT id, nombre, color, duenio_id, compartida, solo_involucrados, creado_en,
  (SELECT json_group_array(perfil_id) FROM organizacion_miembros m WHERE m.organizacion_id = organizaciones.id) AS miembros FROM organizaciones`;
const SELECT_PROYECTO = 'SELECT id, nombre, organizacion_id, sin_proyecto, creado_en FROM proyectos';
const proyectoFila = (row) => (row ? { ...row, sin_proyecto: Boolean(row.sin_proyecto) } : null);
// El proyecto fijo de cada organización, para lo que es de ella pero de ningún proyecto en particular.
const SIN_PROYECTO = 'Sin proyecto';
function crearSinProyecto(db, organizacionId) {
  db.prepare('INSERT INTO proyectos (id, nombre, organizacion_id, sin_proyecto, creado_en) VALUES (?, ?, ?, 1, ?)')
    .run(randomUUID(), SIN_PROYECTO, organizacionId, new Date().toISOString());
}

// Una organización (con sus proyectos y los pendientes de esos proyectos) la ve su dueño y, si es compartida, todo el
// equipo; si además es «solo involucrados», solo sus involucrados. Una privada solo la ve su dueño.
// `o` es la organización y `yo` el perfil que pregunta (NULL para la cuenta del equipo, que solo ve lo abierto a todos).
const ORGANIZACION_VISIBLE = (o, yo) => `(${o}.duenio_id = ${yo} OR (${o}.compartida = 1 AND (${o}.solo_involucrados = 0
  OR EXISTS (SELECT 1 FROM organizacion_miembros mv WHERE mv.organizacion_id = ${o}.id AND mv.perfil_id = ${yo}))))`;
// Las consultas de visibilidad llevan un único parámetro, el perfil que pregunta: (SELECT ? AS yo) lo deja usarlo varias veces.
const ORGANIZACIONES_VISIBLES = `SELECT ov.id FROM organizaciones ov CROSS JOIN (SELECT ? AS yo) qo WHERE ${ORGANIZACION_VISIBLE('ov', 'qo.yo')}`;
const PROYECTOS_VISIBLES = `SELECT pr.id FROM proyectos pr CROSS JOIN (SELECT ? AS yo) qp LEFT JOIN organizaciones o ON o.id = pr.organizacion_id
  WHERE pr.organizacion_id IS NULL OR ${ORGANIZACION_VISIBLE('o', 'qp.yo')}`;
const PENDIENTE_VISIBLE = `(proyecto_id IS NULL OR proyecto_id IN (${PROYECTOS_VISIBLES}))`;
// El historial de un pendiente se ve si se ve el pendiente. El de uno ya borrado guarda en privado_de la organización
// en la que estaba si no la veía todo el equipo (o NULL si sí), y se ve si se ve esa organización. Las filas de antes
// guardan al dueño de la organización privada, y esas solo las ve él.
// Lleva dos parámetros, los dos el perfil que pregunta.
// La organización y el proyecto de un pendiente (para el correo), en una consulta sobre pendientes.
const UBICACION = `(SELECT o.nombre FROM proyectos pr JOIN organizaciones o ON o.id = pr.organizacion_id WHERE pr.id = proyecto_id) AS organizacion,
  (SELECT nombre FROM proyectos WHERE id = proyecto_id) AS proyecto`;
const ACTIVIDAD_VISIBLE = `(a.pendiente_id IN (SELECT id FROM pendientes WHERE ${PENDIENTE_VISIBLE})
  OR (a.pendiente_id IS NULL AND (a.privado_de IS NULL OR EXISTS (SELECT 1 FROM (SELECT ? AS yo) qa
    LEFT JOIN organizaciones oa ON oa.id = a.privado_de WHERE a.privado_de = qa.yo OR (oa.id IS NOT NULL AND ${ORGANIZACION_VISIBLE('oa', 'qa.yo')})))))`;
const SELECT_ACTIVIDAD = 'SELECT a.id, a.pendiente_id, a.texto_pendiente, a.perfil_id, a.autor, a.via, a.tipo, a.datos, a.creado_en FROM actividad a';
const SELECT_COMENTARIO = 'SELECT id, pendiente_id, perfil_id, autor, via, texto, respuesta_a, revision, aprobacion, traspaso, avisos_ia, recomendacion, creado_en FROM comentarios';
const SELECT_ARCHIVO = 'SELECT id, pendiente_id, comentario_id, nombre, tipo, tamano, subido, perfil_id, autor, creado_en FROM archivos';
// Una observación con el pendiente al que se pasó (si se pasó a uno).
const SELECT_OBSERVACION = `SELECT o.id, o.pendiente_id, o.titulo, o.detalle, o.perfil_id, o.mensajes, o.estado, o.motivo, o.resuelta_con,
  o.derivado_id, d.numero AS derivado_numero, d.texto AS derivado_texto, d.estado AS derivado_estado, o.decidido_por, o.decidido_en,
  o.creado_en, o.actualizado_en FROM observaciones o LEFT JOIN pendientes d ON d.id = o.derivado_id`;
// Lo de las notas se busca siempre junto con el dueño del curso: lo de otro perfil no existe.
const SELECT_CURSO = 'SELECT id, nombre, icono, creado_en, actualizado_en FROM cursos';
const SELECT_NOTA = 'SELECT n.id, n.curso_id, n.titulo, n.creado_en, n.actualizado_en FROM notas n JOIN cursos c ON c.id = n.curso_id';
const SELECT_RECURSO = 'SELECT r.id, r.curso_id, r.nombre, r.tipo, r.tamano, r.subido, r.creado_en FROM recursos r JOIN cursos c ON c.id = r.curso_id';

// Cada función lleva la base de una versión a la siguiente; la versión vive en PRAGMA user_version.
const MIGRACIONES = [
  (db) => {
    db.exec(`
      CREATE TABLE perfiles (
        id TEXT PRIMARY KEY,
        nombre TEXT NOT NULL UNIQUE COLLATE NOCASE,
        color TEXT NOT NULL,
        creado_en TEXT NOT NULL
      );
      CREATE TABLE pendientes (
        id TEXT PRIMARY KEY,
        texto TEXT NOT NULL,
        proyecto TEXT,
        estado TEXT NOT NULL CHECK (estado IN ('pendiente', 'haciendo', 'hecho')),
        perfil_id TEXT REFERENCES perfiles(id) ON DELETE SET NULL,
        posicion INTEGER NOT NULL,
        creado_en TEXT NOT NULL,
        actualizado_en TEXT NOT NULL
      );
      CREATE INDEX pendientes_posicion ON pendientes (posicion);
    `);
    const now = new Date().toISOString();
    const insert = db.prepare('INSERT INTO perfiles (id, nombre, color, creado_en) VALUES (?, ?, ?, ?)');
    PERFILES_INICIALES.forEach((nombre, i) => insert.run(randomUUID(), nombre, COLORES[i], now));
  },
  // Descripción (documento del editor en JSON) e imágenes pegadas o subidas en ella.
  (db) => {
    db.exec(`
      ALTER TABLE pendientes ADD COLUMN descripcion TEXT;
      ALTER TABLE pendientes ADD COLUMN resumen TEXT;
      ALTER TABLE pendientes ADD COLUMN num_imagenes INTEGER NOT NULL DEFAULT 0;
      CREATE TABLE imagenes (
        id TEXT PRIMARY KEY,
        pendiente_id TEXT NOT NULL REFERENCES pendientes(id) ON DELETE CASCADE,
        tipo TEXT NOT NULL,
        tamano INTEGER NOT NULL,
        creado_en TEXT NOT NULL
      );
      CREATE INDEX imagenes_pendiente ON imagenes (pendiente_id);
    `);
  },
  // Contraseña y correo (opcional) por perfil, organizaciones (privadas o compartidas) y proyectos dentro de ellas.
  // Los proyectos que eran texto libre pasan a ser proyectos sin organización.
  (db) => {
    db.exec(`
      ALTER TABLE perfiles ADD COLUMN password_hash TEXT;
      ALTER TABLE perfiles ADD COLUMN correo TEXT;
      CREATE UNIQUE INDEX perfiles_correo ON perfiles (lower(correo)) WHERE correo IS NOT NULL;
      CREATE TABLE organizaciones (
        id TEXT PRIMARY KEY,
        nombre TEXT NOT NULL COLLATE NOCASE,
        color TEXT NOT NULL,
        duenio_id TEXT REFERENCES perfiles(id) ON DELETE SET NULL,
        compartida INTEGER NOT NULL DEFAULT 1 CHECK (compartida IN (0, 1)),
        creado_en TEXT NOT NULL,
        CHECK (compartida = 1 OR duenio_id IS NOT NULL)
      );
      CREATE UNIQUE INDEX organizaciones_nombre ON organizaciones (COALESCE(duenio_id, ''), nombre);
      CREATE TABLE proyectos (
        id TEXT PRIMARY KEY,
        nombre TEXT NOT NULL COLLATE NOCASE,
        organizacion_id TEXT REFERENCES organizaciones(id) ON DELETE CASCADE,
        creado_en TEXT NOT NULL
      );
      CREATE UNIQUE INDEX proyectos_nombre ON proyectos (COALESCE(organizacion_id, ''), nombre);
      ALTER TABLE pendientes ADD COLUMN proyecto_id TEXT REFERENCES proyectos(id) ON DELETE SET NULL;
      CREATE INDEX pendientes_proyecto ON pendientes (proyecto_id);
    `);
    const insertar = db.prepare('INSERT INTO proyectos (id, nombre, organizacion_id, creado_en) VALUES (?, ?, NULL, ?)');
    const asignar = db.prepare('UPDATE pendientes SET proyecto_id = ? WHERE proyecto = ?');
    const usados = db.prepare('SELECT proyecto, MIN(creado_en) AS desde FROM pendientes WHERE proyecto IS NOT NULL GROUP BY proyecto').all();
    for (const { proyecto, desde } of usados) {
      const id = randomUUID();
      insertar.run(id, proyecto, desde);
      asignar.run(id, proyecto);
    }
    db.exec('ALTER TABLE pendientes DROP COLUMN proyecto');
  },
  // Historial de cambios, chat por pendiente, avisos para cada perfil y teléfono para avisar por WhatsApp.
  (db) => {
    db.exec(`
      ALTER TABLE perfiles ADD COLUMN telefono TEXT;
      ALTER TABLE pendientes ADD COLUMN creado_por TEXT REFERENCES perfiles(id) ON DELETE SET NULL;
      CREATE TABLE actividad (
        id TEXT PRIMARY KEY,
        pendiente_id TEXT REFERENCES pendientes(id) ON DELETE SET NULL,
        texto_pendiente TEXT NOT NULL,
        perfil_id TEXT REFERENCES perfiles(id) ON DELETE SET NULL,
        autor TEXT NOT NULL,
        tipo TEXT NOT NULL,
        datos TEXT,
        privado_de TEXT,
        creado_en TEXT NOT NULL
      );
      CREATE INDEX actividad_fecha ON actividad (creado_en);
      CREATE INDEX actividad_pendiente ON actividad (pendiente_id, creado_en);
      CREATE TABLE comentarios (
        id TEXT PRIMARY KEY,
        pendiente_id TEXT NOT NULL REFERENCES pendientes(id) ON DELETE CASCADE,
        perfil_id TEXT REFERENCES perfiles(id) ON DELETE SET NULL,
        autor TEXT NOT NULL,
        texto TEXT NOT NULL,
        creado_en TEXT NOT NULL
      );
      CREATE INDEX comentarios_pendiente ON comentarios (pendiente_id, creado_en);
      CREATE TABLE notificaciones (
        id TEXT PRIMARY KEY,
        perfil_id TEXT NOT NULL REFERENCES perfiles(id) ON DELETE CASCADE,
        actividad_id TEXT NOT NULL REFERENCES actividad(id) ON DELETE CASCADE,
        leida_en TEXT,
        creado_en TEXT NOT NULL
      );
      CREATE INDEX notificaciones_perfil ON notificaciones (perfil_id, creado_en);
      CREATE INDEX notificaciones_actividad ON notificaciones (actividad_id);
    `);
  },
  // Involucrados de cada organización: en las compartidas, todos los perfiles que ya había; en las privadas, su dueño.
  (db) => {
    db.exec(`
      CREATE TABLE organizacion_miembros (
        organizacion_id TEXT NOT NULL REFERENCES organizaciones(id) ON DELETE CASCADE,
        perfil_id TEXT NOT NULL REFERENCES perfiles(id) ON DELETE CASCADE,
        PRIMARY KEY (organizacion_id, perfil_id)
      );
      CREATE INDEX organizacion_miembros_perfil ON organizacion_miembros (perfil_id);
      INSERT INTO organizacion_miembros (organizacion_id, perfil_id)
        SELECT o.id, p.id FROM organizaciones o JOIN perfiles p ON o.compartida = 1 OR p.id = o.duenio_id;
    `);
  },
  // Archivos adjuntos (PDF y cualquier otro) en cada pendiente o en un mensaje de su chat. Vivían en DATA_DIR/archivos;
  // desde v10, en DATA_DIR/blobs/<sha256> (ver adoptarArchivosSueltos).
  // `borrador` marca lo subido para un mensaje que todavía no se envía.
  (db) => {
    db.exec(`
      CREATE TABLE archivos (
        id TEXT PRIMARY KEY,
        pendiente_id TEXT NOT NULL REFERENCES pendientes(id) ON DELETE CASCADE,
        comentario_id TEXT REFERENCES comentarios(id) ON DELETE CASCADE,
        borrador INTEGER NOT NULL DEFAULT 0,
        nombre TEXT NOT NULL,
        tipo TEXT NOT NULL,
        tamano INTEGER NOT NULL,
        perfil_id TEXT REFERENCES perfiles(id) ON DELETE SET NULL,
        autor TEXT NOT NULL,
        creado_en TEXT NOT NULL
      );
      CREATE INDEX archivos_pendiente ON archivos (pendiente_id, creado_en);
      CREATE INDEX archivos_comentario ON archivos (comentario_id);
    `);
  },
  // Responder a un mensaje del chat, como en WhatsApp. Sin clave foránea: si el original se borra,
  // la respuesta sigue apuntándolo y el tablero muestra "Mensaje borrado".
  (db) => {
    db.exec('ALTER TABLE comentarios ADD COLUMN respuesta_a TEXT');
  },
  // Cuándo se terminó cada pendiente (el tablero archiva los hechos viejos), su tipo (feat, fix…),
  // etiquetas de todo el equipo (el sprint, por ejemplo) y los ajustes del equipo, como la IA que crea pendientes. A lo que ya estaba
  // hecho se le pone la fecha en que pasó a Hecho según el historial, o la de su último cambio.
  (db) => {
    db.exec(`
      ALTER TABLE pendientes ADD COLUMN hecho_en TEXT;
      ALTER TABLE pendientes ADD COLUMN tipo TEXT;
      UPDATE pendientes SET hecho_en = COALESCE(
        (SELECT MAX(a.creado_en) FROM actividad a
          WHERE a.pendiente_id = pendientes.id AND a.tipo = 'estado' AND json_extract(a.datos, '$.a') = 'hecho'),
        actualizado_en)
      WHERE estado = 'hecho';
      CREATE TABLE ajustes (
        clave TEXT PRIMARY KEY,
        valor TEXT NOT NULL
      );
      CREATE TABLE etiquetas (
        id TEXT PRIMARY KEY,
        nombre TEXT NOT NULL UNIQUE COLLATE NOCASE,
        color TEXT NOT NULL,
        creado_en TEXT NOT NULL
      );
      CREATE TABLE pendiente_etiquetas (
        pendiente_id TEXT NOT NULL REFERENCES pendientes(id) ON DELETE CASCADE,
        etiqueta_id TEXT NOT NULL REFERENCES etiquetas(id) ON DELETE CASCADE,
        PRIMARY KEY (pendiente_id, etiqueta_id)
      );
      CREATE INDEX pendiente_etiquetas_etiqueta ON pendiente_etiquetas (etiqueta_id);
    `);
  },
  // Notas privadas: cursos de un perfil con sus notas (el documento del editor y su texto plano, para buscar) y sus
  // recursos (PDF y otros archivos, que se suben por partes: `subido` dice cuánto llegó). Las imágenes pegadas en una
  // nota son de su dueño y no de la nota, porque un bloque copiado a otra nota sigue usando el mismo archivo.
  (db) => {
    db.exec(`
      CREATE TABLE cursos (
        id TEXT PRIMARY KEY,
        perfil_id TEXT NOT NULL REFERENCES perfiles(id) ON DELETE CASCADE,
        nombre TEXT NOT NULL,
        icono TEXT NOT NULL,
        creado_en TEXT NOT NULL,
        actualizado_en TEXT NOT NULL
      );
      CREATE INDEX cursos_perfil ON cursos (perfil_id, creado_en);
      CREATE TABLE notas (
        id TEXT PRIMARY KEY,
        curso_id TEXT NOT NULL REFERENCES cursos(id) ON DELETE CASCADE,
        titulo TEXT NOT NULL DEFAULT '',
        contenido TEXT,
        texto TEXT NOT NULL DEFAULT '',
        creado_en TEXT NOT NULL,
        actualizado_en TEXT NOT NULL
      );
      CREATE INDEX notas_curso ON notas (curso_id, creado_en);
      CREATE TABLE recursos (
        id TEXT PRIMARY KEY,
        curso_id TEXT NOT NULL REFERENCES cursos(id) ON DELETE CASCADE,
        nombre TEXT NOT NULL,
        tipo TEXT NOT NULL,
        tamano INTEGER NOT NULL,
        subido INTEGER NOT NULL,
        creado_en TEXT NOT NULL
      );
      CREATE INDEX recursos_curso ON recursos (curso_id, creado_en);
      CREATE TABLE nota_imagenes (
        id TEXT PRIMARY KEY,
        perfil_id TEXT NOT NULL REFERENCES perfiles(id) ON DELETE CASCADE,
        nota_id TEXT,
        tipo TEXT NOT NULL,
        tamano INTEGER NOT NULL,
        creado_en TEXT NOT NULL
      );
      CREATE INDEX nota_imagenes_perfil ON nota_imagenes (perfil_id, nota_id);
    `);
  },
  // Cada archivo se guarda una sola vez por su contenido: cada fila dice cuál es el suyo (sha256 en hexadecimal). Lo
  // ya guardado (un archivo por fila) lo pasa openDb, que conoce la carpeta de datos.
  (db) => {
    db.exec(TABLAS_CON_BLOB.map((tabla) => `ALTER TABLE ${tabla} ADD COLUMN sha256 TEXT; CREATE INDEX ${tabla}_sha256 ON ${tabla} (sha256);`).join('\n'));
  },
  // Cuándo se mandó cada aviso por correo (null: todavía no), para no mandarlo dos veces.
  (db) => {
    db.exec('ALTER TABLE notificaciones ADD COLUMN correo_en TEXT');
  },
  // Aprobaciones: otros perfiles dan por buena la funcionalidad de un pendiente hecho. Se pierden si sale de Hecho (se
  // vuelve a trabajar), y quien queda a cargo no puede tener la suya.
  (db) => {
    db.exec(`
      CREATE TABLE aprobaciones (
        pendiente_id TEXT NOT NULL REFERENCES pendientes(id) ON DELETE CASCADE,
        perfil_id TEXT NOT NULL REFERENCES perfiles(id) ON DELETE CASCADE,
        creado_en TEXT NOT NULL,
        PRIMARY KEY (pendiente_id, perfil_id)
      );
      CREATE TRIGGER aprobaciones_al_salir_de_hecho AFTER UPDATE OF estado ON pendientes
        WHEN OLD.estado = 'hecho' AND NEW.estado <> 'hecho'
        BEGIN DELETE FROM aprobaciones WHERE pendiente_id = NEW.id; END;
      CREATE TRIGGER aprobaciones_del_responsable AFTER UPDATE OF perfil_id ON pendientes
        WHEN NEW.perfil_id IS NOT NULL
        BEGIN DELETE FROM aprobaciones WHERE pendiente_id = NEW.id AND perfil_id = NEW.perfil_id; END;
    `);
  },
  // Adjuntos grandes, subidos por partes: `subido` dice cuánto llegó mientras se sube; NULL, que ya está completo.
  // Mientras tanto viven en subidas/<id>.parcial, sin sha256, y no se listan ni se cuentan.
  (db) => {
    db.exec('ALTER TABLE archivos ADD COLUMN subido INTEGER');
  },
  // Rebotes: quien revisa un pendiente hecho y no lo aprueba lo devuelve a Haciendo con una nota de lo que falta. Queda
  // marcado (y primero en su columna) hasta que vuelve a Hecho. rebote_visto_en: cuándo lo abrió su responsable; hasta
  // entonces se le recuerda en cada correo de avisos. Si cambia de responsable, el nuevo todavía no lo vio.
  (db) => {
    db.exec(`
      ALTER TABLE pendientes ADD COLUMN rebotado_en TEXT;
      ALTER TABLE pendientes ADD COLUMN rebotado_por TEXT REFERENCES perfiles(id) ON DELETE SET NULL;
      ALTER TABLE pendientes ADD COLUMN rebote_nota TEXT;
      ALTER TABLE pendientes ADD COLUMN rebote_visto_en TEXT;
      CREATE TRIGGER rebote_al_volver_a_hecho AFTER UPDATE OF estado ON pendientes
        WHEN NEW.estado = 'hecho' AND NEW.rebotado_en IS NOT NULL
        BEGIN UPDATE pendientes SET rebotado_en = NULL, rebotado_por = NULL, rebote_nota = NULL, rebote_visto_en = NULL WHERE id = NEW.id; END;
      CREATE TRIGGER rebote_con_otro_responsable AFTER UPDATE OF perfil_id ON pendientes
        WHEN NEW.rebotado_en IS NOT NULL AND NEW.perfil_id IS NOT OLD.perfil_id
        BEGIN UPDATE pendientes SET rebote_visto_en = NULL WHERE id = NEW.id; END;
    `);
  },
  // Pedidos de revisión: alguien le pide a un compañero que revise un pendiente hecho. Le queda «sin leer» (abierto_en
  // null) hasta que abre el pendiente, y pendiente hasta que lo aprueba o lo rebota (entonces la fila se borra). Se
  // cierran todos si sale de Hecho, y el de quien queda a cargo. El pedido también es un mensaje del chat (revision = 1).
  (db) => {
    db.exec(`
      CREATE TABLE revisiones (
        pendiente_id TEXT NOT NULL REFERENCES pendientes(id) ON DELETE CASCADE,
        revisor_id TEXT NOT NULL REFERENCES perfiles(id) ON DELETE CASCADE,
        pedido_por TEXT REFERENCES perfiles(id) ON DELETE SET NULL,
        pedido_en TEXT NOT NULL,
        abierto_en TEXT,
        PRIMARY KEY (pendiente_id, revisor_id)
      );
      CREATE INDEX revisiones_revisor ON revisiones (revisor_id);
      CREATE TRIGGER revisiones_al_salir_de_hecho AFTER UPDATE OF estado ON pendientes
        WHEN OLD.estado = 'hecho' AND NEW.estado <> 'hecho'
        BEGIN DELETE FROM revisiones WHERE pendiente_id = NEW.id; END;
      CREATE TRIGGER revisiones_del_responsable AFTER UPDATE OF perfil_id ON pendientes
        WHEN NEW.perfil_id IS NOT NULL
        BEGIN DELETE FROM revisiones WHERE pendiente_id = NEW.id AND revisor_id = NEW.perfil_id; END;
      ALTER TABLE comentarios ADD COLUMN revision INTEGER NOT NULL DEFAULT 0;
    `);
  },
  // La última vez que cada perfil estuvo en línea (para «última conexión»).
  (db) => {
    db.exec('ALTER TABLE perfiles ADD COLUMN visto_en TEXT');
  },
  // La revisión se le puede pedir a cualquiera menos a uno mismo, también a su responsable: asignárselo ya no la cierra.
  (db) => {
    db.exec('DROP TRIGGER IF EXISTS revisiones_del_responsable');
  },
  // Cada pendiente lleva un número corto y único (#1, #2…) para nombrarlo. Los que ya estaban se numeran por fecha de
  // creación. El contador vive en ajustes, no en MAX(numero): el número de uno borrado no se vuelve a usar.
  (db) => {
    db.exec(`
      ALTER TABLE pendientes ADD COLUMN numero INTEGER;
      WITH n AS (SELECT id, ROW_NUMBER() OVER (ORDER BY creado_en, rowid) AS n FROM pendientes)
      UPDATE pendientes SET numero = (SELECT n FROM n WHERE n.id = pendientes.id);
      CREATE UNIQUE INDEX pendientes_numero ON pendientes (numero);
      INSERT INTO ajustes (clave, valor) VALUES ('ultimo_numero', (SELECT COALESCE(MAX(numero), 0) FROM pendientes));
      CREATE TRIGGER numero_al_crear AFTER INSERT ON pendientes WHEN NEW.numero IS NULL
        BEGIN
          UPDATE ajustes SET valor = CAST(valor AS INTEGER) + 1 WHERE clave = 'ultimo_numero';
          UPDATE pendientes SET numero = (SELECT CAST(valor AS INTEGER) FROM ajustes WHERE clave = 'ultimo_numero') WHERE id = NEW.id;
        END;
    `);
  },
  // Aprobar un pendiente también deja un mensaje en su chat (aprobacion = 1); quitar la aprobación lo borra, y borrarlo la quita.
  (db) => {
    db.exec('ALTER TABLE comentarios ADD COLUMN aprobacion INTEGER NOT NULL DEFAULT 0');
  },
  // Revisores de un pendiente: se eligen al crearlo o en su detalle y, cada vez que llega a Hecho, se les pide revisarlo.
  (db) => {
    db.exec(`
      CREATE TABLE pendiente_revisores (
        pendiente_id TEXT NOT NULL REFERENCES pendientes(id) ON DELETE CASCADE,
        perfil_id TEXT NOT NULL REFERENCES perfiles(id) ON DELETE CASCADE,
        PRIMARY KEY (pendiente_id, perfil_id)
      );
      CREATE INDEX pendiente_revisores_perfil ON pendiente_revisores (perfil_id);
    `);
  },
  // Las apps conectadas por OAuth al servidor MCP (ChatGPT, Claude…) y sus tokens (solo su hash).
  (db) => {
    db.exec(`
      CREATE TABLE oauth_clientes (
        id TEXT PRIMARY KEY,
        nombre TEXT,
        redirect_uris TEXT NOT NULL,
        creado_en TEXT NOT NULL
      );
      CREATE TABLE oauth_tokens (
        hash TEXT PRIMARY KEY,
        tipo TEXT NOT NULL CHECK (tipo IN ('acceso', 'renovacion')),
        cliente_id TEXT NOT NULL REFERENCES oauth_clientes(id) ON DELETE CASCADE,
        perfil_id TEXT NOT NULL REFERENCES perfiles(id) ON DELETE CASCADE,
        vence_en TEXT NOT NULL,
        creado_en TEXT NOT NULL
      );
      CREATE INDEX oauth_tokens_perfil ON oauth_tokens (perfil_id);
      CREATE INDEX oauth_tokens_cliente ON oauth_tokens (cliente_id);
    `);
  },
  // Cuentas de agente (una IA) y el permiso que cada persona le da a un agente para actuar por ella. `via` es el nombre
  // del agente que hizo algo en nombre del autor (null: lo hizo el autor mismo).
  (db) => {
    db.exec(`
      ALTER TABLE perfiles ADD COLUMN tipo TEXT NOT NULL DEFAULT 'persona' CHECK (tipo IN ('persona', 'agente'));
      ALTER TABLE actividad ADD COLUMN via TEXT;
      ALTER TABLE comentarios ADD COLUMN via TEXT;
      CREATE TABLE delegaciones (
        perfil_id TEXT NOT NULL REFERENCES perfiles(id) ON DELETE CASCADE,
        agente_id TEXT NOT NULL REFERENCES perfiles(id) ON DELETE CASCADE,
        ver_avisos INTEGER NOT NULL,
        publicar INTEGER NOT NULL,
        creado_en TEXT NOT NULL,
        PRIMARY KEY (perfil_id, agente_id)
      );
      CREATE INDEX delegaciones_agente ON delegaciones (agente_id);
    `);
  },
  // Observaciones: lo que alguien pide en el chat después de que el pendiente pasó a Hecho, según la IA que lee el hilo.
  // estado: abierta (falta hacerla), resuelta (el chat muestra que se hizo; la IA la puede reabrir), derivada (ya hay un
  // pendiente para ella: derivado_id) o descartada (alguien dijo que no hace falta). mensajes: ids de los mensajes donde se
  // pidió, en orden; resuelta_con: el que muestra que se resolvió. perfil_id: quién debería hacerla, según la IA.
  // observado_hasta: el último mensaje que ya leyó la IA.
  (db) => {
    db.exec(`
      CREATE TABLE observaciones (
        id TEXT PRIMARY KEY,
        pendiente_id TEXT NOT NULL REFERENCES pendientes(id) ON DELETE CASCADE,
        titulo TEXT NOT NULL,
        detalle TEXT,
        perfil_id TEXT REFERENCES perfiles(id) ON DELETE SET NULL,
        mensajes TEXT NOT NULL DEFAULT '[]',
        estado TEXT NOT NULL CHECK (estado IN ('abierta', 'resuelta', 'derivada', 'descartada')),
        motivo TEXT,
        resuelta_con TEXT,
        derivado_id TEXT REFERENCES pendientes(id) ON DELETE SET NULL,
        decidido_por TEXT REFERENCES perfiles(id) ON DELETE SET NULL,
        decidido_en TEXT,
        creado_en TEXT NOT NULL,
        actualizado_en TEXT NOT NULL
      );
      CREATE INDEX observaciones_pendiente ON observaciones (pendiente_id, creado_en);
      CREATE INDEX observaciones_abiertas ON observaciones (estado, creado_en);
      ALTER TABLE pendientes ADD COLUMN observado_hasta TEXT;
    `);
  },
  // Pasar un pendiente a otra persona también deja un mensaje en su chat (traspaso = 1), con la nota de lo que le toca.
  (db) => {
    db.exec('ALTER TABLE comentarios ADD COLUMN traspaso INTEGER NOT NULL DEFAULT 0');
  },
  // La memoria del equipo: un documento de notas que todos deben tener en cuenta (quién sabe más de qué, cómo se trabaja…).
  // Lo escriben personas e IAs y lo leen la IA del tablero y los agentes del MCP. Cada vez que se guarda queda una versión
  // (la última es la actual), por si alguien o una IA borra lo que no debía.
  (db) => {
    db.exec(`
      CREATE TABLE memoria (
        version INTEGER PRIMARY KEY AUTOINCREMENT,
        texto TEXT NOT NULL,
        perfil_id TEXT REFERENCES perfiles(id) ON DELETE SET NULL,
        autor TEXT NOT NULL,
        via TEXT,
        creado_en TEXT NOT NULL
      );
    `);
  },
  // Áreas del equipo (Desarrollo, RRHH, Marketing, Operaciones…): cada persona está en una o varias y cada pendiente es de
  // una. Todos ven todo; el área sirve para que cada uno vea primero lo suyo. `usa_tipos`: si sus pendientes llevan el tipo
  // de los commits (feat, fix…), que es cosa de Desarrollo. Si ya había pendientes, eran de Desarrollo, con todas las personas.
  // Anuncios: avisos para todo el equipo o para un área, que cualquiera publica; se sabe quién los leyó.
  (db) => {
    db.exec(`
      CREATE TABLE areas (
        id TEXT PRIMARY KEY,
        nombre TEXT NOT NULL UNIQUE COLLATE NOCASE,
        color TEXT NOT NULL,
        usa_tipos INTEGER NOT NULL DEFAULT 0 CHECK (usa_tipos IN (0, 1)),
        creado_en TEXT NOT NULL
      );
      CREATE TABLE area_miembros (
        area_id TEXT NOT NULL REFERENCES areas(id) ON DELETE CASCADE,
        perfil_id TEXT NOT NULL REFERENCES perfiles(id) ON DELETE CASCADE,
        PRIMARY KEY (area_id, perfil_id)
      );
      CREATE INDEX area_miembros_perfil ON area_miembros (perfil_id);
      ALTER TABLE pendientes ADD COLUMN area_id TEXT REFERENCES areas(id) ON DELETE SET NULL;
      CREATE INDEX pendientes_area ON pendientes (area_id);
      CREATE TABLE anuncios (
        id TEXT PRIMARY KEY,
        texto TEXT NOT NULL,
        area_id TEXT REFERENCES areas(id) ON DELETE CASCADE,
        perfil_id TEXT REFERENCES perfiles(id) ON DELETE SET NULL,
        autor TEXT NOT NULL,
        via TEXT,
        fijado INTEGER NOT NULL DEFAULT 0 CHECK (fijado IN (0, 1)),
        creado_en TEXT NOT NULL,
        editado_en TEXT
      );
      CREATE INDEX anuncios_fecha ON anuncios (creado_en);
      CREATE TABLE anuncio_lecturas (
        anuncio_id TEXT NOT NULL REFERENCES anuncios(id) ON DELETE CASCADE,
        perfil_id TEXT NOT NULL REFERENCES perfiles(id) ON DELETE CASCADE,
        leido_en TEXT NOT NULL,
        PRIMARY KEY (anuncio_id, perfil_id)
      );
    `);
    if (db.prepare('SELECT 1 FROM pendientes LIMIT 1').get()) {
      const id = randomUUID();
      db.prepare("INSERT INTO areas (id, nombre, color, usa_tipos, creado_en) VALUES (?, 'Desarrollo', '#2563EB', 1, ?)").run(id, new Date().toISOString());
      db.prepare("INSERT INTO area_miembros (area_id, perfil_id) SELECT ?, id FROM perfiles WHERE tipo = 'persona'").run(id);
      db.prepare('UPDATE pendientes SET area_id = ?').run(id);
    }
  },
  // Checklists diarios: cada uno crea, los días que le toca (en la hora del equipo), un pendiente con sus casillas para
  // su responsable. `fecha` es el día de ese pendiente; si termina el día con casillas sin marcar, queda incumplido.
  // Las casillas (con quién marcó cada una y cuándo) pueden estar en cualquier pendiente.
  (db) => {
    db.exec(`
      CREATE TABLE checklists (
        id TEXT PRIMARY KEY,
        titulo TEXT NOT NULL,
        casillas TEXT NOT NULL,
        perfil_id TEXT REFERENCES perfiles(id) ON DELETE SET NULL,
        area_id TEXT REFERENCES areas(id) ON DELETE SET NULL,
        proyecto_id TEXT REFERENCES proyectos(id) ON DELETE SET NULL,
        revisores TEXT NOT NULL DEFAULT '[]',
        dias TEXT NOT NULL,
        activo INTEGER NOT NULL DEFAULT 1 CHECK (activo IN (0, 1)),
        creado_por TEXT REFERENCES perfiles(id) ON DELETE SET NULL,
        creado_en TEXT NOT NULL,
        actualizado_en TEXT NOT NULL
      );
      ALTER TABLE pendientes ADD COLUMN checklist_id TEXT REFERENCES checklists(id) ON DELETE SET NULL;
      ALTER TABLE pendientes ADD COLUMN fecha TEXT;
      ALTER TABLE pendientes ADD COLUMN incumplido_en TEXT;
      CREATE UNIQUE INDEX pendientes_checklist_fecha ON pendientes (checklist_id, fecha);
      CREATE TABLE casillas (
        id TEXT PRIMARY KEY,
        pendiente_id TEXT NOT NULL REFERENCES pendientes(id) ON DELETE CASCADE,
        texto TEXT NOT NULL,
        orden INTEGER NOT NULL,
        hecho_en TEXT,
        hecho_por TEXT,
        hecho_por_id TEXT REFERENCES perfiles(id) ON DELETE SET NULL
      );
      CREATE INDEX casillas_pendiente ON casillas (pendiente_id, orden);
    `);
  },
  // Un anuncio puede ir a varias áreas: \`areas\` (JSON) las lista; area_id queda solo si es una (y se va con ella).
  // Un mensaje suelto puede llevar a quiénes avisó la IA (avisos_ia).
  // Urgentes: desde cuándo (y quién lo marcó) y cuándo se le avisó por última vez a su responsable. Recordatorios: a qué
  // hora sonar (una vez) y cuándo sonó. Un checklist puede tener la hora a la que suena su pendiente de cada día.
  (db) => {
    db.exec(`
      ALTER TABLE pendientes ADD COLUMN urgente_en TEXT;
      ALTER TABLE pendientes ADD COLUMN urgente_por TEXT;
      ALTER TABLE pendientes ADD COLUMN urgente_avisado_en TEXT;
      ALTER TABLE pendientes ADD COLUMN recordar_en TEXT;
      ALTER TABLE pendientes ADD COLUMN recordado_en TEXT;
      ALTER TABLE checklists ADD COLUMN hora TEXT;
      ALTER TABLE anuncios ADD COLUMN areas TEXT;
      ALTER TABLE comentarios ADD COLUMN avisos_ia TEXT;
      CREATE INDEX pendientes_urgentes ON pendientes (urgente_en) WHERE urgente_en IS NOT NULL;
      CREATE INDEX pendientes_por_recordar ON pendientes (recordar_en) WHERE recordar_en IS NOT NULL AND recordado_en IS NULL;
    `);
  },
  // Organizaciones compartidas «solo involucrados»: las ven sus involucrados (y su dueño), no todo el equipo.
  (db) => {
    db.exec('ALTER TABLE organizaciones ADD COLUMN solo_involucrados INTEGER NOT NULL DEFAULT 0 CHECK (solo_involucrados IN (0, 1))');
  },
  // Los tipos de cada área. Las que usaban tipos se quedan con los de siempre (Desarrollo); las que se llaman como una
  // plantilla (Marketing, Operaciones, RRHH), con los de ella.
  (db) => {
    db.exec(`
      CREATE TABLE tipos_de_area (
        id TEXT PRIMARY KEY,
        area_id TEXT NOT NULL REFERENCES areas(id) ON DELETE CASCADE,
        clave TEXT NOT NULL,
        descripcion TEXT,
        color TEXT NOT NULL,
        posicion INTEGER NOT NULL,
        creado_en TEXT NOT NULL,
        UNIQUE (area_id, clave)
      );
    `);
    const ahora = new Date().toISOString();
    const insertar = db.prepare('INSERT INTO tipos_de_area (id, area_id, clave, descripcion, color, posicion, creado_en) VALUES (?, ?, ?, ?, ?, ?, ?)');
    for (const { id, nombre, usa_tipos: usaTipos } of db.prepare('SELECT id, nombre, usa_tipos FROM areas').all()) {
      const plantilla = usaTipos ? PLANTILLAS_DE_TIPOS[0] : PLANTILLAS_DE_TIPOS.find((p) => sinTildes(p.nombre) === sinTildes(nombre));
      plantilla?.tipos.forEach((tipo, i) => insertar.run(randomUUID(), id, tipo.clave, tipo.descripcion, tipo.color, i, ahora));
    }
  },
  // El mensaje de la IA de /recomendar guarda quién la pidió y las acciones que propone.
  (db) => {
    db.exec('ALTER TABLE comentarios ADD COLUMN recomendacion TEXT');
  },
  // Un pendiente puede ser parte de otro (un solo nivel): el padre muestra el avance de sus partes.
  (db) => {
    db.exec(`
      ALTER TABLE pendientes ADD COLUMN padre_id TEXT REFERENCES pendientes(id) ON DELETE SET NULL;
      CREATE INDEX pendientes_padre ON pendientes (padre_id);
    `);
  },
  // Buzón: conversaciones entre personas (de a dos o en grupo) y sugerencias para un área o para algunas personas. Una
  // sugerencia puede ser anónima: en el tablero nadie ve quién la dejó y sus mensajes salen como «Anónimo» (se guarda
  // quién fue solo para que pueda seguir la conversación). Cada miembro lleva hasta cuándo leyó, si la silenció y si la
  // archivó (vuelve con el próximo mensaje). Un mensaje respondido que se borra se sigue nombrando («mensaje borrado»). `clave`: la de una conversación de a dos, para no tener dos con la misma
  // persona. Los mensajes «aviso» los pone el tablero (alguien entró o salió del grupo, se creó un pendiente…).
  // Los adjuntos de un mensaje (mensaje_archivos) se suben antes de enviarlo: hasta entonces son borradores (sin
  // mensaje_id) que solo ve quien los subió; `subido` lleva lo recibido de uno que llega por partes.
  (db) => {
    db.exec(`
      CREATE TABLE conversaciones (
        id TEXT PRIMARY KEY,
        tipo TEXT NOT NULL CHECK (tipo IN ('directa', 'grupo', 'sugerencia')),
        titulo TEXT,
        clave TEXT UNIQUE,
        creado_por TEXT REFERENCES perfiles(id) ON DELETE SET NULL,
        anonima INTEGER NOT NULL DEFAULT 0 CHECK (anonima IN (0, 1)),
        area_id TEXT REFERENCES areas(id) ON DELETE SET NULL,
        estado TEXT CHECK (estado IN ('abierta', 'respondida', 'cerrada')),
        pendiente_id TEXT REFERENCES pendientes(id) ON DELETE SET NULL,
        creado_en TEXT NOT NULL,
        ultimo_en TEXT NOT NULL
      );
      CREATE TABLE conversacion_miembros (
        conversacion_id TEXT NOT NULL REFERENCES conversaciones(id) ON DELETE CASCADE,
        perfil_id TEXT NOT NULL REFERENCES perfiles(id) ON DELETE CASCADE,
        leido_en TEXT,
        silenciada INTEGER NOT NULL DEFAULT 0 CHECK (silenciada IN (0, 1)),
        archivada INTEGER NOT NULL DEFAULT 0 CHECK (archivada IN (0, 1)),
        PRIMARY KEY (conversacion_id, perfil_id)
      );
      CREATE INDEX conversacion_miembros_perfil ON conversacion_miembros (perfil_id);
      CREATE TABLE mensajes (
        id TEXT PRIMARY KEY,
        conversacion_id TEXT NOT NULL REFERENCES conversaciones(id) ON DELETE CASCADE,
        tipo TEXT NOT NULL DEFAULT 'mensaje' CHECK (tipo IN ('mensaje', 'aviso')),
        perfil_id TEXT REFERENCES perfiles(id) ON DELETE SET NULL,
        autor TEXT NOT NULL,
        via TEXT,
        texto TEXT NOT NULL,
        respuesta_a TEXT,
        creado_en TEXT NOT NULL
      );
      CREATE INDEX mensajes_conversacion ON mensajes (conversacion_id, creado_en);
      CREATE TABLE mensaje_archivos (
        id TEXT PRIMARY KEY,
        conversacion_id TEXT NOT NULL REFERENCES conversaciones(id) ON DELETE CASCADE,
        mensaje_id TEXT REFERENCES mensajes(id) ON DELETE CASCADE,
        orden INTEGER NOT NULL DEFAULT 0,
        nombre TEXT NOT NULL,
        tipo TEXT NOT NULL,
        tamano INTEGER NOT NULL,
        subido INTEGER,
        perfil_id TEXT REFERENCES perfiles(id) ON DELETE SET NULL,
        creado_en TEXT NOT NULL,
        sha256 TEXT
      );
      CREATE INDEX mensaje_archivos_mensaje ON mensaje_archivos (mensaje_id, orden);
      CREATE INDEX mensaje_archivos_sha256 ON mensaje_archivos (sha256);
    `);
  },
  // Un pendiente puede esperar a otros (en espera hasta que estén todos hechos; avisa, no impide empezarlo) y tener una
  // fecha límite (un día, AAAA-MM-DD).
  (db) => {
    db.exec(`
      CREATE TABLE esperas (
        pendiente_id TEXT NOT NULL REFERENCES pendientes(id) ON DELETE CASCADE,
        espera_a_id TEXT NOT NULL REFERENCES pendientes(id) ON DELETE CASCADE,
        PRIMARY KEY (pendiente_id, espera_a_id),
        CHECK (pendiente_id <> espera_a_id)
      );
      CREATE INDEX esperas_a ON esperas (espera_a_id);
      ALTER TABLE pendientes ADD COLUMN fecha_limite TEXT;
    `);
  },
  // El lugar de una parte entre las de su padre (null: todavía no se acomodó; va al final).
  (db) => {
    db.exec('ALTER TABLE pendientes ADD COLUMN orden_parte INTEGER');
  },
  // Reacciones a los mensajes del buzón: una por persona en cada mensaje.
  (db) => {
    db.exec(`
      CREATE TABLE mensaje_reacciones (
        mensaje_id TEXT NOT NULL REFERENCES mensajes(id) ON DELETE CASCADE,
        perfil_id TEXT NOT NULL REFERENCES perfiles(id) ON DELETE CASCADE,
        emoji TEXT NOT NULL,
        creado_en TEXT NOT NULL,
        PRIMARY KEY (mensaje_id, perfil_id)
      );
    `);
  },
  // Sugerencias para toda una organización o sobre un proyecto (les llega a las personas de su organización).
  (db) => {
    db.exec(`
      ALTER TABLE conversaciones ADD COLUMN organizacion_id TEXT REFERENCES organizaciones(id) ON DELETE SET NULL;
      ALTER TABLE conversaciones ADD COLUMN proyecto_id TEXT REFERENCES proyectos(id) ON DELETE SET NULL;
    `);
  },
  // Los mensajes de la IA en el buzón guardan quién la llamó y qué hizo en el tablero.
  (db) => db.exec('ALTER TABLE mensajes ADD COLUMN ia TEXT'),
  // La memoria de la IA del buzón: notas cortas de lo que aprende, cada una de la conversación donde lo aprendió. La ven
  // (y la IA la usa con) quienes están en esa conversación: la del chat a solas con ella es privada.
  (db) => {
    db.exec(`
      CREATE TABLE memoria_ia (
        id TEXT PRIMARY KEY,
        conversacion_id TEXT NOT NULL REFERENCES conversaciones(id) ON DELETE CASCADE,
        texto TEXT NOT NULL,
        creado_en TEXT NOT NULL,
        actualizado_en TEXT NOT NULL
      );
      CREATE INDEX memoria_ia_conversacion ON memoria_ia (conversacion_id);
    `);
  },
  // Cada organización tiene un proyecto fijo, «Sin proyecto»: lo que es de la empresa pero de ningún proyecto en particular.
  // No se renombra, no se mueve ni se borra. Si ya había uno con ese nombre, es ese.
  (db) => {
    db.exec(`
      ALTER TABLE proyectos ADD COLUMN sin_proyecto INTEGER NOT NULL DEFAULT 0 CHECK (sin_proyecto IN (0, 1));
      UPDATE proyectos SET sin_proyecto = 1, nombre = '${SIN_PROYECTO}' WHERE organizacion_id IS NOT NULL AND nombre = '${SIN_PROYECTO}';
      CREATE UNIQUE INDEX proyectos_sin_proyecto ON proyectos (organizacion_id) WHERE sin_proyecto = 1;
    `);
    const faltan = db.prepare('SELECT id FROM organizaciones WHERE id NOT IN (SELECT organizacion_id FROM proyectos WHERE sin_proyecto = 1)').all();
    for (const { id } of faltan) crearSinProyecto(db, id);
  },
  // Una sola vez: cierra la sesión de todas las apps conectadas por MCP, para que vuelvan a entrar y carguen las herramientas
  // nuevas. Su registro se renueva: sin sesión, el de más de una semana se borraría y habría que agregar la app otra vez.
  (db) => {
    db.prepare('UPDATE oauth_clientes SET creado_en = ? WHERE id IN (SELECT cliente_id FROM oauth_tokens)').run(new Date().toISOString());
    db.exec('DELETE FROM oauth_tokens');
  },
  // Qué versión de las herramientas del MCP cargó cada app de cada persona (novedades-mcp.mjs). `app` es el id de su
  // registro OAuth o, si entra con usuario y contraseña, el nombre con el que se presenta.
  (db) => {
    db.exec(`
      CREATE TABLE IF NOT EXISTS mcp_apps (
        perfil_id TEXT NOT NULL REFERENCES perfiles(id) ON DELETE CASCADE,
        app TEXT NOT NULL,
        version INTEGER NOT NULL,
        avisado_en TEXT,
        PRIMARY KEY (perfil_id, app)
      );
    `);
  },
];

function json(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(payload),
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  res.end(payload);
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left));
  const b = Buffer.from(String(right));
  return a.length === b.length && timingSafeEqual(a, b);
}

function httpError(status, message) {
  return Object.assign(new Error(message), { statusCode: status });
}

// La respuesta para un error: su código (y lo que dijo el proveedor de IA, si viene); lo inesperado no se detalla.
function comoError(error) {
  const status = error.statusCode || (error instanceof SyntaxError ? 400 : 500);
  if (status === 500) console.error(error);
  return { status, cuerpo: { error: status === 500 ? 'internal_error' : error.message, ...(error.detalle && { detalle: error.detalle }) } };
}

async function readBody(req, limit) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw httpError(413, 'body_too_large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

async function readJson(req, maximo = MAX_BODY_BYTES) {
  const input = JSON.parse((await readBody(req, maximo)).toString('utf8') || '{}');
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw httpError(400, 'invalid_json');
  return input;
}

function leerBasic(req) {
  const header = req.headers.authorization || '';
  if (!header.startsWith('Basic ')) return null;
  const decoded = Buffer.from(header.slice(6), 'base64').toString('utf8');
  const separator = decoded.indexOf(':');
  if (separator < 0) return null;
  return { usuario: decoded.slice(0, separator), contrasena: decoded.slice(separator + 1), huella: createHash('sha256').update(header).digest('hex') };
}

const scryptAsync = promisify(scrypt);

export async function hashearContrasena(contrasena) {
  const sal = randomBytes(16);
  const hash = await scryptAsync(contrasena, sal, 64);
  return `scrypt$${sal.toString('hex')}$${hash.toString('hex')}`;
}

async function verificarContrasena(contrasena, guardada) {
  const [tipo, salHex, hashHex] = guardada.split('$');
  if (tipo !== 'scrypt' || !salHex || !hashHex) return false;
  const hash = await scryptAsync(contrasena, Buffer.from(salHex, 'hex'), 64);
  return timingSafeEqual(hash, Buffer.from(hashHex, 'hex'));
}

// Se mira el contenido, no el Content-Type: solo formatos de imagen que el navegador no ejecuta (nada de SVG).
export function tipoDeImagen(buffer) {
  const ascii = (inicio, fin) => buffer.subarray(inicio, fin).toString('latin1');
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (['GIF87a', 'GIF89a'].includes(ascii(0, 6))) return 'image/gif';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  return null;
}

// Al pegar lo copiado de otra página, sus imágenes pasan a ser del pendiente (o de la nota). El navegador no puede leer
// una imagen de otro sitio (CORS), así que la pide el servidor: solo de internet, nunca de la propia máquina ni de las
// redes internas (la del servidor, Tailscale…). Se mira la dirección a la que de verdad se conecta, también en cada
// redirección, y solo se devuelve si el contenido es una imagen.
const REDES_INTERNAS = new BlockList();
for (const [red, bits] of [['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16],
  ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['224.0.0.0', 3]]) {
  REDES_INTERNAS.addSubnet(red, bits, 'ipv4');
}
// :: y ::1, las IPv4 escritas como IPv6 (y por NAT64), las privadas, las de enlace local y multicast.
for (const [red, bits] of [['::', 127], ['::ffff:0:0', 96], ['64:ff9b::', 96], ['fc00::', 7], ['fe80::', 10], ['ff00::', 8]]) {
  REDES_INTERNAS.addSubnet(red, bits, 'ipv6');
}
const esInterna = (direccion) => REDES_INTERNAS.check(direccion, isIP(direccion) === 6 ? 'ipv6' : 'ipv4');

// Como dns.lookup, pero falla si el nombre lleva a alguna dirección interna.
function buscarSoloPublicas(nombre, opciones, listo) {
  lookup(nombre, { ...opciones, all: true }, (error, direcciones) => {
    if (error) return listo(error);
    if (direcciones.length === 0 || direcciones.some(({ address }) => esInterna(address))) return listo(httpError(422, 'imagen_externa_invalida'));
    return opciones.all ? listo(null, direcciones) : listo(null, direcciones[0].address, direcciones[0].family);
  });
}

// Con `cualquiera`, trae cualquier archivo (para adjuntarlo), no solo imágenes, y hasta `maximo` bytes.
function pedirImagenExterna(direccion, vence, redesInternas, { cualquiera = false, maximo = MAX_IMAGEN_EXTERNA_BYTES } = {}) {
  return new Promise((resolve, reject) => {
    let url;
    try {
      url = new URL(direccion);
    } catch {
      return reject(httpError(422, 'imagen_externa_invalida'));
    }
    const host = url.hostname.replace(/^\[|\]$/g, '');
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || (!redesInternas && isIP(host) && esInterna(host))) {
      return reject(httpError(422, 'imagen_externa_invalida'));
    }
    const fallar = (error) => {
      clearTimeout(reloj);
      reject(error.statusCode ? error : httpError(422, 'imagen_externa_no_disponible'));
    };
    const pedido = (url.protocol === 'https:' ? https : http).get(url, {
      agent: false,
      lookup: redesInternas ? undefined : buscarSoloPublicas,
      headers: { Accept: cualquiera ? '*/*' : 'image/png,image/jpeg,image/gif,image/webp;q=0.9,*/*;q=0.1', 'User-Agent': 'Mozilla/5.0 (Pendientes)' },
    }, (res) => {
      res.on('error', fallar);
      if ([301, 302, 303, 307, 308].includes(res.statusCode) && res.headers.location) {
        res.resume();
        clearTimeout(reloj);
        return resolve({ redireccion: new URL(res.headers.location, url).href });
      }
      if (res.statusCode !== 200) {
        res.resume();
        // Qué respondió y quién (sin la dirección entera: puede llevar una firma), para contárselo al MCP y al log.
        return fallar(Object.assign(httpError(422, 'imagen_externa_no_disponible'), { respuesta: res.statusCode, servidor: url.hostname, bloqueo: res.headers['cf-mitigated'] ?? null }));
      }
      const partes = [];
      let tamano = 0;
      res.on('data', (parte) => {
        tamano += parte.length;
        if (tamano > maximo) pedido.destroy(httpError(413, cualquiera ? 'archivo_muy_grande' : 'imagen_muy_grande'));
        else partes.push(parte);
      });
      res.on('end', () => {
        clearTimeout(reloj);
        const contenido = Buffer.concat(partes);
        if (cualquiera) {
          if (contenido.length === 0) return reject(httpError(422, 'archivo_vacio'));
          return resolve({ tipo: tipoDeArchivo(contenido), contenido, nombre: nombreDeDescarga(res.headers['content-disposition'], url) });
        }
        const tipo = tipoDeImagen(contenido);
        if (tipo) resolve({ tipo, contenido });
        else reject(httpError(415, 'imagen_invalida'));
      });
    });
    const reloj = setTimeout(() => pedido.destroy(httpError(504, 'imagen_externa_tardo')), Math.max(0, vence - Date.now()));
    pedido.on('error', fallar);
  });
}

// El nombre de un archivo descargado: el que dice el servidor (Content-Disposition) o el final de la dirección.
function nombreDeDescarga(disposicion, url) {
  const dicho = String(disposicion ?? '').match(/filename\*=UTF-8''([^;]+)/i)?.[1] ?? String(disposicion ?? '').match(/filename="?([^";]+)"?/i)?.[1];
  const final = url.pathname.split('/').filter(Boolean).pop();
  for (const candidato of [dicho, final]) {
    if (!candidato) continue;
    try {
      return nombreDeArchivo(candidato);
    } catch {
      // Mal codificado: se prueba el siguiente.
    }
  }
  return 'archivo';
}

// `redesInternas`: solo para las pruebas, que sirven las imágenes desde la propia máquina.
export async function traerImagenExterna(direccion, { redesInternas = false, cualquiera = false, maximo, tiempoMs = TIEMPO_IMAGEN_EXTERNA_MS } = {}) {
  const vence = Date.now() + tiempoMs;
  let url = direccion;
  for (let salto = 0; salto <= MAX_REDIRECCIONES_IMAGEN; salto++) {
    const respuesta = await pedirImagenExterna(url, vence, redesInternas, { cualquiera, maximo });
    if (!respuesta.redireccion) return respuesta;
    url = respuesta.redireccion;
  }
  throw httpError(422, 'imagen_externa_no_disponible');
}

// Lo que el navegador puede mostrar o reproducir: imágenes, PDF, videos y audios (se mira el contenido, como en las
// imágenes). Cualquier otra cosa se guarda tal cual y solo se descarga.
export function tipoDeArchivo(buffer) {
  if (tipoDeImagen(buffer)) return tipoDeImagen(buffer);
  const ascii = (inicio, fin) => buffer.subarray(inicio, fin).toString('latin1');
  if (ascii(0, 5) === '%PDF-') return 'application/pdf';
  // MP4, MOV y M4A empiezan con una caja "ftyp" que dice la marca.
  if (ascii(4, 8) === 'ftyp') {
    const marca = ascii(8, 12);
    if (marca === 'qt  ') return 'video/quicktime';
    if (marca === 'M4A ' || marca === 'M4B ') return 'audio/mp4';
    return 'video/mp4';
  }
  if (buffer.length >= 4 && buffer.readUInt32BE(0) === 0x1a45dfa3 && ascii(0, 64).includes('webm')) return 'video/webm';
  if (ascii(0, 4) === 'OggS') return 'audio/ogg';
  if (ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WAVE') return 'audio/wav';
  if (ascii(0, 3) === 'ID3' || (buffer.length >= 2 && buffer[0] === 0xff && (buffer[1] & 0xe6) === 0xe2)) return 'audio/mpeg';
  return 'application/octet-stream';
}

// Manda un archivo guardado en el disco. Si el navegador pide un rango (un <video> al empezar o al adelantar), solo
// ese pedazo. Nada se ejecuta como página de este sitio; lo que no se muestra se descarga.
function enviarGuardado(req, res, { ruta, tamano, tipo, nombre, descargar = false }) {
  const enLinea = !descargar && tipo !== 'application/octet-stream';
  const cabeceras = {
    'Content-Type': tipo,
    'Accept-Ranges': 'bytes',
    'Cache-Control': 'private, max-age=31536000, immutable',
    'Content-Disposition': `${enLinea ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(nombre)}`,
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
  };
  let inicio = 0;
  let fin = tamano - 1;
  const rango = /^bytes=(\d*)-(\d*)$/.exec(String(req.headers.range ?? '').trim());
  if (rango && (rango[1] || rango[2])) {
    if (rango[1]) {
      inicio = Number(rango[1]);
      if (rango[2]) fin = Math.min(Number(rango[2]), tamano - 1);
    } else {
      inicio = Math.max(tamano - Number(rango[2]), 0);
    }
    if (inicio > fin) {
      res.writeHead(416, { 'Content-Range': `bytes */${tamano}` });
      return res.end();
    }
    cabeceras['Content-Range'] = `bytes ${inicio}-${fin}/${tamano}`;
  }
  cabeceras['Content-Length'] = fin - inicio + 1;
  res.writeHead(cabeceras['Content-Range'] ? 206 : 200, cabeceras);
  const flujo = createReadStream(ruta, { start: inicio, end: fin });
  flujo.on('error', (error) => res.destroy(error));
  return flujo.pipe(res);
}

// El nombre viaja en una cabecera, codificado con encodeURIComponent. Se queda solo con el nombre, sin carpetas.
export function nombreDeArchivo(cabecera) {
  let nombre = '';
  try {
    nombre = decodeURIComponent(String(cabecera ?? ''));
  } catch {
    throw httpError(422, 'nombre_archivo_invalido');
  }
  nombre = nombre.split(/[\\/]/).pop().replace(/[\u0000-\u001f\u007f]/g, '').trim();
  if (nombre.length > MAX_NOMBRE_ARCHIVO) {
    const punto = nombre.lastIndexOf('.');
    const extension = punto > 0 && nombre.length - punto <= 10 ? nombre.slice(punto) : '';
    nombre = nombre.slice(0, MAX_NOMBRE_ARCHIVO - extension.length) + extension;
  }
  return nombre || 'archivo';
}

// Texto plano para la vista previa de la tarjeta y cantidad de imágenes del documento del editor.
export function resumirDescripcion(bloques, maximo = MAX_RESUMEN) {
  const textos = [];
  let imagenes = 0;
  const visitar = (nodo) => {
    if (Array.isArray(nodo)) return nodo.forEach(visitar);
    if (!nodo || typeof nodo !== 'object') return;
    if (nodo.type === 'image' && nodo.props?.url) imagenes++;
    if (typeof nodo.text === 'string') textos.push(nodo.text);
    if (nodo.type === 'mencion' && nodo.props?.nombre) textos.push(`@${nodo.props.nombre}`);
    for (const hijo of [nodo.content, nodo.children, nodo.rows, nodo.cells]) visitar(hijo);
  };
  visitar(bloques);
  const resumen = textos.join(' ').replace(/\s+/g, ' ').trim().slice(0, maximo);
  return { resumen: resumen || null, num_imagenes: imagenes };
}

// Los perfiles mencionados con @ en la descripción (el contenido "mencion" del editor guarda su id).
export function mencionesDeDescripcion(descripcion) {
  const ids = new Set();
  const visitar = (nodo) => {
    if (Array.isArray(nodo)) return nodo.forEach(visitar);
    if (!nodo || typeof nodo !== 'object') return;
    if (nodo.type === 'mencion' && typeof nodo.props?.id === 'string' && nodo.props.id) ids.add(nodo.props.id);
    for (const hijo of [nodo.content, nodo.children, nodo.rows, nodo.cells]) visitar(hijo);
  };
  if (descripcion) visitar(JSON.parse(descripcion));
  return ids;
}

// Un instante (ISO 8601) o null, como lo guarda la base: en UTC.
function instanteValido(valor) {
  if (valor === null) return null;
  if (typeof valor !== 'string' || valor.length > 40 || !/^\d{4}-\d{2}-\d{2}T/.test(valor) || Number.isNaN(Date.parse(valor))) {
    throw httpError(422, 'recordar_en_invalido');
  }
  return new Date(valor).toISOString();
}

function idOpcional(input, campo, error) {
  if (input[campo] !== null && typeof input[campo] !== 'string') throw httpError(422, error);
  return input[campo] || null;
}

function nombreValido(valor, maximo, error) {
  const nombre = typeof valor === 'string' ? valor.trim() : '';
  if (!nombre || nombre.length > maximo) throw httpError(422, error);
  return nombre;
}

function colorValido(color) {
  if (color !== undefined && !/^#[0-9a-fA-F]{6}$/.test(color)) throw httpError(422, 'color_invalido');
  return color;
}

// Un día (AAAA-MM-DD) que existe, o null.
function diaValido(valor) {
  if (valor === null) return null;
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(valor)) throw httpError(422, 'fecha_limite_invalida');
  const fecha = new Date(`${valor}T00:00:00Z`);
  if (Number.isNaN(fecha.getTime()) || fecha.toISOString().slice(0, 10) !== valor) throw httpError(422, 'fecha_limite_invalida');
  return valor;
}

function idsDePendientes(valor, maximo) {
  if (!Array.isArray(valor) || valor.length > maximo || valor.some((id) => typeof id !== 'string' || !id || id.length > 64)) {
    throw httpError(422, 'espera_invalida');
  }
  return [...new Set(valor)];
}

// Un solo emoji; null quita la reacción.
export const parseReaccion = ({ emoji }) => {
  if (emoji !== null && !(typeof emoji === 'string' && /^\p{RGI_Emoji}$/v.test(emoji))) throw httpError(422, 'emoji_invalido');
  return { emoji };
};

// Las partes en el orden en que se hacen; vacío les quita el orden.
// esperas (true si no viene): cada parte espera a la anterior. En false solo se acomodan, sin tocar a quién espera cada una.
export const parseEnOrden = (input) => ({ partes: idsDePendientes(input.partes, 200), esperas: input.esperas !== false });

export function parsePendiente(input, { partial = false } = {}) {
  const changes = {};
  if (!partial || 'texto' in input) changes.texto = nombreValido(input.texto, MAX_TEXTO, 'texto_invalido');
  if ('proyecto_id' in input) changes.proyecto_id = idOpcional(input, 'proyecto_id', 'proyecto_invalido');
  if ('area_id' in input) changes.area_id = idOpcional(input, 'area_id', 'area_invalida');
  // De qué pendiente es parte; null lo suelta.
  if ('padre_id' in input) changes.padre_id = idOpcional(input, 'padre_id', 'padre_invalido');
  if ('estado' in input) {
    if (!ESTADOS.includes(input.estado)) throw httpError(422, 'estado_invalido');
    changes.estado = input.estado;
  }
  if ('perfil_id' in input) changes.perfil_id = idOpcional(input, 'perfil_id', 'perfil_invalido');
  if ('tipo' in input) {
    // Que sea de los del área del pendiente se mira al guardarlo.
    if (input.tipo !== null && (typeof input.tipo !== 'string' || !input.tipo.trim() || input.tipo.length > MAX_CLAVE_TIPO)) throw httpError(422, 'tipo_invalido');
    changes.tipo = input.tipo === null ? null : input.tipo.trim().toLocaleLowerCase('es');
  }
  if ('etiquetas' in input) {
    const { etiquetas } = input;
    if (!Array.isArray(etiquetas) || etiquetas.length > MAX_ETIQUETAS_POR_PENDIENTE || etiquetas.some((id) => typeof id !== 'string' || id.length > 64)) {
      throw httpError(422, 'etiquetas_invalidas');
    }
    changes.etiquetas = [...new Set(etiquetas)];
  }
  // A quienes se les pide revisarlo cada vez que llega a Hecho.
  if ('revisores' in input) {
    const { revisores } = input;
    if (!Array.isArray(revisores) || revisores.length > MAX_REVISORES || revisores.some((id) => typeof id !== 'string' || !id || id.length > 64)) {
      throw httpError(422, 'revisores_invalidos');
    }
    changes.revisores = [...new Set(revisores)];
  }
  // Urgente: le suena a su responsable cada hora hasta que pase a Hecho.
  if ('urgente' in input) {
    if (typeof input.urgente !== 'boolean') throw httpError(422, 'urgente_invalido');
    changes.urgente = input.urgente;
  }
  // Cuándo recordárselo (una vez); null lo quita.
  if ('recordar_en' in input) changes.recordar_en = instanteValido(input.recordar_en);
  // Para qué día tiene que estar; null la quita.
  if ('fecha_limite' in input) changes.fecha_limite = diaValido(input.fecha_limite);
  // Los pendientes que tienen que estar hechos antes (la lista completa; vacía, no espera a nadie).
  if ('espera_a' in input) changes.espera_a = idsDePendientes(input.espera_a, MAX_ESPERAS);
  if ('descripcion' in input) {
    if (input.descripcion !== null) {
      if (typeof input.descripcion !== 'string' || input.descripcion.length > MAX_DESCRIPCION) throw httpError(422, 'descripcion_invalida');
      let bloques;
      try { bloques = JSON.parse(input.descripcion); } catch { throw httpError(422, 'descripcion_invalida'); }
      if (!Array.isArray(bloques)) throw httpError(422, 'descripcion_invalida');
    }
    changes.descripcion = input.descripcion;
  }
  return changes;
}

// El tablero manda el orden completo después de arrastrar: [{ id, estado }, ...].
export function parseOrden(input) {
  if (!Array.isArray(input.items) || input.items.length > 5000) throw httpError(422, 'orden_invalido');
  return input.items.map((item) => {
    if (!item || typeof item.id !== 'string' || !ESTADOS.includes(item.estado)) throw httpError(422, 'orden_invalido');
    return { id: item.id, estado: item.estado };
  });
}

// El correo es opcional: vacío o null lo deja sin correo.
export function parsePerfil(input, { partial = false } = {}) {
  const changes = {};
  if (!partial || 'nombre' in input) changes.nombre = nombreValido(input.nombre, MAX_NOMBRE, 'nombre_invalido');
  if ('color' in input) changes.color = colorValido(input.color);
  if ('correo' in input) {
    if (input.correo !== null && typeof input.correo !== 'string') throw httpError(422, 'correo_invalido');
    const correo = (input.correo ?? '').trim();
    if (correo && (correo.length > MAX_CORREO || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo))) throw httpError(422, 'correo_invalido');
    changes.correo = correo || null;
  }
  // Con código de país, como lo pide wa.me: se guardan solo los dígitos.
  if ('telefono' in input) {
    if (input.telefono !== null && typeof input.telefono !== 'string') throw httpError(422, 'telefono_invalido');
    const crudo = (input.telefono ?? '').trim();
    const digitos = crudo.replace(/[\s().-]/g, '').replace(/^(\+|00)/, '');
    if (crudo && !/^\d{10,15}$/.test(digitos)) throw httpError(422, 'telefono_invalido');
    changes.telefono = crudo ? digitos : null;
  }
  if ('tipo' in input) {
    if (!['persona', 'agente'].includes(input.tipo)) throw httpError(422, 'tipo_de_perfil_invalido');
    changes.tipo = input.tipo;
  }
  return changes;
}

// Lo que una persona le deja hacer a un agente en su nombre.
export function parseDelegacion(input) {
  if (typeof input.ver_avisos !== 'boolean' || typeof input.publicar !== 'boolean') throw httpError(422, 'delegacion_invalida');
  return { ver_avisos: input.ver_avisos, publicar: input.publicar };
}

// Un mensaje lleva texto, archivos ya subidos para él, o las dos cosas; puede responder a otro mensaje.
export function parseComentario(input) {
  const texto = typeof input.texto === 'string' ? input.texto.trim() : '';
  const archivos = input.archivos ?? [];
  if (!Array.isArray(archivos) || archivos.length > MAX_ADJUNTOS || archivos.some((id) => typeof id !== 'string')) {
    throw httpError(422, 'archivos_invalidos');
  }
  if ((!texto && archivos.length === 0) || texto.length > MAX_COMENTARIO) throw httpError(422, 'comentario_invalido');
  const respuestaA = input.respuesta_a ?? null;
  if (respuestaA !== null && (typeof respuestaA !== 'string' || !respuestaA)) throw httpError(422, 'respuesta_invalida');
  return { texto, archivos: [...new Set(archivos)], respuesta_a: respuestaA };
}

// Lo que decide una persona sobre una observación: sigue abierta, ya se hizo o no hace falta. (Derivada solo se llega
// creando el pendiente.)
export function parseDecisionObservacion(input) {
  if (!['abierta', 'resuelta', 'descartada'].includes(input.estado)) throw httpError(422, 'estado_invalido');
  return { estado: input.estado };
}

// El pendiente que se crea con una observación: lo que no venga sale de la observación (título, detalle, responsable).
export function parsePendienteDeObservacion(input) {
  const cambios = {};
  if (input.texto !== undefined) {
    if (typeof input.texto !== 'string' || !input.texto.trim() || input.texto.trim().length > MAX_TEXTO) throw httpError(422, 'texto_invalido');
    cambios.texto = input.texto.trim();
  }
  if (input.detalle !== undefined) {
    if (input.detalle !== null && (typeof input.detalle !== 'string' || input.detalle.length > MAX_DETALLE_OBSERVACION)) throw httpError(422, 'detalle_invalido');
    cambios.detalle = input.detalle?.trim() || null;
  }
  if (input.perfil_id !== undefined) {
    if (input.perfil_id !== null && (typeof input.perfil_id !== 'string' || !input.perfil_id)) throw httpError(422, 'perfil_invalido');
    cambios.perfil_id = input.perfil_id;
  }
  return cambios;
}

// Pasar un pendiente a otra persona: vuelve a Por hacer con su nuevo responsable y, si se quiere, una nota de lo que le toca.
export function parseTraspaso(input) {
  if (typeof input.perfil_id !== 'string' || !input.perfil_id) throw httpError(422, 'perfil_invalido');
  const nota = typeof input.nota === 'string' ? input.nota.trim() : '';
  if (input.nota !== undefined && input.nota !== null && typeof input.nota !== 'string') throw httpError(422, 'nota_invalida');
  if (nota.length > MAX_NOTA) throw httpError(422, 'nota_invalida');
  return { perfil_id: input.perfil_id, nota: nota || null };
}

// Pedir revisión: a quiénes (1 a 10 perfiles) y, si se quiere, una nota de qué mirar.
export function parseRevision(input) {
  const revisores = input.revisores;
  if (!Array.isArray(revisores) || revisores.length === 0 || revisores.length > MAX_REVISORES || revisores.some((id) => typeof id !== 'string' || !id)) {
    throw httpError(422, 'revisores_invalidos');
  }
  return { revisores: [...new Set(revisores)], nota: parseRebote(input).nota };
}

// Rebotar un pendiente hecho: si se quiere, con una nota de lo que falta.
export function parseRebote(input) {
  if (input.nota !== undefined && input.nota !== null && typeof input.nota !== 'string') throw httpError(422, 'nota_invalida');
  const nota = input.nota?.trim() ?? '';
  if (nota.length > MAX_NOTA) throw httpError(422, 'nota_invalida');
  return { nota: nota || null };
}

// Seguimiento: dónde anda cada quien (el tablero, un pendiente o sus notas) y por dónde va su mouse. El mouse va
// anclado a lo que tiene debajo (una columna, una tarjeta, la descripción o el chat de un pendiente, o la página), con
// x e y de 0 a 1 dentro de eso, para que caiga en el mismo lugar en pantallas de otro tamaño. En las notas, que son
// privadas, solo se dice que está ahí. { lugar: null } es que se fue. La sección es lo que tiene abierto encima del
// tablero (Actividad, Proyectos, la campana…) o, en un pendiente, su historial; el mouse sobre ella va anclado a
// seccion:<nombre>.
const LUGARES = ['tablero', 'pendiente', 'notas'];
const SECCIONES = {
  tablero: ['actividad', 'proyectos', 'perfiles', 'mis-pendientes', 'por-revisar', 'avisos', 'hechos-anteriores'],
  pendiente: ['historial'],
  notas: [],
};
const ANCLAS_DE_PENDIENTE = ['tarjeta', 'detalle', 'chat'];
const ES_UUID = new RegExp(`^${UUID}$`);
export function parseSeguimiento(input) {
  if (input.lugar === null) return null;
  if (!LUGARES.includes(input.lugar)) throw httpError(422, 'lugar_invalido');
  const pendienteId = input.pendiente_id ?? null;
  if (input.lugar === 'pendiente' ? typeof pendienteId !== 'string' || !ES_UUID.test(pendienteId) : pendienteId !== null) {
    throw httpError(422, 'pendiente_invalido');
  }
  const seccion = input.seccion ?? null;
  if (seccion !== null && !SECCIONES[input.lugar].includes(seccion)) throw httpError(422, 'seccion_invalida');
  const puntero = input.puntero ?? null;
  if (puntero === null) return { lugar: input.lugar, pendiente_id: pendienteId, seccion, puntero: null };
  const [tipo, id, ...resto] = typeof puntero.ancla === 'string' ? puntero.ancla.split(':') : [];
  const anclaValida = resto.length === 0 && (tipo === 'columna' ? ESTADOS.includes(id)
    : ANCLAS_DE_PENDIENTE.includes(tipo) ? typeof id === 'string' && ES_UUID.test(id)
      : tipo === 'seccion' ? SECCIONES.tablero.includes(id)
        : tipo === 'pagina' && id === undefined);
  const enRango = (n) => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1;
  if (input.lugar === 'notas' || !anclaValida || !enRango(puntero.x) || !enRango(puntero.y)) throw httpError(422, 'puntero_invalido');
  const redondear = (n) => Math.round(n * 10_000) / 10_000;
  return { lugar: input.lugar, pendiente_id: pendienteId, seccion, puntero: { ancla: puntero.ancla, x: redondear(puntero.x), y: redondear(puntero.y) } };
}

// Sin ids marca todos los avisos como leídos.
// Unos avisos por id, todos, o los de un pendiente (al abrirlo).
export function parseLeidas(input) {
  if (input.pendiente_id !== undefined) {
    if (typeof input.pendiente_id !== 'string' || input.pendiente_id === '') throw httpError(422, 'pendiente_invalido');
    return { pendienteId: input.pendiente_id };
  }
  if (input.ids === undefined) return { ids: null };
  if (!Array.isArray(input.ids) || input.ids.length > 500 || input.ids.some((id) => typeof id !== 'string')) throw httpError(422, 'ids_invalidos');
  return { ids: input.ids };
}

export function parseContrasena(input) {
  const { contrasena } = input;
  if (typeof contrasena !== 'string' || contrasena.length < MIN_CONTRASENA || contrasena.length > MAX_CONTRASENA) {
    throw httpError(422, 'contrasena_invalida');
  }
  return contrasena;
}

export function parseOrganizacion(input, { partial = false } = {}) {
  const changes = {};
  if (!partial || 'nombre' in input) changes.nombre = nombreValido(input.nombre, MAX_NOMBRE, 'nombre_invalido');
  if ('color' in input) changes.color = colorValido(input.color);
  if ('compartida' in input) {
    if (typeof input.compartida !== 'boolean') throw httpError(422, 'compartida_invalida');
    changes.compartida = input.compartida;
  }
  if ('solo_involucrados' in input) {
    if (typeof input.solo_involucrados !== 'boolean') throw httpError(422, 'solo_involucrados_invalido');
    changes.solo_involucrados = input.solo_involucrados;
  }
  if ('miembros' in input) {
    const { miembros } = input;
    if (!Array.isArray(miembros) || miembros.length > MAX_MIEMBROS || miembros.some((id) => typeof id !== 'string' || id.length > 64)) {
      throw httpError(422, 'miembros_invalidos');
    }
    changes.miembros = [...new Set(miembros)];
  }
  return changes;
}

// La memoria completa (Markdown), sobre la versión que se leyó: si otro la cambió mientras tanto, no se pisa.
export function parseMemoria(input) {
  if (typeof input.texto !== 'string') throw httpError(422, 'texto_invalido');
  if (input.texto.length > MAX_MEMORIA) throw httpError(422, 'memoria_muy_larga');
  if (!Number.isInteger(input.version) || input.version < 0) throw httpError(422, 'version_invalida');
  return { texto: input.texto.replace(/\s+$/, ''), version: input.version };
}

// Algo que se agrega al final de la memoria (lo que una IA anota sin reescribir lo demás).
export function parseAgregadoAMemoria(input) {
  if (typeof input.agregar !== 'string' || !input.agregar.trim() || input.agregar.length > MAX_MEMORIA) throw httpError(422, 'texto_invalido');
  return { agregar: input.agregar.trim() };
}

// Una nota de la memoria de la IA. Sin conversación, va a la privada de quien la guarda; con `reemplaza`, corrige esa.
export function parseNotaDeIA(input) {
  const texto = typeof input.texto === 'string' ? input.texto.replace(/\s+/g, ' ').trim() : '';
  if (!texto || texto.length > MAX_NOTA_DE_IA) throw httpError(422, 'nota_de_ia_invalida');
  return {
    texto,
    conversacion_id: input.conversacion_id === undefined ? null : idOpcional(input, 'conversacion_id', 'conversacion_invalida'),
    reemplaza: input.reemplaza === undefined ? null : idOpcional(input, 'reemplaza', 'nota_de_ia_invalida'),
  };
}

// Un área: nombre, color y quiénes están (ids de perfiles). Al crearla, `plantilla` le pone sus tipos (ver
// PLANTILLAS_DE_TIPOS); usa_tipos, de antes, le pone los de Desarrollo (true) o se los quita todos (false).
export function parseArea(input, { partial = false } = {}) {
  const changes = {};
  if (!partial && input.plantilla != null) changes.plantilla = plantillaValida(input.plantilla);
  if (!partial || 'nombre' in input) changes.nombre = nombreValido(input.nombre, MAX_NOMBRE, 'nombre_invalido');
  if ('color' in input) changes.color = colorValido(input.color);
  if ('usa_tipos' in input) {
    if (typeof input.usa_tipos !== 'boolean') throw httpError(422, 'usa_tipos_invalido');
    changes.usa_tipos = input.usa_tipos;
  }
  if ('miembros' in input) {
    const { miembros } = input;
    if (!Array.isArray(miembros) || miembros.length > MAX_MIEMBROS || miembros.some((id) => typeof id !== 'string' || id.length > 64)) {
      throw httpError(422, 'miembros_invalidos');
    }
    changes.miembros = [...new Set(miembros)];
  }
  return changes;
}

function plantillaValida(id) {
  if (!PLANTILLAS_DE_TIPOS.some((plantilla) => plantilla.id === id)) throw httpError(422, 'plantilla_invalida');
  return id;
}

// Un tipo de un área: su clave (corta, sin espacios: "fix", "post"), qué es y su color. O, para agregar varios de una
// vez, { plantilla }.
export function parseTipoDeArea(input, { partial = false } = {}) {
  if (!partial && input.plantilla !== undefined) return { plantilla: plantillaValida(input.plantilla) };
  const changes = {};
  if (!partial || 'clave' in input) {
    const clave = typeof input.clave === 'string' ? input.clave.trim().replace(/:$/, '').toLocaleLowerCase('es') : '';
    if (!clave || clave.length > MAX_CLAVE_TIPO || !/^[\p{L}\p{N}_-]+$/u.test(clave)) throw httpError(422, 'clave_de_tipo_invalida');
    changes.clave = clave;
  }
  if ('descripcion' in input) {
    if (input.descripcion !== null && (typeof input.descripcion !== 'string' || input.descripcion.length > MAX_DESCRIPCION_TIPO)) {
      throw httpError(422, 'descripcion_invalida');
    }
    changes.descripcion = input.descripcion?.trim() || null;
  }
  if ('color' in input) changes.color = colorValido(input.color);
  return changes;
}

// Un anuncio: su texto (Markdown), para qué área es (null: para todo el equipo) y si queda fijado arriba.
export function parseAnuncio(input, { partial = false } = {}) {
  const changes = {};
  if (!partial || 'texto' in input) {
    const texto = typeof input.texto === 'string' ? input.texto.trim() : '';
    if (!texto || texto.length > MAX_ANUNCIO) throw httpError(422, 'texto_invalido');
    changes.texto = texto;
  }
  // Para qué áreas (vacío: todo el equipo). area_id, de antes, es una sola.
  if ('areas' in input) {
    const { areas } = input;
    if (!Array.isArray(areas) || areas.length > MAX_AREAS_DE_ANUNCIO || areas.some((id) => typeof id !== 'string' || !id || id.length > 64)) {
      throw httpError(422, 'area_invalida');
    }
    changes.areas = [...new Set(areas)];
  } else if ('area_id' in input) {
    const areaId = idOpcional(input, 'area_id', 'area_invalida');
    changes.areas = areaId ? [areaId] : [];
  }
  if ('fijado' in input) {
    if (typeof input.fijado !== 'boolean') throw httpError(422, 'fijado_invalido');
    changes.fijado = input.fijado;
  }
  return changes;
}

function casillasValidas(casillas) {
  if (!Array.isArray(casillas) || casillas.length === 0 || casillas.length > MAX_CASILLAS) throw httpError(422, 'casillas_invalidas');
  return casillas.map((casilla) => nombreValido(casilla, MAX_CASILLA, 'casillas_invalidas'));
}

// Un checklist diario: su título, sus casillas, para quién es (y en qué área y proyecto, con qué revisores), qué días de
// la semana toca (1 = lunes … 7 = domingo) y si está activo.
export function parseChecklist(input, { partial = false } = {}) {
  const changes = {};
  if (!partial || 'titulo' in input) changes.titulo = nombreValido(input.titulo, MAX_TEXTO - 20, 'titulo_invalido');
  if (!partial || 'casillas' in input) changes.casillas = casillasValidas(input.casillas);
  if ('perfil_id' in input) changes.perfil_id = idOpcional(input, 'perfil_id', 'perfil_invalido');
  if ('area_id' in input) changes.area_id = idOpcional(input, 'area_id', 'area_invalida');
  if ('proyecto_id' in input) changes.proyecto_id = idOpcional(input, 'proyecto_id', 'proyecto_invalido');
  if ('revisores' in input) {
    const { revisores } = input;
    if (!Array.isArray(revisores) || revisores.length > MAX_REVISORES || revisores.some((id) => typeof id !== 'string' || !id || id.length > 64)) {
      throw httpError(422, 'revisores_invalidos');
    }
    changes.revisores = [...new Set(revisores)];
  }
  if ('dias' in input) {
    const { dias } = input;
    if (!Array.isArray(dias) || dias.length === 0 || dias.some((dia) => !Number.isInteger(dia) || dia < 1 || dia > 7)) throw httpError(422, 'dias_invalidos');
    changes.dias = [...new Set(dias)].sort();
  }
  if ('activo' in input) {
    if (typeof input.activo !== 'boolean') throw httpError(422, 'activo_invalido');
    changes.activo = input.activo;
  }
  // La hora (HH:MM, en la del equipo) a la que suena el pendiente de cada día; null: no suena.
  if ('hora' in input) {
    if (input.hora !== null && (typeof input.hora !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(input.hora))) throw httpError(422, 'hora_invalida');
    changes.hora = input.hora;
  }
  return changes;
}

// Una casilla de un pendiente: su texto y si ya está hecha.
export function parseCasilla(input, { partial = false } = {}) {
  const changes = {};
  if (!partial || 'texto' in input) changes.texto = nombreValido(input.texto, MAX_CASILLA, 'texto_invalido');
  if ('hecha' in input) {
    if (typeof input.hecha !== 'boolean') throw httpError(422, 'hecha_invalida');
    changes.hecha = input.hecha;
  }
  return changes;
}

// El día (AAAA-MM-DD) de `ms` en `zona` y cuál es de la semana: 1 (lunes) a 7 (domingo).
export function diaEnZona(ms, zona) {
  const fecha = new Intl.DateTimeFormat('en-CA', { timeZone: zona, year: 'numeric', month: '2-digit', day: '2-digit' }).format(ms);
  return { fecha, dia: new Date(`${fecha}T00:00:00Z`).getUTCDay() || 7 };
}

// El instante en que en `zona` son las `hora` (HH:MM) del día `fecha` (AAAA-MM-DD), en ISO.
export function instanteEnZona(fecha, hora, zona) {
  const comoUtc = Date.parse(`${fecha}T${hora}:00Z`);
  const partes = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: zona, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric',
  }).formatToParts(comoUtc).map(({ type, value }) => [type, Number(value)]));
  const enLaZona = Date.UTC(partes.year, partes.month - 1, partes.day, partes.hour, partes.minute);
  return new Date(comoUtc - (enLaZona - comoUtc)).toISOString();
}

// «mar 16 dic», para el título del pendiente de un día.
function fechaCorta(fecha) {
  return new Intl.DateTimeFormat('es-PE', { timeZone: 'UTC', weekday: 'short', day: 'numeric', month: 'short' })
    .format(new Date(`${fecha}T12:00:00Z`)).replace(/[.,]/g, '');
}

// Los anuncios que alguien ya leyó.
export function parseAnunciosLeidos(input) {
  const { ids } = input;
  if (!Array.isArray(ids) || ids.length > 500 || ids.some((id) => typeof id !== 'string' || !id || id.length > 64)) throw httpError(422, 'ids_invalidos');
  return [...new Set(ids)];
}

const textoDeMensaje = (texto) => {
  const limpio = typeof texto === 'string' ? texto.trim() : '';
  if (!limpio || limpio.length > MAX_MENSAJE) throw httpError(422, 'mensaje_invalido');
  return limpio;
};
const idsDePerfiles = (valor, error) => {
  if (!Array.isArray(valor) || valor.length > MAX_MIEMBROS_CONVERSACION || valor.some((id) => typeof id !== 'string' || !id || id.length > 64)) {
    throw httpError(422, error);
  }
  return [...new Set(valor)];
};

// Una conversación nueva: de a dos (`con`: la otra persona), un grupo (con nombre y sus miembros) o una sugerencia (asunto,
// texto, si es anónima y para quién: una organización, un proyecto, un área, algunas personas o varias de esas cosas). Las
// dos primeras pueden llevar ya el primer mensaje.
export function parseConversacion(input) {
  const { tipo } = input;
  if (!['directa', 'grupo', 'sugerencia'].includes(tipo)) throw httpError(422, 'tipo_invalido');
  const datos = { tipo };
  if (tipo === 'directa') {
    if (typeof input.con !== 'string' || !input.con || input.con.length > 64) throw httpError(422, 'perfil_invalido');
    datos.con = input.con;
  } else {
    datos.titulo = nombreValido(input.titulo, MAX_TITULO_CONVERSACION, 'titulo_invalido');
  }
  if (tipo === 'grupo') datos.miembros = idsDePerfiles(input.miembros, 'miembros_invalidos');
  if (tipo === 'sugerencia') {
    datos.texto = textoDeMensaje(input.texto);
    if ('anonima' in input && typeof input.anonima !== 'boolean') throw httpError(422, 'anonima_invalida');
    datos.anonima = input.anonima === true;
    datos.organizacion_id = 'organizacion_id' in input ? idOpcional(input, 'organizacion_id', 'organizacion_invalida') : null;
    datos.proyecto_id = 'proyecto_id' in input ? idOpcional(input, 'proyecto_id', 'proyecto_invalido') : null;
    datos.area_id = 'area_id' in input ? idOpcional(input, 'area_id', 'area_invalida') : null;
    datos.personas = 'personas' in input ? idsDePerfiles(input.personas, 'personas_invalidas') : [];
    if (!datos.organizacion_id && !datos.proyecto_id && !datos.area_id && datos.personas.length === 0) throw httpError(422, 'sin_destinatarios');
  } else if ('texto' in input && input.texto !== null && input.texto !== '') {
    datos.texto = textoDeMensaje(input.texto);
  }
  return datos;
}

// Lo que cambia en una conversación: para uno (silenciarla, archivarla), para un grupo (su nombre, sumar personas,
// salirse) y para una sugerencia (cerrarla o abrirla de nuevo).
export function parseCambiosConversacion(input) {
  const cambios = {};
  for (const campo of ['silenciada', 'archivada', 'salir']) {
    if (!(campo in input)) continue;
    if (typeof input[campo] !== 'boolean') throw httpError(422, `${campo}_invalida`);
    cambios[campo] = input[campo];
  }
  if ('titulo' in input) cambios.titulo = nombreValido(input.titulo, MAX_TITULO_CONVERSACION, 'titulo_invalido');
  if ('agregar' in input) cambios.agregar = idsDePerfiles(input.agregar, 'miembros_invalidos');
  if ('estado' in input) {
    if (!['abierta', 'cerrada'].includes(input.estado)) throw httpError(422, 'estado_invalido');
    cambios.estado = input.estado;
  }
  return cambios;
}

// Un mensaje: su texto y/o sus adjuntos (ya subidos como borradores), y a cuál responde.
export function parseMensaje(input) {
  const archivos = 'archivos' in input ? input.archivos : [];
  if (!Array.isArray(archivos) || archivos.length > MAX_ADJUNTOS_MENSAJE || archivos.some((id) => typeof id !== 'string' || !id || id.length > 64)) {
    throw httpError(422, 'archivos_invalidos');
  }
  const conArchivos = archivos.length > 0;
  const texto = conArchivos && (input.texto === undefined || input.texto === null || String(input.texto).trim() === '') ? '' : textoDeMensaje(input.texto);
  return { texto, archivos: [...new Set(archivos)], respuesta_a: 'respuesta_a' in input ? idOpcional(input, 'respuesta_a', 'respuesta_invalida') : null };
}

export function parseEtiqueta(input, { partial = false } = {}) {
  const changes = {};
  if (!partial || 'nombre' in input) changes.nombre = nombreValido(input.nombre, MAX_ETIQUETA, 'nombre_invalido');
  if ('color' in input) changes.color = colorValido(input.color);
  return changes;
}

export function parseProyecto(input, { partial = false } = {}) {
  const changes = {};
  if (!partial || 'nombre' in input) changes.nombre = nombreValido(input.nombre, MAX_PROYECTO, 'nombre_invalido');
  if ('organizacion_id' in input) changes.organizacion_id = idOpcional(input, 'organizacion_id', 'organizacion_invalida');
  return changes;
}

// Cambios a la IA del equipo. Una clave solo se reemplaza si viene; null la borra (y en modelos, vuelve al de siempre).
export function parseAjustesIA(input) {
  const changes = {};
  if ('proveedor' in input) {
    if (input.proveedor !== null && !Object.hasOwn(PROVEEDORES_IA, input.proveedor)) throw httpError(422, 'proveedor_invalido');
    changes.proveedor = input.proveedor;
  }
  if ('instrucciones' in input) {
    const { instrucciones } = input;
    if (instrucciones !== null && (typeof instrucciones !== 'string' || instrucciones.length > MAX_INSTRUCCIONES_IA)) {
      throw httpError(422, 'instrucciones_invalidas');
    }
    changes.instrucciones = instrucciones?.trim() || null;
  }
  if ('tipo_automatico' in input) {
    if (typeof input.tipo_automatico !== 'boolean') throw httpError(422, 'tipo_automatico_invalido');
    changes.tipo_automatico = input.tipo_automatico;
  }
  if ('observaciones_automaticas' in input) {
    if (typeof input.observaciones_automaticas !== 'boolean') throw httpError(422, 'observaciones_automaticas_invalidas');
    changes.observaciones_automaticas = input.observaciones_automaticas;
  }
  if ('avisos_automaticos' in input) {
    if (typeof input.avisos_automaticos !== 'boolean') throw httpError(422, 'avisos_automaticos_invalidos');
    changes.avisos_automaticos = input.avisos_automaticos;
  }
  if ('traspasos_automaticos' in input) {
    if (typeof input.traspasos_automaticos !== 'boolean') throw httpError(422, 'traspasos_automaticos_invalidos');
    changes.traspasos_automaticos = input.traspasos_automaticos;
  }
  if ('recomendaciones_automaticas' in input) {
    if (typeof input.recomendaciones_automaticas !== 'boolean') throw httpError(422, 'recomendaciones_automaticas_invalidas');
    changes.recomendaciones_automaticas = input.recomendaciones_automaticas;
  }
  // La IA de "Escribir con IA" (/ia): un proveedor y un modelo propios, o null para usar la del equipo.
  if ('redaccion' in input) {
    const { redaccion } = input;
    if (redaccion !== null) {
      if (typeof redaccion !== 'object' || !Object.hasOwn(PROVEEDORES_IA, redaccion?.proveedor)) throw httpError(422, 'proveedor_invalido');
      const { modelo } = redaccion;
      if (typeof modelo !== 'string' || !/^\S+$/.test(modelo.trim()) || modelo.trim().length > MAX_MODELO_IA) throw httpError(422, 'modelo_invalido');
    }
    changes.redaccion = redaccion && { proveedor: redaccion.proveedor, modelo: redaccion.modelo.trim() };
  }
  for (const [campo, maximo, error] of [['modelos', MAX_MODELO_IA, 'modelo_invalido'], ['claves', MAX_CLAVE_IA, 'clave_invalida']]) {
    if (!(campo in input)) continue;
    const valores = input[campo];
    if (!valores || typeof valores !== 'object' || Array.isArray(valores)) throw httpError(422, error);
    changes[campo] = {};
    for (const [proveedor, valor] of Object.entries(valores)) {
      if (!Object.hasOwn(PROVEEDORES_IA, proveedor)) throw httpError(422, 'proveedor_invalido');
      // Ni los modelos ni las claves llevan espacios.
      if (valor !== null && (typeof valor !== 'string' || !/^\S+$/.test(valor.trim()) || valor.trim().length > maximo)) throw httpError(422, error);
      changes[campo][proveedor] = valor?.trim() ?? null;
    }
  }
  return changes;
}

// El texto puede faltar si vienen imágenes. Cada imagen es { datos } en base64; su tipo se mira en el contenido.
export function parseSugerencia(input) {
  const texto = typeof input.texto === 'string' ? input.texto.trim() : '';
  const lista = input.imagenes ?? [];
  if (!Array.isArray(lista) || lista.length > MAX_IMAGENES_IA) throw httpError(422, 'imagenes_ia_invalidas');
  let total = 0;
  const imagenes = lista.map((imagen) => {
    if (typeof imagen?.datos !== 'string' || !/^[A-Za-z0-9+/]+={0,2}$/.test(imagen.datos)) throw httpError(422, 'imagenes_ia_invalidas');
    const contenido = Buffer.from(imagen.datos, 'base64');
    total += contenido.length;
    const tipo = tipoDeImagen(contenido);
    if (!TIPOS_IMAGEN_IA.includes(tipo)) throw httpError(422, 'imagenes_ia_invalidas');
    return { tipo, datos: imagen.datos };
  });
  if (total > MAX_BYTES_IMAGENES_IA) throw httpError(413, 'imagenes_ia_muy_grandes');
  if ((!texto && imagenes.length === 0) || texto.length > MAX_TEXTO_IA) throw httpError(422, 'texto_ia_invalido');
  return {
    texto,
    imagenes,
    proyecto_id: 'proyecto_id' in input ? idOpcional(input, 'proyecto_id', 'proyecto_invalido') : null,
    // El área donde se van a crear (null: sin área), si ya se sabe: la IA usa sus tipos. Si no, la de cada responsable.
    ...('area_id' in input && { area_id: idOpcional(input, 'area_id', 'area_invalida') }),
  };
}

// En el chat o la descripción de un pendiente (pendiente_id), o en una nota (nota_id). Con `seleccion`, el texto es lo
// que se seleccionó en el editor y vuelve solo su reemplazo; `indicacion` dice cómo reescribirlo.
export function parseRedaccion(input) {
  const texto = typeof input.texto === 'string' ? input.texto.trim() : '';
  if (!texto || texto.length > MAX_REDACCION) throw httpError(422, 'texto_ia_invalido');
  if (!['chat', 'descripcion', 'nota'].includes(input.donde)) throw httpError(422, 'donde_invalido');
  if ('seleccion' in input && typeof input.seleccion !== 'boolean') throw httpError(422, 'seleccion_invalida');
  const indicacion = typeof input.indicacion === 'string' ? input.indicacion.trim() : '';
  if (input.indicacion != null && (typeof input.indicacion !== 'string' || indicacion.length > MAX_INDICACION)) {
    throw httpError(422, 'indicacion_invalida');
  }
  const extra = { seleccion: input.seleccion === true, indicacion: indicacion || null };
  if (input.donde === 'nota') {
    if (typeof input.nota_id !== 'string' || !input.nota_id) throw httpError(422, 'nota_id_invalido');
    return { texto, donde: input.donde, nota_id: input.nota_id, ...extra };
  }
  if (typeof input.pendiente_id !== 'string' || !input.pendiente_id) throw httpError(422, 'pendiente_invalido');
  return { texto, donde: input.donde, pendiente_id: input.pendiente_id, ...extra };
}

// La fuente y el tamaño de letra que elige cada persona para sí.
export function parseApariencia(input) {
  if (!FUENTES.includes(input.fuente)) throw httpError(422, 'apariencia_invalida');
  if (!Number.isInteger(input.tamano) || input.tamano < TAMANO_MIN || input.tamano > TAMANO_MAX) throw httpError(422, 'apariencia_invalida');
  return { fuente: input.fuente, tamano: input.tamano };
}

// El ícono de un curso es un emoji (o unas pocas letras): se muestra como texto.
export function parseCurso(input, { partial = false } = {}) {
  const changes = {};
  if (!partial || 'nombre' in input) changes.nombre = nombreValido(input.nombre, MAX_NOMBRE_CURSO, 'nombre_curso_invalido');
  if ('icono' in input) {
    const icono = typeof input.icono === 'string' ? input.icono.trim() : '';
    if (!icono || icono.length > MAX_ICONO || /[\u0000-\u001f\u007f]/.test(icono)) throw httpError(422, 'icono_invalido');
    changes.icono = icono;
  }
  return changes;
}

// El título puede quedar vacío ("Sin título"); el contenido es el documento del editor, en JSON.
export function parseNota(input, { partial = false } = {}) {
  const changes = {};
  if (!partial || 'titulo' in input) {
    if (input.titulo !== undefined && typeof input.titulo !== 'string') throw httpError(422, 'titulo_nota_invalido');
    const titulo = (input.titulo ?? '').replace(/\s+/g, ' ').trim();
    if (titulo.length > MAX_TITULO_NOTA) throw httpError(422, 'titulo_nota_invalido');
    changes.titulo = titulo;
  }
  if ('contenido' in input) {
    if (input.contenido !== null) {
      if (typeof input.contenido !== 'string' || input.contenido.length > MAX_CONTENIDO_NOTA) throw httpError(422, 'contenido_nota_invalido');
      let bloques;
      try { bloques = JSON.parse(input.contenido); } catch { throw httpError(422, 'contenido_nota_invalido'); }
      if (!Array.isArray(bloques)) throw httpError(422, 'contenido_nota_invalido');
    }
    changes.contenido = input.contenido;
  }
  if ('curso_id' in input) {
    if (typeof input.curso_id !== 'string' || !input.curso_id) throw httpError(422, 'curso_invalido');
    changes.curso_id = input.curso_id;
  }
  return changes;
}

// Sin tildes ni mayúsculas, para buscar en las notas.
const normalizar = (texto) => texto.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

// Los resultados que devuelve el buscador de pendientes (los mejores primero).
const MAX_RESULTADOS_BUSCADOR = 50;

// Un pedazo del texto alrededor de donde aparece lo buscado.
export function extractoDe(texto, palabra, largo = 160) {
  const donde = Math.max(normalizar(texto).indexOf(palabra), 0);
  const desde = Math.max(donde - 50, 0);
  const pedazo = texto.slice(desde, desde + largo).trim();
  if (!pedazo) return null;
  return `${desde > 0 ? '…' : ''}${pedazo}${desde + largo < texto.length ? '…' : ''}`;
}

// La clave con la que se listan los modelos: la que se está escribiendo (va en el cuerpo, no en la URL) o la guardada.
export function parsePedidoModelos(input) {
  if (!Object.hasOwn(PROVEEDORES_IA, input.proveedor)) throw httpError(422, 'proveedor_invalido');
  const { clave } = input;
  if (clave != null && (typeof clave !== 'string' || !/^\S+$/.test(clave.trim()) || clave.trim().length > MAX_CLAVE_IA)) {
    throw httpError(422, 'clave_invalida');
  }
  return { proveedor: input.proveedor, clave: clave?.trim() || null };
}

// Lo que se muestra de la IA: de cada clave, solo si hay una y sus últimos 4 caracteres.
export function iaPublica({
  proveedor, instrucciones, tipo_automatico: tipoAutomatico, observaciones_automaticas: observaciones, avisos_automaticos: avisos,
  recomendaciones_automaticas: recomendaciones, traspasos_automaticos: traspasos, redaccion, modelos, claves,
}) {
  return {
    proveedor,
    instrucciones,
    tipo_automatico: tipoAutomatico,
    observaciones_automaticas: observaciones,
    avisos_automaticos: avisos,
    recomendaciones_automaticas: recomendaciones,
    traspasos_automaticos: traspasos,
    lista: Boolean(proveedor && claves[proveedor]),
    redaccion: redaccion && { ...redaccion, lista: Boolean(claves[redaccion.proveedor]) },
    proveedores: Object.entries(PROVEEDORES_IA).map(([id, { nombre, modelo }]) => ({
      id,
      nombre,
      modelo: modelos[id] ?? modelo,
      modelo_por_defecto: modelo,
      tiene_clave: Boolean(claves[id]),
      clave_final: claves[id] ? claves[id].slice(-4) : null,
    })),
  };
}

function transaction(db, work) {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = work();
    db.exec('COMMIT');
    return result;
  } catch (error) {
    db.exec('ROLLBACK');
    throw error;
  }
}

// node:sqlite devuelve objetos sin prototipo; se copian para que se comporten como objetos normales.
const fila = (row) => (row ? { ...row } : null);
const perfilFila = (row) => (row ? { ...row, tiene_contrasena: Boolean(row.tiene_contrasena) } : null);
// usa_tipos, de antes: si tiene algún tipo.
const areaFila = (row) => {
  if (!row) return null;
  const tipos = JSON.parse(row.tipos);
  return { ...row, miembros: JSON.parse(row.miembros).sort(), tipos, usa_tipos: tipos.length > 0 };
};
const organizacionFila = (row) => (row
  ? { ...row, compartida: Boolean(row.compartida), solo_involucrados: Boolean(row.solo_involucrados), miembros: JSON.parse(row.miembros).sort() }
  : null);
const actividadFila = (row) => (row ? { ...row, datos: row.datos ? JSON.parse(row.datos) : null } : null);
const pendienteFila = (row) => (row
  ? { ...row, etiquetas: JSON.parse(row.etiquetas).sort(), aprobaciones: JSON.parse(row.aprobaciones), revisiones: JSON.parse(row.revisiones),
    revisores: JSON.parse(row.revisores), casillas: JSON.parse(row.casillas), espera_a: JSON.parse(row.espera_a) }
  : null);
// espera_a: a quiénes espera ({ id, numero, hecha }); el número solo va si lo puede saber cualquiera que vea este pendiente.
// Espera a otro que todavía no está hecho. Se calcula siempre de los estados: si a uno ya hecho lo rebotan, quien lo
// esperaba vuelve a estar en espera.
const enEspera = (item) => item.estado !== 'hecho' && item.espera_a.some((e) => !e.hecha);
// dias: los de la semana que le toca, 1 (lunes) a 7 (domingo).
const checklistFila = (row) => (row
  ? { ...row, casillas: JSON.parse(row.casillas), revisores: JSON.parse(row.revisores), dias: [...row.dias].map(Number), activo: Boolean(row.activo) }
  : null);
// revision: el mensaje con el que alguien pidió revisar el pendiente; aprobacion: el que dejó al aprobarlo; traspaso: el que
// dejó al pasárselo a otra persona.
const observacionFila = (row) => (row ? { ...row, mensajes: JSON.parse(row.mensajes) } : null);
// avisos_ia: lo que hizo la IA con un mensaje suelto ({ intencion, avisados: [{ perfil_id, nombre, motivo }], deshecho_en }), o null.
// recomendacion: en el mensaje de la IA de /recomendar, quién la pidió y las acciones que propone (cada una con `hecha`
// cuando alguien la hizo: { por, en, numero, pendiente_id, checklist_id }), o null.
const comentarioFila = (row) => (row
  ? {
    ...row,
    revision: Boolean(row.revision),
    aprobacion: Boolean(row.aprobacion),
    traspaso: Boolean(row.traspaso),
    avisos_ia: row.avisos_ia ? JSON.parse(row.avisos_ia) : null,
    recomendacion: row.recomendacion ? JSON.parse(row.recomendacion) : null,
  }
  : null);
const MENSAJE_DE_APROBACION = '👍 Lo aprobé';

// Proyecto sin organización con ese nombre; se crea si no existe.
function proyectoSuelto(db, nombre) {
  const existente = db.prepare('SELECT id FROM proyectos WHERE organizacion_id IS NULL AND nombre = ?').get(nombre);
  if (existente) return existente.id;
  const id = randomUUID();
  db.prepare('INSERT INTO proyectos (id, nombre, organizacion_id, creado_en) VALUES (?, ?, NULL, ?)').run(id, nombre, new Date().toISOString());
  return id;
}

// La primera versión guardaba todo en pendientes.json: se pasa a la base una sola vez.
function importarJson(db, dataDir) {
  const file = path.join(dataDir, 'pendientes.json');
  if (!existsSync(file)) return;
  const items = JSON.parse(readFileSync(file, 'utf8'));
  const insert = db.prepare(`INSERT OR IGNORE INTO pendientes (id, texto, proyecto_id, estado, perfil_id, posicion, creado_en, actualizado_en, hecho_en)
    VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?)`);
  transaction(db, () => items.forEach((item, i) => {
    const proyecto = item.proyecto?.trim().toLowerCase();
    const estado = item.estado ?? 'pendiente';
    insert.run(item.id, item.texto, proyecto ? proyectoSuelto(db, proyecto) : null, estado, i, item.creado_en, item.actualizado_en,
      estado === 'hecho' ? item.actualizado_en : null);
  }));
  renameSync(file, `${file}.importado`);
}

export function openDb(dataDir) {
  mkdirSync(path.join(dataDir, 'blobs'), { recursive: true });
  // Ahí quedan los recursos mientras se suben por partes.
  mkdirSync(path.join(dataDir, 'notas', 'recursos'), { recursive: true });
  // Y los adjuntos grandes del tablero.
  mkdirSync(path.join(dataDir, 'subidas'), { recursive: true });
  const db = new DatabaseSync(path.join(dataDir, 'pendientes.db'));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
  const { user_version: version } = db.prepare('PRAGMA user_version').get();
  for (let next = version; next < MIGRACIONES.length; next++) {
    transaction(db, () => {
      MIGRACIONES[next](db);
      db.exec(`PRAGMA user_version = ${next + 1}`);
    });
  }
  importarJson(db, dataDir);
  adoptarArchivosSueltos(db, dataDir);
  return db;
}

// La hora de `ms` en `zona` y el instante en que empezó ese día allí (a medianoche).
function enZona(ms, zona) {
  const partes = Object.fromEntries(new Intl.DateTimeFormat('en-US', {
    timeZone: zona, hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(ms).map(({ type, value }) => [type, Number(value)]));
  const desfase = Date.UTC(partes.year, partes.month - 1, partes.day, partes.hour, partes.minute, partes.second) - Math.floor(ms / 1000) * 1000;
  return { hora: partes.hour, medianoche: Date.UTC(partes.year, partes.month - 1, partes.day) - desfase };
}

function hashDeArchivoSync(ruta) {
  const hash = createHash('sha256');
  const trozo = Buffer.alloc(1024 * 1024);
  const fd = openSync(ruta, 'r');
  try {
    for (let leidos; (leidos = readSync(fd, trozo, 0, trozo.length, null)) > 0;) hash.update(trozo.subarray(0, leidos));
  } finally {
    closeSync(fd);
  }
  return hash.digest('hex');
}

async function hashDeArchivo(ruta) {
  const hash = createHash('sha256');
  for await (const trozo of createReadStream(ruta)) hash.update(trozo);
  return hash.digest('hex');
}

// Lo guardado antes de v10, un archivo por fila (imagenes/<id>, archivos/<id>, notas/imagenes/<id> y
// notas/recursos/<id>), pasa a guardarse por contenido. Primero el blob (un enlace, sin copiar), después la fila y al
// final se borra el viejo: si se corta a la mitad, la próxima vez sigue donde quedó.
function adoptarArchivosSueltos(db, dataDir) {
  const carpetas = { imagenes: ['imagenes'], archivos: ['archivos'], nota_imagenes: ['notas', 'imagenes'], recursos: ['notas', 'recursos'] };
  for (const [tabla, carpeta] of Object.entries(carpetas)) {
    const completos = { recursos: ' AND subido = tamano', archivos: ' AND subido IS NULL' }[tabla] ?? '';
    const filas = db.prepare(`SELECT id FROM ${tabla} WHERE sha256 IS NULL${completos}`).all();
    for (const { id } of filas) {
      const viejo = path.join(dataDir, ...carpeta, id);
      if (!existsSync(viejo)) continue;
      const hash = hashDeArchivoSync(viejo);
      const blob = path.join(dataDir, 'blobs', hash);
      if (!existsSync(blob)) {
        try {
          linkSync(viejo, blob);
        } catch {
          copyFileSync(viejo, blob);
        }
      }
      db.prepare(`UPDATE ${tabla} SET sha256 = ? WHERE id = ?`).run(hash, id);
      unlinkSync(viejo);
    }
  }
}

// Todos los métodos que tocan pendientes, proyectos u organizaciones reciben `yo`: el id del perfil
// que pregunta, o null si entró con la cuenta del equipo. Lo que no puede ver se trata como inexistente.
// `alTocarle(traspaso)`: cuando termina una parte de un trabajo y a otra parte ya le toca (para que la IA escriba el traspaso).
function createRepo(db, dataDir, graciaImagenesMs, { alTocarle = () => {} } = {}) {
  const pendiente = (yo, id) => pendienteFila(db.prepare(`SELECT ${COLUMNAS_PENDIENTE} FROM pendientes WHERE id = ? AND ${PENDIENTE_VISIBLE}`).get(id, yo));

  // Las observaciones con quién las pidió: de cada mensaje de origen, su autor, cuándo y su texto (de los que siguen ahí).
  function conOrigen(filas) {
    const mensaje = db.prepare('SELECT id, perfil_id, autor, texto, creado_en FROM comentarios WHERE id = ?');
    return filas.map(observacionFila).map((o) => ({ ...o, origen: o.mensajes.map((id) => fila(mensaje.get(id))).filter(Boolean) }));
  }
  const observacionVisible = (yo, id) => conOrigen([db.prepare(`${SELECT_OBSERVACION} WHERE o.id = ?
      AND o.pendiente_id IN (SELECT id FROM pendientes WHERE ${PENDIENTE_VISIBLE})`).get(id, yo)].filter(Boolean))[0] ?? null;

  // Lo que respondió la IA (ver revisarObservaciones), sobre lo que hay ahora en la base: si mientras pensaba una persona
  // decidió algo, eso se respeta. Cada observación de la respuesta es una que ya estaba (por su alias o por tener el mismo
  // título) o una nueva, que solo se anota si sale de algún mensaje posterior a Hecho.
  // - Las que maneja la IA (abiertas o resueltas sin decisión de una persona) toman el estado que dice la IA; si un pendiente
  //   de los creados a partir de este la cubre, quedan derivadas a él.
  // - Las que decidió una persona (o ya derivadas) solo suman mensajes; si alguien la vuelve a pedir después de esa
  //   decisión, una descartada o resuelta se reabre.
  // Se le avisa al responsable de las nuevas y las reabiertas.
  function aplicarObservaciones(id, lista, { mensajePorAlias, aliasDeObservacion, derivados, personas, hasta }) {
    const normal = (valor) => String(valor ?? '').normalize('NFD').replace(/\p{M}/gu, '').trim().replace(/^@/, '').toLocaleLowerCase('es');
    const perfilDe = (nombre) => (nombre && personas.find((p) => normal(p.nombre) === normal(nombre))?.id) ?? null;
    const ahora = new Date().toISOString();
    return transaction(db, () => {
      const item = db.prepare('SELECT id, texto, estado, perfil_id, hecho_en FROM pendientes WHERE id = ?').get(id);
      if (!item) return null;
      const actuales = new Map(db.prepare('SELECT * FROM observaciones WHERE pendiente_id = ?').all(id).map((row) => [row.id, { ...row }]));
      const cambios = { nuevas: [], reabiertas: [], resueltas: [] };
      const actualizar = db.prepare(`UPDATE observaciones SET estado = ?, detalle = ?, perfil_id = ?, mensajes = ?, motivo = ?, resuelta_con = ?,
        derivado_id = ?, decidido_por = ?, decidido_en = ?, actualizado_en = ? WHERE id = ?`);
      const insertar = db.prepare(`INSERT INTO observaciones (id, pendiente_id, titulo, detalle, perfil_id, mensajes, estado, motivo, resuelta_con,
        derivado_id, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
      for (const propuesta of lista) {
        const mensajes = propuesta.mensajes.map((alias) => mensajePorAlias.get(alias)).filter(Boolean);
        const derivado = propuesta.estado === 'en_pendiente' ? derivados.find((d) => d.numero === propuesta.pendiente) : null;
        const estadoIA = derivado ? 'derivada' : propuesta.estado === 'resuelta' ? 'resuelta' : 'abierta';
        const resueltaCon = estadoIA === 'resuelta' ? mensajePorAlias.get(propuesta.resuelta_en)?.id ?? null : null;
        const motivo = estadoIA === 'abierta' ? null : propuesta.motivo;
        const porAlias = propuesta.existente && aliasDeObservacion.get(propuesta.existente);
        const actual = (porAlias && actuales.get(porAlias.id))
          ?? [...actuales.values()].find((o) => normal(o.titulo) === normal(propuesta.titulo));
        if (actual) {
          const antes = JSON.parse(actual.mensajes);
          const agregados = mensajes.filter((m) => !antes.includes(m.id));
          const siguiente = {
            ...actual,
            mensajes: JSON.stringify([...antes, ...agregados.map((m) => m.id)]),
            detalle: actual.detalle ?? propuesta.detalle,
            perfil_id: actual.perfil_id ?? perfilDe(propuesta.responsable),
          };
          if (actual.decidido_por || actual.estado === 'derivada') {
            const decidido = actual.decidido_en ?? actual.actualizado_en;
            const otraVez = estadoIA === 'abierta' && agregados.some((m) => m.creado_en > decidido);
            if (otraVez && actual.estado !== 'derivada') {
              Object.assign(siguiente, { estado: 'abierta', motivo: null, resuelta_con: null, decidido_por: null, decidido_en: null });
              cambios.reabiertas.push(actual.titulo);
            }
          } else {
            if (estadoIA !== actual.estado) {
              if (estadoIA === 'abierta') cambios.reabiertas.push(actual.titulo);
              else if (estadoIA === 'resuelta') cambios.resueltas.push(actual.titulo);
            }
            Object.assign(siguiente, { estado: estadoIA, motivo, resuelta_con: resueltaCon, derivado_id: derivado?.id ?? null });
          }
          const campos = ['estado', 'detalle', 'perfil_id', 'mensajes', 'motivo', 'resuelta_con', 'derivado_id', 'decidido_por', 'decidido_en'];
          if (campos.some((campo) => siguiente[campo] !== actual[campo])) {
            actualizar.run(...campos.map((campo) => siguiente[campo]), ahora, actual.id);
            actuales.set(actual.id, { ...siguiente, actualizado_en: ahora });
          }
          continue;
        }
        if (!mensajes.some((m) => m.creado_en >= item.hecho_en)) continue;
        const nueva = {
          id: randomUUID(), titulo: propuesta.titulo.slice(0, MAX_TEXTO), detalle: propuesta.detalle, perfil_id: perfilDe(propuesta.responsable),
          mensajes: JSON.stringify(mensajes.map((m) => m.id)), estado: estadoIA, motivo, resuelta_con: resueltaCon, derivado_id: derivado?.id ?? null,
          decidido_por: null, decidido_en: null, actualizado_en: ahora,
        };
        insertar.run(nueva.id, id, nueva.titulo, nueva.detalle, nueva.perfil_id, nueva.mensajes, nueva.estado, nueva.motivo, nueva.resuelta_con,
          nueva.derivado_id, ahora, ahora);
        actuales.set(nueva.id, nueva);
        if (estadoIA === 'abierta') cambios.nuevas.push(nueva.titulo);
      }
      if (hasta) db.prepare('UPDATE pendientes SET observado_hasta = ? WHERE id = ?').run(hasta, id);
      if (cambios.nuevas.length || cambios.reabiertas.length || cambios.resueltas.length) {
        const avisar = cambios.nuevas.length || cambios.reabiertas.length ? [item.perfil_id] : [];
        registrar({ perfil_id: null, nombre: 'IA' }, item, 'observaciones', cambios, avisar);
      }
      return conOrigen(db.prepare(`${SELECT_OBSERVACION} WHERE o.pendiente_id = ? ORDER BY o.creado_en, o.rowid`).all(id));
    });
  }
  const etiqueta = (id) => fila(db.prepare('SELECT id, nombre, color, creado_en FROM etiquetas WHERE id = ?').get(id));
  const perfil = (id) => perfilFila(db.prepare(`${SELECT_PERFIL} WHERE id = ?`).get(id));
  const organizacion = (yo, id) => organizacionFila(db.prepare(`${SELECT_ORGANIZACION} WHERE id = ? AND id IN (${ORGANIZACIONES_VISIBLES})`).get(id, yo));
  const proyecto = (yo, id) => proyectoFila(db.prepare(`${SELECT_PROYECTO} WHERE id = ? AND id IN (${PROYECTOS_VISIBLES})`).get(id, yo));
  const sinProyectoDe = (organizacionId) => proyectoFila(db.prepare(`${SELECT_PROYECTO} WHERE organizacion_id = ? AND sin_proyecto = 1`).get(organizacionId));
  // Lo que se crea sin decir el proyecto: el «Sin proyecto» de la empresa del equipo (la más antigua que ven todos).
  // Con null queda sin organización, a propósito.
  const proyectoAlCrear = ({ proyecto_id: proyectoId }) => (proyectoId !== undefined ? proyectoId
    : db.prepare(`SELECT pr.id FROM proyectos pr JOIN organizaciones o ON o.id = pr.organizacion_id
        WHERE pr.sin_proyecto = 1 AND o.compartida = 1 AND o.solo_involucrados = 0 ORDER BY o.creado_en, o.rowid LIMIT 1`).get()?.id ?? null);

  // Si el pendiente está en una organización que no ve todo el equipo (privada o solo involucrados), su id; si no, null.
  const privadoDe = (pendienteId) => db.prepare(`SELECT o.id FROM pendientes p JOIN proyectos pr ON pr.id = p.proyecto_id
    JOIN organizaciones o ON o.id = pr.organizacion_id WHERE p.id = ? AND (o.compartida = 0 OR o.solo_involucrados = 1)`).get(pendienteId)?.id ?? null;
  const veElPendiente = (perfilId, pendienteId) => Boolean(db.prepare(`SELECT 1 FROM pendientes WHERE id = ? AND ${PENDIENTE_VISIBLE}`).get(pendienteId, perfilId));

  // El historial guarda nombres y no solo ids: así se sigue leyendo aunque el perfil o el proyecto ya no existan.
  const nombreDePerfil = (id) => (id ? db.prepare('SELECT nombre FROM perfiles WHERE id = ?').get(id)?.nombre ?? null : null);
  function etiquetaDeProyecto(id) {
    const row = id && db.prepare('SELECT pr.nombre, o.nombre AS organizacion FROM proyectos pr LEFT JOIN organizaciones o ON o.id = pr.organizacion_id WHERE pr.id = ?').get(id);
    return row ? (row.organizacion ? `${row.organizacion} › ${row.nombre}` : row.nombre) : null;
  }

  // "@Diego" (sin importar mayúsculas) menciona a Diego; "@Diegoxx" no menciona a nadie.
  const menciona = (texto, nombre) => new RegExp(`@${nombre.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\p{L}\\p{N}_])`, 'iu').test(texto);
  const mencionadosEn = (texto) => db.prepare('SELECT id, nombre FROM perfiles').all().filter((p) => menciona(texto, p.nombre)).map((p) => p.id);
  // Quienes están en la conversación de un pendiente: escribieron en su chat, los mencionaron en él (@) o la IA les avisó
  // de un mensaje (y no se deshizo). Les llegan los mensajes siguientes aunque no los vuelvan a etiquetar.
  const participantesDe = (pendienteId) => {
    const ids = new Set(db.prepare('SELECT DISTINCT perfil_id FROM comentarios WHERE pendiente_id = ? AND perfil_id IS NOT NULL').all(pendienteId)
      .map((row) => row.perfil_id));
    for (const { datos } of db.prepare("SELECT datos FROM actividad WHERE pendiente_id = ? AND tipo IN ('comentario', 'aviso_ia') AND datos IS NOT NULL")
      .all(pendienteId)) {
      for (const id of JSON.parse(datos).menciones ?? []) ids.add(id);
    }
    return [...ids].filter((id) => db.prepare("SELECT 1 FROM perfiles WHERE id = ? AND tipo = 'persona'").get(id));
  };
  const normalizarNombre = (nombre) => String(nombre ?? '').normalize('NFD').replace(/\p{M}/gu, '').trim().replace(/^@/, '').toLocaleLowerCase('es');

  // Anota un cambio en el historial y avisa a los perfiles de `avisar`, salvo a quien lo hizo.
  // De un pendiente que no ve todo el equipo solo se avisa a quien lo ve.
  // La campana avisa por tres cosas: te asignan algo, te mencionan con @ (una vez por mención; responder a tu mensaje
  // cuenta como mencionarte) o alguien más cambia un pendiente que creaste.
  function registrar(quien, item, tipo, datos = null, avisar = []) {
    const id = randomUUID();
    const privado = privadoDe(item.id);
    const ahora = new Date().toISOString();
    db.prepare(`INSERT INTO actividad (id, pendiente_id, texto_pendiente, perfil_id, autor, via, tipo, datos, privado_de, creado_en)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
      .run(id, item.id, item.texto, quien.perfil_id, quien.nombre, quien.via?.nombre ?? null, tipo, datos && JSON.stringify(datos), privado, ahora);
    const avisarA = db.prepare('INSERT INTO notificaciones (id, perfil_id, actividad_id, leida_en, creado_en) SELECT ?, id, ?, NULL, ? FROM perfiles WHERE id = ?');
    // Lo que un agente hace por alguien también se le avisa a esa persona (y no al agente, que fue quien lo hizo).
    const elQueLoHizo = quien.via?.id ?? quien.perfil_id;
    for (const perfilId of new Set(quien.via ? [...avisar, quien.perfil_id] : avisar)) {
      if (perfilId && perfilId !== elQueLoHizo && (!privado || veElPendiente(perfilId, item.id))) avisarA.run(randomUUID(), id, ahora, perfilId);
    }
    return id;
  }

  // Si la descripción nueva menciona a alguien que antes no estaba, se le avisa (una entrada propia en el historial);
  // si no, se anota como una edición más.
  function anotarDescripcion(quien, item, antes = null, despues = null) {
    const nuevas = [...mencionesDeDescripcion(despues)]
      .filter((id) => !mencionesDeDescripcion(antes).has(id) && id !== quien.perfil_id && perfil(id));
    if (nuevas.length > 0) return registrar(quien, item, 'descripcion', { menciones: nuevas }, [...nuevas, item.creado_por]);
    anotarEdicion(quien, item);
  }

  // Los últimos 50 avisos de `yo`; con `agenteId`, los últimos 50 que ese agente también puede ver.
  function ultimosAvisos(yo, agenteId = null) {
    return db.prepare(`SELECT n.id AS notificacion_id, n.leida_en, a.id, a.pendiente_id, a.texto_pendiente, a.perfil_id, a.autor, a.via,
        a.tipo, a.datos, a.creado_en
      FROM notificaciones n JOIN actividad a ON a.id = n.actividad_id
      WHERE n.perfil_id = ? AND ${ACTIVIDAD_VISIBLE} ${agenteId ? `AND ${ACTIVIDAD_VISIBLE}` : ''}
      ORDER BY n.creado_en DESC, n.rowid DESC LIMIT 50`).all(yo, yo, yo, ...(agenteId ? [agenteId, agenteId] : []))
      .map(({ notificacion_id: id, leida_en: leidaEn, ...actividad }) => ({ id, leida: leidaEn !== null, actividad: actividadFila(actividad) }));
  }

  // Varias ediciones seguidas de la misma persona quedan en una sola entrada (no en la de una mención, que es un aviso).
  function anotarEdicion(quien, item) {
    const ultima = db.prepare('SELECT id, perfil_id, autor, via, tipo, datos, creado_en FROM actividad WHERE pendiente_id = ? ORDER BY creado_en DESC, rowid DESC LIMIT 1')
      .get(item.id);
    const mia = ultima?.perfil_id === quien.perfil_id && ultima?.autor === quien.nombre
      && (ultima?.via ?? null) === (quien.via?.nombre ?? null)
      // Si la persona ya leyó el aviso de lo que el agente hizo en su nombre, lo siguiente se le avisa de nuevo.
      && !(quien.via && db.prepare('SELECT 1 FROM notificaciones WHERE actividad_id = ? AND perfil_id = ? AND leida_en IS NOT NULL').get(ultima.id, quien.perfil_id));
    const hace = ultima ? Date.now() - Date.parse(ultima.creado_en) : Infinity;
    if (mia && ultima.tipo === 'creado' && hace < DESCRIBIR_AL_CREAR_MS) return;
    if (mia && ultima.tipo === 'descripcion' && !ultima.datos && hace < UNIR_DESCRIPCION_MS) {
      db.prepare('UPDATE actividad SET creado_en = ?, texto_pendiente = ? WHERE id = ?').run(new Date().toISOString(), item.texto, ultima.id);
    } else {
      registrar(quien, item, 'descripcion', null, [item.creado_por]);
    }
  }

  // Cada cambio le avisa a quien lo creó; al reasignar, también a quien lo recibe.
  function anotarCambios(quien, antes, despues, changes) {
    const interesados = [despues.creado_por];
    if (despues.texto !== antes.texto) registrar(quien, despues, 'texto', { de: antes.texto, a: despues.texto }, interesados);
    if (despues.estado !== antes.estado) registrar(quien, despues, 'estado', { de: antes.estado, a: despues.estado }, interesados);
    if (despues.perfil_id !== antes.perfil_id) {
      registrar(quien, despues, 'asignado', { de: nombreDePerfil(antes.perfil_id), a: nombreDePerfil(despues.perfil_id), a_id: despues.perfil_id },
        [despues.perfil_id, despues.creado_por]);
    }
    if (despues.proyecto_id !== antes.proyecto_id) {
      registrar(quien, despues, 'proyecto', { de: etiquetaDeProyecto(antes.proyecto_id), a: etiquetaDeProyecto(despues.proyecto_id) }, interesados);
    }
    if (despues.area_id !== antes.area_id) registrar(quien, despues, 'area', { de: nombreDeArea(antes.area_id), a: nombreDeArea(despues.area_id) }, interesados);
    if ('descripcion' in changes && changes.descripcion !== antes.descripcion) anotarDescripcion(quien, despues, antes.descripcion, changes.descripcion);
    if (despues.tipo !== antes.tipo) registrar(quien, despues, 'tipo', { de: antes.tipo, a: despues.tipo }, interesados);
    // Marcarlo urgente le avisa (y le suena) a su responsable; el resto solo queda en el historial.
    if ('urgente_en' in antes && Boolean(despues.urgente_en) !== Boolean(antes.urgente_en)) {
      registrar(quien, despues, 'urgente', { urgente: Boolean(despues.urgente_en) }, despues.urgente_en ? [despues.perfil_id] : []);
    }
    if ('recordar_en' in antes && (despues.recordar_en ?? null) !== (antes.recordar_en ?? null)) registrar(quien, despues, 'recordar', { en: despues.recordar_en });
    if ('fecha_limite' in antes && (despues.fecha_limite ?? null) !== (antes.fecha_limite ?? null)) {
      registrar(quien, despues, 'fecha_limite', { de: antes.fecha_limite ?? null, a: despues.fecha_limite ?? null }, [despues.perfil_id]);
    }
    const agregadas = despues.etiquetas.filter((id) => !antes.etiquetas.includes(id));
    const quitadas = antes.etiquetas.filter((id) => !despues.etiquetas.includes(id));
    if (agregadas.length || quitadas.length) {
      const nombres = (ids) => ids.map((id) => etiqueta(id)?.nombre).filter(Boolean);
      registrar(quien, despues, 'etiquetas', { agregadas: nombres(agregadas), quitadas: nombres(quitadas) }, interesados);
    }
    anotarRevisores(quien, despues, antes.revisores);
  }

  // Elegir revisores queda en el historial; a quien se suma le llega el aviso, para que sepa que le tocará revisarlo.
  function anotarRevisores(quien, item, antes = []) {
    const agregados = item.revisores.filter((id) => !antes.includes(id));
    const quitados = antes.filter((id) => !item.revisores.includes(id));
    if (!agregados.length && !quitados.length) return;
    registrar(quien, item, 'revisores', {
      agregados: agregados.map(nombreDePerfil),
      agregados_ids: agregados,
      quitados: quitados.map(nombreDePerfil),
    }, [...agregados, item.creado_por]);
  }

  // Los revisores se reemplazan completos. Tienen que ser perfiles que existen.
  function ponerRevisores(pendienteId, revisores) {
    if (revisores.some((id) => !perfil(id))) throw httpError(422, 'revisores_invalidos');
    db.prepare('DELETE FROM pendiente_revisores WHERE pendiente_id = ?').run(pendienteId);
    const insertar = db.prepare('INSERT INTO pendiente_revisores (pendiente_id, perfil_id) VALUES (?, ?)');
    for (const perfilId of revisores) insertar.run(pendienteId, perfilId);
  }

  // Deja los pedidos de revisión (uno por revisor) y el mensaje del chat que los menciona; avisa a cada uno.
  function pedirRevisionA(quien, item, revisores, nota) {
    const ahora = new Date().toISOString();
    const pedir = db.prepare(`INSERT INTO revisiones (pendiente_id, revisor_id, pedido_por, pedido_en) VALUES (?, ?, ?, ?)
      ON CONFLICT (pendiente_id, revisor_id) DO UPDATE SET pedido_por = excluded.pedido_por, pedido_en = excluded.pedido_en, abierto_en = NULL`);
    for (const revisor of revisores) pedir.run(item.id, revisor, quien.perfil_id, ahora);
    const nombres = revisores.map(nombreDePerfil);
    const texto = `${nombres.map((nombre) => `@${nombre}`).join(' ')} ¿lo ${revisores.length > 1 ? 'revisan' : 'revisas'}?${nota ? `\n${nota}` : ''}`;
    // El mensaje lleva la misma hora que los pedidos: borrarlo los cancela.
    const comentarioId = randomUUID();
    db.prepare('INSERT INTO comentarios (id, pendiente_id, perfil_id, autor, via, texto, respuesta_a, revision, creado_en) VALUES (?, ?, ?, ?, ?, ?, NULL, 1, ?)')
      .run(comentarioId, item.id, quien.perfil_id, quien.nombre, quien.via?.nombre ?? null, texto, ahora);
    registrar(quien, item, 'revision', { revisores: nombres, revisores_ids: revisores, comentario_id: comentarioId, ...(nota && { nota }) }, revisores);
  }

  // Al llegar a Hecho (desde el detalle, arrastrándolo o al crearlo ahí) se les pide revisarlo a sus revisores, a nombre
  // de quien lo movió: a todos menos a él mismo y a quien no lo puede ver. Cada vez que vuelve a Hecho, de nuevo.
  function pedirRevisionAlTerminar(quien, pendienteId) {
    const item = pendienteFila(db.prepare(`SELECT ${COLUMNAS_PENDIENTE} FROM pendientes WHERE id = ?`).get(pendienteId));
    if (!item || item.estado !== 'hecho') return;
    const loVe = db.prepare(`SELECT 1 FROM pendientes WHERE id = ? AND ${PENDIENTE_VISIBLE}`);
    const revisores = item.revisores.filter((id) => id !== quien.perfil_id && loVe.get(pendienteId, id));
    if (revisores.length) pedirRevisionA(quien, item, revisores, null);
  }

  // Las etiquetas de un pendiente se reemplazan completas. Los ids deben ser de etiquetas que existen.
  function ponerEtiquetas(pendienteId, etiquetas) {
    if (etiquetas.some((id) => !etiqueta(id))) throw httpError(422, 'etiquetas_invalidas');
    db.prepare('DELETE FROM pendiente_etiquetas WHERE pendiente_id = ?').run(pendienteId);
    const insertar = db.prepare('INSERT INTO pendiente_etiquetas (pendiente_id, etiqueta_id) VALUES (?, ?)');
    for (const etiquetaId of etiquetas) insertar.run(pendienteId, etiquetaId);
  }

  function verificarPerfil(perfilId) {
    if (perfilId && !perfil(perfilId)) throw httpError(422, 'perfil_invalido');
  }

  function verificarProyecto(yo, proyectoId) {
    if (proyectoId && !proyecto(yo, proyectoId)) throw httpError(422, 'proyecto_invalido');
  }

  // Partes: un pendiente puede ser parte de otro que se ve, de un solo nivel (el padre no es parte de nada y una parte no
  // tiene partes).
  function verificarPadre(yo, id, padreId) {
    if (!padreId) return;
    const padre = padreId === id ? null : pendiente(yo, padreId);
    if (!padre) throw httpError(422, 'padre_invalido');
    if (padre.padre_id) throw httpError(422, 'padre_es_parte');
    if (id && db.prepare('SELECT 1 FROM pendientes WHERE padre_id = ? LIMIT 1').get(id)) throw httpError(422, 'tiene_partes');
    if (id && db.prepare('SELECT 1 FROM esperas WHERE (pendiente_id = :id AND espera_a_id = :padreId) OR (pendiente_id = :padreId AND espera_a_id = :id)')
      .get({ id, padreId })) throw httpError(422, 'espera_a_su_padre');
  }

  // Lo que pasa con el padre cuando una parte se mueve: la primera que empieza lo pasa a Haciendo y, cuando terminan
  // todas, se le avisa a su responsable y a quien lo creó que ya puede cerrarlo (no se cierra solo: pasa por su revisión).
  function seguirPadre(quien, padreId, { termino = false } = {}) {
    if (!padreId) return;
    const padre = pendienteFila(db.prepare(`SELECT ${COLUMNAS_PENDIENTE} FROM pendientes WHERE id = ?`).get(padreId));
    if (!padre || padre.partes_total === 0 || padre.estado === 'hecho') return;
    const empezo = db.prepare("SELECT 1 FROM pendientes WHERE padre_id = ? AND estado <> 'pendiente' LIMIT 1").get(padreId);
    if (padre.estado === 'pendiente' && empezo) {
      db.prepare("UPDATE pendientes SET estado = 'haciendo', actualizado_en = ? WHERE id = ?").run(new Date().toISOString(), padreId);
      registrar(quien, padre, 'estado', { de: 'pendiente', a: 'haciendo', por_partes: true });
    }
    if (termino && padre.partes_hechas === padre.partes_total) {
      registrar(quien, padre, 'partes_terminadas', { total: padre.partes_total }, [padre.perfil_id, padre.creado_por]);
    }
  }

  // En el historial del padre queda qué partes se le sumaron o se le quitaron (sin avisar a nadie).
  function anotarParte(quien, padreId, parte, quitada) {
    const padre = padreId && pendienteFila(db.prepare(`SELECT ${COLUMNAS_PENDIENTE} FROM pendientes WHERE id = ?`).get(padreId));
    if (padre) registrar(quien, padre, 'parte', { numero: parte.numero, texto: parte.texto, ...(quitada && { quitada: true }) });
  }

  // A quiénes espera uno: la lista completa. Tienen que verse (los que ya estaban y no se ven se quedan como estaban), no
  // ser él mismo, ni su padre ni sus partes (el padre ya termina después de ellas), ni cerrar un círculo.
  function ponerEsperas(yo, id, ids) {
    const antes = db.prepare('SELECT espera_a_id AS id FROM esperas WHERE pendiente_id = ?').all(id).map((row) => row.id);
    const escondidas = antes.filter((otro) => !pendiente(yo, otro));
    const despues = [...new Set([...ids, ...escondidas])];
    const item = db.prepare('SELECT padre_id FROM pendientes WHERE id = ?').get(id);
    for (const otro of ids) {
      if (antes.includes(otro)) continue;
      const esperado = pendiente(yo, otro);
      if (!esperado || otro === id) throw httpError(422, 'espera_invalida');
      if (otro === item.padre_id || esperado.padre_id === id) throw httpError(422, 'espera_a_su_padre');
    }
    db.prepare('DELETE FROM esperas WHERE pendiente_id = ?').run(id);
    const insertar = db.prepare('INSERT INTO esperas (pendiente_id, espera_a_id) VALUES (?, ?)');
    for (const otro of despues) insertar.run(id, otro);
    verificarSinCirculo(id);
    return { agregadas: despues.filter((otro) => !antes.includes(otro)), quitadas: antes.filter((otro) => !despues.includes(otro)) };
  }
  function verificarSinCirculo(id) {
    const circulo = db.prepare(`WITH RECURSIVE cadena(id) AS (
        SELECT espera_a_id FROM esperas WHERE pendiente_id = :id
        UNION SELECT e.espera_a_id FROM esperas e JOIN cadena c ON e.pendiente_id = c.id)
      SELECT 1 FROM cadena WHERE id = :id LIMIT 1`).get({ id });
    if (circulo) throw httpError(422, 'espera_circular');
  }
  // Nombres para el historial: de lo que es de una organización que no ve todo el equipo, solo si el pendiente es de la misma.
  const seCuentaEn = (otroId, id) => [null, privadoDe(id)].includes(privadoDe(otroId));
  function anotarEsperas(quien, item, { agregadas, quitadas }) {
    if (!agregadas.length && !quitadas.length) return;
    const numeros = (ids) => ids.filter((otro) => seCuentaEn(otro, item.id))
      .map((otro) => db.prepare('SELECT numero FROM pendientes WHERE id = ?').get(otro)?.numero).filter(Boolean);
    registrar(quien, item, 'espera', { agregadas: numeros(agregadas), quitadas: numeros(quitadas) });
  }

  // Quiénes están en espera de alguno de estos, para avisarles si al terminar (o borrarse) ya no esperan a nadie.
  function enEsperaDe(ids) {
    const esperan = db.prepare('SELECT pendiente_id AS id FROM esperas WHERE espera_a_id = ?');
    return new Set(ids.flatMap((id) => esperan.all(id).map((row) => row.id)));
  }
  // A los que ya no esperan a nadie les toca: se le avisa a su responsable (si no tiene, al responsable del trabajo del
  // que es parte y a quien lo creó, para que lo asignen). `terminado`: lo último que esperaban, que solo se nombra en el
  // historial de quien lo puede saber. Si es una parte de un trabajo, la IA le escribe después el traspaso (alTocarle).
  function avisarQueLesToca(quien, candidatos, terminado) {
    for (const id of candidatos) {
      const item = pendienteFila(db.prepare(`SELECT ${COLUMNAS_PENDIENTE} FROM pendientes WHERE id = ?`).get(id));
      if (!item || item.estado === 'hecho' || enEspera(item)) continue;
      const seNombra = Boolean(terminado && seCuentaEn(terminado.id, id));
      const datos = seNombra ? { numero: terminado.numero, texto: terminado.texto } : {};
      const padre = item.padre_id && db.prepare('SELECT perfil_id, creado_por FROM pendientes WHERE id = ?').get(item.padre_id);
      const avisar = item.perfil_id ? [item.perfil_id] : padre ? [padre.perfil_id, padre.creado_por] : [];
      const actividadId = registrar(quien, item, 'ya_te_toca', { ...datos, ...(!item.perfil_id && padre && { sin_responsable: true }) }, avisar);
      if (item.padre_id && seNombra) alTocarle({ siguiente_id: id, terminado_id: terminado.id, actividad_id: actividadId, avisados: avisar });
    }
  }

  // Lo que la IA tiene que saber de las partes de un pendiente: de qué funcionalidad es parte y las otras, o las suyas, con
  // su estado, responsable, fecha límite y a quién esperan. Solo lo que puede ver cualquiera que vea este pendiente (lo que
  // la IA escribe queda en su chat).
  function partesParaIA(item) {
    const nombresDeEstado = { pendiente: 'Por hacer', haciendo: 'Haciendo', hecho: 'Hecho' };
    const espera = (p) => p.espera_a.filter((e) => !e.hecha).map((e) => (e.numero ? `#${e.numero}` : 'otro pendiente')).join(', ');
    const datosDe = (p) => [
      nombresDeEstado[p.estado],
      nombreDePerfil(p.perfil_id) ?? 'sin responsable',
      p.fecha_limite && `para el ${p.fecha_limite}`,
      enEspera(p) && `en espera de ${espera(p)}`,
    ].filter(Boolean).join('; ');
    const partesDe = (padreId) => db.prepare(`SELECT ${COLUMNAS_PENDIENTE} FROM pendientes WHERE padre_id = ? ORDER BY orden_parte IS NULL, orden_parte, numero`).all(padreId)
      .map(pendienteFila).filter((p) => p.id !== item.id && seCuentaEn(p.id, item.id))
      .slice(0, MAX_PARTES_PARA_IA).map((p) => `- #${p.numero} «${p.texto}» (${datosDe(p)})`);
    const suyo = [
      ...(item.fecha_limite ? [`Fecha límite: ${item.fecha_limite}`] : []),
      ...(enEspera(item) ? [`En espera de: ${espera(item)}`] : []),
    ];
    if (item.padre_id && seCuentaEn(item.padre_id, item.id)) {
      const padre = db.prepare('SELECT numero, texto, estado FROM pendientes WHERE id = ?').get(item.padre_id);
      const otras = partesDe(item.padre_id);
      return [...suyo, `Es una parte de #${padre.numero} «${padre.texto}» (${nombresDeEstado[padre.estado]}).`,
        ...(otras.length ? ['Las otras partes de ese trabajo:', ...otras] : [])];
    }
    const partes = item.partes_total > 0 ? partesDe(item.id) : [];
    return [...suyo, ...(partes.length ? [`Ya está dividido en partes (${item.partes_hechas} de ${item.partes_total} hechas):`, ...partes] : [])];
  }
  const conTitulo = (lineas) => (lineas.length ? ['', 'Su lugar en el trabajo:', ...lineas] : []);
  // Lo que sale de un pendiente dividido, o de una de sus partes, es otra parte del mismo trabajo (si quien lo crea lo ve).
  function padreParaDerivado(yo, original) {
    const padreId = original.padre_id ?? (original.partes_total > 0 ? original.id : null);
    return padreId && pendiente(yo, padreId) ? { padre_id: padreId } : {};
  }

  const area = (id) => areaFila(db.prepare(`${SELECT_AREA} WHERE id = ?`).get(id));
  function verificarArea(areaId) {
    if (areaId && !area(areaId)) throw httpError(422, 'area_invalida');
  }
  // Los tipos que puede llevar un pendiente de esa área; sin área, los de siempre.
  const tiposDeArea = (areaId) => (areaId
    ? db.prepare('SELECT clave, descripcion, color FROM tipos_de_area WHERE area_id = ? ORDER BY posicion, creado_en').all(areaId)
    : TIPOS_CONVENCIONALES);
  const tipoDeArea = (areaId, tipo) => tipo == null || tiposDeArea(areaId).some((t) => t.clave === tipo);
  function verificarTipo(areaId, tipo) {
    if (!tipoDeArea(areaId, tipo)) throw httpError(422, 'tipo_invalido');
  }
  // Le agrega a un área los tipos de una plantilla que todavía no tiene.
  function ponerPlantilla(areaId, plantillaId) {
    const plantilla = PLANTILLAS_DE_TIPOS.find((p) => p.id === plantillaId);
    const ya = new Set(tiposDeArea(areaId).map((t) => t.clave));
    let posicion = db.prepare('SELECT COALESCE(MAX(posicion) + 1, 0) AS siguiente FROM tipos_de_area WHERE area_id = ?').get(areaId).siguiente;
    const ahora = new Date().toISOString();
    for (const tipo of plantilla.tipos) {
      if (ya.has(tipo.clave) || ya.size >= MAX_TIPOS_POR_AREA) continue;
      db.prepare('INSERT INTO tipos_de_area (id, area_id, clave, descripcion, color, posicion, creado_en) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(randomUUID(), areaId, tipo.clave, tipo.descripcion, tipo.color, posicion++, ahora);
      ya.add(tipo.clave);
    }
  }
  // El área (la primera por nombre) de una persona, o null si no está en ninguna.
  const areaDePerfil = (perfilId) => (perfilId
    ? db.prepare('SELECT a.id FROM area_miembros m JOIN areas a ON a.id = m.area_id WHERE m.perfil_id = ? ORDER BY a.nombre LIMIT 1').get(perfilId)?.id ?? null
    : null);
  const nombreDeArea = (id) => (id ? db.prepare('SELECT nombre FROM areas WHERE id = ?').get(id)?.nombre ?? null : null);

  // Un checklist diario, si quien pregunta lo ve (lo de un proyecto privado ajeno no existe para él), con cómo le fue en
  // sus últimos días: de cada pendiente que creó, cuántas casillas se marcaron y si quedó incumplido.
  function checklist(yo, id) {
    const row = checklistFila(db.prepare(`${SELECT_CHECKLIST} WHERE id = ? AND (proyecto_id IS NULL OR proyecto_id IN (${PROYECTOS_VISIBLES}))`).get(id, yo));
    if (!row) return null;
    const historial = db.prepare(`SELECT p.id AS pendiente_id, p.numero, p.fecha, p.estado, p.incumplido_en,
        (SELECT COUNT(*) FROM casillas c WHERE c.pendiente_id = p.id) AS total,
        (SELECT COUNT(*) FROM casillas c WHERE c.pendiente_id = p.id AND c.hecho_en IS NOT NULL) AS hechas
      FROM pendientes p WHERE p.checklist_id = ? ORDER BY p.fecha DESC LIMIT ?`).all(id, DIAS_DE_HISTORIAL_CHECKLIST).map(fila);
    return { ...row, historial };
  }
  // La etiqueta de los pendientes de un checklist: la que ya hay con ese nombre o, si alguien la borró, una nueva.
  function etiquetaDeChecklist() {
    const existente = db.prepare('SELECT id FROM etiquetas WHERE nombre = ? COLLATE NOCASE').get(ETIQUETA_DE_CHECKLIST);
    if (existente) return existente.id;
    const id = randomUUID();
    db.prepare('INSERT INTO etiquetas (id, nombre, color, creado_en) VALUES (?, ?, ?, ?)').run(id, ETIQUETA_DE_CHECKLIST, '#7C3AED', new Date().toISOString());
    return id;
  }
  // Las casillas de un checklist y de lo que cambia en él (perfiles, área, proyecto, revisores) se miran al guardarlo.
  function verificarChecklist(yo, changes) {
    verificarPerfil(changes.perfil_id);
    verificarArea(changes.area_id);
    verificarProyecto(yo, changes.proyecto_id);
    if (changes.revisores?.some((id) => !perfil(id))) throw httpError(422, 'revisores_invalidos');
  }
  const casillaConPendiente = (yo, id) => db.prepare(`SELECT c.id, c.pendiente_id, c.texto, c.hecho_en FROM casillas c
    JOIN pendientes ON pendientes.id = c.pendiente_id WHERE c.id = ? AND ${PENDIENTE_VISIBLE}`).get(id, yo);
  function ponerMiembrosDeArea(areaId, miembros) {
    const existentes = miembros.filter((id) => db.prepare('SELECT 1 FROM perfiles WHERE id = ?').get(id));
    if (existentes.length !== miembros.length) throw httpError(422, 'miembros_invalidos');
    db.prepare('DELETE FROM area_miembros WHERE area_id = ?').run(areaId);
    const insertar = db.prepare('INSERT INTO area_miembros (area_id, perfil_id) VALUES (?, ?)');
    for (const id of miembros) insertar.run(areaId, id);
  }

  // A quiénes va un anuncio: las personas del área, o todas si es para el equipo (los agentes no leen anuncios).
  // Las personas de esas áreas (sin áreas: todo el equipo).
  const destinatariosDe = (areaIds) => (areaIds.length
    ? db.prepare(`SELECT DISTINCT m.perfil_id AS id FROM area_miembros m JOIN perfiles p ON p.id = m.perfil_id
        WHERE m.area_id IN (${areaIds.map(() => '?').join(', ')}) AND p.tipo = 'persona'`).all(...areaIds)
    : db.prepare("SELECT id FROM perfiles WHERE tipo = 'persona'").all()).map((row) => row.id);
  const areasDeAnuncio = (row) => (row.areas ? JSON.parse(row.areas) : row.area_id ? [row.area_id] : []);
  const nombreDeAreas = (ids) => (ids.length ? ids.map(nombreDeArea).filter(Boolean).join(', ') : null);
  // Lo que se ve de un anuncio: quiénes deben leerlo (sin su autor), quiénes ya lo leyeron, y si es para `yo` y lo leyó.
  function anuncioFila(row, yo) {
    if (!row) return null;
    const areas = areasDeAnuncio(row);
    const destinatarios = destinatariosDe(areas).filter((id) => id !== row.perfil_id);
    const lecturas = db.prepare('SELECT perfil_id, leido_en FROM anuncio_lecturas WHERE anuncio_id = ? ORDER BY leido_en').all(row.id).map(fila)
      .filter((lectura) => destinatarios.includes(lectura.perfil_id));
    return {
      ...row,
      areas,
      fijado: Boolean(row.fijado),
      destinatarios,
      lecturas,
      para_mi: yo !== null && destinatarios.includes(yo),
      leido: yo === null || row.perfil_id === yo || lecturas.some((lectura) => lectura.perfil_id === yo),
    };
  }
  const anuncio = (yo, id) => anuncioFila(db.prepare(`${SELECT_ANUNCIO} WHERE id = ?`).get(id), yo);
  // La primera línea con texto, sin las marcas de Markdown del principio: lo que se ve en la campana y en el correo.
  const tituloDeAnuncio = (texto) => (texto.split('\n').map((linea) => linea.replace(/^[\s#>*\-]+/, '').trim()).find(Boolean) ?? texto).slice(0, 120);

  // Buzón. De una sugerencia anónima, quién la dejó no se muestra a nadie más que a esa persona.
  const SELECT_CONVERSACION = `SELECT id, tipo, titulo, clave, creado_por, anonima, area_id, organizacion_id, proyecto_id, estado, pendiente_id, creado_en, ultimo_en,
    (SELECT numero FROM pendientes p WHERE p.id = conversaciones.pendiente_id) AS pendiente_numero FROM conversaciones`;
  const SELECT_MENSAJE = `SELECT m.id, m.conversacion_id, m.tipo, m.perfil_id, m.autor, m.via, m.texto, m.respuesta_a, m.ia, m.creado_en,
    r.perfil_id AS respuesta_perfil_id, r.autor AS respuesta_autor, r.texto AS respuesta_texto
    FROM mensajes m LEFT JOIN mensajes r ON r.id = m.respuesta_a`;
  const ocultoDe = (conversacion) => (conversacion.anonima ? conversacion.creado_por : null);
  const membresia = (yo, id) => (yo ? db.prepare('SELECT leido_en, silenciada, archivada FROM conversacion_miembros WHERE conversacion_id = ? AND perfil_id = ?').get(id, yo) : null);
  const idsDeMiembros = (id) => db.prepare('SELECT perfil_id FROM conversacion_miembros WHERE conversacion_id = ?').all(id).map((row) => row.perfil_id);
  // Lo que dice un mensaje que es solo adjuntos: «📷 Foto», «📎 informe.pdf» o «📎 3 archivos».
  function resumenDeAdjuntos(mensajeId) {
    const adjuntos = db.prepare('SELECT nombre, tipo FROM mensaje_archivos WHERE mensaje_id = ? ORDER BY orden, rowid').all(mensajeId);
    if (adjuntos.length === 0) return '';
    if (adjuntos.length > 1) return adjuntos.every((a) => a.tipo.startsWith('image/')) ? `📷 ${adjuntos.length} fotos` : `📎 ${adjuntos.length} archivos`;
    return adjuntos[0].tipo.startsWith('image/') ? '📷 Foto' : `📎 ${adjuntos[0].nombre}`;
  }
  // Un mensaje como lo ve `yo`: el de quien dejó una sugerencia anónima sale sin su perfil (salvo para esa persona).
  function mensajeFila(row, conversacion, yo) {
    const oculto = ocultoDe(conversacion);
    const anonimo = (perfilId) => Boolean(oculto) && perfilId === oculto;
    const verPerfil = (perfilId) => (anonimo(perfilId) && perfilId !== yo ? null : perfilId);
    const iaDeMensaje = (ia) => ({ ...ia, pedida_por_id: verPerfil(ia.pedida_por_id), pedida_por: anonimo(ia.pedida_por_id) ? 'Anónimo' : ia.pedida_por });
    return {
      id: row.id,
      conversacion_id: row.conversacion_id,
      tipo: row.tipo,
      perfil_id: verPerfil(row.perfil_id),
      autor: anonimo(row.perfil_id) ? 'Anónimo' : row.autor,
      via: anonimo(row.perfil_id) ? null : row.via,
      anonimo: anonimo(row.perfil_id),
      // Solo en los de la IA: quién la llamó y qué hizo.
      ia: row.ia ? iaDeMensaje(JSON.parse(row.ia)) : null,
      mio: Boolean(yo) && row.perfil_id === yo,
      texto: row.texto,
      archivos: db.prepare('SELECT id, nombre, tipo, tamano FROM mensaje_archivos WHERE mensaje_id = ? ORDER BY orden, rowid').all(row.id).map(fila),
      reacciones: db.prepare(`SELECT r.emoji, r.perfil_id, p.nombre FROM mensaje_reacciones r JOIN perfiles p ON p.id = r.perfil_id
        WHERE r.mensaje_id = ? ORDER BY r.creado_en, r.rowid`).all(row.id).map(({ emoji, perfil_id: perfilId, nombre }) => ({
        emoji, perfil_id: verPerfil(perfilId), autor: anonimo(perfilId) ? 'Anónimo' : nombre, mia: Boolean(yo) && perfilId === yo,
      })),
      creado_en: row.creado_en,
      respuesta: row.respuesta_a
        ? row.respuesta_autor === null
          ? { id: row.respuesta_a, borrado: true }
          : {
            id: row.respuesta_a,
            perfil_id: verPerfil(row.respuesta_perfil_id),
            autor: anonimo(row.respuesta_perfil_id) ? 'Anónimo' : row.respuesta_autor,
            extracto: (row.respuesta_texto || resumenDeAdjuntos(row.respuesta_a)).slice(0, MAX_EXTRACTO),
          }
        : null,
    };
  }
  // Los grupos que lleva el tablero, dentro de cada organización: el general y el de cada área. Sus miembros y su nombre no
  // se tocan a mano. Su clave dice de quién es: organizacion:<id> u organizacion:<id>:area:<id>; el chat de cada quien con la
  // IA es ia:<perfil>.
  function grupoAutomatico({ tipo, clave }) {
    if (tipo !== 'grupo' || !clave) return { automatico: null, organizacion: null, color: null };
    if (clave.startsWith('ia:')) return { automatico: 'ia', organizacion: null, color: null };
    const [, organizacionId, , areaId] = clave.split(':');
    const organizacion = fila(db.prepare('SELECT id, nombre, color FROM organizaciones WHERE id = ?').get(organizacionId));
    const color = areaId ? db.prepare('SELECT color FROM areas WHERE id = ?').get(areaId)?.color : organizacion?.color;
    return { automatico: areaId ? 'area' : 'general', organizacion, color: color ?? null };
  }
  // Las personas de una organización. Una privada solo la ve su dueño: los demás involucrados no entran. Una que todavía no
  // tiene a nadie es de todos.
  function personasDeOrganizacion(o) {
    const todos = destinatariosDe([]);
    const miembros = JSON.parse(o.miembros);
    if (!o.compartida) return todos.filter((id) => id === o.duenio_id);
    return miembros.length === 0 && !o.solo_involucrados ? todos : todos.filter((id) => miembros.includes(id));
  }
  // Para quién es una sugerencia: «Mayugo», «Mayugo › Vendeizi», «Desarrollo» o, si es solo para algunas personas, cuántas.
  function paraQuien(row) {
    if (row.tipo !== 'sugerencia') return null;
    const nombre = (tabla, id) => (id ? db.prepare(`SELECT nombre FROM ${tabla} WHERE id = ?`).get(id)?.nombre : null);
    const destinos = [nombre('organizaciones', row.organizacion_id), etiquetaDeProyecto(row.proyecto_id), nombre('areas', row.area_id)].filter(Boolean);
    const personas = idsDeMiembros(row.id).filter((id) => id !== row.creado_por).length;
    return destinos.join(', ') || `${personas} ${personas === 1 ? 'persona' : 'personas'}`;
  }
  // Una conversación como la ve `yo`, que es su miembro: con quiénes es, el último mensaje y cuántos no leyó.
  function conversacionFila(row, yo) {
    if (!row) return null;
    const mia = membresia(yo, row.id);
    if (!mia) return null;
    const oculto = ocultoDe(row);
    // De una anónima, quien la recibe no ve la lista: por descarte se sabría quién la dejó.
    const miembros = db.prepare('SELECT perfil_id, leido_en FROM conversacion_miembros WHERE conversacion_id = ? ORDER BY rowid').all(row.id)
      .map(fila).filter((miembro) => !row.anonima || row.creado_por === yo || miembro.perfil_id === yo);
    const ultimo = db.prepare(`${SELECT_MENSAJE} WHERE m.conversacion_id = ? ORDER BY m.creado_en DESC, m.rowid DESC LIMIT 1`).get(row.id);
    const sinLeer = db.prepare(`SELECT texto FROM mensajes WHERE conversacion_id = ? AND tipo = 'mensaje'
      AND (perfil_id IS NULL OR perfil_id != ?) AND creado_en > ?`).all(row.id, yo, mia.leido_en ?? '');
    const miNombre = sinLeer.length ? db.prepare('SELECT nombre FROM perfiles WHERE id = ?').get(yo).nombre : null;
    return {
      id: row.id,
      tipo: row.tipo,
      titulo: row.titulo,
      ...grupoAutomatico(row),
      anonima: Boolean(row.anonima),
      creado_por: oculto && oculto !== yo ? null : row.creado_por,
      mia: row.creado_por === yo,
      area_id: row.area_id,
      para: paraQuien(row),
      estado: row.estado,
      pendiente_id: row.pendiente_id,
      pendiente_numero: row.pendiente_numero,
      miembros,
      ultimo: ultimo ? { ...mensajeFila(ultimo, row, yo), texto: (ultimo.texto || resumenDeAdjuntos(ultimo.id)).slice(0, 200), respuesta: null } : null,
      sin_leer: sinLeer.length,
      // En cuántos de esos lo mencionan (@Nombre): avisan aunque la tenga silenciada.
      menciones: sinLeer.filter(({ texto }) => menciona(texto, miNombre)).length,
      silenciada: Boolean(mia.silenciada),
      archivada: Boolean(mia.archivada),
      creado_en: row.creado_en,
      ultimo_en: row.ultimo_en,
    };
  }
  const conversacion = (yo, id) => conversacionFila(db.prepare(`${SELECT_CONVERSACION} WHERE id = ?`).get(id), yo);
  // Quién firma en una conversación: «Anónimo» si es quien dejó la sugerencia anónima.
  const firmaEn = (row, quien) => (ocultoDe(row) && ocultoDe(row) === quien.perfil_id ? { autor: 'Anónimo', via: null } : { autor: quien.nombre, via: quien.via?.nombre ?? null });
  function escribirMensaje(row, quien, { texto, respuesta_a: respuestaA = null, tipo = 'mensaje', ia = null }, ahora = new Date().toISOString()) {
    const id = randomUUID();
    const { autor, via } = firmaEn(row, quien);
    db.prepare(`INSERT INTO mensajes (id, conversacion_id, tipo, perfil_id, autor, via, texto, respuesta_a, ia, creado_en)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, row.id, tipo, quien.perfil_id, autor, via, texto, respuestaA, ia && JSON.stringify(ia), ahora);
    db.prepare('UPDATE conversaciones SET ultimo_en = ? WHERE id = ?').run(ahora, row.id);
    // Un mensaje nuevo saca la conversación del archivo de todos; quien escribe ya leyó hasta ahí.
    db.prepare('UPDATE conversacion_miembros SET archivada = 0 WHERE conversacion_id = ?').run(row.id);
    db.prepare('UPDATE conversacion_miembros SET leido_en = ? WHERE conversacion_id = ? AND perfil_id = ?').run(ahora, row.id, quien.perfil_id);
    return id;
  }
  // Las personas a las que puede ir un mensaje: perfiles de persona que existen (no agentes).
  function verificarPersonas(ids, error) {
    for (const id of ids) {
      if (db.prepare("SELECT tipo FROM perfiles WHERE id = ?").get(id)?.tipo !== 'persona') throw httpError(422, error);
    }
  }
  const nombresDe = (ids) => new Intl.ListFormat('es', { type: 'conjunction' })
    .format(ids.map((id) => db.prepare('SELECT nombre FROM perfiles WHERE id = ?').get(id)?.nombre ?? 'alguien'));
  const conPerfil = (quien) => {
    if (!quien.perfil_id) throw httpError(403, 'buzon_con_perfil');
    return quien.perfil_id;
  };
  // Cómo se llama una conversación para `yo`: la otra persona, el nombre del grupo o el asunto de la sugerencia.
  function nombreDeConversacion(vista, yo) {
    if (vista.tipo === 'grupo') return vista.titulo;
    if (vista.tipo === 'sugerencia') return `Sugerencia: ${vista.titulo}`;
    const otro = vista.miembros.find((miembro) => miembro.perfil_id !== yo)?.perfil_id;
    return (otro && db.prepare('SELECT nombre FROM perfiles WHERE id = ?').get(otro)?.nombre) ?? 'Alguien que ya no está';
  }

  function verificarOrganizacion(yo, organizacionId) {
    if (organizacionId && !organizacion(yo, organizacionId)) throw httpError(422, 'organizacion_invalida');
  }

  // Los involucrados de una organización (para filtrar y asignar). Los ids deben ser de perfiles que existen.
  function ponerMiembros(organizacionId, miembros) {
    const existentes = miembros.filter((id) => db.prepare('SELECT 1 FROM perfiles WHERE id = ?').get(id));
    if (existentes.length !== miembros.length) throw httpError(422, 'miembros_invalidos');
    db.prepare('DELETE FROM organizacion_miembros WHERE organizacion_id = ?').run(organizacionId);
    const insertar = db.prepare('INSERT INTO organizacion_miembros (organizacion_id, perfil_id) VALUES (?, ?)');
    for (const id of miembros) insertar.run(organizacionId, id);
  }

  // Nombre, color, privacidad y borrado de una organización son de su dueño; las del equipo (sin dueño), de todos.
  function administrable(yo, id) {
    const org = organizacion(yo, id);
    if (!org) return null;
    if (org.duenio_id !== null && org.duenio_id !== yo) throw httpError(403, 'solo_el_duenio');
    return org;
  }

  // Los índices únicos de nombre fallan con SQLITE_CONSTRAINT_UNIQUE; se traducen a 409.
  function sinDuplicados(error, trabajo) {
    try {
      return trabajo();
    } catch (fallo) {
      if (fallo.errcode === 2067 || /UNIQUE constraint failed/.test(fallo.message)) throw httpError(409, error);
      throw fallo;
    }
  }

  const borrarSiEsta = (ruta) => unlink(ruta).catch((error) => {
    if (error.code !== 'ENOENT') throw error;
  });

  // Cada archivo se guarda una sola vez por su contenido, en DATA_DIR/blobs/<sha256>, y las filas de imagenes,
  // archivos, nota_imagenes y recursos apuntan al suyo: subir lo mismo otra vez no ocupa más lugar, y del disco se
  // borra recién cuando ya ninguna fila lo usa. Quién puede leer qué lo siguen diciendo las filas, nunca el contenido.
  const blob = (hash) => path.join(dataDir, 'blobs', hash);
  const usaBlob = db.prepare(`${[...TABLAS_CON_BLOB, ...TABLAS_CON_BLOB_NUEVAS].map((tabla) => `SELECT 1 FROM ${tabla} WHERE sha256 = :hash`).join(' UNION ALL ')} LIMIT 1`);
  // Guardar y soltar el mismo contenido van en fila: si no, un blob se podría borrar justo cuando otra subida lo reusa.
  const candados = new Map();
  function conCandado(hash, trabajo) {
    const turno = (candados.get(hash) ?? Promise.resolve()).then(trabajo);
    const cola = turno.catch(() => {});
    candados.set(hash, cola);
    cola.then(() => candados.get(hash) === cola && candados.delete(hash));
    return turno;
  }

  // Ya fuera de las filas que lo usaban: el contenido que nadie más usa se borra del disco.
  async function soltar(hashes) {
    for (const hash of new Set(hashes.filter(Boolean))) {
      await conCandado(hash, async () => {
        if (!usaBlob.get({ hash })) await borrarSiEsta(blob(hash));
      });
    }
  }

  // Guarda el contenido (si no estaba) y, sin soltar el candado, la fila que lo usa: `registrar(hash)`.
  async function guardarContenido(contenido, registrar) {
    const hash = createHash('sha256').update(contenido).digest('hex');
    return conCandado(hash, async () => {
      if (!existsSync(blob(hash))) {
        const temporal = `${blob(hash)}.${randomUUID()}.tmp`;
        await writeFile(temporal, contenido, { mode: 0o600 });
        await rename(temporal, blob(hash));
      }
      return registrarSinPerder(hash, registrar);
    });
  }

  // Lo mismo con un archivo ya escrito (un recurso que terminó de subirse): pasa a ser el blob, o se borra si ya estaba.
  async function adoptarArchivo(ruta, registrar) {
    const hash = await hashDeArchivo(ruta);
    return conCandado(hash, async () => {
      if (existsSync(blob(hash))) await unlink(ruta);
      else await rename(ruta, blob(hash));
      return registrarSinPerder(hash, registrar);
    });
  }

  // Si la fila no se pudo guardar, el blob recién puesto no queda suelto.
  async function registrarSinPerder(hash, registrar) {
    try {
      return registrar(hash);
    } catch (error) {
      if (!usaBlob.get({ hash })) await borrarSiEsta(blob(hash));
      throw error;
    }
  }

  async function leerContenido(hash) {
    try {
      return hash ? await readFile(blob(hash)) : null;
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }

  const esAutor = (quien, row) => (row.perfil_id ? row.perfil_id === quien.perfil_id : quien.perfil_id === null && row.autor === quien.nombre);

  // Un adjunto grande, mientras se sube por partes.
  const parcialDeArchivo = (id) => path.join(dataDir, 'subidas', `${id}.parcial`);
  // Los que están recibiendo una parte: dos a la vez se pisarían.
  const recibiendoArchivos = new Set();

  // Ya borradas sus filas: lo que quedó a medias y el contenido que nadie más usa.
  async function soltarArchivos(filas) {
    await Promise.all(filas.map(({ id }) => borrarSiEsta(parcialDeArchivo(id))));
    await soltar(filas.map((row) => row.sha256));
  }

  // Archivos de un mensaje que nunca se envió, y los que quedaron a medias (se cerró la página mientras subían).
  async function limpiarBorradores() {
    const limite = new Date(Date.now() - VIDA_BORRADOR_MS).toISOString();
    const viejos = db.prepare('SELECT id, sha256 FROM archivos WHERE (borrador = 1 OR subido IS NOT NULL) AND creado_en < ?').all(limite)
      .filter(({ id }) => !recibiendoArchivos.has(id));
    const borrar = db.prepare('DELETE FROM archivos WHERE id = ?');
    for (const { id } of viejos) borrar.run(id);
    // Y lo mismo en el buzón.
    const viejosDelBuzon = db.prepare('SELECT id, sha256 FROM mensaje_archivos WHERE (mensaje_id IS NULL OR subido IS NOT NULL) AND creado_en < ?')
      .all(limite).filter(({ id }) => !recibiendoArchivos.has(id));
    const borrarDelBuzon = db.prepare('DELETE FROM mensaje_archivos WHERE id = ?');
    for (const { id } of viejosDelBuzon) borrarDelBuzon.run(id);
    await soltarArchivos([...viejos, ...viejosDelBuzon]);
  }

  // Otra fila de archivos que apunta a un contenido que ya está guardado (reusar un adjunto, o subir uno repetido).
  // Si ese pendiente ya lo tiene, devuelve el que estaba.
  function copiarArchivo(quien, item, { nombre, tipo, tamano, sha256 }, paraChat) {
    return conCandado(sha256, () => {
      if (!existsSync(blob(sha256))) throw httpError(422, 'archivo_invalido');
      const yaEsta = !paraChat && db.prepare(`${SELECT_ARCHIVO} WHERE pendiente_id = ? AND sha256 = ? AND borrador = 0 AND subido IS NULL LIMIT 1`)
        .get(item.id, sha256);
      if (yaEsta) return fila(yaEsta);
      const id = randomUUID();
      return transaction(db, () => {
        db.prepare(`INSERT INTO archivos (id, pendiente_id, comentario_id, borrador, nombre, tipo, tamano, perfil_id, autor, creado_en, sha256)
          VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(id, item.id, paraChat ? 1 : 0, nombre, tipo, tamano, quien.perfil_id, quien.nombre, new Date().toISOString(), sha256);
        if (!paraChat) registrar(quien, item, 'archivo', { archivo_id: id, nombre }, [item.creado_por]);
        return fila(db.prepare(`${SELECT_ARCHIVO} WHERE id = ?`).get(id));
      });
    });
  }

  // Lo nuevo va arriba de todo; lo que después se le asigna a alguien, al final de la cola de su columna (el orden es uno
  // solo para todo el tablero, así que después de todo queda último también en su columna).
  const arriba = () => db.prepare('SELECT COALESCE(MIN(posicion), 0) - 1 AS posicion FROM pendientes').get().posicion;
  const alFinal = () => db.prepare('SELECT COALESCE(MAX(posicion), 0) + 1 AS posicion FROM pendientes').get().posicion;

  // Imágenes del pendiente que pasaron el tiempo de gracia y ya no aparecen en ninguna descripción
  // (un bloque copiado a otra tarjeta sigue usando el mismo archivo).
  async function limpiarImagenes(pendienteId) {
    const limite = new Date(Date.now() - graciaImagenesMs).toISOString();
    const enUso = db.prepare('SELECT 1 FROM pendientes WHERE instr(descripcion, ?) > 0 LIMIT 1');
    const sobrantes = db.prepare('SELECT id, sha256 FROM imagenes WHERE pendiente_id = ? AND creado_en <= ?').all(pendienteId, limite)
      .filter(({ id }) => !enUso.get(`${API_PATH}/imagenes/${id}`));
    const borrar = db.prepare('DELETE FROM imagenes WHERE id = ?');
    for (const { id } of sobrantes) borrar.run(id);
    await soltar(sobrantes.map((row) => row.sha256));
  }

  // Notas: todo se busca con el dueño (`yo`); lo de otro perfil se trata como inexistente.
  // Mientras se sube por partes, un recurso vive en notas/recursos/<id>.parcial; completo, pasa a ser un blob.
  const parcialDeRecurso = (id) => path.join(dataDir, 'notas', 'recursos', `${id}.parcial`);
  const curso = (yo, id) => fila(db.prepare(`${SELECT_CURSO} WHERE id = ? AND perfil_id = ?`).get(id, yo));
  const nota = (yo, id) => fila(db.prepare(`${SELECT_NOTA} WHERE n.id = ? AND c.perfil_id = ?`).get(id, yo));
  const recurso = (yo, id) => fila(db.prepare(`${SELECT_RECURSO} WHERE r.id = ? AND c.perfil_id = ?`).get(id, yo));
  // Los recursos que se están subiendo: dos partes del mismo a la vez se pisarían.
  const recibiendo = new Set();

  // Ya borradas sus filas: lo que quedó a medias y el contenido que nadie más usa.
  async function soltarRecursos(filas) {
    await Promise.all(filas.map(({ id }) => borrarSiEsta(parcialDeRecurso(id))));
    await soltar(filas.map((row) => row.sha256));
  }

  // Lo que quedó a medias (se cerró la página mientras subía) se borra pasado un día.
  async function limpiarRecursosAMedias() {
    const limite = new Date(Date.now() - VIDA_BORRADOR_MS).toISOString();
    const viejos = db.prepare('SELECT id, sha256 FROM recursos WHERE subido < tamano AND creado_en < ?').all(limite)
      .filter(({ id }) => !recibiendo.has(id));
    const borrar = db.prepare('DELETE FROM recursos WHERE id = ?');
    for (const { id } of viejos) borrar.run(id);
    await soltarRecursos(viejos);
  }

  // Imágenes de una nota (o de notas que ya no existen) que pasaron el tiempo de gracia y no aparecen en ninguna nota
  // de su dueño.
  async function limpiarImagenesDeNotas(yo, notaId = null) {
    const limite = new Date(Date.now() - graciaImagenesMs).toISOString();
    const enUso = db.prepare('SELECT 1 FROM notas n JOIN cursos c ON c.id = n.curso_id WHERE c.perfil_id = ? AND instr(n.contenido, ?) > 0 LIMIT 1');
    const sobrantes = db.prepare(`SELECT id, sha256 FROM nota_imagenes WHERE perfil_id = ? AND creado_en <= ?
        AND (nota_id = ? OR nota_id IS NULL OR nota_id NOT IN (SELECT id FROM notas))`).all(yo, limite, notaId)
      .filter(({ id }) => !enUso.get(yo, `${NOTAS_PATH}/imagenes/${id}`));
    const borrar = db.prepare('DELETE FROM nota_imagenes WHERE id = ?');
    for (const { id } of sobrantes) borrar.run(id);
    await soltar(sobrantes.map((row) => row.sha256));
  }

  // La IA que redacta: la de "Escribir con IA" si el equipo eligió otra, o la del equipo.
  // Lo que se agrega a las instrucciones al reescribir una selección.
  const conIndicaciones = (extra) => indicacionesDeSeleccion(extra).map((linea) => `\n${linea}`).join('');

  function iaDeRedaccion(ajustes) {
    const { redaccion, modelos, claves, proveedor: delEquipo } = ajustes;
    const proveedor = redaccion?.proveedor ?? delEquipo;
    if (!proveedor) throw httpError(422, 'ia_no_configurada');
    if (!claves[proveedor]) throw httpError(422, 'ia_sin_clave');
    return { proveedor, modelo: redaccion?.modelo ?? modelos[proveedor] ?? PROVEEDORES_IA[proveedor].modelo, clave: claves[proveedor] };
  }

  return {
    // Etiquetas de todo el equipo, para marcar pendientes (el sprint, por ejemplo).
    listarEtiquetas: () => db.prepare('SELECT id, nombre, color, creado_en FROM etiquetas ORDER BY nombre, creado_en').all().map(fila),

    // La memoria del equipo: su última versión (version 0 y texto vacío si nadie escribió). La ve todo el equipo y
    // cualquiera la edita.
    memoria() {
      const actual = db.prepare('SELECT version, texto, autor, via, creado_en FROM memoria ORDER BY version DESC LIMIT 1').get();
      return actual
        ? { texto: actual.texto, version: actual.version, editado_por: actual.autor, via: actual.via, actualizado_en: actual.creado_en }
        : { texto: '', version: 0, editado_por: null, via: null, actualizado_en: null };
    },
    // Guarda la memoria completa si nadie la cambió desde la versión que se leyó; si no, 409 (para no pisar lo de otro).
    guardarMemoria(quien, { texto, version }) {
      return transaction(db, () => {
        const actual = this.memoria();
        if (version !== actual.version) throw httpError(409, 'memoria_cambio');
        if (texto === actual.texto) return actual;
        db.prepare('INSERT INTO memoria (texto, perfil_id, autor, via, creado_en) VALUES (?, ?, ?, ?, ?)')
          .run(texto, quien.perfil_id, quien.nombre, quien.via?.nombre ?? null, new Date().toISOString());
        db.prepare('DELETE FROM memoria WHERE version <= (SELECT MAX(version) FROM memoria) - ?').run(VERSIONES_DE_MEMORIA);
        return this.memoria();
      });
    },
    // Agrega al final, sin pisar nada: lo que hacen las IAs para anotar algo.
    // (Todo es sincrónico: nadie guarda entre leerla y guardarla.)
    agregarAMemoria(quien, { agregar }) {
      const actual = this.memoria();
      const texto = actual.texto ? `${actual.texto}\n${agregar}` : agregar;
      if (texto.length > MAX_MEMORIA) throw httpError(422, 'memoria_muy_larga');
      return this.guardarMemoria(quien, { texto, version: actual.version });
    },
    memoriaParaIA() {
      return this.memoria().texto.trim();
    },

    // Checklists diarios: los ve y los cambia cualquiera (salvo los de un proyecto privado ajeno). Lo que se cambia vale
    // desde el próximo pendiente que creen; los que ya están no cambian.
    listarChecklists(yo) {
      return db.prepare(`SELECT id FROM checklists WHERE proyecto_id IS NULL OR proyecto_id IN (${PROYECTOS_VISIBLES}) ORDER BY titulo, creado_en`)
        .all(yo).map(({ id }) => checklist(yo, id));
    },
    crearChecklist(quien, changes) {
      const yo = quien.perfil_id;
      verificarChecklist(yo, changes);
      const id = randomUUID();
      const ahora = new Date().toISOString();
      db.prepare(`INSERT INTO checklists (id, titulo, casillas, perfil_id, area_id, proyecto_id, revisores, dias, hora, activo, creado_por, creado_en, actualizado_en)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, changes.titulo, JSON.stringify(changes.casillas), changes.perfil_id ?? null, changes.area_id ?? null, proyectoAlCrear(changes),
          JSON.stringify(changes.revisores ?? []), (changes.dias ?? [1, 2, 3, 4, 5, 6, 7]).join(''), changes.hora ?? null, changes.activo === false ? 0 : 1,
          yo, ahora, ahora);
      return checklist(yo, id);
    },
    actualizarChecklist(quien, id, changes) {
      const yo = quien.perfil_id;
      if (!checklist(yo, id)) return null;
      verificarChecklist(yo, changes);
      const columnas = { ...changes };
      if ('casillas' in changes) columnas.casillas = JSON.stringify(changes.casillas);
      if ('revisores' in changes) columnas.revisores = JSON.stringify(changes.revisores);
      if ('dias' in changes) columnas.dias = changes.dias.join('');
      if ('activo' in changes) columnas.activo = changes.activo ? 1 : 0;
      const campos = Object.keys(columnas);
      db.prepare(`UPDATE checklists SET ${[...campos.map((campo) => `${campo} = ?`), 'actualizado_en = ?'].join(', ')} WHERE id = ?`)
        .run(...campos.map((campo) => columnas[campo]), new Date().toISOString(), id);
      return checklist(yo, id);
    },
    // Los pendientes que ya creó se quedan (sin checklist: ya no quedan incumplidos).
    borrarChecklist(quien, id) {
      if (!checklist(quien.perfil_id, id)) return false;
      db.prepare('DELETE FROM checklists WHERE id = ?').run(id);
      return true;
    },

    // Crea el pendiente de hoy (`fecha`, que es el `dia` de la semana) de cada checklist activo al que le toca y todavía
    // no lo tiene, a nombre de quien hizo el checklist: va a su responsable, con sus casillas, la etiqueta «schedule»,
    // y su área, proyecto y revisores. Devuelve los ids creados.
    // Al ponerle, cambiarle o quitarle la hora a un checklist, su pendiente de hoy (si no está en Hecho) la toma: suena a la
    // nueva hora si todavía no pasó; sin hora, deja de sonar (lo que ya sonó queda). Devuelve si cambió algo.
    horaDeHoy(id, { fecha, zona, ahora = Date.now() }) {
      const lista = db.prepare('SELECT hora FROM checklists WHERE id = ?').get(id);
      if (!lista) return false;
      const suena = lista.hora ? instanteEnZona(fecha, lista.hora, zona) : null;
      if (suena && Date.parse(suena) <= ahora) return false;
      return db.prepare(`UPDATE pendientes SET recordar_en = ?, recordado_en = NULL WHERE checklist_id = ? AND fecha = ? AND estado != 'hecho'
        AND (recordar_en IS NOT ? AND (recordado_en IS NULL OR ? IS NOT NULL))`).run(suena, id, fecha, suena, suena).changes > 0;
    },

    // Con `hora`, el pendiente le suena a su responsable a esa hora (`zona`), si todavía no pasó.
    generarChecklists({ fecha, dia, zona, ahora = Date.now() }) {
      const tocan = db.prepare(`${SELECT_CHECKLIST} WHERE activo = 1 AND instr(dias, ?) > 0
        AND NOT EXISTS (SELECT 1 FROM pendientes p WHERE p.checklist_id = checklists.id AND p.fecha = ?) ORDER BY creado_en`)
        .all(String(dia), fecha).map(checklistFila);
      const creados = [];
      for (const lista of tocan) {
        try {
          const quien = { perfil_id: lista.creado_por, nombre: nombreDePerfil(lista.creado_por) ?? 'Checklist diario' };
          const suena = lista.hora && zona ? instanteEnZona(fecha, lista.hora, zona) : null;
          const creado = this.crearPendiente(quien, {
            texto: `${lista.titulo} · ${fechaCorta(fecha)}`,
            perfil_id: lista.perfil_id,
            // Sin área, la de su responsable (como cualquier pendiente).
            ...(lista.area_id && { area_id: lista.area_id }),
            proyecto_id: lista.proyecto_id,
            revisores: lista.revisores.filter((id) => perfil(id)),
            etiquetas: [etiquetaDeChecklist()],
            casillas: lista.casillas,
            checklist_id: lista.id,
            fecha,
            ...(suena && Date.parse(suena) > ahora && { recordar_en: suena }),
          });
          creados.push(creado.id);
        } catch (error) {
          // Por ejemplo, su proyecto ya no lo ve quien lo hizo. Se vuelve a intentar en la próxima vuelta.
          console.warn(`No se pudo crear el checklist «${lista.titulo}» del ${fecha}: ${error.message}`);
        }
      }
      return creados;
    },

    // Los pendientes de un checklist de un día anterior a `fecha` con alguna casilla sin marcar quedan incumplidos (una
    // sola vez): se anota qué faltó y se le avisa a quien hizo el checklist. Devuelve sus ids.
    marcarIncumplidos({ fecha }) {
      const vencidos = db.prepare(`SELECT p.id, ch.titulo, ch.creado_por FROM pendientes p JOIN checklists ch ON ch.id = p.checklist_id
        WHERE p.fecha < ? AND p.incumplido_en IS NULL
          AND EXISTS (SELECT 1 FROM casillas c WHERE c.pendiente_id = p.id AND c.hecho_en IS NULL)`).all(fecha);
      const ahora = new Date().toISOString();
      return transaction(db, () => vencidos.map(({ id, titulo, creado_por: asignadoPor }) => {
        db.prepare('UPDATE pendientes SET incumplido_en = ? WHERE id = ?').run(ahora, id);
        const item = pendienteFila(db.prepare(`SELECT ${COLUMNAS_PENDIENTE} FROM pendientes WHERE id = ?`).get(id));
        const faltan = item.casillas.filter((casilla) => !casilla.hecho_en).map((casilla) => casilla.texto);
        registrar({ perfil_id: null, nombre: 'Checklist diario' }, item, 'incumplido', {
          checklist: titulo,
          fecha: item.fecha,
          responsable: nombreDePerfil(item.perfil_id),
          faltan,
          hechas: item.casillas.length - faltan.length,
          total: item.casillas.length,
        }, [asignadoPor ?? item.creado_por]);
        return id;
      }));
    },

    // Lo que suena a su hora. Un urgente sin cumplir (que no está en Hecho), cada hora desde que se marcó, si `enHorario`;
    // un recordatorio, una vez, cuando llega su hora. Le suena a su responsable; si no tiene, a las personas de su área
    // y, si tampoco, a quien lo marcó o lo creó. De un urgente queda sin leer solo el último aviso. El pendiente de hoy
    // (`fecha`) de un checklist con hora que sigue sin completarse después de sonar, como un urgente: cada hora, en horario,
    // hasta que pase a Hecho (urgente_avisado_en guarda el último aviso de cada hora de los dos). Devuelve los ids.
    avisarConHora({ ahora = Date.now(), enHorario = true, fecha = null } = {}) {
      const iso = new Date(ahora).toISOString();
      const avisados = [];
      const aQuien = (item, otro) => {
        if (item.perfil_id) return [item.perfil_id];
        if (item.area_id) {
          const delArea = db.prepare("SELECT m.perfil_id FROM area_miembros m JOIN perfiles p ON p.id = m.perfil_id WHERE m.area_id = ? AND p.tipo = 'persona'")
            .all(item.area_id).map((row) => row.perfil_id);
          if (delArea.length) return delArea;
        }
        return [otro ?? item.creado_por];
      };
      const deId = (id) => pendienteFila(db.prepare(`SELECT ${COLUMNAS_PENDIENTE} FROM pendientes WHERE id = ?`).get(id));
      transaction(db, () => {
        if (enHorario) {
          const urgentes = db.prepare(`SELECT id FROM pendientes WHERE urgente_en IS NOT NULL AND estado != 'hecho'
            AND COALESCE(urgente_avisado_en, urgente_en) <= ?`).all(new Date(ahora - HORA_MS).toISOString());
          for (const { id } of urgentes) {
            const item = deId(id);
            db.prepare(`UPDATE notificaciones SET leida_en = ? WHERE leida_en IS NULL AND actividad_id IN
              (SELECT id FROM actividad WHERE pendiente_id = ? AND tipo = 'urgente_sin_cumplir')`).run(iso, id);
            registrar({ perfil_id: null, nombre: 'Urgente' }, item, 'urgente_sin_cumplir', {
              horas: Math.max(1, Math.floor((ahora - Date.parse(item.urgente_en)) / HORA_MS)),
              marcado_en: item.urgente_en,
              responsable: nombreDePerfil(item.perfil_id),
            }, aQuien(item, item.urgente_por));
            db.prepare('UPDATE pendientes SET urgente_avisado_en = ? WHERE id = ?').run(iso, id);
            avisados.push(id);
          }
          const checklistsSinTerminar = fecha ? db.prepare(`SELECT id FROM pendientes WHERE checklist_id IS NOT NULL AND fecha = ?
            AND estado != 'hecho' AND urgente_en IS NULL AND incumplido_en IS NULL AND recordado_en IS NOT NULL
            AND COALESCE(urgente_avisado_en, recordado_en) <= ?`).all(fecha, new Date(ahora - HORA_MS).toISOString()) : [];
          for (const { id } of checklistsSinTerminar) {
            const item = deId(id);
            db.prepare(`UPDATE notificaciones SET leida_en = ? WHERE leida_en IS NULL AND actividad_id IN
              (SELECT id FROM actividad WHERE pendiente_id = ? AND tipo = 'checklist_sin_terminar')`).run(iso, id);
            const hechas = item.casillas.filter((casilla) => casilla.hecho_en).length;
            registrar({ perfil_id: null, nombre: 'Checklist diario' }, item, 'checklist_sin_terminar', {
              horas: Math.max(1, Math.floor((ahora - Date.parse(item.recordar_en ?? item.recordado_en)) / HORA_MS)),
              hechas,
              total: item.casillas.length,
              faltan: item.casillas.filter((casilla) => !casilla.hecho_en).map((casilla) => casilla.texto),
              responsable: nombreDePerfil(item.perfil_id),
            }, aQuien(item));
            db.prepare('UPDATE pendientes SET urgente_avisado_en = ? WHERE id = ?').run(iso, id);
            avisados.push(id);
          }
        }
        const porRecordar = db.prepare(`SELECT id FROM pendientes WHERE recordar_en IS NOT NULL AND recordado_en IS NULL AND recordar_en <= ?
          AND estado != 'hecho'`).all(iso);
        for (const { id } of porRecordar) {
          const item = deId(id);
          registrar({ perfil_id: null, nombre: 'Recordatorio' }, item, 'recordatorio', { en: item.recordar_en, responsable: nombreDePerfil(item.perfil_id) },
            aQuien(item));
          db.prepare('UPDATE pendientes SET recordado_en = ? WHERE id = ?').run(iso, id);
          avisados.push(id);
        }
      });
      return avisados;
    },

    // Casillas de un pendiente: las agrega, cambia y marca cualquiera que lo vea. Marcar una queda en el historial (sin
    // avisar a nadie); la primera que se marca lo pasa a Haciendo y, al marcar todas, pasa a Hecho (y se pide su revisión).
    pendienteDeCasilla: (id) => db.prepare('SELECT pendiente_id FROM casillas WHERE id = ?').get(id)?.pendiente_id ?? null,
    agregarCasilla(quien, pendienteId, { texto }) {
      const item = pendiente(quien.perfil_id, pendienteId);
      if (!item) return null;
      if (item.casillas.length >= MAX_CASILLAS) throw httpError(422, 'demasiadas_casillas');
      const { orden } = db.prepare('SELECT COALESCE(MAX(orden), -1) + 1 AS orden FROM casillas WHERE pendiente_id = ?').get(pendienteId);
      db.prepare('INSERT INTO casillas (id, pendiente_id, texto, orden) VALUES (?, ?, ?, ?)').run(randomUUID(), pendienteId, texto, orden);
      db.prepare('UPDATE pendientes SET actualizado_en = ? WHERE id = ?').run(new Date().toISOString(), pendienteId);
      return pendiente(quien.perfil_id, pendienteId);
    },
    async actualizarCasilla(quien, id, { texto, hecha }) {
      const yo = quien.perfil_id;
      const casilla = casillaConPendiente(yo, id);
      if (!casilla) return null;
      const ahora = new Date().toISOString();
      const marca = hecha !== undefined && hecha !== (casilla.hecho_en !== null);
      transaction(db, () => {
        if (texto !== undefined) db.prepare('UPDATE casillas SET texto = ? WHERE id = ?').run(texto, id);
        if (marca) {
          db.prepare('UPDATE casillas SET hecho_en = ?, hecho_por = ?, hecho_por_id = ? WHERE id = ?')
            .run(hecha ? ahora : null, hecha ? quien.nombre : null, hecha ? yo : null, id);
          registrar(quien, pendiente(yo, casilla.pendiente_id), 'casilla', { texto: texto ?? casilla.texto, hecha });
        }
        db.prepare('UPDATE pendientes SET actualizado_en = ? WHERE id = ?').run(ahora, casilla.pendiente_id);
      });
      const item = pendiente(yo, casilla.pendiente_id);
      if (marca && hecha) {
        const todas = item.casillas.every((c) => c.hecho_en);
        if (todas && item.estado !== 'hecho') return this.actualizarPendiente(quien, item.id, { estado: 'hecho' });
        if (!todas && item.estado === 'pendiente') return this.actualizarPendiente(quien, item.id, { estado: 'haciendo' });
      }
      return item;
    },
    borrarCasilla(quien, id) {
      const casilla = casillaConPendiente(quien.perfil_id, id);
      if (!casilla) return null;
      db.prepare('DELETE FROM casillas WHERE id = ?').run(id);
      db.prepare('UPDATE pendientes SET actualizado_en = ? WHERE id = ?').run(new Date().toISOString(), casilla.pendiente_id);
      return pendiente(quien.perfil_id, casilla.pendiente_id);
    },

    // Áreas: las ve y las cambia cualquiera, como las etiquetas.
    listarAreas: () => db.prepare(`${SELECT_AREA} ORDER BY nombre, creado_en`).all().map(areaFila),
    plantillasDeTipos: () => PLANTILLAS_DE_TIPOS,
    // Sin plantilla, la que se llama como ella (Marketing, Operaciones…), si hay.
    crearArea({ nombre, color, usa_tipos: usaTipos, plantilla, miembros = [] }) {
      const { total } = db.prepare('SELECT COUNT(*) AS total FROM areas').get();
      const id = randomUUID();
      return transaction(db, () => {
        sinDuplicados('area_duplicada', () => db.prepare('INSERT INTO areas (id, nombre, color, creado_en) VALUES (?, ?, ?, ?)')
          .run(id, nombre, color ?? COLORES[total % COLORES.length], new Date().toISOString()));
        ponerMiembrosDeArea(id, miembros);
        const deNombre = usaTipos === false ? null : PLANTILLAS_DE_TIPOS.find((p) => sinTildes(p.nombre) === sinTildes(nombre))?.id;
        const suPlantilla = plantilla ?? (usaTipos ? 'desarrollo' : deNombre);
        if (suPlantilla) ponerPlantilla(id, suPlantilla);
        return area(id);
      });
    },
    actualizarArea(id, { miembros, usa_tipos: usaTipos, ...columnas }) {
      if (!area(id)) return null;
      const campos = Object.keys(columnas);
      return transaction(db, () => {
        if (usaTipos === true && !tiposDeArea(id).length) ponerPlantilla(id, 'desarrollo');
        if (usaTipos === false) this.borrarTiposDeArea(id);
        if (campos.length) {
          sinDuplicados('area_duplicada', () => db.prepare(`UPDATE areas SET ${campos.map((campo) => `${campo} = ?`).join(', ')} WHERE id = ?`)
            .run(...campos.map((campo) => columnas[campo]), id));
        }
        if (miembros) ponerMiembrosDeArea(id, miembros);
        return area(id);
      });
    },
    // Sus pendientes quedan sin área (ON DELETE SET NULL) y sus anuncios se van con ella (ON DELETE CASCADE).
    borrarArea(id) {
      return transaction(db, () => {
        if (!area(id)) return false;
        // Un anuncio para varias áreas sigue para las demás; si era la única, se va con ella.
        for (const row of db.prepare('SELECT id, areas FROM anuncios WHERE area_id IS NULL AND areas IS NOT NULL').all()) {
          const areas = JSON.parse(row.areas);
          if (!areas.includes(id)) continue;
          const quedan = areas.filter((otra) => otra !== id);
          db.prepare('UPDATE anuncios SET areas = ?, area_id = ? WHERE id = ?').run(JSON.stringify(quedan), quedan.length === 1 ? quedan[0] : null, row.id);
        }
        db.prepare("DELETE FROM actividad WHERE tipo = 'anuncio' AND json_extract(datos, '$.anuncio_id') IN (SELECT id FROM anuncios WHERE area_id = ?)").run(id);
        db.prepare('DELETE FROM areas WHERE id = ?').run(id);
        return true;
      });
    },
    // Si los pendientes de esa área llevan tipo: si tiene alguno. Sin área, como siempre: sí.
    usaTipos: (areaId) => tiposDeArea(areaId).length > 0,
    tiposDeArea,

    // Tipos de un área: los crea, cambia y borra cualquiera, como las áreas. Cambiar la clave la cambia en sus
    // pendientes; borrarlo se lo quita a ellos.
    crearTipoDeArea(areaId, cambios) {
      if (!area(areaId)) return null;
      return transaction(db, () => {
        if (cambios.plantilla) {
          ponerPlantilla(areaId, cambios.plantilla);
          return area(areaId);
        }
        const { total, siguiente } = db.prepare('SELECT COUNT(*) AS total, COALESCE(MAX(posicion) + 1, 0) AS siguiente FROM tipos_de_area WHERE area_id = ?').get(areaId);
        if (total >= MAX_TIPOS_POR_AREA) throw httpError(422, 'demasiados_tipos');
        sinDuplicados('tipo_duplicado', () => db.prepare('INSERT INTO tipos_de_area (id, area_id, clave, descripcion, color, posicion, creado_en) VALUES (?, ?, ?, ?, ?, ?, ?)')
          .run(randomUUID(), areaId, cambios.clave, cambios.descripcion ?? null, cambios.color ?? COLORES[total % COLORES.length], siguiente, new Date().toISOString()));
        return area(areaId);
      });
    },
    actualizarTipoDeArea(areaId, tipoId, cambios) {
      const antes = db.prepare('SELECT clave FROM tipos_de_area WHERE id = ? AND area_id = ?').get(tipoId, areaId);
      if (!antes) return null;
      return transaction(db, () => {
        const campos = Object.keys(cambios);
        if (campos.length) {
          sinDuplicados('tipo_duplicado', () => db.prepare(`UPDATE tipos_de_area SET ${campos.map((campo) => `${campo} = ?`).join(', ')} WHERE id = ?`)
            .run(...campos.map((campo) => cambios[campo]), tipoId));
        }
        if (cambios.clave && cambios.clave !== antes.clave) {
          db.prepare('UPDATE pendientes SET tipo = ? WHERE area_id = ? AND tipo = ?').run(cambios.clave, areaId, antes.clave);
        }
        return area(areaId);
      });
    },
    borrarTipoDeArea(areaId, tipoId) {
      const tipo = db.prepare('SELECT clave FROM tipos_de_area WHERE id = ? AND area_id = ?').get(tipoId, areaId);
      if (!tipo) return null;
      return transaction(db, () => {
        db.prepare('DELETE FROM tipos_de_area WHERE id = ?').run(tipoId);
        db.prepare('UPDATE pendientes SET tipo = NULL WHERE area_id = ? AND tipo = ?').run(areaId, tipo.clave);
        return area(areaId);
      });
    },
    borrarTiposDeArea(areaId) {
      db.prepare('DELETE FROM tipos_de_area WHERE area_id = ?').run(areaId);
      db.prepare('UPDATE pendientes SET tipo = NULL WHERE area_id = ?').run(areaId);
    },

    // Los fijados y los últimos anuncios, de lo más nuevo a lo más viejo, con los fijados primero.
    listarAnuncios: (yo) => db.prepare(`${SELECT_ANUNCIO} WHERE fijado = 1
        OR id IN (SELECT id FROM anuncios WHERE fijado = 0 ORDER BY creado_en DESC, rowid DESC LIMIT ?)
      ORDER BY fijado DESC, creado_en DESC, rowid DESC`).all(ANUNCIOS_LISTADOS).map((row) => anuncioFila(row, yo)),

    // Cualquiera publica, para todo el equipo o para un área. Le llega a cada destinatario a la campana (y al correo).
    crearAnuncio(quien, { texto, areas = [], fijado = false }) {
      areas.forEach(verificarArea);
      const id = randomUUID();
      const ahora = new Date().toISOString();
      return transaction(db, () => {
        db.prepare('INSERT INTO anuncios (id, texto, area_id, areas, perfil_id, autor, via, fijado, creado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)')
          .run(id, texto, areas.length === 1 ? areas[0] : null, JSON.stringify(areas), quien.perfil_id, quien.nombre, quien.via?.nombre ?? null,
            fijado ? 1 : 0, ahora);
        const actividadId = randomUUID();
        db.prepare(`INSERT INTO actividad (id, pendiente_id, texto_pendiente, perfil_id, autor, via, tipo, datos, privado_de, creado_en)
          VALUES (?, NULL, ?, ?, ?, ?, 'anuncio', ?, NULL, ?)`)
          .run(actividadId, tituloDeAnuncio(texto), quien.perfil_id, quien.nombre, quien.via?.nombre ?? null,
            JSON.stringify({ anuncio_id: id, area: nombreDeAreas(areas), extracto: texto.slice(0, 300) }), ahora);
        const avisar = db.prepare('INSERT INTO notificaciones (id, perfil_id, actividad_id, leida_en, creado_en) VALUES (?, ?, ?, NULL, ?)');
        const elQueLoHizo = quien.via?.id ?? quien.perfil_id;
        for (const perfilId of destinatariosDe(areas)) {
          if (perfilId !== elQueLoHizo && perfilId !== quien.perfil_id) avisar.run(randomUUID(), perfilId, actividadId, ahora);
        }
        return anuncio(quien.perfil_id, id);
      });
    },

    // El texto y el área los cambia su autor; fijarlo o soltarlo, cualquiera.
    actualizarAnuncio(quien, id, changes) {
      const actual = anuncio(quien.perfil_id, id);
      if (!actual) return null;
      if (('texto' in changes || 'areas' in changes) && (actual.perfil_id === null || actual.perfil_id !== quien.perfil_id)) {
        throw httpError(403, 'solo_el_autor');
      }
      const { areas, ...resto } = changes;
      areas?.forEach(verificarArea);
      const columnas = {
        ...resto,
        ...('fijado' in changes ? { fijado: changes.fijado ? 1 : 0 } : {}),
        ...(areas && { areas: JSON.stringify(areas), area_id: areas.length === 1 ? areas[0] : null }),
      };
      if ('texto' in changes && changes.texto !== actual.texto) columnas.editado_en = new Date().toISOString();
      const campos = Object.keys(columnas);
      return transaction(db, () => {
        if (campos.length) {
          db.prepare(`UPDATE anuncios SET ${campos.map((campo) => `${campo} = ?`).join(', ')} WHERE id = ?`).run(...campos.map((campo) => columnas[campo]), id);
        }
        if ('texto' in changes || 'areas' in changes) {
          const despues = anuncio(quien.perfil_id, id);
          db.prepare(`UPDATE actividad SET texto_pendiente = ?, datos = json_set(datos, '$.extracto', ?, '$.area', ?)
            WHERE tipo = 'anuncio' AND json_extract(datos, '$.anuncio_id') = ?`)
            .run(tituloDeAnuncio(despues.texto), despues.texto.slice(0, 300), nombreDeAreas(despues.areas), id);
        }
        return anuncio(quien.perfil_id, id);
      });
    },

    // Solo su autor lo borra; se van también sus avisos.
    borrarAnuncio(quien, id) {
      const actual = anuncio(quien.perfil_id, id);
      if (!actual) return false;
      if (actual.perfil_id === null || actual.perfil_id !== quien.perfil_id) throw httpError(403, 'solo_el_autor');
      transaction(db, () => {
        db.prepare("DELETE FROM actividad WHERE tipo = 'anuncio' AND json_extract(datos, '$.anuncio_id') = ?").run(id);
        db.prepare('DELETE FROM anuncios WHERE id = ?').run(id);
      });
      return true;
    },

    // Leerlos también deja leído su aviso en la campana.
    marcarAnunciosLeidos(yo, ids) {
      if (!yo) return;
      const ahora = new Date().toISOString();
      transaction(db, () => {
        const leer = db.prepare('INSERT OR IGNORE INTO anuncio_lecturas (anuncio_id, perfil_id, leido_en) SELECT id, ?, ? FROM anuncios WHERE id = ?');
        const avisoLeido = db.prepare(`UPDATE notificaciones SET leida_en = ? WHERE perfil_id = ? AND leida_en IS NULL AND actividad_id IN
          (SELECT id FROM actividad WHERE tipo = 'anuncio' AND json_extract(datos, '$.anuncio_id') = ?)`);
        for (const id of ids) {
          leer.run(yo, ahora, id);
          avisoLeido.run(ahora, yo, id);
        }
      });
    },

    // Pone al día los grupos del tablero: uno por organización compartida («Mayugo > General»), con sus involucrados, y uno por cada área dentro
    // de ella («Mayugo > Desarrollo»), con quienes están en las dos; desde dos personas. Quien entra ve lo anterior, ya
    // leído; a quien sale le desaparece. Si la organización o el área se borra, su grupo queda como uno común (sin mensajes,
    // se va). También el chat de cada persona con la IA, que se va con ella. Devuelve si cambió algo.
    sincronizarGrupos() {
      const ahora = new Date().toISOString();
      const areas = db.prepare('SELECT id, nombre FROM areas').all().map((a) => ({ ...a, personas: destinatariosDe([a.id]) }));
      const grupos = db.prepare(SELECT_ORGANIZACION).all().flatMap((o) => {
        const personas = personasDeOrganizacion(o);
        return [
          { clave: `organizacion:${o.id}`, titulo: `${o.nombre} > General`, area_id: null, personas },
          ...areas.map((a) => ({
            clave: `organizacion:${o.id}:area:${a.id}`, titulo: `${o.nombre} > ${a.nombre}`, area_id: a.id, personas: a.personas.filter((id) => personas.includes(id)),
          })),
        ];
      });
      for (const id of destinatariosDe([])) grupos.push({ clave: `ia:${id}`, titulo: 'IA', area_id: null, personas: [id], minimo: 1 });
      return transaction(db, () => {
        let cambio = false;
        for (const { clave, titulo, area_id: areaId, personas, minimo = 2 } of grupos) {
          let grupo = db.prepare('SELECT id, titulo FROM conversaciones WHERE clave = ?').get(clave);
          if (!grupo) {
            if (personas.length < minimo) continue;
            grupo = { id: randomUUID(), titulo };
            db.prepare("INSERT INTO conversaciones (id, tipo, titulo, clave, area_id, creado_en, ultimo_en) VALUES (?, 'grupo', ?, ?, ?, ?, ?)")
              .run(grupo.id, titulo, clave, areaId, ahora, ahora);
            cambio = true;
          }
          if (grupo.titulo !== titulo) {
            db.prepare('UPDATE conversaciones SET titulo = ? WHERE id = ?').run(titulo, grupo.id);
            cambio = true;
          }
          const miembros = idsDeMiembros(grupo.id);
          for (const perfilId of personas.filter((id) => !miembros.includes(id))) {
            db.prepare('INSERT INTO conversacion_miembros (conversacion_id, perfil_id, leido_en) VALUES (?, ?, ?)').run(grupo.id, perfilId, ahora);
            cambio = true;
          }
          for (const perfilId of miembros.filter((id) => !personas.includes(id))) {
            db.prepare('DELETE FROM conversacion_miembros WHERE conversacion_id = ? AND perfil_id = ?').run(grupo.id, perfilId);
            cambio = true;
          }
        }
        const claves = new Set(grupos.map((grupo) => grupo.clave));
        for (const { id, clave } of db.prepare("SELECT id, clave FROM conversaciones WHERE tipo = 'grupo' AND clave IS NOT NULL").all()) {
          if (claves.has(clave)) continue;
          if (clave.startsWith('ia:')) {
            const adjuntos = db.prepare('SELECT id, sha256 FROM mensaje_archivos WHERE conversacion_id = ?').all(id);
            db.prepare('DELETE FROM conversaciones WHERE id = ?').run(id);
            setImmediate(() => soltarArchivos(adjuntos).catch((error) => console.error(error)));
            cambio = true;
            continue;
          }
          const usado = db.prepare(`SELECT 1 FROM mensajes WHERE conversacion_id = ? UNION ALL SELECT 1 FROM mensaje_archivos WHERE conversacion_id = ? LIMIT 1`).get(id, id);
          db.prepare(usado ? 'UPDATE conversaciones SET clave = NULL WHERE id = ?' : 'DELETE FROM conversaciones WHERE id = ?').run(id);
          cambio = true;
        }
        return cambio;
      });
    },

    // Las conversaciones de `yo`, la más reciente primero (las archivadas también: la lista las separa) y, al final, los
    // grupos del tablero donde todavía nadie escribió. El chat con la IA, solo si está configurada o ya se usó.
    listarConversaciones(yo) {
      if (!yo) return [];
      const { proveedor, claves } = this.ajustesIA();
      return db.prepare(`${SELECT_CONVERSACION} WHERE id IN (SELECT conversacion_id FROM conversacion_miembros WHERE perfil_id = ?)
        ORDER BY tipo = 'grupo' AND clave IS NOT NULL AND NOT EXISTS (SELECT 1 FROM mensajes m WHERE m.conversacion_id = conversaciones.id),
          ultimo_en DESC, titulo`).all(yo).map((row) => conversacionFila(row, yo))
        .filter((c) => c.automatico !== 'ia' || c.ultimo || (proveedor && claves[proveedor]));
    },

    // Una conversación con sus mensajes: los últimos MENSAJES_POR_VEZ, o los anteriores a `antes` (para ir subiendo).
    leerConversacion(yo, id, { antes = null } = {}) {
      const row = db.prepare(`${SELECT_CONVERSACION} WHERE id = ?`).get(id);
      const vista = conversacionFila(row, yo);
      if (!vista) return null;
      const filas = db.prepare(`${SELECT_MENSAJE} WHERE m.conversacion_id = ? ${antes ? 'AND m.creado_en < ?' : ''}
        ORDER BY m.creado_en DESC, m.rowid DESC LIMIT ?`).all(...[id, antes, MENSAJES_POR_VEZ + 1].filter((valor) => valor !== null));
      const hayMas = filas.length > MENSAJES_POR_VEZ;
      return { conversacion: vista, mensajes: filas.slice(0, MENSAJES_POR_VEZ).reverse().map((m) => mensajeFila(m, row, yo)), hay_mas: hayMas };
    },

    // Abrir una conversación con alguien devuelve la que ya había; un grupo o una sugerencia siempre es nueva.
    crearConversacion(quien, datos) {
      const yo = conPerfil(quien);
      const ahora = new Date().toISOString();
      if (datos.tipo === 'directa') {
        if (datos.con === yo) throw httpError(422, 'contigo_mismo');
        verificarPersonas([datos.con], 'perfil_invalido');
        const clave = [yo, datos.con].sort().join(':');
        return transaction(db, () => {
          let id = db.prepare('SELECT id FROM conversaciones WHERE clave = ?').get(clave)?.id;
          if (!id) {
            id = randomUUID();
            db.prepare("INSERT INTO conversaciones (id, tipo, clave, creado_por, creado_en, ultimo_en) VALUES (?, 'directa', ?, ?, ?, ?)").run(id, clave, yo, ahora, ahora);
            const entrar = db.prepare('INSERT INTO conversacion_miembros (conversacion_id, perfil_id, leido_en) VALUES (?, ?, ?)');
            entrar.run(id, yo, ahora);
            entrar.run(id, datos.con, null);
          }
          if (datos.texto) escribirMensaje(db.prepare(`${SELECT_CONVERSACION} WHERE id = ?`).get(id), quien, { texto: datos.texto }, ahora);
          return conversacion(yo, id);
        });
      }
      let otros;
      if (datos.tipo === 'grupo') {
        otros = datos.miembros.filter((id) => id !== yo);
        if (otros.length === 0) throw httpError(422, 'miembros_invalidos');
        verificarPersonas(otros, 'miembros_invalidos');
      } else {
        if (datos.area_id) verificarArea(datos.area_id);
        verificarPersonas(datos.personas, 'personas_invalidas');
        verificarOrganizacion(yo, datos.organizacion_id);
        verificarProyecto(yo, datos.proyecto_id);
        const delArea = datos.area_id ? destinatariosDe([datos.area_id]) : [];
        const deLaOrganizacion = (id) => (id ? personasDeOrganizacion(db.prepare(`${SELECT_ORGANIZACION} WHERE id = ?`).get(id)) : []);
        // Un proyecto suelto, sin organización, es de todos.
        const proyectoElegido = datos.proyecto_id ? proyecto(yo, datos.proyecto_id) : null;
        const delProyecto = !proyectoElegido ? [] : proyectoElegido.organizacion_id ? deLaOrganizacion(proyectoElegido.organizacion_id) : destinatariosDe([]);
        otros = [...new Set([...deLaOrganizacion(datos.organizacion_id), ...delProyecto, ...delArea, ...datos.personas])].filter((id) => id !== yo);
        if (otros.length === 0) throw httpError(422, 'sin_destinatarios');
      }
      const id = randomUUID();
      return transaction(db, () => {
        db.prepare(`INSERT INTO conversaciones (id, tipo, titulo, creado_por, anonima, area_id, organizacion_id, proyecto_id, estado, creado_en, ultimo_en)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, datos.tipo, datos.titulo, yo, datos.anonima ? 1 : 0, datos.area_id ?? null,
          datos.organizacion_id ?? null, datos.proyecto_id ?? null,
          datos.tipo === 'sugerencia' ? 'abierta' : null, ahora, ahora);
        const entrar = db.prepare('INSERT INTO conversacion_miembros (conversacion_id, perfil_id, leido_en) VALUES (?, ?, ?)');
        entrar.run(id, yo, ahora);
        for (const otro of otros) entrar.run(id, otro, null);
        const row = db.prepare(`${SELECT_CONVERSACION} WHERE id = ?`).get(id);
        if (datos.tipo === 'grupo') escribirMensaje(row, quien, { texto: `creó el grupo con ${nombresDe(otros)}`, tipo: 'aviso' }, ahora);
        if (datos.texto) escribirMensaje(row, quien, { texto: datos.texto }, ahora);
        return conversacion(yo, id);
      });
    },

    // Solo sus miembros escriben. En una sugerencia, que conteste alguien que no la dejó la marca respondida; que escriba
    // quien la dejó la vuelve a abrir.
    enviarMensaje(quien, id, { texto, archivos = [], respuesta_a: respuestaA }) {
      const yo = conPerfil(quien);
      const row = db.prepare(`${SELECT_CONVERSACION} WHERE id = ?`).get(id);
      if (!row || !membresia(yo, id)) return null;
      if (respuestaA && !db.prepare('SELECT 1 FROM mensajes WHERE id = ? AND conversacion_id = ?').get(respuestaA, id)) throw httpError(422, 'respuesta_invalida');
      // Los adjuntos: borradores de quien escribe, en esta conversación y ya subidos enteros.
      const borrador = db.prepare(`SELECT 1 FROM mensaje_archivos WHERE id = ? AND conversacion_id = ? AND mensaje_id IS NULL AND perfil_id = ?
        AND subido IS NULL AND sha256 IS NOT NULL`);
      if (archivos.some((archivoId) => !borrador.get(archivoId, id, yo))) throw httpError(422, 'archivos_invalidos');
      return transaction(db, () => {
        const mensajeId = escribirMensaje(row, quien, { texto, respuesta_a: respuestaA });
        const adjuntar = db.prepare('UPDATE mensaje_archivos SET mensaje_id = ?, orden = ? WHERE id = ?');
        archivos.forEach((archivoId, orden) => adjuntar.run(mensajeId, orden, archivoId));
        if (row.tipo === 'sugerencia') {
          const estado = row.creado_por === yo ? (row.estado === 'cerrada' ? 'abierta' : row.estado) : 'respondida';
          if (estado !== row.estado) db.prepare('UPDATE conversaciones SET estado = ? WHERE id = ?').run(estado, id);
        }
        return mensajeFila(db.prepare(`${SELECT_MENSAJE} WHERE m.id = ?`).get(mensajeId), row, yo);
      });
    },

    // Cada uno borra solo sus mensajes (no los avisos del tablero). Devuelve de qué conversación era.
    async borrarMensaje(quien, id) {
      const yo = conPerfil(quien);
      const mensaje = db.prepare('SELECT conversacion_id, perfil_id, tipo, ia FROM mensajes WHERE id = ?').get(id);
      if (!mensaje || !membresia(yo, mensaje.conversacion_id)) return null;
      // El de la IA lo borra quien la llamó.
      const autor = mensaje.ia ? JSON.parse(mensaje.ia).pedida_por_id : mensaje.perfil_id;
      if (mensaje.tipo !== 'mensaje' || autor !== yo) throw httpError(403, 'solo_el_autor');
      const adjuntos = db.prepare('SELECT id, sha256 FROM mensaje_archivos WHERE mensaje_id = ?').all(id);
      db.prepare('DELETE FROM mensajes WHERE id = ?').run(id);
      await soltarArchivos(adjuntos);
      return mensaje.conversacion_id;
    },

    // La memoria de la IA que ve `yo`, lo último primero: la de su chat a solas (privada) y la de las conversaciones donde está.
    memoriaDeIA(yo) {
      if (!yo) return { privada: [], general: [] };
      const notas = db.prepare(`SELECT n.id, n.conversacion_id, n.texto, n.creado_en, n.actualizado_en FROM memoria_ia n
        JOIN conversacion_miembros m ON m.conversacion_id = n.conversacion_id AND m.perfil_id = ? ORDER BY n.actualizado_en DESC, n.rowid DESC`).all(yo);
      const vistas = new Map([...new Set(notas.map((n) => n.conversacion_id))].map((id) => [id, conversacionFila(db.prepare(`${SELECT_CONVERSACION} WHERE id = ?`).get(id), yo)]));
      const salida = { privada: [], general: [] };
      for (const nota of notas) {
        const vista = vistas.get(nota.conversacion_id);
        if (vista.automatico === 'ia') salida.privada.push(fila(nota));
        else salida.general.push({ ...nota, conversacion: nombreDeConversacion(vista, yo) });
      }
      return salida;
    },
    conversacionDeNotaDeIA(id) {
      return db.prepare('SELECT conversacion_id FROM memoria_ia WHERE id = ?').get(id)?.conversacion_id ?? null;
    },
    // Guarda una nota (o corrige `reemplaza`) en una conversación de quien la guarda. Una igual no se repite.
    anotarEnMemoriaDeIA(quien, { texto, conversacion_id: conversacionId, reemplaza }) {
      const yo = conPerfil(quien);
      const ahora = new Date().toISOString();
      const leer = (id) => fila(db.prepare('SELECT id, conversacion_id, texto, creado_en, actualizado_en FROM memoria_ia WHERE id = ?').get(id));
      if (reemplaza) {
        const actual = leer(reemplaza);
        if (!actual || !membresia(yo, actual.conversacion_id)) return null;
        db.prepare('UPDATE memoria_ia SET texto = ?, actualizado_en = ? WHERE id = ?').run(texto, ahora, reemplaza);
        return leer(reemplaza);
      }
      const destino = conversacionId ?? db.prepare('SELECT id FROM conversaciones WHERE clave = ?').get(`ia:${yo}`)?.id;
      if (!destino || !membresia(yo, destino)) throw httpError(422, 'conversacion_invalida');
      const notas = db.prepare('SELECT id, texto FROM memoria_ia WHERE conversacion_id = ?').all(destino);
      const igual = notas.find((n) => n.texto.toLowerCase() === texto.toLowerCase());
      if (igual) return leer(igual.id);
      if (notas.length >= MAX_NOTAS_DE_IA) throw httpError(422, 'memoria_de_ia_llena');
      const id = randomUUID();
      db.prepare('INSERT INTO memoria_ia (id, conversacion_id, texto, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?)').run(id, destino, texto, ahora, ahora);
      return leer(id);
    },
    borrarDeMemoriaDeIA(quien, id) {
      const conversacionId = this.conversacionDeNotaDeIA(id);
      if (!conversacionId || !membresia(conPerfil(quien), conversacionId)) return false;
      return db.prepare('DELETE FROM memoria_ia WHERE id = ?').run(id).changes > 0;
    },
    // Lo que la IA recuerda al contestar en una conversación: a solas, todo lo que ve esa persona; con otras, solo lo que se
    // aprendió en conversaciones donde están todas las de aquí (así lo privado no sale en un grupo).
    memoriaParaCharla(yo, conversacionId) {
      const aqui = idsDeMiembros(conversacionId);
      const caben = new Map();
      const { privada, general } = this.memoriaDeIA(yo);
      let usado = 0;
      return [...privada.map((n) => ({ ...n, conversacion: 'su chat contigo' })), ...general]
        .filter(({ conversacion_id: id }) => {
          if (!caben.has(id)) {
            const suyos = new Set(idsDeMiembros(id));
            caben.set(id, aqui.every((perfilId) => suyos.has(perfilId)));
          }
          return caben.get(id);
        })
        .sort((a, b) => Number(b.conversacion_id === conversacionId) - Number(a.conversacion_id === conversacionId) || b.actualizado_en.localeCompare(a.actualizado_en))
        .filter((n) => (usado += n.texto.length + 60) <= MAX_MEMORIA_EN_CHARLA);
    },

    // Si un mensaje es para la IA: se escribió en el chat a solas con ella, la etiqueta (@IA), le habla por su nombre o responde a uno suyo.
    esParaLaIA(id) {
      const m = db.prepare(`SELECT m.texto, m.perfil_id, m.tipo, c.clave, r.ia AS respuesta_ia FROM mensajes m JOIN conversaciones c ON c.id = m.conversacion_id
        LEFT JOIN mensajes r ON r.id = m.respuesta_a WHERE m.id = ?`).get(id);
      if (!m || m.tipo !== 'mensaje' || !m.perfil_id) return false;
      return Boolean(m.clave?.startsWith('ia:') || m.respuesta_ia || llamaALaIA(m.texto));
    },

    // Lo que no puede salir en una conversación con otras personas: lo que `yo` ve y alguna de ellas no (organizaciones,
    // proyectos, sus pendientes y su historial) y sus otras conversaciones. A solas, nada.
    privadoEnConversacion(yo, conversacionId) {
      const otros = idsDeMiembros(conversacionId).filter((id) => id !== yo);
      if (otros.length === 0) return new Set();
      const ids = (filas) => filas.map((row) => row.id);
      const ocultos = new Set(ids(db.prepare('SELECT conversacion_id AS id FROM conversacion_miembros WHERE perfil_id = ? AND conversacion_id != ?').all(yo, conversacionId)));
      for (const otro of otros) {
        for (const id of ids(db.prepare(`SELECT id FROM organizaciones WHERE id NOT IN (${ORGANIZACIONES_VISIBLES})`).all(otro))) ocultos.add(id);
        for (const id of ids(db.prepare(`SELECT id FROM proyectos WHERE id NOT IN (${PROYECTOS_VISIBLES})`).all(otro))) ocultos.add(id);
        for (const id of ids(db.prepare(`SELECT id FROM pendientes WHERE NOT ${PENDIENTE_VISIBLE}`).all(otro))) ocultos.add(id);
      }
      // El historial de lo privado que ya se borró.
      for (const id of ids(db.prepare('SELECT id FROM actividad WHERE privado_de IS NOT NULL').all())) ocultos.add(id);
      return ocultos;
    },

    // La IA contesta en el buzón a `mensajeId`, con las herramientas del MCP (`herramientas`, que hace `usar`). Lee los últimos
    // mensajes de la conversación con sus imágenes. Si quien la llama dejó la sugerencia y es anónima, contesta sin herramientas:
    // usarlas mostraría quién es. Devuelve lo que contestó.
    async contestarConIA(quien, mensajeId, bases, { herramientas, usar, guia }) {
      const yo = quien.perfil_id;
      const { proveedor, modelos, claves, instrucciones } = this.ajustesIA();
      if (!proveedor) throw httpError(422, 'ia_no_configurada');
      if (!claves[proveedor]) throw httpError(422, 'ia_sin_clave');
      const pedido = db.prepare(`${SELECT_MENSAJE} WHERE m.id = ?`).get(mensajeId);
      const row = pedido && db.prepare(`${SELECT_CONVERSACION} WHERE id = ?`).get(pedido.conversacion_id);
      const vista = conversacionFila(row, yo);
      if (!vista) return null;
      const anonimo = ocultoDe(row) === yo;
      const nombre = anonimo ? 'quien dejó la sugerencia' : quien.nombre;
      const filas = db.prepare(`${SELECT_MENSAJE} WHERE m.conversacion_id = ? AND (m.creado_en < ? OR m.id = ?) ORDER BY m.creado_en DESC, m.rowid DESC LIMIT ?`)
        .all(row.id, pedido.creado_en, mensajeId, MENSAJES_PARA_CHARLA).reverse();
      const citado = pedido.respuesta_a && !filas.some((m) => m.id === pedido.respuesta_a) ? db.prepare(`${SELECT_MENSAJE} WHERE m.id = ?`).get(pedido.respuesta_a) : null;
      // `null`: como lo ve cualquiera (quien dejó una anónima sale como Anónimo).
      const mensajes = [...(citado ? [citado] : []), ...filas].map((m) => mensajeFila(m, row, null));
      const fecha = (iso) => new Date(iso).toLocaleString('es-PE', { timeZone: 'America/Lima', dateStyle: 'short', timeStyle: 'short' });
      const imagenes = [];
      // Primero las del mensaje que la llama y el que cita; después, las más nuevas.
      const conFotos = [...mensajes].reverse().sort((a, b) => Number([mensajeId, pedido.respuesta_a].includes(b.id)) - Number([mensajeId, pedido.respuesta_a].includes(a.id)));
      for (const m of conFotos) {
        for (const archivo of m.archivos) {
          if (imagenes.length >= MAX_IMAGENES_CHARLA || !IMAGENES_PARA_IA.includes(archivo.tipo) || archivo.tamano > MAX_IMAGEN_OBSERVACIONES_BYTES) continue;
          const contenido = await leerContenido(db.prepare('SELECT sha256 FROM mensaje_archivos WHERE id = ?').get(archivo.id).sha256);
          if (contenido) imagenes.push({ tipo: archivo.tipo, datos: contenido.toString('base64'), nombre: `«${archivo.nombre}» de ${m.autor}` });
        }
      }
      const linea = (m) => {
        if (m.tipo === 'aviso') return `${fecha(m.creado_en)} · (${m.autor} ${m.texto})`;
        const archivos = m.archivos.map((a) => `${a.nombre} (${a.tipo}): buzon/archivos/${a.id}`);
        return `${fecha(m.creado_en)} · ${m.ia ? 'IA (tú)' : m.autor}${m.respuesta && !m.respuesta.borrado ? ` [responde a ${m.respuesta.autor}: «${m.respuesta.extracto}»]` : ''}: ${m.texto || '(sin texto)'}`
          + (archivos.length ? ` [adjuntos: ${archivos.join('; ')}]` : '');
      };
      const sola = vista.automatico === 'ia';
      const texto = [
        sola ? `Tu chat a solas con ${nombre}.`
          : `Conversación del buzón: «${nombreDeConversacion(vista, yo)}» (id ${row.id}).${row.anonima ? ' Es una sugerencia anónima: no intentes averiguar quién la dejó.' : ` Están: ${nombresDe(idsDeMiembros(row.id))}.`}`,
        ...(vista.para ? [`Es para: ${vista.para}. Estado: ${vista.estado}.`] : []),
        '',
        'Últimos mensajes, en orden:',
        ...mensajes.slice(0, -1).map(linea),
        '',
        `Contesta a este mensaje de ${nombre}:`,
        linea(mensajes.at(-1)),
        ...(imagenes.length ? ['', `Imágenes: ${imagenes.map((im, i) => `Imagen ${i + 1} es ${im.nombre}`).join('; ')}.`] : []),
      ].join('\n');
      return conversar({
        proveedor,
        modelo: modelos[proveedor] ?? PROVEEDORES_IA[proveedor].modelo,
        clave: claves[proveedor],
        base: bases[proveedor],
        sistema: instruccionesCharla({
          guia,
          quien: nombre,
          sola,
          conHerramientas: !anonimo,
          memoria: this.memoriaParaIA(),
          // Para quien dejó una sugerencia anónima, nada: lo que recuerda podría mostrar quién es.
          recuerdos: anonimo ? [] : this.memoriaParaCharla(yo, row.id).map((n) => ({ id: n.id.slice(0, 8), texto: n.texto, de: n.conversacion, en: n.actualizado_en.slice(0, 10) })),
          extra: instrucciones,
          hoy: new Date().toLocaleString('es-PE', { timeZone: 'America/Lima', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric', hour: '2-digit', minute: '2-digit' }),
        }),
        texto,
        imagenes: imagenes.map(({ tipo, datos }) => ({ tipo, datos })),
        herramientas: anonimo ? [] : herramientas,
        usar,
      });
    },

    // Deja en la conversación lo que contestó la IA, si quien la llamó sigue ahí y su mensaje no se borró.
    escribirComoIA(quien, mensajeId, { texto, acciones }) {
      const pedido = db.prepare('SELECT conversacion_id FROM mensajes WHERE id = ?').get(mensajeId);
      const row = pedido && db.prepare(`${SELECT_CONVERSACION} WHERE id = ?`).get(pedido.conversacion_id);
      if (!row || !membresia(quien.perfil_id, row.id)) return false;
      transaction(db, () => escribirMensaje(row, { perfil_id: null, nombre: 'IA' }, {
        texto: texto.slice(0, MAX_MENSAJE_DE_IA),
        // A solas no hace falta citar.
        respuesta_a: row.clave?.startsWith('ia:') ? null : mensajeId,
        ia: { pedida_por: quien.nombre, pedida_por_id: quien.perfil_id, acciones },
      }));
      return true;
    },

    // La reacción de cada quien a un mensaje: otra reemplaza la que tenía y null la quita. No cuenta como mensaje sin leer.
    reaccionar(quien, id, { emoji }) {
      const yo = conPerfil(quien);
      const mensaje = db.prepare(`${SELECT_MENSAJE} WHERE m.id = ?`).get(id);
      if (!mensaje || !membresia(yo, mensaje.conversacion_id)) return null;
      if (mensaje.tipo !== 'mensaje') throw httpError(422, 'no_se_reacciona');
      if (emoji === null) db.prepare('DELETE FROM mensaje_reacciones WHERE mensaje_id = ? AND perfil_id = ?').run(id, yo);
      else {
        db.prepare(`INSERT INTO mensaje_reacciones (mensaje_id, perfil_id, emoji, creado_en) VALUES (?, ?, ?, ?)
          ON CONFLICT (mensaje_id, perfil_id) DO UPDATE SET emoji = excluded.emoji`).run(id, yo, emoji, new Date().toISOString());
      }
      return mensajeFila(mensaje, db.prepare(`${SELECT_CONVERSACION} WHERE id = ?`).get(mensaje.conversacion_id), yo);
    },

    // Un adjunto del buzón se sube antes de enviar el mensaje (queda como borrador de quien lo sube). Lo grande llega por
    // partes, como en el chat de un pendiente: la primera trae el tamaño total y crea la fila.
    async subirAlBuzon(quien, conversacionId, { nombre, contenido = null, tamano = null, parte = null }) {
      const yo = conPerfil(quien);
      if (!membresia(yo, conversacionId)) return null;
      const primera = contenido ?? parte;
      if (primera.length === 0) throw httpError(422, 'archivo_vacio');
      await limpiarBorradores();
      const id = randomUUID();
      const ahora = new Date().toISOString();
      const insertar = (subido, hash) => db.prepare(`INSERT INTO mensaje_archivos (id, conversacion_id, nombre, tipo, tamano, subido, perfil_id, creado_en, sha256)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`).run(id, conversacionId, nombre, tipoDeArchivo(primera), tamano ?? primera.length, subido, yo, ahora, hash);
      if (contenido || primera.length === tamano) {
        await guardarContenido(primera, (hash) => insertar(null, hash));
      } else {
        if (primera.length > tamano) throw httpError(422, 'parte_invalida');
        await writeFile(parcialDeArchivo(id), primera, { mode: 0o600 });
        insertar(primera.length, null);
      }
      return this.archivoDelBuzon(yo, id);
    },

    async seguirSubidaAlBuzon(quien, id, { desde, parte }) {
      const yo = conPerfil(quien);
      const actual = db.prepare('SELECT id, conversacion_id, tamano, subido, perfil_id FROM mensaje_archivos WHERE id = ? AND mensaje_id IS NULL').get(id);
      if (!actual || actual.perfil_id !== yo || !membresia(yo, actual.conversacion_id)) return null;
      if (recibiendoArchivos.has(id) || actual.subido === null || desde !== actual.subido) throw httpError(409, 'parte_fuera_de_orden');
      if (parte.length === 0 || actual.subido + parte.length > actual.tamano) throw httpError(422, 'parte_invalida');
      recibiendoArchivos.add(id);
      try {
        await appendFile(parcialDeArchivo(id), parte);
        const { size: subido } = await stat(parcialDeArchivo(id));
        if (subido !== actual.subido + parte.length) throw new Error(`El archivo ${id} quedó con ${subido} bytes`);
        if (subido < actual.tamano) db.prepare('UPDATE mensaje_archivos SET subido = ? WHERE id = ?').run(subido, id);
        else await adoptarArchivo(parcialDeArchivo(id), (hash) => db.prepare('UPDATE mensaje_archivos SET subido = NULL, sha256 = ? WHERE id = ?').run(hash, id));
      } catch (error) {
        const fallido = db.prepare('SELECT id, sha256 FROM mensaje_archivos WHERE id = ?').get(id);
        db.prepare('DELETE FROM mensaje_archivos WHERE id = ?').run(id);
        await soltarArchivos([fallido ?? { id, sha256: null }]);
        throw error;
      } finally {
        recibiendoArchivos.delete(id);
      }
      return this.archivoDelBuzon(yo, id);
    },

    // Lo que se ve de un adjunto: si ya está en un mensaje, lo ven los miembros; si es un borrador, solo quien lo subió.
    archivoDelBuzon(yo, id) {
      if (!yo) return null;
      return fila(db.prepare(`SELECT a.id, a.conversacion_id, a.mensaje_id, a.nombre, a.tipo, a.tamano, a.subido FROM mensaje_archivos a
        JOIN conversacion_miembros m ON m.conversacion_id = a.conversacion_id AND m.perfil_id = ?
        WHERE a.id = ? AND (a.mensaje_id IS NOT NULL OR a.perfil_id = ?)`).get(yo, id, yo));
    },

    async leerArchivoDelBuzon(yo, id) {
      const archivo = this.archivoDelBuzon(yo, id);
      if (!archivo || archivo.subido !== null) return null;
      const { sha256 } = db.prepare('SELECT sha256 FROM mensaje_archivos WHERE id = ?').get(id);
      try {
        const { size } = await stat(blob(sha256));
        return { nombre: archivo.nombre, tipo: archivo.tipo, tamano: size, ruta: blob(sha256) };
      } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
      }
    },

    // Quitar un adjunto antes de enviar el mensaje (o uno que quedó a medias).
    async quitarDelBuzon(quien, id) {
      const yo = conPerfil(quien);
      const archivo = db.prepare('SELECT id, sha256, perfil_id, mensaje_id FROM mensaje_archivos WHERE id = ?').get(id);
      if (!archivo || archivo.perfil_id !== yo || recibiendoArchivos.has(id)) return false;
      if (archivo.mensaje_id) throw httpError(409, 'archivo_de_mensaje');
      db.prepare('DELETE FROM mensaje_archivos WHERE id = ?').run(id);
      await soltarArchivos([archivo]);
      return true;
    },

    marcarConversacionLeida(yo, id) {
      if (!yo || !membresia(yo, id)) return false;
      db.prepare('UPDATE conversacion_miembros SET leido_en = ? WHERE conversacion_id = ? AND perfil_id = ?').run(new Date().toISOString(), id, yo);
      return true;
    },

    // Silenciar o archivar es de cada uno; el nombre y los miembros de un grupo los cambia cualquiera de ellos (y cada uno se
    // puede salir); una sugerencia la cierra o la abre cualquiera de sus miembros. Lo que cambia para todos deja un aviso.
    actualizarConversacion(quien, id, cambios) {
      const yo = conPerfil(quien);
      const row = db.prepare(`${SELECT_CONVERSACION} WHERE id = ?`).get(id);
      if (!row || !membresia(yo, id)) return null;
      const deGrupo = ['titulo', 'agregar', 'salir'].some((campo) => campo in cambios);
      if (deGrupo && row.tipo !== 'grupo') throw httpError(422, 'solo_en_grupos');
      if (deGrupo && row.clave) throw httpError(422, 'grupo_automatico');
      if ('estado' in cambios && row.tipo !== 'sugerencia') throw httpError(422, 'solo_en_sugerencias');
      const agregar = (cambios.agregar ?? []).filter((perfilId) => !membresia(perfilId, id));
      verificarPersonas(agregar, 'miembros_invalidos');
      if (idsDeMiembros(id).length + agregar.length > MAX_MIEMBROS_CONVERSACION) throw httpError(422, 'miembros_invalidos');
      return transaction(db, () => {
        const ahora = new Date().toISOString();
        for (const campo of ['silenciada', 'archivada']) {
          if (campo in cambios) db.prepare(`UPDATE conversacion_miembros SET ${campo} = ? WHERE conversacion_id = ? AND perfil_id = ?`).run(cambios[campo] ? 1 : 0, id, yo);
        }
        if ('titulo' in cambios && cambios.titulo !== row.titulo) {
          db.prepare('UPDATE conversaciones SET titulo = ? WHERE id = ?').run(cambios.titulo, id);
          escribirMensaje(row, quien, { texto: `le cambió el nombre al grupo: «${cambios.titulo}»`, tipo: 'aviso' }, ahora);
        }
        if (agregar.length) {
          const entrar = db.prepare('INSERT INTO conversacion_miembros (conversacion_id, perfil_id, leido_en) VALUES (?, ?, NULL)');
          for (const perfilId of agregar) entrar.run(id, perfilId);
          escribirMensaje(row, quien, { texto: `agregó a ${nombresDe(agregar)}`, tipo: 'aviso' }, ahora);
        }
        if ('estado' in cambios && cambios.estado !== row.estado && !(cambios.estado === 'abierta' && row.estado === 'respondida')) {
          db.prepare('UPDATE conversaciones SET estado = ? WHERE id = ?').run(cambios.estado, id);
          escribirMensaje(row, quien, { texto: cambios.estado === 'cerrada' ? 'cerró la sugerencia' : 'volvió a abrir la sugerencia', tipo: 'aviso' }, ahora);
        }
        if (cambios.salir) {
          escribirMensaje(row, quien, { texto: 'salió del grupo', tipo: 'aviso' }, ahora);
          db.prepare('DELETE FROM conversacion_miembros WHERE conversacion_id = ? AND perfil_id = ?').run(id, yo);
          if (idsDeMiembros(id).length === 0) {
            // Sin nadie, la conversación se va con sus mensajes y adjuntos (el contenido, si nadie más lo usa).
            const adjuntos = db.prepare('SELECT id, sha256 FROM mensaje_archivos WHERE conversacion_id = ?').all(id);
            db.prepare('DELETE FROM conversaciones WHERE id = ?').run(id);
            setImmediate(() => soltarArchivos(adjuntos).catch((error) => console.error(error)));
          }
          return { salio: true };
        }
        return conversacion(yo, id);
      });
    },

    // Una sugerencia se vuelve pendiente (lo hace quien la recibió, no quien la dejó): en su descripción va lo que se habló,
    // sin el nombre de quien la dejó si fue anónima. La sugerencia queda cerrada y con un aviso que enlaza al pendiente.
    pendienteDeSugerencia(quien, id, { texto, perfil_id: perfilId = null, proyecto_id: proyectoId }) {
      const yo = conPerfil(quien);
      const row = db.prepare(`${SELECT_CONVERSACION} WHERE id = ?`).get(id);
      if (!row || !membresia(yo, id)) return null;
      if (row.tipo !== 'sugerencia') throw httpError(422, 'solo_en_sugerencias');
      if (row.creado_por === yo) throw httpError(403, 'la_dejaste_tu');
      if (row.pendiente_id && db.prepare('SELECT 1 FROM pendientes WHERE id = ?').get(row.pendiente_id)) throw httpError(409, 'ya_es_pendiente');
      const parrafo = (contenido) => ({ type: 'paragraph', content: contenido });
      const textoPlano = (valor) => ({ type: 'text', text: valor, styles: {} });
      const mensajes = db.prepare(`${SELECT_MENSAJE} WHERE m.conversacion_id = ? AND m.tipo = 'mensaje' ORDER BY m.creado_en, m.rowid`).all(id)
        .map((m) => mensajeFila(m, row, null));
      const descripcion = [
        parrafo([textoPlano(`A partir de una sugerencia${row.anonima ? ' anónima' : ''} del buzón: «${row.titulo}»`)]),
        ...mensajes.slice(0, 40).map((m) => ({ type: 'quote', content: [textoPlano(`${m.autor}: ${m.texto}`)] })),
      ];
      const elSuyo = proyectoId !== undefined ? proyectoId
        : [row.proyecto_id, row.organizacion_id && sinProyectoDe(row.organizacion_id)?.id].find((uno) => uno && proyecto(yo, uno));
      const proyectoDeSugerencia = elSuyo === undefined ? {} : { proyecto_id: elSuyo };
      const creado = this.crearPendiente(quien, {
        texto: (texto ?? row.titulo).slice(0, MAX_TEXTO),
        perfil_id: perfilId,
        // Si no se dice, el proyecto sobre el que era la sugerencia o, si era para toda una organización, su «Sin proyecto».
        ...proyectoDeSugerencia,
        ...(row.area_id && { area_id: row.area_id }),
        descripcion: JSON.stringify(descripcion),
      });
      transaction(db, () => {
        db.prepare("UPDATE conversaciones SET pendiente_id = ?, estado = 'cerrada' WHERE id = ?").run(creado.id, id);
        escribirMensaje(row, quien, { texto: `creó el pendiente #${creado.numero} a partir de esta sugerencia`, tipo: 'aviso' });
      });
      return { pendiente: creado, conversacion: conversacion(yo, id) };
    },

    // A quiénes avisar de un cambio en una conversación (sus miembros).
    miembrosDeConversacion: (id) => idsDeMiembros(id),
    conversacionDeMensaje: (id) => db.prepare('SELECT conversacion_id FROM mensajes WHERE id = ?').get(id)?.conversacion_id ?? null,
    // Cuántas conversaciones tienen mensajes sin leer (sin contar las silenciadas), para mi_bandeja y el correo.
    mensajesSinLeer(yo) {
      if (!yo) return [];
      return this.listarConversaciones(yo).filter((c) => c.sin_leer > 0);
    },

    crearEtiqueta({ nombre, color }) {
      const { total } = db.prepare('SELECT COUNT(*) AS total FROM etiquetas').get();
      const id = randomUUID();
      sinDuplicados('etiqueta_duplicada', () => db.prepare('INSERT INTO etiquetas (id, nombre, color, creado_en) VALUES (?, ?, ?, ?)')
        .run(id, nombre, color ?? COLORES[total % COLORES.length], new Date().toISOString()));
      return etiqueta(id);
    },

    actualizarEtiqueta(id, changes) {
      if (!etiqueta(id)) return null;
      const campos = Object.keys(changes);
      if (campos.length) {
        sinDuplicados('etiqueta_duplicada', () => db.prepare(`UPDATE etiquetas SET ${campos.map((campo) => `${campo} = ?`).join(', ')} WHERE id = ?`)
          .run(...campos.map((campo) => changes[campo]), id));
      }
      return etiqueta(id);
    },

    // Se quita de todos los pendientes que la tenían (ON DELETE CASCADE).
    borrarEtiqueta: (id) => db.prepare('DELETE FROM etiquetas WHERE id = ?').run(id).changes > 0,

    // Para los cambios en tiempo real: de qué pendiente es un mensaje o un archivo, y si alguien puede ver un pendiente
    // (uno que ya no existe no guarda secretos).
    pendienteDeComentario: (id) => db.prepare('SELECT pendiente_id FROM comentarios WHERE id = ?').get(id)?.pendiente_id ?? null,
    pendienteDeArchivo: (id) => db.prepare('SELECT pendiente_id FROM archivos WHERE id = ?').get(id)?.pendiente_id ?? null,
    puedeVerPendiente: (yo, id) => !db.prepare('SELECT 1 FROM pendientes WHERE id = ?').get(id)
      || Boolean(db.prepare(`SELECT 1 FROM pendientes WHERE id = ? AND ${PENDIENTE_VISIBLE}`).get(id, yo)),

    // La fuente y el tamaño de letra de cada persona (la cuenta del equipo tiene los suyos), o null si no eligió.
    apariencia(yo) {
      const guardada = db.prepare('SELECT valor FROM ajustes WHERE clave = ?').get(`apariencia:${yo ?? 'equipo'}`);
      return guardada ? JSON.parse(guardada.valor) : null;
    },

    guardarApariencia(yo, apariencia) {
      db.prepare('INSERT INTO ajustes (clave, valor) VALUES (?, ?) ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor')
        .run(`apariencia:${yo ?? 'equipo'}`, JSON.stringify(apariencia));
      return apariencia;
    },

    // Presencia: la última vez que cada perfil estuvo en línea.
    guardarVisto: (perfilId, cuando) => db.prepare('UPDATE perfiles SET visto_en = ? WHERE id = ?').run(cuando, perfilId),
    vistos: () => db.prepare('SELECT id, visto_en FROM perfiles').all().map((row) => ({ ...row })),

    // Si le llegan por correo los avisos que no vio. Encendido salvo que lo apague.
    avisosPorCorreo: (yo) => db.prepare('SELECT valor FROM ajustes WHERE clave = ?').get(`avisos_por_correo:${yo}`)?.valor !== 'no',

    guardarAvisosPorCorreo(yo, activo) {
      db.prepare('INSERT INTO ajustes (clave, valor) VALUES (?, ?) ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor')
        .run(`avisos_por_correo:${yo}`, activo ? 'si' : 'no');
      return activo;
    },

    // A quién le toca un correo y con qué: a quien tiene correo, no lo apagó y no recibió ninguno desde `desde`, si su
    // aviso sin ver más viejo lleva más de `esperaMs`. Van todos los que no vio ni le llegaron ya por correo (de los últimos
    // `antiguedadMs`), del más viejo al más nuevo. Solo lo que puede ver, como en la campana.
    // Aparte van los pendientes a su cargo que rebotaron hace más de `esperaMs` y todavía no abrió, y los que le pidieron
    // revisar hace más de `esperaMs` y todavía no abrió: esos se repiten en cada correo (y bastan para mandarlo) hasta que
    // los abra. Cada cosa lleva la organización y el proyecto de su pendiente.
    avisosParaCorreo({ ahora, desde, esperaMs, antiguedadMs }) {
      const hace = (ms) => new Date(ahora - ms).toISOString();
      const desdeIso = new Date(desde).toISOString();
      const perfiles = db.prepare(`SELECT id, nombre, correo FROM perfiles p WHERE coalesce(correo, '') != ''
        AND NOT EXISTS (SELECT 1 FROM ajustes WHERE clave = 'avisos_por_correo:' || p.id AND valor = 'no')
        AND NOT EXISTS (SELECT 1 FROM ajustes WHERE clave = 'ultimo_correo:' || p.id AND valor >= ?)
        AND NOT EXISTS (SELECT 1 FROM notificaciones WHERE perfil_id = p.id AND correo_en >= ?)`).all(desdeIso, desdeIso);
      const sinVer = db.prepare(`SELECT n.id AS notificacion_id, n.creado_en AS avisado_en, a.id, a.pendiente_id, a.texto_pendiente,
          a.perfil_id, a.autor, a.via, a.tipo, a.datos, a.creado_en
        FROM notificaciones n JOIN actividad a ON a.id = n.actividad_id
        WHERE n.perfil_id = ? AND n.leida_en IS NULL AND n.correo_en IS NULL AND n.creado_en > ? AND ${ACTIVIDAD_VISIBLE}
        ORDER BY n.creado_en, n.rowid`);
      const rebotados = db.prepare(`SELECT id, texto, rebotado_en, rebote_nota AS nota, (SELECT nombre FROM perfiles WHERE id = rebotado_por) AS por,
          ${UBICACION}
        FROM pendientes WHERE perfil_id = ? AND rebotado_en IS NOT NULL AND rebote_visto_en IS NULL AND rebotado_en <= ? AND ${PENDIENTE_VISIBLE}
        ORDER BY rebotado_en, rowid`);
      const porRevisar = db.prepare(`SELECT p.id, p.texto, r.pedido_en, (SELECT nombre FROM perfiles WHERE id = r.pedido_por) AS por,
          ${UBICACION.replaceAll('proyecto_id', 'p.proyecto_id')}
        FROM revisiones r JOIN pendientes p ON p.id = r.pendiente_id
        WHERE r.revisor_id = ? AND r.abierto_en IS NULL AND r.pedido_en <= ? AND ${PENDIENTE_VISIBLE} ORDER BY r.pedido_en, r.rowid`);
      const ubicacion = db.prepare(`SELECT ${UBICACION} FROM pendientes WHERE id = ?`);
      // Del buzón, lo no silenciado con mensajes sin leer que llegaron después del último correo y hace más de `esperaMs`.
      const ultimoCorreo = db.prepare('SELECT valor FROM ajustes WHERE clave = ?');
      const mensajesSinLeer = (perfilId) => {
        const desdeCorreo = ultimoCorreo.get(`ultimo_correo:${perfilId}`)?.valor ?? '';
        return this.listarConversaciones(perfilId)
          .filter((c) => !c.silenciada && c.sin_leer > 0 && c.ultimo && c.ultimo.creado_en > desdeCorreo && c.ultimo.creado_en <= hace(esperaMs))
          .map((c) => ({
            id: c.id, nombre: nombreDeConversacion(c, perfilId), sin_leer: c.sin_leer, autor: c.ultimo.autor,
            extracto: c.ultimo.texto.slice(0, MAX_EXTRACTO), creado_en: c.ultimo.creado_en,
          }));
      };
      const conUbicacion = (actividad) => ({ ...actividad, ...(actividad.pendiente_id && ubicacion.get(actividad.pendiente_id)) });
      return perfiles
        .map((perfil) => ({
          perfil: { ...perfil },
          avisos: sinVer.all(perfil.id, hace(antiguedadMs), perfil.id, perfil.id),
          rebotados: rebotados.all(perfil.id, hace(esperaMs), perfil.id).map((row) => ({ ...row })),
          porRevisar: porRevisar.all(perfil.id, hace(esperaMs), perfil.id).map((row) => ({ ...row })),
          mensajes: mensajesSinLeer(perfil.id),
        }))
        .filter(({ avisos, rebotados, porRevisar, mensajes }) => rebotados.length > 0 || porRevisar.length > 0 || mensajes.length > 0
          || (avisos.length > 0 && avisos[0].avisado_en <= hace(esperaMs)))
        .map(({ perfil, avisos, rebotados, porRevisar, mensajes }) => ({
          perfil,
          ids: avisos.map((aviso) => aviso.notificacion_id),
          avisos: avisos.map(({ notificacion_id: _id, avisado_en: _en, ...actividad }) => conUbicacion(actividadFila(actividad))),
          rebotados,
          porRevisar,
          mensajes,
        }));
    },

    // Le llegó el correo a `perfilId` con los avisos `ids`: no se repiten, y hasta dentro de unos días no recibe otro.
    marcarAvisosEnviados(perfilId, ids, ahora) {
      const marcar = db.prepare('UPDATE notificaciones SET correo_en = ? WHERE id = ?');
      transaction(db, () => {
        ids.forEach((id) => marcar.run(new Date(ahora).toISOString(), id));
        db.prepare('INSERT INTO ajustes (clave, valor) VALUES (?, ?) ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor')
          .run(`ultimo_correo:${perfilId}`, new Date(ahora).toISOString());
      });
    },

    // La IA del equipo. Las claves solo salen de aquí hacia el proveedor elegido.
    ajustesIA() {
      const guardado = db.prepare("SELECT valor FROM ajustes WHERE clave = 'ia'").get();
      const ajustes = guardado ? JSON.parse(guardado.valor) : {};
      return {
        proveedor: ajustes.proveedor ?? null,
        instrucciones: ajustes.instrucciones ?? null,
        // Si un pendiente se crea sin tipo, la IA se lo pone (salvo que el equipo lo apague).
        tipo_automatico: ajustes.tipo_automatico ?? true,
        // Si alguien escribe en el chat de un pendiente en Hecho, la IA lee el hilo y anota las observaciones.
        observaciones_automaticas: ajustes.observaciones_automaticas ?? true,
        // Si alguien escribe en el chat de un pendiente en Haciendo sin etiquetar a nadie, la IA avisa a quien debe saberlo.
        avisos_automaticos: ajustes.avisos_automaticos ?? true,
        // Al crear un pendiente, la IA mira cómo está planteado y, solo si hace falta, recomienda en su chat cómo abordarlo.
        recomendaciones_automaticas: ajustes.recomendaciones_automaticas ?? true,
        // Cuando alguien termina una parte de un trabajo y a la siguiente le toca, la IA le deja a su responsable un mensaje
        // de traspaso en el chat de esa parte, con lo que dejó la anterior.
        traspasos_automaticos: ajustes.traspasos_automaticos ?? true,
        // "Escribir con IA" puede usar otra IA (por ejemplo, un modelo más rápido); null = la de arriba.
        redaccion: ajustes.redaccion ?? null,
        modelos: ajustes.modelos ?? {},
        claves: ajustes.claves ?? {},
      };
    },

    tipoAutomatico() {
      const { proveedor, claves, tipo_automatico: tipoAutomatico } = this.ajustesIA();
      return Boolean(proveedor && claves[proveedor] && tipoAutomatico);
    },

    observacionesAutomaticas() {
      const { proveedor, claves, observaciones_automaticas: automaticas } = this.ajustesIA();
      return Boolean(proveedor && claves[proveedor] && automaticas);
    },

    avisosAutomaticos() {
      const { proveedor, claves, avisos_automaticos: automaticos } = this.ajustesIA();
      return Boolean(proveedor && claves[proveedor] && automaticos);
    },

    traspasosAutomaticos() {
      const { proveedor, claves, traspasos_automaticos: automaticos } = this.ajustesIA();
      return Boolean(proveedor && claves[proveedor] && automaticos);
    },

    recomendacionesAutomaticas() {
      const { proveedor, claves, recomendaciones_automaticas: automaticas } = this.ajustesIA();
      return Boolean(proveedor && claves[proveedor] && automaticas);
    },

    guardarAjustesIA(changes) {
      const actual = this.ajustesIA();
      const juntar = (antes, nuevos = {}) => Object.fromEntries(Object.entries({ ...antes, ...nuevos }).filter(([, valor]) => valor !== null));
      const nuevo = {
        proveedor: 'proveedor' in changes ? changes.proveedor : actual.proveedor,
        instrucciones: 'instrucciones' in changes ? changes.instrucciones : actual.instrucciones,
        tipo_automatico: 'tipo_automatico' in changes ? changes.tipo_automatico : actual.tipo_automatico,
        observaciones_automaticas: 'observaciones_automaticas' in changes ? changes.observaciones_automaticas : actual.observaciones_automaticas,
        avisos_automaticos: 'avisos_automaticos' in changes ? changes.avisos_automaticos : actual.avisos_automaticos,
        recomendaciones_automaticas: 'recomendaciones_automaticas' in changes ? changes.recomendaciones_automaticas : actual.recomendaciones_automaticas,
        traspasos_automaticos: 'traspasos_automaticos' in changes ? changes.traspasos_automaticos : actual.traspasos_automaticos,
        redaccion: 'redaccion' in changes ? changes.redaccion : actual.redaccion,
        modelos: juntar(actual.modelos, changes.modelos),
        claves: juntar(actual.claves, changes.claves),
      };
      db.prepare("INSERT INTO ajustes (clave, valor) VALUES ('ia', ?) ON CONFLICT (clave) DO UPDATE SET valor = excluded.valor")
        .run(JSON.stringify(nuevo));
      return nuevo;
    },

    // Le pasa el texto (y las imágenes, si vienen) a la IA con los nombres de las personas y de los proyectos que ve
    // quien pregunta (sin correos ni teléfonos) y devuelve los pendientes que propone, sin crear nada: el tablero los
    // muestra para revisarlos.
    async sugerirPendientes(yo, { texto, imagenes = [], proyecto_id: proyectoId, area_id: areaFija }, bases) {
      verificarProyecto(yo, proyectoId);
      verificarArea(areaFija);
      const { proveedor, modelos, claves, instrucciones } = this.ajustesIA();
      if (!proveedor) throw httpError(422, 'ia_no_configurada');
      if (!claves[proveedor]) throw httpError(422, 'ia_sin_clave');
      const personas = db.prepare('SELECT id, nombre FROM perfiles ORDER BY creado_en, rowid').all();
      const proyectos = db.prepare(`SELECT id FROM proyectos WHERE id IN (${PROYECTOS_VISIBLES})`).all(yo)
        .map(({ id }) => ({ id, etiqueta: etiquetaDeProyecto(id) }))
        .sort((a, b) => a.etiqueta.localeCompare(b.etiqueta, 'es'));
      const etiquetas = this.listarEtiquetas();
      // Los tipos: los del área donde se van a crear o, si no se sabe, los de cada área (cada uno con el de su responsable).
      const areas = this.listarAreas();
      const porClave = new Map(areas.flatMap((a) => a.tipos).map((t) => [t.clave, t]));
      const tipos = areaFija !== undefined ? tiposDeArea(areaFija) : areas.length ? [...porClave.values()] : TIPOS_CONVENCIONALES;
      const sistema = instruccionesIA({
        tipos,
        tiposPorArea: areaFija === undefined && areas.length > 1 ? areas.map((a) => ({ area: a.nombre, tipos: a.tipos })) : null,
        personas: personas.map((p) => p.nombre),
        proyectos: proyectos.map((p) => p.etiqueta),
        etiquetas: etiquetas.map((e) => e.nombre),
        proyectoPorDefecto: proyectoId && etiquetaDeProyecto(proyectoId),
        memoria: this.memoriaParaIA(),
        extra: instrucciones,
        hoy: new Date().toLocaleDateString('es-CR', { timeZone: 'America/Costa_Rica', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
      });
      const sugerencias = await pedirPendientes({
        proveedor,
        modelo: modelos[proveedor] ?? PROVEEDORES_IA[proveedor].modelo,
        clave: claves[proveedor],
        base: bases[proveedor],
        sistema,
        texto: texto || 'Saca los pendientes de las imágenes.',
        imagenes,
        tipos,
      });
      // La IA contesta con nombres: se pasan a ids. Un proyecto vale con su etiqueta completa o, si no se repite, solo con su nombre.
      const normal = (valor) => valor.trim().replace(/^@/, '').toLocaleLowerCase('es');
      const perfilDe = (nombre) => (nombre && personas.find((p) => normal(p.nombre) === normal(nombre))?.id) ?? null;
      const proyectoDe = (nombre) => {
        if (!nombre) return null;
        const exacto = proyectos.find((p) => normal(p.etiqueta) === normal(nombre));
        const porNombre = proyectos.filter((p) => normal(p.etiqueta.split(' › ').pop()) === normal(nombre));
        return exacto?.id ?? (porNombre.length === 1 ? porNombre[0].id : null);
      };
      // Las imágenes que muestran cada tarea, por su posición entre las enviadas (desde 0). Si sale una sola tarea y la
      // IA no eligió ninguna, se le ponen todas: casi siempre son la captura de lo que hay que hacer.
      const deLaTarea = (numeros, unica) => (unica && numeros.length === 0 ? imagenes.map((_, i) => i + 1) : numeros)
        .filter((numero) => numero >= 1 && numero <= imagenes.length)
        .map((numero) => numero - 1);
      const lista = sugerencias.slice(0, MAX_SUGERENCIAS);
      return lista.map((sugerencia) => {
        const perfilId = perfilDe(sugerencia.responsable);
        const suArea = areaFija !== undefined ? areaFija : areaDePerfil(perfilId) ?? areaDePerfil(yo);
        return {
        texto: sugerencia.titulo.slice(0, MAX_TEXTO),
        detalle: sugerencia.detalle,
        perfil_id: perfilId,
        proyecto_id: proyectoDe(sugerencia.proyecto) ?? proyectoId,
        tipo: tipoDeArea(suArea, sugerencia.tipo) ? sugerencia.tipo : null,
        etiquetas: [...new Set(sugerencia.etiquetas.map((nombre) => etiquetas.find((e) => normal(e.nombre) === normal(nombre))?.id).filter(Boolean))],
        estado: sugerencia.estado,
        imagenes: deLaTarea(sugerencia.imagenes, lista.length === 1),
        };
      });
    },

    // Redacta mejor un borrador para el chat o la descripción de un pendiente que ve quien pregunta. Viajan el borrador,
    // el título, el proyecto, el responsable, el principio de la descripción, en el chat los últimos mensajes y en la
    // descripción los nombres de sus videos y audios (para las marcas de tiempo); de las personas solo sus nombres (para
    // escribir bien las @menciones), nunca correos ni teléfonos.
    async redactar(yo, { texto, donde, pendiente_id: pendienteId, ...extra }, bases) {
      const item = pendiente(yo, pendienteId);
      if (!item) return null;
      const ia = iaDeRedaccion(this.ajustesIA());
      const personas = db.prepare('SELECT id, nombre FROM perfiles ORDER BY creado_en, rowid').all();
      const responsable = personas.find((p) => p.id === item.perfil_id)?.nombre;
      const proyecto = etiquetaDeProyecto(item.proyecto_id);
      const { descripcion } = db.prepare('SELECT descripcion FROM pendientes WHERE id = ?').get(pendienteId);
      const resumen = descripcion ? resumirDescripcion(JSON.parse(descripcion), MAX_CONTEXTO_REDACCION).resumen : null;
      const mensajes = donde === 'chat'
        ? db.prepare(`SELECT autor, texto FROM comentarios WHERE pendiente_id = ? AND texto != '' ORDER BY creado_en DESC, rowid DESC LIMIT 6`)
          .all(pendienteId).reverse()
        : [];
      const medios = donde === 'chat'
        ? []
        : db.prepare(`SELECT nombre FROM archivos WHERE pendiente_id = ? AND borrador = 0 AND subido IS NULL
            AND (tipo LIKE 'video/%' OR tipo LIKE 'audio/%') ORDER BY creado_en, rowid`).all(pendienteId).map((archivo) => archivo.nombre);
      const sistema = instruccionesRedaccion({
        donde,
        medios,
        personas: personas.map((p) => p.nombre),
        pendiente: [`«${item.texto}»`, proyecto && `proyecto ${proyecto}`, `estado ${item.estado}`, responsable && `responsable ${responsable}`]
          .filter(Boolean).join(', '),
        contexto: [
          ...(resumen ? [`Descripción (el principio): ${resumen}`] : []),
          ...(mensajes.length ? ['Últimos mensajes del chat:', ...mensajes.map((m) => `${m.autor}: ${m.texto.slice(0, 300)}`)] : []),
        ],
      }) + conIndicaciones(extra);
      const redactado = await pedirRedaccion({
        ...ia,
        base: bases[ia.proveedor],
        sistema,
        texto,
        maximo: donde === 'chat' ? MAX_COMENTARIO : MAX_REDACCION,
      });
      return { texto: redactado };
    },

    // Lo mismo en una nota propia: viajan el borrador, el curso, el título y el principio de la nota.
    async redactarEnNota(yo, { texto, nota_id: notaId, ...extra }, bases) {
      const datos = db.prepare('SELECT n.titulo, n.texto, c.nombre AS curso FROM notas n JOIN cursos c ON c.id = n.curso_id WHERE n.id = ? AND c.perfil_id = ?')
        .get(notaId, yo);
      if (!datos) return null;
      const ia = iaDeRedaccion(this.ajustesIA());
      const sistema = instruccionesApuntes({ curso: datos.curso, titulo: datos.titulo, contexto: datos.texto.slice(0, MAX_CONTEXTO_REDACCION) })
        + conIndicaciones(extra);
      return { texto: await pedirRedaccion({ ...ia, base: bases[ia.proveedor], sistema, texto, maximo: MAX_REDACCION_NOTA }) };
    },

    // Le pide a la IA el tipo de un pendiente que se creó sin tipo. Solo viajan su título y su proyecto. Si mientras
    // tanto alguien le puso (o le quitó) el tipo a mano, la respuesta no lo pisa. Devuelve el tipo puesto, o null.
    async elegirTipo(id, bases) {
      const { proveedor, modelos, claves, instrucciones } = this.ajustesIA();
      const item = db.prepare('SELECT id, texto, proyecto_id, area_id, tipo FROM pendientes WHERE id = ?').get(id);
      if (!proveedor || !claves[proveedor] || !item || item.tipo || !this.usaTipos(item.area_id)) return null;
      const proyecto = etiquetaDeProyecto(item.proyecto_id);
      const tipo = await pedirTipo({
        proveedor,
        modelo: modelos[proveedor] ?? PROVEEDORES_IA[proveedor].modelo,
        clave: claves[proveedor],
        base: bases[proveedor],
        sistema: instruccionesTipo({ extra: instrucciones, tipos: tiposDeArea(item.area_id) }),
        texto: [`Pendiente: ${item.texto}`, ...(proyecto ? [`Proyecto: ${proyecto}`] : [])].join('\n'),
        tipos: tiposDeArea(item.area_id),
      });
      if (!tipo) return null;
      return transaction(db, () => {
        // Si mientras tanto pasó a otra área, ese tipo puede no ser de ella.
        const puesto = db.prepare(`UPDATE pendientes SET tipo = ? WHERE id = ? AND tipo IS NULL
          AND (area_id IS NULL OR EXISTS (SELECT 1 FROM tipos_de_area t WHERE t.area_id = pendientes.area_id AND t.clave = ?))
          AND NOT EXISTS (SELECT 1 FROM actividad WHERE pendiente_id = ? AND tipo = 'tipo')`).run(tipo, id, tipo, id).changes > 0;
        if (!puesto) return null;
        const despues = db.prepare('SELECT id, texto FROM pendientes WHERE id = ?').get(id);
        registrar({ perfil_id: null, nombre: 'IA' }, despues, 'tipo', { de: null, a: tipo, ia: true });
        return tipo;
      });
    },

    // ---------- Avisos de la IA ----------

    // Los mensajes sueltos y recientes de un pendiente en Haciendo que la IA todavía no miró: sin @ a nadie, sin ser
    // respuesta, ni pedido de revisión, aprobación o traspaso, de una persona.
    mensajesSueltos(id, ahora = Date.now()) {
      const item = db.prepare('SELECT estado FROM pendientes WHERE id = ?').get(id);
      if (item?.estado !== 'haciendo') return [];
      return db.prepare(`SELECT c.id, c.perfil_id, c.texto, c.creado_en FROM comentarios c JOIN perfiles p ON p.id = c.perfil_id
          WHERE c.pendiente_id = ? AND c.avisos_ia IS NULL AND c.respuesta_a IS NULL AND c.revision = 0 AND c.aprobacion = 0 AND c.traspaso = 0
            AND p.tipo = 'persona' AND c.creado_en >= ? ORDER BY c.creado_en, c.rowid`)
        .all(id, new Date(ahora - RECIENTES_AVISOS_IA_MS).toISOString())
        .filter((c) => mencionadosEn(c.texto).length === 0);
    },

    // La IA lee el pendiente entero (datos, descripción, casillas, observaciones, chat) y la memoria del equipo, y de cada
    // mensaje suelto decide qué busca y a quién avisarle. Si quien escribió etiquetó a alguien en un mensaje posterior, ese
    // mensaje ya no se mira. Lo que decide queda en el mensaje; a los elegidos les llega como una mención. Devuelve cuántos
    // mensajes miró.
    async avisarConIA(id, bases, ahora = Date.now()) {
      const sueltos = this.mensajesSueltos(id, ahora);
      if (!sueltos.length) return 0;
      const { proveedor, modelos, claves, instrucciones } = this.ajustesIA();
      if (!proveedor || !claves[proveedor]) return 0;
      const item = db.prepare(`SELECT ${COLUMNAS_PENDIENTE}, descripcion FROM pendientes WHERE id = ?`).get(id);
      const pendienteVisto = pendienteFila(item);
      const personas = db.prepare("SELECT id, nombre FROM perfiles WHERE tipo = 'persona' ORDER BY creado_en, rowid").all();
      const nombreDe = (perfilId) => db.prepare('SELECT nombre FROM perfiles WHERE id = ?').get(perfilId)?.nombre ?? null;
      const comentarios = db.prepare(`${SELECT_COMENTARIO} WHERE pendiente_id = ? ORDER BY creado_en, rowid`).all(id).slice(-MAX_MENSAJES_AVISOS_IA);
      const alias = new Map(comentarios.map((c, i) => [c.id, `m${i + 1}`]));
      const porAlias = new Map(comentarios.map((c, i) => [`m${i + 1}`, c]));
      // Lo que su autor ya etiquetó después no se mira: ya avisó él.
      const etiquetoDespues = (suelto) => comentarios.some((c) => c.perfil_id === suelto.perfil_id && c.creado_en > suelto.creado_en
        && mencionadosEn(c.texto).length > 0);
      const marcar = db.prepare('UPDATE comentarios SET avisos_ia = ? WHERE id = ? AND avisos_ia IS NULL');
      const aMirar = sueltos.filter((suelto) => alias.has(suelto.id) && !etiquetoDespues(suelto));
      transaction(db, () => {
        for (const suelto of sueltos.filter((s) => !aMirar.includes(s))) marcar.run(JSON.stringify({ intencion: null, avisados: [] }), suelto.id);
      });
      if (!aMirar.length) return 0;
      const aAnalizar = new Set(aMirar.map((s) => s.id));
      const fecha = (iso) => new Date(iso).toLocaleString('es-PE', { timeZone: 'America/Lima', dateStyle: 'short', timeStyle: 'short' });
      const descripcion = descripcionATexto(item.descripcion);
      const observaciones = db.prepare(`${SELECT_OBSERVACION} WHERE o.pendiente_id = ? ORDER BY o.creado_en, o.rowid`).all(id).map(observacionFila);
      const archivos = db.prepare('SELECT nombre FROM archivos WHERE pendiente_id = ? AND borrador = 0 ORDER BY creado_en, rowid').all(id).map((a) => a.nombre);
      const texto = [
        `Pendiente #${item.numero}: «${item.texto}» (Haciendo)`,
        ...(item.proyecto_id ? [`Proyecto: ${etiquetaDeProyecto(item.proyecto_id)}`] : []),
        ...(item.area_id ? [`Área: ${nombreDeArea(item.area_id)}`] : []),
        `Responsable: ${nombreDe(item.perfil_id) ?? '(nadie)'}`,
        ...(item.creado_por ? [`Lo creó: ${nombreDe(item.creado_por)}`] : []),
        `Revisores: ${pendienteVisto.revisores.length ? pendienteVisto.revisores.map(nombreDe).filter(Boolean).join(', ') : '(ninguno)'}`,
        ...(pendienteVisto.etiquetas.length ? [`Etiquetas: ${pendienteVisto.etiquetas.map((e) => db.prepare('SELECT nombre FROM etiquetas WHERE id = ?').get(e)?.nombre).filter(Boolean).join(', ')}`] : []),
        ...(archivos.length ? [`Archivos: ${archivos.slice(-20).join(', ')}`] : []),
        '',
        'Descripción:',
        descripcion ? descripcion.slice(0, MAX_DESCRIPCION_OBSERVACIONES) : '(sin descripción)',
        ...conTitulo(partesParaIA(pendienteVisto)),
        ...(pendienteVisto.casillas.length
          ? ['', 'Casillas:', ...pendienteVisto.casillas.map((c) => `- [${c.hecho_en ? 'x' : ' '}] ${c.texto}`)]
          : []),
        ...(observaciones.length ? ['', 'Observaciones:', ...observaciones.map((o) => `- (${o.estado}) ${o.titulo}`)] : []),
        '',
        'Chat, en orden:',
        ...comentarios.map((c) => {
          const marcas = [
            aAnalizar.has(c.id) && 'A ANALIZAR',
            c.revision && 'pedido de revisión',
            c.aprobacion && 'aprobación',
            c.traspaso && 'se lo pasó a otra persona',
            c.respuesta_a && alias.has(c.respuesta_a) && `responde a ${alias.get(c.respuesta_a)}`,
          ].filter(Boolean).join(', ');
          return `[${alias.get(c.id)}] ${fecha(c.creado_en)} · ${c.autor}${marcas ? ` (${marcas})` : ''}: ${c.texto.slice(0, MAX_MENSAJE_OBSERVACIONES) || '(sin texto)'}`;
        }),
        '',
        `Ya están en la conversación (les llega todo el chat; no hace falta avisarles): ${participantesDe(id).map(nombreDe).filter(Boolean).join(', ') || '(nadie)'}`,
        `Mensajes a analizar: ${aMirar.map((s) => alias.get(s.id)).join(', ')}`,
      ].join('\n');
      const resultado = await pedirAvisos({
        proveedor,
        modelo: modelos[proveedor] ?? PROVEEDORES_IA[proveedor].modelo,
        clave: claves[proveedor],
        base: bases[proveedor],
        sistema: instruccionesAvisos({
          personas: personas.map((p) => p.nombre),
          memoria: this.memoriaParaIA(),
          extra: instrucciones,
          hoy: new Date(ahora).toLocaleDateString('es-PE', { timeZone: 'America/Lima', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
        }),
        texto,
      });
      const porNombre = new Map(personas.map((p) => [normalizarNombre(p.nombre), p]));
      // Quienes ya estaban en la conversación cuando se escribió cada mensaje ya lo recibieron: no se les avisa otra vez.
      const yaEstaban = (suelto) => new Set([
        ...comentarios.filter((c) => c.creado_en < suelto.creado_en && c.perfil_id).map((c) => c.perfil_id),
        ...comentarios.filter((c) => c.creado_en < suelto.creado_en).flatMap((c) => mencionadosEn(c.texto)),
        ...comentarios.filter((c) => c.creado_en < suelto.creado_en && c.avisos_ia).flatMap((c) => {
          const avisos = JSON.parse(c.avisos_ia);
          return avisos.deshecho_en ? [] : avisos.avisados.map((a) => a.perfil_id);
        }),
      ]);
      return transaction(db, () => {
        // Si mientras tanto pasó a otro estado, no se avisa (pero queda mirado).
        const sigue = db.prepare('SELECT estado FROM pendientes WHERE id = ?').get(id)?.estado === 'haciendo';
        for (const suelto of aMirar) {
          const decision = resultado.find((r) => porAlias.get(r.mensaje)?.id === suelto.id);
          const avisados = [];
          const estaban = yaEstaban(suelto);
          for (const { persona, motivo } of decision?.avisar ?? []) {
            const elegido = porNombre.get(normalizarNombre(persona));
            if (!elegido || elegido.id === suelto.perfil_id || estaban.has(elegido.id) || avisados.some((a) => a.perfil_id === elegido.id)) continue;
            if (avisados.length < MAX_AVISADOS_IA) avisados.push({ perfil_id: elegido.id, nombre: elegido.nombre, motivo });
          }
          const conAvisos = sigue ? avisados : [];
          if (marcar.run(JSON.stringify({ intencion: decision?.intencion ?? 'nota', avisados: conAvisos }), suelto.id).changes === 0) continue;
          if (!conAvisos.length) continue;
          const actual = db.prepare('SELECT id, texto FROM pendientes WHERE id = ?').get(id);
          registrar({ perfil_id: null, nombre: 'IA' }, actual, 'aviso_ia', {
            comentario_id: suelto.id,
            de: nombreDe(suelto.perfil_id),
            de_id: suelto.perfil_id,
            intencion: decision.intencion,
            extracto: suelto.texto.slice(0, MAX_EXTRACTO),
            menciones: conAvisos.map((a) => a.perfil_id),
            avisados: conAvisos.map(({ nombre, motivo }) => ({ nombre, motivo })),
          }, conAvisos.map((a) => a.perfil_id));
        }
        return aMirar.length;
      });
    },

    // El traspaso: alguien terminó una parte de un trabajo y a la siguiente ya le toca (su responsable ya tiene el aviso
    // «ya te toca»). La IA lee el trabajo con sus partes, la parte terminada (descripción, casillas y chat) y la que sigue, y
    // deja en el chat de la que sigue un mensaje para su responsable con lo que dejó la anterior; el aviso pasa a mostrar
    // ese mensaje. Si la IA falla, queda un mensaje simple. Devuelve el mensaje, o null si ya no hace falta: la que sigue ya
    // está hecha o vuelve a esperar, la terminada se volvió a abrir, o ya tiene su traspaso.
    async escribirTraspaso({ siguiente_id: siguienteId, terminado_id: terminadoId, actividad_id: actividadId }, bases) {
      const deId = (id) => pendienteFila(db.prepare(`SELECT ${COLUMNAS_PENDIENTE} FROM pendientes WHERE id = ?`).get(id));
      const sigueHaciendoFalta = () => {
        const siguiente = deId(siguienteId);
        const terminado = deId(terminadoId);
        const aviso = db.prepare("SELECT autor, datos FROM actividad WHERE id = ? AND tipo = 'ya_te_toca'").get(actividadId);
        const datos = aviso?.datos ? JSON.parse(aviso.datos) : null;
        if (!siguiente || !terminado || !aviso || datos?.comentario_id || siguiente.estado === 'hecho' || enEspera(siguiente)) return null;
        if (terminado.estado !== 'hecho' || !seCuentaEn(terminadoId, siguienteId)) return null;
        return { siguiente, terminado, aviso, datos: datos ?? {} };
      };
      const vigente = sigueHaciendoFalta();
      if (!vigente) return null;
      const { siguiente, terminado, aviso } = vigente;
      const nombreDe = (perfilId) => (perfilId ? db.prepare('SELECT nombre FROM perfiles WHERE id = ?').get(perfilId)?.nombre ?? null : null);
      const padre = siguiente.padre_id && seCuentaEn(siguiente.padre_id, siguienteId) ? deId(siguiente.padre_id) : null;
      const destinatario = nombreDe(siguiente.perfil_id);
      const deRespaldo = () => {
        const a = destinatario ?? nombreDe(padre?.perfil_id) ?? nombreDe(padre?.creado_por);
        const toca = destinatario ? 'ya te toca' : `#${siguiente.numero} ya se puede empezar y no tiene responsable`;
        return `${a ? `@${a} ` : ''}${toca}: ${aviso.autor} terminó #${terminado.numero} «${terminado.texto}», lo último que esperaba esta parte.`;
      };
      let mensaje = null;
      const { proveedor, modelos, claves, instrucciones } = this.ajustesIA();
      if (proveedor && claves[proveedor]) {
        const nombresDeEstado = { pendiente: 'Por hacer', haciendo: 'Haciendo', hecho: 'Hecho' };
        const fecha = (iso) => new Date(iso).toLocaleString('es-PE', { timeZone: 'America/Lima', dateStyle: 'short', timeStyle: 'short' });
        const casillas = (item) => (item.casillas.length ? ['Casillas:', ...item.casillas.map((c) => `- [${c.hecho_en ? 'x' : ' '}] ${c.texto}`)] : []);
        const descripcion = (item, maximo) => {
          const texto = descripcionATexto(db.prepare('SELECT descripcion FROM pendientes WHERE id = ?').get(item.id)?.descripcion);
          return ['Descripción:', texto ? texto.slice(0, maximo) : '(sin descripción)'];
        };
        const chat = db.prepare(`${SELECT_COMENTARIO} WHERE pendiente_id = ? ORDER BY creado_en, rowid`).all(terminadoId).slice(-MAX_MENSAJES_TRASPASO);
        const archivos = db.prepare('SELECT nombre FROM archivos WHERE pendiente_id = ? AND borrador = 0 ORDER BY creado_en, rowid').all(terminadoId)
          .map((a) => a.nombre);
        const texto = [
          ...(padre
            ? [`Trabajo: #${padre.numero} «${padre.texto}» (${nombresDeEstado[padre.estado]})`,
              `Responsable del trabajo: ${nombreDe(padre.perfil_id) ?? '(nadie)'}; lo creó: ${nombreDe(padre.creado_por) ?? '(nadie)'}`,
              ...descripcion(padre, 3000)]
            : []),
          ...conTitulo(partesParaIA(siguiente)),
          '',
          `PARTE TERMINADA: #${terminado.numero} «${terminado.texto}»`,
          `Responsable: ${nombreDe(terminado.perfil_id) ?? '(nadie)'}; la pasó a Hecho: ${aviso.autor}`,
          ...descripcion(terminado, MAX_DESCRIPCION_OBSERVACIONES),
          ...casillas(terminado),
          ...(archivos.length ? [`Archivos: ${archivos.slice(-20).join(', ')}`] : []),
          'Su chat, en orden:',
          ...(chat.length ? chat.map((c) => `${fecha(c.creado_en)} · ${c.autor}: ${c.texto.slice(0, MAX_MENSAJE_OBSERVACIONES) || '(sin texto)'}`) : ['(sin mensajes)']),
          '',
          `PARTE QUE SIGUE (tu mensaje va en su chat): #${siguiente.numero} «${siguiente.texto}»`,
          `Responsable: ${destinatario ?? '(nadie)'}`,
          ...(siguiente.fecha_limite ? [`Fecha límite: ${siguiente.fecha_limite}`] : []),
          ...descripcion(siguiente, 3000),
          ...casillas(siguiente),
        ].join('\n');
        try {
          mensaje = await pedirTraspaso({
            proveedor,
            modelo: modelos[proveedor] ?? PROVEEDORES_IA[proveedor].modelo,
            clave: claves[proveedor],
            base: bases[proveedor],
            sistema: instruccionesTraspaso({
              personas: db.prepare("SELECT nombre FROM perfiles WHERE tipo = 'persona' ORDER BY creado_en, rowid").all().map((p) => p.nombre),
              memoria: this.memoriaParaIA(),
              extra: instrucciones,
              hoy: new Date().toLocaleDateString('es-PE', { timeZone: 'America/Lima', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
            }),
            texto,
            maximo: MAX_COMENTARIO,
          });
        } catch (error) {
          console.warn(`La IA no pudo escribir el traspaso a ${siguienteId}: ${error.message}${error.detalle ? ` (${error.detalle})` : ''}`);
        }
      }
      mensaje ??= deRespaldo();
      return transaction(db, () => {
        // Mientras la IA escribía pudo cambiar algo.
        const ahora = sigueHaciendoFalta();
        if (!ahora) return null;
        const comentarioId = randomUUID();
        db.prepare(`INSERT INTO comentarios (id, pendiente_id, perfil_id, autor, via, texto, respuesta_a, creado_en)
          VALUES (?, ?, NULL, 'IA', NULL, ?, NULL, ?)`).run(comentarioId, siguienteId, mensaje, new Date().toISOString());
        db.prepare('UPDATE actividad SET datos = ? WHERE id = ?')
          .run(JSON.stringify({ ...ahora.datos, comentario_id: comentarioId, extracto: mensaje.slice(0, MAX_EXTRACTO) }), actividadId);
        return mensaje;
      });
    },

    // Quien escribió el mensaje deshace lo que avisó la IA: se van los avisos (y su entrada del historial).
    deshacerAvisosIA(quien, comentarioId) {
      const comentario = db.prepare(`SELECT c.id, c.perfil_id, c.pendiente_id, c.avisos_ia FROM comentarios c JOIN pendientes ON pendientes.id = c.pendiente_id
        WHERE c.id = ? AND ${PENDIENTE_VISIBLE}`).get(comentarioId, quien.perfil_id);
      if (!comentario) return null;
      if (comentario.perfil_id !== quien.perfil_id) throw httpError(403, 'solo_el_autor');
      const avisos = comentario.avisos_ia ? JSON.parse(comentario.avisos_ia) : null;
      if (!avisos?.avisados?.length || avisos.deshecho_en) return comentarioFila(db.prepare(`${SELECT_COMENTARIO} WHERE id = ?`).get(comentarioId));
      transaction(db, () => {
        db.prepare("DELETE FROM actividad WHERE tipo = 'aviso_ia' AND json_extract(datos, '$.comentario_id') = ?").run(comentarioId);
        db.prepare('UPDATE comentarios SET avisos_ia = ? WHERE id = ?').run(JSON.stringify({ ...avisos, deshecho_en: new Date().toISOString() }), comentarioId);
      });
      return comentarioFila(db.prepare(`${SELECT_COMENTARIO} WHERE id = ?`).get(comentarioId));
    },

    // /recomendar: la IA del equipo lee el pendiente entero (datos, descripción con sus imágenes, casillas, chat con las
    // imágenes de los últimos mensajes), los checklists programados que ya hay y los pendientes creados a partir de este, y
    // deja en el chat un mensaje suyo con cómo abordarlo y las acciones que propone (responsable y proyecto ya resueltos).
    // Viajan los nombres de las personas, nunca sus correos ni teléfonos. Devuelve el mensaje, o null si no lo ve.
    // `automatica`: nadie la pidió (se mira cada pendiente recién creado, a nombre de quien lo creó): la IA solo habla si
    // hace falta, no mira lo que ya está en Hecho ni lo que ya tiene una recomendación, y a quien lo creó le llega un aviso.
    async recomendar(quien, id, bases, { automatica = false } = {}) {
      const yo = quien.perfil_id;
      const item = pendiente(yo, id);
      if (!item) return null;
      const yaRecomendado = () => Boolean(db.prepare('SELECT 1 FROM comentarios WHERE pendiente_id = ? AND recomendacion IS NOT NULL LIMIT 1').get(id));
      // Una parte no se mira sola: quien la creó ya decidió cómo dividir el trabajo, y serían tantas consultas como partes.
      if (automatica && (item.estado === 'hecho' || item.padre_id || yaRecomendado())) return null;
      const { proveedor, modelos, claves, instrucciones } = this.ajustesIA();
      if (!proveedor) throw httpError(422, 'ia_no_configurada');
      if (!claves[proveedor]) throw httpError(422, 'ia_sin_clave');
      const { descripcion: documento } = db.prepare('SELECT descripcion FROM pendientes WHERE id = ?').get(id);
      const personas = db.prepare("SELECT id, nombre FROM perfiles WHERE tipo = 'persona' ORDER BY creado_en, rowid").all();
      const nombreDe = (perfilId) => db.prepare('SELECT nombre FROM perfiles WHERE id = ?').get(perfilId)?.nombre ?? null;
      const proyectos = db.prepare(`SELECT id FROM proyectos WHERE id IN (${PROYECTOS_VISIBLES})`).all(yo)
        .map(({ id: proyectoId }) => ({ id: proyectoId, etiqueta: etiquetaDeProyecto(proyectoId) }))
        .sort((a, b) => a.etiqueta.localeCompare(b.etiqueta, 'es'));
      const comentarios = db.prepare(`${SELECT_COMENTARIO} WHERE pendiente_id = ? ORDER BY creado_en, rowid`).all(id).slice(-MAX_MENSAJES_AVISOS_IA);
      const adjuntos = Map.groupBy(db.prepare(`SELECT comentario_id, nombre, tipo, tamano, sha256 FROM archivos
          WHERE pendiente_id = ? AND comentario_id IS NOT NULL AND borrador = 0 AND subido IS NULL ORDER BY creado_en, rowid`).all(id),
        (archivo) => archivo.comentario_id);
      // Las imágenes: primero las de la descripción, después las de los últimos mensajes.
      const deDescripcion = [...String(documento ?? '').matchAll(/\/imagenes\/([0-9a-f-]{36})/g)].map((m) => m[1])
        .flatMap((imagenId) => {
          const imagen = db.prepare('SELECT tipo, tamano, sha256 FROM imagenes WHERE id = ? AND pendiente_id = ?').get(imagenId, id);
          return imagen ? [{ ...imagen, nombre: 'imagen de la descripción' }] : [];
        });
      const delChat = comentarios.flatMap((c) => (adjuntos.get(c.id) ?? []).map((a) => ({ ...a, nombre: `«${a.nombre}» de un mensaje de ${c.autor}` })));
      const candidatas = [...deDescripcion, ...delChat.reverse()]
        .filter((a) => IMAGENES_PARA_IA.includes(a.tipo) && (a.tamano ?? 0) <= MAX_IMAGEN_OBSERVACIONES_BYTES).slice(0, MAX_IMAGENES_OBSERVACIONES);
      const imagenes = [];
      for (const imagen of candidatas) {
        const contenido = await leerContenido(imagen.sha256);
        if (contenido) imagenes.push({ tipo: imagen.tipo, datos: contenido.toString('base64'), nombre: imagen.nombre });
      }
      const checklists = this.listarChecklists(yo).filter((lista) => lista.activo);
      const derivados = db.prepare(`SELECT numero, texto, estado FROM pendientes WHERE id != ? AND (
          id IN (SELECT derivado_id FROM observaciones WHERE pendiente_id = ?) OR instr(COALESCE(descripcion, ''), ?) > 0) ORDER BY numero`)
        .all(id, id, `?p=${id}`);
      const nombresDeEstado = { pendiente: 'Por hacer', haciendo: 'Haciendo', hecho: 'Hecho' };
      const nombresDeDia = ['', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'];
      const fecha = (iso) => new Date(iso).toLocaleString('es-PE', { timeZone: 'America/Lima', dateStyle: 'short', timeStyle: 'short' });
      const descripcion = descripcionATexto(documento);
      const texto = [
        `Pendiente #${item.numero}: «${item.texto}» (${nombresDeEstado[item.estado] ?? item.estado})`,
        `Proyecto: ${item.proyecto_id ? etiquetaDeProyecto(item.proyecto_id) : '(ninguno)'}`,
        ...(item.area_id ? [`Área: ${nombreDeArea(item.area_id)}`] : []),
        ...(item.tipo ? [`Tipo: ${item.tipo}`] : []),
        `Responsable: ${nombreDe(item.perfil_id) ?? '(nadie)'}`,
        ...(item.creado_por ? [`Lo creó: ${nombreDe(item.creado_por)}`] : []),
        `Revisores: ${item.revisores.length ? item.revisores.map(nombreDe).filter(Boolean).join(', ') : '(ninguno)'}`,
        ...(item.checklist_id ? ['Es el pendiente de un día de un checklist programado.'] : []),
        '',
        'Descripción:',
        descripcion ? descripcion.slice(0, MAX_DESCRIPCION_OBSERVACIONES) : '(sin descripción)',
        ...conTitulo(partesParaIA(item)),
        '',
        'Casillas:',
        ...(item.casillas.length ? item.casillas.map((c) => `- [${c.hecho_en ? 'x' : ' '}] ${c.texto}`) : ['(ninguna)']),
        '',
        'Chat, en orden:',
        ...(comentarios.length
          ? comentarios.map((c) => {
            const archivos = (adjuntos.get(c.id) ?? []).map((a) => a.nombre);
            return `${fecha(c.creado_en)} · ${c.autor}: ${c.texto.slice(0, MAX_MENSAJE_OBSERVACIONES) || '(sin texto)'}`
              + (archivos.length ? ` [adjuntos: ${archivos.join(', ')}]` : '');
          })
          : ['(todavía no hay mensajes)']),
        '',
        'Checklists programados que ya existen:',
        ...(checklists.length
          ? checklists.map((lista) => `- «${lista.titulo}» (${lista.dias.length === 7 ? 'todos los días' : lista.dias.map((d) => nombresDeDia[d]).join(', ')}`
            + `${lista.hora ? ` a las ${lista.hora}` : ''}; responsable ${nombreDe(lista.perfil_id) ?? '(nadie)'}`
            + `${lista.proyecto_id ? `; proyecto ${etiquetaDeProyecto(lista.proyecto_id)}` : ''}): ${lista.casillas.join(' · ')}`)
          : ['(ninguno)']),
        '',
        'Creados a partir de este:',
        ...(derivados.length ? derivados.map((d) => `#${d.numero} «${d.texto}» (${nombresDeEstado[d.estado] ?? d.estado})`) : ['(ninguno)']),
        ...(imagenes.length ? ['', `Imágenes: ${imagenes.map((im, i) => `Imagen ${i + 1} es ${im.nombre}`).join('; ')}.`] : []),
      ].join('\n');
      const { hace_falta: haceFalta, mensaje, acciones } = await pedirRecomendacion({
        proveedor,
        modelo: modelos[proveedor] ?? PROVEEDORES_IA[proveedor].modelo,
        clave: claves[proveedor],
        base: bases[proveedor],
        sistema: instruccionesRecomendacion({
          personas: personas.map((p) => p.nombre),
          proyectos: proyectos.map((p) => p.etiqueta),
          memoria: this.memoriaParaIA(),
          extra: instrucciones,
          hoy: new Date().toLocaleDateString('es-PE', { timeZone: 'America/Lima', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
          automatica,
        }),
        texto,
        imagenes: imagenes.map(({ tipo, datos }) => ({ tipo, datos })),
      });
      if (automatica && !haceFalta) return null;
      // La IA contesta con nombres: se pasan a ids. Un proyecto vale con su etiqueta completa o, si no se repite, solo con su
      // nombre; si no se entiende, el de este pendiente.
      const porNombre = new Map(personas.map((p) => [normalizarNombre(p.nombre), p]));
      const comoEtiqueta = (nombre) => normalizarNombre(nombre).replace(/\s*[/›>]\s*/g, ' › ');
      const proyectoDe = (nombre) => {
        if (!nombre) return item.proyecto_id;
        const exacto = proyectos.find((p) => comoEtiqueta(p.etiqueta) === comoEtiqueta(nombre));
        const porSuNombre = proyectos.filter((p) => normalizarNombre(p.etiqueta.split(/ [/›] /).pop()) === normalizarNombre(nombre));
        return exacto?.id ?? (porSuNombre.length === 1 ? porSuNombre[0].id : item.proyecto_id);
      };
      const recomendacion = {
        ...(automatica && { automatica: true }),
        pedida_por: quien.nombre,
        pedida_por_id: yo,
        acciones: acciones.map(({ responsable, proyecto, ...accion }) => {
          const persona = accion.tipo === 'agregar_casillas' ? null : porNombre.get(normalizarNombre(responsable));
          return {
            ...accion,
            casillas: accion.casillas.slice(0, MAX_CASILLAS).map((c) => c.slice(0, MAX_CASILLA)),
            ...(accion.tipo === 'programar_checklist' && !accion.dias.length && { dias: [1, 2, 3, 4, 5, 6, 7] }),
            perfil_id: persona?.id ?? (accion.tipo === 'agregar_casillas' ? null : item.perfil_id),
            responsable: persona?.nombre ?? (accion.tipo === 'agregar_casillas' ? null : nombreDe(item.perfil_id)),
            proyecto_id: accion.tipo === 'agregar_casillas' ? null : proyectoDe(proyecto),
            proyecto: accion.tipo === 'agregar_casillas' ? null : etiquetaDeProyecto(proyectoDe(proyecto)),
            hecha: null,
          };
        }),
      };
      const actual = pendiente(yo, id);
      if (!actual || (automatica && (actual.estado === 'hecho' || yaRecomendado()))) return null;
      const comentarioId = randomUUID();
      transaction(db, () => {
        db.prepare(`INSERT INTO comentarios (id, pendiente_id, perfil_id, autor, via, texto, respuesta_a, recomendacion, creado_en)
          VALUES (?, ?, NULL, 'IA', NULL, ?, NULL, ?, ?)`)
          .run(comentarioId, id, mensaje.slice(0, MAX_COMENTARIO), JSON.stringify(recomendacion), new Date().toISOString());
        // La automática le llega a quien creó el pendiente; la pedida, no (la pidió quien la ve).
        if (automatica) {
          registrar({ perfil_id: null, nombre: 'IA' }, actual, 'recomendacion_ia', {
            comentario_id: comentarioId,
            extracto: mensaje.slice(0, MAX_EXTRACTO),
            acciones: recomendacion.acciones.length,
          }, [yo]);
        }
      });
      return { ...comentarioFila(db.prepare(`${SELECT_COMENTARIO} WHERE id = ?`).get(comentarioId)), archivos: [] };
    },

    // Hace una de las acciones que propuso la IA en su mensaje de /recomendar, a nombre de quien la toca: programa el
    // checklist (con el área y los revisores de este pendiente), crea el pendiente (con un enlace a este en la descripción)
    // o le agrega las casillas. Cada acción se hace una sola vez. Devuelve { comentario, pendiente?, checklist? }.
    hacerAccionRecomendada(quien, comentarioId, indice, urlTablero) {
      const yo = quien.perfil_id;
      const fila = db.prepare(`SELECT c.pendiente_id, c.recomendacion FROM comentarios c JOIN pendientes ON pendientes.id = c.pendiente_id
        WHERE c.id = ? AND ${PENDIENTE_VISIBLE}`).get(comentarioId, yo);
      const recomendacion = fila?.recomendacion ? JSON.parse(fila.recomendacion) : null;
      const accion = recomendacion?.acciones[indice];
      if (!accion) return null;
      if (accion.hecha) throw httpError(409, 'accion_ya_hecha');
      const original = pendiente(yo, fila.pendiente_id);
      const proyectoId = accion.proyecto_id && db.prepare('SELECT 1 FROM proyectos WHERE id = ?').get(accion.proyecto_id) ? accion.proyecto_id : null;
      const perfilId = accion.perfil_id && perfil(accion.perfil_id) ? accion.perfil_id : null;
      // Sin transacción alrededor: crear el checklist o el pendiente ya tiene la suya (y todo esto corre de una vez).
      const resultado = {};
      {
        if (accion.tipo === 'programar_checklist') {
          resultado.checklist = this.crearChecklist(quien, parseChecklist({
            titulo: accion.titulo,
            casillas: accion.casillas,
            perfil_id: perfilId,
            area_id: original.area_id,
            proyecto_id: proyectoId,
            revisores: original.revisores,
            dias: accion.dias.length ? accion.dias : [1, 2, 3, 4, 5, 6, 7],
            hora: accion.hora,
          }));
        } else if (accion.tipo === 'crear_pendiente') {
          const parrafo = (contenido) => ({ type: 'paragraph', content: contenido });
          const textoPlano = (texto) => ({ type: 'text', text: texto, styles: {} });
          const descripcion = [
            parrafo([
              textoPlano('A partir de '),
              { type: 'link', href: `${urlTablero}?p=${original.id}`, content: [textoPlano(`#${original.numero} ${original.texto}`)] },
            ]),
            ...String(accion.detalle ?? '').split('\n').map((linea) => linea.trim()).filter(Boolean).map((linea) => parrafo([textoPlano(linea)])),
          ];
          resultado.pendiente = this.crearPendiente(quien, {
            texto: accion.titulo.slice(0, MAX_TEXTO),
            proyecto_id: proyectoId,
            ...(perfilId ? {} : { area_id: original.area_id }),
            perfil_id: perfilId,
            revisores: original.revisores,
            descripcion: JSON.stringify(descripcion),
            ...padreParaDerivado(yo, original),
          });
        } else {
          const libres = MAX_CASILLAS - original.casillas.length;
          if (libres < accion.casillas.length) throw httpError(422, 'demasiadas_casillas');
          for (const texto of accion.casillas) this.agregarCasilla(quien, original.id, { texto });
          resultado.pendiente = pendiente(yo, original.id);
        }
        accion.hecha = {
          por: quien.nombre,
          en: new Date().toISOString(),
          ...(resultado.pendiente && accion.tipo === 'crear_pendiente' && { numero: resultado.pendiente.numero, pendiente_id: resultado.pendiente.id }),
          ...(resultado.checklist && { checklist_id: resultado.checklist.id }),
        };
      }
      db.prepare('UPDATE comentarios SET recomendacion = ? WHERE id = ?').run(JSON.stringify(recomendacion), comentarioId);
      return { comentario: this.comentarioConArchivos(comentarioId), ...resultado };
    },

    comentarioConArchivos(id) {
      const comentario = comentarioFila(db.prepare(`${SELECT_COMENTARIO} WHERE id = ?`).get(id));
      return comentario && { ...comentario, archivos: db.prepare(`${SELECT_ARCHIVO} WHERE comentario_id = ? ORDER BY creado_en, rowid`).all(id).map(fila) };
    },

    // ---------- Observaciones ----------

    // Las de un pendiente que ve `yo`, de la más vieja a la más nueva, con quién las pidió (de sus mensajes).
    listarObservaciones(yo, pendienteId) {
      if (!pendiente(yo, pendienteId)) return null;
      return conOrigen(db.prepare(`${SELECT_OBSERVACION} WHERE o.pendiente_id = ? ORDER BY o.creado_en, o.rowid`).all(pendienteId));
    },

    // Las de todos los pendientes que ve `yo` en un estado (las abiertas, si no se dice), las más nuevas primero, con su pendiente.
    listarTodasLasObservaciones(yo, { estado = 'abierta', limite = 200 } = {}) {
      const filas = db.prepare(`${SELECT_OBSERVACION} JOIN pendientes p ON p.id = o.pendiente_id
          WHERE o.estado = ? AND o.pendiente_id IN (SELECT id FROM pendientes WHERE ${PENDIENTE_VISIBLE})
          ORDER BY o.creado_en DESC, o.rowid DESC LIMIT ?`).all(estado, yo, limite);
      const pendientes = new Map();
      const dePendiente = db.prepare('SELECT id, numero, texto, estado, perfil_id FROM pendientes WHERE id = ?');
      return conOrigen(filas).map((observacion) => {
        if (!pendientes.has(observacion.pendiente_id)) pendientes.set(observacion.pendiente_id, fila(dePendiente.get(observacion.pendiente_id)));
        return { ...observacion, pendiente: pendientes.get(observacion.pendiente_id) };
      });
    },

    pendienteDeObservacion: (id) => db.prepare('SELECT pendiente_id FROM observaciones WHERE id = ?').get(id)?.pendiente_id ?? null,

    // Una persona decide: ya no hace falta (descartada), ya se hizo (resuelta) o sigue pendiente (abierta, que la vuelve a
    // dejar en manos de la IA). Lo que decide una persona, la IA no lo cambia salvo que alguien la vuelva a pedir después.
    decidirObservacion(quien, id, { estado }) {
      const actual = observacionVisible(quien.perfil_id, id);
      if (!actual) return null;
      if (actual.estado === 'derivada' && actual.derivado_id) throw httpError(409, 'observacion_derivada');
      if (actual.estado === estado) return actual;
      const ahora = new Date().toISOString();
      return transaction(db, () => {
        const persona = estado === 'abierta' ? null : quien.perfil_id;
        db.prepare(`UPDATE observaciones SET estado = ?, decidido_por = ?, decidido_en = ?, motivo = NULL, resuelta_con = NULL, actualizado_en = ?
          WHERE id = ?`).run(estado, persona, estado === 'abierta' ? null : ahora, ahora, id);
        registrar(quien, pendiente(quien.perfil_id, actual.pendiente_id), 'observacion', {
          accion: { abierta: 'reabierta', resuelta: 'resuelta', descartada: 'descartada' }[estado],
          titulo: actual.titulo,
        });
        return observacionVisible(quien.perfil_id, id);
      });
    },

    // Crea un pendiente con lo que pide la observación: en el proyecto, con las etiquetas y los revisores del original, y
    // en la descripción el enlace al original, el detalle y los mensajes donde se pidió. La observación queda derivada.
    crearDesdeObservacion(quien, id, { texto, detalle, perfil_id: perfilId }, urlTablero) {
      const actual = observacionVisible(quien.perfil_id, id);
      if (!actual) return null;
      if (actual.estado === 'derivada' && actual.derivado_id) throw httpError(409, 'observacion_derivada');
      const original = pendiente(quien.perfil_id, actual.pendiente_id);
      const parrafo = (contenido) => ({ type: 'paragraph', content: contenido });
      const textoPlano = (texto) => ({ type: 'text', text: texto, styles: {} });
      const lineas = (texto) => String(texto ?? '').split('\n').map((linea) => linea.trim()).filter(Boolean);
      const mensajes = actual.origen.filter((mensaje) => mensaje.texto);
      const descripcion = [
        parrafo([
          textoPlano('A partir de '),
          { type: 'link', href: `${urlTablero}?p=${original.id}`, content: [textoPlano(`#${original.numero} ${original.texto}`)] },
        ]),
        ...lineas(detalle === undefined ? actual.detalle : detalle).map((linea) => parrafo([textoPlano(linea)])),
        ...(mensajes.length > 0
          ? [
            parrafo([{ type: 'text', text: 'Lo que se pidió en el chat:', styles: { bold: true } }]),
            ...mensajes.map((mensaje) => ({
              type: 'quote',
              content: [textoPlano(`${mensaje.autor}: ${mensaje.texto.slice(0, MAX_MENSAJE_OBSERVACIONES)}`)],
            })),
          ]
          : []),
      ];
      const creado = this.crearPendiente(quien, {
        texto: (texto ?? actual.titulo).slice(0, MAX_TEXTO),
        proyecto_id: original.proyecto_id,
        area_id: original.area_id,
        perfil_id: perfilId === undefined ? actual.perfil_id : perfilId,
        etiquetas: original.etiquetas,
        revisores: original.revisores,
        descripcion: JSON.stringify(descripcion),
        ...padreParaDerivado(quien.perfil_id, original),
      });
      const ahora = new Date().toISOString();
      transaction(db, () => {
        db.prepare(`UPDATE observaciones SET estado = 'derivada', derivado_id = ?, decidido_por = ?, decidido_en = ?, motivo = NULL,
          resuelta_con = NULL, actualizado_en = ? WHERE id = ?`).run(creado.id, quien.perfil_id, ahora, ahora, id);
        registrar(quien, original, 'observacion', { accion: 'derivada', titulo: actual.titulo, numero: creado.numero, derivado_id: creado.id });
      });
      return { pendiente: creado, observacion: observacionVisible(quien.perfil_id, id) };
    },

    // Si el pendiente está en Hecho y alguien escribió en su chat después de la última lectura.
    porObservar(id) {
      const item = db.prepare('SELECT estado, hecho_en, observado_hasta FROM pendientes WHERE id = ?').get(id);
      if (!item || item.estado !== 'hecho' || !item.hecho_en) return false;
      return Boolean(db.prepare('SELECT 1 FROM comentarios WHERE pendiente_id = ? AND creado_en > ? LIMIT 1')
        .get(id, item.observado_hasta && item.observado_hasta > item.hecho_en ? item.observado_hasta : item.hecho_en));
    },

    // Los pendientes en Hecho con mensajes sin leer por la IA que llegaron después de `desde` (para retomarlos al arrancar).
    pendientesPorObservar(desde) {
      return db.prepare(`SELECT p.id FROM pendientes p WHERE p.estado = 'hecho' AND p.hecho_en IS NOT NULL AND EXISTS (
          SELECT 1 FROM comentarios c WHERE c.pendiente_id = p.id AND c.creado_en > ?
            AND c.creado_en > MAX(p.hecho_en, COALESCE(p.observado_hasta, '')))`).all(desde).map((row) => row.id);
    },

    // La IA del equipo lee todo el hilo de un pendiente en Hecho (sus datos, la descripción, el chat entero con las
    // imágenes de los mensajes posteriores a Hecho, las observaciones ya anotadas y los pendientes creados a partir de este)
    // y devuelve el cuadro completo de observaciones: las nuevas, las que se resolvieron en el hilo y las que repiten una que
    // ya estaba. Viajan los nombres de las personas, nunca sus correos ni teléfonos. Devuelve las observaciones, o null si
    // el pendiente ya no está en Hecho.
    async revisarObservaciones(id, bases) {
      const { proveedor, modelos, claves, instrucciones } = this.ajustesIA();
      if (!proveedor) throw httpError(422, 'ia_no_configurada');
      if (!claves[proveedor]) throw httpError(422, 'ia_sin_clave');
      const item = db.prepare(`SELECT ${COLUMNAS_PENDIENTE}, descripcion FROM pendientes WHERE id = ?`).get(id);
      if (!item || item.estado !== 'hecho' || !item.hecho_en) return null;
      const { aprobaciones, revisores } = pendienteFila(item);
      const personas = db.prepare('SELECT id, nombre FROM perfiles ORDER BY creado_en, rowid').all();
      const nombreDe = (perfilId) => personas.find((p) => p.id === perfilId)?.nombre ?? null;
      const comentarios = db.prepare(`${SELECT_COMENTARIO} WHERE pendiente_id = ? ORDER BY creado_en, rowid`).all(id).slice(-MAX_MENSAJES_OBSERVACIONES);
      const hasta = comentarios.at(-1)?.creado_en ?? null;
      const despues = (mensaje) => mensaje.creado_en >= item.hecho_en;
      if (!comentarios.some(despues)) {
        db.prepare('UPDATE pendientes SET observado_hasta = ? WHERE id = ?').run(hasta, id);
        return this.listarObservacionesSinVer(id);
      }
      const aliasDeMensaje = new Map(comentarios.map((c, i) => [c.id, `m${i + 1}`]));
      const mensajePorAlias = new Map(comentarios.map((c, i) => [`m${i + 1}`, c]));
      const adjuntos = Map.groupBy(db.prepare(`SELECT comentario_id, nombre, tipo, tamano, sha256 FROM archivos
          WHERE pendiente_id = ? AND comentario_id IS NOT NULL AND borrador = 0 AND subido IS NULL ORDER BY creado_en, rowid`).all(id),
        (archivo) => archivo.comentario_id);
      // Las imágenes de los mensajes posteriores a Hecho, las más recientes.
      const candidatas = comentarios.filter(despues).flatMap((c) => (adjuntos.get(c.id) ?? [])
        .filter((a) => IMAGENES_PARA_IA.includes(a.tipo) && a.tamano <= MAX_IMAGEN_OBSERVACIONES_BYTES)
        .map((a) => ({ ...a, alias: aliasDeMensaje.get(c.id) }))).slice(-MAX_IMAGENES_OBSERVACIONES);
      const imagenes = [];
      for (const imagen of candidatas) {
        const contenido = await leerContenido(imagen.sha256);
        if (contenido) imagenes.push({ tipo: imagen.tipo, datos: contenido.toString('base64'), alias: imagen.alias, nombre: imagen.nombre });
      }
      const existentes = db.prepare(`${SELECT_OBSERVACION} WHERE o.pendiente_id = ? ORDER BY o.creado_en, o.rowid`).all(id).map(observacionFila);
      const aliasDeObservacion = new Map(existentes.map((o, i) => [`o${i + 1}`, o]));
      const derivados = db.prepare(`SELECT id, numero, texto, estado FROM pendientes WHERE id != ? AND (
          id IN (SELECT derivado_id FROM observaciones WHERE pendiente_id = ?) OR instr(COALESCE(descripcion, ''), ?) > 0) ORDER BY numero`)
        .all(id, id, `?p=${id}`).map(fila);
      const fecha = (iso) => new Date(iso).toLocaleString('es-CR', { timeZone: 'America/Costa_Rica', dateStyle: 'short', timeStyle: 'short' });
      const nombresDeEstado = { pendiente: 'Por hacer', haciendo: 'Haciendo', hecho: 'Hecho' };
      const descripcion = descripcionATexto(item.descripcion);
      const texto = [
        `Pendiente #${item.numero}: «${item.texto}»`,
        ...(item.proyecto_id ? [`Proyecto: ${etiquetaDeProyecto(item.proyecto_id)}`] : []),
        `Responsable: ${nombreDe(item.perfil_id) ?? '(nadie)'}`,
        ...(item.creado_por ? [`Lo creó: ${nombreDe(item.creado_por)}`] : []),
        ...(revisores.length ? [`Revisores: ${revisores.map(nombreDe).filter(Boolean).join(', ')}`] : []),
        ...(aprobaciones.length ? [`Lo aprobaron: ${aprobaciones.map(nombreDe).filter(Boolean).join(', ')}`] : []),
        `Pasó a Hecho: ${fecha(item.hecho_en)}`,
        '',
        'Descripción:',
        descripcion ? descripcion.slice(0, MAX_DESCRIPCION_OBSERVACIONES) : '(sin descripción)',
        ...conTitulo(partesParaIA(pendienteFila(db.prepare(`SELECT ${COLUMNAS_PENDIENTE} FROM pendientes WHERE id = ?`).get(id)))),
        '',
        `Chat, en orden${comentarios.length === MAX_MENSAJES_OBSERVACIONES ? ` (los últimos ${MAX_MENSAJES_OBSERVACIONES})` : ''}:`,
        ...comentarios.map((c) => {
          const marcas = [
            despues(c) ? 'después de Hecho' : 'antes de Hecho',
            c.revision && 'pedido de revisión',
            c.aprobacion && 'aprobación',
            c.traspaso && 'se lo pasó a otra persona',
            c.via && 'vía agente',
            c.respuesta_a && aliasDeMensaje.has(c.respuesta_a) && `responde a ${aliasDeMensaje.get(c.respuesta_a)}`,
          ].filter(Boolean).join(', ');
          const archivos = (adjuntos.get(c.id) ?? []).map((a) => a.nombre);
          return `[${aliasDeMensaje.get(c.id)}] ${fecha(c.creado_en)} · ${c.autor} (${marcas}): ${c.texto.slice(0, MAX_MENSAJE_OBSERVACIONES) || '(sin texto)'}`
            + (archivos.length ? ` [adjuntos: ${archivos.join(', ')}]` : '');
        }),
        '',
        'Observaciones ya anotadas:',
        ...(existentes.length
          ? existentes.map((o, i) => {
            const estado = o.estado === 'derivada' ? `ya tiene pendiente: #${o.derivado_numero ?? '?'}`
              : o.decidido_por ? `${o.estado}, lo decidió ${nombreDe(o.decidido_por) ?? 'una persona'}` : o.estado;
            const enMensajes = o.mensajes.map((m) => aliasDeMensaje.get(m)).filter(Boolean);
            return `[o${i + 1}] (${estado}) ${o.titulo}${o.detalle ? ` — ${o.detalle.slice(0, 600)}` : ''}`
              + (enMensajes.length ? ` · mensajes: ${enMensajes.join(', ')}` : '');
          })
          : ['(ninguna)']),
        '',
        'Creados a partir de este:',
        ...(derivados.length ? derivados.map((d) => `#${d.numero} «${d.texto}» (${nombresDeEstado[d.estado] ?? d.estado})`) : ['(ninguno)']),
        ...(imagenes.length ? ['', `Imágenes de los mensajes: ${imagenes.map((im, i) => `Imagen ${i + 1} es «${im.nombre}» de ${im.alias}`).join('; ')}.`] : []),
      ].join('\n');
      const lista = await pedirObservaciones({
        proveedor,
        modelo: modelos[proveedor] ?? PROVEEDORES_IA[proveedor].modelo,
        clave: claves[proveedor],
        base: bases[proveedor],
        sistema: instruccionesObservaciones({
          personas: personas.map((p) => p.nombre),
          memoria: this.memoriaParaIA(),
          extra: instrucciones,
          hoy: new Date().toLocaleDateString('es-CR', { timeZone: 'America/Costa_Rica', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' }),
        }),
        texto,
        imagenes: imagenes.map(({ tipo, datos }) => ({ tipo, datos })),
      });
      return aplicarObservaciones(id, lista, { mensajePorAlias, aliasDeObservacion, derivados, personas, hasta });
    },

    listarObservacionesSinVer: (id) => conOrigen(db.prepare(`${SELECT_OBSERVACION} WHERE o.pendiente_id = ? ORDER BY o.creado_en, o.rowid`).all(id)),

    listarPendientes: (yo) => db.prepare(`SELECT ${COLUMNAS_PENDIENTE} FROM pendientes WHERE ${PENDIENTE_VISIBLE} ORDER BY posicion, creado_en DESC`)
      .all(yo).map(pendienteFila),

    detallePendiente: (yo, id) => pendienteFila(db.prepare(`SELECT ${COLUMNAS_PENDIENTE}, descripcion FROM pendientes WHERE id = ? AND ${PENDIENTE_VISIBLE}`).get(id, yo)),

    // `quien` es { perfil_id, nombre } de quien hace el cambio, para el historial y los avisos.
    crearPendiente(quien, changes) {
      const yo = quien.perfil_id;
      verificarPerfil(changes.perfil_id);
      verificarProyecto(yo, changes.proyecto_id);
      if (quien.via) verificarProyecto(quien.via.id, changes.proyecto_id);
      verificarArea(changes.area_id);
      // Sin área dicha, la de quien lo va a hacer o, si no tiene responsable (o él no está en ninguna), la de quien lo crea.
      const areaId = 'area_id' in changes ? changes.area_id : areaDePerfil(changes.perfil_id) ?? areaDePerfil(yo);
      verificarTipo(areaId, changes.tipo);
      verificarPadre(yo, null, changes.padre_id);
      const now = new Date().toISOString();
      const id = randomUUID();
      return transaction(db, () => {
        // Lo nuevo, arriba de todo, para que se vea; los de un checklist diario, al final de la cola de su responsable.
        const posicion = changes.checklist_id && changes.perfil_id ? alFinal() : arriba();
        const estado = changes.estado ?? 'pendiente';
        const descripcion = changes.descripcion ?? null;
        const { resumen = null, num_imagenes: numImagenes = 0 } = descripcion ? resumirDescripcion(JSON.parse(descripcion)) : {};
        // checklist_id, fecha y casillas solo los pone un checklist diario (no llegan de parsePendiente).
        db.prepare(`INSERT INTO pendientes (id, texto, proyecto_id, area_id, estado, tipo, perfil_id, creado_por, posicion, creado_en, actualizado_en,
            hecho_en, descripcion, resumen, num_imagenes, checklist_id, fecha, urgente_en, urgente_por, recordar_en, padre_id, fecha_limite)
          VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(id, changes.texto, proyectoAlCrear(changes), areaId, estado, changes.tipo ?? null, changes.perfil_id ?? null, yo, posicion, now, now,
            estado === 'hecho' ? now : null, descripcion, resumen, numImagenes, changes.checklist_id ?? null, changes.fecha ?? null,
            changes.urgente ? now : null, changes.urgente ? yo : null, changes.recordar_en ?? null, changes.padre_id ?? null,
            changes.fecha_limite ?? null);
        (changes.casillas ?? []).forEach((texto, orden) => db.prepare('INSERT INTO casillas (id, pendiente_id, texto, orden) VALUES (?, ?, ?, ?)')
          .run(randomUUID(), id, texto, orden));
        if (changes.etiquetas) ponerEtiquetas(id, changes.etiquetas);
        if (changes.revisores) ponerRevisores(id, changes.revisores);
        if (changes.espera_a) ponerEsperas(yo, id, changes.espera_a);
        const creado = pendiente(yo, id);
        registrar(quien, creado, 'creado', {
          estado: creado.estado,
          asignado: nombreDePerfil(creado.perfil_id),
          asignado_id: creado.perfil_id,
          proyecto: etiquetaDeProyecto(creado.proyecto_id),
          ...(changes.checklist_id && { checklist: true }),
          ...(changes.urgente && { urgente: true }),
          ...(changes.padre_id && { parte_de: db.prepare('SELECT numero FROM pendientes WHERE id = ?').get(changes.padre_id).numero }),
        }, [creado.perfil_id]);
        if (changes.padre_id) {
          anotarParte(quien, changes.padre_id, creado, false);
          seguirPadre(quien, changes.padre_id, { termino: estado === 'hecho' });
        }
        if (descripcion && mencionesDeDescripcion(descripcion).size > 0) anotarDescripcion(quien, creado, null, descripcion);
        anotarRevisores(quien, creado);
        if (estado === 'hecho') {
          pedirRevisionAlTerminar(quien, id);
          return pendiente(yo, id);
        }
        return creado;
      });
    },

    async actualizarPendiente(quien, id, changes) {
      const yo = quien.perfil_id;
      const filaAntes = db.prepare(`SELECT numero, texto, estado, tipo, perfil_id, proyecto_id, area_id, creado_por, descripcion, urgente_en, recordar_en, padre_id, fecha_limite
        FROM pendientes WHERE id = ? AND ${PENDIENTE_VISIBLE}`).get(id, yo);
      if (!filaAntes) return null;
      const { etiquetas: etiquetasAntes, revisores: revisoresAntes } = pendiente(yo, id);
      const antes = { ...filaAntes, etiquetas: etiquetasAntes, revisores: revisoresAntes };
      verificarPerfil(changes.perfil_id);
      verificarProyecto(yo, changes.proyecto_id);
      if (quien.via) verificarProyecto(quien.via.id, changes.proyecto_id);
      verificarArea(changes.area_id);
      if ('padre_id' in changes && changes.padre_id !== antes.padre_id) verificarPadre(yo, id, changes.padre_id);
      const areaDespues = 'area_id' in changes ? changes.area_id : antes.area_id;
      if ('tipo' in changes) verificarTipo(areaDespues, changes.tipo);
      // Al pasar a otra área, un tipo que ella no tiene se cae.
      else if (areaDespues !== antes.area_id && !tipoDeArea(areaDespues, antes.tipo)) changes = { ...changes, tipo: null };
      const now = new Date().toISOString();
      const { etiquetas, revisores, urgente, espera_a: esperas, ...columnas } = changes;
      if ('estado' in changes && changes.estado !== antes.estado) columnas.hecho_en = changes.estado === 'hecho' ? now : null;
      // Marcarlo urgente empieza a contar la hora desde ahora; quitarlo lo calla.
      if (urgente !== undefined && urgente !== Boolean(antes.urgente_en)) {
        Object.assign(columnas, { urgente_en: urgente ? now : null, urgente_por: urgente ? yo : null, urgente_avisado_en: null });
      }
      // Su lugar era entre las partes del otro padre.
      if ('padre_id' in changes && changes.padre_id !== antes.padre_id) columnas.orden_parte = null;
      // Un recordatorio nuevo vuelve a sonar.
      if ('recordar_en' in changes && changes.recordar_en !== antes.recordar_en) columnas.recordado_en = null;
      if ('descripcion' in changes) {
        Object.assign(columnas, changes.descripcion === null
          ? { resumen: null, num_imagenes: 0 }
          : resumirDescripcion(JSON.parse(changes.descripcion)));
      }
      const actualizado = transaction(db, () => {
        // Al dárselo a alguien (otra persona que la de antes) va al final de la cola de su columna.
        if (changes.perfil_id && changes.perfil_id !== antes.perfil_id) columnas.posicion = alFinal();
        // Las columnas salen de parsePendiente, resumirDescripcion, hecho_en, posicion y orden_parte: solo campos conocidos.
        const campos = Object.keys(columnas);
        db.prepare(`UPDATE pendientes SET ${[...campos.map((campo) => `${campo} = ?`), 'actualizado_en = ?'].join(', ')} WHERE id = ?`)
          .run(...campos.map((campo) => columnas[campo]), now, id);
        if (etiquetas) ponerEtiquetas(id, etiquetas);
        if (revisores) ponerRevisores(id, revisores);
        const cambioDeEsperas = esperas && ponerEsperas(yo, id, esperas);
        const despues = pendiente(yo, id);
        anotarCambios(quien, antes, despues, changes);
        if (cambioDeEsperas) anotarEsperas(quien, despues, cambioDeEsperas);
        if (despues.estado === 'hecho' && antes.estado !== 'hecho') avisarQueLesToca(quien, enEsperaDe([id]), despues);
        if (despues.padre_id !== antes.padre_id) {
          anotarParte(quien, antes.padre_id, despues, true);
          anotarParte(quien, despues.padre_id, despues, false);
        }
        if (despues.padre_id && (despues.padre_id !== antes.padre_id || despues.estado !== antes.estado)) {
          seguirPadre(quien, despues.padre_id, { termino: despues.estado === 'hecho' });
        }
        if (despues.estado === 'hecho' && antes.estado !== 'hecho') {
          pedirRevisionAlTerminar(quien, id);
          return pendiente(yo, id);
        }
        return despues;
      });
      if ('descripcion' in changes) await limpiarImagenes(id);
      return actualizado;
    },

    // Acomoda las partes de un pendiente y, con esperas, las pone una detrás de otra: cada una espera a la anterior (y a lo
    // que esperaba fuera de esas partes). Sin partes, ninguna espera a otra. Devuelve todas las partes que se ven.
    ponerEnOrden(quien, id, { partes, esperas }) {
      const yo = quien.perfil_id;
      const padre = pendiente(yo, id);
      if (!padre) return null;
      const visibles = db.prepare(`SELECT id FROM pendientes WHERE padre_id = ? AND ${PENDIENTE_VISIBLE}`).all(id, yo).map((row) => row.id);
      if (partes.some((parte) => !visibles.includes(parte))) throw httpError(422, 'espera_invalida');
      const lista = partes.length ? partes : visibles;
      return transaction(db, () => {
        const acomodar = db.prepare('UPDATE pendientes SET orden_parte = ? WHERE id = ?');
        partes.forEach((parte, i) => acomodar.run(i + 1, parte));
        if (!esperas) return visibles.map((parte) => pendiente(yo, parte));
        const deAntes = new Map(visibles.map((parte) => [parte, pendiente(yo, parte).espera_a.map((e) => e.id)]));
        const borrar = db.prepare('DELETE FROM esperas WHERE pendiente_id = ? AND espera_a_id = ?');
        for (const parte of lista) for (const otra of lista) borrar.run(parte, otra);
        const insertar = db.prepare('INSERT INTO esperas (pendiente_id, espera_a_id) VALUES (?, ?)');
        partes.slice(1).forEach((parte, i) => insertar.run(parte, partes[i]));
        partes.forEach(verificarSinCirculo);
        for (const parte of lista) {
          const item = pendiente(yo, parte);
          const ahora = item.espera_a.map((e) => e.id);
          const antes = deAntes.get(parte);
          anotarEsperas(quien, item, { agregadas: ahora.filter((otro) => !antes.includes(otro)), quitadas: antes.filter((otro) => !ahora.includes(otro)) });
        }
        return visibles.map((parte) => pendiente(yo, parte));
      });
    },

    async borrarPendiente(quien, id) {
      const actual = pendiente(quien.perfil_id, id);
      if (!actual) return false;
      const contenidos = db.prepare('SELECT sha256 FROM imagenes WHERE pendiente_id = ? UNION ALL SELECT sha256 FROM archivos WHERE pendiente_id = ?')
        .all(id, id).map((row) => row.sha256);
      const aMedias = db.prepare('SELECT id FROM archivos WHERE pendiente_id = ? AND subido IS NOT NULL').all(id);
      transaction(db, () => {
        // Su historial queda con la privacidad que tenía al borrarse (ON DELETE SET NULL suelta el pendiente_id).
        db.prepare('UPDATE actividad SET privado_de = ? WHERE pendiente_id = ?').run(privadoDe(id), id);
        registrar(quien, actual, 'borrado', null, [actual.creado_por]);
        const esperaban = actual.estado === 'hecho' ? [] : enEsperaDe([id]);
        // ON DELETE CASCADE quita sus filas de imagenes, archivos y comentarios; lo guardado en disco se borra aparte.
        db.prepare('DELETE FROM pendientes WHERE id = ?').run(id);
        avisarQueLesToca(quien, esperaban, null);
      });
      await soltar(contenidos);
      await Promise.all(aMedias.map((row) => borrarSiEsta(parcialDeArchivo(row.id))));
      return true;
    },

    // Lo pasa a otra persona: vuelve a Por hacer, al final de la cola, con su nuevo responsable. Es el mismo pendiente,
    // así que conserva su historial, su chat y sus archivos.
    traspasar(quien, id, { perfil_id: perfilId, nota }) {
      const yo = quien.perfil_id;
      const antes = pendiente(yo, id);
      if (!antes) return null;
      verificarPerfil(perfilId);
      return transaction(db, () => {
        const ahora = new Date().toISOString();
        db.prepare("UPDATE pendientes SET estado = 'pendiente', hecho_en = NULL, perfil_id = ?, posicion = ?, actualizado_en = ? WHERE id = ?")
          .run(perfilId, alFinal(), ahora, id);
        // Queda en el chat, donde se coordina: lo ve quien lo recibe, se puede responder, y lo leen la IA y el MCP.
        const para = `@${nombreDePerfil(perfilId)}`;
        const suyo = yo !== null && yo === antes.perfil_id;
        const texto = suyo && antes.estado === 'hecho'
          ? `Terminé mi parte y se lo paso a ${para}.`
          : suyo || !antes.perfil_id
            ? `Se lo paso a ${para}.`
            : `Se lo paso a ${para} (lo tenía ${nombreDePerfil(antes.perfil_id)}).`;
        db.prepare('INSERT INTO comentarios (id, pendiente_id, perfil_id, autor, via, texto, respuesta_a, traspaso, creado_en) VALUES (?, ?, ?, ?, ?, ?, NULL, 1, ?)')
          .run(randomUUID(), id, yo, quien.nombre, quien.via?.nombre ?? null, nota ? `${texto}\n${nota}` : texto, ahora);
        const despues = pendiente(yo, id);
        registrar(quien, despues, 'traspaso', {
          de: nombreDePerfil(antes.perfil_id),
          de_id: antes.perfil_id,
          a: nombreDePerfil(perfilId),
          a_id: perfilId,
          estado: antes.estado,
          ...(nota && { nota }),
        }, [perfilId, antes.creado_por]);
        return despues;
      });
    },

    // Otro perfil da por buena la funcionalidad de un pendiente hecho. Su responsable no la aprueba (es su trabajo), ni
    // la cuenta del equipo (no se sabría quién). Se avisa al responsable, a quien lo creó y a quien le pidió revisarlo.
    aprobar(quien, id) {
      const yo = quien.perfil_id;
      const actual = pendiente(yo, id);
      if (!actual) return null;
      if (!yo) throw httpError(403, 'aprobar_con_perfil');
      if (actual.estado !== 'hecho') throw httpError(409, 'aprobar_solo_hechos');
      if (actual.perfil_id === yo) throw httpError(409, 'aprobar_lo_propio');
      return transaction(db, () => {
        // Si le habían pedido revisarlo, el pedido se cierra y quien lo pidió también se entera.
        const pedido = db.prepare('DELETE FROM revisiones WHERE pendiente_id = ? AND revisor_id = ? RETURNING pedido_por').get(id, yo);
        const ahora = new Date().toISOString();
        const { changes } = db.prepare('INSERT OR IGNORE INTO aprobaciones (pendiente_id, perfil_id, creado_en) VALUES (?, ?, ?)').run(id, yo, ahora);
        if (changes) {
          db.prepare('INSERT INTO comentarios (id, pendiente_id, perfil_id, autor, texto, respuesta_a, aprobacion, creado_en) VALUES (?, ?, ?, ?, ?, NULL, 1, ?)')
            .run(randomUUID(), id, yo, quien.nombre, MENSAJE_DE_APROBACION, ahora);
          registrar(quien, actual, 'aprobado', null, [actual.perfil_id, actual.creado_por, pedido?.pedido_por]);
        }
        return pendiente(yo, id);
      });
    },

    // Quien no puede cerrar el pedido aprobándolo (su responsable, o quien ya lo había aprobado) lo da por revisado; a
    // quien lo pidió le llega el aviso. Si algo falta, lo rebota o lo vuelve a trabajar.
    marcarRevisado(quien, id) {
      const yo = quien.perfil_id;
      const actual = pendiente(yo, id);
      if (!actual) return null;
      if (!yo) throw httpError(403, 'revision_con_perfil');
      return transaction(db, () => {
        const pedido = db.prepare('DELETE FROM revisiones WHERE pendiente_id = ? AND revisor_id = ? RETURNING pedido_por').get(id, yo);
        if (!pedido) throw httpError(409, 'sin_revision');
        registrar(quien, actual, 'revisado', null, [pedido.pedido_por]);
        return pendiente(yo, id);
      });
    },

    desaprobar(quien, id) {
      const yo = quien.perfil_id;
      const actual = pendiente(yo, id);
      if (!actual) return null;
      if (!yo) throw httpError(403, 'aprobar_con_perfil');
      return transaction(db, () => {
        const { changes } = db.prepare('DELETE FROM aprobaciones WHERE pendiente_id = ? AND perfil_id = ?').run(id, yo);
        if (changes) {
          db.prepare('DELETE FROM comentarios WHERE pendiente_id = ? AND perfil_id = ? AND aprobacion = 1').run(id, yo);
          registrar(quien, actual, 'aprobacion_quitada');
        }
        return pendiente(yo, id);
      });
    },

    // Quien revisa un pendiente hecho y no lo aprueba lo rebota: vuelve a Haciendo, primero en la columna, marcado hasta
    // que vuelva a Hecho. Como al aprobar, no lo rebota su responsable ni la cuenta del equipo. Se avisa al responsable,
    // a quien lo creó y a quienes pidieron revisarlo; las aprobaciones y los pedidos de revisión se cierran al salir de Hecho.
    rebotar(quien, id, { nota }) {
      const yo = quien.perfil_id;
      const actual = pendiente(yo, id);
      if (!actual) return null;
      if (!yo) throw httpError(403, 'rebotar_con_perfil');
      if (actual.estado !== 'hecho') throw httpError(409, 'rebotar_solo_hechos');
      if (actual.perfil_id === yo) throw httpError(409, 'rebotar_lo_propio');
      return transaction(db, () => {
        const ahora = new Date().toISOString();
        const pidieron = db.prepare('SELECT pedido_por FROM revisiones WHERE pendiente_id = ?').all(id).map((row) => row.pedido_por);
        db.prepare(`UPDATE pendientes SET estado = 'haciendo', hecho_en = NULL, posicion = ?, rebotado_en = ?, rebotado_por = ?, rebote_nota = ?,
          rebote_visto_en = NULL, actualizado_en = ? WHERE id = ?`).run(arriba(), ahora, yo, nota, ahora, id);
        registrar(quien, actual, 'rebotado', nota && { nota }, [actual.perfil_id, actual.creado_por, ...pidieron]);
        return pendiente(yo, id);
      });
    },

    // Alguien abrió un pendiente: si es su responsable y estaba rebotado, o le habían pedido revisarlo, ya lo vio (deja de
    // estar «sin leer» y de recordársele por correo). Dice si cambió algo.
    verPendiente(yo, id) {
      if (!yo) return false;
      const ahora = new Date().toISOString();
      const rebote = db.prepare('UPDATE pendientes SET rebote_visto_en = ? WHERE id = ? AND perfil_id = ? AND rebotado_en IS NOT NULL AND rebote_visto_en IS NULL')
        .run(ahora, id, yo);
      const revision = db.prepare('UPDATE revisiones SET abierto_en = ? WHERE pendiente_id = ? AND revisor_id = ? AND abierto_en IS NULL').run(ahora, id, yo);
      return rebote.changes + revision.changes > 0;
    },

    // Le pide a compañeros que revisen un pendiente hecho: queda un mensaje en el chat que los menciona y a cada uno le
    // llega el aviso y el pedido «sin leer». Pedírselo otra vez lo vuelve a dejar sin leer. Lo pide un perfil (no la
    // cuenta del equipo) a cualquiera que pueda verlo menos a sí mismo: también a su responsable o a quien ya lo aprobó.
    pedirRevision(quien, id, { revisores, nota }) {
      const yo = quien.perfil_id;
      const actual = pendiente(yo, id);
      if (!actual) return null;
      if (!yo) throw httpError(403, 'revision_con_perfil');
      if (actual.estado !== 'hecho') throw httpError(409, 'revision_solo_hechos');
      const valido = (revisor) => revisor !== yo && perfil(revisor)
        && db.prepare(`SELECT 1 FROM pendientes WHERE id = ? AND ${PENDIENTE_VISIBLE}`).get(id, revisor);
      if (!revisores.every(valido)) throw httpError(422, 'revisor_invalido');
      return transaction(db, () => {
        pedirRevisionA(quien, actual, revisores, nota);
        return pendiente(yo, id);
      });
    },

    ordenar(quien, orden) {
      const yo = quien.perfil_id;
      const now = new Date().toISOString();
      // Todo el SET lee la fila de antes: `estado <> ?` compara con el estado previo.
      const update = db.prepare(`UPDATE pendientes
        SET posicion = ?, actualizado_en = CASE WHEN estado <> ? THEN ? ELSE actualizado_en END,
          hecho_en = CASE WHEN estado = ? THEN hecho_en WHEN ? = 'hecho' THEN ? ELSE NULL END, estado = ?
        WHERE id = ? AND ${PENDIENTE_VISIBLE}`);
      const antes = new Map(db.prepare(`SELECT id, texto, estado, perfil_id, creado_por, padre_id FROM pendientes WHERE ${PENDIENTE_VISIBLE}`).all(yo)
        .map((row) => [row.id, fila(row)]));
      transaction(db, () => {
        // Lo que el tablero no conocía (otro lo creó mientras tanto, o no lo puede ver) queda al final, en su mismo orden.
        db.exec('UPDATE pendientes SET posicion = posicion + 1000000');
        orden.forEach(({ id, estado }, i) => update.run(i, estado, now, estado, estado, now, estado, id, yo));
        db.exec(`WITH r AS (SELECT id, ROW_NUMBER() OVER (ORDER BY posicion) - 1 AS n FROM pendientes)
          UPDATE pendientes SET posicion = (SELECT n FROM r WHERE r.id = pendientes.id)`);
        const terminados = [];
        // Arrastrar a otra columna también es un cambio de estado.
        for (const [id, estado] of new Map(orden.map((item) => [item.id, item.estado]))) {
          const previo = antes.get(id);
          if (previo && previo.estado !== estado) {
            registrar(quien, previo, 'estado', { de: previo.estado, a: estado }, [previo.creado_por]);
            if (estado === 'hecho') pedirRevisionAlTerminar(quien, id);
            seguirPadre(quien, previo.padre_id, { termino: estado === 'hecho' });
            if (estado === 'hecho') terminados.push(id);
          }
        }
        // De a uno, y a cada quien una sola vez aunque esperara a varios de los que se movieron.
        const avisados = new Set();
        for (const id of terminados) {
          const esperaban = [...enEsperaDe([id])].filter((otro) => !avisados.has(otro));
          avisarQueLesToca(quien, esperaban, db.prepare('SELECT id, numero, texto FROM pendientes WHERE id = ?').get(id));
          esperaban.forEach((otro) => avisados.add(otro));
        }
      });
      return this.listarPendientes(yo);
    },

    listarComentarios(yo, pendienteId) {
      if (!pendiente(yo, pendienteId)) return null;
      const adjuntos = Map.groupBy(db.prepare(`${SELECT_ARCHIVO} WHERE pendiente_id = ? AND comentario_id IS NOT NULL ORDER BY creado_en, rowid`)
        .all(pendienteId).map(fila), (archivo) => archivo.comentario_id);
      return db.prepare(`${SELECT_COMENTARIO} WHERE pendiente_id = ? ORDER BY creado_en, rowid`).all(pendienteId)
        .map((row) => ({ ...comentarioFila(row), archivos: adjuntos.get(row.id) ?? [] }));
    },

    // Avisa a los @mencionados, a quien escribió el mensaje respondido y a quienes ya están en la conversación (escribieron,
    // los mencionaron o la IA les avisó): estos últimos, sin que suene.
    // Los archivos tienen que ser borradores de quien escribe, subidos para este mismo pendiente.
    crearComentario(quien, pendienteId, { texto, archivos: archivoIds = [], respuesta_a: respuestaA = null }) {
      const item = pendiente(quien.perfil_id, pendienteId);
      if (!item) return null;
      const id = randomUUID();
      return transaction(db, () => {
        const enLaConversacion = participantesDe(pendienteId);
        const adjuntos = archivoIds.map((archivoId) => fila(db.prepare(`${SELECT_ARCHIVO} WHERE id = ? AND pendiente_id = ? AND borrador = 1 AND subido IS NULL`)
          .get(archivoId, pendienteId)));
        if (adjuntos.some((archivo) => !archivo || !esAutor(quien, archivo))) throw httpError(422, 'archivos_invalidos');
        const respondido = respuestaA && db.prepare('SELECT perfil_id FROM comentarios WHERE id = ? AND pendiente_id = ?').get(respuestaA, pendienteId);
        if (respuestaA && !respondido) throw httpError(422, 'respuesta_invalida');
        db.prepare('INSERT INTO comentarios (id, pendiente_id, perfil_id, autor, via, texto, respuesta_a, creado_en) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .run(id, pendienteId, quien.perfil_id, quien.nombre, quien.via?.nombre ?? null, texto, respuestaA, new Date().toISOString());
        const adjuntar = db.prepare('UPDATE archivos SET comentario_id = ?, borrador = 0 WHERE id = ?');
        for (const archivo of adjuntos) adjuntar.run(id, archivo.id);
        // Los mencionados quedan en el historial para que su aviso diga "te mencionó".
        const menciones = mencionadosEn(texto);
        const datos = {
          comentario_id: id,
          extracto: texto.slice(0, MAX_EXTRACTO),
          ...(menciones.length > 0 && { menciones }),
          ...(adjuntos.length > 0 && { adjuntos: adjuntos.map((archivo) => archivo.nombre) }),
          // Para que el aviso de quien escribió el original diga "te respondió".
          ...(respondido?.perfil_id && { respondido_id: respondido.perfil_id }),
        };
        // Un mensaje no cambia el pendiente: avisa a los mencionados, a quien escribió el mensaje que se responde y a quienes
        // ya estaban en la conversación.
        registrar(quien, item, 'comentario', datos, [...menciones, respondido?.perfil_id, ...enLaConversacion]);
        return { ...comentarioFila(db.prepare(`${SELECT_COMENTARIO} WHERE id = ?`).get(id)), archivos: adjuntos.map((archivo) => ({ ...archivo, comentario_id: id })) };
      });
    },

    // Cada quien borra solo sus mensajes; con el mensaje se van su entrada del historial y sus avisos (y, si era un pedido de
    // revisión, el pedido; si era el de una aprobación, la aprobación).
    async borrarComentario(quien, id) {
      const comentario = db.prepare(`SELECT c.perfil_id, c.autor, c.pendiente_id, c.revision, c.aprobacion, c.recomendacion, c.creado_en FROM comentarios c
        JOIN pendientes ON pendientes.id = c.pendiente_id WHERE c.id = ? AND ${PENDIENTE_VISIBLE}`).get(id, quien.perfil_id);
      if (!comentario) return false;
      // El mensaje de la IA de /recomendar lo borra quien la pidió.
      const pidio = comentario.recomendacion && JSON.parse(comentario.recomendacion).pedida_por_id;
      const esSuyo = comentario.recomendacion ? Boolean(pidio) && pidio === quien.perfil_id
        : comentario.perfil_id ? comentario.perfil_id === quien.perfil_id : quien.perfil_id === null && comentario.autor === quien.nombre;
      if (!esSuyo) throw httpError(403, 'solo_el_autor');
      const contenidos = db.prepare('SELECT sha256 FROM archivos WHERE comentario_id = ?').all(id).map((row) => row.sha256);
      transaction(db, () => {
        db.prepare("DELETE FROM actividad WHERE tipo IN ('comentario', 'revision', 'aviso_ia', 'recomendacion_ia') AND json_extract(datos, '$.comentario_id') = ?").run(id);
        // El mensaje de un pedido de revisión se lleva los pedidos que hizo (los que no se volvieron a pedir después).
        if (comentario.revision) {
          db.prepare('DELETE FROM revisiones WHERE pendiente_id = ? AND pedido_por IS ? AND pedido_en = ?')
            .run(comentario.pendiente_id, comentario.perfil_id, comentario.creado_en);
        }
        if (comentario.aprobacion && db.prepare('DELETE FROM aprobaciones WHERE pendiente_id = ? AND perfil_id = ?').run(comentario.pendiente_id, quien.perfil_id).changes) {
          registrar(quien, pendiente(quien.perfil_id, comentario.pendiente_id), 'aprobacion_quitada');
        }
        db.prepare('DELETE FROM comentarios WHERE id = ?').run(id);
      });
      await soltar(contenidos);
      return true;
    },

    // Para el chat queda como borrador hasta que se envía el mensaje; si no, se adjunta al pendiente y se avisa.
    async guardarArchivo(quien, pendienteId, { nombre, contenido, paraChat }) {
      const item = pendiente(quien.perfil_id, pendienteId);
      if (!item) return null;
      if (contenido.length === 0) throw httpError(422, 'archivo_vacio');
      await limpiarBorradores();
      const id = randomUUID();
      return guardarContenido(contenido, (hash) => transaction(db, () => {
        db.prepare(`INSERT INTO archivos (id, pendiente_id, comentario_id, borrador, nombre, tipo, tamano, perfil_id, autor, creado_en, sha256)
          VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`)
          .run(id, pendienteId, paraChat ? 1 : 0, nombre, tipoDeArchivo(contenido), contenido.length, quien.perfil_id, quien.nombre, new Date().toISOString(), hash);
        if (!paraChat) registrar(quien, item, 'archivo', { archivo_id: id, nombre }, [item.creado_por]);
        return fila(db.prepare(`${SELECT_ARCHIVO} WHERE id = ?`).get(id));
      }));
    },

    // Lo grande llega por partes y en orden: la primera crea el archivo con su tamaño total (todavía no se lista ni se
    // avisa) y cada una sigue donde quedó la anterior. Al completarse queda como cualquier otro adjunto.
    async empezarArchivo(quien, pendienteId, { nombre, tamano, parte, paraChat }) {
      const item = pendiente(quien.perfil_id, pendienteId);
      if (!item) return null;
      if (parte.length === 0) throw httpError(422, 'archivo_vacio');
      if (parte.length > tamano) throw httpError(422, 'parte_invalida');
      if (parte.length === tamano) return this.guardarArchivo(quien, pendienteId, { nombre, contenido: parte, paraChat });
      await limpiarBorradores();
      const id = randomUUID();
      await writeFile(parcialDeArchivo(id), parte, { mode: 0o600 });
      db.prepare(`INSERT INTO archivos (id, pendiente_id, comentario_id, borrador, nombre, tipo, tamano, subido, perfil_id, autor, creado_en)
        VALUES (?, ?, NULL, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .run(id, pendienteId, paraChat ? 1 : 0, nombre, tipoDeArchivo(parte), tamano, parte.length, quien.perfil_id, quien.nombre, new Date().toISOString());
      return fila(db.prepare(`${SELECT_ARCHIVO} WHERE id = ?`).get(id));
    },

    async seguirArchivo(quien, id, { desde, parte }) {
      const actual = fila(db.prepare(`SELECT a.id, a.pendiente_id, a.nombre, a.borrador, a.tamano, a.subido, a.perfil_id, a.autor FROM archivos a
        JOIN pendientes ON pendientes.id = a.pendiente_id WHERE a.id = ? AND ${PENDIENTE_VISIBLE}`).get(id, quien.perfil_id));
      if (!actual) return null;
      if (!esAutor(quien, actual)) throw httpError(403, 'solo_el_autor');
      if (recibiendoArchivos.has(id) || actual.subido === null || desde !== actual.subido) throw httpError(409, 'parte_fuera_de_orden');
      if (parte.length === 0 || actual.subido + parte.length > actual.tamano) throw httpError(422, 'parte_invalida');
      recibiendoArchivos.add(id);
      try {
        await appendFile(parcialDeArchivo(id), parte);
        // Lo que manda es lo que quedó en el disco.
        const { size: subido } = await stat(parcialDeArchivo(id));
        if (subido !== actual.subido + parte.length) throw new Error(`El archivo ${id} quedó con ${subido} bytes`);
        if (subido < actual.tamano) {
          db.prepare('UPDATE archivos SET subido = ? WHERE id = ?').run(subido, id);
        } else {
          await adoptarArchivo(parcialDeArchivo(id), (hash) => transaction(db, () => {
            db.prepare('UPDATE archivos SET subido = NULL, sha256 = ? WHERE id = ?').run(hash, id);
            const item = pendiente(quien.perfil_id, actual.pendiente_id);
            if (!actual.borrador && item) registrar(quien, item, 'archivo', { archivo_id: id, nombre: actual.nombre }, [item.creado_por]);
          }));
        }
      } catch (error) {
        const fallido = db.prepare('SELECT id, sha256 FROM archivos WHERE id = ?').get(id);
        db.prepare('DELETE FROM archivos WHERE id = ?').run(id);
        await soltarArchivos([fallido ?? { id, sha256: null }]);
        throw error;
      } finally {
        recibiendoArchivos.delete(id);
      }
      return fila(db.prepare(`${SELECT_ARCHIVO} WHERE id = ?`).get(id));
    },

    // Un adjunto que ya está en otro pendiente (o en su chat) se agrega a este sin volver a subirlo: es otra fila que
    // apunta al mismo contenido, así que quitarlo de uno no lo quita de los demás.
    async reusarArchivo(quien, pendienteId, { archivo_id: archivoId, paraChat }) {
      const item = pendiente(quien.perfil_id, pendienteId);
      if (!item) return null;
      const origen = db.prepare(`SELECT a.nombre, a.tipo, a.tamano, a.sha256 FROM archivos a JOIN pendientes ON pendientes.id = a.pendiente_id
        WHERE a.id = ? AND a.borrador = 0 AND a.subido IS NULL AND ${PENDIENTE_VISIBLE}`).get(archivoId, quien.perfil_id)
        // O un adjunto de una conversación suya del buzón.
        ?? db.prepare(`SELECT a.nombre, a.tipo, a.tamano, a.sha256 FROM mensaje_archivos a
          JOIN conversacion_miembros m ON m.conversacion_id = a.conversacion_id AND m.perfil_id = ?
          WHERE a.id = ? AND a.mensaje_id IS NOT NULL AND a.subido IS NULL`).get(quien.perfil_id, archivoId);
      if (!origen) throw httpError(422, 'archivo_invalido');
      return copiarArchivo(quien, item, origen, paraChat);
    },

    // Antes de subir algo grande, el tablero pregunta si ese mismo contenido ya está en un pendiente que quien sube
    // puede ver: entonces lo agrega sin mandar nada. Solo mira lo que ya puede abrir, así que no revela nada de otros.
    // { archivo: null }: no está (y se sube como siempre); null: el pendiente no existe para quien pregunta.
    async archivoRepetido(quien, pendienteId, { nombre, tamano, sha256, paraChat }) {
      const item = pendiente(quien.perfil_id, pendienteId);
      if (!item) return null;
      const origen = db.prepare(`SELECT a.tipo FROM archivos a JOIN pendientes ON pendientes.id = a.pendiente_id
        WHERE a.sha256 = ? AND a.tamano = ? AND a.borrador = 0 AND a.subido IS NULL AND ${PENDIENTE_VISIBLE} LIMIT 1`).get(sha256, tamano, quien.perfil_id);
      if (!origen || !existsSync(blob(sha256))) return { archivo: null };
      return { archivo: await copiarArchivo(quien, item, { nombre, tipo: origen.tipo, tamano, sha256 }, paraChat) };
    },

    // Para reusar: lo ya subido a los pendientes que `yo` ve (sin borradores ni lo que se sigue subiendo), un renglón por
    // contenido con su nombre más reciente y dónde está. Lo nuevo primero.
    buscarArchivos(yo, texto = '') {
      const filas = db.prepare(`SELECT a.id, a.nombre, a.tipo, a.tamano, a.sha256, a.creado_en, pendientes.id AS pendiente_id, pendientes.texto
        FROM archivos a JOIN pendientes ON pendientes.id = a.pendiente_id
        WHERE a.borrador = 0 AND a.subido IS NULL AND ${PENDIENTE_VISIBLE} ORDER BY a.creado_en DESC, a.rowid DESC`).all(yo);
      const buscado = normalizar(texto.trim());
      const porContenido = new Map();
      for (const row of filas) {
        let grupo = porContenido.get(row.sha256);
        if (!grupo) {
          grupo = { id: row.id, nombre: row.nombre, tipo: row.tipo, tamano: row.tamano, creado_en: row.creado_en, nombres: new Set(), usado_en: new Map() };
          porContenido.set(row.sha256, grupo);
        }
        grupo.nombres.add(row.nombre);
        if (!grupo.usado_en.has(row.pendiente_id)) grupo.usado_en.set(row.pendiente_id, row.texto);
      }
      return [...porContenido.values()]
        .filter((grupo) => !buscado || [...grupo.nombres].some((nombre) => normalizar(nombre).includes(buscado)))
        .slice(0, 50)
        .map(({ nombres: _nombres, usado_en: usadoEn, ...grupo }) => ({
          ...grupo,
          usado_en: [...usadoEn].map(([pendienteId, textoPendiente]) => ({ pendiente_id: pendienteId, texto: textoPendiente })),
        }));
    },

    // Los del pendiente y los de su chat (no los borradores ni lo que se sigue subiendo), cada uno con los otros
    // pendientes que `yo` ve donde está ese mismo contenido.
    listarArchivos(yo, pendienteId) {
      if (!pendiente(yo, pendienteId)) return null;
      const enOtros = db.prepare(`SELECT DISTINCT pendientes.id AS pendiente_id, pendientes.texto FROM archivos a JOIN pendientes ON pendientes.id = a.pendiente_id
        WHERE a.sha256 = ? AND a.pendiente_id <> ? AND a.borrador = 0 AND a.subido IS NULL AND ${PENDIENTE_VISIBLE}`);
      return db.prepare(`${SELECT_ARCHIVO.replace(' FROM archivos', ', sha256 AS contenido FROM archivos')}
        WHERE pendiente_id = ? AND borrador = 0 AND subido IS NULL ORDER BY creado_en, rowid`)
        .all(pendienteId)
        .map(({ contenido, ...archivo }) => ({ ...archivo, tambien_en: enOtros.all(contenido, pendienteId, yo).map(fila) }));
    },

    // Dónde está y qué es, para mandarlo por partes (puede pesar cientos de MB). Solo si ya terminó de subirse.
    async leerArchivo(yo, id) {
      const archivo = db.prepare(`SELECT a.nombre, a.tipo, a.sha256 FROM archivos a JOIN pendientes ON pendientes.id = a.pendiente_id
        WHERE a.id = ? AND a.subido IS NULL AND ${PENDIENTE_VISIBLE}`).get(id, yo);
      if (!archivo?.sha256) return null;
      try {
        const { size } = await stat(blob(archivo.sha256));
        return { nombre: archivo.nombre, tipo: archivo.tipo, tamano: size, ruta: blob(archivo.sha256) };
      } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
      }
    },

    // Cada quien quita lo que subió (también lo que dejó a medias). Lo de un mensaje se va al borrar el mensaje.
    async borrarArchivo(quien, id) {
      const archivo = fila(db.prepare(`SELECT a.id, a.perfil_id, a.autor, a.comentario_id, a.sha256 FROM archivos a JOIN pendientes ON pendientes.id = a.pendiente_id
        WHERE a.id = ? AND ${PENDIENTE_VISIBLE}`).get(id, quien.perfil_id));
      if (!archivo || recibiendoArchivos.has(id)) return false;
      if (archivo.comentario_id) throw httpError(409, 'archivo_de_mensaje');
      if (!esAutor(quien, archivo)) throw httpError(403, 'solo_el_autor');
      transaction(db, () => {
        db.prepare("DELETE FROM actividad WHERE tipo = 'archivo' AND json_extract(datos, '$.archivo_id') = ?").run(id);
        db.prepare('DELETE FROM archivos WHERE id = ?').run(id);
      });
      await soltarArchivos([archivo]);
      return true;
    },

    listarActividad: (yo, { antes = null, limite = 50 } = {}) => db.prepare(`${SELECT_ACTIVIDAD}
      WHERE ${ACTIVIDAD_VISIBLE} AND (? IS NULL OR a.creado_en < ?) ORDER BY a.creado_en DESC, a.rowid DESC LIMIT ?`)
      .all(yo, yo, antes, antes, limite).map(actividadFila),

    // Después de pasar un pendiente a Hecho: los que `yo` terminó seguidos sin evidencia, del último hacia atrás. Cuenta lo
    // que está en Hecho a su cargo y pasó él mismo a Hecho; tiene evidencia si escribió en su chat desde que lo empezó (la
    // última vez que pasó a Haciendo, que salió de Hecho (también si lo rebotaron) o que se lo asignaron; si no, desde que se creó). Se recuerda
    // cuando el recién terminado es el tercero seguido, o uno más después de esos.
    evidencia(yo, pendienteId) {
      if (!pendiente(yo, pendienteId)) return null;
      if (!yo) return { recordar: false, seguidos: 0, sin_evidencia: [] };
      const terminados = db.prepare(`SELECT id, texto, hecho_en, creado_en FROM pendientes
        WHERE perfil_id = ? AND estado = 'hecho' AND hecho_en IS NOT NULL AND ${PENDIENTE_VISIBLE} ORDER BY hecho_en DESC LIMIT 50`).all(yo, yo);
      const quienTermino = db.prepare(`SELECT perfil_id FROM actividad WHERE pendiente_id = ? AND tipo = 'estado'
        AND json_extract(datos, '$.a') = 'hecho' ORDER BY creado_en DESC, rowid DESC LIMIT 1`);
      const empezado = db.prepare(`SELECT MAX(creado_en) AS desde FROM actividad WHERE pendiente_id = ? AND (
        (tipo = 'estado' AND (json_extract(datos, '$.a') = 'haciendo' OR json_extract(datos, '$.de') = 'hecho')) OR tipo = 'rebotado'
        OR (tipo IN ('asignado', 'traspaso') AND json_extract(datos, '$.a_id') = ?))`);
      // El mensaje de un pedido de revisión (o de una aprobación o un traspaso) no cuenta: no dice qué se probó.
      const escribio = db.prepare('SELECT 1 FROM comentarios WHERE pendiente_id = ? AND perfil_id = ? AND creado_en >= ? AND revision = 0 AND aprobacion = 0 AND traspaso = 0 LIMIT 1');
      const sinEvidencia = [];
      for (const terminado of terminados) {
        if (quienTermino.get(terminado.id)?.perfil_id !== yo) continue;
        const desde = empezado.get(terminado.id, yo).desde ?? terminado.creado_en;
        if (escribio.get(terminado.id, yo, desde)) break;
        sinEvidencia.push({ id: terminado.id, texto: terminado.texto, hecho_en: terminado.hecho_en });
      }
      const recordar = sinEvidencia[0]?.id === pendienteId && sinEvidencia.length >= SIN_EVIDENCIA_PARA_RECORDAR;
      return { recordar, seguidos: sinEvidencia.length, sin_evidencia: sinEvidencia.slice(0, 10) };
    },

    actividadDePendiente(yo, pendienteId) {
      if (!pendiente(yo, pendienteId)) return null;
      return db.prepare(`${SELECT_ACTIVIDAD} WHERE a.pendiente_id = ? ORDER BY a.creado_en DESC, a.rowid DESC LIMIT 200`).all(pendienteId).map(actividadFila);
    },

    // Los avisos de `yo` para el agente que actúa por esa persona: solo lo que el agente también puede ver (nada de sus
    // organizaciones privadas). Leerlos no los marca como leídos.
    listarNotificacionesPara: (agenteId, yo) => ({ notificaciones: ultimosAvisos(yo, agenteId) }),

    // La cuenta del equipo no es un perfil: no recibe avisos.
    listarNotificaciones(yo) {
      if (!yo) return { notificaciones: [], no_leidas: 0, sin_leer: [] };
      return { notificaciones: ultimosAvisos(yo), no_leidas: this.noLeidas(yo), sin_leer: this.sinLeer(yo) };
    },

    // Los pendientes con avisos sin leer (todos, no solo los 50 de la lista), para marcar sus tarjetas. Las menciones
    // (en un mensaje o en la descripción) y las respuestas a un mensaje tuyo se cuentan aparte.
    sinLeer: (yo) => db.prepare(`SELECT a.pendiente_id, COUNT(*) AS avisos,
        SUM(CASE WHEN json_extract(a.datos, '$.respondido_id') = ?
          OR EXISTS (SELECT 1 FROM json_each(a.datos, '$.menciones') WHERE value = ?) THEN 1 ELSE 0 END) AS menciones
      FROM notificaciones n JOIN actividad a ON a.id = n.actividad_id
      WHERE n.perfil_id = ? AND n.leida_en IS NULL AND a.pendiente_id IS NOT NULL AND ${ACTIVIDAD_VISIBLE}
      GROUP BY a.pendiente_id ORDER BY MAX(n.creado_en) DESC`).all(yo, yo, yo, yo, yo).map((fila) => ({ ...fila })),

    noLeidas: (yo) => db.prepare(`SELECT COUNT(*) AS total FROM notificaciones n JOIN actividad a ON a.id = n.actividad_id
      WHERE n.perfil_id = ? AND n.leida_en IS NULL AND ${ACTIVIDAD_VISIBLE}`).get(yo, yo, yo).total,

    marcarLeidas(yo, { ids, pendienteId }) {
      if (!yo) return 0;
      const ahora = new Date().toISOString();
      if (pendienteId) {
        db.prepare(`UPDATE notificaciones SET leida_en = ? WHERE perfil_id = ? AND leida_en IS NULL
          AND actividad_id IN (SELECT id FROM actividad WHERE pendiente_id = ?)`).run(ahora, yo, pendienteId);
      } else if (ids === null) {
        db.prepare('UPDATE notificaciones SET leida_en = ? WHERE perfil_id = ? AND leida_en IS NULL').run(ahora, yo);
      } else {
        const marcar = db.prepare('UPDATE notificaciones SET leida_en = ? WHERE id = ? AND perfil_id = ? AND leida_en IS NULL');
        transaction(db, () => ids.forEach((id) => marcar.run(ahora, id, yo)));
      }
      return this.noLeidas(yo);
    },

    async guardarImagen(yo, pendienteId, contenido) {
      if (!pendiente(yo, pendienteId)) return null;
      const tipo = tipoDeImagen(contenido);
      if (!tipo) throw httpError(415, 'imagen_invalida');
      const id = randomUUID();
      await guardarContenido(contenido, (hash) => db.prepare('INSERT INTO imagenes (id, pendiente_id, tipo, tamano, creado_en, sha256) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, pendienteId, tipo, contenido.length, new Date().toISOString(), hash));
      return { id, url: `${API_PATH}/imagenes/${id}` };
    },

    async leerImagen(yo, id) {
      const imagen = db.prepare(`SELECT i.tipo, i.sha256 FROM imagenes i JOIN pendientes ON pendientes.id = i.pendiente_id
        WHERE i.id = ? AND ${PENDIENTE_VISIBLE}`).get(id, yo);
      const contenido = imagen && await leerContenido(imagen.sha256);
      return contenido && { tipo: imagen.tipo, contenido };
    },

    // Notas. El correo decide quién las tiene (ver NOTAS_CORREOS en createApp).
    correoDe: (perfilId) => db.prepare('SELECT lower(correo) AS correo FROM perfiles WHERE id = ?').get(perfilId)?.correo ?? null,

    // Todo lo de la barra lateral de una vez: cursos, títulos de las notas y recursos ya subidos.
    arbolDeNotas: (yo) => ({
      cursos: db.prepare(`${SELECT_CURSO} WHERE perfil_id = ? ORDER BY creado_en, rowid`).all(yo).map(fila),
      notas: db.prepare(`${SELECT_NOTA} WHERE c.perfil_id = ? ORDER BY n.creado_en, n.rowid`).all(yo).map(fila),
      recursos: db.prepare(`${SELECT_RECURSO} WHERE c.perfil_id = ? AND r.subido = r.tamano ORDER BY r.creado_en, r.rowid`).all(yo).map(fila),
    }),

    crearCurso(yo, { nombre, icono }) {
      const id = randomUUID();
      const ahora = new Date().toISOString();
      db.prepare('INSERT INTO cursos (id, perfil_id, nombre, icono, creado_en, actualizado_en) VALUES (?, ?, ?, ?, ?, ?)')
        .run(id, yo, nombre, icono ?? '📘', ahora, ahora);
      return curso(yo, id);
    },

    actualizarCurso(yo, id, changes) {
      if (!curso(yo, id)) return null;
      const campos = Object.keys(changes);
      db.prepare(`UPDATE cursos SET ${[...campos, 'actualizado_en'].map((campo) => `${campo} = ?`).join(', ')} WHERE id = ?`)
        .run(...campos.map((campo) => changes[campo]), new Date().toISOString(), id);
      return curso(yo, id);
    },

    // Se lleva sus notas y sus recursos.
    async borrarCurso(yo, id) {
      if (!curso(yo, id)) return false;
      const recursos = db.prepare('SELECT id, sha256 FROM recursos WHERE curso_id = ?').all(id);
      db.prepare('DELETE FROM cursos WHERE id = ?').run(id);
      await soltarRecursos(recursos);
      await limpiarImagenesDeNotas(yo);
      return true;
    },

    crearNota(yo, cursoId, { titulo }) {
      if (!curso(yo, cursoId)) return null;
      const id = randomUUID();
      const ahora = new Date().toISOString();
      db.prepare('INSERT INTO notas (id, curso_id, titulo, contenido, texto, creado_en, actualizado_en) VALUES (?, ?, ?, NULL, \'\', ?, ?)')
        .run(id, cursoId, titulo, ahora, ahora);
      return nota(yo, id);
    },

    detalleNota(yo, id) {
      const meta = nota(yo, id);
      return meta && { ...meta, contenido: db.prepare('SELECT contenido FROM notas WHERE id = ?').get(id).contenido };
    },

    // El texto plano del documento se guarda aparte para buscar y para darle contexto a la IA.
    async actualizarNota(yo, id, changes) {
      if (!nota(yo, id)) return null;
      if ('curso_id' in changes && !curso(yo, changes.curso_id)) throw httpError(422, 'curso_invalido');
      const cambios = { ...changes };
      if ('contenido' in changes) {
        cambios.texto = changes.contenido ? resumirDescripcion(JSON.parse(changes.contenido), Infinity).resumen ?? '' : '';
      }
      const campos = Object.keys(cambios);
      db.prepare(`UPDATE notas SET ${[...campos, 'actualizado_en'].map((campo) => `${campo} = ?`).join(', ')} WHERE id = ?`)
        .run(...campos.map((campo) => cambios[campo]), new Date().toISOString(), id);
      if ('contenido' in changes) await limpiarImagenesDeNotas(yo, id);
      return nota(yo, id);
    },

    async borrarNota(yo, id) {
      if (!nota(yo, id)) return false;
      db.prepare('DELETE FROM notas WHERE id = ?').run(id);
      await limpiarImagenesDeNotas(yo, id);
      return true;
    },

    // El buscador de pendientes: los que uno ve, de una organización (`organizacionId`: su id, 'sin' para los que no
    // tienen o null para todas). Cada palabra tiene que estar en el pendiente (título, número, descripción o chat), sin
    // importar mayúsculas ni tildes; #12 es el número 12 entero. Van primero los que lo tienen en el título y, entre
    // iguales, los abiertos y los que se movieron hace menos. Cada uno dice dónde se encontró, con un pedazo del texto.
    buscarPendientes(yo, consulta, organizacionId = null) {
      const palabras = normalizar(consulta).split(/\s+/).filter(Boolean);
      if (palabras.length === 0) return { resultados: [], total: 0 };
      if (organizacionId && organizacionId !== 'sin' && !organizacion(yo, organizacionId)) throw httpError(422, 'organizacion_invalida');
      const deLaOrganizacion = organizacionId === 'sin'
        ? 'AND (p.proyecto_id IS NULL OR p.proyecto_id IN (SELECT id FROM proyectos WHERE organizacion_id IS NULL))'
        : organizacionId ? 'AND p.proyecto_id IN (SELECT id FROM proyectos WHERE organizacion_id = ?)' : '';
      const parametros = organizacionId && organizacionId !== 'sin' ? [yo, organizacionId] : [yo];
      const filas = db.prepare(`SELECT p.id, p.numero, p.texto, p.descripcion, p.estado, p.proyecto_id, p.perfil_id, p.padre_id,
          p.actualizado_en, p.hecho_en FROM pendientes p WHERE p.id IN (SELECT id FROM pendientes WHERE ${PENDIENTE_VISIBLE}) ${deLaOrganizacion}`)
        .all(...parametros);
      if (filas.length === 0) return { resultados: [], total: 0 };
      const chats = new Map();
      for (const mensaje of db.prepare(`SELECT c.pendiente_id, c.autor, c.texto FROM comentarios c JOIN pendientes p ON p.id = c.pendiente_id
          WHERE p.id IN (SELECT id FROM pendientes WHERE ${PENDIENTE_VISIBLE}) ${deLaOrganizacion} ORDER BY c.creado_en DESC, c.rowid DESC`).all(...parametros)) {
        if (!chats.has(mensaje.pendiente_id)) chats.set(mensaje.pendiente_id, []);
        chats.get(mensaje.pendiente_id).push(mensaje);
      }
      const esNumero = (palabra) => /^#\d+$/.test(palabra);
      const tiene = (texto, palabra) => (esNumero(palabra) ? false : normalizar(texto ?? '').includes(palabra));
      const resultados = [];
      for (const fila of filas) {
        const descripcion = descripcionATexto(fila.descripcion);
        const mensajes = chats.get(fila.id) ?? [];
        const campos = [fila.texto, descripcion, ...mensajes.map((m) => m.texto)];
        const esta = (palabra) => (esNumero(palabra) ? Number(palabra.slice(1)) === fila.numero : campos.some((campo) => tiene(campo, palabra)));
        if (!palabras.every(esta)) continue;
        const buscadas = palabras.filter((palabra) => !esNumero(palabra));
        const enTitulo = buscadas.filter((palabra) => tiene(fila.texto, palabra)).length;
        // Dónde se encontró: el primer lugar (después del título) que tiene una palabra que el título no tiene.
        const faltan = buscadas.filter((palabra) => !tiene(fila.texto, palabra));
        let donde = 'titulo';
        let extracto = null;
        if (faltan.length) {
          const palabra = faltan[0];
          if (tiene(descripcion, palabra)) [donde, extracto] = ['descripcion', extractoDe(descripcion.replace(/\s+/g, ' '), palabra)];
          else {
            const mensaje = mensajes.find((m) => tiene(m.texto, palabra));
            [donde, extracto] = ['chat', `${mensaje.autor}: ${extractoDe(mensaje.texto.replace(/\s+/g, ' '), palabra)}`];
          }
        }
        const { descripcion: _, ...datos } = fila;
        resultados.push({ ...datos, donde, extracto, puntos: buscadas.length ? enTitulo / buscadas.length : 1 });
      }
      resultados.sort((a, b) => b.puntos - a.puntos || (a.estado === 'hecho') - (b.estado === 'hecho') || b.actualizado_en.localeCompare(a.actualizado_en));
      return { resultados: resultados.slice(0, MAX_RESULTADOS_BUSCADOR).map(({ puntos, ...resultado }) => resultado), total: resultados.length };
    },

    // Busca todas las palabras (sin tildes) en el título y el texto de las notas, y en el nombre de los recursos.
    buscarEnNotas(yo, consulta) {
      const palabras = normalizar(consulta).split(/\s+/).filter(Boolean);
      if (palabras.length === 0) return { notas: [], recursos: [] };
      const coincide = (texto) => palabras.every((palabra) => normalizar(texto).includes(palabra));
      const notas = db.prepare(`SELECT n.id, n.curso_id, n.titulo, n.texto, n.actualizado_en FROM notas n JOIN cursos c ON c.id = n.curso_id
          WHERE c.perfil_id = ? ORDER BY n.actualizado_en DESC`).all(yo)
        .filter((row) => coincide(`${row.titulo} ${row.texto}`))
        .slice(0, MAX_RESULTADOS_NOTAS)
        .map(({ texto, ...row }) => ({ ...row, extracto: extractoDe(texto, palabras.find((palabra) => normalizar(texto).includes(palabra)) ?? '') }));
      const recursos = db.prepare(`${SELECT_RECURSO} WHERE c.perfil_id = ? AND r.subido = r.tamano ORDER BY r.creado_en DESC`).all(yo)
        .filter((row) => coincide(row.nombre))
        .slice(0, MAX_RESULTADOS_NOTAS)
        .map(fila);
      return { notas, recursos };
    },

    async guardarImagenDeNota(yo, notaId, contenido) {
      if (!nota(yo, notaId)) return null;
      const tipo = tipoDeImagen(contenido);
      if (!tipo) throw httpError(415, 'imagen_invalida');
      const id = randomUUID();
      await guardarContenido(contenido, (hash) => db.prepare('INSERT INTO nota_imagenes (id, perfil_id, nota_id, tipo, tamano, creado_en, sha256) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(id, yo, notaId, tipo, contenido.length, new Date().toISOString(), hash));
      return { id, url: `${NOTAS_PATH}/imagenes/${id}` };
    },

    async leerImagenDeNota(yo, id) {
      const imagen = db.prepare('SELECT tipo, sha256 FROM nota_imagenes WHERE id = ? AND perfil_id = ?').get(id, yo);
      const contenido = imagen && await leerContenido(imagen.sha256);
      return contenido && { tipo: imagen.tipo, contenido };
    },

    // Un recurso se sube por partes y en orden: la primera lo crea con su tamaño total y cada una sigue donde quedó la
    // anterior. Hasta completarse no aparece en la lista ni se puede abrir.
    async crearRecurso(yo, cursoId, { nombre, tamano, parte }) {
      if (!curso(yo, cursoId)) return null;
      if (parte.length === 0) throw httpError(422, 'archivo_vacio');
      if (parte.length > tamano) throw httpError(422, 'parte_invalida');
      await limpiarRecursosAMedias();
      const id = randomUUID();
      await writeFile(parcialDeRecurso(id), parte, { mode: 0o600 });
      const insertar = (hash) => db.prepare('INSERT INTO recursos (id, curso_id, nombre, tipo, tamano, subido, creado_en, sha256) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
        .run(id, cursoId, nombre, tipoDeArchivo(parte), tamano, parte.length, new Date().toISOString(), hash);
      if (parte.length === tamano) await adoptarArchivo(parcialDeRecurso(id), insertar);
      else insertar(null);
      return recurso(yo, id);
    },

    // Antes de subir un recurso, el tablero pregunta si su dueño ya tiene ese contenido (en cualquiera de sus cursos):
    // entonces lo agrega sin mandar nada. Solo mira lo propio, para que nadie pueda averiguar qué archivos tienen otros
    // con solo mandar un hash. { recurso: null }: no lo tiene (y se sube como siempre); null: el curso no es suyo.
    async crearRecursoRepetido(yo, cursoId, { nombre, tamano, sha256 }) {
      if (!curso(yo, cursoId)) return null;
      return { recurso: await conCandado(sha256, () => {
        const propio = db.prepare(`SELECT r.tipo FROM recursos r JOIN cursos c ON c.id = r.curso_id
          WHERE c.perfil_id = ? AND r.sha256 = ? AND r.tamano = ? AND r.subido = r.tamano LIMIT 1`).get(yo, sha256, tamano);
        if (!propio || !existsSync(blob(sha256))) return null;
        const id = randomUUID();
        db.prepare('INSERT INTO recursos (id, curso_id, nombre, tipo, tamano, subido, creado_en, sha256) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
          .run(id, cursoId, nombre, propio.tipo, tamano, tamano, new Date().toISOString(), sha256);
        return recurso(yo, id);
      }) };
    },

    async seguirRecurso(yo, id, { desde, parte }) {
      const actual = recurso(yo, id);
      if (!actual) return null;
      if (recibiendo.has(id) || desde !== actual.subido || actual.subido === actual.tamano) throw httpError(409, 'parte_fuera_de_orden');
      if (parte.length === 0 || actual.subido + parte.length > actual.tamano) throw httpError(422, 'parte_invalida');
      recibiendo.add(id);
      try {
        await appendFile(parcialDeRecurso(id), parte);
        // Lo que manda es lo que quedó en el disco.
        const { size: subido } = await stat(parcialDeRecurso(id));
        if (subido !== actual.subido + parte.length) throw new Error(`El recurso ${id} quedó con ${subido} bytes`);
        const actualizar = (hash) => db.prepare('UPDATE recursos SET subido = ?, sha256 = ? WHERE id = ?').run(subido, hash, id);
        if (subido === actual.tamano) await adoptarArchivo(parcialDeRecurso(id), actualizar);
        else actualizar(null);
      } catch (error) {
        const fallido = db.prepare('SELECT id, sha256 FROM recursos WHERE id = ?').get(id);
        db.prepare('DELETE FROM recursos WHERE id = ?').run(id);
        await soltarRecursos([fallido ?? { id, sha256: null }]);
        throw error;
      } finally {
        recibiendo.delete(id);
      }
      return recurso(yo, id);
    },

    renombrarRecurso(yo, id, nombre) {
      if (!recurso(yo, id)) return null;
      db.prepare('UPDATE recursos SET nombre = ? WHERE id = ?').run(nombre, id);
      return recurso(yo, id);
    },

    // Para mandarlo por partes (puede pesar cientos de MB): dónde está y qué es. Solo si ya terminó de subirse.
    async leerRecurso(yo, id) {
      const actual = recurso(yo, id);
      if (!actual || actual.subido < actual.tamano) return null;
      const { sha256 } = db.prepare('SELECT sha256 FROM recursos WHERE id = ?').get(id);
      if (!sha256) return null;
      try {
        const { size } = await stat(blob(sha256));
        return { ...actual, tamano: size, ruta: blob(sha256) };
      } catch (error) {
        if (error.code === 'ENOENT') return null;
        throw error;
      }
    },

    async borrarRecurso(yo, id) {
      if (!recurso(yo, id) || recibiendo.has(id)) return false;
      const borrado = db.prepare('SELECT id, sha256 FROM recursos WHERE id = ?').get(id);
      db.prepare('DELETE FROM recursos WHERE id = ?').run(id);
      await soltarRecursos([borrado]);
      return true;
    },

    // Se entra con el nombre del perfil o con su correo, si tiene.
    perfilPorUsuario: (usuario) => fila(db.prepare('SELECT id, nombre, password_hash FROM perfiles WHERE nombre = ? OR lower(correo) = lower(?)')
      .get(usuario, usuario)),

    listarPerfiles: () => db.prepare(`${SELECT_PERFIL} ORDER BY creado_en, rowid`).all().map(perfilFila),

    puedeVer: (yo, pendienteId) => Boolean(pendiente(yo, pendienteId)),
    esAgente: (id) => perfil(id)?.tipo === 'agente',

    // Lo que esta persona le permitió a ese agente, o null. Solo cuenta mientras siga siendo un agente con contraseña.
    delegacion(perfilId, agenteId) {
      const row = db.prepare(`SELECT d.ver_avisos, d.publicar FROM delegaciones d JOIN perfiles a ON a.id = d.agente_id
        WHERE d.perfil_id = ? AND d.agente_id = ? AND a.tipo = 'agente' AND a.password_hash IS NOT NULL`).get(perfilId, agenteId);
      return row ? { ver_avisos: Boolean(row.ver_avisos), publicar: Boolean(row.publicar) } : null;
    },

    // Las que dio esta persona (a qué agentes) y las que recibió este agente (de qué personas).
    listarDelegaciones(yo) {
      const filas = (campo) => db.prepare(`SELECT perfil_id, agente_id, ver_avisos, publicar FROM delegaciones WHERE ${campo} = ? ORDER BY creado_en`)
        .all(yo).map((row) => ({ ...row, ver_avisos: Boolean(row.ver_avisos), publicar: Boolean(row.publicar) }));
      return { dadas: filas('perfil_id'), recibidas: filas('agente_id') };
    },

    // Cada quien da solo el suyo, y a un agente con contraseña: sin ella cualquiera se la podría poner y entrar por él.
    ponerDelegacion(yo, agenteId, { ver_avisos: verAvisos, publicar }) {
      if (!yo || this.esAgente(yo)) throw httpError(403, 'delegar_con_perfil');
      const agente = perfil(agenteId);
      if (!agente) return null;
      if (agente.tipo !== 'agente') throw httpError(422, 'no_es_agente');
      if (!verAvisos && !publicar) {
        db.prepare('DELETE FROM delegaciones WHERE perfil_id = ? AND agente_id = ?').run(yo, agenteId);
      } else {
        if (!agente.tiene_contrasena) throw httpError(409, 'agente_sin_contrasena');
        db.prepare(`INSERT INTO delegaciones (perfil_id, agente_id, ver_avisos, publicar, creado_en) VALUES (?, ?, ?, ?, ?)
          ON CONFLICT (perfil_id, agente_id) DO UPDATE SET ver_avisos = excluded.ver_avisos, publicar = excluded.publicar`)
          .run(yo, agenteId, Number(verAvisos), Number(publicar), new Date().toISOString());
      }
      return this.listarDelegaciones(yo);
    },

    crearPerfil({ nombre, color, correo = null, telefono = null, tipo = 'persona' }) {
      if (db.prepare('SELECT 1 FROM perfiles WHERE nombre = ?').get(nombre)) throw httpError(409, 'perfil_duplicado');
      const { total } = db.prepare('SELECT COUNT(*) AS total FROM perfiles').get();
      const id = randomUUID();
      sinDuplicados('correo_duplicado', () => db.prepare('INSERT INTO perfiles (id, nombre, correo, telefono, color, tipo, creado_en) VALUES (?, ?, ?, ?, ?, ?, ?)')
        .run(id, nombre, correo, telefono, color ?? COLORES[total % COLORES.length], tipo, new Date().toISOString()));
      return perfil(id);
    },

    // Igual que la contraseña: un perfil con contraseña solo lo edita él mismo.
    actualizarPerfil(yo, id, changes) {
      const actual = perfil(id);
      if (!actual) return null;
      if (actual.tiene_contrasena && id !== yo) throw httpError(403, 'solo_el_mismo');
      if (changes.nombre && db.prepare('SELECT 1 FROM perfiles WHERE nombre = ? AND id <> ?').get(changes.nombre, id)) throw httpError(409, 'perfil_duplicado');
      const campos = Object.keys(changes);
      if (campos.length) {
        sinDuplicados('correo_duplicado', () => db.prepare(`UPDATE perfiles SET ${campos.map((campo) => `${campo} = ?`).join(', ')} WHERE id = ?`)
          .run(...campos.map((campo) => changes[campo]), id));
      }
      // Al cambiar de tipo, los permisos que dio o recibió ya no aplican, y no vuelven solos si cambia otra vez.
      if (changes.tipo && changes.tipo !== actual.tipo) db.prepare('DELETE FROM delegaciones WHERE perfil_id = ? OR agente_id = ?').run(id, id);
      return perfil(id);
    },

    // Un perfil sin contraseña la puede poner cualquiera (así cada quien entra la primera vez);
    // una vez puesta, solo ese perfil la cambia.
    async ponerContrasena(yo, id, contrasena) {
      const actual = perfil(id);
      if (!actual) return null;
      if (actual.tiene_contrasena && id !== yo) throw httpError(403, 'solo_el_mismo');
      db.prepare('UPDATE perfiles SET password_hash = ? WHERE id = ?').run(await hashearContrasena(contrasena), id);
      // Cambiar la contraseña desconecta las apps conectadas con ella (ChatGPT, Claude… por OAuth).
      db.prepare('DELETE FROM oauth_tokens WHERE perfil_id = ?').run(id);
      return perfil(id);
    },

    // Sus pendientes quedan sin asignar (ON DELETE SET NULL) y sus organizaciones compartidas pasan al equipo.
    // Un perfil con contraseña solo se quita a sí mismo, y no mientras tenga organizaciones privadas, ni mientras sea el
    // único que ve una de solo involucrados (nadie más la vería).
    async borrarPerfil(yo, id) {
      const actual = perfil(id);
      if (!actual) return false;
      if (actual.tiene_contrasena && id !== yo) throw httpError(403, 'solo_el_mismo');
      const unicoQueLaVe = db.prepare(`SELECT 1 FROM organizaciones o CROSS JOIN (SELECT ? AS yo) q WHERE (o.duenio_id = q.yo AND o.compartida = 0)
        OR (o.compartida = 1 AND o.solo_involucrados = 1 AND ${ORGANIZACION_VISIBLE('o', 'q.yo')} AND (o.duenio_id IS NULL OR o.duenio_id = q.yo)
          AND NOT EXISTS (SELECT 1 FROM organizacion_miembros m WHERE m.organizacion_id = o.id AND m.perfil_id <> q.yo))`).get(id);
      if (unicoQueLaVe) throw httpError(409, 'perfil_con_privadas');
      if (db.prepare('SELECT 1 FROM cursos WHERE perfil_id = ?').get(id)) throw httpError(409, 'perfil_con_notas');
      // Las imágenes que le quedaron sueltas de notas ya borradas se van con él (ON DELETE CASCADE).
      const contenidos = db.prepare('SELECT sha256 FROM nota_imagenes WHERE perfil_id = ?').all(id).map((row) => row.sha256);
      transaction(db, () => {
        db.prepare('UPDATE organizaciones SET duenio_id = NULL WHERE duenio_id = ?').run(id);
        db.prepare('DELETE FROM perfiles WHERE id = ?').run(id);
      });
      await soltar(contenidos);
      return true;
    },

    listarOrganizaciones: (yo) => db.prepare(`${SELECT_ORGANIZACION} WHERE id IN (${ORGANIZACIONES_VISIBLES}) ORDER BY nombre, creado_en`)
      .all(yo).map(organizacionFila),

    // La cuenta del equipo crea organizaciones sin dueño, que siempre son compartidas y abiertas a todos.
    // Si no se dicen sus involucrados, en una compartida son todos los perfiles; en una de solo involucrados, quien la crea;
    // en una privada, solo su dueño. Quien crea una de solo involucrados queda siempre entre ellos.
    crearOrganizacion(yo, { nombre, color, compartida = true, solo_involucrados: soloInvolucrados = false, miembros }) {
      const { total } = db.prepare('SELECT COUNT(*) AS total FROM organizaciones').get();
      const id = randomUUID();
      const esCompartida = yo === null || compartida;
      if (soloInvolucrados && yo === null) throw httpError(422, 'solo_involucrados_sin_perfil');
      const restringida = esCompartida && soloInvolucrados;
      const involucrados = !esCompartida ? [yo]
        : restringida ? [...new Set([yo, ...(miembros ?? [])])]
          : (miembros ?? db.prepare('SELECT id FROM perfiles').all().map((p) => p.id));
      return transaction(db, () => {
        sinDuplicados('organizacion_duplicada', () => db.prepare(`INSERT INTO organizaciones (id, nombre, color, duenio_id, compartida, solo_involucrados, creado_en)
          VALUES (?, ?, ?, ?, ?, ?, ?)`).run(id, nombre, color ?? COLORES[total % COLORES.length], yo, esCompartida ? 1 : 0, restringida ? 1 : 0,
          new Date().toISOString()));
        ponerMiembros(id, involucrados);
        crearSinProyecto(db, id);
        return organizacion(yo, id);
      });
    },

    // Los involucrados de una compartida los cambia cualquiera que la ve, como sus proyectos; lo demás, quien la administra.
    // Una privada solo tiene a su dueño: al volverla privada quedan solo él.
    // Volverla de solo involucrados pide un perfil (la cuenta del equipo dejaría de verla), y quien lo hace queda entre
    // ellos; una de solo involucrados sin dueño necesita al menos un involucrado, o nadie la vería.
    actualizarOrganizacion(yo, id, { miembros, ...changes }) {
      const org = Object.keys(changes).length ? administrable(yo, id) : organizacion(yo, id);
      if (!org) return null;
      if (changes.compartida === false && org.duenio_id === null) throw httpError(422, 'organizacion_del_equipo');
      const compartida = changes.compartida ?? org.compartida;
      if (miembros && !compartida) throw httpError(422, 'miembros_en_privada');
      const seRestringe = changes.solo_involucrados === true && !org.solo_involucrados;
      if (seRestringe && yo === null) throw httpError(422, 'solo_involucrados_sin_perfil');
      if (seRestringe && compartida) {
        const actuales = miembros ?? org.miembros;
        if (!actuales.includes(yo)) miembros = [...actuales, yo];
      }
      const soloInvolucrados = changes.solo_involucrados ?? org.solo_involucrados;
      if (compartida && soloInvolucrados && org.duenio_id === null && miembros && miembros.length === 0) throw httpError(422, 'sin_involucrados');
      const columnas = {
        ...changes,
        ...('compartida' in changes ? { compartida: changes.compartida ? 1 : 0 } : {}),
        ...('solo_involucrados' in changes ? { solo_involucrados: changes.solo_involucrados ? 1 : 0 } : {}),
      };
      const campos = Object.keys(columnas);
      return transaction(db, () => {
        if (campos.length) {
          sinDuplicados('organizacion_duplicada', () => db.prepare(`UPDATE organizaciones SET ${campos.map((campo) => `${campo} = ?`).join(', ')} WHERE id = ?`)
            .run(...campos.map((campo) => columnas[campo]), id));
        }
        if (miembros) ponerMiembros(id, miembros);
        else if (!compartida && org.compartida) ponerMiembros(id, [org.duenio_id]);
        return organizacion(yo, id);
      });
    },

    // Con pendientes adentro no se borra: se perderían, o se verían de golpe los de una organización privada.
    borrarOrganizacion(yo, id) {
      if (!administrable(yo, id)) return false;
      const { total } = db.prepare('SELECT COUNT(*) AS total FROM pendientes WHERE proyecto_id IN (SELECT id FROM proyectos WHERE organizacion_id = ?)').get(id);
      if (total > 0) throw httpError(409, 'organizacion_con_pendientes');
      // Sus proyectos (vacíos) se van con ella por ON DELETE CASCADE.
      db.prepare('DELETE FROM organizaciones WHERE id = ?').run(id);
      return true;
    },

    // «Sin proyecto», al final.
    listarProyectos: (yo) => db.prepare(`${SELECT_PROYECTO} WHERE id IN (${PROYECTOS_VISIBLES}) ORDER BY sin_proyecto, nombre, creado_en`).all(yo).map(proyectoFila),
    sinProyectoDe,

    crearProyecto(yo, { nombre, organizacion_id: organizacionId = null }) {
      verificarOrganizacion(yo, organizacionId);
      const id = randomUUID();
      sinDuplicados('proyecto_duplicado', () => db.prepare('INSERT INTO proyectos (id, nombre, organizacion_id, creado_en) VALUES (?, ?, ?, ?)')
        .run(id, nombre, organizacionId, new Date().toISOString()));
      return proyecto(yo, id);
    },

    actualizarProyecto(yo, id, changes) {
      const actual = proyecto(yo, id);
      if (!actual) return null;
      if (actual.sin_proyecto) throw httpError(409, 'proyecto_fijo');
      verificarOrganizacion(yo, changes.organizacion_id);
      const campos = Object.keys(changes);
      if (campos.length) {
        sinDuplicados('proyecto_duplicado', () => db.prepare(`UPDATE proyectos SET ${campos.map((campo) => `${campo} = ?`).join(', ')} WHERE id = ?`)
          .run(...campos.map((campo) => changes[campo]), id));
      }
      return proyecto(yo, id);
    },

    borrarProyecto(yo, id) {
      const actual = proyecto(yo, id);
      if (!actual) return false;
      if (actual.sin_proyecto) throw httpError(409, 'proyecto_fijo');
      if (db.prepare('SELECT 1 FROM pendientes WHERE proyecto_id = ?').get(id)) throw httpError(409, 'proyecto_con_pendientes');
      return transaction(db, () => {
        // Sus checklists siguen en la misma organización.
        if (actual.organizacion_id) db.prepare('UPDATE checklists SET proyecto_id = ? WHERE proyecto_id = ?').run(sinProyectoDe(actual.organizacion_id).id, id);
        db.prepare('DELETE FROM proyectos WHERE id = ?').run(id);
        return true;
      });
    },
  };
}

export function createApp(options = {}) {
  const dataDir = options.dataDir || process.env.DATA_DIR || '/data';
  const authUser = options.authUser || process.env.AUTH_USER || 'pendientes';
  const authPassword = options.authPassword ?? process.env.AUTH_PASSWORD ?? '';
  const db = openDb(dataDir);
  const repo = createRepo(db, dataDir, options.graciaImagenesMs ?? GRACIA_IMAGENES_MS, { alTocarle: (traspaso) => programarTraspaso(traspaso) });
  repo.sincronizarGrupos();
  // Las pruebas sirven las imágenes "de otra página" desde la propia máquina; en producción nunca se piden ahí.
  const imagenesDeRedesInternas = options.imagenesDeRedesInternas ?? process.env.IMAGENES_DE_REDES_INTERNAS === '1';
  // Las pruebas apuntan cada proveedor de IA a un servidor falso (IA_URL_GEMINI, IA_URL_OPENAI, IA_URL_OPENROUTER).
  const basesIA = Object.fromEntries(Object.entries(PROVEEDORES_IA).map(([id, { url }]) =>
    [id, options.basesIA?.[id] ?? process.env[`IA_URL_${id.toUpperCase()}`] ?? url]));
  // Credenciales de perfil ya verificadas (huella del encabezado → hash contra el que se verificaron),
  // para no correr scrypt en cada petición. Si la contraseña cambia, el hash ya no coincide.
  const verificadas = new Map();
  const fallos = new Map();
  // "Crear con IA" puede tardar más de lo que nginx espera una respuesta (12 s): con ?trabajo, POST /ia/sugerir deja a
  // la IA trabajando y devuelve el id; GET /ia/sugerir/<id> dice si terminó y entrega el resultado una sola vez.
  const trabajosIA = new Map();

  function empezarTrabajo(yo, tarea) {
    for (const [id, trabajo] of trabajosIA) if (Date.now() - trabajo.desde > VIDA_TRABAJO_IA_MS) trabajosIA.delete(id);
    const id = randomUUID();
    const trabajo = { yo, desde: Date.now(), respuesta: null };
    trabajosIA.set(id, trabajo);
    tarea().then(
      (cuerpo) => { trabajo.respuesta = { status: 200, cuerpo }; },
      (error) => { trabajo.respuesta = comoError(error); }
    );
    return id;
  }
  // Las notas son privadas: solo las tiene quien entra con su propio perfil y su correo está en NOTAS_CORREOS (separados
  // por comas). Para cualquier otro, incluida la cuenta del equipo, no existen.
  const correosNotas = new Set(String(options.notasCorreos ?? process.env.NOTAS_CORREOS ?? '').split(',')
    .map((correo) => correo.trim().toLowerCase()).filter(Boolean));
  const puedeNotas = (usuario) => Boolean(usuario.perfil_id && correosNotas.has(repo.correoDe(usuario.perfil_id)));

  // Avisos por correo: solo con AVISOS_POR_CORREO=si y el SMTP configurado (ver crearCorreo). Las pruebas pasan el suyo.
  const correo = 'correo' in options ? options.correo : process.env.AVISOS_POR_CORREO === 'si' ? crearCorreo() : null;
  const urlTablero = options.urlTablero ?? process.env.URL_TABLERO ?? URL_TABLERO;
  const reglasCorreo = { ...REGLAS_CORREO, ...options.reglasCorreo };
  let mandandoCorreos = false;
  // Cada 5 minutos, pero solo manda durante la hora de envío (de 9:00 a 9:59): a cada uno, si en los últimos días (los de
  // hoy y ayer, con 2) no le llegó ninguno.
  async function mandarAvisosPorCorreo(ahora = Date.now()) {
    const { hora, medianoche } = enZona(ahora, reglasCorreo.zona);
    if (!correo || mandandoCorreos || hora !== reglasCorreo.hora) return;
    mandandoCorreos = true;
    try {
      const pendientes = repo.avisosParaCorreo({
        ahora, desde: medianoche - (reglasCorreo.dias - 1) * DIA_MS, esperaMs: reglasCorreo.esperaMs, antiguedadMs: reglasCorreo.antiguedadMs,
      });
      for (const { perfil, ids, avisos, rebotados, porRevisar, mensajes } of pendientes) {
        try {
          await correo.enviar({ to: perfil.correo, ...armarResumen({ perfil, avisos, rebotados, porRevisar, mensajes, urlTablero, ahora }) });
          repo.marcarAvisosEnviados(perfil.id, ids, ahora);
        } catch (error) {
          // Se vuelve a intentar en la próxima vuelta.
          console.error(`No se pudo mandar el correo de avisos a ${perfil.nombre}: ${error.message}`);
        }
      }
    } finally {
      mandandoCorreos = false;
    }
  }
  const revisarCorreos = correo && setInterval(() => mandarAvisosPorCorreo().catch((error) => console.error(error)), REVISAR_CORREOS_MS);
  if (revisarCorreos) revisarCorreos.unref();

  // Checklists diarios: al arrancar y cada 5 minutos se crean los de hoy (en la hora del equipo) que falten y los de días
  // anteriores con casillas sin marcar quedan incumplidos. También al crear o cambiar un checklist, por si ya le toca hoy.
  const zonaEquipo = options.zonaEquipo ?? REGLAS_CORREO.zona;
  function revisarChecklists(ahora = Date.now()) {
    const { fecha, dia } = diaEnZona(ahora, zonaEquipo);
    const creados = repo.generarChecklists({ fecha, dia, zona: zonaEquipo, ahora });
    const incumplidos = repo.marcarIncumplidos({ fecha });
    if (creados.length || incumplidos.length) avisarCambio({ tipo: 'pendientes' });
    return { creados, incumplidos };
  }
  const vueltaDeChecklists = setInterval(() => {
    try {
      revisarChecklists();
    } catch (error) {
      console.error(error);
    }
  }, REVISAR_CHECKLISTS_MS);
  vueltaDeChecklists.unref();

  // Urgentes y recordatorios: cada minuto. Los urgentes solo suenan en el horario del equipo (de 8:00 a 20:00 en Lima).
  const horarioUrgentes = { ...HORARIO_URGENTES, ...options.horarioUrgentes };
  function avisarConHora(ahora = Date.now()) {
    const { hora } = enZona(ahora, zonaEquipo);
    const avisados = repo.avisarConHora({
      ahora,
      enHorario: hora >= horarioUrgentes.desde && hora < horarioUrgentes.hasta,
      fecha: diaEnZona(ahora, zonaEquipo).fecha,
    });
    if (avisados.length) avisarCambio({ tipo: 'pendientes' });
    return avisados;
  }
  const vueltaConHora = setInterval(() => {
    try {
      avisarConHora();
    } catch (error) {
      console.error(error);
    }
  }, REVISAR_AVISOS_CON_HORA_MS);
  vueltaConHora.unref();

  // Cambios en tiempo real (SSE): cada pestaña abierta deja una conexión en GET /api/pendientes/eventos y, cuando
  // alguien cambia algo, se le avisa qué cambió (pendientes, un chat, archivos, el catálogo) para que lo vuelva a
  // pedir con sus permisos. No viaja el cambio en sí. La pestaña que hizo el cambio (X-Cliente) no se avisa a sí misma.
  const conexiones = new Set();
  const latido = setInterval(() => {
    for (const conexion of conexiones) conexion.res.write(': latido\n\n');
  }, LATIDO_MS);
  latido.unref();

  // `para`: solo a esos perfiles (lo de una conversación del buzón, a sus miembros).
  function avisarCambio(cambio, cliente, para = null) {
    const mensaje = `event: cambio\ndata: ${JSON.stringify(cambio)}\n\n`;
    for (const conexion of conexiones) {
      if (cliente && conexion.cliente === cliente) continue;
      if (para && !para.includes(conexion.yo)) continue;
      if (cambio.pendiente_id && !repo.puedeVerPendiente(conexion.yo, cambio.pendiente_id)) continue;
      conexion.res.write(mensaje);
    }
  }

  // Presencia: quién tiene el tablero abierto, a la vista y en uso. Cada pestaña así avisa cada minuto (POST
  // /yo/presencia) y, al dejar de estarlo, avisa que se va; la que deja de avisar caduca a los EN_LINEA_MS. Vive en
  // memoria (al reiniciar, todos vuelven en menos de un minuto); visto_en guarda la última vez, para «última conexión».
  // Cuando alguien entra o sale se avisa a todos.
  const presentes = new Map(); // perfil_id → Map(pestaña → último aviso en ms)
  const enLineaMs = options.enLineaMs ?? EN_LINEA_MS;
  const enLinea = (perfilId, ahora = Date.now()) => [...(presentes.get(perfilId)?.values() ?? [])].some((ms) => ahora - ms < enLineaMs);
  function marcarPresencia(perfilId, pestana, activo) {
    const antes = enLinea(perfilId);
    const pestanas = presentes.get(perfilId) ?? new Map();
    if (activo) pestanas.set(pestana, Date.now());
    else pestanas.delete(pestana);
    if (pestanas.size > 0) presentes.set(perfilId, pestanas);
    else presentes.delete(perfilId);
    repo.guardarVisto(perfilId, new Date().toISOString());
    if (!activo) soltarSeguimiento(perfilId, pestana);
    if (enLinea(perfilId) !== antes) avisarCambio({ tipo: 'presencia' });
  }
  const caducar = setInterval(() => {
    const ahora = Date.now();
    let cambio = false;
    for (const [perfilId, pestanas] of presentes) {
      for (const [pestana, ms] of pestanas) if (ahora - ms >= enLineaMs) pestanas.delete(pestana);
      if (pestanas.size === 0) {
        presentes.delete(perfilId);
        cambio = true;
      }
    }
    // El seguimiento de una pestaña que ya no está en línea, y que tampoco se movió en un rato, se va.
    for (const [perfilId, { pestana, ms }] of seguimientos) {
      if (!presentes.get(perfilId)?.has(pestana) && ahora - ms >= enLineaMs) soltarSeguimiento(perfilId, pestana);
    }
    if (cambio) avisarCambio({ tipo: 'presencia' });
  }, REVISAR_PRESENCIA_MS);
  caducar.unref();

  // Seguimiento, como en Miro: dónde está cada quien y su mouse, para verlo en el tablero de los demás y seguirlo. Vive
  // en memoria, una entrada por perfil (la de su última pestaña), y se avisa enseguida, sin guardar nada. A cada uno le
  // llega solo lo que puede ver: de un pendiente privado ajeno no sabe cuál es ni ve el mouse. A uno mismo no se le avisa.
  const seguimientos = new Map(); // perfil_id → { pestana, lugar, pendiente_id, seccion, puntero, ms }
  function seguimientoPara(conexion, perfilId, seguimiento) {
    if (!seguimiento) return { tipo: 'seguimiento', perfil_id: perfilId, lugar: null, pendiente_id: null, seccion: null, puntero: null };
    const ve = (id) => repo.puedeVerPendiente(conexion.yo, id);
    const pendienteId = seguimiento.pendiente_id && ve(seguimiento.pendiente_id) ? seguimiento.pendiente_id : null;
    const [tipo, id] = seguimiento.puntero?.ancla.split(':') ?? [];
    const ocultoPuntero = (seguimiento.pendiente_id && !pendienteId) || (ANCLAS_DE_PENDIENTE.includes(tipo) && !ve(id));
    return {
      tipo: 'seguimiento',
      perfil_id: perfilId,
      lugar: seguimiento.lugar,
      pendiente_id: pendienteId,
      seccion: seguimiento.seccion,
      puntero: ocultoPuntero ? null : seguimiento.puntero,
    };
  }
  const escribirSeguimiento = (conexion, perfilId, seguimiento) => {
    conexion.res.write(`event: seguimiento\ndata: ${JSON.stringify(seguimientoPara(conexion, perfilId, seguimiento))}\n\n`);
  };
  function avisarSeguimiento(perfilId, seguimiento) {
    for (const conexion of conexiones) if (conexion.yo !== perfilId) escribirSeguimiento(conexion, perfilId, seguimiento);
  }
  function ponerSeguimiento(perfilId, pestana, nuevo) {
    if (!nuevo) return soltarSeguimiento(perfilId, pestana);
    const seguimiento = { pestana, ...nuevo, ms: Date.now() };
    seguimientos.set(perfilId, seguimiento);
    avisarSeguimiento(perfilId, seguimiento);
  }
  // Se va solo si es la misma pestaña: otra suya más nueva sigue mandando.
  function soltarSeguimiento(perfilId, pestana) {
    if (seguimientos.get(perfilId)?.pestana !== pestana) return;
    seguimientos.delete(perfilId);
    avisarSeguimiento(perfilId, null);
  }

  // El tipo que elige la IA llega después de crear el pendiente: se avisa a todos, también a la pestaña que lo creó
  // (que espera la respuesta para dejar de mostrar que la IA está eligiendo), haya salido bien o no.
  function elegirTipo(id) {
    repo.elegirTipo(id, basesIA)
      .catch((error) => console.warn(`La IA no pudo elegir el tipo de ${id}: ${error.message}${error.detalle ? ` (${error.detalle})` : ''}`))
      .finally(() => avisarCambio({ tipo: 'pendientes', pendiente_id: id }));
  }

  // Observaciones: cuando alguien escribe en el chat de un pendiente en Hecho, la IA lee el hilo un rato después del último
  // mensaje (así lee varios mensajes seguidos de una vez). Si llega otro mientras lee, vuelve a leer al terminar. Al
  // terminar, o si falla, se avisa a todos. Vive en memoria: al arrancar se retoman los hilos que quedaron sin leer.
  const esperaObservacionesMs = options.esperaObservacionesMs ?? ESPERA_OBSERVACIONES_MS;
  const observando = new Map(); // pendiente_id → { temporizador, leyendo, otraVez }
  const erroresDeObservaciones = new Map(); // pendiente_id → código del último error
  function programarObservaciones(id, esperaMs = esperaObservacionesMs) {
    const estado = observando.get(id) ?? { temporizador: null, leyendo: false, otraVez: false };
    observando.set(id, estado);
    if (estado.leyendo) {
      estado.otraVez = true;
      return;
    }
    clearTimeout(estado.temporizador);
    estado.temporizador = setTimeout(() => leerObservaciones(id), esperaMs);
    estado.temporizador.unref?.();
  }
  async function leerObservaciones(id) {
    const estado = observando.get(id);
    if (!estado) return;
    estado.temporizador = null;
    estado.leyendo = true;
    try {
      await repo.revisarObservaciones(id, basesIA);
      erroresDeObservaciones.delete(id);
    } catch (error) {
      erroresDeObservaciones.set(id, error.message);
      console.warn(`La IA no pudo leer las observaciones de ${id}: ${error.message}${error.detalle ? ` (${error.detalle})` : ''}`);
    } finally {
      estado.leyendo = false;
      if (estado.otraVez) {
        estado.otraVez = false;
        programarObservaciones(id);
      } else {
        observando.delete(id);
      }
      avisarCambio({ tipo: 'observaciones', pendiente_id: id });
    }
  }
  // Cómo va la lectura de un pendiente: 'leyendo', 'en_espera' (alguien escribió y la IA lo leerá en un rato) o null.
  function lecturaDeObservaciones(id) {
    const estado = observando.get(id);
    if (!estado) return null;
    return estado.leyendo ? 'leyendo' : 'en_espera';
  }
  // Al arrancar: los hilos con mensajes de los últimos días que la IA no leyó (un reinicio cortó la espera), uno tras otro.
  if (options.retomarObservaciones ?? true) {
    try {
      if (repo.observacionesAutomaticas()) {
        repo.pendientesPorObservar(new Date(Date.now() - RETOMAR_OBSERVACIONES_MS).toISOString())
          .forEach((id, i) => programarObservaciones(id, esperaObservacionesMs + i * 5_000));
      }
    } catch (error) {
      console.warn(`No se pudieron retomar las observaciones: ${error.message}`);
    }
  }

  // Avisos de la IA: cuando alguien escribe un mensaje suelto en un pendiente en Haciendo, la IA lo mira un rato después
  // del último mensaje (si en ese rato etiqueta a alguien, ya no hace falta). Vive en memoria.
  const esperaAvisosIAMs = options.esperaAvisosIAMs ?? ESPERA_AVISOS_IA_MS;
  const porAvisar = new Map(); // pendiente_id → temporizador
  function programarAvisosIA(id) {
    clearTimeout(porAvisar.get(id));
    const temporizador = setTimeout(async () => {
      porAvisar.delete(id);
      try {
        if (await repo.avisarConIA(id, basesIA)) avisarCambio([{ tipo: 'comentarios', pendiente_id: id }, { tipo: 'pendientes', pendiente_id: id }]);
      } catch (error) {
        console.warn(`La IA no pudo mirar los mensajes de ${id}: ${error.message}${error.detalle ? ` (${error.detalle})` : ''}`);
      }
    }, esperaAvisosIAMs);
    temporizador.unref?.();
    porAvisar.set(id, temporizador);
  }

  // Recomendaciones automáticas: un rato después de crear un pendiente, la IA lo mira (a nombre de quien lo creó) y, solo si
  // hace falta, deja en su chat cómo abordarlo. Vive en memoria: lo que un reinicio corta, ya no se mira.
  const esperaRecomendacionMs = options.esperaRecomendacionMs ?? ESPERA_RECOMENDACION_MS;
  function programarRecomendacion(id, quien) {
    const temporizador = setTimeout(async () => {
      try {
        if (!repo.recomendacionesAutomaticas()) return;
        if (await repo.recomendar(quien, id, basesIA, { automatica: true })) {
          avisarCambio([{ tipo: 'comentarios', pendiente_id: id }, { tipo: 'pendientes', pendiente_id: id }]);
        }
      } catch (error) {
        console.warn(`La IA no pudo mirar cómo abordar ${id}: ${error.message}${error.detalle ? ` (${error.detalle})` : ''}`);
      }
    }, esperaRecomendacionMs);
    temporizador.unref?.();
  }

  // Traspasos: un rato después de que alguien termina una parte de un trabajo, la IA le escribe a quien le toca la siguiente
  // (por si quien terminó deja una nota en su chat antes). Vive en memoria: si un reinicio lo corta, queda el aviso «ya te
  // toca», que llega al instante.
  function programarTraspaso(traspaso) {
    if (!repo.traspasosAutomaticos()) return;
    const temporizador = setTimeout(async () => {
      try {
        if (await repo.escribirTraspaso(traspaso, basesIA)) {
          avisarCambio([{ tipo: 'comentarios', pendiente_id: traspaso.siguiente_id }, { tipo: 'pendientes', pendiente_id: traspaso.siguiente_id }]);
        }
      } catch (error) {
        console.warn(`No se pudo escribir el traspaso a ${traspaso.siguiente_id}: ${error.message}`);
      }
    }, options.esperaTraspasoMs ?? ESPERA_TRASPASO_MS);
    temporizador.unref?.();
  }

  // Qué avisar si la petición sale bien (uno o varios cambios). Lo de un mensaje o archivo que se borra se busca antes de borrarlo.
  function cambioDe(pathname, method) {
    if (method === 'GET') return null;
    const deRuta = (ruta) => pathname.match(ruta)?.[1];
    if (pathname === API_PATH || pathname === ORDER_PATH) return { tipo: 'pendientes' };
    // Pedir una revisión o aprobar cambia el pendiente y deja (o quita) un mensaje en su chat.
    const conMensaje = deRuta(REVISION_PATH) ?? deRuta(APROBACION_PATH);
    if (conMensaje) return [{ tipo: 'pendientes', pendiente_id: conMensaje }, { tipo: 'comentarios', pendiente_id: conMensaje }];
    const pendienteId = deRuta(ITEM_PATH) ?? deRuta(TRASPASO_PATH) ?? deRuta(REBOTE_PATH) ?? deRuta(REVISADO_PATH) ?? deRuta(EN_ORDEN_PATH);
    if (pendienteId) return { tipo: 'pendientes', pendiente_id: pendienteId };
    if (deRuta(COMENTARIOS_PATH)) return { tipo: 'comentarios', pendiente_id: deRuta(COMENTARIOS_PATH) };
    // Decidir sobre una observación cambia el pendiente (cuántas tiene abiertas); crear el pendiente de una, además, agrega uno.
    const deObservacion = deRuta(OBSERVACION_PATH) ?? deRuta(PENDIENTE_DE_OBSERVACION_PATH);
    if (deObservacion) {
      const observada = { tipo: 'observaciones', pendiente_id: repo.pendienteDeObservacion(deObservacion) };
      return deRuta(PENDIENTE_DE_OBSERVACION_PATH) ? [{ tipo: 'pendientes' }, observada] : observada;
    }
    if (deRuta(AVISOS_IA_PATH)) return { tipo: 'comentarios', pendiente_id: repo.pendienteDeComentario(deRuta(AVISOS_IA_PATH)) };
    // Hacer una acción de /recomendar marca el mensaje y crea un pendiente, un checklist o casillas.
    if (deRuta(ACCION_RECOMENDADA_PATH)) {
      return [{ tipo: 'comentarios', pendiente_id: repo.pendienteDeComentario(deRuta(ACCION_RECOMENDADA_PATH)) }, { tipo: 'pendientes' }, { tipo: 'checklists' }];
    }
    // Borrar un mensaje puede quitar una aprobación o un pedido de revisión: también cambia el pendiente.
    if (deRuta(COMENTARIO_PATH)) {
      const deMensaje = repo.pendienteDeComentario(deRuta(COMENTARIO_PATH));
      return [{ tipo: 'comentarios', pendiente_id: deMensaje }, { tipo: 'pendientes', pendiente_id: deMensaje }];
    }
    const pendienteDeArchivos = deRuta(ARCHIVOS_PATH) ?? deRuta(ARCHIVO_REPETIDO_PATH) ?? deRuta(REUSAR_ARCHIVO_PATH);
    if (pendienteDeArchivos) return { tipo: 'archivos', pendiente_id: pendienteDeArchivos };
    if (deRuta(ARCHIVO_PATH)) return { tipo: 'archivos', pendiente_id: repo.pendienteDeArchivo(deRuta(ARCHIVO_PATH)) };
    if ([PERFILES_PATH, ORGANIZACIONES_PATH, PROYECTOS_PATH, ETIQUETAS_PATH, AREAS_PATH].includes(pathname)
      || [PERFIL_PATH, CONTRASENA_PATH, ORGANIZACION_PATH, PROYECTO_PATH, ETIQUETA_PATH, AREA_PATH, TIPOS_DE_AREA_PATH, TIPO_DE_AREA_PATH]
        .some((ruta) => ruta.test(pathname))) {
      return { tipo: 'catalogo' };
    }
    if (pathname === ANUNCIOS_PATH || pathname === ANUNCIOS_LEIDOS_PATH || ANUNCIO_PATH.test(pathname)) return { tipo: 'anuncios' };
    // Guardar un checklist puede crear el pendiente de hoy.
    if (pathname === CHECKLISTS_PATH || CHECKLIST_PATH.test(pathname)) return [{ tipo: 'checklists' }, { tipo: 'pendientes' }];
    // Marcar la última casilla lo pasa a Hecho, que puede pedir su revisión con un mensaje en el chat.
    const deCasilla = deRuta(CASILLAS_PATH) ?? (deRuta(CASILLA_PATH) && repo.pendienteDeCasilla(deRuta(CASILLA_PATH)));
    if (deCasilla) return [{ tipo: 'pendientes', pendiente_id: deCasilla }, { tipo: 'comentarios', pendiente_id: deCasilla }];
    if (pathname === IA_PATH) return { tipo: 'ia' };
    if (pathname === MEMORIA_PATH) return { tipo: 'memoria' };
    return null;
  }

  // Un <video> no puede mandar la contraseña: pide el archivo con un enlace firmado que vale unas horas, solo para ese
  // archivo y para quien lo pidió (al usarlo se vuelve a mirar que lo siga viendo). Reiniciar el servidor los invalida.
  const secretoDeEnlaces = randomBytes(32);
  const firmar = (id, dato) => createHmac('sha256', secretoDeEnlaces).update(`${id}.${dato}`).digest('base64url');
  function enlaceDeArchivo(id, yo) {
    const dato = Buffer.from(`${yo ?? ''}.${Date.now() + VIDA_ENLACE_MS}`).toString('base64url');
    return `${API_PATH}/archivos/${id}?t=${dato}.${firmar(id, dato)}`;
  }
  // El perfil del enlace (null: la cuenta del equipo), o undefined si no vale.
  function firmanteDe(id, token) {
    const [dato, firma] = String(token ?? '').split('.');
    if (!dato || !firma || !safeEqual(firma, firmar(id, dato))) return undefined;
    const [perfil, vence] = Buffer.from(dato, 'base64url').toString().split('.');
    return Number(vence) > Date.now() ? perfil || null : undefined;
  }

  // { perfil_id, nombre } si la contraseña es la de ese perfil (o la de la cuenta del equipo), o null. `huella` (la del
  // encabezado Basic) evita correr scrypt de nuevo con las mismas credenciales.
  async function entrar(nombre, contrasena, huella = null) {
    const clave = nombre.trim().toLowerCase();
    const intento = fallos.get(clave);
    if (intento && Date.now() - intento.desde > VENTANA_FALLOS_MS) fallos.delete(clave);
    if ((fallos.get(clave)?.cantidad ?? 0) >= MAX_FALLOS) throw httpError(429, 'demasiados_intentos');

    let usuario = null;
    // Sin AUTH_PASSWORD la cuenta del equipo queda deshabilitada.
    if (authPassword && safeEqual(nombre, authUser) && safeEqual(contrasena, authPassword)) {
      usuario = { perfil_id: null, nombre: 'Equipo' };
    } else {
      const perfil = repo.perfilPorUsuario(nombre.trim());
      if (perfil?.password_hash && ((huella && verificadas.get(huella) === perfil.password_hash)
        || await verificarContrasena(contrasena, perfil.password_hash))) {
        if (verificadas.size > 1000) verificadas.clear();
        if (huella) verificadas.set(huella, perfil.password_hash);
        usuario = { perfil_id: perfil.id, nombre: perfil.nombre };
      }
    }

    if (usuario) fallos.delete(clave);
    else fallos.set(clave, { cantidad: (fallos.get(clave)?.cantidad ?? 0) + 1, desde: fallos.get(clave)?.desde ?? Date.now() });
    return usuario;
  }

  // Devuelve { perfil_id, nombre } de quien llama, o null. La cuenta del equipo (AUTH_USER) no es un perfil.
  async function autenticar(req) {
    // Las herramientas del MCP llaman a este mismo API desde adentro, ya con la persona verificada: con el secreto de
    // este proceso (nunca sale de él) y solo desde la propia máquina.
    if (req.headers['x-interno'] !== undefined) {
      const local = ['127.0.0.1', '::1', '::ffff:127.0.0.1'].includes(req.socket.remoteAddress);
      if (!local || !safeEqual(req.headers['x-interno'], secretoInterno)) return null;
      const perfilId = String(req.headers['x-interno-perfil'] ?? '');
      if (!perfilId) return { perfil_id: null, nombre: 'Equipo' };
      const buscar = db.prepare('SELECT id, nombre FROM perfiles WHERE id = ?');
      const perfil = buscar.get(perfilId);
      if (!perfil) return null;
      // Un agente en nombre de una persona que se lo permitió: `via` es el agente, y lo demás, la persona.
      const como = String(req.headers['x-interno-como'] ?? '');
      if (!como) return { perfil_id: perfil.id, nombre: perfil.nombre };
      const persona = buscar.get(como);
      const permisos = persona && repo.delegacion(persona.id, perfil.id);
      if (!permisos) throw httpError(403, 'sin_permiso_de_la_persona');
      return { perfil_id: persona.id, nombre: persona.nombre, via: { id: perfil.id, nombre: perfil.nombre }, permisos };
    }
    const credenciales = leerBasic(req);
    if (!credenciales) return null;
    return entrar(credenciales.usuario, credenciales.contrasena, credenciales.huella);
  }

  // OAuth para las apps que se conectan al MCP, y el MCP mismo. `urlPublica` es el origen con el que se ve el API desde
  // afuera (el emisor de OAuth y la dirección del MCP no pueden depender del Host de cada pedido).
  const urlPublica = (options.urlPublica ?? process.env.URL_PUBLICA ?? new URL(urlTablero).origin).replace(/\/$/, '');
  const oauth = crearOAuth({ db, urlPublica, entrar });
  const secretoInterno = randomBytes(32).toString('hex');

  // El API como `usuario`, para las herramientas del MCP: avisa en tiempo real a todas las pestañas (x-cliente "mcp" no
  // es ninguna de ellas), deja historial y valida igual que si lo hiciera desde el tablero.
  // Un Buffer va tal cual (archivos e imágenes); otra cosa, como JSON. Con `respuesta` devuelve la respuesta sin leerla (para
  // mirar el tipo y el tamaño de un archivo antes de traerlo).
  // `cliente` 'ia': lo hace la IA del buzón (lo que ella escribe no la vuelve a llamar).
  const apiComo = (usuario, cliente = 'mcp') => async (method, ruta, body, { headers = {}, respuesta: sinLeer = false } = {}) => {
    const binario = Buffer.isBuffer(body);
    const respuesta = await fetch(`http://127.0.0.1:${server.address().port}${API_PATH}${ruta}`, {
      method,
      headers: {
        'X-Interno': secretoInterno,
        'X-Interno-Perfil': usuario.perfil_id ?? '',
        ...(usuario.como && { 'X-Interno-Como': usuario.como }),
        'X-Cliente': cliente,
        ...(body && { 'Content-Type': binario ? 'application/octet-stream' : 'application/json' }),
        ...headers,
      },
      body: binario ? body : body ? JSON.stringify(body) : undefined,
    });
    if (sinLeer && respuesta.ok) return respuesta;
    const datos = await respuesta.json().catch(() => ({}));
    if (!respuesta.ok) throw Object.assign(new Error(datos.error ?? 'error'), { status: respuesta.status, codigo: datos.error ?? 'error' });
    return datos;
  };
  const subidas = crearSubidas({ apiComo, urlPublica });
  // Lo que se adjunta desde una dirección: cualquier archivo, con el mismo cuidado que las imágenes pegadas.
  const traerExterno = (direccion, { maximo }) => traerImagenExterna(direccion, {
    redesInternas: imagenesDeRedesInternas, cualquiera: true, maximo, tiempoMs: 60_000,
  });

  // ---------- La IA en el buzón ----------

  // El API de quien llama a la IA, sin lo que las otras personas de la conversación no pueden ver (`ocultos`, por id).
  function apiSinLoPrivado(api, ocultos) {
    if (ocultos.size === 0) return api;
    const esOculto = (valor) => (typeof valor === 'string' ? ocultos.has(valor)
      : Boolean(valor) && ['id', 'pendiente_id', 'proyecto_id', 'organizacion_id', 'conversacion_id'].some((campo) => ocultos.has(valor[campo])));
    const limpio = (valor) => {
      if (Array.isArray(valor)) return valor.filter((uno) => !esOculto(uno)).map(limpio);
      if (!valor || typeof valor !== 'object') return valor;
      return Object.fromEntries(Object.entries(valor).map(([campo, dato]) => [campo, esOculto(dato) ? null : limpio(dato)]));
    };
    const noEsta = () => Object.assign(new Error('not_found'), { status: 404, codigo: 'not_found' });
    return async (method, ruta, body, opciones) => {
      if ((ruta.match(/[0-9a-f]{8}-[0-9a-f-]{27}/g) ?? []).some((id) => ocultos.has(id))) throw noEsta();
      const datos = await api(method, ruta, body, opciones);
      if (opciones?.respuesta) return datos;
      // Lo que se pidió por su id y es privado: como si no existiera.
      if (Object.values(datos).some((valor) => valor && !Array.isArray(valor) && typeof valor === 'object' && esOculto(valor))) throw noEsta();
      return limpio(datos);
    };
  }

  // Las conversaciones donde la IA está contestando, con lo que está haciendo ahora. Vive en memoria, como la cola: en cada
  // conversación contesta de a un mensaje. Lo que un reinicio corta hay que volver a pedirlo.
  const charlas = new Map(); // conversacion_id → { paso, cola, pendientes }
  const herramientasDeCharla = HERRAMIENTAS.filter((h) => !SIN_USO_EN_CHARLA.includes(h.name))
    .map((h) => ({ nombre: h.name, descripcion: h.description, parametros: h.inputSchema }));

  // Lo que devuelve una herramienta, en lo justo: sin espacios, campos vacíos ni enlaces, y sin el id de lo que tiene número
  // (con él se lo nombra). Una lista larga de pendientes ocupa la mitad.
  function compacto(texto) {
    const corto = (valor) => {
      if (Array.isArray(valor)) return valor.map(corto);
      if (!valor || typeof valor !== 'object') return valor;
      return Object.fromEntries(Object.entries(valor)
        .filter(([campo, dato]) => dato !== null && !(Array.isArray(dato) && dato.length === 0) && campo !== 'enlace' && !(campo === 'id' && valor.numero))
        .map(([campo, dato]) => [campo, corto(dato)]));
    };
    try {
      return JSON.stringify(corto(JSON.parse(texto)));
    } catch {
      return texto;
    }
  }

  function contestarEnBuzon(usuario, { id: mensajeId, conversacion_id: conversacionId }) {
    const charla = charlas.get(conversacionId) ?? { paso: null, cola: Promise.resolve(), pendientes: 0 };
    charlas.set(conversacionId, charla);
    charla.pendientes += 1;
    const avisar = () => avisarCambio({ tipo: 'buzon', conversacion_id: conversacionId }, null, repo.miembrosDeConversacion(conversacionId));
    const contestar = async () => {
      const acciones = [];
      const aSolas = repo.miembrosDeConversacion(conversacionId).length === 1;
      let texto;
      try {
        const ocultos = repo.privadoEnConversacion(usuario.perfil_id, conversacionId);
        const contexto = { api: apiSinLoPrivado(apiComo(usuario, 'ia'), ocultos), yo: usuario.perfil_id, usuario, urlTablero, urlPublica, traerExterno, subidas, tipoDeArchivo,
          esAgente: false, apiEnNombreDe: () => { throw new Error('La IA del buzón no actúa en nombre de otros'); } };
        texto = await repo.contestarConIA(usuario, mensajeId, basesIA, {
          guia: INSTRUCCIONES,
          herramientas: herramientasDeCharla,
          usar: async (nombre, args) => {
            const herramienta = HERRAMIENTAS.find((h) => h.name === nombre && !SIN_USO_EN_CHARLA.includes(nombre));
            if (!herramienta) return { texto: `No hay una herramienta ${nombre}.`, imagenes: [], error: true };
            // Lo que aprende en una conversación queda en ella, aunque el modelo indique otro lugar o quiera corregir la nota de
            // otra (la verían personas que no están aquí). Solo a solas la persona puede pedir que vaya a un grupo.
            if (nombre === 'recordar' && !(aSolas && args?.conversacion)) {
              const corrige = String(args?.reemplaza ?? '').replace(/[^0-9a-f-]/gi, '').toLowerCase();
              const { privada, general } = repo.memoriaDeIA(usuario.perfil_id);
              const deAqui = corrige.length >= 6 && [...privada, ...general].some((n) => n.id.startsWith(corrige) && n.conversacion_id === conversacionId);
              args = { nota: args?.nota, conversacion: conversacionId, ...(deAqui && { reemplaza: corrige }) };
            }
            charla.paso = herramienta.title;
            avisar();
            const { result, error } = await atenderMensaje({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: nombre, arguments: args } }, contexto);
            if (!result) return { texto: error.message, imagenes: [], error: true };
            if (!result.isError && !herramienta.annotations.readOnlyHint) acciones.push(herramienta.title);
            return {
              texto: result.content.filter((parte) => parte.type === 'text').map((parte) => compacto(parte.text)).join('\n'),
              imagenes: result.content.filter((parte) => parte.type === 'image').map((parte) => ({ tipo: parte.mimeType, datos: parte.data })),
              error: result.isError,
            };
          },
        });
      } catch (error) {
        console.warn(`La IA no pudo contestar en el buzón: ${error.message}${error.detalle ? ` (${error.detalle})` : ''}`);
        texto = ERRORES_DE_CHARLA[error.message] ?? 'No pude contestar ahora. Prueba otra vez en un momento.';
        if (acciones.length) texto += ' Ojo: alcancé a hacer lo que se ve abajo.';
      }
      charla.paso = null;
      charla.pendientes -= 1;
      if (charla.pendientes === 0) charlas.delete(conversacionId);
      if (texto) repo.escribirComoIA(usuario, mensajeId, { texto, acciones });
      avisar();
    };
    charla.cola = charla.cola.then(contestar).catch((error) => console.error('La IA en el buzón:', error));
  }
  // Cada quien puede tener pocas preguntas esperando a la vez: cada una es una consulta que cuesta.
  const llamarALaIA = (usuario, mensaje, cliente) => {
    if (cliente === 'ia' || !mensaje || !usuario.perfil_id || repo.esAgente(usuario.perfil_id) || !repo.esParaLaIA(mensaje.id)) return;
    if ((charlas.get(mensaje.conversacion_id)?.pendientes ?? 0) >= 5) return;
    contestarEnBuzon(usuario, mensaje);
  };

  async function atenderMcp(req, res) {
    // Para los clientes MCP que corren en un navegador (el Inspector): la respuesta se puede leer desde cualquier origen.
    // No da acceso a nada: sin credenciales no hay respuesta útil, y no se usan cookies.
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Expose-Headers', 'WWW-Authenticate, MCP-Protocol-Version');
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Methods': 'POST, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Authorization, MCP-Protocol-Version, Mcp-Session-Id',
        'Access-Control-Max-Age': '86400',
      });
      return res.end();
    }
    // Sin sesiones ni avisos del servidor: no hay flujo por GET.
    if (req.method !== 'POST') {
      res.setHeader('Allow', 'POST, OPTIONS');
      return json(res, 405, { error: 'method_not_allowed' });
    }
    // Con OAuth (Bearer) o con las mismas credenciales que el tablero (Basic): sirve para Claude Code con un encabezado.
    const bearer = String(req.headers.authorization ?? '').match(/^Bearer\s+(\S+)$/i)?.[1];
    const { app, ...usuario } = (bearer ? oauth.usuarioDeToken(bearer) : await autenticar(req)) ?? {};
    if (!usuario.nombre || req.headers['x-interno'] !== undefined) {
      res.setHeader('WWW-Authenticate', `Bearer resource_metadata="${oauth.urlMetadatosRecurso}"`);
      return json(res, 401, { error: 'authentication_required' });
    }
    let cuerpo;
    try {
      cuerpo = JSON.parse((await readBody(req, MAX_BODY_MCP_BYTES)).toString('utf8'));
    } catch (error) {
      if (error.statusCode) throw error;
      return json(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } });
    }
    // Con usuario y contraseña no hay registro de la app: se la reconoce por cómo se presenta («claude-code/2.1» → claude-code).
    const seLlama = String(req.headers['user-agent'] ?? '').split('/')[0].trim().slice(0, 60) || 'directo';
    const version = versionDeApp(db, usuario.perfil_id, app ?? { id: `directo:${seLlama}`, nombre: seLlama });
    const contexto = { api: apiComo(usuario), yo: usuario.perfil_id, usuario, urlTablero, urlPublica, traerExterno, subidas, tipoDeArchivo, version,
      esAgente: repo.esAgente(usuario.perfil_id), apiEnNombreDe: (perfilId) => apiComo({ ...usuario, como: perfilId }) };
    const mensajes = Array.isArray(cuerpo) ? cuerpo : [cuerpo];
    const respuestas = (await Promise.all(mensajes.map((mensaje) => atenderMensaje(mensaje, contexto)))).filter(Boolean);
    // Solo notificaciones (o respuestas del cliente): 202 sin cuerpo.
    if (respuestas.length === 0) {
      res.writeHead(202);
      return res.end();
    }
    return json(res, 200, Array.isArray(cuerpo) ? respuestas : respuestas[0]);
  }

  // Las rutas de las notas, ya con permiso. No avisan por los cambios en tiempo real: nadie más las ve.
  async function rutasDeNotas(req, res, url, yo) {
    const enviar = (status, clave, valor) => (valor ? json(res, status, { [clave]: valor }) : json(res, 404, { error: 'not_found' }));
    const listo = (hecho) => (hecho ? json(res, 200, { ok: true }) : json(res, 404, { error: 'not_found' }));
    const { pathname } = url;
    const { method } = req;

    if (pathname === NOTAS_PATH && method === 'GET') return json(res, 200, repo.arbolDeNotas(yo));
    if (pathname === NOTAS_BUSCAR_PATH && method === 'GET') {
      return json(res, 200, repo.buscarEnNotas(yo, (url.searchParams.get('q') ?? '').slice(0, 200)));
    }
    if (pathname === CURSOS_PATH && method === 'POST') return json(res, 201, { curso: repo.crearCurso(yo, parseCurso(await readJson(req))) });

    const cursoId = pathname.match(CURSO_PATH)?.[1];
    if (cursoId && method === 'PATCH') return enviar(200, 'curso', repo.actualizarCurso(yo, cursoId, parseCurso(await readJson(req), { partial: true })));
    if (cursoId && method === 'DELETE') return listo(await repo.borrarCurso(yo, cursoId));

    const cursoDeNota = pathname.match(NOTAS_DE_CURSO_PATH)?.[1];
    if (cursoDeNota && method === 'POST') return enviar(201, 'nota', repo.crearNota(yo, cursoDeNota, parseNota(await readJson(req))));

    const notaId = pathname.match(NOTA_PATH)?.[1];
    if (notaId && method === 'GET') return enviar(200, 'nota', repo.detalleNota(yo, notaId));
    if (notaId && method === 'PATCH') {
      return enviar(200, 'nota', await repo.actualizarNota(yo, notaId, parseNota(await readJson(req, MAX_BODY_NOTA_BYTES), { partial: true })));
    }
    if (notaId && method === 'DELETE') return listo(await repo.borrarNota(yo, notaId));

    const notaDeImagen = pathname.match(IMAGENES_DE_NOTA_PATH)?.[1];
    if (notaDeImagen && method === 'POST') {
      return enviar(201, 'imagen', await repo.guardarImagenDeNota(yo, notaDeImagen, await readBody(req, MAX_IMAGEN_BYTES)));
    }
    const imagenId = pathname.match(IMAGEN_DE_NOTA_PATH)?.[1];
    if (imagenId && method === 'GET') {
      const imagen = await repo.leerImagenDeNota(yo, imagenId);
      if (!imagen) return json(res, 404, { error: 'not_found' });
      res.writeHead(200, {
        'Content-Type': imagen.tipo,
        'Content-Length': imagen.contenido.length,
        'Cache-Control': 'private, max-age=31536000, immutable',
        'Content-Disposition': 'inline',
        'X-Content-Type-Options': 'nosniff',
      });
      return res.end(imagen.contenido);
    }

    // La primera parte de un recurso lleva su nombre (X-Nombre-Archivo) y su tamaño total (X-Tamano).
    const cursoDeRecurso = pathname.match(RECURSOS_DE_CURSO_PATH)?.[1];
    if (cursoDeRecurso && method === 'POST') {
      const nombre = nombreDeArchivo(req.headers['x-nombre-archivo']);
      const tamano = Number(req.headers['x-tamano']);
      if (!Number.isInteger(tamano) || tamano < 1) throw httpError(422, 'parte_invalida');
      if (tamano > MAX_RECURSO_BYTES) throw httpError(413, 'recurso_muy_grande');
      return enviar(201, 'recurso', await repo.crearRecurso(yo, cursoDeRecurso, { nombre, tamano, parte: await readBody(req, MAX_PARTE_BYTES) }));
    }
    const cursoDeRepetido = pathname.match(RECURSO_REPETIDO_PATH)?.[1];
    if (cursoDeRepetido && method === 'POST') {
      const sha256 = String(req.headers['x-sha256'] ?? '').toLowerCase();
      const tamano = Number(req.headers['x-tamano']);
      if (!SHA256.test(sha256) || !Number.isInteger(tamano) || tamano < 1) throw httpError(422, 'parte_invalida');
      const nombre = nombreDeArchivo(req.headers['x-nombre-archivo']);
      const repetido = await repo.crearRecursoRepetido(yo, cursoDeRepetido, { nombre, tamano, sha256 });
      if (!repetido) return json(res, 404, { error: 'not_found' });
      // Que no lo tenga es lo normal: 200, no un error.
      return json(res, repetido.recurso ? 201 : 200, repetido);
    }
    const recursoDeParte = pathname.match(PARTES_DE_RECURSO_PATH)?.[1];
    if (recursoDeParte && method === 'POST') {
      const desde = Number(url.searchParams.get('desde'));
      if (!Number.isInteger(desde) || desde < 0) throw httpError(422, 'parte_invalida');
      return enviar(200, 'recurso', await repo.seguirRecurso(yo, recursoDeParte, { desde, parte: await readBody(req, MAX_PARTE_BYTES) }));
    }

    const recursoId = pathname.match(RECURSO_PATH)?.[1];
    if (recursoId && method === 'GET') {
      const recurso = await repo.leerRecurso(yo, recursoId);
      if (!recurso) return json(res, 404, { error: 'not_found' });
      // Como los archivos de un pendiente.
      return enviarGuardado(req, res, recurso);
    }
    if (recursoId && method === 'PATCH') {
      const input = await readJson(req);
      return enviar(200, 'recurso', repo.renombrarRecurso(yo, recursoId, nombreValido(input.nombre, MAX_NOMBRE_ARCHIVO, 'nombre_archivo_invalido')));
    }
    if (recursoId && method === 'DELETE') return listo(await repo.borrarRecurso(yo, recursoId));

    return json(res, 405, { error: 'method_not_allowed' });
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    try {
      if (url.pathname === '/health' && req.method === 'GET') {
        return json(res, 200, { ok: true, service: 'timermayu-pendientes-api', configured: Boolean(authPassword) });
      }
      if (url.pathname === MCP_PATH) return await atenderMcp(req, res);
      // Un enlace de subida (preparar_subida del MCP): el enlace mismo es el permiso, de un solo uso.
      const subida = url.pathname.match(SUBIDA_PATH)?.[1];
      if (subida) {
        if (!['PUT', 'POST'].includes(req.method)) return json(res, 405, { error: 'method_not_allowed' });
        if (!subidas.existe(subida)) {
          return json(res, 404, { error: 'subida_no_encontrada', detalle: 'El enlace venció o ya se usó: pide otro con preparar_subida.' });
        }
        const { status, cuerpo } = await subidas.recibir(subida, {
          tamano: req.headers['x-tamano'] === undefined ? undefined : Number(req.headers['x-tamano']),
          desde: Number(req.headers['x-desde'] ?? 0),
          parte: await readBody(req, MAX_PARTE_BYTES),
        });
        return json(res, status, cuerpo);
      }
      if (await oauth.atender(req, res, url)) return;

      const known = RUTAS_FIJAS.includes(url.pathname) || RUTAS_CON_ID.some((ruta) => ruta.test(url.pathname));
      if (!known) return json(res, 404, { error: 'not_found' });

      // Un archivo pedido con su enlace firmado (el reproductor de videos) no lleva contraseña.
      const archivoFirmado = req.method === 'GET' && url.searchParams.has('t') ? url.pathname.match(ARCHIVO_PATH)?.[1] : undefined;
      if (archivoFirmado) {
        const firmante = firmanteDe(archivoFirmado, url.searchParams.get('t'));
        const archivo = firmante !== undefined && await repo.leerArchivo(firmante, archivoFirmado);
        if (!archivo) return json(res, 404, { error: 'not_found' });
        return enviarGuardado(req, res, { ...archivo, descargar: url.searchParams.has('descargar') });
      }
      // Lo mismo con un video del buzón.
      const delBuzonFirmado = req.method === 'GET' && url.searchParams.has('t') ? url.pathname.match(ARCHIVO_DEL_BUZON_PATH)?.[1] : undefined;
      if (delBuzonFirmado) {
        const firmante = firmanteDe(delBuzonFirmado, url.searchParams.get('t'));
        const archivo = firmante && await repo.leerArchivoDelBuzon(firmante, delBuzonFirmado);
        if (!archivo) return json(res, 404, { error: 'not_found' });
        return enviarGuardado(req, res, { ...archivo, descargar: url.searchParams.has('descargar') });
      }

      // No se manda WWW-Authenticate para que el navegador no muestre su ventana nativa:
      // la página tiene su propio formulario de acceso.
      const usuario = await autenticar(req);
      if (!usuario) return json(res, 401, { error: 'authentication_required' });
      const yo = usuario.perfil_id;
      // En nombre de otra persona solo se puede lo permitido, y solo en pendientes que el agente también ve.
      if (usuario.via) {
        const regla = PERMITIDO_AL_DELEGADO.find(({ metodo, ruta }) => metodo === req.method && ruta.test(url.pathname));
        if (!regla) throw httpError(403, 'no_en_nombre_de_otro');
        if (!usuario.permisos[regla.permiso]) throw httpError(403, 'sin_permiso_de_la_persona');
        const pendienteId = url.pathname.match(regla.ruta)?.[1];
        if (pendienteId && !repo.puedeVer(usuario.via.id, pendienteId)) return json(res, 404, { error: 'not_found' });
      }
      const cambio = cambioDe(url.pathname, req.method);
      if (cambio) {
        const cliente = String(req.headers['x-cliente'] ?? '').slice(0, 64);
        res.on('finish', () => res.statusCode < 400 && [cambio].flat().forEach((uno) => avisarCambio(uno, cliente)));
      }
      const enviar = (status, clave, valor) => (valor ? json(res, status, { [clave]: valor }) : json(res, 404, { error: 'not_found' }));
      const listo = (hecho) => (hecho ? json(res, 200, { ok: true }) : json(res, 404, { error: 'not_found' }));
      // Si cambiaron las personas, las organizaciones o las áreas, los grupos del buzón se ponen al día (y lo ven todos, también quien lo hizo).
      const conGrupos = (valor) => {
        if (valor && repo.sincronizarGrupos()) avisarCambio({ tipo: 'buzon' });
        return valor;
      };

      if (url.pathname === YO_PATH && req.method === 'GET') {
        // avisos_por_correo: null si no se mandan (están apagados en el servidor, o es la cuenta del equipo).
        const avisosPorCorreo = correo && yo ? { activo: repo.avisosPorCorreo(yo), correo: repo.correoDe(yo) } : null;
        return json(res, 200, { usuario: { ...usuario, notas: puedeNotas(usuario), apariencia: repo.apariencia(yo), avisos_por_correo: avisosPorCorreo } });
      }
      if (url.pathname === AVISOS_POR_CORREO_PATH && req.method === 'PUT') {
        if (!correo || !yo) return json(res, 404, { error: 'not_found' });
        const { activo } = await readJson(req);
        if (typeof activo !== 'boolean') throw httpError(422, 'activo_invalido');
        return json(res, 200, { activo: repo.guardarAvisosPorCorreo(yo, activo) });
      }
      // Quien entró con su perfil avisa si está en línea (cada minuto) o si se va. La cuenta del equipo no es una persona.
      if (url.pathname === PRESENCIA_PATH && req.method === 'POST') {
        if (!yo) throw httpError(403, 'presencia_con_perfil');
        const { activo } = await readJson(req);
        if (typeof activo !== 'boolean') throw httpError(422, 'activo_invalido');
        marcarPresencia(yo, String(req.headers['x-cliente'] ?? '').slice(0, 64), activo);
        return json(res, 200, { ok: true });
      }
      // Dónde anda y por dónde va su mouse (cada vez que se mueve, como mucho unas 12 veces por segundo).
      if (url.pathname === SEGUIMIENTO_PATH && req.method === 'POST') {
        if (!yo) throw httpError(403, 'seguimiento_con_perfil');
        ponerSeguimiento(yo, String(req.headers['x-cliente'] ?? '').slice(0, 64), parseSeguimiento(await readJson(req)));
        return json(res, 200, { ok: true });
      }
      // Quién está en línea y cuándo estuvo cada uno por última vez.
      if (url.pathname === EQUIPO_PATH && req.method === 'GET') {
        const ahora = Date.now();
        return json(res, 200, { equipo: repo.vistos().map(({ id, visto_en }) => ({ perfil_id: id, en_linea: enLinea(id, ahora), visto_en })) });
      }
      if (url.pathname === APARIENCIA_PATH && req.method === 'PUT') {
        return json(res, 200, { apariencia: repo.guardarApariencia(yo, parseApariencia(await readJson(req))) });
      }

      if (url.pathname === NOTAS_PATH || url.pathname.startsWith(`${NOTAS_PATH}/`)) {
        if (!puedeNotas(usuario)) return json(res, 404, { error: 'not_found' });
        return await rutasDeNotas(req, res, url, yo);
      }

      if (url.pathname === EVENTOS_PATH && req.method === 'GET') {
        if (conexiones.size >= MAX_CONEXIONES) throw httpError(503, 'demasiadas_conexiones');
        res.writeHead(200, {
          'Content-Type': 'text/event-stream; charset=utf-8',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
          // Que nginx lo pase tal cual llega, sin juntarlo en su búfer.
          'X-Accel-Buffering': 'no',
        });
        res.write('event: conectado\ndata: {"tipo":"conectado"}\n\n');
        const conexion = { res, yo, cliente: (url.searchParams.get('cliente') ?? '').slice(0, 64) };
        // Quien recién se conecta (o se reconecta) recibe dónde anda cada uno ahora.
        for (const [perfilId, seguimiento] of seguimientos) if (perfilId !== yo) escribirSeguimiento(conexion, perfilId, seguimiento);
        conexiones.add(conexion);
        res.on('close', () => conexiones.delete(conexion));
        return;
      }

      if (url.pathname === API_PATH && req.method === 'GET') return json(res, 200, { pendientes: repo.listarPendientes(yo) });
      if (url.pathname === API_PATH && req.method === 'POST') {
        const changes = parsePendiente(await readJson(req));
        const creado = repo.crearPendiente(usuario, changes);
        // Sin "tipo" en el pedido (null es "sin tipo" a propósito), la IA lo elige si está configurada.
        const eligiendoTipo = !('tipo' in changes) && repo.tipoAutomatico() && repo.usaTipos(creado.area_id);
        if (eligiendoTipo) elegirTipo(creado.id);
        // Con perfil (la cuenta del equipo no recibe avisos), la IA lo mirará en un rato por si conviene abordarlo de otra forma.
        if (usuario.perfil_id && creado.estado !== 'hecho' && repo.recomendacionesAutomaticas()) programarRecomendacion(creado.id, usuario);
        return json(res, 201, { pendiente: creado, eligiendo_tipo: eligiendoTipo });
      }
      if (url.pathname === ORDER_PATH && req.method === 'PUT') {
        return json(res, 200, { pendientes: repo.ordenar(usuario, parseOrden(await readJson(req))) });
      }

      if (url.pathname === IA_PATH && req.method === 'GET') return json(res, 200, { ia: iaPublica(repo.ajustesIA()) });
      if (url.pathname === IA_PATH && req.method === 'PUT') {
        return json(res, 200, { ia: iaPublica(repo.guardarAjustesIA(parseAjustesIA(await readJson(req)))) });
      }
      if (url.pathname === IA_MODELOS_PATH && req.method === 'POST') {
        const pedido = parsePedidoModelos(await readJson(req));
        const { proveedor } = pedido;
        // OpenRouter lista sus modelos sin clave.
        const clave = pedido.clave ?? repo.ajustesIA().claves[proveedor];
        if (!clave && proveedor !== 'openrouter') throw httpError(422, 'ia_sin_clave');
        return json(res, 200, { modelos: await listarModelos({ proveedor, clave, base: basesIA[proveedor] }) });
      }
      if (url.pathname === IA_REDACTAR_PATH && req.method === 'POST') {
        const pedido = parseRedaccion(await readJson(req));
        if (pedido.donde !== 'nota') return enviar(200, 'redaccion', await repo.redactar(yo, pedido, basesIA));
        return enviar(200, 'redaccion', puedeNotas(usuario) ? await repo.redactarEnNota(yo, pedido, basesIA) : null);
      }
      if (url.pathname === IA_SUGERIR_PATH && req.method === 'POST') {
        const pedido = parseSugerencia(await readJson(req, MAX_BODY_IA_BYTES));
        const sugerir = async () => ({ sugerencias: await repo.sugerirPendientes(yo, pedido, basesIA) });
        // Sin ?trabajo, como antes (una pestaña abierta desde antes de este cambio).
        if (!url.searchParams.has('trabajo')) return json(res, 200, await sugerir());
        return json(res, 202, { trabajo: empezarTrabajo(yo, sugerir) });
      }
      const trabajoId = url.pathname.match(IA_TRABAJO_PATH)?.[1];
      if (trabajoId && req.method === 'GET') {
        const trabajo = trabajosIA.get(trabajoId);
        if (!trabajo || trabajo.yo !== yo) return json(res, 404, { error: 'not_found' });
        if (!trabajo.respuesta) return json(res, 200, { estado: 'pensando' });
        trabajosIA.delete(trabajoId);
        return json(res, trabajo.respuesta.status, trabajo.respuesta.cuerpo);
      }

      if (url.pathname === ETIQUETAS_PATH && req.method === 'GET') return json(res, 200, { etiquetas: repo.listarEtiquetas() });
      if (url.pathname === ETIQUETAS_PATH && req.method === 'POST') {
        return json(res, 201, { etiqueta: repo.crearEtiqueta(parseEtiqueta(await readJson(req))) });
      }
      const etiquetaId = url.pathname.match(ETIQUETA_PATH)?.[1];
      if (etiquetaId && req.method === 'PATCH') {
        return enviar(200, 'etiqueta', repo.actualizarEtiqueta(etiquetaId, parseEtiqueta(await readJson(req), { partial: true })));
      }
      if (etiquetaId && req.method === 'DELETE') return listo(repo.borrarEtiqueta(etiquetaId));

      if (url.pathname === AREAS_PATH && req.method === 'GET') return json(res, 200, { areas: repo.listarAreas(), plantillas: repo.plantillasDeTipos() });
      if (url.pathname === AREAS_PATH && req.method === 'POST') return json(res, 201, { area: conGrupos(repo.crearArea(parseArea(await readJson(req)))) });
      const areaId = url.pathname.match(AREA_PATH)?.[1];
      if (areaId && req.method === 'PATCH') return enviar(200, 'area', conGrupos(repo.actualizarArea(areaId, parseArea(await readJson(req), { partial: true }))));
      if (areaId && req.method === 'DELETE') return listo(conGrupos(repo.borrarArea(areaId)));
      const areaDeTipos = url.pathname.match(TIPOS_DE_AREA_PATH)?.[1];
      if (areaDeTipos && req.method === 'POST') return enviar(201, 'area', repo.crearTipoDeArea(areaDeTipos, parseTipoDeArea(await readJson(req))));
      const [, areaDelTipo, tipoId] = url.pathname.match(TIPO_DE_AREA_PATH) ?? [];
      if (tipoId && req.method === 'PATCH') {
        return enviar(200, 'area', repo.actualizarTipoDeArea(areaDelTipo, tipoId, parseTipoDeArea(await readJson(req), { partial: true })));
      }
      if (tipoId && req.method === 'DELETE') return enviar(200, 'area', repo.borrarTipoDeArea(areaDelTipo, tipoId));

      if (url.pathname === ANUNCIOS_PATH && req.method === 'GET') return json(res, 200, { anuncios: repo.listarAnuncios(yo) });
      if (url.pathname === ANUNCIOS_PATH && req.method === 'POST') {
        return json(res, 201, { anuncio: repo.crearAnuncio(usuario, parseAnuncio(await readJson(req))) });
      }
      if (url.pathname === ANUNCIOS_LEIDOS_PATH && req.method === 'POST') {
        repo.marcarAnunciosLeidos(yo, parseAnunciosLeidos(await readJson(req)));
        return listo(true);
      }
      const anuncioId = url.pathname.match(ANUNCIO_PATH)?.[1];
      if (anuncioId && req.method === 'PATCH') {
        return enviar(200, 'anuncio', repo.actualizarAnuncio(usuario, anuncioId, parseAnuncio(await readJson(req), { partial: true })));
      }
      if (anuncioId && req.method === 'DELETE') return listo(repo.borrarAnuncio(usuario, anuncioId));

      // Buzón: cada cambio en una conversación se les avisa solo a sus miembros (los de antes y los de después: quien se
      // sale o a quien agregan también se entera).
      const avisarBuzon = (conversacionId, antes = []) => {
        const cliente = String(req.headers['x-cliente'] ?? '').slice(0, 64);
        res.on('finish', () => {
          if (res.statusCode >= 400 || !conversacionId) return;
          avisarCambio({ tipo: 'buzon', conversacion_id: conversacionId }, cliente, [...new Set([...antes, ...repo.miembrosDeConversacion(conversacionId)])]);
        });
      };
      if (url.pathname === BUZON_PATH && req.method === 'GET') return json(res, 200, { conversaciones: repo.listarConversaciones(yo) });
      if (url.pathname === BUZON_PATH && req.method === 'POST') {
        const creada = repo.crearConversacion(usuario, parseConversacion(await readJson(req)));
        avisarBuzon(creada.id);
        if (creada.ultimo?.mio) llamarALaIA(usuario, creada.ultimo, req.headers['x-cliente']);
        return json(res, 201, { conversacion: creada });
      }
      const conversacionId = url.pathname.match(CONVERSACION_PATH)?.[1];
      if (conversacionId && req.method === 'GET') {
        const antes = url.searchParams.get('antes');
        if (antes !== null && Number.isNaN(Date.parse(antes))) throw httpError(422, 'antes_invalido');
        const leida = repo.leerConversacion(yo, conversacionId, { antes });
        // ia: si está contestando aquí, y qué está haciendo.
        const charla = charlas.get(conversacionId);
        return leida ? json(res, 200, { ...leida, ia: charla ? { paso: charla.paso } : null }) : json(res, 404, { error: 'not_found' });
      }
      if (conversacionId && req.method === 'PATCH') {
        const antes = repo.miembrosDeConversacion(conversacionId);
        const resultado = repo.actualizarConversacion(usuario, conversacionId, parseCambiosConversacion(await readJson(req)));
        if (!resultado) return json(res, 404, { error: 'not_found' });
        avisarBuzon(conversacionId, antes);
        return json(res, 200, resultado.salio ? { ok: true } : { conversacion: resultado });
      }
      const conversacionDeMensajes = url.pathname.match(MENSAJES_PATH)?.[1];
      if (conversacionDeMensajes && req.method === 'POST') {
        const mensaje = repo.enviarMensaje(usuario, conversacionDeMensajes, parseMensaje(await readJson(req)));
        if (mensaje) avisarBuzon(conversacionDeMensajes);
        llamarALaIA(usuario, mensaje, req.headers['x-cliente']);
        return enviar(201, 'mensaje', mensaje);
      }
      const conversacionLeida = url.pathname.match(LEIDA_PATH)?.[1];
      if (conversacionLeida && req.method === 'POST') {
        const hecho = repo.marcarConversacionLeida(yo, conversacionLeida);
        if (hecho) avisarBuzon(conversacionLeida);
        return listo(hecho);
      }
      const sugerenciaAPendiente = url.pathname.match(PENDIENTE_DE_SUGERENCIA_PATH)?.[1];
      if (sugerenciaAPendiente && req.method === 'POST') {
        const input = await readJson(req);
        const datos = {
          ...('texto' in input && input.texto !== null && { texto: nombreValido(input.texto, MAX_TEXTO, 'texto_invalido') }),
          ...('perfil_id' in input && { perfil_id: idOpcional(input, 'perfil_id', 'perfil_invalido') }),
          ...('proyecto_id' in input && { proyecto_id: idOpcional(input, 'proyecto_id', 'proyecto_invalido') }),
        };
        const resultado = repo.pendienteDeSugerencia(usuario, sugerenciaAPendiente, datos);
        if (!resultado) return json(res, 404, { error: 'not_found' });
        avisarBuzon(sugerenciaAPendiente);
        const cliente = String(req.headers['x-cliente'] ?? '').slice(0, 64);
        res.on('finish', () => res.statusCode < 400 && avisarCambio({ tipo: 'pendientes' }, cliente));
        return json(res, 201, resultado);
      }
      // Adjuntos del buzón: se suben antes de enviar el mensaje (los grandes, por partes).
      const conversacionDeArchivo = url.pathname.match(ARCHIVOS_DEL_BUZON_PATH)?.[1];
      if (conversacionDeArchivo && req.method === 'POST') {
        const nombre = nombreDeArchivo(req.headers['x-nombre-archivo']);
        if (req.headers['x-tamano'] !== undefined) {
          const tamano = Number(req.headers['x-tamano']);
          if (!Number.isInteger(tamano) || tamano < 1) throw httpError(422, 'parte_invalida');
          if (tamano > MAX_ARCHIVO_GRANDE_BYTES) throw httpError(413, 'archivo_muy_grande');
          const parte = await readBody(req, MAX_PARTE_BYTES);
          return enviar(201, 'archivo', await repo.subirAlBuzon(usuario, conversacionDeArchivo, { nombre, tamano, parte }));
        }
        const contenido = await readBody(req, MAX_ARCHIVO_BYTES);
        return enviar(201, 'archivo', await repo.subirAlBuzon(usuario, conversacionDeArchivo, { nombre, contenido }));
      }
      const archivoConPartes = url.pathname.match(PARTES_DEL_BUZON_PATH)?.[1];
      if (archivoConPartes && req.method === 'POST') {
        const desde = Number(url.searchParams.get('desde'));
        if (!Number.isInteger(desde) || desde < 0) throw httpError(422, 'parte_invalida');
        return enviar(200, 'archivo', await repo.seguirSubidaAlBuzon(usuario, archivoConPartes, { desde, parte: await readBody(req, MAX_PARTE_BYTES) }));
      }
      const archivoDelBuzon = url.pathname.match(ARCHIVO_DEL_BUZON_PATH)?.[1];
      if (archivoDelBuzon && req.method === 'GET') {
        const archivo = await repo.leerArchivoDelBuzon(yo, archivoDelBuzon);
        if (!archivo) return json(res, 404, { error: 'not_found' });
        return enviarGuardado(req, res, { ...archivo, descargar: url.searchParams.has('descargar') });
      }
      if (archivoDelBuzon && req.method === 'DELETE') return listo(await repo.quitarDelBuzon(usuario, archivoDelBuzon));
      const enlaceDelBuzon = url.pathname.match(ENLACE_DEL_BUZON_PATH)?.[1];
      if (enlaceDelBuzon && req.method === 'GET') {
        if (!(await repo.leerArchivoDelBuzon(yo, enlaceDelBuzon))) return json(res, 404, { error: 'not_found' });
        const dato = Buffer.from(`${yo ?? ''}.${Date.now() + VIDA_ENLACE_MS}`).toString('base64url');
        return json(res, 200, { url: `${BUZON_PATH}/archivos/${enlaceDelBuzon}?t=${dato}.${firmar(enlaceDelBuzon, dato)}` });
      }
      const mensajeId = url.pathname.match(MENSAJE_PATH)?.[1];
      if (mensajeId && req.method === 'DELETE') {
        const deConversacion = await repo.borrarMensaje(usuario, mensajeId);
        if (deConversacion) avisarBuzon(deConversacion);
        return listo(Boolean(deConversacion));
      }
      const mensajeConReaccion = url.pathname.match(REACCION_PATH)?.[1];
      if (mensajeConReaccion && req.method === 'PUT') {
        const mensaje = repo.reaccionar(usuario, mensajeConReaccion, parseReaccion(await readJson(req)));
        if (mensaje) avisarBuzon(mensaje.conversacion_id);
        return enviar(200, 'mensaje', mensaje);
      }

      if (url.pathname === CHECKLISTS_PATH && req.method === 'GET') return json(res, 200, { checklists: repo.listarChecklists(yo) });
      if (url.pathname === CHECKLISTS_PATH && req.method === 'POST') {
        const creado = repo.crearChecklist(usuario, parseChecklist(await readJson(req)));
        revisarChecklists();
        return json(res, 201, { checklist: repo.listarChecklists(yo).find((lista) => lista.id === creado.id) });
      }
      const checklistId = url.pathname.match(CHECKLIST_PATH)?.[1];
      if (checklistId && req.method === 'PATCH') {
        const cambios = parseChecklist(await readJson(req), { partial: true });
        const cambiado = repo.actualizarChecklist(usuario, checklistId, cambios);
        if (cambiado) revisarChecklists();
        if (cambiado && 'hora' in cambios && repo.horaDeHoy(checklistId, { ...diaEnZona(Date.now(), zonaEquipo), zona: zonaEquipo })) {
          avisarCambio({ tipo: 'pendientes' });
        }
        return enviar(200, 'checklist', cambiado && repo.listarChecklists(yo).find((lista) => lista.id === checklistId));
      }
      if (checklistId && req.method === 'DELETE') return listo(repo.borrarChecklist(usuario, checklistId));
      const pendienteDeCasillas = url.pathname.match(CASILLAS_PATH)?.[1];
      if (pendienteDeCasillas && req.method === 'POST') {
        return enviar(201, 'pendiente', repo.agregarCasilla(usuario, pendienteDeCasillas, parseCasilla(await readJson(req))));
      }
      const casillaId = url.pathname.match(CASILLA_PATH)?.[1];
      if (casillaId && req.method === 'PATCH') {
        return enviar(200, 'pendiente', await repo.actualizarCasilla(usuario, casillaId, parseCasilla(await readJson(req), { partial: true })));
      }
      if (casillaId && req.method === 'DELETE') return enviar(200, 'pendiente', repo.borrarCasilla(usuario, casillaId));

      // La memoria de la IA: los cambios se avisan solo a quienes la ven.
      const avisarMemoria = (conversacion) => {
        const cliente = String(req.headers['x-cliente'] ?? '').slice(0, 64);
        const miembros = repo.miembrosDeConversacion(conversacion);
        res.on('finish', () => res.statusCode < 400 && avisarCambio({ tipo: 'memoria' }, cliente, miembros));
      };
      if (url.pathname === MEMORIA_IA_PATH && req.method === 'GET') return json(res, 200, { memoria: repo.memoriaDeIA(yo) });
      if (url.pathname === MEMORIA_IA_PATH && req.method === 'POST') {
        const nota = repo.anotarEnMemoriaDeIA(usuario, parseNotaDeIA(await readJson(req)));
        if (nota) avisarMemoria(nota.conversacion_id);
        return enviar(201, 'nota', nota);
      }
      const notaDeIA = url.pathname.match(NOTA_DE_IA_PATH)?.[1];
      if (notaDeIA && req.method === 'PATCH') {
        const nota = repo.anotarEnMemoriaDeIA(usuario, { ...parseNotaDeIA(await readJson(req)), reemplaza: notaDeIA });
        if (nota) avisarMemoria(nota.conversacion_id);
        return enviar(200, 'nota', nota);
      }
      if (notaDeIA && req.method === 'DELETE') {
        const conversacion = repo.conversacionDeNotaDeIA(notaDeIA);
        const hecho = repo.borrarDeMemoriaDeIA(usuario, notaDeIA);
        if (hecho) avisarMemoria(conversacion);
        return listo(hecho);
      }
      if (url.pathname === MEMORIA_PATH && req.method === 'GET') return json(res, 200, { memoria: repo.memoria() });
      if (url.pathname === MEMORIA_PATH && req.method === 'PUT') return json(res, 200, { memoria: repo.guardarMemoria(usuario, parseMemoria(await readJson(req))) });
      if (url.pathname === MEMORIA_PATH && req.method === 'POST') {
        return json(res, 200, { memoria: repo.agregarAMemoria(usuario, parseAgregadoAMemoria(await readJson(req))) });
      }

      if (url.pathname === BUSCAR_PATH && req.method === 'GET') {
        const organizacion = url.searchParams.get('organizacion') || null;
        if (organizacion && organizacion !== 'sin' && !/^[0-9a-f-]{36}$/i.test(organizacion)) throw httpError(422, 'organizacion_invalida');
        return json(res, 200, repo.buscarPendientes(yo, (url.searchParams.get('q') ?? '').slice(0, 200), organizacion));
      }
      if (url.pathname === ACTIVIDAD_PATH && req.method === 'GET') {
        const antes = url.searchParams.get('antes');
        if (antes !== null && !/^\d{4}-\d{2}-\d{2}T[\d:.]+Z$/.test(antes)) throw httpError(422, 'antes_invalido');
        const limite = Math.min(Math.max(Number(url.searchParams.get('limite')) || 50, 1), 100);
        return json(res, 200, { actividad: repo.listarActividad(yo, { antes, limite }) });
      }
      if (url.pathname === NOTIFICACIONES_PATH && req.method === 'GET') {
        return json(res, 200, usuario.via ? repo.listarNotificacionesPara(usuario.via.id, yo) : repo.listarNotificaciones(yo));
      }
      if (url.pathname === LEIDAS_PATH && req.method === 'POST') {
        return json(res, 200, { no_leidas: repo.marcarLeidas(yo, parseLeidas(await readJson(req))) });
      }
      const pendienteDeEvidencia = url.pathname.match(EVIDENCIA_PATH)?.[1];
      if (pendienteDeEvidencia && req.method === 'GET') return enviar(200, 'evidencia', repo.evidencia(yo, pendienteDeEvidencia));
      const pendienteDeActividad = url.pathname.match(ACTIVIDAD_ITEM_PATH)?.[1];
      if (pendienteDeActividad && req.method === 'GET') return enviar(200, 'actividad', repo.actividadDePendiente(yo, pendienteDeActividad));
      const pendienteDeComentarios = url.pathname.match(COMENTARIOS_PATH)?.[1];
      if (pendienteDeComentarios && req.method === 'GET') return enviar(200, 'comentarios', repo.listarComentarios(yo, pendienteDeComentarios));
      if (pendienteDeComentarios && req.method === 'POST') {
        const comentario = repo.crearComentario(usuario, pendienteDeComentarios, parseComentario(await readJson(req)));
        // Escribir en un pendiente en Hecho: la IA leerá el hilo para anotar las observaciones.
        if (comentario && repo.observacionesAutomaticas() && repo.porObservar(pendienteDeComentarios)) programarObservaciones(pendienteDeComentarios);
        // Un mensaje suelto en Haciendo: la IA avisará a quien deba saberlo. Uno con @ también reprograma (puede cancelar).
        if (comentario && repo.avisosAutomaticos() && repo.mensajesSueltos(pendienteDeComentarios).length) programarAvisosIA(pendienteDeComentarios);
        return enviar(201, 'comentario', comentario);
      }

      if (url.pathname === TODAS_LAS_OBSERVACIONES_PATH && req.method === 'GET') {
        const estado = url.searchParams.get('estado') ?? 'abierta';
        if (!ESTADOS_OBSERVACION.includes(estado)) throw httpError(422, 'estado_invalido');
        const limite = Math.min(Math.max(Number(url.searchParams.get('limite')) || 200, 1), 500);
        return json(res, 200, { observaciones: repo.listarTodasLasObservaciones(yo, { estado, limite }) });
      }
      const pendienteDeObservaciones = url.pathname.match(OBSERVACIONES_PATH)?.[1];
      if (pendienteDeObservaciones && req.method === 'GET') {
        const observaciones = repo.listarObservaciones(yo, pendienteDeObservaciones);
        if (!observaciones) return json(res, 404, { error: 'not_found' });
        return json(res, 200, {
          observaciones,
          lectura: lecturaDeObservaciones(pendienteDeObservaciones),
          error: erroresDeObservaciones.get(pendienteDeObservaciones) ?? null,
          automaticas: repo.observacionesAutomaticas(),
        });
      }
      // Pedirle a la IA que lea el hilo ya (aunque el equipo haya apagado la lectura automática). Contesta enseguida.
      if (pendienteDeObservaciones && req.method === 'POST') {
        const item = repo.detallePendiente(yo, pendienteDeObservaciones);
        if (!item) return json(res, 404, { error: 'not_found' });
        if (item.estado !== 'hecho') throw httpError(422, 'observaciones_solo_hechos');
        const { proveedor, claves } = repo.ajustesIA();
        if (!proveedor) throw httpError(422, 'ia_no_configurada');
        if (!claves[proveedor]) throw httpError(422, 'ia_sin_clave');
        erroresDeObservaciones.delete(pendienteDeObservaciones);
        programarObservaciones(pendienteDeObservaciones, 0);
        return json(res, 202, { lectura: lecturaDeObservaciones(pendienteDeObservaciones) });
      }
      const observacionId = url.pathname.match(OBSERVACION_PATH)?.[1];
      if (observacionId && req.method === 'PATCH') {
        return enviar(200, 'observacion', repo.decidirObservacion(usuario, observacionId, parseDecisionObservacion(await readJson(req))));
      }
      const observacionADerivar = url.pathname.match(PENDIENTE_DE_OBSERVACION_PATH)?.[1];
      if (observacionADerivar && req.method === 'POST') {
        const derivado = repo.crearDesdeObservacion(usuario, observacionADerivar, parsePendienteDeObservacion(await readJson(req)), urlTablero);
        if (!derivado) return json(res, 404, { error: 'not_found' });
        // Como al crear cualquier pendiente sin tipo: la IA lo elige.
        const eligiendoTipo = repo.tipoAutomatico() && repo.usaTipos(derivado.pendiente.area_id);
        if (eligiendoTipo) elegirTipo(derivado.pendiente.id);
        return json(res, 201, { ...derivado, eligiendo_tipo: eligiendoTipo });
      }
      const comentarioId = url.pathname.match(COMENTARIO_PATH)?.[1];
      if (comentarioId && req.method === 'DELETE') return listo(await repo.borrarComentario(usuario, comentarioId));
      const comentarioConAvisos = url.pathname.match(AVISOS_IA_PATH)?.[1];
      if (comentarioConAvisos && req.method === 'DELETE') return enviar(200, 'comentario', repo.deshacerAvisosIA(usuario, comentarioConAvisos));
      // /recomendar tarda lo que tarde la IA: se responde con un trabajo (como al sugerir) y el mensaje llega al chat al final.
      const pendienteARecomendar = url.pathname.match(RECOMENDACION_PATH)?.[1];
      if (pendienteARecomendar && req.method === 'POST') {
        if (!repo.detallePendiente(yo, pendienteARecomendar)) return json(res, 404, { error: 'not_found' });
        return json(res, 202, {
          trabajo: empezarTrabajo(yo, async () => {
            const comentario = await repo.recomendar(usuario, pendienteARecomendar, basesIA);
            if (comentario) avisarCambio({ tipo: 'comentarios', pendiente_id: pendienteARecomendar });
            return { comentario };
          }),
        });
      }
      const accionRecomendada = url.pathname.match(ACCION_RECOMENDADA_PATH);
      if (accionRecomendada && req.method === 'POST') {
        const hecho = repo.hacerAccionRecomendada(usuario, accionRecomendada[1], Number(accionRecomendada[2]), urlTablero);
        if (!hecho) return json(res, 404, { error: 'not_found' });
        if (hecho.checklist) revisarChecklists();
        const eligiendoTipo = Boolean(hecho.pendiente && !hecho.pendiente.tipo && hecho.pendiente.id !== hecho.comentario.pendiente_id
          && repo.tipoAutomatico() && repo.usaTipos(hecho.pendiente.area_id));
        if (eligiendoTipo) elegirTipo(hecho.pendiente.id);
        return json(res, 201, { ...hecho, eligiendo_tipo: eligiendoTipo });
      }

      if (url.pathname === TODOS_LOS_ARCHIVOS_PATH && req.method === 'GET') {
        return json(res, 200, { archivos: repo.buscarArchivos(yo, String(url.searchParams.get('q') ?? '').slice(0, 200)) });
      }
      const pendienteDeArchivos = url.pathname.match(ARCHIVOS_PATH)?.[1];
      const paraChat = url.searchParams.get('para') === 'chat';
      if (pendienteDeArchivos && req.method === 'GET') return enviar(200, 'archivos', repo.listarArchivos(yo, pendienteDeArchivos));
      if (pendienteDeArchivos && req.method === 'POST') {
        const nombre = nombreDeArchivo(req.headers['x-nombre-archivo']);
        // Lo grande llega por partes: la primera trae el tamaño total (X-Tamano).
        if (req.headers['x-tamano'] !== undefined) {
          const tamano = Number(req.headers['x-tamano']);
          if (!Number.isInteger(tamano) || tamano < 1) throw httpError(422, 'parte_invalida');
          if (tamano > MAX_ARCHIVO_GRANDE_BYTES) throw httpError(413, 'archivo_muy_grande');
          const parte = await readBody(req, MAX_PARTE_BYTES);
          return enviar(201, 'archivo', await repo.empezarArchivo(usuario, pendienteDeArchivos, { nombre, tamano, parte, paraChat }));
        }
        const contenido = await readBody(req, MAX_ARCHIVO_BYTES);
        return enviar(201, 'archivo', await repo.guardarArchivo(usuario, pendienteDeArchivos, { nombre, contenido, paraChat }));
      }
      const pendienteDeRepetido = url.pathname.match(ARCHIVO_REPETIDO_PATH)?.[1];
      if (pendienteDeRepetido && req.method === 'POST') {
        const sha256 = String(req.headers['x-sha256'] ?? '').toLowerCase();
        const tamano = Number(req.headers['x-tamano']);
        if (!SHA256.test(sha256) || !Number.isInteger(tamano) || tamano < 1) throw httpError(422, 'parte_invalida');
        const nombre = nombreDeArchivo(req.headers['x-nombre-archivo']);
        const repetido = await repo.archivoRepetido(usuario, pendienteDeRepetido, { nombre, tamano, sha256, paraChat });
        if (!repetido) return json(res, 404, { error: 'not_found' });
        // Que no esté es lo normal: 200, no un error.
        return json(res, repetido.archivo ? 201 : 200, repetido);
      }
      const pendienteDeReuso = url.pathname.match(REUSAR_ARCHIVO_PATH)?.[1];
      if (pendienteDeReuso && req.method === 'POST') {
        const { archivo_id: archivoDeOrigen } = await readJson(req);
        if (typeof archivoDeOrigen !== 'string' || !new RegExp(`^${UUID}$`).test(archivoDeOrigen)) throw httpError(422, 'archivo_invalido');
        return enviar(201, 'archivo', await repo.reusarArchivo(usuario, pendienteDeReuso, { archivo_id: archivoDeOrigen, paraChat }));
      }
      const archivoDeParte = url.pathname.match(PARTES_DE_ARCHIVO_PATH)?.[1];
      if (archivoDeParte && req.method === 'POST') {
        const desde = Number(url.searchParams.get('desde'));
        if (!Number.isInteger(desde) || desde < 0) throw httpError(422, 'parte_invalida');
        const archivo = await repo.seguirArchivo(usuario, archivoDeParte, { desde, parte: await readBody(req, MAX_PARTE_BYTES) });
        // Se avisa una vez, al completarse; no con cada parte.
        if (archivo?.subido === null) {
          const cliente = String(req.headers['x-cliente'] ?? '').slice(0, 64);
          res.on('finish', () => res.statusCode < 400 && avisarCambio({ tipo: 'archivos', pendiente_id: archivo.pendiente_id }, cliente));
        }
        return enviar(200, 'archivo', archivo);
      }
      const archivoDeEnlace = url.pathname.match(ENLACE_DE_ARCHIVO_PATH)?.[1];
      if (archivoDeEnlace && req.method === 'GET') {
        if (!(await repo.leerArchivo(yo, archivoDeEnlace))) return json(res, 404, { error: 'not_found' });
        return json(res, 200, { url: enlaceDeArchivo(archivoDeEnlace, yo) });
      }

      const archivoId = url.pathname.match(ARCHIVO_PATH)?.[1];
      if (archivoId && req.method === 'GET') {
        const archivo = await repo.leerArchivo(yo, archivoId);
        if (!archivo) return json(res, 404, { error: 'not_found' });
        return enviarGuardado(req, res, archivo);
      }
      if (archivoId && req.method === 'DELETE') return listo(await repo.borrarArchivo(usuario, archivoId));

      const pendienteDeTraspaso = url.pathname.match(TRASPASO_PATH)?.[1];
      if (pendienteDeTraspaso && req.method === 'POST') {
        return enviar(200, 'pendiente', repo.traspasar(usuario, pendienteDeTraspaso, parseTraspaso(await readJson(req))));
      }
      const pendienteDeAprobacion = url.pathname.match(APROBACION_PATH)?.[1];
      if (pendienteDeAprobacion && req.method === 'POST') return enviar(200, 'pendiente', repo.aprobar(usuario, pendienteDeAprobacion));
      if (pendienteDeAprobacion && req.method === 'DELETE') return enviar(200, 'pendiente', repo.desaprobar(usuario, pendienteDeAprobacion));
      const pendienteDeRevision = url.pathname.match(REVISION_PATH)?.[1];
      if (pendienteDeRevision && req.method === 'POST') {
        return enviar(200, 'pendiente', repo.pedirRevision(usuario, pendienteDeRevision, parseRevision(await readJson(req))));
      }
      const padreEnOrden = url.pathname.match(EN_ORDEN_PATH)?.[1];
      if (padreEnOrden && req.method === 'PUT') return enviar(200, 'partes', repo.ponerEnOrden(usuario, padreEnOrden, parseEnOrden(await readJson(req))));
      const pendienteRevisado = url.pathname.match(REVISADO_PATH)?.[1];
      if (pendienteRevisado && req.method === 'POST') return enviar(200, 'pendiente', repo.marcarRevisado(usuario, pendienteRevisado));
      const pendienteDeRebote = url.pathname.match(REBOTE_PATH)?.[1];
      if (pendienteDeRebote && req.method === 'POST') {
        return enviar(200, 'pendiente', repo.rebotar(usuario, pendienteDeRebote, parseRebote(await readJson(req))));
      }

      if (url.pathname === PERFILES_PATH && req.method === 'GET') return json(res, 200, { perfiles: repo.listarPerfiles() });
      // El nombre de la cuenta del equipo no puede ser un perfil: al entrar no se sabría cuál es.
      const nombreLibre = (datos) => {
        if (datos.nombre?.toLowerCase() === authUser.toLowerCase()) throw httpError(422, 'nombre_reservado');
        return datos;
      };
      if (url.pathname === PERFILES_PATH && req.method === 'POST') {
        return json(res, 201, { perfil: conGrupos(repo.crearPerfil(nombreLibre(parsePerfil(await readJson(req))))) });
      }
      const perfilId = url.pathname.match(PERFIL_PATH)?.[1];
      if (perfilId && req.method === 'PATCH') {
        return enviar(200, 'perfil', conGrupos(repo.actualizarPerfil(yo, perfilId, nombreLibre(parsePerfil(await readJson(req), { partial: true })))));
      }
      if (perfilId && req.method === 'DELETE') return listo(await repo.borrarPerfil(yo, perfilId));
      if (url.pathname === DELEGACIONES_PATH && req.method === 'GET') return json(res, 200, repo.listarDelegaciones(yo));
      const agenteId = url.pathname.match(DELEGACION_PATH)?.[1];
      if (agenteId && req.method === 'PUT') {
        const delegaciones = repo.ponerDelegacion(yo, agenteId, parseDelegacion(await readJson(req)));
        return delegaciones ? json(res, 200, delegaciones) : json(res, 404, { error: 'not_found' });
      }
      const perfilDeContrasena = url.pathname.match(CONTRASENA_PATH)?.[1];
      if (perfilDeContrasena && req.method === 'PUT') {
        return enviar(200, 'perfil', await repo.ponerContrasena(yo, perfilDeContrasena, parseContrasena(await readJson(req))));
      }

      if (url.pathname === ORGANIZACIONES_PATH && req.method === 'GET') return json(res, 200, { organizaciones: repo.listarOrganizaciones(yo) });
      if (url.pathname === ORGANIZACIONES_PATH && req.method === 'POST') {
        const organizacion = conGrupos(repo.crearOrganizacion(yo, parseOrganizacion(await readJson(req))));
        return json(res, 201, { organizacion, proyecto: repo.sinProyectoDe(organizacion.id) });
      }
      const organizacionId = url.pathname.match(ORGANIZACION_PATH)?.[1];
      if (organizacionId && req.method === 'PATCH') {
        return enviar(200, 'organizacion', conGrupos(repo.actualizarOrganizacion(yo, organizacionId, parseOrganizacion(await readJson(req), { partial: true }))));
      }
      if (organizacionId && req.method === 'DELETE') return listo(conGrupos(repo.borrarOrganizacion(yo, organizacionId)));

      if (url.pathname === PROYECTOS_PATH && req.method === 'GET') return json(res, 200, { proyectos: repo.listarProyectos(yo) });
      if (url.pathname === PROYECTOS_PATH && req.method === 'POST') {
        return json(res, 201, { proyecto: repo.crearProyecto(yo, parseProyecto(await readJson(req))) });
      }
      const proyectoId = url.pathname.match(PROYECTO_PATH)?.[1];
      if (proyectoId && req.method === 'PATCH') {
        return enviar(200, 'proyecto', repo.actualizarProyecto(yo, proyectoId, parseProyecto(await readJson(req), { partial: true })));
      }
      if (proyectoId && req.method === 'DELETE') return listo(repo.borrarProyecto(yo, proyectoId));

      if (url.pathname === TRAER_IMAGEN_PATH && req.method === 'POST') {
        const { url: direccion } = await readJson(req);
        if (typeof direccion !== 'string' || direccion.length > 8192) throw httpError(422, 'imagen_externa_invalida');
        const imagen = await traerImagenExterna(direccion, { redesInternas: imagenesDeRedesInternas });
        res.writeHead(200, {
          'Content-Type': imagen.tipo,
          'Content-Length': imagen.contenido.length,
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        });
        return res.end(imagen.contenido);
      }

      const pendienteDeImagen = url.pathname.match(SUBIR_IMAGEN_PATH)?.[1];
      if (pendienteDeImagen && req.method === 'POST') {
        return enviar(201, 'imagen', await repo.guardarImagen(yo, pendienteDeImagen, await readBody(req, MAX_IMAGEN_BYTES)));
      }

      const imagenId = url.pathname.match(IMAGEN_PATH)?.[1];
      if (imagenId && req.method === 'GET') {
        const imagen = await repo.leerImagen(yo, imagenId);
        if (!imagen) return json(res, 404, { error: 'not_found' });
        res.writeHead(200, {
          'Content-Type': imagen.tipo,
          'Content-Length': imagen.contenido.length,
          // Cada id es un archivo distinto que nunca cambia.
          'Cache-Control': 'private, max-age=31536000, immutable',
          'Content-Disposition': 'inline',
          'X-Content-Type-Options': 'nosniff',
        });
        return res.end(imagen.contenido);
      }

      const id = url.pathname.match(ITEM_PATH)?.[1];
      if (id && req.method === 'GET') {
        // Abrirlo es verlo: lo rebotado (para su responsable) y lo que le pidieron revisar dejan de estar sin leer. Se avisa
        // a todos, también a sus otras pestañas y a la que lo abrió, para que su bandeja y la tarjeta se pongan al día.
        if (repo.verPendiente(yo, id)) avisarCambio({ tipo: 'pendientes', pendiente_id: id });
        return enviar(200, 'pendiente', repo.detallePendiente(yo, id));
      }
      if (id && req.method === 'PATCH') {
        const cambios = parsePendiente(await readJson(req), { partial: true });
        // Pasarlo a Hecho puede pedirles la revisión a sus revisores, que deja un mensaje en su chat.
        if (cambios.estado === 'hecho') {
          const cliente = String(req.headers['x-cliente'] ?? '').slice(0, 64);
          res.on('finish', () => res.statusCode < 400 && avisarCambio({ tipo: 'comentarios', pendiente_id: id }, cliente));
        }
        return enviar(200, 'pendiente', await repo.actualizarPendiente(usuario, id, cambios));
      }
      if (id && req.method === 'DELETE') return listo(await repo.borrarPendiente(usuario, id));

      return json(res, 405, { error: 'method_not_allowed' });
    } catch (error) {
      const { status, cuerpo } = comoError(error);
      return json(res, status, cuerpo);
    }
  });
  // Las conexiones de los cambios en tiempo real no terminan solas: se cierran para que close() no espere por ellas.
  const cerrar = server.close.bind(server);
  server.close = (callback) => {
    clearInterval(latido);
    clearInterval(revisarCorreos);
    clearInterval(caducar);
    clearInterval(vueltaDeChecklists);
    clearInterval(vueltaConHora);
    porAvisar.forEach((temporizador) => clearTimeout(temporizador));
    for (const conexion of conexiones) conexion.res.end();
    return cerrar(callback);
  };
  server.on('close', () => db.close());
  // Para las pruebas: la vuelta de los correos, como si fuera `ahora`.
  server.mandarAvisosPorCorreo = mandarAvisosPorCorreo;
  // Y la de los checklists diarios, que también corre al arrancar.
  server.revisarChecklists = revisarChecklists;
  server.avisarConHora = avisarConHora;
  try {
    revisarChecklists();
  } catch (error) {
    console.error(error);
  }
  return server;
}

const isMain = process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1]);
if (isMain && process.argv[2] === 'quitar-contrasena') {
  // Para quien olvidó su contraseña:  node src/server.mjs quitar-contrasena Diego
  // Después la vuelve a poner desde Perfiles (entrando con la cuenta del equipo).
  const db = openDb(process.env.DATA_DIR || '/data');
  const { changes } = db.prepare('UPDATE perfiles SET password_hash = NULL WHERE nombre = ?').run(process.argv[3] ?? '');
  // Si es un agente, quien le ponga la nueva no hereda el permiso de actuar por otros: cada persona lo da de nuevo.
  db.prepare('DELETE FROM delegaciones WHERE agente_id IN (SELECT id FROM perfiles WHERE nombre = ?)').run(process.argv[3] ?? '');
  console.log(changes ? `Se quitó la contraseña de ${process.argv[3]}.` : `No hay un perfil llamado "${process.argv[3] ?? ''}".`);
  db.close();
} else if (isMain && process.argv[2] === 'probar-correo') {
  // Manda un correo de ejemplo para probar el SMTP:  node src/server.mjs probar-correo alguien@ejemplo.com
  const correo = crearCorreo();
  if (!correo) {
    console.error('Falta configurar SMTP_HOST y MAIL_FROM.');
    process.exitCode = 1;
  } else {
    const ahora = Date.now();
    const donde = { organizacion: 'Mayugo', proyecto: 'Pendientes' };
    const ejemplo = (tipo, datos, minutos) => ({
      pendiente_id: null, texto_pendiente: 'Correo de prueba', perfil_id: null, autor: 'Pendientes', tipo, datos,
      creado_en: new Date(ahora - minutos * 60_000).toISOString(), ...donde,
    });
    const avisos = [ejemplo('asignado', { a: 'ti', a_id: 'prueba' }, 90), ejemplo('comentario', { menciones: ['prueba'], extracto: 'Si te llegó, el correo funciona.' }, 70)];
    const rebotados = [{ id: null, texto: 'Correo de prueba', por: 'Pendientes', nota: 'Así se ve un pendiente rebotado que todavía no abres.',
      rebotado_en: new Date(ahora - 26 * 60 * 60_000).toISOString(), ...donde }];
    const porRevisar = [{ id: null, texto: 'Correo de prueba', por: 'Pendientes', pedido_en: new Date(ahora - 3 * 60 * 60_000).toISOString(), ...donde }];
    const mensajes = [{ id: 'prueba', nombre: 'Pendientes', sin_leer: 2, autor: 'Pendientes', extracto: 'Así se ve un mensaje del buzón que no leíste.',
      creado_en: new Date(ahora - 2 * 60 * 60_000).toISOString() }];
    const perfil = { id: 'prueba', nombre: 'prueba' };
    correo.enviar({ to: process.argv[3], ...armarResumen({ perfil, avisos, rebotados, porRevisar, mensajes, urlTablero: process.env.URL_TABLERO ?? URL_TABLERO, ahora }) })
      .then((info) => console.log(`Enviado (${info.messageId}).`), (error) => {
        console.error(`No se pudo mandar: ${error.message}`);
        process.exitCode = 1;
      });
  }
} else if (isMain) {
  const port = Number(process.env.PORT || 3000);
  const dataDir = process.env.DATA_DIR || '/data';
  if (!process.env.AUTH_PASSWORD) console.warn('AUTH_PASSWORD vacío: la cuenta del equipo queda deshabilitada.');
  createApp({ dataDir }).listen(port, '0.0.0.0', () => console.log(`Pendientes API listening on :${port}`));
}
