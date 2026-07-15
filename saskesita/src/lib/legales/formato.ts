/**
 * Mini-formato de texto plano para los documentos legales editables.
 *
 * Reglas (pensadas para que la administradora escriba texto normal):
 *  - Párrafos separados por una línea en blanco.
 *  - Líneas que empiezan con "## " → subtítulo (h2).
 *  - Líneas que empiezan con "- "  → viñetas (se agrupan en una lista).
 *  - "**texto**" → negritas dentro de cualquier línea.
 *
 * El parser es PURO (sin dependencias, sin HTML): devuelve una estructura de
 * bloques que un componente renderiza como JSX con nodos de TEXTO. Nunca se
 * usa `dangerouslySetInnerHTML`, así que cualquier `<script>` u otra etiqueta
 * queda como texto literal: XSS imposible por construcción.
 */

/** Longitud máxima aceptada al guardar el contenido de un documento legal. */
export const LONGITUD_MAX_CONTENIDO_LEGAL = 50_000;

/** Fragmento de texto de una línea, con o sin negritas. */
export interface TramoLegal {
  texto: string;
  negrita: boolean;
}

/** Bloque estructural del documento (lo que renderiza el componente). */
export type BloqueLegal =
  | { tipo: "subtitulo"; tramos: TramoLegal[] }
  | { tipo: "parrafo"; tramos: TramoLegal[] }
  | { tipo: "lista"; elementos: TramoLegal[][] };

/**
 * Divide una línea en tramos normales y en negritas (`**así**`).
 * Un `**` sin pareja de cierre se conserva como texto literal.
 */
export function parsearNegritas(linea: string): TramoLegal[] {
  const tramos: TramoLegal[] = [];
  let resto = linea;

  while (resto.length > 0) {
    const abre = resto.indexOf("**");
    if (abre === -1) {
      tramos.push({ texto: resto, negrita: false });
      break;
    }
    const cierra = resto.indexOf("**", abre + 2);
    if (cierra === -1) {
      // Apertura sin cierre: todo lo que queda es texto literal.
      tramos.push({ texto: resto, negrita: false });
      break;
    }
    if (abre > 0) {
      tramos.push({ texto: resto.slice(0, abre), negrita: false });
    }
    const interior = resto.slice(abre + 2, cierra);
    // "****" (negrita vacía) no aporta nada: se descarta.
    if (interior.length > 0) {
      tramos.push({ texto: interior, negrita: true });
    }
    resto = resto.slice(cierra + 2);
  }

  return tramos;
}

/**
 * Convierte el contenido plano en la lista de bloques a renderizar.
 * Tolera CRLF y espacios sobrantes; las líneas vacías separan bloques.
 */
export function parsearFormatoLegal(contenido: string): BloqueLegal[] {
  const bloques: BloqueLegal[] = [];
  const lineas = contenido.replace(/\r\n/g, "\n").split("\n");

  // Acumuladores del bloque en curso (párrafo multilínea o lista de viñetas).
  let lineasParrafo: string[] = [];
  let elementosLista: TramoLegal[][] = [];

  const cerrarParrafo = () => {
    if (lineasParrafo.length > 0) {
      bloques.push({
        tipo: "parrafo",
        tramos: parsearNegritas(lineasParrafo.join(" ")),
      });
      lineasParrafo = [];
    }
  };

  const cerrarLista = () => {
    if (elementosLista.length > 0) {
      bloques.push({ tipo: "lista", elementos: elementosLista });
      elementosLista = [];
    }
  };

  for (const cruda of lineas) {
    const linea = cruda.trim();

    if (linea === "") {
      // Línea en blanco: termina el párrafo o la lista en curso.
      cerrarParrafo();
      cerrarLista();
      continue;
    }

    // "## título" (o un "##" solo, ya sin su espacio por el trim) → subtítulo.
    if (linea === "##" || linea.startsWith("## ")) {
      cerrarParrafo();
      cerrarLista();
      const titulo = linea.slice(2).trim();
      if (titulo.length > 0) {
        bloques.push({ tipo: "subtitulo", tramos: parsearNegritas(titulo) });
      }
      continue;
    }

    // "- elemento" (o un "-" solo) → viñeta de la lista en curso.
    if (linea === "-" || linea.startsWith("- ")) {
      cerrarParrafo();
      const elemento = linea.slice(1).trim();
      if (elemento.length > 0) {
        elementosLista.push(parsearNegritas(elemento));
      }
      continue;
    }

    // Línea normal: continúa (o inicia) el párrafo en curso.
    cerrarLista();
    lineasParrafo.push(linea);
  }

  cerrarParrafo();
  cerrarLista();
  return bloques;
}
