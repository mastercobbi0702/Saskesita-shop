/**
 * Ayudantes de Playwright para el chat (contrato 5.12). P3·T6 crea los de la clienta; P4·T10 y P5·T7
 * agregan los suyos al final.
 */
import { expect, type Locator, type Page } from "@playwright/test";
import { consultaPg } from "./pedido-confiable";

// P3·T6
/** La región de la conversación: «Mensajes con la tienda» en «Mi pedido» o la de «Mi cuenta → Mensajes». */
export function seccionMensajes(page: Page): Locator {
  return page.getByRole("region", { name: /^Mensajes con (la tienda|Saskesita)$/ });
}

/** Escribe en «Tu mensaje», pulsa «Enviar» y espera a que la caja quede vacía (el envío salió bien). */
export async function escribirYEnviar(page: Page, texto: string): Promise<void> {
  const seccion = seccionMensajes(page);
  const caja = seccion.getByRole("textbox", { name: "Tu mensaje" });
  await caja.fill(texto);
  await seccion.getByRole("button", { name: "Enviar" }).click();
  await expect(caja).toHaveValue("", { timeout: 15_000 });
}

/** Elige fotos con «Agregar fotos» y espera a que ninguna siga «Subiendo…». */
export async function adjuntar(
  page: Page,
  archivos: { name: string; mimeType: string; buffer: Buffer }[],
): Promise<void> {
  const seccion = seccionMensajes(page);
  await seccion.locator('input[type="file"]').setInputFiles(archivos);
  await expect(seccion.getByText("Subiendo…")).toHaveCount(0, { timeout: 30_000 });
}

/** _chat_registrar_mensaje como postgres, del lado de la tienda: el mismo efecto que contestar en el panel. */
export async function contestarDesdeLaBase(o: {
  conversacionId: string;
  texto: string;
  personalId?: string | null;
}): Promise<number> {
  const [f] = await consultaPg<{ r: { ok: boolean; mensaje_id?: number; error?: string } }>(
    "select public._chat_registrar_mensaje($1::uuid, 'tienda', $2::uuid, null, null, $3, '{}'::uuid[], 0) as r",
    [o.conversacionId, o.personalId ?? null, o.texto],
  );
  if (!f.r.ok) throw new Error(`contestarDesdeLaBase: ${f.r.error}`);
  return Number(f.r.mensaje_id);
}

export async function conversacionDe(o: { clienteId?: string; pedidoId?: string }): Promise<string | null> {
  if (!o.clienteId && !o.pedidoId) return null;
  const filas = await consultaPg<{ id: string }>(
    "select id from public.conversaciones where cliente_id = $1::uuid or pedido_id = $2::uuid",
    [o.clienteId ?? null, o.pedidoId ?? null],
  );
  return filas[0]?.id ?? null;
}
