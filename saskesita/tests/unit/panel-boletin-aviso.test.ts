/**
 * B7 T0, 9 · «Dar de baja» en /panel/boletin guarda «Diste de baja a {correo}.»
 * para después de la recarga dura (bug de Next #86055), pero solo lo muestra una
 * página que monte `AvisoTrasRecarga`. Sin él, el aviso se quedaba guardado y la
 * administradora no veía nada. La E2E (`admin-boletin.admin.spec.ts`) lo ve en
 * el navegador.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const leer = (ruta: string) => readFileSync(join(process.cwd(), "src/app/panel", ruta), "utf8");

describe("/panel/boletin · el aviso tras la recarga", () => {
  it("«Dar de baja» guarda el aviso con el correo", () => {
    expect(leer("boletin/_componentes/boton-baja.tsx")).toContain("`Diste de baja a ${correo}.`");
  });

  it("la página monta AvisoTrasRecarga (si no, el aviso nunca se ve)", () => {
    const pagina = leer("boletin/page.tsx");
    expect(pagina).toMatch(/import \{ AvisoTrasRecarga \} from "\.\.\/_componentes\/aviso-tras-recarga";/);
    expect(pagina).toMatch(/<AvisoTrasRecarga\s*\/>/);
  });
});
