/**
 * E2E · Detalle del pedido (3i, spec pedido confiable §8.4): historial con avisos
 * y «marcar rebotado», rondas, accesos, reenviar y corregir el correo, cancelar
 * con destino y constancia, «la clienta canceló», llegada por renglón, cancelar
 * preventa, enviar lo de existencia y adjuntar el comprobante de WhatsApp de un
 * pedido cancelado (B3 T12). Verifica en la UI y en la BD LOCAL; siembra
 * con las RPC de la 0036 y limpia por MARCA. Se salta sin Supabase local o sin
 * la sesión de admin.
 */
import "./helpers/setup-ws";
import type { Locator, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { nuevoContexto } from "./helpers/acceso";
import { admin, crearAdmin, crearUsuario, type UsuarioPrueba } from "./helpers/clientes";
import { aceptarConfirmaciones } from "./helpers/confirmacion";
import { credencialesPresentes, MARCA, TIENDA_ENCENDIDA } from "./helpers/entorno";
import {
  adjuntarArchivo,
  aprobarPorRpc,
  ESTADO_SESION,
  HAY_SESION_ADMIN,
  PNG_1X1,
  tarjetaDe,
} from "./helpers/panel-cobro";
import { conComprobante, vencerHastaCancelar, vencerPago } from "./helpers/pedido-confiable";
import { comprobantesDe, compensacionesDe, pedidoDe, pedir, rondaDe, sql } from "./helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, inventarioDe, limpiarTodo } from "./helpers/siembra";

test.use({ storageState: ESTADO_SESION });

const ACEPTA_PREVENTA = { acepta_terminos: true, acepta_privacidad: true, acepta_pena_preventa: true };

const region = (page: Page, nombre: string) => page.getByRole("region", { name: nombre });

/** Abre un formulario: reintenta el clic si cae antes de hidratar (el campo solo aparece ya hidratado). */
async function abrir(zona: Locator, boton: string, campo: string): Promise<void> {
  await expect(async () => {
    if (!(await zona.getByLabel(campo).isVisible())) {
      await zona.getByRole("button", { name: boton }).click({ timeout: 2_000 });
    }
    await expect(zona.getByLabel(campo)).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 30_000 });
}

/**
 * Toda acción del panel recarga la página sola al terminar (bug de Next #86055);
 * una recarga o un `goto` del test justo encima da ERR_ABORTED o «interrupted by
 * another navigation»: se reintenta hasta que la recarga propia ya pasó.
 */
async function recargar(page: Page): Promise<void> {
  await expect(async () => {
    await page.reload();
  }).toPass({ timeout: 15_000 });
}

async function irA(page: Page, ruta: string): Promise<void> {
  await expect(async () => {
    await page.goto(ruta);
  }).toPass({ timeout: 15_000 });
}

async function columna<T>(sqlTexto: string, id: string): Promise<T | null> {
  const [f] = await sql<{ v: T | null }>(sqlTexto, [id]);
  return f?.v ?? null;
}

test.describe("E2E · Detalle del pedido", () => {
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

  test("historial: el aviso descartado muestra su motivo y uno enviado se marca rebotado", async ({ page }) => {
    const v = await crearVariante({ precio: 560, stock: 4 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);

    await page.goto(`/panel/pedidos/${p.id}`);
    const fila = () =>
      region(page, "Historial")
        .getByRole("list", { name: "Avisos" })
        .getByRole("listitem")
        .filter({ hasText: "pedido recibido" });
    // Con la tienda nueva apagada los avisos nacen descartados (3a, _encolar_aviso); encendida
    // (B7 T2) nacen pendientes y la bandeja en pausa los deja ahí.
    await expect(fila()).toContainText(TIENDA_ENCENDIDA ? "Pendiente" : "Descartado · inactivo");

    const [aviso] = await sql<{ id: number }>(
      `update public.avisos set enviado_en = now(), descartado_en = null, ultimo_error = null
        where id = (select id from public.avisos
                     where pedido_id = $1 and tipo = 'pedido_recibido' and para = 'clienta'
                     order by id limit 1)
        returning id`,
      [p.id],
    );
    expect(aviso, "crear_pedido encola pedido_recibido").toBeTruthy();

    await recargar(page);
    await abrir(fila(), "Marcar rebotado", "Qué pasó con el correo");
    await fila().getByLabel("Qué pasó con el correo").fill("El buzón no existe");
    await fila().getByRole("button", { name: "Confirmar rebote" }).click();
    await expect
      .poll(() => columna<string>("select rebotado_en::text as v from public.avisos where id = $1", String(aviso.id)))
      .not.toBeNull();
    await recargar(page);
    await expect(fila()).toContainText("Rebotó");
  });

  test("rondas y accesos; reenviar invalidando los anteriores y corregir el correo", async ({ page }) => {
    test.setTimeout(90_000);
    await aceptarConfirmaciones(page);
    const v = await crearVariante({ precio: 590, stock: 4 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await adjuntarArchivo(jefa, p, PNG_1X1, "image/png", "png");

    await page.goto(`/panel/pedidos/${p.id}`);
    const rondas = region(page, "Rondas de comprobantes");
    await expect(rondas.getByText("Ronda 1 · En revisión")).toBeVisible();
    await expect(rondas.getByRole("img", { name: "Comprobante de pago" })).toBeVisible();

    const cliente = region(page, "Cliente");
    await expect(cliente.getByText(/^1 enlace\(s\) · 1 vigente\(s\)/)).toBeVisible();

    const vigentes = async () =>
      (
        await sql<{ n: number }>(
          "select count(*)::int as n from public.pedido_accesos where pedido_id = $1 and revocado_en is null",
          [p.id],
        )
      )[0].n;
    await expect(async () => {
      if ((await vigentes()) > 0) {
        const casilla = cliente.getByLabel("Invalidar los enlaces anteriores");
        await casilla.setChecked(false, { timeout: 2_000 });
        await casilla.setChecked(true, { timeout: 2_000 });
        await cliente.getByRole("button", { name: "Reenviar enlace" }).click({ timeout: 2_000 });
      }
      expect(await vigentes()).toBe(0);
    }).toPass({ timeout: 30_000 });

    await recargar(page);
    await expect(cliente.getByText(/^1 enlace\(s\) · 0 vigente\(s\)/)).toBeVisible();
    await expect(
      region(page, "Historial").getByRole("list", { name: "Avisos" }).getByText(/enlace pedido/).first(),
    ).toBeVisible();

    const nuevo = `${MARCA}-corregido@saskesita.test`;
    await abrir(cliente, "Corregir correo", "Correo correcto");
    await cliente.getByLabel("Correo correcto").fill(nuevo);
    await cliente.getByLabel("Motivo de la corrección").fill("Se equivocó al escribirlo");
    await cliente.getByRole("button", { name: "Guardar correo" }).click();
    await expect.poll(async () => (await pedidoDe(p.id)).email).toBe(nuevo);

    await recargar(page);
    await expect(
      region(page, "Historial").getByRole("list", { name: "Bitácora" }).getByText("Se corrigió el correo"),
    ).toBeVisible();
  });

  test("cancelar: se bloquea con una ronda; sin pagos ofrece elegir; con pago, saldo a favor con constancia", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const v = await crearVariante({ precio: 610, stock: 6 });

    // 1. Con una ronda en revisión no se puede cancelar (COMPROBANTE_POR_REVISAR).
    const conRonda = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await adjuntarArchivo(jefa, conRonda, PNG_1X1, "image/png", "png");
    await page.goto(`/panel/pedidos/${conRonda.id}`);
    const bloqueado = region(page, "Cancelar pedido");
    await expect(bloqueado.getByText(/Hay un comprobante por revisar/)).toBeVisible();
    await expect(bloqueado.getByRole("button", { name: "✕ Cancelar pedido" })).toHaveCount(0);

    // 2. Sin pagos aprobados: no se pregunta el destino.
    const sinPago = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await page.goto(`/panel/pedidos/${sinPago.id}`);
    const zona = region(page, "Cancelar pedido");
    await abrir(zona, "✕ Cancelar pedido", "Causa de la cancelación");
    await expect(zona.getByLabel("Qué pasa con su dinero")).toHaveCount(0);
    // B4 T3 (C/H17): causa cerrada; la nota interna no le llega a la clienta.
    await zona.getByLabel("Causa de la cancelación").selectOption("error_inventario");
    await zona.getByLabel("Nota interna (no le llega a la clienta)").fill("Se vendió en el bazar y no se descontó");
    await zona.getByRole("button", { name: "✕ Confirmar cancelación" }).click();
    await page.locator("dialog[data-confirmacion][open] [data-confirmar]").click();
    await expect.poll(async () => (await pedidoDe(sinPago.id)).estado).toBe("cancelado");
    expect(await pedidoDe(sinPago.id)).toMatchObject({
      cancelado_origen: "panel",
      motivo_cancelacion: "Tuvimos un error de inventario: la pieza ya no estaba disponible.",
    });

    // 3. Con el pago aprobado: saldo a favor con la constancia de lo que eligió. B7 T6 (Postventa 11):
    //    el pedido es de una clienta con cuenta (el saldo se emite al momento) y su pieza es de una
    //    variante propia, para ver que el saldo sale por lo que pagó y que la pieza vuelve al inventario.
    const clienta = await crearUsuario();
    const v3 = await crearVariante({ precio: 610, stock: 6 });
    const inicial = await inventarioDe(v3.varianteId);
    const pagado = await pedir([{ variante_id: v3.varianteId, cantidad: 1 }], {
      email: clienta.email,
      sb: admin(),
      extra: { auth_uid: clienta.userId },
    });
    await aprobarPorRpc(jefa, pagado);
    const apartado = await inventarioDe(v3.varianteId);
    expect(apartado.stock_actual - apartado.stock_reservado).toBe(inicial.stock_actual - inicial.stock_reservado - 1);
    await irA(page, `/panel/pedidos/${pagado.id}`);
    const zona2 = region(page, "Cancelar pedido");
    await abrir(zona2, "✕ Cancelar pedido", "Causa de la cancelación");
    await zona2.getByLabel("Causa de la cancelación").selectOption("danada_antes_envio");
    await zona2.getByLabel("Qué pasa con su dinero").selectOption("credito");
    await zona2.getByLabel("¿Por dónde lo eligió?").selectOption("whatsapp");
    await zona2.getByLabel("El teléfono del mensaje coincide con el del pedido").check();
    await zona2.getByLabel("Qué te dijo (copia su mensaje)").fill("Prefiero saldo a favor, gracias");
    await zona2.getByRole("button", { name: "✕ Confirmar cancelación" }).click();
    await page.locator("dialog[data-confirmacion][open] [data-confirmar]").click();
    await expect.poll(async () => (await pedidoDe(pagado.id)).estado).toBe("cancelado");

    // B7 T6: el saldo a favor sale por lo que pagó (el pago aprobado, que es el total) y es suyo.
    const [{ pago, total }] = await sql<{ pago: string; total: string }>(
      `select (select sum(coalesce(g.monto_recibido, g.monto)) from public.pagos g
                where g.pedido_id = pe.id and g.estado = 'aprobado')::text as pago, pe.total::text as total
         from public.pedidos pe where pe.id = $1`,
      [pagado.id],
    );
    expect(Number(pago)).toBe(Number(total));
    const comps = await compensacionesDe(pagado.id);
    expect(comps).toHaveLength(1);
    expect(comps[0]).toMatchObject({ causa: "cancelacion_con_pago", opcion_elegida: "credito", estado: "credito_emitido" });
    expect(Number(comps[0].monto_credito)).toBe(Number(pago));
    const saldos = await sql<{ id: string; monto: string; estado: string; cliente_id: string }>(
      "select id, monto::text, estado, cliente_id from public.saldos_a_favor where pedido_origen_id = $1",
      [pagado.id],
    );
    expect(saldos).toHaveLength(1);
    expect(saldos[0]).toMatchObject({ id: comps[0].saldo_id, estado: "disponible", cliente_id: clienta.clienteId });
    expect(Number(saldos[0].monto)).toBe(Number(pago));
    // Y la pieza vuelve: el inventario queda como antes de la compra.
    expect(await inventarioDe(v3.varianteId)).toEqual(inicial);
  });

  test("B7-bis T2: la fecha vacía de la constancia es hoy en la tienda, aunque el navegador esté en otro día", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    // CI nocturno 50709318254: con el navegador en UTC a las 01:43 (19:43 del día anterior en la
    // tienda) el panel mandaba la fecha del navegador y la base respondía «Falta la constancia».
    // Una zona donde AHORA es otro día que en la tienda: Kiritimati (UTC+14) va un día adelante
    // desde las 04:00 de la tienda; antes, Pago Pago (UTC-11) va un día atrás. Con Kiritimati la
    // fecha del navegador es «mañana» y la base la rechaza por futura. Con Pago Pago es «ayer» y la
    // base la ACEPTA (cancelar_pedido_panel solo revisa que no sea futura, no que sea de después del
    // pedido): por eso se revisa también la fecha que quedó guardada en la constancia. Así la
    // prueba falla sin el arreglo a cualquier hora, también en el CI nocturno (cron 07:00 UTC ≈
    // 01:00 en la tienda, rama Pago Pago). Y el calendario no deja elegir más allá de hoy EN LA
    // TIENDA (`max`), ni «mañana» ni le quita «hoy» por la zona del navegador.
    const hoyTienda = () => new Date().toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
    const [{ hora }] = await sql<{ hora: number }>(
      "select extract(hour from now() at time zone 'America/Mexico_City')::int as hora",
    );
    const timezoneId = hora >= 4 ? "Pacific/Kiritimati" : "Pacific/Pago_Pago";
    const v = await crearVariante({ precio: 615, stock: 3 });
    const pagado = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await aprobarPorRpc(jefa, pagado);

    const ctx = await nuevoContexto(browser, { storageState: ESTADO_SESION, timezoneId });
    const page = await ctx.newPage();
    try {
      expect(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone)).toBe(timezoneId);
      await irA(page, `/panel/pedidos/${pagado.id}`);
      const zona = region(page, "Cancelar pedido");
      await abrir(zona, "✕ Cancelar pedido", "Causa de la cancelación");
      await zona.getByLabel("Causa de la cancelación").selectOption("danada_antes_envio");
      await zona.getByLabel("Qué pasa con su dinero").selectOption("credito");
      await zona.getByLabel("¿Por dónde lo eligió?").selectOption("whatsapp");
      await zona.getByLabel("El teléfono del mensaje coincide con el del pedido").check();
      await zona.getByLabel("Qué te dijo (copia su mensaje)").fill("Prefiero saldo a favor, gracias");
      // El tope del calendario es hoy en la tienda (el reloj del navegador es el de esta máquina).
      const campoFecha = zona.getByLabel("Fecha del mensaje (vacío = hoy)");
      await expect(async () => {
        expect(await campoFecha.getAttribute("max", { timeout: 2_000 })).toBe(hoyTienda());
      }).toPass({ timeout: 10_000 });
      // La fecha de la constancia se deja vacía («vacía = hoy»).
      await expect(campoFecha).toHaveValue("");
      await zona.getByRole("button", { name: "✕ Confirmar cancelación" }).click();
      await page.locator("dialog[data-confirmacion][open] [data-confirmar]").click();
      await expect.poll(async () => (await pedidoDe(pagado.id)).estado).toBe("cancelado");
      // Lo que quedó guardado es hoy en la tienda al registrarla, no «ayer» (Pago Pago).
      const [guardada] = await sql<{ fecha: string | null; hoy: string }>(
        `select k.constancia->>'fecha' as fecha,
                ((k.elegido_en at time zone 'America/Mexico_City')::date)::text as hoy
           from public.compensaciones k where k.pedido_id = $1`,
        [pagado.id],
      );
      expect(guardada.fecha).toBe(guardada.hoy);
    } finally {
      await ctx.close();
    }
  });

  test("B7-ter T2 ([7]): «Cancelar solo la preventa» con la fecha de la transferencia vacía guarda hoy en la tienda, aunque el navegador esté en otro día", async ({
    browser,
  }) => {
    test.setTimeout(150_000);
    // [6]: «vacía = hoy» lo pone la base (B7-quater T1, [8]: la acción la manda nula) con la fecha de la
    // tienda; el panel manda la cadena vacía. Mismas dos zonas que la prueba de arriba: Kiritimati («mañana» en
    // el navegador, la base la rechazaría por futura) o Pago Pago («ayer», anterior a la compra).
    // B7-quater T2 ([6]): la zona sola no distinguía el arreglo, porque el panel de antes ya sacaba la fecha
    // de la tienda con la zona de la tienda. Lo que corrige es el RELOJ de la computadora: aquí va un día
    // adelantado (`clock.setFixedTime`). Con el panel de antes mandaría «mañana» y la base la rechazaría.
    const DIA = 86_400_000;
    const hoyTienda = (ms = Date.now()) =>
      new Date(ms).toLocaleDateString("en-CA", { timeZone: "America/Mexico_City" });
    const [{ hora }] = await sql<{ hora: number }>(
      "select extract(hour from now() at time zone 'America/Mexico_City')::int as hora",
    );
    const timezoneId = hora >= 4 ? "Pacific/Kiritimati" : "Pacific/Pago_Pago";

    // Un mixto (existencia $300 + preventa $100 al 50 %) con lo de existencia ya enviado aparte, la
    // preventa llegada y el comprobante del saldo ($50) en revisión.
    const ex = await crearVariante({ precio: 300, stock: 3 });
    const pv = await crearVariante({ precio: 100, stock: 3, esPreventa: true });
    const p = await pedir(
      [
        { variante_id: ex.varianteId, cantidad: 1 },
        { variante_id: pv.varianteId, cantidad: 1 },
      ],
      { extra: ACEPTA_PREVENTA },
    );
    await aprobarPorRpc(jefa, p);
    // El panel no acepta un aviso anterior a la compra: la compra fue hace una hora y avisó hace 10 minutos.
    await sql("update public.pedidos set creado_en = creado_en - interval '1 hour' where id = $1", [p.id]);
    await sql(
      `update public.pedido_items
          set llegada_prometida = (now() at time zone 'America/Mexico_City')::date - 1
        where pedido_id = $1 and es_preventa`,
      [p.id],
    );
    const pidio = await jefa.sb.rpc("enviar_existencia_mixto", {
      p_pedido_id: p.id,
      p_origen: "whatsapp",
      p_avisado_en: new Date(Date.now() - 30 * 60_000).toISOString(),
      p_nota: "Mándame ya lo que sí tienes, porfa",
    });
    expect(pidio.error, pidio.error?.message).toBeNull();
    const [cargo] = await sql<{ id: string; monto: string; estado: string }>(
      "select id, monto::text as monto, estado::text as estado from public.pagos where pedido_id = $1 and concepto = 'envio_extra'",
      [p.id],
    );
    if (cargo?.estado === "pendiente") {
      await conComprobante(cargo.id);
      const r = await jefa.sb.rpc("aprobar_revision", {
        p_pago_id: cargo.id,
        p_comprobante_ids: await rondaDe(cargo.id),
        p_monto_recibido: Number(cargo.monto),
        p_referencia: null,
      });
      expect(r.error, r.error?.message).toBeNull();
    }
    const enviar = await jefa.sb.rpc("enviar_lo_de_existencia", {
      p_pedido_id: p.id,
      p_paqueteria: "estafeta",
      p_guia: "GUIA-B7TER-T2",
    });
    expect(enviar.error, enviar.error?.message).toBeNull();
    const llegada = await jefa.sb.rpc("registrar_llegada", { p_pedido_id: p.id, p_item_ids: null });
    expect(llegada.error, llegada.error?.message).toBeNull();
    const [saldo] = await sql<{ id: string; monto: number }>(
      "select id, monto::float8 as monto from public.pagos where pedido_id = $1 and concepto = 'saldo' and estado = 'pendiente'",
      [p.id],
    );
    expect(saldo.monto).toBe(50);
    await conComprobante(saldo.id);

    const ctx = await nuevoContexto(browser, { storageState: ESTADO_SESION, timezoneId });
    // El reloj de la computadora de la dueña, un día adelante.
    const relojNavegador = Date.now() + DIA;
    await ctx.clock.setFixedTime(relojNavegador);
    const page = await ctx.newPage();
    try {
      expect(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone)).toBe(timezoneId);
      await irA(page, `/panel/pedidos/${p.id}`);
      expect(await page.evaluate(() => Date.now()), "el reloj del navegador va un día adelante").toBe(relojNavegador);
      const zona = region(page, "Cancelar pedido");
      await expect(zona).toContainText("Hay un comprobante por revisar");
      await abrir(zona, "Cancelar solo la preventa (la clienta lo pidió)", "Qué dijo la clienta (copia su mensaje)");
      // Avisó hace 10 minutos de verdad, escrito en la hora del navegador (su zona), como lo escribe la dueña.
      const avisoLocal = await page.evaluate((ms) => {
        const d = new Date(ms);
        d.setSeconds(0, 0);
        return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
      }, Date.now() - 10 * 60_000);
      await zona.getByLabel("¿Por dónde avisó?").selectOption("whatsapp");
      await zona.getByLabel("Cuándo avisó (vacío = ahora)").fill(avisoLocal);
      await zona.getByLabel("Qué dijo la clienta (copia su mensaje)").fill("Ya no quiero la preventa, cancélenla");
      await zona.getByLabel("El teléfono del mensaje coincide con el del pedido").check();
      await expect(zona.getByLabel("Cuánto llegó del saldo en total (suma todas sus transferencias)")).toHaveValue("50");
      // La fecha de la transferencia se deja vacía. Su tope es «hoy en la tienda» según el reloj de la
      // computadora (la pantalla no tiene otro; con este reloj, mañana), sin importar la zona del navegador.
      const campoFecha = zona.getByLabel("Fecha de la transferencia (vacío = hoy)");
      await expect(async () => {
        expect(await campoFecha.getAttribute("max", { timeout: 2_000 })).toBe(hoyTienda(relojNavegador));
      }).toPass({ timeout: 10_000 });
      await expect(campoFecha).toHaveValue("");
      const antes = hoyTienda();
      const causa = async () =>
        (
          await sql<{ causa: string | null }>(
            "select cancelacion_causa::text as causa from public.pedido_items where pedido_id = $1 and es_preventa",
            [p.id],
          )
        )[0].causa;
      await zona.getByRole("button", { name: "Registrar que canceló la preventa" }).click();
      await page.locator("dialog[data-confirmacion][open] [data-confirmar]").click();
      // Si el panel muestra un error, la prueba lo dice (en vez de esperar sin más).
      const alerta = zona.getByRole("alert");
      await expect
        .poll(async () => ((await alerta.count()) > 0 ? `error: ${await alerta.first().innerText()}` : await causa()), {
          timeout: 20_000,
        })
        .toBe("revocacion");
      // Lo que llegó del saldo quedó registrado con la fecha de hoy en la tienda según la base (ni la
      // «mañana» del reloj de la computadora ni «ayer»).
      const [guardado] = await sql<{ estado: string; fecha: string | null }>(
        "select estado::text as estado, fecha_transferencia::text as fecha from public.pagos where id = $1",
        [saldo.id],
      );
      expect(guardado.estado).toBe("aprobado");
      expect([antes, hoyTienda()]).toContain(guardado.fecha);
      expect((await pedidoDe(p.id)).guia_existencia).toBe("GUIA-B7TER-T2");
    } finally {
      await ctx.close();
    }
  });

  test("«La clienta canceló» por WhatsApp deja el origen clienta", async ({ page }) => {
    const v = await crearVariante({ precio: 630, stock: 4 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    await aprobarPorRpc(jefa, p);

    await page.goto(`/panel/pedidos/${p.id}`);
    const zona = region(page, "Cancelar pedido");
    await abrir(zona, "La clienta canceló…", "Qué dijo la clienta (copia su mensaje)");
    await zona.getByLabel("¿Por dónde avisó?").selectOption("whatsapp");
    await zona.getByLabel("El teléfono del mensaje coincide con el del pedido").check();
    await zona.getByLabel("Qué dijo la clienta (copia su mensaje)").fill("Quiero cancelar mi compra");
    await zona.getByRole("button", { name: "Registrar cancelación de la clienta" }).click();
    await page.locator("dialog[data-confirmacion][open] [data-confirmar]").click();
    await expect.poll(async () => (await pedidoDe(p.id)).cancelado_origen).toBe("clienta");
  });

  test("preventa: registrar la llegada de un renglón y cancelar otro por el proveedor", async ({ page }) => {
    test.setTimeout(90_000);
    const a = await crearVariante({ precio: 900, stock: 3, esPreventa: true });
    const b = await crearVariante({ precio: 800, stock: 3, esPreventa: true });
    const p = await pedir(
      [
        { variante_id: a.varianteId, cantidad: 1 },
        { variante_id: b.varianteId, cantidad: 1 },
      ],
      { extra: ACEPTA_PREVENTA },
    );
    await aprobarPorRpc(jefa, p);
    expect((await pedidoDe(p.id)).estado).toBe("preventa_anticipo");
    const items = await sql<{ id: string; variante_id: string }>(
      "select id, variante_id from public.pedido_items where pedido_id = $1",
      [p.id],
    );
    const ra = items.find((i) => i.variante_id === a.varianteId)!.id;
    const rb = items.find((i) => i.variante_id === b.varianteId)!.id;
    const llegadaDe = (id: string) =>
      columna<string>("select llegada_registrada_en::text as v from public.pedido_items where id = $1", id);

    await page.goto(`/panel/pedidos/${p.id}`);
    const zona = region(page, "Preventa");
    const caja = (id: string) => zona.locator(`input[type="checkbox"][value="${id}"]`);
    const aceptar = page.locator("dialog[data-confirmacion][open] [data-confirmar]");
    await expect(async () => {
      if (!(await llegadaDe(ra))) {
        // Con el diálogo ya abierto (el clic se atendió tarde, al terminar de hidratar) solo falta aceptarlo.
        if (!(await aceptar.isVisible())) {
          // setChecked(false) y luego (true): si se marcó antes de hidratar, el estado de React se alinea.
          await caja(ra).setChecked(false, { timeout: 2_000 });
          await caja(ra).setChecked(true, { timeout: 2_000 });
          await zona.getByRole("button", { name: "Registrar llegada de lo marcado" }).click({ timeout: 2_000 });
        }
        await aceptar.click({ timeout: 5_000 });
        // Esperar el efecto antes de reintentar: otro intento con la acción en curso la repetiría.
        await expect.poll(() => llegadaDe(ra), { timeout: 10_000 }).not.toBeNull();
      }
      expect(await llegadaDe(ra)).not.toBeNull();
    }).toPass({ timeout: 30_000 });
    expect(await llegadaDe(rb)).toBeNull();

    await recargar(page);
    await expect(zona.getByText(/^Llegó el /)).toBeVisible();
    await abrir(zona, "Cancelar lo marcado…", "Por qué se cancela");
    await caja(rb).check();
    await zona.getByLabel("Por qué se cancela").selectOption("proveedor");
    // B4 T13: la clienta lee la etiqueta fija de la causa; la nota es interna (T&C 6.10 y 6.11).
    await expect(zona.getByText("la clienta lee: «El proveedor canceló tu preventa.»")).toBeVisible();
    await zona.getByLabel("Nota interna (no le llega a la clienta)").fill("El proveedor lo descontinuó");
    await zona.getByRole("button", { name: "Confirmar cancelación de preventa" }).click();
    await page.locator("dialog[data-confirmacion][open] [data-confirmar]").click();
    await expect
      .poll(() => columna<string>("select cancelacion_causa as v from public.pedido_items where id = $1", rb))
      .toBe("proveedor");
  });

  test("lo de existencia: la clienta lo pide, paga el envío extra y sale con su guía", async ({ page }) => {
    test.setTimeout(120_000);
    await aceptarConfirmaciones(page);
    const e = await crearVariante({ precio: 300, stock: 3 });
    const pv = await crearVariante({ precio: 1000, stock: 3, esPreventa: true });
    const p = await pedir(
      [
        { variante_id: e.varianteId, cantidad: 1 },
        { variante_id: pv.varianteId, cantidad: 1 },
      ],
      { extra: ACEPTA_PREVENTA },
    );
    await aprobarPorRpc(jefa, p);
    // La preventa ya pasó su llegada prometida (la regla de MIXTO_NO_ATRASADO).
    await sql(
      `update public.pedido_items
          set llegada_prometida = (now() at time zone 'America/Mexico_City')::date - 1
        where pedido_id = $1 and es_preventa`,
      [p.id],
    );
    const cargo = async () =>
      (
        await sql<{ id: string; monto: string; estado: string }>(
          "select id, monto::text as monto, estado::text as estado from public.pagos where pedido_id = $1 and concepto = 'envio_extra'",
          [p.id],
        )
      )[0];

    await page.goto(`/panel/pedidos/${p.id}`);
    const zona = region(page, "Preventa");
    await expect(async () => {
      if (!(await cargo())) {
        await zona
          .getByLabel("Qué dijo (copia su mensaje)")
          .fill("Mándame ya lo que sí tienes, porfa", { timeout: 2_000 });
        await zona.getByRole("button", { name: "Registrar lo que pidió" }).click({ timeout: 2_000 });
      }
      expect(await cargo()).toBeTruthy();
    }).toPass({ timeout: 30_000 });

    // La clienta paga el envío extra y la dueña lo aprueba (3b); con monto 0 ya nace aprobado.
    const extra = await cargo();
    if (extra.estado === "pendiente") {
      await conComprobante(extra.id);
      const r = await jefa.sb.rpc("aprobar_revision", {
        p_pago_id: extra.id,
        p_comprobante_ids: await rondaDe(extra.id),
        p_monto_recibido: Number(extra.monto),
        p_referencia: null,
      });
      expect(r.error, r.error?.message).toBeNull();
    }
    await expect.poll(async () => (await pedidoDe(p.id)).existencia_lista_envio_en).not.toBeNull();

    await recargar(page);
    // B7-bis T2 (CI nocturno 50709318254): cada paso con su propio límite. Sin él, en la vuelta
    // siguiente el manejador del diálogo lo aceptaba antes del `selectOption`, el envío salía, la
    // página se recargaba sin el formulario y el `selectOption` esperaba sin fin hasta los 30 s.
    await expect(async () => {
      if (!(await pedidoDe(p.id)).existencia_enviada_en) {
        await zona.getByLabel("Paquetería de lo de existencia").selectOption("estafeta", { timeout: 2_000 });
        await zona.getByLabel("Guía de lo de existencia").fill("EST123456", { timeout: 2_000 });
        await zona.getByRole("button", { name: "Enviar lo de existencia" }).click({ timeout: 2_000 });
      }
      expect((await pedidoDe(p.id)).existencia_enviada_en).not.toBeNull();
    }).toPass({ timeout: 30_000 });
    expect((await pedidoDe(p.id)).guia_existencia).toBe("EST123456");
    await recargar(page);
    await expect(zona.getByText(/Lo de existencia salió el .* · guía EST123456/)).toBeVisible();
  });

  test("T14, T20 y T21: el detalle explica la guía de lo de existencia y no ofrece acciones inválidas", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    const e = await crearVariante({ precio: 320, stock: 3 });
    const pv = await crearVariante({ precio: 950, stock: 3, esPreventa: true });
    const p = await pedir(
      [
        { variante_id: e.varianteId, cantidad: 1 },
        { variante_id: pv.varianteId, cantidad: 1 },
      ],
      { extra: ACEPTA_PREVENTA },
    );
    await aprobarPorRpc(jefa, p);
    const guia = `${MARCA}-GEX`;
    const zona = region(page, "Preventa");
    const salio = new RegExp(`Lo de existencia salió el .* · guía ${guia}`);

    // T21: la reversa de la pena lo dejó en preventa_anticipo, sin guía propia y con lo de existencia ya salido.
    await sql("update public.pedidos set guia_existencia = $2, existencia_enviada_en = now() where id = $1", [p.id, guia]);
    await page.goto(`/panel/pedidos/${p.id}`);
    await expect(zona.getByText(salio)).toBeVisible();

    // T14: el vencimiento canceló la preventa y lo mandó a enviado con esa guía, sin pasar por el panel.
    await sql(
      "update public.pedido_items set cancelado_en = now(), cancelacion_causa = 'no_liquidado', saldo_monto = 0 where pedido_id = $1 and es_preventa",
      [p.id],
    );
    await sql("update public.pedidos set estado = 'enviado', guia_tracking = $2 where id = $1", [p.id, guia]);
    await page.goto(`/panel/pedidos/${p.id}`);
    await expect(zona.getByText(salio)).toBeVisible();
    await expect(zona.getByText(/Cancelado · no se liquidó el saldo a tiempo/)).toBeVisible();
    await expect(zona.getByRole("button", { name: "Registrar llegada de lo marcado" })).toHaveCount(0);
    await expect(zona.getByRole("button", { name: "Cancelar lo marcado…" })).toHaveCount(0);

    // T20: devolución recibida → cancelado; ya no hay nada que cancelar ni que enviar.
    await sql(
      "update public.pedidos set estado = 'cancelado', cancelado_en = now(), cancelado_origen = 'clienta', motivo_cancelacion = 'Devolución recibida' where id = $1",
      [p.id],
    );
    await page.goto(`/panel/pedidos/${p.id}`);
    await expect(page.getByText(/Se canceló .* · la clienta canceló · Devolución recibida/)).toBeVisible();
    await expect(region(page, "Cancelar pedido")).toHaveCount(0);
    await expect(zona.getByText(salio)).toBeVisible();
  });

  test("un pedido cancelado por plazo recibe en «Pagos» el comprobante de WhatsApp y pasa a Pagos tardíos (B3 T12, V9)", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    const v = await crearVariante({ precio: 545, stock: 4 });
    const p = await pedir([{ variante_id: v.varianteId, cantidad: 1 }]);
    // El camino real: el plazo vence y el proceso lo cancela con origen «plazo».
    await vencerPago(p.pagoId);
    await vencerHastaCancelar(p.id);
    expect(await pedidoDe(p.id)).toMatchObject({ estado: "cancelado", cancelado_origen: "plazo" });

    await irA(page, `/panel/pedidos/${p.id}`);
    const pagos = region(page, "Pagos");
    await expect(
      pagos.getByText(
        "¿Te mandó su comprobante por WhatsApp? Adjúntalo: aparece en «Pagos tardíos» para reactivar o compensar.",
      ),
    ).toBeVisible();
    // B3-bis T20 (d): cancelado y sin ronda en revisión, «Pagos tardíos» no lo muestra; lo útil es adjuntar aquí.
    await expect(pagos.getByRole("link", { name: "Ver en Comprobantes →" })).toHaveCount(0);
    await abrir(pagos, "Adjuntar comprobante de WhatsApp", "Archivo del comprobante");
    await pagos
      .getByLabel("Archivo del comprobante")
      .setInputFiles({ name: "comprobante.png", mimeType: "image/png", buffer: PNG_1X1 });
    await pagos.getByRole("button", { name: "Adjuntar" }).click();
    await expect.poll(async () => (await rondaDe(p.pagoId)).length, { timeout: 20_000 }).toBe(1);
    expect((await comprobantesDe(p.pagoId))[0]).toMatchObject({ origen: "panel", estado_revision: "en_revision" });
    expect((await pedidoDe(p.id)).estado).toBe("cancelado");

    // Con la ronda abierta ya no se ofrece adjuntar, y «Ver en Comprobantes» lleva a Pagos tardíos.
    await recargar(page);
    await expect(pagos.getByRole("button", { name: "Adjuntar comprobante de WhatsApp" })).toHaveCount(0);
    await expect(async () => {
      await pagos.getByRole("link", { name: "Ver en Comprobantes →" }).click({ timeout: 2_000 });
      await expect(page).toHaveURL(/pestana=tardios/, { timeout: 5_000 });
    }).toPass({ timeout: 30_000 });
    await expect(tarjetaDe(page, p.numero)).toBeVisible();
    await expect(tarjetaDe(page, p.numero).getByRole("button", { name: "✓ Reactivar" })).toBeVisible();
  });
});
