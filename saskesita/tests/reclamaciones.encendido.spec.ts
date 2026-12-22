/**
 * B4-bis T18 · Las reclamaciones de punta a punta, con la tienda encendida (T&C 7.3: «tú eliges:
 * reposición de la pieza, si la hay, o reembolso por transferencia»; la Ayuda: «Los envíos de ese
 * cambio los pagamos nosotros»):
 *  1. pieza distinta: pedido entregado; el panel registra la reclamación y «Reponer la pieza» con
 *     la guía. Baja el stock con su movimiento, «Te enviamos otra pieza» llega a Mailpit y «Mi
 *     pedido» muestra la reposición con su rastreo;
 *  2. paquete dañado que termina en reembolso: el panel registra la reclamación, ofrece la
 *     compensación por «Paquete dañado o perdido» y registra que eligió el reembolso: queda por
 *     transferir y el stock no se mueve;
 *  3. paquete perdido por el panel (F7/4): pedido enviado; se registra la reclamación, se repone
 *     sin guía y la guía se agrega después. El pedido no se cancela (D10) y «Mi pedido» lo muestra.
 * La bandeja de avisos queda en pausa (encenderTienda) salvo en el paso de la reposición del caso 1,
 * que la quita para que el aviso salga al Mailpit de la pila (playwright.config.ts pone
 * CORREO_PRUEBA_MAILPIT con PRUEBA_ENCENDIDO=1 y sin clave de Resend).
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=<desechable> RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project=encendido --workers 1 \
 *     tests/reclamaciones.encendido.spec.ts
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { ipDePrueba, nuevoContexto } from "./helpers/acceso";
import { admin, crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes } from "./helpers/entorno";
import { borrarCorreosPara, correosPara, textoDe } from "./helpers/mailpit";
import { aprobarPorRpc, ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { consultaPg } from "./helpers/pedido-confiable";
import { CLABE_PRUEBA } from "./helpers/reembolsos-e2e";
import { asegurarConfig, crearVariante, limpiarTodo, payloadPedido } from "./helpers/siembra";

test.describe.configure({ mode: "serial" });
// El panel con la sesión de la administradora compartida (sin enrolar factores, R14);
// la clienta va en un contexto aparte, sin sesión (`nuevoContexto`), por su enlace privado.
test.use({ storageState: ESTADO_SESION });

const ENVIOS = "Los envíos de ese cambio los pagamos nosotros.";

/** Valor de un datetime-local en la hora de esta máquina (la del navegador de la prueba). */
function local(msAtras: number): string {
  const d = new Date(Date.now() - msAtras);
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

interface Pedido {
  id: string;
  numero: string;
  token: string;
  email: string;
  varianteId: string;
  /** La pieza como la escriben el correo y «Mi pedido»: «producto · variante». */
  pieza: string;
}

/** Una pieza de $`precio` (stock 5), pagada; enviada y, con `entregado`, entregada hace una hora. */
async function pedidoPagado(jefa: UsuarioPrueba, precio: number, entregado: boolean): Promise<Pedido> {
  const v = await crearVariante({ precio, stock: 5 });
  const r = await admin().rpc("crear_pedido", {
    payload: { ...payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }]), acepta_terminos: true },
  });
  expect(r.error).toBeNull();
  const { numero, token } = r.data as { numero: string; token: string };
  const [p] = await consultaPg<{ id: string; pago_id: string; email: string; pieza: string }>(
    `select p.id, g.id as pago_id, p.email, concat_ws(' · ', i.producto_nombre, i.variante_desc) as pieza
       from public.pedidos p
       join public.pagos g on g.pedido_id = p.id
       join public.pedido_items i on i.pedido_id = p.id
      where p.numero = $1`,
    [numero],
  );
  await aprobarPorRpc(jefa, { id: p.id, numero, pagoId: p.pago_id, respuesta: {} });
  // La compra fue antes que el mensaje de la reclamación (B7-ter T1, D-a): un mes antes del envío.
  await consultaPg(
    "update public.pedidos set estado = 'enviado', guia_tracking = 'GUIA-T18', creado_en = now() - interval '30 days' where id = $1",
    [p.id],
  );
  if (entregado) {
    await consultaPg(
      "update public.pedidos set estado = 'entregado', entregado_en = now() - interval '1 hour' where id = $1",
      [p.id],
    );
  }
  return { id: p.id, numero, token, email: p.email, varianteId: v.varianteId, pieza: p.pieza };
}

