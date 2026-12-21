import type { Actividad, Perfil } from "@/lib/api"
import { COLUMNAS } from "@/lib/estados"
import { sinFormato } from "@/lib/formato"

// "Favio", "Favio y Kenny", "Favio, Kenny y Junior".
export const unirNombres = (nombres: string[] = []) => new Intl.ListFormat("es", { type: "conjunction" }).format(nombres)

// Quién lo hizo: si fue un agente en su nombre, se dice.
export const autorDe = ({ autor, via }: { autor: string; via: string | null }) => (via ? `${autor} · vía agente` : autor)

const enUTC = (opciones: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("es", { day: "numeric", month: "short", timeZone: "UTC", ...opciones })
const corta = enUTC({})
const conAno = enUTC({ year: "numeric" })
// «16 dic» o «16 dic 2026» de un día AAAA-MM-DD.
export const diaCorto = (dia: string) => corta.format(new Date(`${dia}T12:00:00Z`))
export const diaConAno = (dia: string) => conAno.format(new Date(`${dia}T12:00:00Z`))

const nombreDeEstado = (estado: string | null | undefined) => COLUMNAS.find((columna) => columna.id === estado)?.name ?? estado ?? ""

// Lo que hizo el autor, para poner después de su nombre: "Diego" + " movió «Facturación» a Haciendo".
// Dentro del detalle de un pendiente (conTitulo false) no se repite su título.
// Con `yo`, lo que le toca a esa persona se dice en segunda persona ("te asignó").
export function describir(actividad: Actividad, { conTitulo = true, yo = null }: { conTitulo?: boolean; yo?: string | null } = {}) {
  const titulo = `«${actividad.texto_pendiente}»`
  const datos = actividad.datos ?? {}
  const aMi = (id: string | null | undefined) => Boolean(yo) && id === yo
  switch (actividad.tipo) {
    case "creado": {
      if (datos.checklist) {
        const deHoy = conTitulo ? `el checklist de hoy ${titulo}` : "el checklist de hoy"
        return aMi(datos.asignado_id) ? `te asignó ${deHoy}` : `programó ${deHoy}${datos.asignado ? ` para ${datos.asignado}` : ""}`
      }
      const base = conTitulo ? `creó ${titulo}` : "creó el pendiente"
      if (!datos.asignado) return base
      return aMi(datos.asignado_id) ? `${base} y te lo asignó` : `${base} y se lo asignó a ${datos.asignado}`
    }
    case "texto":
      return conTitulo ? `renombró «${datos.de}» a «${datos.a}»` : `cambió el título a «${datos.a}»`
    case "estado":
      // El padre pasa solo a Haciendo cuando empieza una de sus partes: quien la empezó no lo movió.
      if (datos.por_partes) return conTitulo ? `empezó una parte de ${titulo}, que pasó a Haciendo` : "empezó una de sus partes: pasó a Haciendo"
      return conTitulo ? `movió ${titulo} a ${nombreDeEstado(datos.a)}` : `lo movió a ${nombreDeEstado(datos.a)}`
    case "asignado":
      if (!datos.a) return conTitulo ? `dejó ${titulo} sin asignar` : "lo dejó sin asignar"
      if (aMi(datos.a_id)) return conTitulo ? `te asignó ${titulo}` : "te lo asignó"
      return conTitulo ? `asignó ${titulo} a ${datos.a}` : `se lo asignó a ${datos.a}`
    case "proyecto":
      if (!datos.a) return conTitulo ? `quitó ${titulo} de ${datos.de}` : `lo quitó de ${datos.de}`
      return conTitulo ? `movió ${titulo} a ${datos.a}` : `lo movió a ${datos.a}`
    case "descripcion":
      if (yo && datos.menciones?.includes(yo)) return conTitulo ? `te mencionó en la descripción de ${titulo}` : "te mencionó en la descripción"
      return conTitulo ? `editó la descripción de ${titulo}` : "editó la descripción"
    case "recomendacion_ia":
      return conTitulo ? `recomendó cómo abordar ${titulo}` : "recomendó cómo abordarlo"
    case "parte":
      if (datos.quitada) return conTitulo ? `sacó #${datos.numero} de las partes de ${titulo}` : `sacó #${datos.numero} de sus partes`
      return conTitulo ? `agregó #${datos.numero} como parte de ${titulo}` : `agregó #${datos.numero} como parte`
    case "partes_terminadas": {
      const listas = datos.total === 1 ? "su parte está hecha" : `sus ${datos.total} partes están hechas`
      return conTitulo
        ? `terminó la última parte de ${titulo}: ${listas}, ya se puede cerrar`
        : `terminó la última parte: ${listas}, ya se puede cerrar`
    }
    case "ya_te_toca": {
      const listo = datos.numero ? `terminó #${datos.numero}, lo último que esperaba` : "ya no espera a nadie"
      // Si no tiene responsable, el aviso le llega a quien lleva el trabajo, para que lo asigne.
      const empezar = datos.sin_responsable ? "ya se puede empezar y no tiene responsable" : "ya se puede empezar"
      if (!datos.numero) return conTitulo ? `${titulo} ${listo}: ${empezar}` : `${listo}: ${empezar}`
      return conTitulo ? `${listo} ${titulo}: ${empezar}` : `${listo}: ${empezar}`
    }
    case "espera": {
      const numeros = (lista: (string | number)[] = []) => unirNombres(lista.map((numero) => `#${numero}`)) || "otro pendiente"
      const partes = [
        (datos.agregadas?.length || !datos.quitadas?.length) && `puso que espera a ${numeros(datos.agregadas)}`,
        datos.quitadas?.length && `quitó que espera a ${numeros(datos.quitadas)}`,
      ].filter(Boolean)
      return `${partes.join(" y ")}${conTitulo ? ` en ${titulo}` : ""}`
    }
    case "fecha_limite":
      if (!datos.a) return conTitulo ? `le quitó la fecha límite a ${titulo}` : "le quitó la fecha límite"
      return conTitulo ? `puso ${titulo} para el ${diaCorto(datos.a)}` : `lo puso para el ${diaCorto(datos.a)}`
    case "aviso_ia": {
      const de = datos.de ?? "alguien"
      if (yo && datos.menciones?.includes(yo)) return conTitulo ? `te avisó de un mensaje de ${de} en ${titulo}` : `te avisó de un mensaje de ${de}`
      const a = unirNombres((datos.avisados ?? []).map((avisado) => avisado.nombre))
      return conTitulo ? `avisó a ${a} de un mensaje de ${de} en ${titulo}` : `avisó a ${a} de un mensaje de ${de}`
    }
    case "comentario": {
      if (yo && datos.respondido_id === yo) return conTitulo ? `te respondió en ${titulo}` : "te respondió"
      if (yo && datos.menciones?.includes(yo)) return conTitulo ? `te mencionó en ${titulo}` : "te mencionó"
      const archivos = datos.adjuntos?.length ?? 0
      if (!datos.extracto && archivos > 0) {
        const cuantos = archivos === 1 ? "un archivo" : `${archivos} archivos`
        return conTitulo ? `envió ${cuantos} en ${titulo}` : `envió ${cuantos}`
      }
      return conTitulo ? `comentó en ${titulo}` : "comentó"
    }
    case "traspaso": {
      // Si quien lo pasa es quien lo tenía y ya estaba hecho, terminó su parte.
      const termino = datos.estado === "hecho" && actividad.perfil_id !== null && actividad.perfil_id === datos.de_id ? "terminó su parte y " : ""
      if (aMi(datos.a_id)) return conTitulo ? `${termino}te pasó ${titulo}` : `${termino}te lo pasó`
      return conTitulo ? `${termino}le pasó ${titulo} a ${datos.a}` : `${termino}se lo pasó a ${datos.a}`
    }
    case "archivo":
      return conTitulo ? `adjuntó «${datos.nombre}» en ${titulo}` : `adjuntó «${datos.nombre}»`
    case "etiquetas": {
      const lista = (nombres: string[] = []) => nombres.map((nombre) => `«${nombre}»`).join(", ")
      const partes = [
        datos.agregadas?.length && `le puso ${lista(datos.agregadas)}`,
        datos.quitadas?.length && `le quitó ${lista(datos.quitadas)}`,
      ].filter(Boolean)
      return conTitulo ? `${partes.join(" y ")} a ${titulo}` : partes.join(" y ")
    }
    case "tipo":
      if (!datos.a) return conTitulo ? `le quitó el tipo a ${titulo}` : "le quitó el tipo"
      return conTitulo ? `marcó ${titulo} como ${datos.a}` : `lo marcó como ${datos.a}`
    case "aprobado":
      return conTitulo ? `aprobó ${titulo}` : "aprobó la funcionalidad"
    case "aprobacion_quitada":
      return conTitulo ? `quitó su aprobación de ${titulo}` : "quitó su aprobación"
    case "rebotado":
      return conTitulo ? `rebotó ${titulo} a Haciendo` : "lo rebotó a Haciendo"
    case "revision":
      if (yo && datos.revisores_ids?.includes(yo)) return conTitulo ? `te pidió revisar ${titulo}` : "te pidió revisarlo"
      return conTitulo ? `le pidió revisar ${titulo} a ${unirNombres(datos.revisores)}` : `le pidió revisarlo a ${unirNombres(datos.revisores)}`
    case "revisores": {
      if (yo && datos.agregados_ids?.includes(yo)) return conTitulo ? `te puso como revisor de ${titulo}` : "te puso como revisor"
      const partes = [
        datos.agregados?.length && `puso a ${unirNombres(datos.agregados)}`,
        datos.quitados?.length && `quitó a ${unirNombres(datos.quitados)}`,
      ].filter(Boolean)
      return `${partes.join(" y ")} como revisores${conTitulo ? ` de ${titulo}` : ""}`
    }
    case "revisado":
      return conTitulo ? `revisó ${titulo}` : "lo revisó"
    case "borrado":
      return `borró ${titulo}`
    case "observaciones":
      return conTitulo ? `${observacionesDeIA(datos)} en ${titulo}` : observacionesDeIA(datos)
    case "observacion": {
      const que =
        {
          derivada: `creó #${datos.numero} con una observación`,
          descartada: "descartó una observación",
          resuelta: "marcó como hecha una observación",
          reabierta: "reabrió una observación",
        }[datos.accion as string] ?? "cambió una observación"
      return conTitulo ? `${que} de ${titulo}` : que
    }
    case "area":
      if (!datos.a) return conTitulo ? `quitó ${titulo} del área ${datos.de}` : `lo quitó del área ${datos.de}`
      return conTitulo ? `pasó ${titulo} al área ${datos.a}` : `lo pasó al área ${datos.a}`
    case "anuncio":
      return `publicó un anuncio${datos.area ? ` para ${datos.area}` : ""}: ${titulo}`
    case "casilla":
      return `${datos.hecha ? "marcó" : "desmarcó"} «${datos.texto}»${conTitulo ? ` en ${titulo}` : ""}`
    case "urgente":
      return datos.urgente ? `marcó como urgente ${conTitulo ? titulo : "el pendiente"}` : `quitó lo urgente${conTitulo ? ` de ${titulo}` : ""}`
    case "urgente_sin_cumplir":
      return `sin cumplir${conTitulo ? `: ${titulo}` : ""} (hace ${datos.horas} h)`
    case "checklist_sin_terminar":
      return `falta terminar${conTitulo ? ` ${titulo}` : ""}: ${datos.hechas} de ${datos.total} casillas`
    case "recordatorio":
      return conTitulo ? `para ${titulo}: ya es la hora` : "sonó: ya es la hora"
    case "recordar":
      return datos.en
        ? `programó un recordatorio${conTitulo ? ` para ${titulo}` : ""} (${fechaCompleta.format(new Date(datos.en))})`
        : `quitó el recordatorio${conTitulo ? ` de ${titulo}` : ""}`
    case "incumplido": {
      const faltan = unirNombres((datos.faltan ?? []).map((texto) => `«${texto}»`))
      return `marcó como incumplido ${conTitulo ? titulo : "el checklist"}${datos.responsable ? ` de ${datos.responsable}` : ""}: faltó ${faltan}`
    }
  }
}

// Lo que anotó la IA al leer el chat de un pendiente en Hecho: "anotó 2 observaciones y reabrió una".
function observacionesDeIA({ nuevas = [], reabiertas = [], resueltas = [] }: { nuevas?: string[]; reabiertas?: string[]; resueltas?: string[] }) {
  const cuantas = (lista: string[], una: string, varias: string) => (lista.length === 1 ? una : `${lista.length} ${varias}`)
  const partes = [
    nuevas.length > 0 && `anotó ${cuantas(nuevas, "una observación", "observaciones")}`,
    reabiertas.length > 0 && `reabrió ${cuantas(reabiertas, "una observación", "observaciones")}`,
    resueltas.length > 0 && `dio por ${resueltas.length === 1 ? "resuelta una observación" : `resueltas ${resueltas.length} observaciones`}`,
  ].filter((parte): parte is string => Boolean(parte))
  return partes.length > 0 ? unirNombres(partes) : "revisó las observaciones"
}

// Lo que se muestra debajo de la frase: el texto del mensaje (y sus archivos) o la nota de un traspaso, un rebote o un pedido
// de revisión.
export function detalleDe(actividad: Actividad) {
  const datos = actividad.datos ?? {}
  const archivos = datos.adjuntos?.length ? `📎 ${datos.adjuntos.join(", ")}` : null
  const observaciones =
    actividad.tipo === "observaciones"
      ? [...(datos.nuevas ?? []), ...(datos.reabiertas ?? [])].map((titulo: string) => `• ${titulo}`).join("\n")
      : actividad.tipo === "observacion"
        ? datos.titulo
        : null
  // De un aviso de la IA, por qué le toca a cada quien.
  const faltan = actividad.tipo === "checklist_sin_terminar" && datos.faltan?.length ? `Falta: ${datos.faltan.join(", ")}` : null
  const motivos = actividad.tipo === "aviso_ia" ? (datos.avisados ?? []).map((avisado) => `${avisado.nombre}: ${avisado.motivo}`).join("\n") : null
  return [(datos.extracto && sinFormato(datos.extracto)) || datos.nota, faltan, motivos, observaciones, archivos].filter(Boolean).join("\n") || null
}

const relativo = new Intl.RelativeTimeFormat("es", { numeric: "auto" })
const fechaCorta = new Intl.DateTimeFormat("es", { day: "numeric", month: "short" })
const fechaDia = new Intl.DateTimeFormat("es", { weekday: "long", day: "numeric", month: "long" })
export const fechaCompleta = new Intl.DateTimeFormat("es", { dateStyle: "long", timeStyle: "short" })

export function haceCuanto(iso: string, ahora = Date.now()) {
  const segundos = Math.round((new Date(iso).getTime() - ahora) / 1000)
  if (Math.abs(segundos) < 45) return "ahora"
  const minutos = Math.round(segundos / 60)
  if (Math.abs(minutos) < 60) return relativo.format(minutos, "minute")
  const horas = Math.round(minutos / 60)
  if (Math.abs(horas) < 24) return relativo.format(horas, "hour")
  const dias = Math.round(horas / 24)
  if (Math.abs(dias) < 7) return relativo.format(dias, "day")
  return fechaCorta.format(new Date(iso))
}

// "Hoy", "Ayer" o "lunes, 19 de octubre", para agrupar el historial por día.
export function dia(iso: string) {
  const fecha = new Date(iso)
  const hoy = new Date()
  const ayer = new Date(hoy)
  ayer.setDate(hoy.getDate() - 1)
  if (fecha.toDateString() === hoy.toDateString()) return "Hoy"
  if (fecha.toDateString() === ayer.toDateString()) return "Ayer"
  const texto = fechaDia.format(fecha)
  return texto[0].toUpperCase() + texto.slice(1)
}

export function enlaceDePendiente(id: string) {
  return `${window.location.origin}${import.meta.env.BASE_URL}?p=${id}`
}

// El pendiente al que lleva un enlace de este mismo tablero (el de «Copiar enlace» o el «A partir de #12»); null si el
// enlace va a otro lado.
export function pendienteDeEnlace(href: string): string | null {
  try {
    const url = new URL(href, window.location.href)
    if (url.origin !== window.location.origin || url.pathname !== import.meta.env.BASE_URL) return null
    return url.searchParams.get("p")
  } catch {
    return null
  }
}

// Abre WhatsApp con el mensaje escrito. Sin teléfono guardado, WhatsApp deja elegir el chat.
export function enlaceWhatsApp({
  perfil,
  pendiente,
  proyecto,
  quien,
}: {
  perfil: Perfil
  pendiente: { id: string; texto: string }
  proyecto: string | null
  quien: string | null
}) {
  const asigno = quien ? `${quien} te asignó` : "te asignaron"
  const texto = `Hola ${perfil.nombre}, ${asigno} un pendiente: «${pendiente.texto}»${proyecto ? ` (${proyecto})` : ""}.\nÁbrelo aquí: ${enlaceDePendiente(pendiente.id)}`
  return `https://wa.me/${perfil.telefono ?? ""}?text=${encodeURIComponent(texto)}`
}
