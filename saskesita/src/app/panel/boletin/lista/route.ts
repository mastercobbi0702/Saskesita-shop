import { obtenerUsuarioAdmin } from "@/lib/auth/roles";
import { listaBoletinCsv, nombreArchivoLista, type FilaLista } from "@/lib/boletin/lista";
import { createClient } from "@/lib/supabase/server";

/**
 * «Descargar la lista» del panel del boletín (B6 T4; E/P-07): los correos
 * activos con su enlace «Darme de baja», en CSV, para subirlos a la herramienta
 * de envío. Solo la administradora; lee con la sesión (RLS
 * `suscriptores_lee_administradora`, 0045). Es dato personal: sin caché.
 *
 * B7 T0 (1): PostgREST corta cada respuesta en `max_rows` (1000 en Supabase) sin
 * avisar; con una lista parcial la dueña reemplazaría la de su herramienta y
 * dejaría fuera a quien sí se suscribió. Se pide página por página con
 * `.range()`, en un orden estable (fecha de alta y, a la par, el id), hasta que
 * una llega vacía: así tampoco importa si el servidor corta antes de la página.
 * Si una página falla, 500: nunca un CSV a medias.
 */
const SIN_CACHE = { "Cache-Control": "no-store" };
const PAGINA = 1000;

export async function GET() {
  const yo = await obtenerUsuarioAdmin();
  if (!yo || !yo.activo || yo.rol !== "administradora") {
    return new Response(null, { status: 403, headers: SIN_CACHE });
  }

  const supabase = await createClient();
  const filas: FilaLista[] = [];
  for (;;) {
    const { data, error } = await supabase
      .from("suscriptores")
      .select("email, baja_token")
      .eq("activo", true)
      .order("creado_en", { ascending: true })
      .order("id", { ascending: true })
      .range(filas.length, filas.length + PAGINA - 1);
    if (error || !data) return new Response(null, { status: 500, headers: SIN_CACHE });
    if (data.length === 0) break;
    filas.push(...data);
  }

  return new Response(listaBoletinCsv(filas), {
    status: 200,
    headers: {
      ...SIN_CACHE,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${nombreArchivoLista()}"`,
    },
  });
}