/** «Registrar una devolución o reclamación» del panel, como la llena la dueña con lo que le escribió. */
async function registrarReclamacion(page: Page, numero: string, tipo: string, nota: string) {
  await page.goto("/panel/reembolsos?pestana=devoluciones");
  const registro = page.getByRole("region", { name: "Registrar una devolución o reclamación" });
  await registro.getByLabel("Número de pedido").fill(numero);
  await registro.getByRole("button", { name: "Buscar pedido" }).click();
  await registro.getByLabel("Tipo").selectOption(tipo);
  await registro.getByLabel("Llegó por").selectOption("whatsapp");
  await registro.getByLabel("Fecha y hora del mensaje").fill(local(30 * 60_000));
  await registro.getByLabel("Nota o evidencias").fill(nota);
  await registro.getByRole("button", { name: "Registrar", exact: true }).click();
  // La recarga dura limpia el formulario: así se sabe que la Server Action terminó.
  await expect(registro.getByLabel("Tipo")).toHaveCount(0);
}

const tarjetaDe = (page: Page, numero: string) => page.getByRole("article", { name: `Pedido #${numero}` });
const detalles = (page: Page, tarjeta: Locator, resumen: string) =>
  tarjeta.locator("details").filter({ has: page.getByText(resumen, { exact: true }) });

/** Abre «Reponer la pieza», pone la guía si la hay, envía y confirma en el diálogo del panel. */
async function reponer(page: Page, tarjeta: Locator, guia: { paqueteria: string; numero: string } | null) {
  await tarjeta.getByText("Reponer la pieza", { exact: true }).click();
  const form = detalles(page, tarjeta, "Reponer la pieza");
  await expect(form.getByRole("spinbutton")).toHaveValue("1");
  if (guia) {
    await form.getByLabel("Paquetería (opcional)").selectOption(guia.paqueteria);
    await form.getByLabel(/Guía de la pieza nueva/).fill(guia.numero);
  }
  await form.getByRole("button", { name: "Registrar la reposición" }).click();
  const dialogo = page.locator("dialog[data-confirmacion][open]");
  await expect(dialogo).toContainText("Sale del inventario 1 pieza para mandársela a la clienta.");
  await expect(dialogo).toContainText("No se mueve dinero y el envío lo paga la tienda.");
  await dialogo.locator("[data-confirmar]").click();
  // filter: con el loading.tsx del panel queda además una copia vacía en el bloque que llega por streaming.
  await expect(page.locator("[data-aviso-recarga]").filter({ hasText: "Registramos la reposición" })).toBeVisible();
}

const stockDe = async (varianteId: string) =>
  (
    await consultaPg<{ stock_actual: number; stock_reservado: number }>(
      "select stock_actual, stock_reservado from public.inventario where variante_id = $1",
      [varianteId],
    )
  )[0];

const reposicionDe = async (pedidoId: string) =>
  (
    await consultaPg<{ estado: string; guia: string | null; paqueteria: string | null; movs: string }>(
      `select d.estado, d.reposicion_guia as guia, d.reposicion_paqueteria::text as paqueteria,
              (select string_agg(m.delta || ':' || m.motivo || ':' || m.nota, ',')
                 from public.movimientos_inventario m
                where m.pedido_id = d.pedido_id and m.nota = 'reposicion_pieza') as movs
         from public.devoluciones d where d.pedido_id = $1`,
      [pedidoId],
    )
  )[0];

