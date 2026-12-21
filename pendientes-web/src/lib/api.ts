import type { Apariencia } from "@/lib/apariencia"

export type Estado = "pendiente" | "haciendo" | "hecho"

// El tipo de un pendiente: la clave de uno de los tipos de su área ("fix", "post"…).
export type TipoTrabajo = string

// Un pedido de revisión abierto: a quién se le pidió, quién y cuándo, y cuándo lo abrió (null: «sin leer»). Se cierra
// cuando lo aprueba o lo rebota, si sale de Hecho o si queda a su cargo.
export type Revision = { revisor_id: string; pedido_por: string | null; pedido_en: string; abierto_en: string | null }

export type Pendiente = {
  id: string
  // Número corto y único (#1, #2…) para nombrarlo; no se reusa aunque se borre.
  numero: number
  texto: string
  proyecto_id: string | null
  // El área (Desarrollo, RRHH, Marketing…) de la que es; null: sin área.
  area_id: string | null
  estado: Estado
  // feat, fix… como en los commits convencionales; null si no se eligió.
  tipo: TipoTrabajo | null
  perfil_id: string | null
  // Null si lo creó la cuenta del equipo o es de antes de que se anotara.
  creado_por: string | null
  resumen: string | null
  num_imagenes: number
  // Archivos adjuntos al pendiente y a los mensajes de su chat; num_videos, cuántos de esos son videos.
  num_archivos: number
  num_videos: number
  num_comentarios: number
  // Ids de sus etiquetas.
  etiquetas: string[]
  // Perfiles que aprobaron su funcionalidad, del primero al último. Solo en Hecho: al salir de ahí se pierden.
  aprobaciones: string[]
  // Pedidos de revisión abiertos, del más viejo al más nuevo.
  revisiones: Revision[]
  // Perfiles a los que se les pide revisarlo cada vez que llega a Hecho.
  revisores: string[]
  creado_en: string
  actualizado_en: string
  // Cuándo pasó a Hecho; null si no está hecho. El tablero solo muestra los hechos de la última semana.
  hecho_en: string | null
  // Si alguien lo revisó en Hecho y no lo aprobó: cuándo, quién y qué falta. Vuelve a Haciendo marcado hasta que regrese
  // a Hecho. rebote_visto_en: cuándo lo abrió su responsable (hasta entonces se le recuerda por correo).
  rebotado_en: string | null
  rebotado_por: string | null
  rebote_nota: string | null
  rebote_visto_en: string | null
  // Observaciones abiertas (lo que se pidió en su chat después de Hecho y nadie atendió) y cuándo cambió la última.
  num_observaciones: number
  observaciones_en: string | null
  // Su checklist: las casillas, con quién marcó cada una y cuándo (vacío si no tiene).
  casillas: Casilla[]
  // Si lo creó un checklist diario: cuál, de qué día es (AAAA-MM-DD) y, si terminó el día con casillas sin marcar, cuándo
  // quedó incumplido.
  checklist_id: string | null
  fecha: string | null
  incumplido_en: string | null
  // Urgente: desde cuándo y quién lo marcó (null: no es urgente). Le suena a su responsable cada hora, en horario, hasta
  // que pase a Hecho; urgente_avisado_en, la última vez.
  urgente_en: string | null
  urgente_por: string | null
  urgente_avisado_en: string | null
  // Recordatorio: cuándo le suena a su responsable (una vez) y, si ya sonó, cuándo.
  recordar_en: string | null
  recordado_en: string | null
  // Partes: de qué pendiente es parte (un solo nivel) y, si es padre, cuántas partes tiene y cuántas están hechas.
  padre_id: string | null
  padre_numero: number | null
  partes_total: number
  partes_hechas: number
  // Su lugar entre las partes de su padre (null: sin acomodar, va al final).
  orden_parte: number | null
  // Para qué día es (AAAA-MM-DD, en la hora del equipo); pasado ese día sin estar hecho, está vencido.
  fecha_limite: string | null
  // A cuáles espera: mientras falte alguno está «en espera» (solo avisa: se puede empezar igual).
  espera_a: Espera[]
}

// numero: null si es de una organización que no ve todo el equipo.
export type Espera = { id: string; numero: number | null; hecha: boolean }

export type Casilla = { id: string; texto: string; hecho_en: string | null; hecho_por: string | null }

// Un checklist diario: los días que le toca (1 = lunes … 7 = domingo) crea un pendiente con sus casillas para su
// responsable. historial: cómo le fue en sus últimos días, del más nuevo al más viejo.
export type Checklist = {
  id: string
  titulo: string
  casillas: string[]
  perfil_id: string | null
  area_id: string | null
  proyecto_id: string | null
  revisores: string[]
  dias: number[]
  // HH:MM (hora de Lima) a la que suena cada día a su responsable; null: no suena.
  hora: string | null
  activo: boolean
  creado_por: string | null
  creado_en: string
  actualizado_en: string
  historial: {
    pendiente_id: string
    numero: number
    fecha: string
    estado: Estado
    incumplido_en: string | null
    total: number
    hechas: number
  }[]
}

export type CambiosChecklist = Partial<
  Pick<Checklist, "titulo" | "casillas" | "perfil_id" | "area_id" | "proyecto_id" | "revisores" | "dias" | "hora" | "activo">
>

// Solo el detalle trae la descripción: el documento del editor en JSON.
export type PendienteDetalle = Pendiente & { descripcion: string | null }

export type CambiosPendiente = Partial<
  Pick<Pendiente, "texto" | "proyecto_id" | "area_id" | "estado" | "tipo" | "perfil_id" | "etiquetas" | "revisores" | "recordar_en" | "padre_id" | "fecha_limite"> & {
    // Ids de los pendientes que espera.
    espera_a: string[]
    descripcion: string | null
    urgente: boolean
  }
>

// Etiquetas de todo el equipo: el sprint, por ejemplo.
export type Etiqueta = { id: string; nombre: string; color: string; creado_en: string }

export type ProveedorIA = "gemini" | "openai" | "openrouter"

// La IA que crea pendientes. De las claves solo se sabe si hay una y sus últimos 4 caracteres: nunca salen del servidor.
export type AjustesIA = {
  proveedor: ProveedorIA | null
  instrucciones: string | null
  // A lo que se crea sin tipo, la IA le pone uno.
  tipo_automatico: boolean
  // Al escribir en el chat de un pendiente en Hecho, la IA lee el hilo y anota las observaciones.
  observaciones_automaticas: boolean
  // Si la IA avisa a quien debe saber de un mensaje suelto (sin @) en un pendiente en Haciendo.
  avisos_automaticos: boolean
  recomendaciones_automaticas: boolean
  // Al terminar una parte de un trabajo, la IA le escribe a quien le toca la siguiente con lo que dejó la anterior.
  traspasos_automaticos: boolean
  // Hay proveedor elegido y tiene clave.
  lista: boolean
  // La IA de "Escribir con IA" (/ia) si es otra que la de arriba; `lista` dice si su proveedor tiene clave.
  redaccion: { proveedor: ProveedorIA; modelo: string; lista: boolean } | null
  proveedores: {
    id: ProveedorIA
    nombre: string
    modelo: string
    modelo_por_defecto: string
    tiene_clave: boolean
    clave_final: string | null
  }[]
}

// Una clave o un modelo en null se borra (el modelo vuelve al de siempre); lo que no viene no cambia.
export type CambiosIA = {
  proveedor?: ProveedorIA | null
  instrucciones?: string | null
  tipo_automatico?: boolean
  observaciones_automaticas?: boolean
  avisos_automaticos?: boolean
  recomendaciones_automaticas?: boolean
  traspasos_automaticos?: boolean
  redaccion?: { proveedor: ProveedorIA; modelo: string } | null
  modelos?: Partial<Record<ProveedorIA, string | null>>
  claves?: Partial<Record<ProveedorIA, string | null>>
}

export type ModeloIA = { id: string; nombre: string }

// Un pendiente que propone la IA; no existe hasta que se crea.
export type Sugerencia = {
  texto: string
  detalle: string | null
  perfil_id: string | null
  proyecto_id: string | null
  tipo: TipoTrabajo | null
  etiquetas: string[]
  estado: Estado
  // Las imágenes enviadas que muestran esta tarea, por su posición (desde 0).
  imagenes: number[]
}

export type TipoPerfil = "persona" | "agente"

// Lo que una persona le deja hacer a una cuenta de agente (una IA conectada por el MCP) en su nombre.
export type Delegacion = { perfil_id: string; agente_id: string; ver_avisos: boolean; publicar: boolean }

export type Perfil = {
  id: string
  nombre: string
  tipo: TipoPerfil
  correo: string | null
  // Solo dígitos, con código de país (como lo pide wa.me).
  telefono: string | null
  color: string
  tiene_contrasena: boolean
  creado_en: string
}

// Quien entró: un perfil, o la cuenta del equipo (perfil_id null), que solo ve lo compartido.
// notas: si tiene las notas privadas (apuntes de cursos).
// `apariencia`: la fuente y el tamaño de letra que eligió (null: la de siempre).
// `avisos_por_correo`: si le llegan por correo los avisos que no vio, y a qué correo (null: no se mandan correos).
export type Usuario = {
  perfil_id: string | null
  nombre: string
  notas: boolean
  apariencia: Apariencia | null
  avisos_por_correo: { activo: boolean; correo: string | null } | null
}

// Al reescribir lo seleccionado en el editor: que vuelva solo su reemplazo y, si se dice, cómo reescribirlo.
export type OpcionesRedaccion = { seleccion?: boolean; indicacion?: string }

// Sin dueño es del equipo. Las privadas solo las ve su dueño, igual que sus proyectos y pendientes.
export type Organizacion = {
  id: string
  nombre: string
  color: string
  duenio_id: string | null
  compartida: boolean
  // Compartida pero solo con sus involucrados: el resto del equipo no la ve.
  solo_involucrados: boolean
  creado_en: string
  // Ids de sus involucrados: a quiénes se filtra y asigna dentro de ella (y, si es de solo involucrados, quiénes la ven).
  miembros: string[]
}

