/**
 * El aviso que el panel anuncia después de la recarga dura (bug de Next #86055).
 *
 * Carrera vista en el CI (run 51392037875, revision-rapida.movil.spec.ts:52): la acción guarda el aviso y
 * pide `window.location.reload()`; antes de que llegue el documento nuevo, React pinta en el documento VIEJO
 * el árbol revalidado (p. ej. la rama «no queda ninguno», otra instancia de AvisoTrasRecarga), que leía y
 * BORRABA el aviso. El documento recargado ya no lo encontraba y la dueña no veía «Aprobado SK-…».
 * Ahora el aviso lleva el `performance.timeOrigin` del documento que lo guardó, y solo lo consume un
 * documento distinto (el recargado). Uno muy viejo (la recarga nunca llegó) se descarta.
 */
import { describe, expect, it } from "vitest";
import { empaquetarAviso, leerAviso, VIGENCIA_AVISO_MS } from "@/app/panel/_componentes/aviso-guardado";

const ORIGEN_VIEJO = 1_766_000_000_000.25;
const ORIGEN_NUEVO = 1_766_000_000_900.5;
const AHORA = 1_766_000_001_000;

describe("aviso tras la recarga dura", () => {
  it("sin nada guardado no muestra nada ni borra", () => {
    expect(leerAviso(null, ORIGEN_NUEVO, AHORA)).toEqual({ texto: null, borrar: false });
  });

  it("el documento que lo guardó NO lo consume (lo deja para el recargado)", () => {
    const crudo = empaquetarAviso("Aprobado SK-00001", ORIGEN_VIEJO, AHORA - 50);
    expect(leerAviso(crudo, ORIGEN_VIEJO, AHORA)).toEqual({ texto: null, borrar: false });
  });

  it("el documento recargado lo muestra y lo borra", () => {
    const crudo = empaquetarAviso("Aprobado SK-00001", ORIGEN_VIEJO, AHORA - 800);
    expect(leerAviso(crudo, ORIGEN_NUEVO, AHORA)).toEqual({ texto: "Aprobado SK-00001", borrar: true });
  });

  it("uno guardado hace más de la vigencia se borra sin mostrarse (la recarga nunca llegó)", () => {
    const crudo = empaquetarAviso("Aprobado SK-00001", ORIGEN_VIEJO, AHORA - VIGENCIA_AVISO_MS - 1);
    expect(leerAviso(crudo, ORIGEN_NUEVO, AHORA)).toEqual({ texto: null, borrar: true });
  });

  it("uno con el formato de antes (texto suelto) se muestra y se borra", () => {
    expect(leerAviso("Rechazado SK-00002", ORIGEN_NUEVO, AHORA)).toEqual({ texto: "Rechazado SK-00002", borrar: true });
  });

  it("uno ilegible o vacío se borra sin mostrarse", () => {
    for (const crudo of ['{"t":5}', '{"o":1}', "[]", "null", '{"t":"","o":1,"g":1}']) {
      expect(leerAviso(crudo, ORIGEN_NUEVO, AHORA), crudo).toEqual({ texto: null, borrar: true });
    }
  });
});

describe("quién guarda y quién lee", () => {
  it("useAccionPanel guarda con empaquetarAviso y AvisoTrasRecarga lee con leerAviso", async () => {
    const { readFileSync } = await import("node:fs");
    const { join } = await import("node:path");
    const leer = (r: string) => readFileSync(join(process.cwd(), "src/app/panel/_componentes", r), "utf8");
    expect(leer("accion-panel.tsx")).toMatch(/empaquetarAviso\(texto, performance\.timeOrigin, Date\.now\(\)\)/);
    const aviso = leer("aviso-tras-recarga.tsx");
    expect(aviso).toMatch(/leerAviso\(sessionStorage\.getItem\(CLAVE_AVISO\), performance\.timeOrigin, Date\.now\(\)\)/);
    expect(aviso).not.toMatch(/^\s*sessionStorage\.removeItem\(CLAVE_AVISO\);\s*$/m);
  });
});
