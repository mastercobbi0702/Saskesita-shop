import "server-only";
import { timingSafeEqual } from "node:crypto";

/**
 * Autoriza una petición de un cron (Vercel Cron) por el header
 * `Authorization: Bearer ${CRON_SECRET}`. Centraliza el guard que antes estaba
 * duplicado en las tres rutas `src/app/api/cron/*`.
 *
 * Devuelve `null` si la petición está autorizada, o la `Response` de error a
 * devolver tal cual:
 *  - 503 si `CRON_SECRET` no está configurado (el endpoint queda CERRADO: sin el
 *    secreto no es disparable por nadie).
 *  - 401 si el header no coincide con el secreto.
 */
export function autorizarCron(req: Request): Response | null {
  const secret = process.env.CRON_SECRET;
  if (!secret) {
    return Response.json(
      { error: "CRON_SECRET no configurado" },
      { status: 503 },
    );
  }
  // timingSafeEqual lanza con largos distintos: el largo distinto se rechaza antes.
  const esperado = Buffer.from(`Bearer ${secret}`);
  const recibido = Buffer.from(req.headers.get("authorization") ?? "");
  if (recibido.length !== esperado.length || !timingSafeEqual(recibido, esperado)) {
    return Response.json({ error: "no autorizado" }, { status: 401 });
  }
  return null;
}
