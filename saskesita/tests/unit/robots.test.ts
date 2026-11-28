import { describe, expect, it } from "vitest";
import robots from "@/app/robots";

/**
 * robots.txt (Sección 6 §2.5, se cambia en E3): además de las zonas privadas,
 * cierra la trampa de rastreo de búsquedas, órdenes y combinaciones del
 * catálogo antes de que existan las facetas.
 */
describe("Unit · robots.txt", () => {
  const reglas = robots().rules as { disallow: string[] };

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
});
