import { procesarAvisos } from "@/lib/avisos/procesar";
import { autorizarCron } from "@/lib/seguridad/cron";

/**
 * Disparador de la bandeja de avisos. Lo llama pg_net cada 5 minutos
 * (`disparar_avisos`, POST) y se puede llamar a mano con GET. Protegido por
 * CRON_SECRET (Bearer); sin el secreto queda cerrado (503).
 */
export const dynamic = "force-dynamic";
export const maxDuration = 60;

async function manejar(req: Request): Promise<Response> {
  const noAutorizado = autorizarCron(req);
  if (noAutorizado) return noAutorizado;
  const r = await procesarAvisos({ limite: 20 });
  return Response.json({ ok: true, ...r });
}

export { manejar as GET, manejar as POST };
