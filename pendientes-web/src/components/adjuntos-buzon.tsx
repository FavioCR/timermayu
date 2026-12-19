import { useCallback, useEffect, useRef, useState, type PointerEvent } from "react"
import { Check, Download, Eraser, LoaderCircle, Pencil, Plus, SendHorizontal, Trash2, Undo2, X } from "lucide-react"
import { toast } from "sonner"
import { cn } from "cn"

import { ICONOS, esImagenVisible } from "@/components/archivos"
import { CampoConEtiquetas } from "@/components/campo-etiquetas"
import { Button } from "@/components/ui/button"
import { api, urlDeArchivoDelBuzon, type ArchivoBuzon, type Pendiente, type Perfil } from "@/lib/api"
import { MAX_ADJUNTOS, abrirDelBuzon, esVideo, nuevoAdjunto, seVe, soltarAdjuntos, type Adjunto } from "@/lib/buzon"
import { claseDeArchivo, tamanoLegible } from "@/lib/archivos"

const MAX_MENSAJE = 4000
// Se marca con el lapicero lo que es imagen fija (un GIF perdería su animación).
const seMarca = (archivo: File) => /^image\/(png|jpeg|webp)$/.test(archivo.type)

function IconoDeArchivo({ nombre, tipo, className }: { nombre: string; tipo: string; className?: string }) {
  const Icono = ICONOS[claseDeArchivo(nombre, tipo)]
  return <Icono className={className} />
}

