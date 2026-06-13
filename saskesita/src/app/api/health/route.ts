import { log } from "@/lib/log";
import { crearClienteAdmin } from "@/lib/supabase/admin";
import { crearClientePublico } from "@/lib/supabase/publico";

/**
 * Endpoint de salud (SRE-04). Permite a un monitor externo (uptime check,
 * balanceador, etc.) saber si la app puede hablar con la base de datos.
 *
 *  - 200 + `{ status: "ok", checks: { db: "ok" } }`     -> todo bien.
 *  - 503 + `{ status: "degraded", checks: { db: "fail" } }` -> Supabase no responde.
 *
 * NO expone detalles internos del error (mensajes/SQL): solo `ok`/`fail`, para
 * no filtrar información del backend. La consulta es la más barata posible:
 * leer una sola fila de `configuracion` (su PK es `clave`).
 *
 * `force-dynamic` evita que Next cachee la respuesta: cada petición refleja el
 * estado REAL del momento, que es justo lo que un health check necesita.
 */
export const dynamic = "force-dynamic";

export async function GET() {
  const ts = new Date().toISOString();

  // Preferimos el cliente admin (service_role); si no está configurado, caemos
  // al cliente público (anon key), que basta para una lectura de `configuracion`.
  const supabase = crearClienteAdmin() ?? crearClientePublico();

  // Sin ninguna credencial de Supabase no podemos verificar la base de datos.
  if (!supabase) {
    return Response.json(
      { status: "degraded", checks: { db: "fail" }, ts },
      { status: 503 },
    );
  }

  try {
    // Consulta mínima: una columna (la PK) y una sola fila.
    const { error } = await supabase
      .from("configuracion")
      .select("clave")
      .limit(1);

    if (error) {
      log("error", "health.db_fail", { error: error.message });
      return Response.json(
        { status: "degraded", checks: { db: "fail" }, ts },
        { status: 503 },
      );
    }

    return Response.json(
      { status: "ok", checks: { db: "ok" }, ts },
      { status: 200 },
    );
  } catch (e) {
    log("error", "health.excepcion", {
      error: e instanceof Error ? e.message : String(e),
    });
    return Response.json(
      { status: "degraded", checks: { db: "fail" }, ts },
      { status: 503 },
    );
  }
}