const pausarAvisos = (pausado: boolean) =>
  consultaPg(
    "update public.configuracion set valor = jsonb_set(valor, '{pausado}', to_jsonb($1::boolean)) where clave = 'avisos'",
    [pausado],
  );

test.describe("E2E · reclamaciones: reponer la pieza o reembolsar (B4-bis T18, T&C 7.3)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  let jefa: UsuarioPrueba;
  test.beforeAll(async () => {
    await asegurarConfig();
    await encenderTienda();
    jefa = await crearAdmin("administradora");
  });
  test.afterAll(async () => {
    await apagarTienda();
    await limpiarTodo();
  });

  test("pieza distinta: «Reponer la pieza» baja el stock, avisa por correo y «Mi pedido» lo muestra", async ({
    page,
    browser,
  }) => {
    test.setTimeout(240_000);
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
    const p = await pedidoPagado(jefa, 320, true);
    await borrarCorreosPara(p.email);
    const antes = await stockDe(p.varianteId);

    await test.step("1. El panel registra la reclamación por pieza distinta", async () => {
      await registrarReclamacion(page, p.numero, "distinto", "Le llegó el color equivocado; mandó foto (e2e T18)");
      await page.goto(`/panel/reembolsos?pestana=devoluciones&pedido=${p.id}`);
      const tarjeta = tarjetaDe(page, p.numero);
      await expect(tarjeta).toContainText("Llegó una pieza distinta · Solicitada");
      // O el reembolso o la pieza nueva (T&C 7.3): las dos acciones, una junto a la otra.
      await expect(tarjeta.getByText("Registrar compensación", { exact: true })).toBeVisible();
      await expect(tarjeta.getByText("Reponer la pieza", { exact: true })).toBeVisible();
      await tarjeta.getByText("Reponer la pieza", { exact: true }).click();
      const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
    });

    await test.step("2. «Reponer la pieza» con la guía: baja el stock, con su movimiento, sin dinero", async () => {
      // Lo de antes (pedido recibido, pago, envío) no es de esta prueba: solo debe salir la reposición.
      await consultaPg(
        `update public.avisos set descartado_en = now(), ultimo_error = 'e2e_t18'
          where pedido_id = $1 and enviado_en is null and descartado_en is null`,
        [p.id],
      );
      await pausarAvisos(false);
      try {
        await page.goto(`/panel/reembolsos?pestana=devoluciones&pedido=${p.id}`);
        await reponer(page, tarjetaDe(page, p.numero), { paqueteria: "fedex", numero: "GUIA-T18-E2E" });
        expect(await stockDe(p.varianteId)).toEqual({ ...antes, stock_actual: antes.stock_actual - 1 });
        expect(await reposicionDe(p.id)).toEqual({
          estado: "repuesta",
          guia: "GUIA-T18-E2E",
          paqueteria: "fedex",
          movs: "-1:ajuste:reposicion_pieza",
        });
        const [{ n }] = await consultaPg<{ n: number }>(
          "select count(*)::int n from public.compensaciones where pedido_id = $1",
          [p.id],
        );
        expect(n).toBe(0);
        // Con la guía, la reclamación sale de la lista: ya no hay nada que hacer.
        await expect(tarjetaDe(page, p.numero)).toHaveCount(0);

        // 3. El correo sale (al Mailpit de la pila) con la pieza, la guía y quién paga el envío.
        let id = "";
        await expect
          .poll(
            async () => {
              id = (await correosPara(p.email)).find((c) => c.Subject === `Te enviamos otra pieza · ${p.numero}`)?.ID ?? "";
              return id;
            },
            { timeout: 30_000, message: "No llegó «Te enviamos otra pieza» a Mailpit" },
          )
          .not.toBe("");
        const texto = await textoDe(id);
        expect(texto).toContain(`1 × ${p.pieza}`);
        expect(texto).toContain("Va por FedEx con la guía GUIA-T18-E2E.");
        expect(texto).toContain(ENVIOS);
        expect(texto).toContain("bonificación de al menos el 20 %");
        // El trabajador lo marca enviado justo después de mandarlo.
        await expect
          .poll(
            async () =>
              (
                await consultaPg<{ n: number }>(
                  `select count(*)::int n from public.avisos
                    where pedido_id = $1 and tipo = 'reposicion_enviada' and enviado_en is not null`,
                  [p.id],
                )
              )[0].n,
          )
          .toBe(1);
      } finally {
        await pausarAvisos(true);
      }
    });

    await test.step("4. «Mi pedido» muestra la pieza nueva con su rastreo", async () => {
      const contexto = await nuevoContexto(browser);
      const clienta = await contexto.newPage();
      await clienta.goto(`/p/${p.token}`);
      await expect(clienta).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
      const caja = clienta.locator("[data-reposicion]");
      await expect(caja).toContainText("Te enviamos otra pieza");
      await expect(caja).toContainText(`Por tu reclamación te enviamos sin costo: 1 × ${p.pieza}.`);
      await expect(caja).toContainText("FedEx · Guía GUIA-T18-E2E");
      await expect(caja).toContainText(ENVIOS);
      // B4-bis T18b (n.º 11): «Mi pedido» con la reposición, sin errores de accesibilidad (WCAG 2 A y AA),
      // en toda la página y en la caja nueva.
      for (const axe of [
        new AxeBuilder({ page: clienta }).withTags(["wcag2a", "wcag2aa"]),
        new AxeBuilder({ page: clienta }).include("[data-reposicion]").withTags(["wcag2a", "wcag2aa"]),
      ]) {
        const r = await axe.analyze();
        expect(r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);
      }
      await contexto.close();
    });
  });

  test("paquete dañado: compensación por la paquetería y la clienta elige el reembolso", async ({ page }) => {
    test.setTimeout(180_000);
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
    const p = await pedidoPagado(jefa, 280, true);
    const antes = await stockDe(p.varianteId);

    await registrarReclamacion(page, p.numero, "defecto", "La caja llegó aplastada y la pieza rota (e2e T18)");
    await page.goto(`/panel/reembolsos?pestana=devoluciones&pedido=${p.id}`);
    const tarjeta = tarjetaDe(page, p.numero);
    await tarjeta.getByText("Registrar compensación", { exact: true }).click();
    await tarjeta.getByLabel("Motivo de la compensación").selectOption("paqueteria");
    await tarjeta.getByLabel("Nota de la compensación").fill("Paquete dañado en el camino: reembolso o saldo a favor");
    await tarjeta.getByRole("button", { name: "Ofrecer compensación" }).click();
    await expect(tarjeta).toHaveCount(0);

    await page.goto(`/panel/reembolsos?pestana=esperando-eleccion&pedido=${p.id}`);
    const oferta = tarjetaDe(page, p.numero);
    await expect(oferta).toContainText("Paquete dañado o perdido");
    await oferta.getByText("Registrar lo que eligió por WhatsApp", { exact: true }).click();
    await oferta.getByLabel("Lo que eligió").selectOption("reembolso");
    await oferta.getByLabel("CLABE (18 dígitos)").fill(CLABE_PRUEBA);
    await oferta.getByLabel("Titular de la cuenta").fill("Ana Pérez");
    await oferta.getByLabel("El mensaje vino del teléfono del pedido", { exact: false }).check();
    await oferta.getByLabel("Nota: qué te escribió y cuándo").fill("Eligió el reembolso por WhatsApp (e2e T18)");
    await oferta.getByRole("button", { name: "Registrar elección" }).click();
    await expect(oferta).toHaveCount(0);

    const [c] = await consultaPg<{ causa: string; estado: string; opcion_elegida: string; dev: string }>(
      `select c.causa, c.estado, c.opcion_elegida, d.estado as dev
         from public.compensaciones c join public.devoluciones d on d.id = c.devolucion_id
        where c.pedido_id = $1`,
      [p.id],
    );
    expect(c).toEqual({ causa: "paqueteria", estado: "por_transferir", opcion_elegida: "reembolso", dev: "compensada" });
    // El reembolso no saca pieza del inventario (no hubo reposición).
    expect(await stockDe(p.varianteId)).toEqual(antes);
    await page.goto(`/panel/reembolsos?pestana=por-transferir&pedido=${p.id}`);
    await expect(tarjetaDe(page, p.numero)).toContainText("Paquete dañado o perdido");
  });

  test("paquete perdido por el panel: se repone sin guía, la guía llega después y el pedido no se cancela", async ({
    page,
    browser,
  }) => {
    test.setTimeout(180_000);
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
    const p = await pedidoPagado(jefa, 260, false);
    const antes = await stockDe(p.varianteId);

    await registrarReclamacion(page, p.numero, "paquete_perdido", "La paquetería no lo encuentra (e2e T18)");
    await page.goto(`/panel/reembolsos?pestana=devoluciones&pedido=${p.id}`);
    const tarjeta = tarjetaDe(page, p.numero);
    await expect(tarjeta).toContainText("Paquete perdido · Solicitada");
    await reponer(page, tarjeta, null);
    await expect(tarjeta).toContainText("Paquete perdido · Repuesta, falta la guía");
    await expect(tarjeta).toContainText("sin guía todavía");
    // Ya repuesta no se ofrece también el reembolso ni el rechazo (es una u otra, T&C 7.3).
    await expect(tarjeta.getByText("Registrar compensación", { exact: true })).toHaveCount(0);
    await expect(tarjeta.getByText("Rechazar", { exact: true })).toHaveCount(0);

    await tarjeta.getByText("Agregar la guía de la reposición", { exact: true }).click();
    await tarjeta.getByLabel("Paquetería").selectOption("estafeta");
    await tarjeta.getByLabel("Guía de la pieza nueva").fill("EST-T18-55");
    await tarjeta.getByRole("button", { name: "Guardar la guía" }).click();
    await expect(page.locator("[data-aviso-recarga]").filter({ hasText: "Guardamos la guía" })).toBeVisible();
    await expect(tarjetaDe(page, p.numero)).toHaveCount(0);

    expect(await reposicionDe(p.id)).toEqual({
      estado: "repuesta",
      guia: "EST-T18-55",
      paqueteria: "estafeta",
      movs: "-1:ajuste:reposicion_pieza",
    });
    expect(await stockDe(p.varianteId)).toEqual({ ...antes, stock_actual: antes.stock_actual - 1 });
    // D10: un paquete perdido con reposición no cancela el pedido.
    const [pe] = await consultaPg<{ estado: string; cancelado_en: Date | null }>(
      "select estado::text as estado, cancelado_en from public.pedidos where id = $1",
      [p.id],
    );
    expect(pe).toEqual({ estado: "enviado", cancelado_en: null });
    const tipos = await consultaPg<{ tipo: string; solo_guia: boolean }>(
      `select tipo, coalesce((datos->>'solo_guia')::boolean, false) as solo_guia
         from public.avisos where pedido_id = $1 and tipo = 'reposicion_enviada' order by id`,
      [p.id],
    );
    expect(tipos).toEqual([
      { tipo: "reposicion_enviada", solo_guia: false },
      { tipo: "reposicion_enviada", solo_guia: true },
    ]);

    const contexto = await nuevoContexto(browser);
    const clienta = await contexto.newPage();
    await clienta.goto(`/p/${p.token}`);
    await expect(clienta).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
    const caja = clienta.locator("[data-reposicion]");
    await expect(caja).toContainText(`Por tu reclamación te enviamos sin costo: 1 × ${p.pieza}.`);
    await expect(caja).toContainText("Estafeta · Guía EST-T18-55");
    await contexto.close();
  });
});
