import type { VersionTerminos } from "@/lib/datos/terminos";

/** Mismo formato que el CHECK de `terminos_versiones.version` (3a). */
export const VERSION_RE = /^\d+\.\d+$/;

export type PaginaTerminos =
  | { tipo: "anterior" }
  | { tipo: "no_existe" }
  | { tipo: "version"; terminos: VersionTerminos; vigente: string | null };

/**
 * Qué pinta /legal/terminos: sin la bandera, la página de hoy; con ella, la
 * versión pedida por `?v=` (la que aceptó la clienta, A.3) o la vigente.
 */
export async function resolverTerminos(p: {
  activo: boolean;
  pedida: string | string[] | undefined;
  leer: (v: string | null) => Promise<VersionTerminos | null>;
}): Promise<PaginaTerminos> {
  if (!p.activo) return { tipo: "anterior" };
  const pedida = typeof p.pedida === "string" ? p.pedida : null;
  if (pedida !== null && !VERSION_RE.test(pedida)) return { tipo: "no_existe" };
  const vigente = await p.leer(null);
  if (pedida === null) {
    return vigente ? { tipo: "version", terminos: vigente, vigente: vigente.version } : { tipo: "anterior" };
  }
  const terminos = pedida === vigente?.version ? vigente : await p.leer(pedida);
  return terminos ? { tipo: "version", terminos, vigente: vigente?.version ?? null } : { tipo: "no_existe" };
}
