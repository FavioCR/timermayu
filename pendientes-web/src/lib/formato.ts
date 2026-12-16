// Un texto suelto (lo que propone la IA) como descripción de un pendiente: un párrafo por línea y, debajo, sus imágenes.
export const descripcionDeTexto = (detalle: string, imagenes: { url: string; nombre: string }[] = []) =>
  JSON.stringify([
    ...detalle
      .split("\n")
      .map((linea) => linea.trim())
      .filter(Boolean)
      .map((linea) => ({ type: "paragraph", content: [{ type: "text", text: linea, styles: {} }] })),
    ...imagenes.map(({ url, nombre }) => ({ type: "image", props: { url, name: nombre, showPreview: true } })),
  ])

// El texto de un mensaje sin los signos de su Markdown (ver components/texto-con-formato), para las citas y los avisos.
export function sinFormato(texto: string) {
  return texto
    .replace(/^\s*(```|~~~)[\w+#.-]*\s*$/gm, "")
    .replace(/```|~~~/g, "")
    .replace(/^\s{0,3}#{1,6}\s+/gm, "")
    .replace(/^\s{0,3}>\s?/gm, "")
    .replace(/^([ \t]*)[-*+][ \t]+\[[ xX]\][ \t]+/gm, "$1")
    .replace(/^([ \t]*)[-*+][ \t]+/gm, "$1• ")
    .replace(/\[([^\]\n]+)\]\(([^)\s]+)\)/g, "$1")
    .replace(/(\*\*|__|~~)(?=\S)(.+?)(?<=\S)\1/g, "$2")
    .replace(/`([^`\n]+)`/g, "$1")
    .replace(/(?<![\p{L}\p{N}*])\*(?=[^\s*])(.+?)(?<=[^\s*])\*(?![\p{L}\p{N}*])/gu, "$1")
    .replace(/(?<![\p{L}\p{N}_])_(?=[^\s_])(.+?)(?<=[^\s_])_(?![\p{L}\p{N}_])/gu, "$1")
    .replace(/\n{2,}/g, "\n")
    .trim()
}
