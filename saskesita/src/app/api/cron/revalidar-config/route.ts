import { revalidateTag } from "next/cache";
import { autorizarCron } from "@/lib/seguridad/cron";

/**
 * Invalida la caché de la configuración pública (etiqueta `config`) después de
 * un cambio hecho por SQL: aplicar 0036, `0036_activar.sql` o cualquier UPDATE
 * a `configuracion` (§2.2 punto 8, §11 Paso 1.5). Sin esto la tienda vería el
 * cambio hasta una hora después. Fuera de una Server Action se usa
 * `{ expire: 0 }` (revalidateTag.md, Next 16). Protegido por CRON_SECRET.
 * También invalida `legales` (B7 T2): los documentos `legal_*` de `configuracion`
 * y la versión vigente de los Términos se cachean con esa etiqueta, y un cambio
 * suyo por SQL tampoco debe tardar una hora en verse.
 */
export const dynamic = "force-dynamic";

export async function GET(req: Request): Promise<Response> {
  const noAutorizado = autorizarCron(req);
  if (noAutorizado) return noAutorizado;
  revalidateTag("config", { expire: 0 });
  revalidateTag("legales", { expire: 0 });
  return Response.json({ ok: true });
}