// Antes de enviar, como en WhatsApp: lo elegido en grande, debajo las miniaturas (para cambiar de una a otra, quitar o
// sumar más) y un comentario que va con el mensaje. Las imágenes se pueden marcar con el lapicero.
export function VistaPreviaAdjuntos({
  adjuntos,
  onCambiar,
  onCancelar,
  onEnviar,
  avance,
  textoInicial,
  personas,
  pendientes,
  conIA,
  arriba,
}: {
  adjuntos: Adjunto[]
  onCambiar: (adjuntos: Adjunto[]) => void
  onCancelar: () => void
  onEnviar: (texto: string) => void
  // Mientras se suben: de 0 a 1 (null: todavía no se envió).
  avance: number | null
  textoInicial: string
  // A quiénes se puede mencionar y qué pendientes enlazar en el comentario.
  personas: Perfil[]
  pendientes: Map<number, Pendiente>
  conIA: boolean
  // A quién se le manda o a qué se responde.
  arriba?: string
}) {
  const [elegido, setElegido] = useState(adjuntos[0]?.clave ?? null)
  const [texto, setTexto] = useState(textoInicial)
  const [marcando, setMarcando] = useState(false)
  const selector = useRef<HTMLInputElement>(null)
  const actual = adjuntos.find((adjunto) => adjunto.clave === elegido) ?? adjuntos[0]
  const enviando = avance !== null

  const agregar = (archivos: FileList | File[]) => {
    const nuevos = [...archivos].slice(0, MAX_ADJUNTOS - adjuntos.length).map(nuevoAdjunto)
    if (archivos.length > nuevos.length) toast.error(`Van hasta ${MAX_ADJUNTOS} archivos por mensaje.`)
    if (nuevos.length === 0) return
    onCambiar([...adjuntos, ...nuevos])
    setElegido(nuevos[0].clave)
  }
  const quitar = (clave: string) => {
    const quitado = adjuntos.find((adjunto) => adjunto.clave === clave)
    if (quitado) soltarAdjuntos([quitado])
    const quedan = adjuntos.filter((adjunto) => adjunto.clave !== clave)
    if (quedan.length === 0) return onCancelar()
    if (clave === actual?.clave) setElegido(quedan[0].clave)
    onCambiar(quedan)
  }
  const marcado = (archivo: File) => {
    if (!actual) return
    soltarAdjuntos([actual])
    onCambiar(adjuntos.map((adjunto) => (adjunto.clave === actual.clave ? { ...nuevoAdjunto(archivo), clave: actual.clave } : adjunto)))
    setMarcando(false)
  }
  const enviar = () => !enviando && texto.length <= MAX_MENSAJE && onEnviar(texto.trim())

  if (!actual) return null
  return (
    <div
      data-vista-previa
      className="absolute inset-0 z-10 flex flex-col bg-background"
      onPaste={(event) => {
        if (event.clipboardData.files.length === 0) return
        event.preventDefault()
        agregar(event.clipboardData.files)
      }}
    >
      <div className="flex min-h-14 items-center gap-2 border-b px-3 py-2">
        <Button variant="ghost" size="icon-sm" onClick={onCancelar} disabled={enviando} aria-label="Cancelar y no enviar">
          <X />
        </Button>
        <div className="flex min-w-0 flex-1 flex-col">
          <span className="truncate text-sm font-medium">{actual.archivo.name}</span>
          <span className="truncate text-xs text-muted-foreground">
            {tamanoLegible(actual.archivo.size)}
            {arriba && ` · ${arriba}`}
          </span>
        </div>
        {seMarca(actual.archivo) && !marcando && (
          <Button variant="outline" size="sm" onClick={() => setMarcando(true)} disabled={enviando}>
            <Pencil /> Marcar
          </Button>
        )}
        {!marcando && (
          <Button variant="ghost" size="icon-sm" onClick={() => quitar(actual.clave)} disabled={enviando} aria-label={`Quitar ${actual.archivo.name}`}>
            <Trash2 />
          </Button>
        )}
      </div>

      {marcando ? (
        <MarcarImagen key={actual.clave} archivo={actual.archivo} onListo={marcado} onCancelar={() => setMarcando(false)} />
      ) : (
        <>
          <div className="flex min-h-0 flex-1 items-center justify-center bg-muted/50 p-4">
            {actual.url && seVe(actual.archivo) ? (
              <img src={actual.url} alt={actual.archivo.name} className="max-h-full max-w-full rounded-md object-contain shadow-sm" />
            ) : actual.url && esVideo(actual.archivo) ? (
              <video src={actual.url} controls className="max-h-full max-w-full rounded-md" />
            ) : (
              <div className="flex flex-col items-center gap-3 rounded-xl border bg-card px-10 py-8 text-center shadow-sm">
                <IconoDeArchivo nombre={actual.archivo.name} tipo={actual.archivo.type} className="size-14 text-muted-foreground" />
                <span className="max-w-64 truncate font-medium">{actual.archivo.name}</span>
                <span className="text-xs text-muted-foreground">{tamanoLegible(actual.archivo.size)} · sin vista previa</span>
              </div>
            )}
          </div>
          <div className="flex flex-col gap-2 border-t px-3 py-2.5">
            <div className="flex items-end gap-2">
              <CampoConEtiquetas
                value={texto}
                onTexto={setTexto}
                onEnviar={enviar}
                personas={personas}
                pendientes={pendientes}
                conIA={conIA}
                maxLength={MAX_MENSAJE}
                rows={1}
                autoFocus
                disabled={enviando}
                placeholder="Agrega un comentario…"
                aria-label="Comentario"
                className="max-h-32 min-h-10 resize-none"
              />
              <Button size="icon" onClick={enviar} disabled={enviando} aria-label={adjuntos.length === 1 ? "Enviar el adjunto" : `Enviar los ${adjuntos.length} adjuntos`} className="size-10 rounded-full">
                {enviando ? <LoaderCircle className="animate-spin" /> : <SendHorizontal />}
              </Button>
            </div>
            <div className="flex items-center gap-2 overflow-x-auto pb-1" role="list" aria-label="Lo que vas a enviar">
              {adjuntos.map((adjunto) => (
                <div key={adjunto.clave} role="listitem" className="group relative shrink-0">
                  <button
                    type="button"
                    onClick={() => setElegido(adjunto.clave)}
                    aria-label={`Ver ${adjunto.archivo.name}`}
                    aria-current={adjunto.clave === actual.clave ? "true" : undefined}
                    className={cn(
                      "flex size-14 items-center justify-center overflow-hidden rounded-lg border-2 bg-muted outline-none focus-visible:ring-2 focus-visible:ring-ring",
                      adjunto.clave === actual.clave ? "border-primary" : "border-transparent"
                    )}
                  >
                    {adjunto.url && seVe(adjunto.archivo) ? (
                      <img src={adjunto.url} alt="" className="size-full object-cover" />
                    ) : (
                      <IconoDeArchivo nombre={adjunto.archivo.name} tipo={adjunto.archivo.type} className="size-6 text-muted-foreground" />
                    )}
                  </button>
                  {!enviando && (
                    <button
                      type="button"
                      onClick={() => quitar(adjunto.clave)}
                      aria-label={`Quitar ${adjunto.archivo.name}`}
                      className="absolute -top-1.5 -right-1.5 hidden size-5 items-center justify-center rounded-full bg-foreground text-background group-hover:flex focus-visible:flex [@media(hover:none)]:flex"
                    >
                      <X className="size-3" />
                    </button>
                  )}
                </div>
              ))}
              {adjuntos.length < MAX_ADJUNTOS && !enviando && (
                <button
                  type="button"
                  onClick={() => selector.current?.click()}
                  aria-label="Agregar más archivos"
                  className="flex size-14 shrink-0 items-center justify-center rounded-lg border-2 border-dashed text-muted-foreground outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring"
                >
                  <Plus className="size-5" />
                </button>
              )}
              <input
                ref={selector}
                type="file"
                multiple
                hidden
                onChange={(event) => {
                  if (event.target.files) agregar(event.target.files)
                  event.target.value = ""
                }}
              />
            </div>
          </div>
        </>
      )}
      {enviando && (
        <div className="absolute inset-x-0 top-0 h-1 bg-muted" role="progressbar" aria-valuenow={Math.round(avance * 100)} aria-label="Enviando">
          <div className="h-full bg-primary transition-[width]" style={{ width: `${Math.round(avance * 100)}%` }} />
        </div>
      )}
    </div>
  )
}