// La memoria del equipo: un documento de notas (Markdown) que escriben personas e IAs y que leen la IA del tablero y los
// agentes del MCP. version 0: nadie escribió todavía.
// Un área del equipo (Desarrollo, RRHH, Marketing, Operaciones…) con sus personas y los tipos que llevan sus pendientes
// (feat, fix… en Desarrollo; post, campaña… en Marketing). usa_tipos: si tiene alguno.
export type TipoDeArea = { id?: string; clave: string; descripcion: string | null; color: string }
export type Area = { id: string; nombre: string; color: string; usa_tipos: boolean; miembros: string[]; tipos: TipoDeArea[]; creado_en: string }
// Tipos listos para ponerle a un área de una vez.
export type PlantillaDeTipos = { id: string; nombre: string; tipos: TipoDeArea[] }

// Un aviso para todo el equipo (area_id null) o para un área. destinatarios: las personas a las que va (sin su autor);
// lecturas: cuáles ya lo leyeron. para_mi y leido: de quien entró.
export type Anuncio = {
  id: string
  texto: string
  // Para qué áreas (vacío: todo el equipo); area_id, la única si es una.
  areas: string[]
  area_id: string | null
  perfil_id: string | null
  autor: string
  via: string | null
  fijado: boolean
  creado_en: string
  editado_en: string | null
  destinatarios: string[]
  lecturas: { perfil_id: string; leido_en: string }[]
  para_mi: boolean
  leido: boolean
}

// Buzón: una conversación de a dos, un grupo o una sugerencia (para una organización, un proyecto, un área o algunas personas, quizá
// anónima: entonces creado_por es null para todos menos para quien la dejó, sus mensajes salen como «Anónimo» y quien la recibe
// solo se ve a sí en miembros).
export type Conversacion = {
  id: string
  tipo: "directa" | "grupo" | "sugerencia"
  titulo: string | null
  // Los grupos que lleva el tablero, dentro de cada organización: el general («Mayugo > General») y el de cada área («Mayugo >
  // Desarrollo», con el color del área). Su gente y su nombre no se cambian a mano.
  // «ia»: el chat a solas con la IA del tablero (aparece si está configurada).
  automatico: "general" | "area" | "ia" | null
  organizacion: { id: string; nombre: string; color: string } | null
  color: string | null
  anonima: boolean
  creado_por: string | null
  mia: boolean
  // Para quién es una sugerencia: «Mayugo», «Mayugo › Vendeizi», «Desarrollo» o «3 personas».
  para: string | null
  estado: "abierta" | "respondida" | "cerrada" | null
  pendiente_id: string | null
  pendiente_numero: number | null
  miembros: { perfil_id: string; leido_en: string | null }[]
  ultimo: MensajeBuzon | null
  sin_leer: number
  // En cuántos de los no leídos me mencionan (@): avisan aunque esté silenciada.
  menciones: number
  silenciada: boolean
  archivada: boolean
  creado_en: string
  ultimo_en: string
}

// Un adjunto de un mensaje del buzón (subido antes de enviarlo: hasta entonces mensaje_id es null).
export type ArchivoBuzon = { id: string; nombre: string; tipo: string; tamano: number; mensaje_id?: string | null; subido?: number | null }

// Un mensaje del buzón; «aviso» lo pone el tablero (alguien entró al grupo, se creó un pendiente…). respuesta: el que contesta.
export type MensajeBuzon = {
  id: string
  conversacion_id: string
  tipo: "mensaje" | "aviso"
  perfil_id: string | null
  autor: string
  via: string | null
  anonimo: boolean
  // Solo en los de la IA: quién la llamó y qué hizo en el tablero.
  ia: { pedida_por: string; pedida_por_id: string | null; acciones: string[] } | null
  mio: boolean
  // Vacío si el mensaje es solo adjuntos.
  texto: string
  archivos: ArchivoBuzon[]
  // Una por persona; perfil_id es null si es de quien dejó una sugerencia anónima.
  reacciones: { emoji: string; perfil_id: string | null; autor: string; mia: boolean }[]
  creado_en: string
  respuesta: { id: string; borrado: true } | { id: string; borrado?: undefined; perfil_id: string | null; autor: string; extracto: string } | null
}

export type NuevaConversacion =
  | { tipo: "directa"; con: string; texto?: string }
  | { tipo: "grupo"; titulo: string; miembros: string[]; texto?: string }
  | { tipo: "sugerencia"; titulo: string; texto: string; anonima: boolean; organizacion_id?: string; proyecto_id?: string; area_id?: string; personas?: string[] }

export type CambiosConversacion = { silenciada?: boolean; archivada?: boolean; titulo?: string; agregar?: string[]; salir?: boolean; estado?: "abierta" | "cerrada" }

export type Memoria = { texto: string; version: number; editado_por: string | null; via: string | null; actualizado_en: string | null }

// Lo que la IA del buzón anotó de una conversación. `conversacion`, su nombre: solo en la general.
export type NotaDeIA = { id: string; conversacion_id: string; texto: string; creado_en: string; actualizado_en: string; conversacion?: string }

export type MemoriaDeIA = { privada: NotaDeIA[]; general: NotaDeIA[] }

// Un pendiente que encontró el buscador: dónde se encontró (si no fue en el título, con un pedazo de ese texto).
export type ResultadoDeBusqueda = Pick<Pendiente, "id" | "numero" | "texto" | "estado" | "proyecto_id" | "perfil_id" | "padre_id" | "actualizado_en" | "hecho_en"> & {
  donde: "titulo" | "descripcion" | "chat"
  extracto: string | null
}

export type Proyecto = {
  id: string
  nombre: string
  organizacion_id: string | null
  // El «Sin proyecto» fijo de su organización: lo que es de ella pero de ningún proyecto en particular.
  sin_proyecto: boolean
  creado_en: string
}

export type TipoActividad =
  | "creado"
  | "texto"
  | "estado"
  | "asignado"
  | "proyecto"
  | "descripcion"
  | "comentario"
  | "borrado"
  | "traspaso"
  | "archivo"
  | "etiquetas"
  | "tipo"
  | "aprobado"
  | "aprobacion_quitada"
  | "rebotado"
  | "revision"
  | "revisores"
  | "revisado"
  | "observaciones"
  | "observacion"
  | "area"
  | "anuncio"
  | "casilla"
  | "incumplido"
  | "aviso_ia"
  | "recomendacion_ia"
  | "parte"
  | "partes_terminadas"
  | "espera"
  | "ya_te_toca"
  | "fecha_limite"
  | "urgente"
  | "urgente_sin_cumplir"
  | "checklist_sin_terminar"
  | "recordatorio"
  | "recordar"

// Lo que se anota según el tipo: de/a en los cambios, extracto y menciones (ids de perfil) en los mensajes, etc.
export type DatosActividad = {
  // Un aviso de la IA: de quién era el mensaje (de, de_id) y a quiénes avisó, con el motivo.
  intencion?: string
  avisados?: { nombre: string; motivo: string }[]
  // Lo marcaron urgente (o se lo quitaron); cuántas horas lleva sin cumplirse; a qué hora es un recordatorio.
  urgente?: boolean
  horas?: number
  marcado_en?: string
  en?: string | null
  // Lo creó un checklist diario.
  checklist?: boolean | string
  // Partes: el número de la parte que se agregó (o, con quitada, se sacó; va en numero) y, al crear una parte, de cuál es.
  quitada?: boolean
  parte_de?: number
  // El padre pasó a Haciendo porque empezó una de sus partes.
  por_partes?: boolean
  // Una casilla que se marcó o desmarcó.
  texto?: string
  hecha?: boolean
  // Un checklist que quedó incumplido: de qué día, de quién y qué faltó.
  fecha?: string
  responsable?: string | null
  faltan?: string[]
  hechas?: number
  total?: number
  // En un anuncio: cuál y para qué área (null: para todos).
  anuncio_id?: string
  area?: string | null
  de?: string | null
  a?: string | null
  a_id?: string | null
  estado?: string
  asignado?: string | null
  asignado_id?: string | null
  proyecto?: string | null
  comentario_id?: string
  extracto?: string
  menciones?: string[]
  respondido_id?: string
  adjuntos?: string[]
  de_id?: string | null
  nota?: string
  archivo_id?: string
  nombre?: string
  agregadas?: string[]
  quitadas?: string[]
  // El tipo lo puso la IA.
  ia?: boolean
  // A quiénes se les pidió revisar (nombres e ids).
  revisores?: string[]
  revisores_ids?: string[]
  // A quiénes se puso o quitó como revisores del pendiente (nombres; de los puestos, también sus ids).
  agregados?: string[]
  agregados_ids?: string[]
  quitados?: string[]
  // Lo que anotó la IA al leer el chat (títulos de las observaciones).
  nuevas?: string[]
  reabiertas?: string[]
  resueltas?: string[]
  // Lo que hizo una persona con una observación: su título y, si creó un pendiente con ella, su número.
  accion?: "derivada" | "descartada" | "resuelta" | "reabierta"
  titulo?: string
  numero?: number
  derivado_id?: string
  // «Ya te toca» de una parte sin responsable: le llega a quien lleva el trabajo.
  sin_responsable?: boolean
}

// Una entrada del historial. Guarda nombres (no solo ids) para leerse aunque el perfil o el proyecto ya no existan.
// pendiente_id es null si el pendiente ya se borró.
export type Actividad = {
  id: string
  pendiente_id: string | null
  texto_pendiente: string
  perfil_id: string | null
  autor: string
  // El agente que lo hizo en nombre del autor (null: lo hizo el autor).
  via: string | null
  tipo: TipoActividad
  datos: DatosActividad | null
  creado_en: string
}

export type Notificacion = { id: string; leida: boolean; actividad: Actividad }

