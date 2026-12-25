import "server-only";
import { createHash } from "node:crypto";

import { conFaltante } from "@/lib/avisos/faltante";
import { conSinPena } from "@/lib/avisos/sin-pena";
import { conEntregaCorregida } from "@/lib/avisos/entrega-corregida";
import { PLANTILLAS, type TipoAviso } from "@/lib/avisos/plantillas";
import { componer, type Render } from "@/lib/avisos/plantillas/componer";
import { tokenDeAviso } from "@/lib/avisos/token-aviso";
import { correoActivo, enviarCorreo } from "@/lib/correo/resend";
import { log } from "@/lib/log";
import { capturarError } from "@/lib/observabilidad";
import { crearClienteAdmin } from "@/lib/supabase/admin";
import type { Database } from "@/types/supabase";

/**
 * Trabajador de la bandeja `avisos` (§3.8). Toma con service role, arma el
 * correo desde el `render` congelado (el mismo cuerpo en cada reintento) y lo
 * manda con `Idempotency-Key: aviso-<id>`. Nunca registra el HTML ni el token.
 */
type Aviso = Database["public"]["Tables"]["avisos"]["Row"];
type Cliente = NonNullable<ReturnType<typeof crearClienteAdmin>>;
type Resultado = "ok" | "error" | "descartado" | "reintento";

const CORTE_MS = 45_000;
// Va al correo ANTERIOR (3c): un enlace ahí abriría el pedido a quien ya no es su dueña.
// envio_corregido (0052) solo avisa del cambio: como correo_corregido, sin enlace a «Mi pedido».
const SIN_ENLACE = new Set(["correo_corregido", "envio_corregido"]);

const sitio = () => process.env.NEXT_PUBLIC_SITE_URL ?? "https://saskesitashop.com.mx";

async function marcar(
  sb: Cliente,
  id: number,
  resultado: "ok" | "error" | "descartar",
  error?: string,
): Promise<void> {
  const { error: e } = await sb.rpc("marcar_aviso", { p_id: id, p_resultado: resultado, p_error: error });
  if (e) capturarError("avisos.marcar.fallo", e, { aviso: id });
}

/**
 * B4 T5 (C/H3, D4; T&C 8.5 «te mandamos fotos»): el correo de una devolución recibida con
 * descuento por daño lleva las fotos, que viven en el bucket privado `devoluciones` y solo
 * baja el cliente de servicio. Si una no se puede bajar, lanza: el aviso queda en `error` y se
 * reintenta con el mismo cuerpo; nunca sale sin ellas.
 */
async function fotosDelDano(sb: Cliente, aviso: Aviso, render: Render) {
  const fotos = render.datos?.fotos;
  if (aviso.tipo !== "devolucion_recibida" || !Array.isArray(fotos)) return undefined;
  const adjuntos: { nombre: string; contenidoBase64: string }[] = [];
  for (const [i, ruta] of fotos.entries()) {
    if (typeof ruta !== "string") throw new Error("foto_del_dano_invalida");
    const { data, error } = await sb.storage.from("devoluciones").download(ruta);
    if (error || !data) throw new Error(`foto_del_dano_no_disponible ${error?.message ?? ""}`.trim());
    const extension = ruta.split(".").pop()?.toLowerCase() ?? "jpg";
    adjuntos.push({
      nombre: `foto-del-dano-${i + 1}.${extension}`,
      contenidoBase64: Buffer.from(await data.arrayBuffer()).toString("base64"),
    });
  }
  return adjuntos;
}

