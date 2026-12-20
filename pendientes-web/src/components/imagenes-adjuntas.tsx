import { useRef } from "react"
import { ImagePlus, LoaderCircle, X } from "lucide-react"
import { cn } from "cn"

import { Button } from "@/components/ui/button"

// Mientras se achica, la imagen todavía no tiene archivo ni vista previa.
export type ImagenAdjunta = { clave: number; nombre: string; archivo?: File; url?: string }

// Miniaturas con su X y el botón para agregar más; el campo de archivos va escondido.
export function ImagenesAdjuntas({
  imagenes,
  maximo,
  etiqueta,
  otra,
  vacio,
  chico = false,
  onElegir,
  onQuitar,
}: {
  imagenes: ImagenAdjunta[]
  maximo: number
  // Nombre de la lista ("Imágenes para la IA") y del botón para sumar otra.
  etiqueta: string
  otra: string
  vacio: string
  chico?: boolean
  onElegir: (archivos: FileList) => void
  onQuitar: (imagen: ImagenAdjunta) => void
}) {
  const entrada = useRef<HTMLInputElement>(null)
  const tamano = chico ? "size-12" : "size-16"
  return (
    <div className="flex flex-wrap items-center gap-2">
      {imagenes.length > 0 && (
        <ul aria-label={etiqueta} className="m-0 flex list-none flex-wrap gap-2 p-0">
          {imagenes.map((imagen) => (
            <li key={imagen.clave} className={cn("relative overflow-hidden rounded-md border bg-muted", tamano)}>
              {imagen.url ? (
                <img src={imagen.url} alt={imagen.nombre} className="size-full object-cover" />
              ) : (
                <span className="flex size-full items-center justify-center text-muted-foreground" role="status" aria-label={`Preparando ${imagen.nombre}`}>
                  <LoaderCircle className="size-4 animate-spin" />
                </span>
              )}
              <Button
                type="button"
                variant="secondary"
                size="icon-xs"
                className="absolute top-0.5 right-0.5 size-5 rounded-full opacity-90 shadow-sm"
                aria-label={`Quitar ${imagen.nombre}`}
                onClick={() => onQuitar(imagen)}
              >
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {imagenes.length < maximo &&
        (imagenes.length ? (
          <Button
            type="button"
            variant="outline"
            className={cn("border-dashed text-muted-foreground", tamano)}
            aria-label={otra}
            title={otra}
            onClick={() => entrada.current?.click()}
          >
            <ImagePlus className="size-5" />
          </Button>
        ) : (
          <Button
            type="button"
            variant={chico ? "ghost" : "outline"}
            size={chico ? "xs" : "sm"}
            className={cn(chico && "text-muted-foreground")}
            onClick={() => entrada.current?.click()}
          >
            <ImagePlus /> {vacio}
          </Button>
        ))}
      <input
        ref={entrada}
        type="file"
        accept="image/*"
        multiple
        hidden
        aria-label={`Elegir ${etiqueta[0].toLowerCase()}${etiqueta.slice(1)}`}
        onChange={(event) => {
          if (event.target.files) onElegir(event.target.files)
          event.target.value = ""
        }}
      />
    </div>
  )
}
