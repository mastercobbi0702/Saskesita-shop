import { procesarAvisos } from "@/lib/avisos/procesar";
import { capturarError } from "@/lib/observabilidad";
import { autorizarCron } from "@/lib/seguridad/cron";
import { crearClienteAdmin } from "@/lib/supabase/admin";

/**
 * Cron de Vercel (07:00 UTC, una vez al día): cancela los pedidos sin pagar
 * vencidos y libera su reserva (`liberar_reservas_vencidas`). Desde la fase 3
 * es además el respaldo diario de pg_cron (§3.8): programa los recordatorios,
 * procesa la bandeja de avisos y, solo con LIMPIEZA_HUERFANOS=on, borra las
 * subidas huérfanas de `pedidos/`.
 *
 * C-028: un fallo alerta vía Sentry (`capturarError`), no se pierde.
 * Protegido por `CRON_SECRET` (Bearer). Sin el secreto queda cerrado.
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

type Admin = NonNullable<ReturnType<typeof crearClienteAdmin>>;

// Apagada hasta que el respaldo del bucket corra con datos (#83, §5): un borrado sin respaldo no se recupera.
async function limpiarHuerfanos(supabase: Admin): Promise<number | null> {
  if (process.env.LIMPIEZA_HUERFANOS !== "on") return null;
  const { data, error } = await supabase.rpc("subidas_huerfanas", { p_dias: 7, p_tope: 20 });
  if (error) {
    capturarError("cron.huerfanos.fallo", error);
    return null;
  }
  const { rutas, alerta } = (data ?? {}) as { rutas?: string[]; alerta?: string | null };
  if (alerta) capturarError("cron.huerfanos.alerta", new Error(alerta));
  if (!rutas?.length) return 0;
  const { error: e } = await supabase.storage.from("comprobantes").remove(rutas);
  if (e) {
    capturarError("cron.huerfanos.borrado_fallo", e);
    return null;
  }
  return rutas.length;
}

export async function GET(req: Request) {
  const noAutorizado = autorizarCron(req);
  if (noAutorizado) return noAutorizado;

  const supabase = crearClienteAdmin();
  if (!supabase) {
    return Response.json({ error: "service role no configurado" }, { status: 503 });
  }

  const { data, error } = await supabase.rpc("liberar_reservas_vencidas");
  if (error) {
    capturarError("cron.liberar_reservas.fallo", error);
    return Response.json({ error: "job falló" }, { status: 500 });
  }

  const recordatorios = await supabase.rpc("programar_recordatorios");
  if (recordatorios.error) capturarError("cron.programar_recordatorios.fallo", recordatorios.error);
  const avisos = await procesarAvisos({ limite: 20 });
  const huerfanos = await limpiarHuerfanos(supabase);

  return Response.json({
    ok: true,
    resultado: data ?? null,
    recordatorios: recordatorios.data ?? null,
    avisos,
    huerfanos,
  });
}
