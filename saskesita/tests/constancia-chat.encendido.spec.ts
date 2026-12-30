/**
 * P6·T9 · Diseño 17.8 (E2E): una invitada escribe en «Mi pedido» «Quiero cancelar mi pedido»; la dueña registra
 * «La clienta canceló…» eligiendo «Por mensaje en la tienda web» y ese mensaje; la nota se llena sola, no se
 * teclea la hora y la bitácora lo dice. Después, una devolución desde «Reembolsos» con un mensaje. Axe en los dos
 * formularios (G30). Corre con la tienda encendida en la base LOCAL:
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=desechable-chat RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project=encendido --workers 1 tests/constancia-chat.encendido.spec.ts
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { nuevoContexto } from "./helpers/acceso";
import { sembrarConversacion, sembrarMensaje } from "./helpers/chat";
import { escribirYEnviar, seccionMensajes } from "./helpers/chat-e2e";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { consultaPg, pedidoConToken } from "./helpers/pedido-confiable";
import { esperarRecarga } from "./helpers/recarga-panel";
import { pedidoEntregado } from "./helpers/reembolsos-e2e";
import { asegurarConfig, limpiarTodo } from "./helpers/siembra";

test.describe.configure({ mode: "serial" });
// El panel con la sesión de la administradora compartida (sin enrolar factores, R14).
test.use({ storageState: ESTADO_SESION });

const TEXTO = "Quiero cancelar mi pedido, ya no lo necesito";
const nota = (id: number, texto: string) => `Mensaje en la tienda web n.º ${id}: «${texto}»`;

async function sinViolaciones(page: Page, selector: string): Promise<void> {
  const axe = await new AxeBuilder({ page }).include(selector).withTags(["wcag2a", "wcag2aa"]).analyze();
  expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
}

/** El último mensaje de la clienta en la conversación de ese pedido (id y hora, de la base). */
async function ultimoDeLaClienta(pedidoId: string): Promise<{ id: number; creado_en: Date }> {
  const [m] = await consultaPg<{ id: string; creado_en: Date }>(
    `select m.id, m.creado_en
       from public.mensajes m join public.conversaciones c on c.id = m.conversacion_id
      where c.pedido_id = $1 and m.autor = 'clienta'
      order by m.id desc limit 1`,
    [pedidoId],
  );
  expect(m, "la clienta escribió en la conversación del pedido").toBeTruthy();
  return { id: Number(m.id), creado_en: new Date(m.creado_en) };
}

let jefa: UsuarioPrueba;

