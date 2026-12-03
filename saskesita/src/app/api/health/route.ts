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
 *  - `modelo_catalogo`: el modelo de M1 (fase 7a) se lee COMO ANÓNIMO y con
 *                 la misma forma que la ficha (columnas nuevas y embeds de
 *                 fabricantes y series). Si falta la migración o un permiso,
 *                 la ficha cae a su versión de compatibilidad y este check lo
 *                 delata.
 *  - `busqueda_catalogo`: buscar_catalogo (M2, fase 7b) se ejecuta COMO
 *                 ANÓNIMO; si falta la migración o el grant, el catálogo cae a
 *                 su versión de compatibilidad y este check lo delata.
 *  - `pagos`    : Mercado Pago configurado ("ok") o no ("sin_configurar").
 *
 * Fase 3 (spec §3.8): `esquema` (`version_esquema()`, null si aún no existe)
 * y `activo` (`pedido_confiable.activo`) dicen qué base y qué modo ve esta
 * versión; el runbook espera `esquema: 36`. `commit` solo sale con el Bearer
 * del cron, para no anunciar la versión desplegada.
 *
 * `degraded` (503) si falla db, checkout, catalogo, modelo_catalogo o
 * busqueda_catalogo. NO expone detalles del error: solo `ok`/`fail`. Ninguna
 * consulta MUTA.
 */
export const dynamic = "force-dynamic";

type Estado = "ok" | "fail";

export async function GET(req: Request) {
  const ts = new Date().toISOString();
  const checks: {
    db: Estado;
    checkout: Estado;
    catalogo: Estado;
    modelo_catalogo: Estado;
    busqueda_catalogo: Estado;
    pagos: "ok" | "sin_configurar";
  } = {
    db: "fail",
    checkout: "fail",
    catalogo: "fail",
    modelo_catalogo: "fail",
    busqueda_catalogo: "fail",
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

    // 5) Modelo del catálogo (M1) con la anon key, sin service_role: así se
    //    ven los mismos permisos y la misma RLS que usa la tienda.
    //    Misma forma que la ficha: columnas nuevas y los dos embeds, así también
    //    delata un PGRST200 (caché de esquema vieja) o un permiso faltante en
    //    fabricantes/franquicias, no solo las columnas.
    const anon = crearClientePublico();
    const modelo = anon
      ? await anon
          .from("productos")
          .select(
            "id,escala,altura_cm,material,fabricante:fabricantes(slug),franquicia:franquicias(slug)",
          )
          .limit(1)
      : null;
    checks.modelo_catalogo = modelo && !modelo.error ? "ok" : "fail";

    // Búsqueda (M2, fase 7b) como ANÓNIMO, igual que la tienda: delata la
    // migración faltante, un grant de más o de menos y la caché de esquema
    // vieja de PostgREST (PGRST202). por_pagina 0: solo cuenta, no trae filas.
    const busqueda = anon
      ? await anon.rpc("buscar_catalogo", { p_filtros: { por_pagina: 0 } })
      : null;
    checks.busqueda_catalogo = busqueda && !busqueda.error ? "ok" : "fail";

    // 6) Pagos: Mercado Pago configurado (informativo, no degrada).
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
    checks.db === "ok" &&
    checks.checkout === "ok" &&
    checks.catalogo === "ok" &&
    checks.modelo_catalogo === "ok" &&
    checks.busqueda_catalogo === "ok";
  if (!sano) {
    log("error", "health.degradado", { checks });
    return responder("degraded", 503);
  }
  return responder("ok", 200);
}
