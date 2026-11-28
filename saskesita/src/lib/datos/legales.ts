import { unstable_cache } from "next/cache";
import { crearClientePublico } from "@/lib/supabase/publico";
import { REVALIDATE_ESTABLE_S } from "@/lib/constantes";
import {
  CLAVES_LEGALES,
  leerContenidoLegal,
  type ClaveLegal,
} from "@/lib/legales/documentos";

/**
 * Lectura PÚBLICA (lado servidor) del contenido editable de los documentos
 * legales, guardado en `configuracion` bajo las claves `legal_*`.
 *
 * MÍNIMO PRIVILEGIO (C-033): se lee con el cliente ANÓNIMO. La migración 0030
 * añade una policy RLS que permite a anon leer EXCLUSIVAMENTE las claves
 * `legal_*` de `configuracion`; el resto (tarifas, CLABE, umbrales) sigue
 * cerrado. Antes se usaba la service_role key (omite RLS) solo por no requerir
 * migración; ya no hace falta esa llave privilegiada para una lectura pública.
 * Cacheado con el mismo patrón tag/revalidate que `obtenerConfigCheckout`.
 *
 * Si la clave no existe (o no hay entorno, p. ej. build sin secretos) se
 * devuelve `null` y la página pública usa su texto oficial hardcodeado.
 */

type ContenidosLegales = Record<ClaveLegal, string | null>;

const SIN_CONTENIDOS: ContenidosLegales = {
  legal_terminos: null,
  legal_aviso_privacidad: null,
  legal_devoluciones: null,
};

/** Contenidos legales editables (sin caché, uso interno). */
async function obtenerContenidosLegalesImpl(): Promise<ContenidosLegales> {
  const supabase = crearClientePublico();
  if (!supabase) return { ...SIN_CONTENIDOS };

  try {
    const { data, error } = await supabase
      .from("configuracion")
      .select("clave, valor")
      .in("clave", [...CLAVES_LEGALES]);

    if (error || !data) return { ...SIN_CONTENIDOS };

    const contenidos = { ...SIN_CONTENIDOS };
    for (const fila of data) {
      const contenido = leerContenidoLegal(fila.valor).trim();
      if (contenido.length > 0) {
        contenidos[fila.clave as ClaveLegal] = contenido;
      }
    }
    return contenidos;
  } catch {
    // BD inalcanzable (p. ej. durante un build sin Supabase): fallback oficial.
    return { ...SIN_CONTENIDOS };
  }
}

/**
 * Contenidos legales editables, cacheados 1 h. El tag "legales" se invalida
 * al guardar desde el panel (`guardarConfigAction`) para que la página pública
 * refleje el cambio de inmediato.
 */
export const obtenerContenidosLegales = unstable_cache(
  obtenerContenidosLegalesImpl,
  ["contenidos-legales"],
  { tags: ["legales"], revalidate: REVALIDATE_ESTABLE_S },
);

/** Contenido editable de UN documento legal, o `null` si aplica el fallback. */
export async function obtenerContenidoLegal(
  clave: ClaveLegal,
): Promise<string | null> {
  const contenidos = await obtenerContenidosLegales();
  return contenidos[clave];
}
