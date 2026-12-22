/**
 * E2E · «Reembolsos y créditos» (3j, spec §8.2). Lectura: la pestaña, la
 * tarjeta con su motivo y monto, la CLABE enmascarada y axe sin violaciones.
 * La Tarea 7 agrega aquí el flujo completo del reembolso.
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import { test, expect } from "./fixtures";
import { nuevoContexto } from "./helpers/acceso";
import { crearAdmin, crearUsuario, type UsuarioPrueba } from "./helpers/clientes";
import { aceptarConfirmaciones } from "./helpers/confirmacion";
import { credencialesPresentes } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN, PNG_1X1 } from "./helpers/panel-cobro";
import { rpcServidor } from "./helpers/pedido-confiable";
import { sql } from "./helpers/pedido-y-pago";
import {
  aPorTransferir,
  CLABE_PRUEBA,
  compensacionEsperando,
  pedidoEntregado,
  propuestaRetraso,
} from "./helpers/reembolsos-e2e";
import { asegurarConfig, limpiarTodo } from "./helpers/siembra";

test.use({ storageState: ESTADO_SESION });

test.describe("E2E · Reembolsos y créditos", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  let jefa: UsuarioPrueba;
  test.beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin("administradora");
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("Esperando elección muestra la tarjeta de la cancelación con su motivo", async ({ page }) => {
    const { p } = await compensacionEsperando(jefa);
    await page.goto(`/panel/reembolsos?pestana=esperando-eleccion&pedido=${p.id}`);
    await expect(page.getByRole("link", { name: "Esperando elección" })).toHaveAttribute("aria-current", "page");
    const tarjeta = page.getByRole("article", { name: `Pedido #${p.numero}` });
    await expect(tarjeta).toBeVisible();
    await expect(tarjeta).toContainText("Cancelamos un pedido pagado");
    await expect(tarjeta).toContainText("Esperando su elección");
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations).toEqual([]);
  });

  test("Por transferir enseña solo los últimos 4 dígitos de la CLABE", async ({ page }) => {
    const { p, compensacionId } = await compensacionEsperando(jefa, 455);
    await aPorTransferir(jefa, compensacionId);
    await page.goto(`/panel/reembolsos?pestana=por-transferir&pedido=${p.id}`);
    const tarjeta = page.getByRole("article", { name: `Pedido #${p.numero}` });
    await expect(tarjeta).toContainText("terminada en 7899");
    await expect(tarjeta).toContainText("Ana Pérez");
    await expect(page.locator("main")).not.toContainText(CLABE_PRUEBA);
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations).toEqual([]);
  });

  test("Las ocho pestañas cargan sin error y una página basura cae en la primera", async ({ page }) => {
    for (const pestana of [
      "por-transferir", "esperando-eleccion", "propuestas", "creditos-pendientes",
      "por-atender", "sistema-anterior", "devoluciones", "historial",
    ]) {
      const r = await page.goto(`/panel/reembolsos?pestana=${pestana}`);
      expect(r?.status(), pestana).toBe(200);
      await expect(page.getByRole("heading", { name: "Reembolsos y créditos" }), pestana).toBeVisible();
      await expect(page.getByText("No se pudo cargar esta lista"), pestana).toHaveCount(0);
    }
    const r = await page.goto("/panel/reembolsos?pestana=historial&pagina=Infinity");
    expect(r?.status()).toBe(200);
    await expect(page.getByText("No se pudo cargar esta lista")).toHaveCount(0);
  });

  test("flujo del reembolso: elección por WhatsApp, CLABE, comprobante y transferido", async ({ page, context }) => {
    test.setTimeout(90_000);
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    const { p, compensacionId } = await compensacionEsperando(jefa, 470);

    await page.goto(`/panel/reembolsos?pestana=esperando-eleccion&pedido=${p.id}`);
    const esperando = page.getByRole("article", { name: `Pedido #${p.numero}` });
    await esperando.getByText("Registrar lo que eligió por WhatsApp").click();
    await esperando.getByLabel("Lo que eligió").selectOption("reembolso");
    await esperando.getByLabel("CLABE (18 dígitos)").fill(CLABE_PRUEBA);
    await esperando.getByLabel("Titular de la cuenta").fill("Ana Pérez");
    await esperando.getByLabel("Banco").fill("BBVA");
    await esperando.getByLabel(/El mensaje vino del teléfono del pedido/).check();
    await esperando.getByLabel("Nota: qué te escribió y cuándo").fill("Me escribió hoy por WhatsApp pidiendo su dinero");
    await esperando.getByRole("button", { name: "Registrar elección" }).click();
    await expect(esperando).toHaveCount(0);

    await page.goto(`/panel/reembolsos?pestana=por-transferir&pedido=${p.id}`);
    const porTransferir = page.getByRole("article", { name: `Pedido #${p.numero}` });
    // Por WhatsApp se esperan 24 h (§3.6).
    await expect(porTransferir.getByRole("button", { name: "Marcar transferido" })).toBeDisabled();
    await sql("update public.compensaciones set disponible_desde = now() - interval '1 minute' where id = $1", [
      compensacionId,
    ]);
    await page.reload();
    await page.waitForLoadState("networkidle");

    await porTransferir.getByRole("button", { name: "Mostrar CLABE" }).click();
    await expect(porTransferir.getByText(CLABE_PRUEBA, { exact: true })).toBeVisible();
    await porTransferir.getByRole("button", { name: "Copiar CLABE" }).click();
    await expect(porTransferir.getByRole("button", { name: "Copiada ✓" })).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(CLABE_PRUEBA);

    await porTransferir.getByLabel("Clave de rastreo o referencia").fill("BNET01234567");
    await porTransferir
      .getByLabel("Comprobante de la transferencia (opcional)")
      .setInputFiles({ name: "spei.png", mimeType: "image/png", buffer: PNG_1X1 });
    await porTransferir.getByRole("button", { name: "Marcar transferido" }).click();
    await page.locator("dialog[data-confirmacion][open] [data-confirmar]").click();
    await expect(porTransferir).toHaveCount(0);

    await page.goto(`/panel/reembolsos?pestana=historial&pedido=${p.id}`);
    const historial = page.getByRole("article", { name: `Pedido #${p.numero}` });
    await expect(historial).toContainText("Transferido");
    await expect(historial).toContainText("referencia BNET01234567");
    await expect(historial).toContainText("con comprobante");
    const objetos = await sql<{ name: string }>(
      "select name from storage.objects where bucket_id = 'reembolsos' and name like $1",
      [`${compensacionId}/%`],
    );
    expect(objetos.map((o) => o.name)).toEqual([expect.stringMatching(new RegExp(`^${compensacionId}/[0-9a-f-]{36}\\.png$`))]);
  });

  test("pagó con Mercado Pago: la elección no pide CLABE y la BD lo deja por Mercado Pago", async ({ page }) => {
    const { p, compensacionId } = await compensacionEsperando(jefa, 430);
    await sql("update public.pagos set tipo = 'mercadopago' where pedido_id = $1", [p.id]);
    await page.goto(`/panel/reembolsos?pestana=esperando-eleccion&pedido=${p.id}`);
    const esperando = page.getByRole("article", { name: `Pedido #${p.numero}` });
    await esperando.getByText("Registrar lo que eligió por WhatsApp").click();
    await esperando.getByLabel("Lo que eligió").selectOption("reembolso");
    // La BD no guarda CLABE en un pedido de Mercado Pago (D12): el formulario no la pide ni promete guardarla.
    await expect(esperando.getByLabel("CLABE (18 dígitos)")).toHaveCount(0);
    await expect(esperando.getByLabel(/Devolver por Mercado Pago/)).toHaveCount(0);
    // La nota no se purga (constancia): la CLABE se queda en el chat, como promete la política (6.7).
    await expect(esperando).toContainText("no la anotes aquí");
    await expect(esperando).not.toContainText("anota la CLABE en la nota");
    await esperando.getByLabel(/El mensaje vino del teléfono del pedido/).check();
    await esperando.getByLabel("Nota: qué te escribió y cuándo").fill("Pidió su dinero por WhatsApp");
    await esperando.getByRole("button", { name: "Registrar elección" }).click();
    await expect(esperando).toHaveCount(0);
    const [d] = await sql<{ estado: string; medio_devolucion: string }>(
      "select estado, medio_devolucion from public.compensaciones where id = $1",
      [compensacionId],
    );
    expect(d).toMatchObject({ estado: "por_transferir", medio_devolucion: "mercadopago" });
    expect(await sql("select 1 from public.compensacion_cuentas where compensacion_id = $1", [compensacionId])).toHaveLength(0);
  });

  test("una propuesta de retraso confirmada pasa a Esperando elección", async ({ page }) => {
    await aceptarConfirmaciones(page);
    const { p } = await propuestaRetraso(jefa);
    await page.goto(`/panel/reembolsos?pestana=propuestas&pedido=${p.id}`);
    const tarjeta = page.getByRole("article", { name: `Pedido #${p.numero}` });
    await expect(tarjeta).toContainText("Sale sola el");
    await tarjeta.getByLabel("Confirmar esta propuesta").check();
    await page.getByRole("button", { name: "Confirmar las seleccionadas" }).click();
    await expect(tarjeta).toHaveCount(0);

    await page.goto(`/panel/reembolsos?pestana=esperando-eleccion&pedido=${p.id}`);
    await expect(page.getByRole("article", { name: `Pedido #${p.numero}` })).toContainText("Retraso de más de 90 días");
  });

  test("una propuesta de retraso no se descarta: se registra la llegada (B5 T1, T&C 6.12)", async ({ page }) => {
    test.setTimeout(90_000);
    await aceptarConfirmaciones(page);
    const { p, compensacionId } = await propuestaRetraso(jefa);
    await page.goto(`/panel/reembolsos?pestana=propuestas&pedido=${p.id}`);
    const tarjeta = page.getByRole("article", { name: `Pedido #${p.numero}` });
    await expect(tarjeta).toContainText("Sale sola el");
    // Ni «Descartar» ni combo de motivo: la oferta solo termina cuando la pieza llega.
    await expect(tarjeta.getByText(/Descartar/)).toHaveCount(0);
    await expect(tarjeta.getByRole("combobox")).toHaveCount(0);
    const enlace = tarjeta.getByRole("link", { name: "Registrar la llegada" });
    await expect(enlace).toHaveAttribute("href", `/panel/pedidos/${p.id}`);
    // B5-bis T16 (5): si llegaron piezas nuevas, se registran en la preventa de su producto.
    const [{ producto }] = await sql<{ producto: string }>(
      `select v.producto_id::text as producto
         from public.pedido_items i join public.variantes v on v.id = i.variante_id
        where i.pedido_id = $1`,
      [p.id],
    );
    await expect(tarjeta).toContainText(
      "Si llegaron piezas nuevas, regístralas en Preventas; se reparten en orden y la propuesta termina sola.",
    );
    await expect(tarjeta.getByRole("link", { name: "Preventas", exact: true })).toHaveAttribute(
      "href",
      `/panel/preventas/${producto}`,
    );

    await enlace.click();
    await expect(page).toHaveURL(new RegExp(`/panel/pedidos/${p.id}$`));
    const zona = page.getByRole("region", { name: "Preventa" });
    const llego = async () =>
      (
        await sql<{ n: number }>(
          "select count(*)::int as n from public.pedido_items where pedido_id = $1 and llegada_registrada_en is not null",
          [p.id],
        )
      )[0].n > 0;
    await expect(async () => {
      if (!(await llego())) {
        // setChecked(false) y luego (true): si se marcó antes de hidratar, el estado de React se alinea.
        const caja = zona.getByRole("checkbox");
        await caja.setChecked(false);
        await caja.setChecked(true);
        await zona.getByRole("button", { name: "Registrar llegada de lo marcado" }).click({ timeout: 2_000 });
        // La aserción deja que aceptarConfirmaciones acepte el diálogo; la acción recarga la página.
        await expect(zona.getByText(/^Llegó el /)).toBeVisible({ timeout: 10_000 });
      }
      expect(await llego()).toBe(true);
    }).toPass({ timeout: 45_000 });

    await page.goto(`/panel/reembolsos?pestana=propuestas&pedido=${p.id}`);
    await expect(page.getByRole("article", { name: `Pedido #${p.numero}` })).toHaveCount(0);
    const [c] = await sql<{ estado: string; descarte_motivo: string | null }>(
      "select estado, descarte_motivo from public.compensaciones where id = $1",
      [compensacionId],
    );
    expect(c).toEqual({ estado: "sin_efecto", descarte_motivo: "ya_llego" });
  });

  test("el sistema anterior se confirma con «Ya lo reembolsé por fuera»", async ({ page }) => {
    await aceptarConfirmaciones(page);
    const p = await pedidoEntregado(jefa, 333);
    // creado_en antiguo: la lista va por antigüedad y la prueba no depende de lo que haya en la base.
    await sql("update public.pedidos set requiere_reembolso = true, creado_en = '2000-01-01' where id = $1", [p.id]);
    await page.goto("/panel/reembolsos?pestana=sistema-anterior");
    const tarjeta = page.getByRole("article", { name: `Pedido #${p.numero}` });
    await tarjeta.getByText("Registrar compensación").click();
    await expect(tarjeta.getByLabel(/Monto a compensar/)).toBeVisible();
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations).toEqual([]);
    await tarjeta.getByText("Ya lo reembolsé por fuera").click();
    await tarjeta.getByLabel("Referencia de la devolución").fill("REF-123");
    await tarjeta.getByLabel("Nota: cuándo y cómo se lo devolviste").fill("Se lo devolví por transferencia el lunes");
    await tarjeta.getByRole("button", { name: "Confirmar" }).click();
    await expect(tarjeta).toHaveCount(0);
  });

  test("la entrega en efectivo trae su formulario con la fecha topada en ahora", async ({ page }) => {
    const { p, compensacionId } = await compensacionEsperando(jefa, 444);
    await aPorTransferir(jefa, compensacionId);
    await sql("update public.compensaciones set medio_devolucion = 'efectivo' where id = $1", [compensacionId]);
    await page.goto(`/panel/reembolsos?pestana=por-transferir&pedido=${p.id}`);
    await page.waitForLoadState("networkidle");
    const tarjeta = page.getByRole("article", { name: `Pedido #${p.numero}` });
    const fecha = tarjeta.getByLabel("Fecha y hora en que le entregaste el efectivo");
    await expect(fecha).toHaveAttribute("max", /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/);
    await expect(tarjeta.getByRole("button", { name: "Marcar entregado en efectivo" })).toBeVisible();
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations).toEqual([]);
  });

  // ── B4 T7 (C/H4; T&C 10.7 y 11.1, D7): de transferencia a saldo a favor sin «Reabrir» ──────────────

  const estadoDe = async (id: string) =>
    (await sql<{ estado: string }>("select estado from public.compensaciones where id = $1", [id]))[0].estado;
  const cuentasDe = (id: string) => sql("select 1 from public.compensacion_cuentas where compensacion_id = $1", [id]);

  test("B4 T7: la clienta cambia su reembolso por transferir a saldo a favor desde «Mi pedido», con el código", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const clienta = await crearUsuario();
    const { p, compensacionId } = await compensacionEsperando(jefa, 415, clienta);
    await aPorTransferir(jefa, compensacionId);
    const token = p.respuesta.token as string;
    // Sin sesión (por enlace) y con su propia IP: los límites por IP de «Mi pedido» no chocan.
    const contexto = await nuevoContexto(browser);
    try {
      const page = await contexto.newPage();
      await page.goto(`/p/${token}`);
      const principal = page.getByRole("main");
      await expect(principal.getByRole("heading", { name: "¿Prefieres saldo a favor?" })).toBeVisible();
      await expect(principal).toContainText(
        "Si eliges reembolso, puedes cambiar a saldo a favor mientras no te lo hayamos transferido. Si eliges saldo a favor, ya no se cambia a transferencia.",
      );
      const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      expect(axe.violations).toEqual([]);

      await principal.getByRole("button", { name: "Prefiero saldo a favor" }).click();
      await expect(principal.getByLabel("Código de 6 dígitos")).toBeFocused();
      // Espera el código que mandó la acción y pide uno fresco en claro (invalida el anterior).
      await expect
        .poll(async () =>
          (await sql<{ n: number }>(
            "select count(*)::int n from public.codigos_acceso where pedido_id = $1 and proposito = 'confirmar_compensacion'",
            [p.id],
          ))[0].n,
        )
        .toBeGreaterThan(0);
      const { codigo } = await rpcServidor<{ codigo: string }>("solicitar_codigo_confirmacion", {
        p_numero: p.numero, p_token: token, p_auth_uid: null,
        p_compensacion_id: compensacionId, p_opcion: "credito", p_clabe: null,
      });
      await principal.getByLabel("Código de 6 dígitos").fill(codigo);
      await principal.getByRole("button", { name: "Cambiar a saldo a favor", exact: true }).click();

      // Revisión de B7 T8: el cambio recarga «Mi pedido»; esta tarjeta ya no sale y la confirmación la
      // pinta la base, con lo que recibió.
      await expect(principal.getByText(/^Pasamos .+ a tu saldo a favor\.$/)).toBeVisible({ timeout: 15_000 });
      await expect(principal.getByRole("heading", { name: "¿Prefieres saldo a favor?" })).toHaveCount(0);
      expect(await estadoDe(compensacionId)).toBe("credito_emitido");
      expect(await cuentasDe(compensacionId), "se borra la CLABE").toHaveLength(0);
      const [s] = await sql<{ monto: string }>(
        "select s.monto from public.saldos_a_favor s join public.compensaciones c on c.saldo_id = s.id where c.id = $1",
        [compensacionId],
      );
      expect(Number(s.monto)).toBeGreaterThan(0);
      const monto = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      await expect(principal.getByText(`Pasamos $${monto.format(Number(s.monto))} a tu saldo a favor.`)).toBeVisible();
    } finally {
      await contexto.close();
    }
  });

  test("B4 T7: «Por transferir» registra el cambio a saldo a favor por WhatsApp; «Reabrir» es solo si el banco la rechazó", async ({
    page,
  }) => {
    const { p, compensacionId } = await compensacionEsperando(jefa, 435);
    await aPorTransferir(jefa, compensacionId);
    await page.goto(`/panel/reembolsos?pestana=por-transferir&pedido=${p.id}`);
    await page.waitForLoadState("networkidle");
    const tarjeta = page.getByRole("article", { name: `Pedido #${p.numero}` });

    await tarjeta.getByText("Reabrir (rebotó)").click();
    await expect(tarjeta).toContainText("Solo si el banco rechazó la transferencia");

    await tarjeta.getByText("Cambiar a saldo a favor (lo pidió por WhatsApp)").click();
    await expect(tarjeta.getByLabel("Lo que eligió").locator("option")).toHaveText(["Saldo a favor"]);
    await expect(tarjeta.getByLabel("CLABE (18 dígitos)")).toHaveCount(0);
    const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(axe.violations).toEqual([]);
    await tarjeta.getByLabel(/El mensaje vino del teléfono del pedido/).check();
    await tarjeta.getByLabel("Nota: qué te escribió y cuándo").fill("Me pidió por WhatsApp su saldo a favor");
    await tarjeta.getByRole("button", { name: "Registrar elección" }).click();
    await expect(tarjeta).toHaveCount(0);

    // Pedido de invitada: queda esperando que cree su cuenta; nunca el correo de «tu banco la rechazó».
    expect(await estadoDe(compensacionId)).toBe("credito_pendiente_cuenta");
    expect(await cuentasDe(compensacionId)).toHaveLength(0);
    const avisos = await sql<{ tipo: string }>("select tipo from public.avisos where pedido_id = $1", [p.id]);
    expect(avisos.map((a) => a.tipo)).not.toContain("reembolso_devuelto");
  });

  test("B4 T7: si la clienta ya cambió a saldo a favor, «Marcar transferido» lo dice y no registra nada", async ({ page }) => {
    const { p, compensacionId } = await compensacionEsperando(jefa, 445);
    await aPorTransferir(jefa, compensacionId);
    await page.goto(`/panel/reembolsos?pestana=por-transferir&pedido=${p.id}`);
    await page.waitForLoadState("networkidle");
    const tarjeta = page.getByRole("article", { name: `Pedido #${p.numero}` });
    await expect(tarjeta).toContainText("Márcalo en cuanto transfieras");

    // Con la pantalla abierta, la clienta cambia a saldo a favor.
    const r = await jefa.sb.rpc("registrar_eleccion_compensacion", {
      p_id: compensacionId, p_opcion: "credito", p_clabe: null, p_titular: null, p_banco: null,
      p_telefono_coincide: true, p_nota: "Cambió a saldo a favor (e2e B4 T7)",
    });
    expect(r.error, r.error?.message).toBeNull();

    await tarjeta.getByLabel("Clave de rastreo o referencia").fill("BNET07654321");
    await tarjeta.getByRole("button", { name: "Marcar transferido" }).click();
    await page.locator("dialog[data-confirmacion][open] [data-confirmar]").click();
    await expect(tarjeta.getByRole("alert")).toContainText("La clienta cambió a saldo a favor; no transfieras");
    expect(await estadoDe(compensacionId)).toBe("credito_pendiente_cuenta");
  });
});
