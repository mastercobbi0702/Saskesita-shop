/**
 * Helpers de los e2e del panel de cobro (3i): archivos de prueba, sembrar una
 * ronda como la dejaría el panel (Storage + adjuntar_comprobante_panel), aprobar
 * por RPC y clics robustos contra la carrera de hidratación.
 */
import { createHash, randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { resolve } from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";
import { admin, type UsuarioPrueba } from "./clientes";
import { conComprobante } from "./pedido-confiable";
import { rondaDe, type PedidoCreado } from "./pedido-y-pago";
import { decidirSinSesion, exigirSesion, faltaSesion } from "./sesion";

const SESION_ADMIN = "tests/.auth/admin.json";
export const HAY_SESION_ADMIN = existsSync(resolve(process.cwd(), SESION_ADMIN));
// B7 T1: con EXIGIR_SESION=1 la spec que importa esto falla al cargarse si no hay sesión de
// admin, en lugar de saltarse todas sus pruebas (tests/helpers/sesion.ts). Solo en Playwright:
// las suites de Vitest que usan estos ayudantes no usan la sesión del navegador, y en el CI
// `npm run test:db` corre antes del proyecto setup (tests/unit/panel-cobro-sin-sesion.test.ts).
if (!process.env.VITEST && decidirSinSesion({ hay: HAY_SESION_ADMIN, exigir: exigirSesion() }) === "fallar") {
  throw faltaSesion(`la sesión de admin (${SESION_ADMIN})`);
}
/** El proyecto `dinero` no define storageState: se carga la sesión de admin aquí. */
export const ESTADO_SESION = HAY_SESION_ADMIN ? SESION_ADMIN : { cookies: [], origins: [] };

/** PNG válido de 1×1 (se puede dibujar: naturalWidth > 0). */
export const PNG_1X1 = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==",
  "base64",
);

/** PDF mínimo: empieza con %PDF, que es lo que revisa la firma de bytes. */
export const PDF_MINIMO = Buffer.from(
  "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n" +
    "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 200 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n",
);

/** Sube un archivo a `pedidos/<pedido>/<pago>/` y lo registra como ronda del panel. */
export async function adjuntarArchivo(
  staff: UsuarioPrueba,
  p: PedidoCreado,
  bytes: Buffer,
  mime: string,
  extension: string,
): Promise<string> {
  const ruta = `pedidos/${p.id}/${p.pagoId}/${randomUUID()}.${extension}`;
  const subida = await admin()
    .storage.from("comprobantes")
    .upload(ruta, bytes, { contentType: mime, upsert: false });
  if (subida.error) throw new Error(`subida: ${subida.error.message}`);
  const r = await staff.sb.rpc("adjuntar_comprobante_panel", {
    p_pago_id: p.pagoId,
    p_ruta: ruta,
    p_nota: "Comprobante de WhatsApp",
    p_sha256: createHash("sha256").update(bytes).digest("hex"),
    p_fecha_transferencia: null,
  });
  if (r.error) {
    // No dejar el objeto huérfano en el bucket si la BD no lo registró.
    await admin().storage.from("comprobantes").remove([ruta]);
    throw new Error(`adjuntar: ${r.error.message}`);
  }
  return ruta;
}

/** «Lo vi en mi banco» por RPC: una ronda sin archivo. */
export async function loViEnMiBancoRpc(staff: UsuarioPrueba, p: PedidoCreado, nota: string) {
  const r = await staff.sb.rpc("adjuntar_comprobante_panel", {
    p_pago_id: p.pagoId,
    p_ruta: null,
    p_nota: nota,
    p_sha256: null,
    p_fecha_transferencia: null,
  });
  if (r.error) throw new Error(`lo vi en mi banco: ${r.error.message}`);
}

/** Deja el pedido pagado (o en preventa_anticipo) por la vía de la 0036. */
export async function aprobarPorRpc(staff: UsuarioPrueba, p: PedidoCreado): Promise<void> {
  await conComprobante(p.pagoId);
  const { data: pago, error } = await admin().from("pagos").select("monto").eq("id", p.pagoId).single();
  if (error || !pago) throw new Error(`pago: ${error?.message}`);
  const r = await staff.sb.rpc("aprobar_revision", {
    p_pago_id: p.pagoId,
    p_comprobante_ids: await rondaDe(p.pagoId),
    p_monto_recibido: pago.monto,
    p_referencia: null,
  });
  if (r.error) throw new Error(`aprobar: ${r.error.message}`);
}

/** La tarjeta (o fila) de un pedido: el `li` que contiene su enlace «Pedido #…». */
export function tarjetaDe(page: Page, numero: string): Locator {
  return page.getByRole("listitem").filter({
    has: page.getByRole("link", { name: `Pedido #${numero.replace(/^#+/, "")}`, exact: true }),
  });
}

/**
 * B7-ter T3: la tarjeta tiene que estar en la página antes de pulsar. Sin esto, si la página aún no la
 * pintaba (un `goto` en un contexto de `nuevoContexto` no espera a `networkidle`), el «ya no está» del
 * final se cumplía de entrada y el ayudante regresaba sin aprobar ni rechazar nada.
 */
async function tarjetaPintada(tarjeta: Locator): Promise<void> {
  await expect(tarjeta, "la tarjeta del pedido está en la página").not.toHaveCount(0, { timeout: 30_000 });
}

/**
 * Aprueba con el monto que coincide; reintenta si el clic cae antes de hidratar.
 * Con `fecha` (AAAA-MM-DD) llena «Fecha de la transferencia», que la 0047 pide
 * para reactivar o compensar un tardío (B3 T7) y el panel para reactivar o
 * compensar (B3 T11): sin ella, «Confirmar aprobación» solo avisa.
 */
export async function aprobarEnTarjeta(tarjeta: Locator, fecha?: string): Promise<void> {
  await tarjetaPintada(tarjeta);
  await expect(async () => {
    if ((await tarjeta.count()) > 0) {
      const confirmar = tarjeta.getByRole("button", { name: "Confirmar aprobación" });
      if (await confirmar.isVisible()) {
        if (fecha) await tarjeta.getByLabel("Fecha de la transferencia (de tu estado de cuenta)").fill(fecha);
        await confirmar.click({ timeout: 2_000 });
      } else await tarjeta.getByRole("button", { name: /^✓ (Aprobar|Reactivar)$/ }).click({ timeout: 2_000 });
    }
    await expect(tarjeta).toHaveCount(0, { timeout: 5_000 });
  }).toPass({ timeout: 30_000 });
}

export async function rechazarEnTarjeta(tarjeta: Locator, motivo: string): Promise<void> {
  await tarjetaPintada(tarjeta);
  await expect(async () => {
    if ((await tarjeta.count()) > 0) {
      const confirmar = tarjeta.getByRole("button", { name: "Confirmar rechazo" });
      if (await confirmar.isVisible()) {
        await tarjeta.getByLabel("Motivo (lo verá la clienta)").fill(motivo);
        await confirmar.click({ timeout: 2_000 });
      } else {
        await tarjeta.getByRole("button", { name: "✕ Rechazar" }).click({ timeout: 2_000 });
      }
    }
    await expect(tarjeta).toHaveCount(0, { timeout: 5_000 });
  }).toPass({ timeout: 30_000 });
}