// Si alguien del equipo está en línea (con el tablero a la vista y en uso) y la última vez que lo estuvo.
export type Presencia = { perfil_id: string; en_linea: boolean; visto_en: string | null }
export type CuerpoSeguimiento =
  | { lugar: null }
  | {
      lugar: "tablero" | "pendiente" | "notas"
      pendiente_id: string | null
      seccion: string | null
      puntero: { ancla: string; x: number; y: number } | null
    }

// Un pendiente con avisos sin leer: cuántos y cuántos son menciones (o respuestas a un mensaje tuyo).
export type SinLeer = { pendiente_id: string; avisos: number; menciones: number }

export type AvisosIA = {
  intencion: "pide_revision" | "pide_ayuda" | "pregunta" | "bloqueo" | "avance" | "nota" | null
  avisados: { perfil_id: string; nombre: string; motivo: string }[]
  deshecho_en?: string
}

// Lo que propone la IA con /recomendar; cada acción se hace una vez (hecha: quién y qué salió).
export type AccionRecomendada = {
  tipo: "programar_checklist" | "crear_pendiente" | "agregar_casillas"
  titulo: string | null
  detalle: string | null
  casillas: string[]
  dias: number[]
  hora: string | null
  perfil_id: string | null
  responsable: string | null
  proyecto_id: string | null
  proyecto: string | null
  motivo: string
  hecha: { por: string; en: string; numero?: number; pendiente_id?: string; checklist_id?: string } | null
}
// automatica: nadie la pidió; la IA miró el pendiente al crearse (pedida_por es quien lo creó).
export type Recomendacion = { automatica?: boolean; pedida_por: string; pedida_por_id: string; acciones: AccionRecomendada[] }

export type Comentario = {
  id: string
  pendiente_id: string
  perfil_id: string | null
  autor: string
  // El agente que lo escribió en nombre del autor (null: lo escribió el autor).
  via: string | null
  texto: string
  // El mensaje al que responde, como en WhatsApp; puede ya no estar si se borró.
  respuesta_a: string | null
  // El mensaje con el que se pidió revisar el pendiente.
  revision: boolean
  // El mensaje que queda al aprobarlo; quitar la aprobación lo borra, y borrarlo la quita.
  aprobacion: boolean
  // El que queda al pasárselo a otra persona (con la nota de lo que le toca).
  traspaso: boolean
  // Si era un mensaje suelto en Haciendo: qué entendió la IA y a quiénes avisó (deshecho_en: su autor lo deshizo).
  avisos_ia: AvisosIA | null
  // El mensaje de la IA de /recomendar (autor «IA», sin perfil): quién la pidió y las acciones que propone.
  recomendacion: Recomendacion | null
  creado_en: string
  archivos: Archivo[]
}

// Lo que alguien pidió en el chat de un pendiente después de que pasó a Hecho, según la IA que lee el hilo.
// abierta: falta hacerla. resuelta: el chat muestra que se hizo (o alguien lo marcó). derivada: ya tiene su pendiente
// (derivado_*). descartada: alguien dijo que no hace falta. decidido_por: la persona que la marcó (null si fue la IA).
export type EstadoObservacion = "abierta" | "resuelta" | "derivada" | "descartada"
export type Observacion = {
  id: string
  pendiente_id: string
  titulo: string
  detalle: string | null
  // Quién debería hacerla, según la IA.
  perfil_id: string | null
  estado: EstadoObservacion
  // Por qué la IA la dio por resuelta o derivada, y el mensaje que lo muestra.
  motivo: string | null
  resuelta_con: string | null
  derivado_id: string | null
  derivado_numero: number | null
  derivado_texto: string | null
  derivado_estado: Estado | null
  decidido_por: string | null
  decidido_en: string | null
  creado_en: string
  actualizado_en: string
  // Los mensajes del chat de donde sale (los que siguen ahí).
  origen: { id: string; perfil_id: string | null; autor: string; texto: string; creado_en: string }[]
}
// Cómo va la lectura del chat: la IA lo está leyendo, lo leerá en un rato (alguien acaba de escribir) o nada.
export type LecturaObservaciones = "leyendo" | "en_espera" | null

// Un archivo adjunto. Si es de un mensaje, comentario_id dice de cuál. `tipo` es image/*, application/pdf
// (se pueden ver en el navegador) o application/octet-stream (solo se descarga).
export type Archivo = {
  id: string
  pendiente_id: string
  comentario_id: string | null
  nombre: string
  tipo: string
  tamano: number
  // Cuánto llegó mientras se sube por partes; null cuando ya está completo (lo único que se lista).
  subido: number | null
  perfil_id: string | null
  autor: string
  creado_en: string
  // En la lista de un pendiente: los otros pendientes que ves donde está ese mismo archivo.
  tambien_en?: { pendiente_id: string; texto: string }[]
}

// Lo ya subido que se puede usar en otro pendiente sin volver a subirlo: un renglón por contenido, y dónde está.
export type ArchivoEncontrado = Pick<Archivo, "id" | "nombre" | "tipo" | "tamano" | "creado_en"> & {
  usado_en: { pendiente_id: string; texto: string }[]
}

// Los mismos colores que asigna el API cuando no se elige uno.
export const COLORES_PERFIL = ["#2563EB", "#DB2777", "#059669", "#7C3AED", "#EA580C", "#0891B2", "#CA8A04", "#DC2626"]

// El primer color que nadie usa todavía; si ya se usan todos, se repiten en orden.
export function colorLibre(usados: string[]) {
  const ocupados = new Set(usados.map((color) => color.toUpperCase()))
  return COLORES_PERFIL.find((color) => !ocupados.has(color)) ?? COLORES_PERFIL[usados.length % COLORES_PERFIL.length]
}

const BASE = "/api/pendientes"
const STORAGE_KEY = "pendientes.auth"

