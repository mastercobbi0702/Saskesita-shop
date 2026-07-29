import { log } from "@/lib/log";
import { crearClienteAdmin } from "@/lib/supabase/admin";
import { crearClientePublico } from "@/lib/supabase/publico";

/**
 * Endpoint de salud (SRE-04). Permite a un monitor externo (uptime check,
 * balanceador, etc.) saber si la app puede OPERAR, no solo si la BD responde.
 *
 * C-042: antes solo leía una fila de `configuracion` y podía responder 200 con
 * el checkout roto. Ahora verifica el CAMINO DEL DINERO sin efectos secundarios:
 *  - `db`       : la base responde (lectura mínima de `configuracion`).
 *  - `checkout` : la RPC `obtener_config_publica` (tarifas/umbral que el checkout
 *                 necesita para cobrar) funciona.
 *  - `catalogo` : hay productos legibles (la tienda puede mostrar algo).
 *  - `pagos`    : Mercado Pago está configurado ("ok") o no ("sin_configurar").
 *                 No degrada (sin MP la tienda sigue con transferencia/contra
 *                 entrega), pero el monitor lo ve.
 *
 * `degraded` (503) si falla db, checkout o catalogo. NO expone detalles del error
 * (mensajes/SQL): solo `ok`/`fail`, para no filtrar el backend. Ninguna consulta
 * MUTA: son lecturas baratas, seguras de correr en cada ping.
 */
export const dynamic = "force-dynamic";

type Estado = "ok" | "fail";

export async function GET() {
  const ts = new Date().toISOString();
  const checks: {
    db: Estado;
    checkout: Estado;
    catalogo: Estado;
    pagos: "ok" | "sin_configurar";
  } = {
    db: "fail",
    checkout: "fail",
    catalogo: "fail",
    pagos: "sin_configurar",
  };

  const supabase = crearClienteAdmin() ?? crearClientePublico();
  if (!supabase) {
    return Response.json({ status: "degraded", checks, ts }, { status: 503 });
  }

  try {
    // 1) BD: lectura mínima (PK de `configuracion`).
    const db = await supabase.from("configuracion").select("clave").limit(1);
    checks.db = db.error ? "fail" : "ok";

    // 2) Checkout: la RPC pública que da tarifas/umbral (si falla, no se cobra).
    const conf = await supabase.rpc("obtener_config_publica");
    checks.checkout = conf.error ? "fail" : "ok";

    // 3) Catálogo: hay al menos un producto legible.
    const cat = await supabase.from("productos").select("id").limit(1);
    checks.catalogo = cat.error ? "fail" : "ok";

    // 4) Pagos: Mercado Pago configurado (informativo, no degrada).
    checks.pagos =
      process.env.MERCADOPAGO_ACCESS_TOKEN &&
      process.env.MERCADOPAGO_WEBHOOK_SECRET
        ? "ok"
        : "sin_configurar";
  } catch (e) {
    log("error", "health.excepcion", {
      error: e instanceof Error ? e.message : String(e),
    });
    return Response.json({ status: "degraded", checks, ts }, { status: 503 });
  }

  // Degrada solo por fallos que impiden VENDER; `pagos: sin_configurar` no cuenta.
  const sano =
    checks.db === "ok" && checks.checkout === "ok" && checks.catalogo === "ok";

  if (!sano) {
    log("error", "health.degradado", { checks });
    return Response.json({ status: "degraded", checks, ts }, { status: 503 });
  }

  return Response.json({ status: "ok", checks, ts }, { status: 200 });
}
