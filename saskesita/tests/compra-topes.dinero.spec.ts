/**
 * B7-bis T4 · F8/7 (área 3 de la matriz): lo que ve la clienta en «Mi pedido» al llegar a cada tope
 * de comprobantes (configuración `plazos`, 0036 §C): 3 en revisión a la vez, 8 en total, 3 rondas
 * rechazadas, 6 autorizaciones al día por pago y la cuota diaria de toda la tienda.
 * La clienta entra por su enlace (`/p/<token>`) con su propia IP (R14) y sube desde la pantalla;
 * cada tope se revisa en la pantalla y en la base. La cuota diaria es de toda la tienda: esa prueba
 * corre con el candado exclusivo de la configuración (tests/fixtures.ts) y deja el conteo como estaba.
 */
import "./helpers/setup-ws";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { ipDePrueba } from "./helpers/acceso";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { credencialesPresentes, TIENDA_ENCENDIDA } from "./helpers/entorno";
import { PNG_1X1 } from "./helpers/panel-cobro";
import { conComprobante, consultaPg, pedidoConToken, type PedidoConToken } from "./helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "./helpers/siembra";

/** La fecha y hora como las pinta la tienda web (`fechaHoraCentro`), armada aquí con Intl. */
const enCentro = (instante: Date | string) =>
  `${new Intl.DateTimeFormat("es-MX", {
    weekday: "short",
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
    timeZone: "America/Mexico_City",
  }).format(new Date(instante))} (hora del Centro)`;

/** La ventana del día de `consumir_rate_limit` (0029): el epoch redondeado a 86 400 s. */
const VENTANA_DIA = "to_timestamp(floor(extract(epoch from now()) / 86400) * 86400)";

const sigue = (page: Page) => page.getByRole("region", { name: "Lo que sigue" });

/** «Mi pedido» por el enlace del correo. */
async function abrirMiPedido(page: Page, p: PedidoConToken): Promise<void> {
  await page.goto(`/p/${p.token}`);
  await expect(page).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
}

/** Sube una imagen desde el botón `etiqueta` de «Lo que sigue». */
async function subir(page: Page, etiqueta: string): Promise<void> {
  await sigue(page)
    .locator(`input[type="file"][aria-label="${etiqueta}"]`)
    .setInputFiles({ name: "comprobante.png", mimeType: "image/png", buffer: PNG_1X1 });
}

const comprobantes = async (pagoId: string) =>
  (await consultaPg<{ n: number }>("select count(*)::int as n from public.comprobantes where pago_id = $1", [pagoId]))[0].n;
const venceDe = async (pagoId: string) =>
  (await consultaPg<{ vence: Date }>("select vence_en as vence from public.pagos where id = $1", [pagoId]))[0].vence;