const MENSAJES: Record<string, string> = {
  authentication_required: "Usuario o contraseña incorrectos.",
  sin_conexion: "No se pudo conectar con el servidor.",
  // Respuestas del servidor web (nginx), no de la API.
  http_502: "El servidor no está disponible en este momento. Vuelve a intentar en un momento.",
  http_503: "El servidor no está disponible en este momento. Vuelve a intentar en un momento.",
  http_504: "El servidor tardó demasiado en responder. Vuelve a intentar.",
  ia_trabajo_perdido: "Se perdió la respuesta de la IA (el servidor se reinició). Vuelve a intentar.",
  texto_invalido: "Escribe el pendiente (máximo 500 caracteres).",
  proyecto_invalido: "Ese proyecto ya no existe o no lo puedes ver. Recarga la página.",
  padre_invalido: "Ese pendiente ya no existe o no lo puedes ver. Recarga la página.",
  padre_es_parte: "Ese pendiente ya es parte de otro: las partes son de un solo nivel.",
  tiene_partes: "Este pendiente tiene sus propias partes: no puede ser parte de otro.",
  not_found: "Eso ya no existe. Recarga la página.",
  perfil_invalido: "Ese perfil ya no existe. Recarga la página.",
  nombre_invalido: "Escribe un nombre (máximo 40 caracteres, o 60 en proyectos).",
  perfil_duplicado: "Ya hay un perfil con ese nombre.",
  agente_sin_contrasena: "Ese agente todavía no tiene contraseña: ponle una antes, para que nadie más entre por él.",
  delegar_con_perfil: "Cada persona da su propio permiso: entra con tu perfil.",
  no_es_agente: "Esa cuenta ya no es de agente. Recarga la página.",
  nombre_reservado: "Ese nombre es el de la cuenta del equipo; elige otro.",
  correo_invalido: "Ese correo no parece válido.",
  telefono_invalido: "Escribe el teléfono con código de país, por ejemplo +506 8888 8888.",
  comentario_invalido: "Escribe el mensaje (máximo 2000 caracteres).",
  grupo_automatico: "Ese grupo lo lleva el tablero: su gente es la de la organización o el área.",
  emoji_invalido: "Elige un solo emoji.",
  solo_el_autor: "Solo quien lo escribió lo puede cambiar o borrar.",
  mensaje_invalido: "Escribe el mensaje (máximo 4000 caracteres).",
  buzon_con_perfil: "El buzón es de cada persona: entra con tu perfil.",
  contigo_mismo: "Elige a otra persona.",
  personas_invalidas: "Alguna de esas personas ya no está. Recarga la página.",
  sin_destinatarios: "Ahí no hay nadie más que tú: elige otro destino o a algunas personas.",
  la_dejaste_tu: "Quien recibió la sugerencia es quien la vuelve pendiente.",
  ya_es_pendiente: "Esta sugerencia ya se volvió pendiente.",
  aprobar_con_perfil: "Para aprobar, entra con tu perfil.",
  aprobar_solo_hechos: "Solo se aprueba lo que está en Hecho.",
  aprobar_lo_propio: "Lo que está a tu cargo lo aprueba otra persona.",
  rebotar_con_perfil: "Para rebotar, entra con tu perfil.",
  rebotar_solo_hechos: "Solo se rebota lo que está en Hecho.",
  rebotar_lo_propio: "Lo que está a tu cargo lo revisa otra persona.",
  revision_con_perfil: "Para pedir una revisión, entra con tu perfil.",
  revision_solo_hechos: "Primero pásalo a Hecho: ahí se aprueba o se rebota.",
  revisor_invalido: "Esa persona no puede revisarlo: no lo ve.",
  sin_revision: "Ya no tenías que revisarlo.",
  revisores_invalidos: "Elige a quién pedirle la revisión.",
  observacion_derivada: "Esa observación ya tiene su pendiente.",
  memoria_cambio: "Alguien cambió la memoria mientras escribías.",
  area_duplicada: "Ya hay un área con ese nombre.",
  area_invalida: "Esa área ya no existe.",
  casillas_invalidas: "Escribe al menos una casilla (cada una de hasta 300 letras).",
  dias_invalidos: "Elige al menos un día.",
  hora_invalida: "La hora va como HH:MM.",
  fecha_limite_invalida: "Esa fecha límite no es válida.",
  espera_invalida: "Alguno de esos pendientes ya no existe o no lo puedes ver. Recarga la página.",
  espera_a_su_padre: "Una parte y su pendiente padre no se pueden esperar: el padre ya termina después de todas.",
  espera_circular: "Se esperarían en círculo: ese pendiente ya espera a este.",
  recordar_en_invalido: "Esa fecha y hora no es válida.",
  titulo_invalido: "Escribe un título.",
  demasiadas_casillas: "Ya tiene el máximo de casillas.",
  memoria_muy_larga: "La memoria quedó demasiado larga (hasta 20 000 caracteres).",
  nota_de_ia_invalida: "Escribe la nota (hasta 400 caracteres).",
  memoria_de_ia_llena: "Esa memoria está llena: borra o junta notas para agregar otra.",
  version_invalida: "Vuelve a abrir la memoria e intenta de nuevo.",
  observaciones_solo_hechos: "La IA busca observaciones en los pendientes que están en Hecho.",
  detalle_invalido: "El detalle es demasiado largo (máximo 4000 caracteres).",
  correo_duplicado: "Ese correo ya lo tiene otro perfil.",
  contrasena_invalida: "La contraseña debe tener al menos 8 caracteres.",
  solo_el_mismo: "Ese perfil ya tiene contraseña: solo esa persona puede cambiarlo.",
  perfil_con_privadas: "Ese perfil tiene organizaciones privadas: compártelas o bórralas antes.",
  demasiados_intentos: "Demasiados intentos fallidos. Espera 15 minutos.",
  organizacion_invalida: "Esa organización ya no existe o no la puedes ver. Recarga la página.",
  organizacion_duplicada: "Ya tienes una organización con ese nombre.",
  organizacion_con_pendientes: "Todavía tiene pendientes: muévelos a otro proyecto o bórralos antes.",
  organizacion_del_equipo: "Una organización del equipo no puede ser privada.",
  solo_el_duenio: "Solo quien creó la organización puede cambiarla o borrarla.",
  miembros_invalidos: "Alguna de esas personas ya no existe. Recarga la página.",
  miembros_en_privada: "Una organización privada solo es de su dueño. Compártela para agregar personas.",
  solo_involucrados_sin_perfil: "Entra con tu perfil para que solo la vean sus involucrados: la cuenta del equipo dejaría de verla.",
  sin_involucrados: "Deja al menos a una persona: si no, nadie la vería.",
  proyecto_duplicado: "Ya hay un proyecto con ese nombre en esa organización.",
  proyecto_fijo: "«Sin proyecto» es fijo en cada organización: no se cambia ni se borra.",
  proyecto_con_pendientes: "Todavía tiene pendientes: muévelos a otro proyecto o bórralos antes.",
  descripcion_invalida: "La descripción es demasiado larga.",
  imagen_invalida: "Solo se pueden subir imágenes PNG, JPG, GIF o WebP.",
  body_too_large: "El archivo pesa más de 10 MB.",
  archivo_muy_grande: "El archivo pesa más de 500 MB.",
  archivo_invalido: "Ese archivo ya no está disponible.",
  archivo_vacio: "Ese archivo está vacío.",
  archivos_invalidos: "Esos archivos ya no están listos para enviar. Vuelve a adjuntarlos.",
  archivo_de_mensaje: "Ese archivo es de un mensaje del chat: se quita borrando el mensaje.",
  nombre_archivo_invalido: "El nombre del archivo no se pudo leer. Cámbialo y vuelve a intentar.",
  nota_invalida: "La nota puede tener hasta 500 caracteres.",
  respuesta_invalida: "El mensaje al que respondías ya no está.",
  etiqueta_duplicada: "Ya hay una etiqueta con ese nombre.",
  tipo_invalido: "Ese tipo no es de los del área del pendiente.",
  tipo_duplicado: "Esa área ya tiene un tipo con esa clave.",
  clave_de_tipo_invalida: "El tipo va corto (hasta 20 letras) y sin espacios, como fix o post.",
  demasiados_tipos: "Esa área ya tiene demasiados tipos.",
  plantilla_invalida: "Esa plantilla no existe.",
  etiquetas_invalidas: "Alguna de esas etiquetas ya no existe. Recarga la página.",
  clave_invalida: "Esa clave no parece válida: pégala completa, sin espacios.",
  modelo_invalido: "Escribe el nombre del modelo, sin espacios.",
  instrucciones_invalidas: "Las indicaciones pueden tener hasta 2000 caracteres.",
  texto_ia_invalido: "Escribe o pega el texto (hasta 20 000 caracteres), o adjunta una imagen.",
  imagenes_ia_invalidas: "Alguna imagen no se pudo leer. Usa PNG, JPG o WebP, hasta 6.",
  imagenes_ia_muy_grandes: "Las imágenes pesan demasiado juntas. Quita alguna y vuelve a intentar.",
  ia_sin_imagenes: "Ese modelo no lee imágenes. Elige otro en la configuración de la IA o quita las imágenes.",
  ia_no_configurada: "Todavía no hay una IA configurada.",
  accion_ya_hecha: "Alguien ya lo hizo.",
  ia_sin_clave: "Falta la clave de ese proveedor. Agrégala en la configuración de la IA.",
  ia_clave_invalida: "El proveedor rechazó la clave. Revísala en la configuración de la IA.",
  ia_sin_saldo: "La cuenta del proveedor no tiene saldo.",
  ia_limite: "El proveedor está limitando las peticiones. Espera un momento y vuelve a intentar.",
  ia_modelo_invalido: "El proveedor no reconoce ese modelo. Elige otro en la configuración de la IA.",
  ia_se_nego: "La IA no quiso procesar ese texto.",
  ia_incompleta: "La respuesta de la IA quedó cortada. Prueba con un texto más corto.",
  ia_respuesta_invalida: "La IA respondió algo que no se pudo leer. Vuelve a intentar.",
  ia_tardo: "La IA tardó demasiado en responder. Vuelve a intentar.",
  ia_sin_conexion: "El servidor no pudo conectarse con el proveedor de IA.",
  ia_fallo: "El proveedor de IA devolvió un error.",
  perfil_con_notas: "Ese perfil tiene notas: bórralas antes.",
  nombre_curso_invalido: "Escribe el nombre del curso (máximo 80 caracteres).",
  icono_invalido: "Elige un ícono para el curso.",
  titulo_nota_invalido: "El título puede tener hasta 200 caracteres.",
  contenido_nota_invalido: "La nota es demasiado larga para guardarla.",
  curso_invalido: "Ese curso ya no existe. Recarga la página.",
  recurso_muy_grande: "El archivo pesa más de 300 MB.",
  parte_invalida: "El archivo no se pudo subir. Vuelve a intentar.",
  parte_fuera_de_orden: "El archivo no se pudo subir. Vuelve a intentar.",
  apariencia_invalida: "Esa fuente o ese tamaño no se pueden usar.",
  indicacion_invalida: "La indicación puede tener hasta 300 caracteres.",
}

// Cada pestaña se identifica para que los cambios en tiempo real no le avisen de lo que ella misma hizo.
export const CLIENTE = crypto.randomUUID()

export const MAX_IMAGEN_BYTES = 10 * 1024 * 1024

export class ApiError extends Error {
  code: string
  status: number
  // Lo que dijo el proveedor de IA, cuando sirve para entender el error.
  detalle?: string

  constructor(code: string, status: number, detalle?: string) {
    super(code)
    this.code = code
    this.status = status
    this.detalle = detalle
  }
}

// El texto de un código de error que no llegó como error de un pedido (el de la última lectura de las observaciones).
export const mensajeDeCodigo = (code: string) => MENSAJES[code] ?? "Algo salió mal. Intenta de nuevo."

export function mensajeDeError(error: unknown) {
  const code = error instanceof ApiError ? error.code : ""
  const mensaje = MENSAJES[code] ?? "Algo salió mal. Intenta de nuevo."
  return error instanceof ApiError && error.detalle ? `${mensaje} (${error.detalle})` : mensaje
}

// No hubo respuesta del servidor, o el proxy no lo alcanzó (502/503/504).
export function esSinConexion(error: unknown) {
  return error instanceof ApiError && (error.status === 0 || [502, 503, 504].includes(error.status))
}

// Pide algo y, si el servidor no responde (un despliegue lo reinicia unos segundos), lo vuelve a pedir solo, cada vez más
// espaciado (2 s, 4 s… hasta 30 s), hasta que cargue. alFallar avisa de cada fallo; alCargar, de cuando por fin llega.
// Devuelve con qué dejar de intentarlo (al cerrar, o al cambiar lo que se pide).
export function conReintentos<T>(pedir: () => Promise<T>, alCargar: (valor: T) => void, alFallar: (error: unknown) => void) {
  let vigente = true
  let espera: number | undefined
  const intentar = (intento: number) =>
    pedir()
      .then((valor) => {
        if (vigente) alCargar(valor)
      })
      .catch((error) => {
        if (!vigente) return
        alFallar(error)
        if (esSinConexion(error)) espera = window.setTimeout(() => intentar(intento + 1), Math.min(2000 * 2 ** intento, 30_000))
      })
  intentar(0)
  return () => {
    vigente = false
    window.clearTimeout(espera)
  }
}

export function esNoAutorizado(error: unknown) {
  return error instanceof ApiError && error.status === 401
}

export function crearCredenciales(usuario: string, contrasena: string) {
  const bytes = new TextEncoder().encode(`${usuario}:${contrasena}`)
  return btoa(String.fromCharCode(...bytes))
}

// Las credenciales son "usuario:contraseña" en base64. Al cambiar el propio nombre o la contraseña
// se rehacen para no tener que volver a entrar.
export function partesDe(credenciales: string) {
  const texto = new TextDecoder().decode(Uint8Array.from(atob(credenciales), (c) => c.charCodeAt(0)))
  const separador = texto.indexOf(":")
  return { usuario: texto.slice(0, separador), contrasena: texto.slice(separador + 1) }
}

export function leerCredenciales() {
  try {
    return localStorage.getItem(STORAGE_KEY)
  } catch {
    return null
  }
}