type Punto = { x: number; y: number }
type Trazo = { color: string; ancho: number; puntos: Punto[] }
const COLORES = ["#ef4444", "#f59e0b", "#22c55e", "#3b82f6", "#ffffff", "#111827"]
// Grosor en la pantalla (en px), sea cual sea el tamaño de la imagen.
const GROSORES = [3, 6, 12]
const LADO_MAXIMO = 2400

function trazar(contexto: CanvasRenderingContext2D, { color, ancho, puntos }: Trazo) {
  contexto.strokeStyle = color
  contexto.fillStyle = color
  contexto.lineWidth = ancho
  contexto.lineCap = "round"
  contexto.lineJoin = "round"
  if (puntos.length === 1) {
    contexto.beginPath()
    contexto.arc(puntos[0].x, puntos[0].y, ancho / 2, 0, Math.PI * 2)
    contexto.fill()
    return
  }
  contexto.beginPath()
  contexto.moveTo(puntos[0].x, puntos[0].y)
  // Por el medio de cada par de puntos: la línea sale suave aunque el mouse mande pocos puntos.
  for (let i = 1; i < puntos.length - 1; i++) {
    const medio = { x: (puntos[i].x + puntos[i + 1].x) / 2, y: (puntos[i].y + puntos[i + 1].y) / 2 }
    contexto.quadraticCurveTo(puntos[i].x, puntos[i].y, medio.x, medio.y)
  }
  const ultimo = puntos[puntos.length - 1]
  contexto.lineTo(ultimo.x, ultimo.y)
  contexto.stroke()
}