test.describe("E2E · el mensaje de la tienda web como constancia (P6)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes(),
    "Solo con PRUEBA_ENCENDIDO=1 y Supabase local.",
  );
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  test.beforeAll(async () => {
    test.setTimeout(120_000);
    await asegurarConfig();
    await encenderTienda();
    jefa = await crearAdmin("administradora");
  });
  test.afterAll(async () => {
    await apagarTienda();
    await limpiarTodo();
  });

  test("1. la invitada escribe en «Mi pedido» y la dueña registra «La clienta canceló…» con ese mensaje", async ({
    page,
    browser,
  }) => {
    test.setTimeout(150_000);
    const p = await pedidoConToken();

    await test.step("la invitada escribe «Quiero cancelar mi pedido…» en «Mi pedido»", async () => {
      const contexto = await nuevoContexto(browser);
      const invitada = await contexto.newPage();
      await invitada.goto(`/p/${p.token}`);
      await expect(invitada).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
      await escribirYEnviar(invitada, TEXTO);
      await expect(seccionMensajes(invitada).getByRole("log").getByText(TEXTO)).toBeVisible();
      await contexto.close();
    });
    const msg = await ultimoDeLaClienta(p.id);

    await test.step("la dueña: «Por mensaje en la tienda web» va primero y elegido; sin hora ni teléfono", async () => {
      await page.goto(`/panel/pedidos/${p.id}`);
      const cancelar = page.locator("#cancelar");
      await cancelar.getByRole("button", { name: "La clienta canceló…" }).click();
      const medio = cancelar.getByLabel("¿Por dónde avisó?");
      await expect(medio).toHaveValue("chat");
      await expect(medio.locator("option").first()).toHaveText("Por mensaje en la tienda web");
      await expect(cancelar.getByLabel("Cuándo avisó (vacío = ahora)")).toHaveCount(0);
      await expect(cancelar.getByText("El teléfono del mensaje coincide con el del pedido")).toHaveCount(0);
      const grupo = cancelar.getByRole("group", { name: "¿Cuál mensaje?" });
      await expect(grupo.getByText(TEXTO)).toBeVisible();
      await expect(grupo.getByRole("link", { name: "Ver la conversación" })).toHaveAttribute("target", "_blank");
      await sinViolaciones(page, "#cancelar");
    });

    await test.step("elige el mensaje: la nota se llena sola; registra y la bitácora lo dice", async () => {
      const cancelar = page.locator("#cancelar");
      await cancelar.getByRole("radio").first().check();
      await expect(cancelar.getByLabel("Qué dijo la clienta (copia su mensaje)")).toHaveValue(nota(msg.id, TEXTO));
      await esperarRecarga(page, async () => {
        await cancelar.getByRole("button", { name: "Registrar cancelación de la clienta" }).click();
        await page.locator("dialog[data-confirmacion][open] [data-confirmar]").click();
      });
      // Por rol, como corregir-envio y detalle-pedido: mientras Next termina de transmitir la página
      // recargada, el mismo <ul> también existe oculto (en un <div hidden>) y un selector CSS ve dos.
      const bitacora = page.getByRole("region", { name: "Historial" }).getByRole("list", { name: "Bitácora" });
      await expect(bitacora).toContainText("La clienta canceló · Avisó por mensaje en la tienda web el");
      await expect(bitacora).toContainText(nota(msg.id, TEXTO));
    });

    const [fila] = await consultaPg<{ estado: string; cancelado_en: Date; constancia: Record<string, unknown> }>(
      `select p.estado::text as estado, p.cancelado_en, a.datos_despues -> 'constancia' as constancia
         from public.pedidos p
         join public.auditoria_pedidos a on a.registro_id = p.id and a.accion = 'CANCELAR_POR_CLIENTA'
        where p.id = $1`,
      [p.id],
    );
    expect(fila.estado).toBe("cancelado");
    expect(fila.constancia).toMatchObject({ medio: "chat", mensaje_id: msg.id, nota: nota(msg.id, TEXTO) });
    // La hora es la del mensaje (la puso la base), no la de la computadora.
    expect(new Date(fila.cancelado_en).toISOString()).toBe(msg.creado_en.toISOString());
  });

  test("2. una devolución desde «Reembolsos» con un mensaje de la clienta", async ({ page }) => {
    test.setTimeout(120_000);
    const p = await pedidoEntregado(jefa);
    const conversacion = await sembrarConversacion({ pedidoId: p.id });
    const texto = "Me llegó rota la figura, ¿la puedo devolver?";
    const mensajeId = await sembrarMensaje({ conversacionId: conversacion, autor: "clienta", texto, pedidoId: p.id });

    await page.goto("/panel/reembolsos?pestana=devoluciones");
    const registro = page.getByRole("region", { name: "Registrar una devolución o reclamación" });
    await registro.getByLabel("Número de pedido").fill(p.numero);
    await registro.getByRole("button", { name: "Buscar pedido" }).click();
    await expect(registro.getByLabel("Llegó por")).toHaveValue("chat");
    await expect(registro.getByLabel("Fecha y hora del mensaje")).toHaveCount(0);
    await registro.getByRole("group", { name: "¿Cuál mensaje?" }).getByRole("radio").first().check();
    await expect(registro.getByLabel("Nota o evidencias")).toHaveValue(nota(mensajeId, texto));
    await sinViolaciones(page, 'section[aria-labelledby="registrar-devolucion"]');
    await registro.getByRole("button", { name: "Registrar", exact: true }).click();
    // La recarga dura limpia el formulario: así se sabe que la Server Action terminó.
    await expect(registro.getByLabel("Tipo")).toHaveCount(0);

    const [d] = await consultaPg<{ origen_aviso: string; mensaje_id: string; avisado_en: Date; creado_en: Date }>(
      `select d.origen_aviso, d.mensaje_id, d.avisado_en, m.creado_en
         from public.devoluciones d join public.mensajes m on m.id = d.mensaje_id
        where d.pedido_id = $1`,
      [p.id],
    );
    expect(d).toMatchObject({ origen_aviso: "chat" });
    expect(Number(d.mensaje_id)).toBe(mensajeId);
    expect(new Date(d.avisado_en).toISOString()).toBe(new Date(d.creado_en).toISOString());

    await page.goto(`/panel/reembolsos?pestana=devoluciones&pedido=${p.id}`);
    await expect(page.getByRole("article", { name: `Pedido #${p.numero}` })).toContainText(
      `por mensaje en la tienda web (n.º ${mensajeId})`,
    );
  });
});
