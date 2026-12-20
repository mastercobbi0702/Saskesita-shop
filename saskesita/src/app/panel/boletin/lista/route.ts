import { obtenerUsuarioAdmin } from "@/lib/auth/roles";
import { listaBoletinCsv, nombreArchivoLista } from "@/lib/boletin/lista";
import { createClient } from "@/lib/supabase/server";

/**
 * «Descargar la lista» del panel del boletín (B6 T4; E/P-07): los correos
 * activos con su enlace «Darme de baja», en CSV, para subirlos a la herramienta
 * de envío. Solo la administradora; lee con la sesión (RLS
 * `suscriptores_lee_administradora`, 0045). Es dato personal: sin caché.
 */
const SIN_CACHE = { "Cache-Control": "no-store" };

export async function GET() {
  const yo = await obtenerUsuarioAdmin();
  if (!yo || !yo.activo || yo.rol !== "administradora") {
    return new Response(null, { status: 403, headers: SIN_CACHE });
  }

  const supabase = await createClient();
  const { data, error } = await supabase
    .from("suscriptores")
    .select("email, baja_token")
    .eq("activo", true)
    .order("creado_en", { ascending: true });
  if (error || !data) return new Response(null, { status: 500, headers: SIN_CACHE });

  return new Response(listaBoletinCsv(data), {
    status: 200,
    headers: {
      ...SIN_CACHE,
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${nombreArchivoLista()}"`,
    },
  });
}
