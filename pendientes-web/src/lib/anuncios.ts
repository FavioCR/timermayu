import { useCallback, useEffect, useState } from "react"

import { api, esNoAutorizado, type Anuncio } from "@/lib/api"
import { useCambios } from "@/lib/cambios"

// Los anuncios del equipo, al día: se recargan cuando alguien publica, lee o cambia uno, y cuando cambian las áreas.
export function useAnuncios(credenciales: string, onSalir: () => void) {
  const [anuncios, setAnuncios] = useState<Anuncio[]>([])
  const recargar = useCallback(
    () =>
      api.anuncios.listar(credenciales).then(setAnuncios, (err) => {
        if (esNoAutorizado(err)) onSalir()
      }),
    [credenciales, onSalir]
  )
  useEffect(() => {
    void recargar()
  }, [recargar])
  useCambios((cambio) => (cambio.tipo === "anuncios" || cambio.tipo === "catalogo" || cambio.tipo === "conectado") && recargar())
  return { anuncios, setAnuncios, recargar }
}

// La primera línea con texto, sin las marcas de Markdown: lo que se ve en el aviso fijado arriba del tablero.
export const tituloDeAnuncio = (texto: string) =>
  texto
    .split("\n")
    .map((linea) =>
      linea
        .replace(/^[\s#>*-]+/, "")
        .replace(/\*\*|__|`/g, "")
        .trim()
    )
    .find(Boolean) ?? texto