export function guardarCredenciales(credenciales: string | null) {
  try {
    if (credenciales) localStorage.setItem(STORAGE_KEY, credenciales)
    else localStorage.removeItem(STORAGE_KEY)
  } catch {
    // Sin almacenamiento (modo privado): habrá que entrar de nuevo al recargar.
  }
}

export async function pedir<T>(credenciales: string, method: string, ruta = "", body?: unknown): Promise<T> {
  let response: Response
  try {
    response = await fetch(`${BASE}${ruta}`, {
      method,
      headers: {
        Authorization: `Basic ${credenciales}`,
        "X-Cliente": CLIENTE,
        ...(body === undefined ? {} : { "Content-Type": "application/json" }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      cache: "no-store",
    })
  } catch {
    throw new ApiError("sin_conexion", 0)
  }
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new ApiError(data.error ?? `http_${response.status}`, response.status, data.detalle)
  return data as T
}

const PREGUNTAR_CADA_MS = 1500
// El servidor corta a la IA mucho antes; esto es por si el trabajo quedara colgado.
const MAX_ESPERA_TRABAJO_MS = 3 * 60_000

// Pregunta por un trabajo de la IA hasta que termina. Un corte de red suelto no lo hace fallar; si el servidor se
// reinició, el trabajo ya no existe.
async function esperarTrabajo<T>(credenciales: string, ruta: string): Promise<T> {
  const hasta = Date.now() + MAX_ESPERA_TRABAJO_MS
  let cortes = 0
  while (Date.now() < hasta) {
    await new Promise((listo) => setTimeout(listo, PREGUNTAR_CADA_MS))
    try {
      const data = await pedir<T | { estado: "pensando" }>(credenciales, "GET", ruta)
      cortes = 0
      if (!(data as { estado?: string }).estado) return data as T
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) throw new ApiError("ia_trabajo_perdido", 404)
      // Un fallo de la IA también llega como 502, pero con su motivo: ya es la respuesta, que se entrega una sola vez.
      if (err instanceof ApiError && err.message.startsWith("ia_")) throw err
      if (!esSinConexion(err) || ++cortes > 3) throw err
    }
  }
  throw new ApiError("ia_tardo", 504)
}

async function subirImagen(credenciales: string, pendienteId: string, archivo: File) {
  if (archivo.size > MAX_IMAGEN_BYTES) throw new ApiError("body_too_large", 413)
  let response: Response
  try {
    response = await fetch(`${BASE}/${pendienteId}/imagenes`, {
      method: "POST",
      headers: { Authorization: `Basic ${credenciales}`, "X-Cliente": CLIENTE, "Content-Type": archivo.type || "application/octet-stream" },
      body: archivo,
    })
  } catch {
    throw new ApiError("sin_conexion", 0)
  }
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new ApiError(data.error ?? `http_${response.status}`, response.status)
  return (data as { imagen: { id: string; url: string } }).imagen
}

// nginx deja pasar hasta 11 MB por petición: lo más grande (videos, PDF pesados) se sube en partes de 8 MB, en orden.
export const PARTE_BYTES = 8 * 1024 * 1024
export const MAX_ARCHIVO_BYTES = 500 * 1024 * 1024

// Sube una parte con XMLHttpRequest, que sí avisa cuánto lleva (fetch no). Lo creado viene en la respuesta bajo `clave`.
export function enviarParte<T>(url: string, headers: Record<string, string>, parte: Blob, clave: string, onProgreso: (bytes: number) => void) {
  return new Promise<T>((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open("POST", url)
    for (const [nombre, valor] of Object.entries(headers)) xhr.setRequestHeader(nombre, valor)
    xhr.upload.onprogress = (event) => onProgreso(event.loaded)
    xhr.onload = () => {
      let data: Record<string, unknown> = {}
      try {
        data = JSON.parse(xhr.responseText)
      } catch {
        // Un 413 de nginx no trae JSON.
      }
      if (xhr.status >= 200 && xhr.status < 300 && data[clave]) resolve(data[clave] as T)
      else reject(new ApiError(typeof data.error === "string" ? data.error : xhr.status === 413 ? "body_too_large" : `http_${xhr.status}`, xhr.status))
    }
    xhr.onerror = () => reject(new ApiError("sin_conexion", 0))
    xhr.send(parte)
  })
}

// El SHA-256 de un archivo, leído por partes para no tener cientos de MB en memoria. null si el navegador no puede.
export async function hashDeArchivo(archivo: File) {
  try {
    const { createSHA256 } = await import("hash-wasm")
    const hash = await createSHA256()
    for (let desde = 0; desde < archivo.size; desde += PARTE_BYTES) {
      hash.update(new Uint8Array(await archivo.slice(desde, desde + PARTE_BYTES).arrayBuffer()))
    }
    return hash.digest("hex")
  } catch {
    return null
  }
}

// Si ese mismo archivo ya está en un pendiente que ves, se agrega sin volver a subirlo. null: no está.
async function archivoRepetido(credenciales: string, pendienteId: string, archivo: File, sha256: string, para: string) {
  let response: Response
  try {
    response = await fetch(`${BASE}/${pendienteId}/archivos/repetido${para}`, {
      method: "POST",
      headers: {
        Authorization: `Basic ${credenciales}`,
        "X-Cliente": CLIENTE,
        "X-Nombre-Archivo": encodeURIComponent(archivo.name),
        "X-Tamano": String(archivo.size),
        "X-Sha256": sha256,
      },
    })
  } catch {
    throw new ApiError("sin_conexion", 0)
  }
  const data = await response.json().catch(() => ({}))
  if (!response.ok) throw new ApiError(data.error ?? `http_${response.status}`, response.status)
  return (data.archivo ?? null) as Archivo | null
}

// Cualquier archivo, para un pendiente o (con paraChat) para el próximo mensaje del chat. Lo que no cabe en una parte va
// por partes, y antes se pregunta si ya está subido. onProgreso va de 0 a 1.
async function subirArchivo(credenciales: string, pendienteId: string, archivo: File, paraChat = false, onProgreso: (avance: number) => void = () => {}) {
  if (archivo.size > MAX_ARCHIVO_BYTES) throw new ApiError("archivo_muy_grande", 413)
  if (archivo.size === 0) throw new ApiError("archivo_vacio", 422)
  const para = paraChat ? "?para=chat" : ""
  const auth = { Authorization: `Basic ${credenciales}`, "X-Cliente": CLIENTE }
  const nombre = { "X-Nombre-Archivo": encodeURIComponent(archivo.name) }
  const avance = (desde: number) => (bytes: number) => onProgreso(Math.min((desde + bytes) / archivo.size, 1))
  if (archivo.size <= PARTE_BYTES) {
    const subido = await enviarParte<Archivo>(
      `${BASE}/${pendienteId}/archivos${para}`,
      { ...auth, ...nombre, "Content-Type": archivo.type || "application/octet-stream" },
      archivo,
      "archivo",
      avance(0)
    )
    onProgreso(1)
    return subido
  }
  const sha256 = await hashDeArchivo(archivo)
  const repetido = sha256 && (await archivoRepetido(credenciales, pendienteId, archivo, sha256, para))
  if (repetido) {
    onProgreso(1)
    return repetido
  }
  let subido = await enviarParte<Archivo>(
    `${BASE}/${pendienteId}/archivos${para}`,
    { ...auth, ...nombre, "Content-Type": "application/octet-stream", "X-Tamano": String(archivo.size) },
    archivo.slice(0, PARTE_BYTES),
    "archivo",
    avance(0)
  )
  while (subido.subido !== null) {
    const desde = subido.subido
    subido = await enviarParte<Archivo>(
      `${BASE}/archivos/${subido.id}/partes?desde=${desde}`,
      { ...auth, "Content-Type": "application/octet-stream" },
      archivo.slice(desde, desde + PARTE_BYTES),
      "archivo",
      avance(desde)
    )
  }
  onProgreso(1)
  return subido
}

// Un adjunto del buzón, como uno del chat: lo chico de una vez, lo grande por partes.
async function subirAlBuzon(credenciales: string, conversacionId: string, archivo: File, onProgreso: (avance: number) => void = () => {}) {
  if (archivo.size > MAX_ARCHIVO_BYTES) throw new ApiError("archivo_muy_grande", 413)
  if (archivo.size === 0) throw new ApiError("archivo_vacio", 422)
  const auth = { Authorization: `Basic ${credenciales}`, "X-Cliente": CLIENTE }
  const nombre = { "X-Nombre-Archivo": encodeURIComponent(archivo.name) }
  const avance = (desde: number) => (bytes: number) => onProgreso(Math.min((desde + bytes) / archivo.size, 1))
  const url = `${BASE}/buzon/${conversacionId}/archivos`
  let subido =
    archivo.size <= PARTE_BYTES
      ? await enviarParte<ArchivoBuzon>(url, { ...auth, ...nombre, "Content-Type": archivo.type || "application/octet-stream" }, archivo, "archivo", avance(0))
      : await enviarParte<ArchivoBuzon>(
          url,
          { ...auth, ...nombre, "Content-Type": "application/octet-stream", "X-Tamano": String(archivo.size) },
          archivo.slice(0, PARTE_BYTES),
          "archivo",
          avance(0)
        )
  while (subido.subido !== null && subido.subido !== undefined) {
    const desde = subido.subido
    subido = await enviarParte<ArchivoBuzon>(
      `${BASE}/buzon/archivos/${subido.id}/partes?desde=${desde}`,
      { ...auth, "Content-Type": "application/octet-stream" },
      archivo.slice(desde, desde + PARTE_BYTES),
      "archivo",
      avance(desde)
    )
  }
  onProgreso(1)
  return subido
}

// Dónde se pide un adjunto del buzón (con la contraseña).
export const urlDeArchivoDelBuzon = (id: string) => `${BASE}/buzon/archivos/${id}`

async function descargarArchivo(credenciales: string, id: string) {
  let response: Response
  try {
    response = await fetch(`${BASE}/archivos/${id}`, { headers: { Authorization: `Basic ${credenciales}` } })
  } catch {
    throw new ApiError("sin_conexion", 0)
  }
  if (!response.ok) throw new ApiError(response.status === 404 ? "not_found" : `http_${response.status}`, response.status)
  return response.blob()
}

// Las imágenes piden contraseña, así que un <img src> directo no sirve: se bajan con fetch y se
// muestran desde un blob. Cada url es un archivo que nunca cambia, así que se guarda una vez.
const imagenesEnMemoria = new Map<string, Promise<string>>()

function urlDeImagen(credenciales: string, url: string) {
  let promesa = imagenesEnMemoria.get(url)
  if (!promesa) {
    promesa = fetch(url, { headers: { Authorization: `Basic ${credenciales}` } }).then(async (response) => {
      if (!response.ok) throw new ApiError(`http_${response.status}`, response.status)
      return URL.createObjectURL(await response.blob())
    })
    promesa.catch(() => imagenesEnMemoria.delete(url))
    imagenesEnMemoria.set(url, promesa)
  }
  return promesa
}

// Una imagen que llegó pegada, para volver a subirla al pendiente (o a la nota): las del tablero se piden con la
// contraseña; las de otra página, a través del servidor (el navegador no las puede leer: CORS); las que ya están en la
// página (data: o blob:), directamente.
async function traerImagen(credenciales: string, url: string): Promise<Blob> {
  let response: Response
  try {
    response = url.startsWith(`${BASE}/`)
      ? await fetch(url, { headers: { Authorization: `Basic ${credenciales}` } })
      : /^https?:\/\//i.test(url)
        ? await fetch(`${BASE}/imagenes/traer`, {
            method: "POST",
            headers: { Authorization: `Basic ${credenciales}`, "Content-Type": "application/json" },
            body: JSON.stringify({ url }),
          })
        : await fetch(url)
  } catch {
    throw new ApiError("sin_conexion", 0)
  }
  if (!response.ok) {
    const data = await response.json().catch(() => ({}))
    throw new ApiError(data.error ?? `http_${response.status}`, response.status)
  }
  return response.blob()
}

// Después de pasar algo a Hecho: si hay que recordarle dejar la evidencia, cuántos van seguidos sin ella y cuáles.
export type Evidencia = { recordar: boolean; seguidos: number; sin_evidencia: { id: string; texto: string; hecho_en: string }[] }

export const api = {
  yo: (credenciales: string) => pedir<{ usuario: Usuario }>(credenciales, "GET", "/yo").then((data) => data.usuario),
  guardarApariencia: (credenciales: string, apariencia: Apariencia) =>
    pedir<{ apariencia: Apariencia }>(credenciales, "PUT", "/yo/apariencia", apariencia).then((data) => data.apariencia),
  guardarAvisosPorCorreo: (credenciales: string, activo: boolean) =>
    pedir<{ activo: boolean }>(credenciales, "PUT", "/yo/avisos-por-correo", { activo }).then((data) => data.activo),
  evidencia: (credenciales: string, id: string) =>
    pedir<{ evidencia: Evidencia }>(credenciales, "GET", `/${id}/evidencia`).then((data) => data.evidencia),
  listar: (credenciales: string) =>
    pedir<{ pendientes: Pendiente[] }>(credenciales, "GET").then((data) => data.pendientes),
  // `organizacion`: su id, "sin" (lo que no tiene organización) o null (todas).
  buscar: (credenciales: string, texto: string, organizacion: string | null) =>
    pedir<{ resultados: ResultadoDeBusqueda[]; total: number }>(
      credenciales,
      "GET",
      `/buscar?q=${encodeURIComponent(texto)}${organizacion ? `&organizacion=${encodeURIComponent(organizacion)}` : ""}`
    ),
  crear: (
    credenciales: string,
    datos: {
      texto: string
      proyecto_id: string | null
      // Sin área (undefined), la de su responsable o la de quien lo crea.
      area_id?: string | null
      estado?: Estado
      // Sin tipo (undefined), la IA lo elige si está configurada; null es "sin tipo" a propósito.
      tipo?: TipoTrabajo | null
      perfil_id: string | null
      etiquetas?: string[]
      revisores?: string[]
      descripcion?: string
      urgente?: boolean
      fecha_limite?: string | null
      padre_id?: string | null
    }
  ) =>
    pedir<{ pendiente: Pendiente; eligiendo_tipo: boolean }>(credenciales, "POST", "", datos).then((data) =>
      Object.assign(data.pendiente, { eligiendoTipo: data.eligiendo_tipo })
    ),
  detalle: (credenciales: string, id: string) =>
    pedir<{ pendiente: PendienteDetalle }>(credenciales, "GET", `/${id}`).then((data) => data.pendiente),
  actualizar: (credenciales: string, id: string, cambios: CambiosPendiente) =>
    pedir<{ pendiente: Pendiente }>(credenciales, "PATCH", `/${id}`, cambios).then((data) => data.pendiente),
  // Acomoda las partes; con esperas, además cada una espera a la anterior (sin ninguna parte, dejan de esperarse).
  ponerEnOrden: (credenciales: string, id: string, partes: string[], esperas: boolean) =>
    pedir<{ partes: Pendiente[] }>(credenciales, "PUT", `/${id}/en-orden`, { partes, esperas }).then((data) => data.partes),
  borrar: (credenciales: string, id: string) => pedir<{ ok: true }>(credenciales, "DELETE", `/${id}`),
  // Vuelve a Por hacer con otra persona como responsable; conserva historial, chat y archivos.
  traspasar: (credenciales: string, id: string, perfilId: string, nota: string) =>
    pedir<{ pendiente: Pendiente }>(credenciales, "POST", `/${id}/traspaso`, { perfil_id: perfilId, nota }).then((data) => data.pendiente),
  // El check de otro perfil sobre un pendiente hecho: aprueba su funcionalidad (o quita esa aprobación).
  aprobar: (credenciales: string, id: string) =>
    pedir<{ pendiente: Pendiente }>(credenciales, "POST", `/${id}/aprobacion`).then((data) => data.pendiente),
  desaprobar: (credenciales: string, id: string) =>
    pedir<{ pendiente: Pendiente }>(credenciales, "DELETE", `/${id}/aprobacion`).then((data) => data.pendiente),
  // Revisado y no aprobado: vuelve a Haciendo, primero y marcado, con una nota de lo que falta.
  rebotar: (credenciales: string, id: string, nota: string) =>
    pedir<{ pendiente: Pendiente }>(credenciales, "POST", `/${id}/rebote`, { nota }).then((data) => data.pendiente),
  // Les pide a compañeros que lo revisen: un mensaje en el chat que los menciona y el pedido «sin leer» para cada uno.
  pedirRevision: (credenciales: string, id: string, revisores: string[], nota: string) =>
    pedir<{ pendiente: Pendiente }>(credenciales, "POST", `/${id}/revision`, { revisores, nota }).then((data) => data.pendiente),
  // Quien no lo cierra aprobándolo (su responsable, o quien ya lo aprobó) lo da por revisado.
  marcarRevisado: (credenciales: string, id: string) =>
    pedir<{ pendiente: Pendiente }>(credenciales, "POST", `/${id}/revisado`).then((data) => data.pendiente),
  observaciones: {
    listar: (credenciales: string, id: string) =>
      pedir<{ observaciones: Observacion[]; lectura: LecturaObservaciones; error: string | null; automaticas: boolean }>(
        credenciales,
        "GET",
        `/${id}/observaciones`
      ),
    // Que la IA lea el chat ya.
    leer: (credenciales: string, id: string) =>
      pedir<{ lectura: LecturaObservaciones }>(credenciales, "POST", `/${id}/observaciones`).then((data) => data.lectura),
    decidir: (credenciales: string, id: string, estado: "abierta" | "resuelta" | "descartada") =>
      pedir<{ observacion: Observacion }>(credenciales, "PATCH", `/observaciones/${id}`, { estado }).then((data) => data.observacion),
    // Crea el pendiente que la resuelve, enlazado al original; lo que no venga sale de la observación.
    crearPendiente: (credenciales: string, id: string, datos: { texto: string; detalle: string; perfil_id: string | null }) =>
      pedir<{ pendiente: Pendiente; observacion: Observacion; eligiendo_tipo: boolean }>(
        credenciales,
        "POST",
        `/observaciones/${id}/pendiente`,
        datos
      ).then((data) => ({ ...data, pendiente: Object.assign(data.pendiente, { eligiendoTipo: data.eligiendo_tipo }) })),
  },
  ordenar: (credenciales: string, items: { id: string; estado: Estado }[]) =>
    pedir<{ pendientes: Pendiente[] }>(credenciales, "PUT", "/orden", { items }).then((data) => data.pendientes),
  subirImagen,
  urlDeImagen,
  traerImagen,
  perfiles: {
    listar: (credenciales: string) =>
      pedir<{ perfiles: Perfil[] }>(credenciales, "GET", "/perfiles").then((data) => data.perfiles),
    crear: (credenciales: string, datos: Pick<Perfil, "nombre" | "color" | "correo" | "telefono" | "tipo">) =>
      pedir<{ perfil: Perfil }>(credenciales, "POST", "/perfiles", datos).then((data) => data.perfil),
    actualizar: (credenciales: string, id: string, cambios: Partial<Pick<Perfil, "nombre" | "correo" | "telefono" | "color" | "tipo">>) =>
      pedir<{ perfil: Perfil }>(credenciales, "PATCH", `/perfiles/${id}`, cambios).then((data) => data.perfil),
    ponerContrasena: (credenciales: string, id: string, contrasena: string) =>
      pedir<{ perfil: Perfil }>(credenciales, "PUT", `/perfiles/${id}/contrasena`, { contrasena }).then((data) => data.perfil),
    borrar: (credenciales: string, id: string) => pedir<{ ok: true }>(credenciales, "DELETE", `/perfiles/${id}`),
  },
  // Los permisos que le di a cada agente para actuar por mí.
  delegaciones: {
    listar: (credenciales: string) => pedir<{ dadas: Delegacion[] }>(credenciales, "GET", "/delegaciones").then((data) => data.dadas),
    poner: (credenciales: string, agenteId: string, permisos: Pick<Delegacion, "ver_avisos" | "publicar">) =>
      pedir<{ dadas: Delegacion[] }>(credenciales, "PUT", `/delegaciones/${agenteId}`, permisos).then((data) => data.dadas),
  },
  actividad: {
    listar: (credenciales: string, antes?: string) =>
      pedir<{ actividad: Actividad[] }>(credenciales, "GET", `/actividad${antes ? `?antes=${encodeURIComponent(antes)}` : ""}`).then(
        (data) => data.actividad
      ),
    dePendiente: (credenciales: string, id: string) =>
      pedir<{ actividad: Actividad[] }>(credenciales, "GET", `/${id}/actividad`).then((data) => data.actividad),
  },
  comentarios: {
    listar: (credenciales: string, pendienteId: string) =>
      pedir<{ comentarios: Comentario[] }>(credenciales, "GET", `/${pendienteId}/comentarios`).then((data) => data.comentarios),
    crear: (credenciales: string, pendienteId: string, texto: string, archivos: string[] = [], respuestaA: string | null = null) =>
      pedir<{ comentario: Comentario }>(credenciales, "POST", `/${pendienteId}/comentarios`, { texto, archivos, respuesta_a: respuestaA }).then(
        (data) => data.comentario
      ),
    borrar: (credenciales: string, id: string) => pedir<{ ok: true }>(credenciales, "DELETE", `/comentarios/${id}`),
    deshacerAvisosIA: (credenciales: string, id: string) =>
      pedir<{ comentario: Comentario }>(credenciales, "DELETE", `/comentarios/${id}/avisos-ia`).then((data) => data.comentario),
    // Hace una de las acciones que propuso la IA con /recomendar (la `indice`): devuelve el mensaje marcado y lo creado.
    hacerAccion: (credenciales: string, id: string, indice: number) =>
      pedir<{ comentario: Comentario; pendiente?: Pendiente; checklist?: Checklist; eligiendo_tipo: boolean }>(
        credenciales,
        "POST",
        `/comentarios/${id}/acciones/${indice}`
      ),
  },
  archivos: {
    listar: (credenciales: string, pendienteId: string) =>
      pedir<{ archivos: Archivo[] }>(credenciales, "GET", `/${pendienteId}/archivos`).then((data) => data.archivos),
    subir: subirArchivo,
    descargar: descargarArchivo,
    borrar: (credenciales: string, id: string) => pedir<{ ok: true }>(credenciales, "DELETE", `/archivos/${id}`),
    // Lo ya subido a los pendientes que ves, para usarlo en otro sin volver a subirlo.
    buscar: (credenciales: string, texto: string) =>
      pedir<{ archivos: ArchivoEncontrado[] }>(credenciales, "GET", `/archivos?q=${encodeURIComponent(texto)}`).then((data) => data.archivos),
    reusar: (credenciales: string, pendienteId: string, archivoId: string, paraChat = false) =>
      pedir<{ archivo: Archivo }>(credenciales, "POST", `/${pendienteId}/archivos/reusar${paraChat ? "?para=chat" : ""}`, { archivo_id: archivoId }).then(
        (data) => data.archivo
      ),
    // Un enlace que sirve sin contraseña por unas horas: el <video> lo pide por partes.
    enlace: (credenciales: string, id: string) =>
      pedir<{ url: string }>(credenciales, "GET", `/archivos/${id}/enlace`).then((data) => data.url),
  },
  equipo: {
    listar: (credenciales: string) => pedir<{ equipo: Presencia[] }>(credenciales, "GET", "/equipo").then((data) => data.equipo),
    // Avisa si está en línea o se va. keepalive: llega aunque la pestaña se esté cerrando.
    avisar: (credenciales: string, activo: boolean) =>
      fetch(`${BASE}/yo/presencia`, {
        method: "POST",
        keepalive: true,
        headers: { Authorization: `Basic ${credenciales}`, "X-Cliente": CLIENTE, "Content-Type": "application/json" },
        body: JSON.stringify({ activo }),
      }).then(() => undefined),
  },
  seguimiento: {
    // Dónde anda y por dónde va su mouse; { lugar: null } al irse (keepalive: llega aunque la pestaña se esté cerrando).
    enviar: (credenciales: string, cuerpo: CuerpoSeguimiento, keepalive = false) =>
      fetch(`${BASE}/yo/seguimiento`, {
        method: "POST",
        keepalive,
        headers: { Authorization: `Basic ${credenciales}`, "X-Cliente": CLIENTE, "Content-Type": "application/json" },
        body: JSON.stringify(cuerpo),
      }).then(() => undefined),
  },
  notificaciones: {
    listar: (credenciales: string) =>
      pedir<{ notificaciones: Notificacion[]; no_leidas: number; sin_leer: SinLeer[] }>(credenciales, "GET", "/notificaciones"),
    // Sin ids marca todas.
    marcarLeidas: (credenciales: string, ids?: string[]) =>
      pedir<{ no_leidas: number }>(credenciales, "POST", "/notificaciones/leidas", ids ? { ids } : {}).then((data) => data.no_leidas),
    // Los de un pendiente, al abrirlo.
    leerPendiente: (credenciales: string, pendienteId: string) =>
      pedir<{ no_leidas: number }>(credenciales, "POST", "/notificaciones/leidas", { pendiente_id: pendienteId }).then((data) => data.no_leidas),
  },
  organizaciones: {
    listar: (credenciales: string) =>
      pedir<{ organizaciones: Organizacion[] }>(credenciales, "GET", "/organizaciones").then((data) => data.organizaciones),
    crear: (credenciales: string, datos: { nombre: string; color: string; compartida: boolean }) =>
      pedir<{ organizacion: Organizacion; proyecto: Proyecto }>(credenciales, "POST", "/organizaciones", datos),
    actualizar: (credenciales: string, id: string, cambios: Partial<Pick<Organizacion, "nombre" | "color" | "compartida" | "solo_involucrados" | "miembros">>) =>
      pedir<{ organizacion: Organizacion }>(credenciales, "PATCH", `/organizaciones/${id}`, cambios).then((data) => data.organizacion),
    borrar: (credenciales: string, id: string) => pedir<{ ok: true }>(credenciales, "DELETE", `/organizaciones/${id}`),
  },
  areas: {
    listar: (credenciales: string) => pedir<{ areas: Area[] }>(credenciales, "GET", "/areas").then((data) => data.areas),
    plantillas: (credenciales: string) =>
      pedir<{ plantillas: PlantillaDeTipos[] }>(credenciales, "GET", "/areas").then((data) => data.plantillas ?? []),
    // Sin plantilla, la que se llama como ella (Marketing, Operaciones…), si hay.
    crear: (credenciales: string, datos: { nombre: string; color?: string; plantilla?: string; miembros?: string[] }) =>
      pedir<{ area: Area }>(credenciales, "POST", "/areas", datos).then((data) => data.area),
    actualizar: (credenciales: string, id: string, cambios: Partial<Pick<Area, "nombre" | "color" | "miembros">>) =>
      pedir<{ area: Area }>(credenciales, "PATCH", `/areas/${id}`, cambios).then((data) => data.area),
    borrar: (credenciales: string, id: string) => pedir<{ ok: true }>(credenciales, "DELETE", `/areas/${id}`),
    // Los tipos de un área: cada cambio devuelve el área con todos los suyos. Borrar uno se lo quita a sus pendientes.
    tipos: {
      crear: (credenciales: string, areaId: string, datos: { clave: string; descripcion?: string | null; color?: string } | { plantilla: string }) =>
        pedir<{ area: Area }>(credenciales, "POST", `/areas/${areaId}/tipos`, datos).then((data) => data.area),
      actualizar: (credenciales: string, areaId: string, tipoId: string, cambios: Partial<Pick<TipoDeArea, "clave" | "descripcion" | "color">>) =>
        pedir<{ area: Area }>(credenciales, "PATCH", `/areas/${areaId}/tipos/${tipoId}`, cambios).then((data) => data.area),
      borrar: (credenciales: string, areaId: string, tipoId: string) =>
        pedir<{ area: Area }>(credenciales, "DELETE", `/areas/${areaId}/tipos/${tipoId}`).then((data) => data.area),
    },
  },
  buzon: {
    listar: (credenciales: string) => pedir<{ conversaciones: Conversacion[] }>(credenciales, "GET", "/buzon").then((data) => data.conversaciones),
    // Los últimos mensajes, o los anteriores a `antes`.
    abrir: (credenciales: string, id: string, antes?: string) =>
      pedir<{ conversacion: Conversacion; mensajes: MensajeBuzon[]; hay_mas: boolean; ia: { paso: string | null } | null }>(
        credenciales,
        "GET",
        `/buzon/${id}${antes ? `?antes=${encodeURIComponent(antes)}` : ""}`
      ),
    crear: (credenciales: string, datos: NuevaConversacion) =>
      pedir<{ conversacion: Conversacion }>(credenciales, "POST", "/buzon", datos).then((data) => data.conversacion),
    enviar: (credenciales: string, id: string, texto: string, respuestaA?: string | null, archivos: string[] = []) =>
      pedir<{ mensaje: MensajeBuzon }>(credenciales, "POST", `/buzon/${id}/mensajes`, { texto, respuesta_a: respuestaA ?? null, archivos }).then(
        (data) => data.mensaje
      ),
    subir: subirAlBuzon,
    // Quitar un adjunto que se subió y al final no se envió.
    quitarArchivo: (credenciales: string, id: string) => pedir<{ ok: true }>(credenciales, "DELETE", `/buzon/archivos/${id}`),
    descargar: async (credenciales: string, id: string) => {
      let response: Response
      try {
        response = await fetch(urlDeArchivoDelBuzon(id), { headers: { Authorization: `Basic ${credenciales}` } })
      } catch {
        throw new ApiError("sin_conexion", 0)
      }
      if (!response.ok) throw new ApiError(response.status === 404 ? "not_found" : `http_${response.status}`, response.status)
      return response.blob()
    },
    // Un enlace que sirve sin contraseña por unas horas, para el <video>.
    enlace: (credenciales: string, id: string) => pedir<{ url: string }>(credenciales, "GET", `/buzon/archivos/${id}/enlace`).then((data) => data.url),
    borrar: (credenciales: string, mensajeId: string) => pedir<{ ok: true }>(credenciales, "DELETE", `/buzon/mensajes/${mensajeId}`),
    // null quita la que se había puesto.
    reaccionar: (credenciales: string, mensajeId: string, emoji: string | null) =>
      pedir<{ mensaje: MensajeBuzon }>(credenciales, "PUT", `/buzon/mensajes/${mensajeId}/reaccion`, { emoji }).then((data) => data.mensaje),
    leida: (credenciales: string, id: string) => pedir<{ ok: true }>(credenciales, "POST", `/buzon/${id}/leida`),
    // Salirse de un grupo devuelve { ok: true } (ya no se ve).
    actualizar: (credenciales: string, id: string, cambios: CambiosConversacion) =>
      pedir<{ conversacion?: Conversacion; ok?: true }>(credenciales, "PATCH", `/buzon/${id}`, cambios).then((data) => data.conversacion ?? null),
    aPendiente: (credenciales: string, id: string, datos: { texto?: string; perfil_id?: string | null; proyecto_id?: string | null }) =>
      pedir<{ pendiente: Pendiente; conversacion: Conversacion }>(credenciales, "POST", `/buzon/${id}/pendiente`, datos),
  },
  anuncios: {
    listar: (credenciales: string) => pedir<{ anuncios: Anuncio[] }>(credenciales, "GET", "/anuncios").then((data) => data.anuncios),
    publicar: (credenciales: string, datos: { texto: string; areas: string[]; fijado: boolean }) =>
      pedir<{ anuncio: Anuncio }>(credenciales, "POST", "/anuncios", datos).then((data) => data.anuncio),
    actualizar: (credenciales: string, id: string, cambios: Partial<Pick<Anuncio, "texto" | "areas" | "fijado">>) =>
      pedir<{ anuncio: Anuncio }>(credenciales, "PATCH", `/anuncios/${id}`, cambios).then((data) => data.anuncio),
    borrar: (credenciales: string, id: string) => pedir<{ ok: true }>(credenciales, "DELETE", `/anuncios/${id}`),
    leidos: (credenciales: string, ids: string[]) => pedir<{ ok: true }>(credenciales, "POST", "/anuncios/leidos", { ids }),
  },
  checklists: {
    listar: (credenciales: string) => pedir<{ checklists: Checklist[] }>(credenciales, "GET", "/checklists").then((data) => data.checklists),
    crear: (credenciales: string, datos: CambiosChecklist & Pick<Checklist, "titulo" | "casillas">) =>
      pedir<{ checklist: Checklist }>(credenciales, "POST", "/checklists", datos).then((data) => data.checklist),
    actualizar: (credenciales: string, id: string, cambios: CambiosChecklist) =>
      pedir<{ checklist: Checklist }>(credenciales, "PATCH", `/checklists/${id}`, cambios).then((data) => data.checklist),
    borrar: (credenciales: string, id: string) => pedir<{ ok: true }>(credenciales, "DELETE", `/checklists/${id}`),
  },
  // Las casillas de un pendiente: cada cambio devuelve el pendiente como quedó (marcar la última lo pasa a Hecho).
  casillas: {
    agregar: (credenciales: string, pendienteId: string, texto: string) =>
      pedir<{ pendiente: Pendiente }>(credenciales, "POST", `/${pendienteId}/casillas`, { texto }).then((data) => data.pendiente),
    actualizar: (credenciales: string, id: string, cambios: { texto?: string; hecha?: boolean }) =>
      pedir<{ pendiente: Pendiente }>(credenciales, "PATCH", `/casillas/${id}`, cambios).then((data) => data.pendiente),
    borrar: (credenciales: string, id: string) =>
      pedir<{ pendiente: Pendiente }>(credenciales, "DELETE", `/casillas/${id}`).then((data) => data.pendiente),
  },
  memoria: {
    leer: (credenciales: string) => pedir<{ memoria: Memoria }>(credenciales, "GET", "/memoria").then((data) => data.memoria),
    // Sobre la versión que se leyó: si otro la cambió mientras tanto, falla con memoria_cambio.
    guardar: (credenciales: string, texto: string, version: number) =>
      pedir<{ memoria: Memoria }>(credenciales, "PUT", "/memoria", { texto, version }).then((data) => data.memoria),
  },
  memoriaDeIA: {
    leer: (credenciales: string) => pedir<{ memoria: MemoriaDeIA }>(credenciales, "GET", "/memoria/ia").then((data) => data.memoria),
    // Va a la privada de quien la escribe.
    anotar: (credenciales: string, texto: string) =>
      pedir<{ nota: NotaDeIA }>(credenciales, "POST", "/memoria/ia", { texto }).then((data) => data.nota),
    corregir: (credenciales: string, id: string, texto: string) =>
      pedir<{ nota: NotaDeIA }>(credenciales, "PATCH", `/memoria/ia/${id}`, { texto }).then((data) => data.nota),
    olvidar: (credenciales: string, id: string) => pedir<{ ok: true }>(credenciales, "DELETE", `/memoria/ia/${id}`),
  },
  etiquetas: {
    listar: (credenciales: string) =>
      pedir<{ etiquetas: Etiqueta[] }>(credenciales, "GET", "/etiquetas").then((data) => data.etiquetas),
    crear: (credenciales: string, datos: { nombre: string; color?: string }) =>
      pedir<{ etiqueta: Etiqueta }>(credenciales, "POST", "/etiquetas", datos).then((data) => data.etiqueta),
    actualizar: (credenciales: string, id: string, cambios: Partial<Pick<Etiqueta, "nombre" | "color">>) =>
      pedir<{ etiqueta: Etiqueta }>(credenciales, "PATCH", `/etiquetas/${id}`, cambios).then((data) => data.etiqueta),
    borrar: (credenciales: string, id: string) => pedir<{ ok: true }>(credenciales, "DELETE", `/etiquetas/${id}`),
  },
  ia: {
    leer: (credenciales: string) => pedir<{ ia: AjustesIA }>(credenciales, "GET", "/ia").then((data) => data.ia),
    guardar: (credenciales: string, cambios: CambiosIA) =>
      pedir<{ ia: AjustesIA }>(credenciales, "PUT", "/ia", cambios).then((data) => data.ia),
    // Con la clave guardada, o con una que se está escribiendo (va en el cuerpo y no se guarda).
    modelos: (credenciales: string, proveedor: ProveedorIA, clave?: string) =>
      pedir<{ modelos: ModeloIA[] }>(credenciales, "POST", "/ia/modelos", { proveedor, clave }).then((data) => data.modelos),
    // Propone pendientes a partir de un texto; no crea nada.
    // Las imágenes van en base64 dentro del JSON (sin el prefijo "data:…;base64,").
    // La IA puede tardar más de lo que el servidor web espera una respuesta (12 s): queda trabajando allá y se le
    // pregunta cada poco hasta que termina.
    // Con areaId (null: sin área), la IA usa los tipos de esa área; sin él, los del área de cada responsable.
    sugerir: async (credenciales: string, texto: string, proyectoId: string | null, imagenes: string[] = [], areaId?: string | null) => {
      const { trabajo } = await pedir<{ trabajo: string }>(credenciales, "POST", "/ia/sugerir?trabajo", {
        texto,
        proyecto_id: proyectoId,
        ...(areaId !== undefined && { area_id: areaId }),
        imagenes: imagenes.map((datos) => ({ datos })),
      })
      return (await esperarTrabajo<{ sugerencias: Sugerencia[] }>(credenciales, `/ia/sugerir/${trabajo}`)).sugerencias
    },
    // /recomendar: la IA lee el pendiente entero y deja en su chat cómo abordarlo, con acciones para hacer con un clic.
    // Tarda lo que la IA: como al sugerir, se le pregunta hasta que termina. Devuelve el mensaje de la IA.
    recomendar: async (credenciales: string, pendienteId: string) => {
      const { trabajo } = await pedir<{ trabajo: string }>(credenciales, "POST", `/${pendienteId}/recomendacion`)
      return (await esperarTrabajo<{ comentario: Comentario | null }>(credenciales, `/ia/sugerir/${trabajo}`)).comentario
    },
    // Un borrador (o lo que ya está escrito) bien redactado para el chat o la descripción de un pendiente.
    redactar: (credenciales: string, pendienteId: string, donde: "chat" | "descripcion", texto: string, opciones: OpcionesRedaccion = {}) =>
      pedir<{ redaccion: { texto: string } }>(credenciales, "POST", "/ia/redactar", {
        texto,
        donde,
        pendiente_id: pendienteId,
        ...opciones,
      }).then((data) => data.redaccion.texto),
  },
  proyectos: {
    listar: (credenciales: string) =>
      pedir<{ proyectos: Proyecto[] }>(credenciales, "GET", "/proyectos").then((data) => data.proyectos),
    crear: (credenciales: string, datos: { nombre: string; organizacion_id: string | null }) =>
      pedir<{ proyecto: Proyecto }>(credenciales, "POST", "/proyectos", datos).then((data) => data.proyecto),
    actualizar: (credenciales: string, id: string, cambios: Partial<Pick<Proyecto, "nombre" | "organizacion_id">>) =>
      pedir<{ proyecto: Proyecto }>(credenciales, "PATCH", `/proyectos/${id}`, cambios).then((data) => data.proyecto),
    borrar: (credenciales: string, id: string) => pedir<{ ok: true }>(credenciales, "DELETE", `/proyectos/${id}`),
  },
}
