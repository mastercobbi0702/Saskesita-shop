/**
 * B4 T10 · C/H8 (T&C 8.1; D12 y D13) de punta a punta, con la tienda encendida.
 * Un pedido mixto (existencia $300 + preventa $100) con la preventa atrasada:
 *  1. la clienta pidió lo de existencia y pagó el envío extra; en el panel,
 *     «Enviar lo de existencia» (el pedido sigue en `preventa_anticipo`);
 *  2. en «Mi pedido», «Ya las recibí» (fija `existencia_entregada_en`) y luego
 *     «Quiero devolverlas» con el código al correo;
 *  3. en el panel, «Marcar recibida»;
 *  4. en la base: la compensación por lo de existencia ($300, sin envío), el pedido
 *     sigue en `preventa_anticipo` y la preventa viva; «Mi pedido» muestra la
 *     compensación y la preventa activa.
 * La bandeja de avisos queda en pausa (encenderTienda): no se manda ningún correo.
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=<desechable> RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project=encendido --workers 1 \
 *     tests/mixto-devolucion.encendido.spec.ts
 */
import "./helpers/setup-ws";
import type { Locator } from "@playwright/test";
import { test, expect } from "./fixtures";
import { ipDePrueba, nuevoContexto } from "./helpers/acceso";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { aceptarConfirmaciones } from "./helpers/confirmacion";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes } from "./helpers/entorno";
import { aprobarPorRpc, ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { conComprobante, consultaPg, rpcServidor } from "./helpers/pedido-confiable";
import { pedir, rondaDe } from "./helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";

test.describe.configure({ mode: "serial" });
// El panel con la sesión de la administradora compartida; la clienta va en un
// contexto aparte, sin sesión (`nuevoContexto`), por su enlace privado.
test.use({ storageState: ESTADO_SESION });

const ACEPTA_PREVENTA = { acepta_terminos: true, acepta_privacidad: true, acepta_pena_preventa: true };
const GUIA = "GUIA-B4T10";

/** Pesos como los pinta la tienda web (`pesos` de src/lib/formato), armado aquí. */
const mxn = (n: number) =>
  `$${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`;

/** Pulsa un botón hasta que pase lo esperado (el clic puede caer antes de hidratar). */
async function pulsarHasta(boton: Locator, listo: () => Promise<boolean>): Promise<void> {
  await expect(async () => {
    if (!(await listo())) await boton.click({ timeout: 2_000 });
    expect(await listo()).toBe(true);
  }).toPass({ timeout: 30_000 });
}

interface PedidoLeido {
  estado: string;
  existencia_enviada_en: Date | null;
  existencia_entregada_en: Date | null;
  existencia_lista_envio_en: Date | null;
}

test.describe("E2E · devolver lo de existencia de un mixto atrasado (B4 T10, C/H8)", () => {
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

  test("enviar lo de existencia, «Ya las recibí», «Quiero devolverlas» y «Marcar recibida»", async ({
    page,
    browser,
  }) => {
    test.setTimeout(240_000);
    await aceptarConfirmaciones(page);
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
    const contexto = await nuevoContexto(browser);
    const clienta = await contexto.newPage();
    const principal = clienta.getByRole("main");

    // Pedido mixto pagado, con la preventa ya atrasada (la regla de MIXTO_NO_ATRASADO).
    const ex = await crearVariante({ precio: 300, stock: 3 });
    const pv = await crearVariante({ precio: 100, stock: 3, esPreventa: true });
    const p = await pedir(
      [
        { variante_id: ex.varianteId, cantidad: 1 },
        { variante_id: pv.varianteId, cantidad: 1 },
      ],
      { extra: ACEPTA_PREVENTA },
    );
    const token = p.respuesta.token as string;
    await aprobarPorRpc(jefa, p);
    await consultaPg(
      `update public.pedido_items
          set llegada_prometida = (now() at time zone 'America/Mexico_City')::date - 1
        where pedido_id = $1 and es_preventa`,
      [p.id],
    );
    const leer = async () =>
      (
        await consultaPg<PedidoLeido>(
          `select estado::text as estado, existencia_enviada_en, existencia_entregada_en, existencia_lista_envio_en
             from public.pedidos where id = $1`,
          [p.id],
        )
      )[0];

    // La clienta pide que le manden lo de existencia y paga el envío extra (3b); la dueña lo aprueba.
    const { pago_id: cargoId } = await rpcServidor<{ pago_id: string }>("pedir_envio_existencia", {
      p_numero: p.numero,
      p_token: token,
      p_auth_uid: null,
    });
    const [cargo] = await consultaPg<{ monto: string; estado: string }>(
      "select monto::text as monto, estado::text as estado from public.pagos where id = $1",
      [cargoId],
    );
    if (cargo.estado === "pendiente") {
      await conComprobante(cargoId);
      const r = await jefa.sb.rpc("aprobar_revision", {
        p_pago_id: cargoId,
        p_comprobante_ids: await rondaDe(cargoId),
        p_monto_recibido: Number(cargo.monto),
        p_referencia: null,
      });
      expect(r.error, r.error?.message).toBeNull();
    }
    await expect.poll(async () => (await leer()).existencia_lista_envio_en).not.toBeNull();

    await test.step("1. En el panel, «Enviar lo de existencia»", async () => {
      await page.goto(`/panel/pedidos/${p.id}`);
      const zona = page.getByRole("region", { name: "Preventa" });
      await zona.getByLabel("Paquetería de lo de existencia").selectOption("estafeta");
      await zona.getByLabel("Guía de lo de existencia").fill(GUIA);
      await pulsarHasta(
        zona.getByRole("button", { name: "Enviar lo de existencia" }),
        async () => (await leer()).existencia_enviada_en !== null,
      );
      expect((await leer()).estado).toBe("preventa_anticipo");
      // Tras la recarga propia del panel: el botón para marcar la entrega desde la tienda.
      await expect(zona.getByRole("button", { name: "Lo de existencia ya se entregó" })).toBeVisible({
        timeout: 15_000,
      });
    });

    await test.step("2. En «Mi pedido», «Ya las recibí» y «Quiero devolverlas»", async () => {
      await clienta.goto(`/p/${token}`);
      await expect(clienta).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
      await expect(principal).toContainText("Tus piezas de existencia");
      await pulsarHasta(
        principal.getByRole("button", { name: "Ya las recibí" }),
        async () => (await leer()).existencia_entregada_en !== null,
      );
      await expect(principal).toContainText("Las recibiste el ");
      expect((await leer()).estado).toBe("preventa_anticipo");

      const campo = principal.getByLabel("Código de 6 dígitos");
      await expect(async () => {
        if (!(await campo.isVisible())) {
          await principal.getByRole("button", { name: "Quiero devolverlas" }).click({ timeout: 2_000 });
        }
        await expect(campo).toBeVisible({ timeout: 2_000 });
      }).toPass({ timeout: 30_000 });
      // El código llega por correo; aquí se pide uno nuevo con el servidor (invalida el anterior).
      await expect
        .poll(async () =>
          (await consultaPg<{ n: number }>(
            "select count(*)::int n from public.codigos_acceso where pedido_id = $1 and proposito = 'cancelar_compra'",
            [p.id],
          ))[0].n,
        )
        .toBeGreaterThan(0);
      const { codigo } = await rpcServidor<{ codigo: string }>("solicitar_codigo_cancelacion", {
        p_numero: p.numero,
        p_token: token,
        p_auth_uid: null,
      });
      await campo.fill(codigo);
      await principal.getByRole("button", { name: "Confirmar la devolución" }).click();
      // «Registramos…» del botón o, ya refrescado, la caja «Tu devolución».
      await expect(principal).toContainText(/(Registramos|Recibimos) tu solicitud de devolución/);
    });

    // Solo la pieza de existencia; la preventa no va en la devolución.
    const [dev] = await consultaPg<{ id: string; tipo: string; pedido_item_ids: string[] }>(
      "select id, tipo::text as tipo, pedido_item_ids from public.devoluciones where pedido_id = $1 and estado = 'solicitada'",
      [p.id],
    );
    const renglones = await consultaPg<{ id: string; es_preventa: boolean }>(
      "select id, es_preventa from public.pedido_items where pedido_id = $1",
      [p.id],
    );
    const existencia = renglones.find((r) => !r.es_preventa)!.id;
    expect(dev).toMatchObject({ tipo: "revocacion", pedido_item_ids: [existencia] });

    await test.step("3. En el panel, «Marcar recibida»", async () => {
      await page.goto(`/panel/reembolsos?pestana=devoluciones&pedido=${p.id}`);
      await page.waitForLoadState("networkidle");
      const tarjeta = page.getByRole("article", { name: `Pedido #${p.numero}` });
      await tarjeta.getByText("Devolución recibida", { exact: true }).click();
      await tarjeta.getByLabel("Nota de la recepción").fill("Llegó sin usar y en su caja");
      await pulsarHasta(
        tarjeta.getByRole("button", { name: "Marcar recibida" }),
        async () =>
          (
            await consultaPg<{ estado: string }>("select estado::text as estado from public.devoluciones where id = $1", [
              dev.id,
            ])
          )[0].estado !== "solicitada",
      );
    });

    await test.step("4. En la base y en «Mi pedido»", async () => {
      const comps = await consultaPg<{ causa: string; monto: number }>(
        `select causa::text as causa, monto_de_pago::float8 as monto from public.compensaciones
          where pedido_id = $1 and estado::text not in ('cancelada', 'sin_efecto')`,
        [p.id],
      );
      // Lo pagado por la pieza de existencia, sin envío (COH-06).
      expect(comps).toEqual([{ causa: "revocacion", monto: 300 }]);
      expect((await leer()).estado).toBe("preventa_anticipo");
      const vivos = await consultaPg<{ es_preventa: boolean; cancelado: boolean }>(
        "select es_preventa, cancelado_en is not null as cancelado from public.pedido_items where pedido_id = $1 order by es_preventa",
        [p.id],
      );
      expect(vivos).toEqual([
        { es_preventa: false, cancelado: true },
        { es_preventa: true, cancelado: false },
      ]);

      await clienta.reload();
      await expect(principal).toContainText(`Tienes ${mxn(300)} a tu favor`);
      // La preventa sigue activa: aún se puede cancelar y ya no se ofrece devolver lo de existencia.
      // B5-bis T14 (8.2): el botón es «Cancelar solo mi preventa».
      await expect(principal.getByRole("button", { name: "Cancelar solo mi preventa" })).toBeVisible();
      await expect(principal.getByRole("button", { name: "Quiero devolverlas" })).toHaveCount(0);
    });

    await contexto.close();
  });
});