// Marcar una imagen con el lapicero antes de enviarla: color, grosor, deshacer y borrar todo. Al terminar queda una
// imagen nueva (PNG) con las marcas, que reemplaza a la original.
function MarcarImagen({ archivo, onListo, onCancelar }: { archivo: File; onListo: (archivo: File) => void; onCancelar: () => void }) {
  const lienzo = useRef<HTMLCanvasElement>(null)
  const [imagen, setImagen] = useState<ImageBitmap | null>(null)
  const [trazos, setTrazos] = useState<Trazo[]>([])
  const enCurso = useRef<Trazo | null>(null)
  const [color, setColor] = useState(COLORES[0])
  const [grosor, setGrosor] = useState(1)
  const [guardando, setGuardando] = useState(false)
  const alFallar = useRef(onCancelar)
  useEffect(() => {
    alFallar.current = onCancelar
  }, [onCancelar])

  useEffect(() => {
    let vigente = true
    createImageBitmap(archivo).then(
      (bitmap) => (vigente ? setImagen(bitmap) : bitmap.close()),
      () => {
        toast.error("No se pudo abrir la imagen para marcarla.")
        alFallar.current()
      }
    )
    return () => {
      vigente = false
    }
  }, [archivo])
  useEffect(() => () => imagen?.close(), [imagen])

  // La imagen (achicada si es enorme) y encima las marcas; la que se está haciendo, también.
  const dibujar = useCallback(() => {
    const canvas = lienzo.current
    const contexto = canvas?.getContext("2d")
    if (!canvas || !contexto || !imagen) return
    const escala = Math.min(1, LADO_MAXIMO / Math.max(imagen.width, imagen.height))
    const ancho = Math.round(imagen.width * escala)
    const alto = Math.round(imagen.height * escala)
    if (canvas.width !== ancho || canvas.height !== alto) {
      canvas.width = ancho
      canvas.height = alto
    }
    contexto.clearRect(0, 0, canvas.width, canvas.height)
    contexto.drawImage(imagen, 0, 0, canvas.width, canvas.height)
    for (const trazo of trazos) trazar(contexto, trazo)
    if (enCurso.current) trazar(contexto, enCurso.current)
  }, [imagen, trazos])
  useEffect(dibujar, [dibujar])

  const punto = (event: PointerEvent<HTMLCanvasElement>): Punto => {
    const caja = event.currentTarget.getBoundingClientRect()
    return {
      x: ((event.clientX - caja.left) * event.currentTarget.width) / caja.width,
      y: ((event.clientY - caja.top) * event.currentTarget.height) / caja.height,
    }
  }

  async function listo() {
    const canvas = lienzo.current
    if (!canvas) return
    if (trazos.length === 0) return onCancelar()
    setGuardando(true)
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/png"))
    setGuardando(false)
    if (!blob) return toast.error("No se pudo guardar la imagen marcada.")
    const base = archivo.name.replace(/\.[^.]*$/, "") || "imagen"
    onListo(new File([blob], `${base.replace(/-marcada$/, "")}-marcada.png`, { type: "image/png" }))
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 items-center justify-center bg-neutral-900 p-4">
        {!imagen && <LoaderCircle className="size-6 animate-spin text-neutral-400" />}
        <canvas
          ref={lienzo}
          aria-label="Imagen para marcar: dibuja encima con el lapicero"
          className={cn("max-h-full max-w-full cursor-crosshair touch-none rounded-sm shadow-lg", !imagen && "hidden")}
          onPointerDown={(event) => {
            if (event.button !== 0) return
            event.currentTarget.setPointerCapture(event.pointerId)
            const caja = event.currentTarget.getBoundingClientRect()
            enCurso.current = { color, ancho: (GROSORES[grosor] * event.currentTarget.width) / caja.width, puntos: [punto(event)] }
            dibujar()
          }}
          onPointerMove={(event) => {
            if (!enCurso.current) return
            enCurso.current.puntos.push(punto(event))
            dibujar()
          }}
          onPointerUp={() => {
            const trazo = enCurso.current
            enCurso.current = null
            if (trazo) setTrazos((actuales) => [...actuales, trazo])
          }}
          onPointerCancel={() => {
            enCurso.current = null
            dibujar()
          }}
        />
      </div>
      <div className="flex flex-wrap items-center gap-3 border-t px-3 py-2.5">
        <div className="flex items-center gap-1.5" role="radiogroup" aria-label="Color">
          {COLORES.map((opcion) => (
            <button
              key={opcion}
              type="button"
              role="radio"
              aria-checked={color === opcion}
              aria-label={`Color ${opcion}`}
              onClick={() => setColor(opcion)}
              className={cn(
                "size-6 rounded-full border outline-none focus-visible:ring-2 focus-visible:ring-ring",
                color === opcion && "ring-2 ring-primary ring-offset-2 ring-offset-background"
              )}
              style={{ backgroundColor: opcion }}
            />
          ))}
        </div>
        <div className="flex items-center gap-1" role="radiogroup" aria-label="Grosor">
          {GROSORES.map((ancho, indice) => (
            <button
              key={ancho}
              type="button"
              role="radio"
              aria-checked={grosor === indice}
              aria-label={["Fino", "Medio", "Grueso"][indice]}
              onClick={() => setGrosor(indice)}
              className={cn("flex size-7 items-center justify-center rounded-md outline-none hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring", grosor === indice && "bg-accent")}
            >
              <span className="rounded-full" style={{ width: ancho + 2, height: ancho + 2, backgroundColor: color }} />
            </button>
          ))}
        </div>
        <div className="flex items-center gap-1">
          <Button variant="ghost" size="icon-sm" onClick={() => setTrazos((actuales) => actuales.slice(0, -1))} disabled={trazos.length === 0} aria-label="Deshacer">
            <Undo2 />
          </Button>
          <Button variant="ghost" size="icon-sm" onClick={() => setTrazos([])} disabled={trazos.length === 0} aria-label="Borrar todas las marcas">
            <Eraser />
          </Button>
        </div>
        <div className="ml-auto flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={onCancelar}>
            Cancelar
          </Button>
          <Button size="sm" onClick={listo} disabled={guardando || !imagen}>
            <Check /> Listo
          </Button>
        </div>
      </div>
    </div>
  )
}

