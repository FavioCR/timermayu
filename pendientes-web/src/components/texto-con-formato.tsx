import { Fragment, type ReactNode } from "react"
import { Square, SquareCheck } from "lucide-react"
import { cn } from "cn"

// Markdown simple en los mensajes del chat (lo que escriben las IAs por el MCP, o quien quiera): **negrita**, _cursiva_,
// ~~tachado~~, `código`, bloques ```, listas (-, 1., - [ ] tareas), > citas, # títulos y [enlaces](url). Todo sale como
// elementos de React, nunca como HTML. Un salto de línea suelto se respeta, como en cualquier chat. Lo que no es
// formato (los enlaces sueltos y las @menciones) lo resuelve `hoja`.

type Hoja = (texto: string) => ReactNode

const ENLACE_SEGURO = /^(https?:\/\/|mailto:)/i

// Lo de una línea. Los lookbehind evitan que snake_case o 2*3*4 se vuelvan cursiva.
const EN_LINEA =
  /`([^`\n]+)`|\[([^\]\n]+)\]\(([^)\s]+)\)|\*\*(?=\S)(.+?)(?<=\S)\*\*|__(?=\S)(.+?)(?<=\S)__|~~(?=\S)(.+?)(?<=\S)~~|(?<![\p{L}\p{N}*\\])\*(?=[^\s*])(.+?)(?<=[^\s*])\*(?![\p{L}\p{N}*])|(?<![\p{L}\p{N}_\\])_(?=[^\s_])(.+?)(?<=[^\s_])_(?![\p{L}\p{N}_])/gu

function enLinea(texto: string, hoja: Hoja, codigo: string): ReactNode[] {
  const partes: ReactNode[] = []
  let desde = 0
  for (const m of texto.matchAll(EN_LINEA)) {
    const i = m.index
    if (i > desde) partes.push(<Fragment key={`t${desde}`}>{hoja(texto.slice(desde, i))}</Fragment>)
    const [completo, enCodigo, etiqueta, url, negrita, negrita2, tachado, cursiva, cursiva2] = m
    if (enCodigo !== undefined) {
      partes.push(
        <code key={i} className={cn("rounded px-1 py-px font-mono text-[0.85em]", codigo)}>
          {enCodigo}
        </code>
      )
    } else if (etiqueta !== undefined) {
      partes.push(
        ENLACE_SEGURO.test(url) ? (
          <a key={i} href={url} target="_blank" rel="noopener noreferrer" className="break-words underline underline-offset-2">
            {enLinea(etiqueta, (t) => t, codigo)}
          </a>
        ) : (
          <Fragment key={i}>{hoja(completo)}</Fragment>
        )
      )
    } else if (negrita !== undefined || negrita2 !== undefined) {
      partes.push(<strong key={i}>{enLinea(negrita ?? negrita2, hoja, codigo)}</strong>)
    } else if (tachado !== undefined) {
      partes.push(<s key={i}>{enLinea(tachado, hoja, codigo)}</s>)
    } else {
      partes.push(<em key={i}>{enLinea(cursiva ?? cursiva2, hoja, codigo)}</em>)
    }
    desde = i + completo.length
  }
  if (desde < texto.length) partes.push(<Fragment key={`t${desde}`}>{hoja(texto.slice(desde))}</Fragment>)
  return partes
}

const VALLA = /^\s*(```|~~~)/
const TITULO = /^\s{0,3}(#{1,6})\s+(.+?)\s*#*\s*$/
const CITA = /^\s{0,3}>\s?/
const ITEM = /^(\s*)([-*+]|\d{1,9}[.)])\s+(.*)$/
const LINEA_HORIZONTAL = /^\s{0,3}([-*_])(\s*\1){2,}\s*$/
const TAREA = /^\[([ xX])\]\s+/
const LENGUAJE = /^[\w+#.-]+$/

const empiezaBloque = (linea: string) => VALLA.test(linea) || TITULO.test(linea) || CITA.test(linea) || ITEM.test(linea) || LINEA_HORIZONTAL.test(linea)

function bloques(texto: string, hoja: Hoja, codigo: string): ReactNode[] {
  const lineas = texto.replace(/\r\n?/g, "\n").split("\n")
  const salida: ReactNode[] = []
  let i = 0
  while (i < lineas.length) {
    const linea = lineas[i]
    const clave = salida.length
    if (!linea.trim()) {
      i++
      continue
    }
    const valla = linea.match(VALLA)
    if (valla) {
      // ```js abre un bloque (la palabra es el lenguaje y no se muestra); ```algo``` en una línea es un bloque de una
      // línea, y lo que siga al cierre se sigue leyendo como texto.
      const marca = valla[1]
      const resto = linea.slice(linea.indexOf(marca) + marca.length)
      const dentro: string[] = []
      let despues = ""
      const cierre = resto.indexOf(marca)
      i++
      if (cierre >= 0) {
        dentro.push(resto.slice(0, cierre))
        despues = resto.slice(cierre + marca.length)
      } else {
        if (resto.trim() && !LENGUAJE.test(resto.trim())) dentro.push(resto)
        while (i < lineas.length) {
          const fin = lineas[i].indexOf(marca)
          if (fin < 0) {
            dentro.push(lineas[i++])
            continue
          }
          if (lineas[i].slice(0, fin).trim()) dentro.push(lineas[i].slice(0, fin))
          despues = lineas[i].slice(fin + marca.length)
          i++
          break
        }
      }
      if (despues.trim()) lineas.splice(i, 0, despues)
      salida.push(
        <pre key={clave} className={cn("m-0 overflow-x-auto rounded-md px-2 py-1.5 font-mono text-xs whitespace-pre", codigo)}>
          <code>{dentro.join("\n")}</code>
        </pre>
      )
      continue
    }
    const titulo = linea.match(TITULO)
    if (titulo) {
      salida.push(
        <p key={clave} className={cn("m-0 font-semibold", titulo[1].length <= 2 && "text-base")}>
          {enLinea(titulo[2], hoja, codigo)}
        </p>
      )
      i++
      continue
    }
    if (LINEA_HORIZONTAL.test(linea)) {
      salida.push(<hr key={clave} className="my-1 border-current opacity-25" />)
      i++
      continue
    }
    if (CITA.test(linea)) {
      const dentro: string[] = []
      while (i < lineas.length && CITA.test(lineas[i])) dentro.push(lineas[i++].replace(CITA, ""))
      salida.push(
        <blockquote key={clave} className="m-0 flex flex-col gap-1 border-l-2 border-current/40 pl-2 opacity-90">
          {bloques(dentro.join("\n"), hoja, codigo)}
        </blockquote>
      )
      continue
    }
    if (ITEM.test(linea)) {
      const ordenada = /\d/.test(linea.match(ITEM)![2])
      const items: { sangria: number; texto: string }[] = []
      while (i < lineas.length) {
        const item = lineas[i].match(ITEM)
        if (item && /\d/.test(item[2]) === ordenada) {
          items.push({ sangria: item[1].replace(/\t/g, "  ").length, texto: item[3] })
        } else if (item || !lineas[i].trim() || !/^\s/.test(lineas[i]) || items.length === 0) {
          break
        } else {
          // Una línea con sangría sigue el ítem anterior.
          items[items.length - 1].texto += `\n${lineas[i].trim()}`
        }
        i++
      }
      const base = Math.min(...items.map((item) => item.sangria))
      const Lista = ordenada ? "ol" : "ul"
      const inicio = ordenada ? Number(linea.match(ITEM)![2].slice(0, -1)) : undefined
      salida.push(
        <Lista key={clave} start={inicio !== 1 ? inicio : undefined} className={cn("m-0 flex flex-col gap-0.5 pl-5", ordenada ? "list-decimal" : "list-disc")}>
          {items.map((item, n) => {
            const tarea = ordenada ? null : item.texto.match(TAREA)
            const nivel = Math.min(Math.floor((item.sangria - base) / 2), 4)
            const contenido = enLinea(tarea ? item.texto.replace(TAREA, "") : item.texto, hoja, codigo)
            return (
              <li
                key={n}
                className={cn("break-words whitespace-pre-wrap", tarea && "flex list-none items-start gap-1.5 -ml-5")}
                style={nivel ? { marginLeft: `${nivel * 1.25 - (tarea ? 1.25 : 0)}rem` } : undefined}
              >
                {tarea ? (
                  <>
                    {tarea[1] === " " ? (
                      <Square aria-label="Por hacer" className="mt-0.5 size-3.5 shrink-0 opacity-70" />
                    ) : (
                      <SquareCheck aria-label="Hecho" className="mt-0.5 size-3.5 shrink-0" />
                    )}
                    <span className={cn(tarea[1] !== " " && "line-through opacity-70")}>{contenido}</span>
                  </>
                ) : (
                  contenido
                )}
              </li>
            )
          })}
        </Lista>
      )
      continue
    }
    const parrafo: string[] = []
    while (i < lineas.length && lineas[i].trim() && (parrafo.length === 0 || !empiezaBloque(lineas[i]))) parrafo.push(lineas[i++])
    salida.push(
      <p key={clave} className="m-0 break-words whitespace-pre-wrap">
        {enLinea(parrafo.join("\n"), hoja, codigo)}
      </p>
    )
  }
  return salida
}

export function TextoConFormato({ texto, hoja, mio, className }: { texto: string; hoja: Hoja; mio: boolean; className?: string }) {
  const codigo = mio ? "bg-primary-foreground/15" : "bg-foreground/10"
  return <div className={cn("flex min-w-0 flex-col gap-1.5", className)}>{bloques(texto, hoja, codigo)}</div>
}
