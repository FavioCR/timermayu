import assert from "node:assert/strict"
import { registerHooks } from "node:module"
import test from "node:test"

// Node 22.24 y 24 ejecutan los módulos TypeScript directamente. Resolver el alias de Vite solo durante la importación.
const alias = registerHooks({
  resolve(id, context, next) {
    return next(id.startsWith("@/") ? new URL("../src/" + id.slice(2) + ".ts", import.meta.url).href : id, context)
  },
})
const { misPendientes } = await import("../src/lib/mis-pendientes.ts")
const { hoyEnElEquipo } = await import("../src/lib/partes.ts")
alias.deregister()

const hoy = "2026-12-29"
const tarea = (id, column = "pendiente", extra = {}) => ({
  id, column, estado: column, perfil_id: "yo", revisiones: [], revisores: [], espera_a: [], fecha_limite: null, ...extra,
})
const pedido = { revisor_id: "yo", abierto_en: null }
const lista = (...tarjetas) => misPendientes(tarjetas, "yo", hoy)
const ids = (filas) => filas.map((f) => f.pendiente.id)

test("solo propias abiertas, sin duplicar ni alterar la entrada", () => {
  const a = tarea(1)
  const datos = Object.freeze([a, tarea(2, "haciendo"), a, tarea(3, "hecho"), tarea(4, "pendiente", { perfil_id: "otro" })])
  assert.deepEqual(ids(lista(...datos)), [2, 1])
  assert.deepEqual(misPendientes(datos, null, hoy), [])
  assert.deepEqual(lista(), [])
})

test("solo pedidos activos para mí, incluso leídos, propios o archivados", () => {
  const filas = lista(
    tarea(1, "hecho", { revisores: ["yo"] }),
    tarea(2, "hecho", { revisiones: [{ revisor_id: "otro" }] }),
    tarea(3, "hecho", { perfil_id: "otro", revisiones: [pedido], hecho_en: "2025-01-01", fecha_limite: "2025-01-01", urgente_en: hoy }),
    tarea(4, "hecho", { revisiones: [{ ...pedido, abierto_en: hoy }] }),
  )
  assert.deepEqual(ids(filas), [3, 4])
  assert.deepEqual(filas.map((f) => f.motivos), [["Sin abrir"], ["Revisión abierta"]])
  assert.deepEqual(lista({ ...filas[0].pendiente, revisiones: [] }), [])
})

test("urgencia, vencimiento, corrección, revisión, espera, próximas fechas y orden estable", () => {
  const datos = [
    tarea(9), tarea(8, "haciendo"), tarea(7, "pendiente", { fecha_limite: "2026-12-31" }),
    tarea(6, "pendiente", { fecha_limite: "2026-12-30" }),
    tarea(5, "pendiente", { espera_a: [{ hecha: false, numero: 42 }] }),
    tarea(4, "hecho", { revisiones: [pedido] }), tarea(3, "haciendo", { rebotado_en: hoy }),
    tarea(2, "pendiente", { fecha_limite: hoy }), tarea(1, "pendiente", { fecha_limite: "2026-12-28" }),
    tarea(0, "pendiente", { urgente_en: hoy }), tarea(10), tarea(11, "pendiente", { fecha_limite: "2026-12-27" }),
  ]
  assert.deepEqual(ids(lista(...datos)), [0, 11, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
})

test("una espera privada no revela identificador ni título y se omiten esperas resueltas", () => {
  const espera_a = [{ id: "privado", numero: null, hecha: false }, { numero: 2, hecha: true }]
  const p = tarea(1, "haciendo", { espera_a, fecha_limite: "2026-12-28", urgente_en: hoy })
  assert.deepEqual(lista(p)[0].motivos, ["Urgente", "Venció ayer", "Espera a otro pendiente"])
  assert.deepEqual(lista({ ...p, espera_a: [] })[0].motivos, ["Urgente", "Venció ayer"])
})

test("el plazo cambia a medianoche de Lima", () => {
  const fecha = (hora) => hoyEnElEquipo(Date.parse("2026-12-30T" + hora + "Z"))
  const p = tarea(1, "pendiente", { fecha_limite: hoy })
  assert.deepEqual(misPendientes([p], "yo", fecha("04:59"))[0].motivos, ["Vence hoy"])
  assert.deepEqual(misPendientes([p], "yo", fecha("05:00"))[0].motivos, ["Venció ayer"])
})

test("al arrastrar manda la columna actual aunque el estado anterior siga en memoria", () => {
  const p = tarea(1, "pendiente", { fecha_limite: "2026-12-30" })
  const [fila] = lista({ ...p, column: "haciendo" })
  assert.equal(fila.grupo, "Haciendo")
  assert.deepEqual(fila.motivos, ["Vence mañana"])
  assert.deepEqual(lista({ ...p, column: "hecho" }), [])
})

test("una devolución sigue pendiente de corregir al volver a Por hacer hasta llegar a Hecho", () => {
  const devuelta = tarea(1, "haciendo", { column: "pendiente", rebotado_en: hoy })
  const filas = lista(tarea(2, "haciendo"), devuelta)
  assert.deepEqual(ids(filas), [1, 2])
  assert.equal(filas[0].grupo, "Por hacer")
  assert.ok(filas[0].motivos.includes("Requiere correcciones"))
  const [revision] = lista({ ...devuelta, column: "hecho", revisiones: [pedido] })
  assert.deepEqual(revision.motivos, ["Sin abrir"])
})

test("distingue plazos del mismo día y mes en años diferentes sin perder el orden", () => {
  const filas = lista(
    tarea(1, "pendiente", { fecha_limite: "2028-01-02" }),
    tarea(2, "pendiente", { fecha_limite: "2027-01-02" }),
  )
  assert.deepEqual(ids(filas), [2, 1])
  assert.match(filas[0].motivos[0], /2027/)
  assert.match(filas[1].motivos[0], /2028/)
})