async function enviarUno(sb: Cliente, aviso: Aviso): Promise<Resultado> {
  const plantilla = PLANTILLAS[aviso.tipo as TipoAviso];
  const render = aviso.render as unknown as Render | null;
  if (new Date(aviso.caduca_en).getTime() <= Date.now()) {
    await marcar(sb, aviso.id, "descartar", "caducado");
    return "descartado";
  }
  if (!plantilla || !render) {
    await marcar(sb, aviso.id, "descartar", "sin_plantilla");
    return "descartado";
  }
  if (!render.para?.length) {
    await marcar(sb, aviso.id, "descartar", "sin_destinatario");
    return "descartado";
  }
  try {
    // B3-bis T23: con dinero de menos, el rechazo y los recordatorios piden solo lo que falta.
    // Antes de registrar el enlace: si no se puede leer, no queda nada a medias.
    // B5 T8: el recordatorio de lo devuelto «sin pena» (0049) lo dice igual que el primer ofrecimiento.
    // Parte 2 (0052): la dirección corregida se lee de la bitácora al enviar (el render no la lleva).
    const conLoQueFalta = await conEntregaCorregida(sb, await conSinPena(sb, await conFaltante(sb, render)));
    // B4 T5: igual con las fotos del daño (si falta una, se reintenta sin registrar el enlace).
    const adjuntos = await fotosDelDano(sb, aviso, render);
    let enlace: string | null = null;
    if (aviso.para === "clienta" && aviso.pedido_id && !SIN_ENLACE.has(aviso.tipo)) {
      const token = tokenDeAviso(aviso.id);
      const hash = createHash("sha256").update(token).digest("hex");
      const { data: acceso, error } = await sb.rpc("registrar_acceso_aviso", {
        p_aviso_id: aviso.id,
        p_token_hash: `\\x${hash}`,
      });
      // {ok:false} (SIN_ACCESO, 3c): un enlace sin fila en pedido_accesos no abriría nada.
      if (error || (acceso as { ok?: boolean } | null)?.ok === false)
        throw new Error(`registrar_acceso_aviso ${error?.code ?? "sin_acceso"}`);
      enlace = `${sitio()}/p/${token}`;
    }
    const correo = componer(plantilla(conLoQueFalta, sitio()), conLoQueFalta, {
      enlace,
      sitio: sitio(),
      paraTienda: aviso.para === "tienda",
    });
    const r = await enviarCorreo({
      para: render.para,
      asunto: correo.asunto,
      html: correo.html,
      texto: correo.texto,
      responderA: aviso.para === "clienta" ? (render.tienda.correo ?? undefined) : undefined,
      llaveIdempotencia: `aviso-${aviso.id}`,
      adjuntos,
    });
    // 409 (§13 riesgo 16) se distingue por el código de Resend: `invalid_idempotent_request` = esta
    // llave ya se aceptó antes con otro contenido → enviado; `concurrent_idempotent_requests` = el
    // primer envío sigue en curso → se reintenta sin contarlo como fallo; cualquier otro 409 es error.
    if (r.ok || (r.status === 409 && r.codigo === "invalid_idempotent_request")) {
      await marcar(sb, aviso.id, "ok");
      return "ok";
    }
    if (r.status === 409 && r.codigo === "concurrent_idempotent_requests") {
      await marcar(sb, aviso.id, "error", `http_409_${r.codigo}`);
      return "reintento";
    }
    await marcar(sb, aviso.id, "error", `http_${r.status ?? "red"}`);
    return "error";
  } catch (e) {
    const mensaje = (e instanceof Error ? e.message : String(e)).replace(/skp_[A-Za-z0-9_-]+/g, "skp_[oculto]");
    await marcar(sb, aviso.id, "error", mensaje.slice(0, 200));
    log("warn", "avisos.envio_fallido", { aviso: aviso.id, tipo: aviso.tipo });
    return "error";
  }
}

export async function procesarAvisos({
  limite = 20,
  pedidoId,
}: { limite?: number; pedidoId?: string } = {}): Promise<{ enviados: number; fallidos: number }> {
  const resultado = { enviados: 0, fallidos: 0 };
  // Sin Resend o sin secreto no se toma nada: los avisos esperan (y el banner lo marca).
  if (!correoActivo() || !process.env.SK_SECRETO_ENLACES) return resultado;
  const sb = crearClienteAdmin();
  if (!sb) return resultado;

  const inicio = Date.now();
  const { data, error } = await sb.rpc("tomar_avisos", { p_limite: limite, p_pedido_id: pedidoId });
  if (error) {
    capturarError("avisos.tomar.fallo", error);
    return resultado;
  }
  for (const aviso of (data ?? []) as Aviso[]) {
    // shortcut: los que no alcanzan a salir siguen tomados hasta que vence su arriendo (10 min).
    if (Date.now() - inicio > CORTE_MS) break;
    const r = await enviarUno(sb, aviso);
    if (r === "ok") resultado.enviados++;
    if (r === "error") resultado.fallidos++;
  }
  return resultado;
}
