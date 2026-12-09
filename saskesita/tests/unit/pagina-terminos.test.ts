/** 3h · Qué versión de los Términos pinta /legal/terminos?v= (A.3; mapa §3.5). */
import { describe, expect, it, vi } from "vitest";
import { resolverTerminos } from "@/lib/legales/pagina-terminos";
import type { VersionTerminos } from "@/lib/datos/terminos";

const V1: VersionTerminos = { version: "1.0", publicado_en: "2026-12-01T18:00:00Z", texto: "## 1. Quién te vende", incluye_pena_l2: true };
const V2: VersionTerminos = { ...V1, version: "1.1", publicado_en: "2027-01-10T18:00:00Z" };
const leer = (vigente: VersionTerminos | null, otras: VersionTerminos[] = []) =>
  vi.fn(async (v: string | null) => (v === null ? vigente : ([vigente, ...otras].find((t) => t?.version === v) ?? null)));

describe("3h · resolverTerminos", () => {
  it("sin la bandera: la página de hoy, aunque venga ?v=", async () => {
    const l = leer(V2);
    expect(await resolverTerminos({ activo: false, pedida: "1.0", leer: l })).toEqual({ tipo: "anterior" });
    expect(l).not.toHaveBeenCalled();
  });
  it("?v= con formato malo: no existe (404), sin consultar", async () => {
    const l = leer(V2);
    expect(await resolverTerminos({ activo: true, pedida: "1.0;drop", leer: l })).toEqual({ tipo: "no_existe" });
    expect(l).not.toHaveBeenCalled();
  });
  it("sin ?v=: la vigente", async () => {
    expect(await resolverTerminos({ activo: true, pedida: undefined, leer: leer(V2) })).toEqual({ tipo: "version", terminos: V2, vigente: "1.1" });
  });
  it("sin ?v= y sin ninguna publicada: la página de hoy", async () => {
    expect(await resolverTerminos({ activo: true, pedida: undefined, leer: leer(null) })).toEqual({ tipo: "anterior" });
  });
  it("?v= de una versión anterior: esa, con la vigente para el aviso", async () => {
    expect(await resolverTerminos({ activo: true, pedida: "1.0", leer: leer(V2, [V1]) })).toEqual({ tipo: "version", terminos: V1, vigente: "1.1" });
  });
  it("?v= que no existe: no existe (404)", async () => {
    expect(await resolverTerminos({ activo: true, pedida: "9.9", leer: leer(V2) })).toEqual({ tipo: "no_existe" });
  });
  it("?v= repetido (arreglo): se trata como sin versión", async () => {
    expect(await resolverTerminos({ activo: true, pedida: ["1.0", "1.1"], leer: leer(V2) })).toEqual({ tipo: "version", terminos: V2, vigente: "1.1" });
  });
});
