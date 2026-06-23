import { log } from "@/lib/log";
import { crearClienteAdmin } from "@/lib/supabase/admin";
import { correoActivo, enviarCorreo } from "@/lib/correo/resend";
import { correoStockBajo } from "@/lib/correo/plantillas";
import { obtenerConfigCheckout } from "@/lib/datos/pedidos";
import { UMBRAL_STOCK_BAJO } from "@/lib/constantes";

/**
 * Cron de alerta de stock bajo (CLI-E). Pensado para Vercel Cron (ver
 * vercel.json), que llama a esta ruta con `Authorization: Bearer ${CRON_SECRET}`.
 *
 * Busca las variantes activas con disponible ≤ umbral y, si hay y el correo
 * está configurado (Resend), envía un aviso al correo de contacto de la tienda.
 * Sin `CRON_SECRET` configurado el endpoint queda CERRADO (no es disparable).
 */
export const dynamic = "force-dynamic";

interface FilaStockBajo {
  producto: string;
  variante: string | null;
  disponible: number;
}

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

  const { data, error } = await supabase.rpc("productos_stock_bajo", {
    p_umbral: UMBRAL_STOCK_BAJO,
  });
  if (error) {
    log("error", "cron.stock_bajo.query_fail", { error: error.message });
    return Response.json({ error: "consulta falló" }, { status: 500 });
  }

  const items = (data ?? []) as FilaStockBajo[];
  let correoEnviado = false;

  if (items.length > 0 && correoActivo()) {
    try {
      const config = await obtenerConfigCheckout();
      const para = config.contacto?.email?.trim();
      if (para) {
        const { asunto, html } = correoStockBajo(items);
        const r = await enviarCorreo({ para, asunto, html });
        correoEnviado = r.ok;
      } else {
        log("warn", "cron.stock_bajo.sin_destinatario", {});
      }
    } catch (e) {
      log("warn", "cron.stock_bajo.correo_fail", {
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }

  return Response.json({
    stock_bajo: items.length,
    correo_enviado: correoEnviado,
  });
}