// Una imagen de un mensaje: se baja con la contraseña y se muestra desde un blob (que queda guardado).
function ImagenDelBuzon({
  credenciales,
  archivo,
  className,
  sola = false,
  onAbrir,
}: {
  credenciales: string
  archivo: ArchivoBuzon
  className?: string
  // Una foto sola se ve entera, a su tamaño; en mosaico, recortada en cuadrado.
  sola?: boolean
  onAbrir: () => void
}) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let vigente = true
    api.urlDeImagen(credenciales, urlDeArchivoDelBuzon(archivo.id)).then(
      (blob) => vigente && setUrl(blob),
      () => {}
    )
    return () => {
      vigente = false
    }
  }, [credenciales, archivo.id])
  return (
    <button
      type="button"
      onClick={onAbrir}
      aria-label={`Ver la imagen ${archivo.nombre}`}
      title={`${archivo.nombre} · ${tamanoLegible(archivo.tamano)}`}
      className={cn(
        "block overflow-hidden rounded-xl bg-black/10 outline-none focus-visible:ring-2 focus-visible:ring-ring",
        !url && "animate-pulse",
        sola && !url && "h-48 w-72 max-w-full",
        className
      )}
    >
      {url && <img src={url} alt={archivo.nombre} className={sola ? "block max-h-80 w-auto max-w-full" : "size-full object-cover"} />}
    </button>
  )
}