test.describe("E2E · los topes de comprobantes en «Mi pedido» (B7-bis T4, F8/7)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");

  let jefa: UsuarioPrueba;
  test.beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin("administradora");
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });
  test.beforeEach(async ({ page }) => {
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
  });

  /** Una ronda de `n` comprobantes rechazada desde el panel. */
  async function rondaRechazada(p: PedidoConToken, n: number, faltante: number | null = null): Promise<void> {
    const ids: string[] = [];
    for (let i = 0; i < n; i++) ids.push(await conComprobante(p.pagoId));
    const r = await jefa.sb.rpc("rechazar_revision", {
      p_pago_id: p.pagoId,
      p_comprobante_ids: ids,
      p_motivo: "La imagen no se lee bien",
      p_tipo: faltante ? "monto_incompleto" : "otro",
      p_faltante: faltante ?? undefined,
    });
    expect(r.error, r.error?.message).toBeNull();
  }

  test("3 en revisión: el botón que ya estaba en la pantalla dice que ya no puede, y al recargar desaparece", async ({ page }) => {
    const p = await pedidoConToken();
    await conComprobante(p.pagoId);
    await conComprobante(p.pagoId);
    await abrirMiPedido(page, p);
    await expect(sigue(page).getByRole("heading", { name: "Comprobante en revisión" })).toBeVisible();
    await expect(sigue(page).getByRole("button", { name: "Agregar otro comprobante" })).toBeVisible();

    // Mientras la página está abierta, la tienda adjunta el tercero.
    await conComprobante(p.pagoId);
    await subir(page, "Agregar otro comprobante");
    await expect(
      sigue(page).getByRole("alert").filter({ hasText: "Ya no puedes subir más comprobantes desde el sitio. Escríbenos y lo resolvemos contigo." }),
    ).toBeVisible();
    expect(await comprobantes(p.pagoId)).toBe(3);

    await page.reload();
    await expect(sigue(page).getByRole("heading", { name: "Comprobante en revisión" })).toBeVisible();
    await expect(sigue(page).getByRole("button", { name: "Agregar otro comprobante" })).toHaveCount(0);
    await expect(sigue(page).locator('input[type="file"]')).toHaveCount(0);
  });

  test("3 rondas rechazadas: el motivo y «Ya no puedes subir comprobantes desde el sitio…», sin botón ni intentos", async ({ page }) => {
    const p = await pedidoConToken();
    for (let i = 0; i < 3; i++) await rondaRechazada(p, 1);
    const vence = await venceDe(p.pagoId);
    const [{ whatsapp }] = await consultaPg<{ whatsapp: string | null }>(
      "select valor ->> 'whatsapp' as whatsapp from public.configuracion where clave = 'contacto'",
    );

    await abrirMiPedido(page, p);
    const caja = sigue(page);
    await expect(caja).toContainText("No pudimos aceptar tu comprobante: La imagen no se lee bien.");
    // Borrador legal §4.6, «Tercer rechazo».
    await expect(caja).toContainText(
      `Ya no puedes subir comprobantes desde el sitio. Escríbenos ${TIENDA_ENCENDIDA ? "un mensaje" : "por WhatsApp"} antes del ${enCentro(vence)}; si nos escribes a tiempo, tu pedido no se cancela hasta que lo resolvamos contigo.`,
    );
    await expect(caja).not.toContainText("Te queda");
    await expect(caja.locator('input[type="file"]')).toHaveCount(0);
    await expect(caja.getByRole("button", { name: "Subir comprobante" })).toHaveCount(0);
    // Con el WhatsApp de la tienda configurado, el enlace para escribir (no con el de relleno).
    const digitos = (whatsapp ?? "").replace(/\D/g, "");
    const ayuda = caja.getByRole("link", { name: "Escribir por WhatsApp" });
    if (TIENDA_ENCENDIDA) {
      // Diseño 13.2: con la tienda encendida, «Mi pedido» lleva al chat, no a WhatsApp.
      await expect(caja.getByRole("link", { name: "Escribir un mensaje" })).toHaveAttribute(
        "href",
        `/pedido/${p.numero}#mensajes`,
      );
      await expect(ayuda).toHaveCount(0);
    } else if (digitos && digitos !== "527440000000") {
      await expect(ayuda).toHaveAttribute("href", new RegExp(`^https://wa\\.me/${digitos}\\?text=`));
    } else {
      await expect(ayuda).toHaveCount(0);
    }
  });

  test("8 comprobantes en total (con 2 rondas rechazadas): ya no puede subir y se le dice qué falta", async ({ page }) => {
    const p = await pedidoConToken(); // 300 + 200 de envío
    await rondaRechazada(p, 3);
    await rondaRechazada(p, 3);
    await rondaRechazada(p, 2, 100); // «monto incompleto»: no cuenta como rechazo, sí como comprobante
    expect(await comprobantes(p.pagoId)).toBe(8);
    const vence = await venceDe(p.pagoId);

    await abrirMiPedido(page, p);
    const caja = sigue(page);
    await expect(caja).toContainText(`Recibimos $400.00; faltan $100.00.`);
    await expect(caja).toContainText(
      `Ya no puedes subir comprobantes desde el sitio. Escríbenos ${TIENDA_ENCENDIDA ? "un mensaje" : "por WhatsApp"} antes del ${enCentro(vence)}; si nos escribes a tiempo, tu pedido no se cancela hasta que lo resolvamos contigo.`,
    );
    await expect(caja).not.toContainText("Sube el comprobante del resto");
    await expect(caja.locator('input[type="file"]')).toHaveCount(0);
  });

  test("6 autorizaciones al día por pago: la séptima dice «Demasiados intentos…» y no entra nada", async ({ page }) => {
    const p = await pedidoConToken();
    await abrirMiPedido(page, p);
    await expect(sigue(page).getByRole("button", { name: "Subir comprobante" })).toBeVisible();

    // Hoy ya pidió subir 6 veces para este pago.
    await consultaPg(
      `insert into public.rate_limits (clave, ventana_inicio, conteo) values ($1, ${VENTANA_DIA}, 6)
       on conflict (clave, ventana_inicio) do update set conteo = 6`,
      [`subida:${p.pagoId}`],
    );
    await subir(page, "Subir comprobante");
    await expect(
      sigue(page).getByRole("alert").filter({ hasText: "Demasiados intentos. Espera unos minutos e inténtalo de nuevo." }),
    ).toBeVisible();
    // La base contó el séptimo intento y no registró ningún comprobante.
    const [{ conteo }] = await consultaPg<{ conteo: number }>(
      `select conteo from public.rate_limits where clave = $1 and ventana_inicio = ${VENTANA_DIA}`,
      [`subida:${p.pagoId}`],
    );
    expect(conteo).toBe(7);
    expect(await comprobantes(p.pagoId)).toBe(0);
    await expect(sigue(page).getByRole("button", { name: "Subir comprobante" })).toBeEnabled();
  });

  test.describe("la cuota diaria de toda la tienda (candado exclusivo)", () => {
    test.use({ configGlobal: "exclusivo" });

    test("con la cuota del día agotada: «Por ahora no podemos recibir archivos…» y no entra nada", async ({ page }) => {
      const p = await pedidoConToken();
      await abrirMiPedido(page, p);
      await expect(sigue(page).getByRole("button", { name: "Subir comprobante" })).toBeVisible();

      const [{ cuota }] = await consultaPg<{ cuota: number }>("select public._plazo('cuota_subidas_dia')::int as cuota");
      const antes = await consultaPg<{ conteo: number }>(
        `select conteo from public.rate_limits where clave = 'subidas:global' and ventana_inicio = ${VENTANA_DIA}`,
      );
      await consultaPg(
        `insert into public.rate_limits (clave, ventana_inicio, conteo) values ('subidas:global', ${VENTANA_DIA}, $1)
         on conflict (clave, ventana_inicio) do update set conteo = $1`,
        [cuota],
      );
      try {
        await subir(page, "Subir comprobante");
        await expect(
          sigue(page)
            .getByRole("alert")
            .filter({ hasText: "Por ahora no podemos recibir archivos. Escríbenos y lo resolvemos contigo." }),
        ).toBeVisible();
        expect(await comprobantes(p.pagoId)).toBe(0);
      } finally {
        // El conteo del día queda como estaba (las demás pruebas suben comprobantes).
        if (antes.length) {
          await consultaPg(
            `update public.rate_limits set conteo = $1 where clave = 'subidas:global' and ventana_inicio = ${VENTANA_DIA}`,
            [antes[0].conteo],
          );
        } else {
          await consultaPg(`delete from public.rate_limits where clave = 'subidas:global' and ventana_inicio = ${VENTANA_DIA}`);
        }
      }
    });
  });
});
