/**
 * Guardia E9 (Sección 6 §3.11; Sección 3 §3): los @keyframes que se publican
 * solo pueden animar transform u opacity (más la curva por fotograma, que no
 * es una propiedad animada). Lo usan el trinquete y tests/unit.
 */
const PERMITIDAS = new Set([
  "transform",
  "translate",
  "scale",
  "rotate",
  "opacity",
  "animation-timing-function",
]);

/** «<keyframes>: <propiedad>» por cada propiedad no permitida. */
export function propiedadesNoPermitidas(css) {
  const fallas = [];
  const inicio = /@(?:-webkit-)?keyframes\s+([\w-]+)\s*\{/g;
  let m;
  while ((m = inicio.exec(css))) {
    // Recorre llaves balanceadas hasta cerrar el bloque del @keyframes.
    let i = inicio.lastIndex;
    let nivel = 1;
    while (i < css.length && nivel > 0) {
      if (css[i] === "{") nivel++;
      else if (css[i] === "}") nivel--;
      i++;
    }
    const cuerpo = css.slice(inicio.lastIndex, i - 1);
    for (const fotograma of cuerpo.matchAll(/\{([^{}]*)\}/g)) {
      for (const declaracion of fotograma[1].split(";")) {
        const prop = declaracion.split(":")[0].trim().toLowerCase();
        if (prop && !PERMITIDAS.has(prop)) fallas.push(`${m[1]}: ${prop}`);
      }
    }
    inicio.lastIndex = i;
  }
  return fallas;
}