// Un video o audio: se reproduce ahí mismo con un enlace firmado (el <video> no puede mandar la contraseña).
function MedioDelBuzon({ credenciales, archivo }: { credenciales: string; archivo: ArchivoBuzon }) {
  const [url, setUrl] = useState<string | null>(null)
  useEffect(() => {
    let vigente = true
    api.buzon.enlace(credenciales, archivo.id).then(
      (enlace) => vigente && setUrl(enlace),
      () => {}
    )
    return () => {
      vigente = false
    }
  }, [credenciales, archivo.id])
  if (archivo.tipo.startsWith("audio/")) return url ? <audio src={url} controls preload="metadata" className="w-64 max-w-full" /> : null
  return url ? (
    <video src={url} controls preload="metadata" className="max-h-72 w-72 max-w-full rounded-lg bg-black" />
  ) : (
    <div className="h-40 w-72 max-w-full animate-pulse rounded-lg bg-black/10" />
  )
}

// Los adjuntos dentro de una burbuja: las fotos en mosaico (como en WhatsApp: hasta 4, la última con «+N»), los videos y
// audios para reproducir ahí, y lo demás como una tarjeta que se abre o se descarga.
export function AdjuntosDeMensaje({
  credenciales,
  archivos,
  mio,
  onVerImagen,
}: {
  credenciales: string
  archivos: ArchivoBuzon[]
  mio: boolean
  onVerImagen: (id: string) => void
}) {
  const imagenes = archivos.filter(esImagenVisible)
  const medios = archivos.filter((archivo) => archivo.tipo.startsWith("video/") || archivo.tipo.startsWith("audio/"))
  const otros = archivos.filter((archivo) => !imagenes.includes(archivo) && !medios.includes(archivo))
  const mostradas = imagenes.slice(0, 4)
  return (
    <div className="flex flex-col gap-1.5">
      {imagenes.length === 1 && (
        <ImagenDelBuzon credenciales={credenciales} archivo={imagenes[0]} onAbrir={() => onVerImagen(imagenes[0].id)} sola />
      )}
      {imagenes.length > 1 && (
        <div className="grid w-72 max-w-full grid-cols-2 gap-1">
          {mostradas.map((archivo, indice) => {
            const resto = indice === 3 ? imagenes.length - 4 : 0
            return (
              <div key={archivo.id} className="relative aspect-square">
                <ImagenDelBuzon credenciales={credenciales} archivo={archivo} onAbrir={() => onVerImagen(archivo.id)} className="size-full" />
                {resto > 0 && (
                  <button
                    type="button"
                    onClick={() => onVerImagen(archivo.id)}
                    className="absolute inset-0 flex items-center justify-center rounded-lg bg-black/50 text-2xl font-semibold text-white"
                    aria-label={`Ver ${resto} fotos más`}
                  >
                    +{resto}
                  </button>
                )}
              </div>
            )
          })}
        </div>
      )}
      {medios.map((archivo) => (
        <MedioDelBuzon key={archivo.id} credenciales={credenciales} archivo={archivo} />
      ))}
      {otros.map((archivo) => (
        <button
          key={archivo.id}
          type="button"
          onClick={() => abrirDelBuzon(credenciales, archivo)}
          title={`Abrir o descargar ${archivo.nombre}`}
          className={cn(
            "flex w-72 max-w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring",
            mio ? "bg-primary-foreground/15 hover:bg-primary-foreground/25" : "bg-background/70 hover:bg-background"
          )}
        >
          <IconoDeArchivo nombre={archivo.nombre} tipo={archivo.tipo} className="size-7 shrink-0 opacity-80" />
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-sm font-medium">{archivo.nombre}</span>
            <span className={cn("text-xs", mio ? "text-primary-foreground/70" : "text-muted-foreground")}>
              {tamanoLegible(archivo.tamano)} · {archivo.nombre.split(".").pop()?.toUpperCase()}
            </span>
          </span>
          <Download className="size-4 shrink-0 opacity-70" />
        </button>
      ))}
    </div>
  )
}
