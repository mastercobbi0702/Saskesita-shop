import { log } from "@/lib/log";
import { autorizarCron } from "@/lib/seguridad/cron";
import { crearClienteAdmin } from "@/lib/supabase/admin";
import { crearClientePublico } from "@/lib/supabase/publico";

/**
 * Endpoint de salud (SRE-04). Permite a un monitor externo saber si la tienda
 * web puede OPERAR, no solo si la BD responde.
 *
 * C-042: verifica el CAMINO DEL DINERO sin efectos secundarios:
 *  - `db`       : la base responde (lectura mínima de `configuracion`).
 *  - `checkout` : la RPC `obtener_config_publica` funciona.
 *  - `catalogo` : hay productos legibles.
 *  - `pagos`    : Mercado Pago configurado ("ok") o no ("sin_configurar").
 *
 * Fase 3 (spec §3.8): `esquema` (`version_esquema()`, null si aún no existe)
 * y `activo` (`pedido_confiable.activo`) dicen qué base y qué modo ve esta
 * versión; el runbook espera `esquema: 36`. `commit` solo sale con el Bearer
 * del cron, para no anunciar la versión desplegada.
 *
 * `degraded` (503) si falla db, checkout o catalogo. NO expone detalles del
 * error: solo `ok`/`fail`. Ninguna consulta MUTA.
 */
export const dynamic = "force-dynamic";

type Estado = "ok" | "fail";

export async function GET(req: Request) {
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
  let esquema: number | null = null;
  let activo = false;
  const extra =
    autorizarCron(req) === null
      ? { commit: process.env.VERCEL_GIT_COMMIT_SHA ?? null }
      : {};
  const responder = (status: "ok" | "degraded", codigo: number) =>
    Response.json({ status, checks, esquema, activo, ...extra, ts }, { status: codigo });

  const supabase = crearClienteAdmin() ?? crearClientePublico();
  if (!supabase) return responder("degraded", 503);

  try {
    // 1) BD: lectura mínima (PK de `configuracion`).
    const db = await supabase.from("configuracion").select("clave").limit(1);
    checks.db = db.error ? "fail" : "ok";

    // 2) Checkout: la RPC pública que da tarifas/umbral (si falla, no se cobra).
    const conf = await supabase.rpc("obtener_config_publica");
    checks.checkout = conf.error ? "fail" : "ok";
    activo =
      (conf.data as { pedido_confiable_activo?: boolean } | null)
        ?.pedido_confiable_activo === true;

    // 3) Versión del esquema (informativa; no degrada).
    const ver = await supabase.rpc("version_esquema");
    esquema = ver.error ? null : Number(ver.data);

    // 4) Catálogo: hay al menos un producto legible.
    const cat = await supabase.from("productos").select("id").limit(1);
    checks.catalogo = cat.error ? "fail" : "ok";

    // 5) Pagos: Mercado Pago configurado (informativo, no degrada).
    checks.pagos =
      process.env.MERCADOPAGO_ACCESS_TOKEN &&
      process.env.MERCADOPAGO_WEBHOOK_SECRET
        ? "ok"
        : "sin_configurar";
  } catch (e) {
    log("error", "health.excepcion", {
      error: e instanceof Error ? e.message : String(e),
    });
    return responder("degraded", 503);
  }

  // Degrada solo por fallos que impiden VENDER.
  const sano =
    checks.db === "ok" && checks.checkout === "ok" && checks.catalogo === "ok";
  if (!sano) {
    log("error", "health.degradado", { checks });
    return responder("degraded", 503);
  }
  return responder("ok", 200);
}
