/**
 * Ayudantes de Playwright para el chat (contrato 5.12). P3·T6 crea los de la clienta; P4·T10 y P5·T7
 * agregan los suyos al final.
 */
import { expect, type APIRequestContext, type Locator, type Page } from "@playwright/test";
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

// P4·T10
const contenidoPanel = (page: Page) => page.locator("#contenido");

/** La lista de mensajes (role="log") dentro de #contenido. */
export function mensajesPanel(page: Page): Locator {
  return contenidoPanel(page).getByRole("log");
}

/** El renglón de la bandeja que enlaza a esa conversación. */
export function filaBandeja(page: Page, conversacionId: string): Locator {
  return contenidoPanel(page).locator(`a[href="/panel/mensajes/${conversacionId}"]`);
}

/** Escribe en «Tu mensaje» (dentro de #contenido), pulsa «Enviar» y espera el mensaje en la lista. */
export async function contestarEnPanel(page: Page, texto: string): Promise<void> {
  const caja = contenidoPanel(page).getByRole("textbox", { name: "Tu mensaje" });
  await caja.fill(texto);
  await contenidoPanel(page).getByRole("button", { name: "Enviar", exact: true }).click();
  await expect(caja).toHaveValue("", { timeout: 15_000 });
  await expect(mensajesPanel(page).getByText(texto)).toBeVisible();
}

/** Agrega fotos con el input de «Agregar fotos» (dentro de #contenido) y espera a que «Enviar» se habilite. */
export async function adjuntarEnPanel(
  page: Page,
  archivos: { name: string; mimeType: string; buffer: Buffer }[],
): Promise<void> {
  await contenidoPanel(page).locator('input[type="file"]').setInputFiles(archivos);
  await expect(contenidoPanel(page).getByText("Subiendo…")).toHaveCount(0, { timeout: 30_000 });
  await expect(contenidoPanel(page).getByRole("button", { name: "Enviar", exact: true })).toBeEnabled();
}

/** _chat_registrar_mensaje como postgres, del lado de la clienta: el mismo efecto que escribir en la tienda web. */
export async function escribeLaClienta(o: {
  conversacionId: string;
  texto: string;
  pedidoId?: string | null;
}): Promise<number> {
  const [f] = await consultaPg<{ r: { ok: boolean; mensaje_id?: number; error?: string } }>(
    "select public._chat_registrar_mensaje($1::uuid, 'clienta', null, null, $2::uuid, $3, '{}'::uuid[], 0) as r",
    [o.conversacionId, o.pedidoId ?? null, o.texto],
  );
  if (!f.r.ok) throw new Error(`escribeLaClienta: ${f.r.error}`);
  return Number(f.r.mensaje_id);
}

// P5·T7
/**
 * Pone `enviar_desde` en el pasado a los avisos pendientes de esa conversación, quita la pausa de la bandeja
 * (como abrirBandejaDe), llama POST /api/avisos/procesar con `Bearer ${process.env.CRON_SECRET}` hasta que no
 * quede ninguno pendiente de ella (cinco vueltas como máximo) y vuelve a pausar (como cerrarBandeja).
 */
export async function adelantarAvisosChat(request: APIRequestContext, conversacionId: string): Promise<void> {
  const PENDIENTE = "enviado_en is null and descartado_en is null";
  // Los de otras conversaciones que ya podían salir se apartan, como descartarAjenos de
  // correos-bandeja.encendido.spec.ts: la ruta toma 20 por vuelta y por id, y sin esto los de esta
  // conversación podrían no entrar.
  await consultaPg(
    `update public.avisos set descartado_en = now(), ultimo_error = 'e2e_chat'
      where ${PENDIENTE} and enviar_desde <= now() and coalesce(datos->>'conversacion_id', '') <> $1`,
    [conversacionId],
  );
  await consultaPg(
    `update public.avisos set enviar_desde = now() - interval '1 minute'
      where ${PENDIENTE} and datos->>'conversacion_id' = $1`,
    [conversacionId],
  );
  await consultaPg(`update public.configuracion set valor = valor || '{"pausado": false}'::jsonb where clave = 'avisos'`);
  try {
    for (let vuelta = 1; vuelta <= 5; vuelta++) {
      const r = await request.post("/api/avisos/procesar", {
        headers: { authorization: `Bearer ${process.env.CRON_SECRET}` },
      });
      expect(r.status(), await r.text()).toBe(200);
      const [{ quedan }] = await consultaPg<{ quedan: number }>(
        `select count(*)::int as quedan from public.avisos where ${PENDIENTE} and datos->>'conversacion_id' = $1`,
        [conversacionId],
      );
      if (quedan === 0) return;
    }
    throw new Error(`adelantarAvisosChat: después de 5 vueltas siguen avisos pendientes de ${conversacionId}`);
  } finally {
    await consultaPg(`update public.configuracion set valor = valor || '{"pausado": true}'::jsonb where clave = 'avisos'`);
  }
}
