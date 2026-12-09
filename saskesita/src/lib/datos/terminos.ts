import { unstable_cache } from "next/cache";
import { crearClientePublico } from "@/lib/supabase/publico";
import { REVALIDATE_ESTABLE_S } from "@/lib/constantes";

/** Una versión publicada de los Términos (`terminos_versiones`, 3a; la publica 3j). */
export interface VersionTerminos {
  version: string;
  publicado_en: string;
  texto: string;
  incluye_pena_l2: boolean;
}

async function leerTerminos(version: string | null): Promise<VersionTerminos | null> {
  const supabase = crearClientePublico();
  if (!supabase) return null;
  const { data, error } = await supabase.rpc("obtener_terminos", version ? { p_version: version } : {});
  if (error || !data) return null;
  const t = data as unknown as Partial<VersionTerminos>;
  return t.version && typeof t.texto === "string" ? (t as VersionTerminos) : null;
}

/**
 * `obtener_terminos` (pública). Cada versión es inmutable; la vigente cambia al
 * publicar una nueva: 3j invalida la etiqueta «legales» (Cambios propuestos, C8).
 */
export const obtenerTerminos = unstable_cache(leerTerminos, ["terminos-version"], {
  tags: ["legales"],
  revalidate: REVALIDATE_ESTABLE_S,
});
