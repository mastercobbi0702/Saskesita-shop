import { describe, expect, it } from "vitest";
import robots from "@/app/robots";

/**
 * robots.txt (Sección 6 §2.5): zonas privadas y la trampa de rastreo del
 * catálogo. La página N de los aterrizajes NO se rastrea (opción B de
 * «Preguntas abiertas», n.º 2: la decisión del usuario sigue pendiente; con la
 * opción A, `allow` llevaría además «/catalogo?categoria=*&pagina=», etc.).
 */
const reglas = robots().rules as { allow: string | string[]; disallow: string[] };
/** Hoy `allow` es una cadena («/»); con la opción A sería una lista. */
const permitidos = ([] as string[]).concat(reglas.allow);

/** Patrón de robots.txt a expresión regular: «*» = cualquier cosa, el resto literal. */
const aRegex = (patron: string) =>
  new RegExp("^" + patron.replace(/[.+?^$()|[\]\\]/g, "\\$&").replace(/\*/g, ".*"));

/** Regla de Google y Bing: gana el patrón más largo que calza; si empatan, Allow. */
function rastreable(url: string): boolean {
  const largo = (lista: string[]) =>
    Math.max(-1, ...lista.filter((p) => aRegex(p).test(url)).map((p) => p.length));
  return largo(permitidos) >= largo(reglas.disallow);
}

describe("Unit · robots.txt", () => {
  it("conserva los Disallow de hoy", () => {
    for (const ruta of ["/panel/", "/cuenta/", "/api/", "/checkout", "/carrito", "/confirmacion", "/favoritos"])
      expect(reglas.disallow).toContain(ruta);
  });

  it("bloquea búsquedas, órdenes, fabricante, disponibles y combinaciones", () => {
    for (const ruta of [
      "/catalogo?*&",
      "/catalogo?q=",
      "/catalogo?orden=",
      "/catalogo?fabricante=",
      "/catalogo?disponibles=",
    ])
      expect(reglas.disallow).toContain(ruta);
  });

  it.each([
    ["/catalogo", true],
    ["/catalogo?pagina=3", true],
    ["/catalogo?categoria=figuras", true],
    ["/catalogo?categoria=figuras&pagina=2", false],
    ["/catalogo?franquicia=pokemon&pagina=3", false],
    ["/catalogo?preventa=1&pagina=2", false],
    ["/catalogo?categoria=figuras&orden=precio_asc", false],
    ["/catalogo?preventa=1&categoria=figuras&pagina=2", false],
    ["/catalogo?q=rem&pagina=2", false],
    ["/catalogo?disponibles=1", false],
    ["/panel/pedidos", false],
  ])("%s → rastreable: %s", (url, esperado) => {
    expect(rastreable(url)).toBe(esperado);
  });
});
