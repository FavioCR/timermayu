// El aviso de «hay herramientas nuevas» del MCP. Muchas apps (ChatGPT, Claude…) guardan la lista de herramientas que
// cargaron al conectarse y no la vuelven a pedir, y varias ignoran el aviso del protocolo (tools/list_changed). Por eso el
// servidor recuerda qué versión cargó cada app de cada persona y, si se quedó atrás, se lo cuenta al modelo junto al
// resultado de la herramienta que usó, para que se lo diga a la persona.

import { createHash } from 'node:crypto';

// Cada vez que haya algo nuevo que valga la pena cargar, se agrega una entrada al final con la versión siguiente. `huella`
// es la de las herramientas y sus parámetros: si cambian sin agregar la novedad, una prueba falla y dice cuál poner.
export const NOVEDADES = [
  {
    version: 1,
    huella: '82533478423b',
    textos: [
      'Cada organización tiene un «Sin proyecto» para lo que no es de un proyecto en particular.',
      'Si algo va a dos o más proyectos, se crea un pendiente en cada uno.',
      'Adjuntar a un pendiente las fotos y archivos del buzón, y ver o corregir la memoria de la IA.',
    ],
  },
];
export const VERSION_ACTUAL = NOVEDADES.at(-1).version;
const CADA_CUANTO_MS = 24 * 60 * 60 * 1000;

export function huellaDe(herramientas) {
  const forma = herramientas.map((h) => `${h.name}(${Object.keys(h.inputSchema.properties ?? {}).sort().join(',')})`).sort().join('\n');
  return createHash('sha256').update(forma).digest('hex').slice(0, 12);
}

// Los nombres de los menús cambian según la app y el plan: se dicen los pasos, no una ruta exacta.
export function comoActualizar(nombreDeLaApp = '') {
  if (/chatgpt|openai/i.test(nombreDeLaApp)) return 'en la configuración de ChatGPT, entrar a Apps o Conectores, abrir Pendientes, pulsar «Actualizar» (Refresh) y abrir un chat nuevo';
  if (/claude[ -]?code/i.test(nombreDeLaApp)) return 'en Claude Code, escribir /mcp, elegir Pendientes y reconectar';
  if (/claude/i.test(nombreDeLaApp)) return 'abrir un chat nuevo; si sigue igual, en la configuración de Claude, entrar a Conectores, desconectar Pendientes y volver a conectarlo (en Claude Code: /mcp)';
  return 'volver a conectar Pendientes en la configuración de MCP de la app y abrir una conversación nueva';
}

// Lo que se sabe de una app (`app`: { id, nombre }) de una persona. Sin perfil no hay a quién seguir: null.
export function versionDeApp(db, perfilId, app, ahora = () => Date.now()) {
  if (!perfilId || !app?.id) return null;
  const guardar = (version) => db.prepare(`INSERT INTO mcp_apps (perfil_id, app, version) VALUES (?, ?, ?)
    ON CONFLICT (perfil_id, app) DO UPDATE SET version = excluded.version, avisado_en = NULL`).run(perfilId, app.id, version);
  const leer = () => {
    const fila = db.prepare('SELECT version, avisado_en FROM mcp_apps WHERE perfil_id = ? AND app = ?').get(perfilId, app.id);
    if (fila) return fila;
    // La primera vez que se la ve no se sabe qué cargó: cuenta como al día, para no avisar de más.
    guardar(VERSION_ACTUAL);
    return { version: VERSION_ACTUAL, avisado_en: null };
  };
  const novedadesDesde = (version) => NOVEDADES.filter((n) => n.version > version).flatMap((n) => n.textos);
  return {
    // La app acaba de pedir la lista de herramientas.
    cargo: () => guardar(VERSION_ACTUAL),
    estado() {
      const { version } = leer();
      if (version >= VERSION_ACTUAL) return { al_dia: true };
      return { al_dia: false, novedades: novedadesDesde(version), como_actualizar: comoActualizar(app.nombre) };
    },
    // El aviso, si la app se quedó atrás y no se le dijo en el último día; si no, null.
    aviso() {
      const { version, avisado_en: avisado } = leer();
      if (version >= VERSION_ACTUAL || (avisado && ahora() - Date.parse(avisado) < CADA_CUANTO_MS)) return null;
      db.prepare('UPDATE mcp_apps SET avisado_en = ? WHERE perfil_id = ? AND app = ?').run(new Date(ahora()).toISOString(), perfilId, app.id);
      return [
        'Aviso del servidor de Pendientes, aparte del resultado: hay una actualización del MCP y esta app sigue con las herramientas anteriores. Lo que se pidió se hizo igual.',
        'Novedades:',
        ...novedadesDesde(version).map((texto) => `- ${texto}`),
        `Para tenerlas: ${comoActualizar(app.nombre)}.`,
        'Al terminar, cuéntaselo al usuario en una o dos frases. Este aviso sale como mucho una vez al día.',
      ].join('\n');
    },
  };
}
