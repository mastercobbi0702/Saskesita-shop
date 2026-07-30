import { crearClienteAdmin } from "@/lib/supabase/admin";
import { capturarError } from "@/lib/observabilidad";
import { autorizarCron } from "@/lib/seguridad/cron";

/**
 * Cron de Vercel: libera la reserva de stock de los pedidos sin pagar vencidos
 * (más de 24 h), devolviendo esas unidades al inventario disponible.
 *
 * C-028: la programación por pg_cron se envolvía en `exception when others` y,
 * si la extensión no está disponible, fallaba EN SILENCIO — las reservas nunca
 * se liberaban. Este endpoint da un disparador CONFIABLE (Vercel Cron) y
 * OBSERVABLE: un fallo alerta vía Sentry (`capturarError`), no se pierde.
 *
 * Protegido por `CRON_SECRET` (Bearer). Sin el secreto queda cerrado.
 */
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const noAutorizado = autorizarCron(req);
  if (noAutorizado) return noAutorizado;

  const supabase = crearClienteAdmin();
  if (!supabase) {
    return Response.json(
      { error: "service role no configurado" },
      { status: 503 },
    );
  }

  const { data, error } = await supabase.rpc("liberar_reservas_vencidas");
  if (error) {
    capturarError("cron.liberar_reservas.fallo", error);
    return Response.json({ error: "job falló" }, { status: 500 });
  }

  return Response.json({ ok: true, resultado: data ?? null });
}
