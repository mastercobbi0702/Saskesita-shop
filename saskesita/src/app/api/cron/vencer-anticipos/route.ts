import { crearClienteAdmin } from "@/lib/supabase/admin";
import { capturarError } from "@/lib/observabilidad";

/**
 * Cron de Vercel: vence las preventas cuyo anticipo no se liquidó a tiempo
 * (cancela el pedido y abona el anticipo como saldo a favor, según la RPC).
 *
 * C-028: mismo problema que liberar-reservas — el pg_cron podía fallar en
 * silencio. Este disparador es confiable y observable (Sentry ante fallo).
 *
 * Protegido por `CRON_SECRET` (Bearer). Sin el secreto queda cerrado.
 */
export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return Response.json(
      { error: "CRON_SECRET no configurado" },
      { status: 503 },
    );
  }
  if (req.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ error: "no autorizado" }, { status: 401 });
  }

  const supabase = crearClienteAdmin();
  if (!supabase) {
    return Response.json(
      { error: "service role no configurado" },
      { status: 503 },
    );
  }

  const { data, error } = await supabase.rpc("vencer_anticipos_preventa");
  if (error) {
    capturarError("cron.vencer_anticipos.fallo", error);
    return Response.json({ error: "job falló" }, { status: 500 });
  }

  return Response.json({ ok: true, resultado: data ?? null });
}
