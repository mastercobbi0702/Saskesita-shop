/**
 * E2E · «Esperando pago» (3i): extender el plazo, «Lo vi en mi banco»,
 * adjuntar un PDF desde el panel, «Ya le avisé» de un saldo de preventa,
 * «Entregado y pagado» de una contra entrega y, sin intentos, la marca «Me
 * escribió a tiempo» (B3 T12). Verifica en la UI y en la BD.
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { crearAdmin, type UsuarioPrueba } from "./helpers/clientes";
import { aceptarConfirmaciones } from "./helpers/confirmacion";
import { credencialesPresentes } from "./helpers/entorno";
import {
  aprobarEnTarjeta,
  aprobarPorRpc,
  ESTADO_SESION,
  HAY_SESION_ADMIN,
  PDF_MINIMO,
  tarjetaDe,
} from "./helpers/panel-cobro";
import { conComprobante, vencerPago } from "./helpers/pedido-confiable";
import { comprobantesDe, pagoDe, pedidoDe, pedir, rondaDe, sql } from "./helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, inventarioDe, limpiarTodo } from "./helpers/siembra";

test.use({ storageState: ESTADO_SESION });

const ACEPTA_PREVENTA = { acepta_terminos: true, acepta_privacidad: true, acepta_pena_preventa: true };

test.describe("E2E · Comprobantes (Esperando pago)", () => {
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

  test("Extender el plazo mueve el vencimiento", async ({ page }) => {
    const v = await crearVariante({ precio: 430, stock: 4 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    const antes = Date.parse((await pagoDe(p.pagoId)).vence_en as string);

    await page.goto(`/panel/validacion-pagos?pestana=esperando&pedido=${p.id}`);
    const tarjeta = tarjetaDe(page, p.numero);
    await expect(async () => {
      await tarjeta.getByRole("button", { name: "Extender plazo" }).click({ timeout: 2_000 });
      await expect(tarjeta.getByLabel("Horas (1 a 168)")).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await tarjeta.getByLabel("Horas (1 a 168)").fill("24");
    await tarjeta.getByLabel("Motivo del plazo").fill("Su banco estuvo caído");
    await tarjeta.getByRole("button", { name: "Confirmar extensión" }).click();
    // Ampliar el plazo avisa a la clienta: el diálogo del panel dice qué va a pasar.
    const dialogo = page.locator("dialog[data-confirmacion][open]");
    await expect(dialogo).toContainText("a la clienta le llega un correo con su nuevo plazo");
    await dialogo.locator("[data-confirmar]").click();

    await expect
      .poll(async () => Date.parse((await pagoDe(p.pagoId)).vence_en as string))
      .toBeGreaterThanOrEqual(antes + 23 * 3_600_000);
  });

  test("«Lo vi en mi banco» abre una ronda sin archivo que pasa a Por revisar", async ({ page }) => {
    const v = await crearVariante({ precio: 470, stock: 4 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);

    await page.goto(`/panel/validacion-pagos?pestana=esperando&pedido=${p.id}`);
    const tarjeta = tarjetaDe(page, p.numero);
    await expect(async () => {
      await tarjeta.getByRole("button", { name: "Lo vi en mi banco" }).click({ timeout: 2_000 });
      await expect(tarjeta.getByLabel("Qué viste en tu banco (monto, hora, banco)")).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await tarjeta.getByLabel("Qué viste en tu banco (monto, hora, banco)").fill("BBVA 10:15, el monto exacto");
    await tarjeta.getByRole("button", { name: "Registrar" }).click();

    await expect.poll(async () => (await pedidoDe(p.id)).estado).toBe("por_validar");
    await page.goto(`/panel/validacion-pagos?pedido=${p.id}`);
    await expect(
      tarjetaDe(page, p.numero).getByText("Sin archivo (nota: BBVA 10:15, el monto exacto)"),
    ).toBeVisible();
  });

  test("Adjuntar un PDF de WhatsApp lo sube firmado y abre la ronda", async ({ page }) => {
    test.setTimeout(90_000);
    const v = await crearVariante({ precio: 520, stock: 4 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);

    await page.goto(`/panel/validacion-pagos?pestana=esperando&pedido=${p.id}`);
    const tarjeta = tarjetaDe(page, p.numero);
    await expect(async () => {
      await tarjeta.getByRole("button", { name: "Adjuntar comprobante de WhatsApp" }).click({ timeout: 2_000 });
      await expect(tarjeta.getByLabel("Archivo del comprobante")).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await tarjeta
      .getByLabel("Archivo del comprobante")
      .setInputFiles({ name: "comprobante.pdf", mimeType: "application/pdf", buffer: PDF_MINIMO });
    // Tras adjuntar, la acción recarga la página sola (bug de Next #86055): se espera a
    // que esa recarga termine para que no choque con el page.goto de abajo.
    const recarga = page.waitForEvent("load", { timeout: 30_000 });
    await tarjeta.getByRole("button", { name: "Adjuntar" }).click();

    await expect.poll(async () => (await comprobantesDe(p.pagoId)).length, { timeout: 20_000 }).toBe(1);
    await recarga;
    const [c] = await comprobantesDe(p.pagoId);
    expect(c).toMatchObject({ origen: "panel", estado_revision: "en_revision" });
    expect(c.archivo_url as string).toMatch(new RegExp(`^pedidos/${p.id}/${p.pagoId}/.+\\.pdf$`));
    await page.goto(`/panel/validacion-pagos?pedido=${p.id}`);
    await expect(
      tarjetaDe(page, p.numero).getByRole("link", { name: /Ver comprobante \(PDF\)/ }),
    ).toBeVisible();
  });

  test("«Ya le avisé» arranca el plazo del saldo de una preventa que llegó", async ({ page }) => {
    test.setTimeout(90_000);
    const v = await crearVariante({ precio: 900, stock: 3, esPreventa: true });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], { extra: ACEPTA_PREVENTA });
    await aprobarPorRpc(jefa, p);
    const llegada = await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id });
    expect(llegada.error, llegada.error?.message).toBeNull();
    const [saldo] = await sql<{ id: string }>(
      "select id from public.pagos where pedido_id = $1 and concepto = 'saldo' and vence_en is null",
      [p.id],
    );
    expect(saldo, "el saldo nace esperando aviso").toBeTruthy();

    await aceptarConfirmaciones(page);
    await page.goto(`/panel/validacion-pagos?pestana=esperando&pedido=${p.id}`);
    const tarjeta = tarjetaDe(page, p.numero);
    await expect(tarjeta.getByText(/Esperando aviso/)).toBeVisible();
    // Tras el éxito la tarjeta sale de la lista: solo se hace clic mientras siga esperando aviso.
    await expect(async () => {
      if ((await pagoDe(saldo.id)).vence_en === null) {
        await tarjeta.getByRole("button", { name: "Ya le avisé" }).click({ timeout: 2_000 });
      }
      expect((await pagoDe(saldo.id)).vence_en).not.toBeNull();
    }).toPass({ timeout: 30_000 });
  });

  test("Contra entrega: «Entregado y pagado» cierra el cobro y la entrega", async ({ page }) => {
    const v = await crearVariante({ precio: 650, stock: 4 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], { metodo: "contra_entrega", cp: "39300" });

    await aceptarConfirmaciones(page);
    await page.goto(`/panel/validacion-pagos?pestana=esperando&pedido=${p.id}`);
    const tarjeta = tarjetaDe(page, p.numero);
    await expect(tarjeta.getByRole("button", { name: "✓ Pagado" })).toBeVisible();
    await expect(async () => {
      if ((await pedidoDe(p.id)).estado !== "entregado") {
        await tarjeta.getByRole("button", { name: "Entregado y pagado" }).click({ timeout: 2_000 });
      }
      expect((await pedidoDe(p.id)).estado).toBe("entregado");
    }).toPass({ timeout: 30_000 });
    expect((await pagoDe(p.pagoId)).estado).toBe("aprobado");
  });

  test("Sin intentos: «Me escribió a tiempo» detiene la cancelación y su comprobante de WhatsApp se aprueba (B3 T12)", async ({
    page,
  }) => {
    test.setTimeout(150_000);
    const v = await crearVariante({ precio: 540, stock: 4 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    // 3 rondas rechazadas: la clienta ya no puede subir desde el sitio.
    for (const motivo of ["No se lee", "Es de otro monto", "No aparece en nuestra cuenta"]) {
      await conComprobante(p.pagoId);
      const r = await jefa.sb.rpc("rechazar_revision", {
        p_pago_id: p.pagoId,
        p_comprobante_ids: await rondaDe(p.pagoId),
        p_motivo: motivo,
        p_tipo: "otro",
        p_faltante: null,
      });
      expect(r.error, r.error?.message).toBeNull();
    }

    const esperando = `/panel/validacion-pagos?pestana=esperando&pedido=${p.id}`;
    await page.goto(esperando);
    const tarjeta = tarjetaDe(page, p.numero);
    await expect(tarjeta.getByText("Sin intentos · último motivo: No aparece en nuestra cuenta")).toBeVisible();
    await expect(tarjeta.getByText(/^Sin intentos: ya no puede subir comprobantes desde el sitio\./)).toBeVisible();
    await expect(tarjeta.getByRole("button", { name: "Extender plazo" })).toHaveCount(0);

    await expect(async () => {
      await tarjeta.getByRole("button", { name: "Me escribió a tiempo" }).click({ timeout: 2_000 });
      await expect(tarjeta.getByLabel("Fecha y hora de su mensaje")).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    // Hace un minuto, en la hora del navegador (el datetime-local no lleva zona).
    const { haceUnMinuto, instante } = await page.evaluate(() => {
      const d = new Date(Date.now() - 60_000);
      const n = (x: number) => String(x).padStart(2, "0");
      return {
        haceUnMinuto: `${d.getFullYear()}-${n(d.getMonth() + 1)}-${n(d.getDate())}T${n(d.getHours())}:${n(d.getMinutes())}`,
        instante: d.getTime(),
      };
    });
    await tarjeta.getByLabel("Fecha y hora de su mensaje").fill(haceUnMinuto);
    await tarjeta.getByLabel("Nota (qué te escribió y por dónde)").fill("Me mandó su comprobante por WhatsApp");
    await tarjeta.getByRole("button", { name: "Guardar la marca" }).click();
    // La marca no se quita: el diálogo del panel lo dice antes.
    const dialogo = page.locator("dialog[data-confirmacion][open]");
    await expect(dialogo).toContainText("El pedido ya no se cancela solo");
    await expect(dialogo).toContainText("La marca no se quita");
    await dialogo.locator("[data-confirmar]").click();
    await expect.poll(async () => (await pagoDe(p.pagoId)).clienta_escribio_en, { timeout: 20_000 }).not.toBeNull();
    // Se guarda el mismo instante que se escribió (el campo corta los segundos): un error
    // de zona horaria lo movería horas.
    const guardada = new Date((await pagoDe(p.pagoId)).clienta_escribio_en as string).getTime();
    expect(Math.abs(guardada - instante), "la hora guardada es la que se escribió").toBeLessThan(60_000);

    // Con la marca, el proceso no lo cancela aunque el plazo venció hace 100 h (D3).
    await vencerPago(p.pagoId, 100);
    await sql("select public.liberar_reservas_vencidas()");
    expect((await pedidoDe(p.id)).estado).toBe("pendiente_pago");

    // La acción recarga la página sola (bug de Next #86055): el goto se reintenta.
    await expect(async () => {
      await page.goto(esperando);
    }).toPass({ timeout: 15_000 });
    await expect(tarjeta.getByText(/^Te escribió el .+ y el pedido ya no se cancela solo/)).toBeVisible();
    await expect(tarjeta.getByRole("button", { name: "Me escribió a tiempo" })).toHaveCount(0);
    await expect(async () => {
      await tarjeta.getByRole("button", { name: "Adjuntar comprobante de WhatsApp" }).click({ timeout: 2_000 });
      await expect(tarjeta.getByLabel("Archivo del comprobante")).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 30_000 });
    await tarjeta
      .getByLabel("Archivo del comprobante")
      .setInputFiles({ name: "comprobante.pdf", mimeType: "application/pdf", buffer: PDF_MINIMO });
    await tarjeta.getByRole("button", { name: "Adjuntar" }).click();
    await expect.poll(async () => (await rondaDe(p.pagoId)).length, { timeout: 20_000 }).toBe(1);
    expect((await pedidoDe(p.id)).estado).toBe("por_validar");

    await expect(async () => {
      await page.goto(`/panel/validacion-pagos?pedido=${p.id}`);
    }).toPass({ timeout: 15_000 });
    await aprobarEnTarjeta(tarjetaDe(page, p.numero));

    expect((await pedidoDe(p.id)).estado).toBe("pagado");
    expect((await pagoDe(p.pagoId)).estado).toBe("aprobado");
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 3, stock_reservado: 0 });
  });
});
