/**
 * B7 T3 · Simulación de punta a punta: la clienta y la dueña a la vez, con la tienda encendida
 * (inventario: Postventa 6 y 8, Compra 3, 5 y 7, Barrido 7, 8 y 16; decisión M10). Cada una en su
 * propio contexto del navegador (tests/helpers/simulacion.ts): la clienta sin sesión y con su IP;
 * la dueña con la sesión de la administradora compartida (sin enrolar factores, R14).
 *  1. Transferencia de contado: compra por pantalla (casillas, WhatsApp y transferencia), sube su
 *     comprobante en «Mi pedido», la dueña lo aprueba en Comprobantes y la clienta ve su pago
 *     verificado; la dueña pone la guía en Envíos, «→ En reparto» y «→ Entregado»; la clienta pulsa
 *     «Quiero devolverlo» con su código, la dueña registra que la mandó y la recibe; la clienta elige
 *     el reembolso con su CLABE y el código del correo, la dueña lo marca transferido con su
 *     referencia y la clienta ve «Te devolvimos…». En la base: los totales cuadran (I1–I9 y la
 *     bolsa), el inventario volvió y los avisos se encolaron en orden.
 *  2. Invitada con saldo: compra sin cuenta y paga; la tienda cancela por error de inventario y ella
 *     eligió saldo a favor (queda pendiente de su cuenta); crea su cuenta con el mismo correo y «Mis
 *     pedidos» NO muestra ese pedido (M10, T&C 11.4); con su enlace pulsa «Pasar el saldo a favor a mi
 *     cuenta» con el código y lo ve en «Mis preventas y saldo».
 *  3. Puntos: con puntos sembrados canjea con el botón de /cuenta/puntos y usa ese saldo en el checkout.
 *  4. Doble clic en «Confirmar pedido», rápido y con la red lenta: un solo pedido y una sola redirección.
 *  5. Cupón de un solo uso: el pedido que lo usó vence (plazo movido por pg y liberar_reservas_vencidas),
 *     el cupón recupera su uso y otra clienta lo usa.
 * Los códigos de 6 dígitos se leen del correo que llega al Mailpit de la pila, como los recibe la
 * clienta: la spec se salta si `RESEND_API_KEY` no viene vacía en la orden (nunca correos reales).
 * La bandeja de avisos queda en pausa (encenderTienda): los avisos se encolan y no salen, salvo el
 * correo de la cancelación del caso 2, que trae el enlace de la invitada.
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=<desechable> RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project=encendido --workers 1 \
 *     tests/simulacion-tienda.encendido.spec.ts
 * Va sola y en serie: es lenta.
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { formatearInstante } from "../src/lib/fechas";
import { fechaDia, fechaHoraCentro } from "../src/lib/plazos/formato";
import { entrarPorPantalla } from "./helpers/acceso";
import { admin, crearUsuario } from "./helpers/clientes";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { violacionesInvariantes } from "./helpers/invariantes";
import { borrarCorreosPara, codigoDelCorreo, esperarCorreo } from "./helpers/mailpit";
import { aprobarEnTarjeta, HAY_SESION_ADMIN, PNG_1X1, tarjetaDe } from "./helpers/panel-cobro";
import {
  bolsaCuadra,
  borrarSubidasDePrueba,
  consultaPg,
  reservasCuadran,
  vencerHastaCancelar,
  vencerPago,
} from "./helpers/pedido-confiable";
import { CLABE_PRUEBA } from "./helpers/reembolsos-e2e";
import { asegurarConfig, crearVariante, inventarioDe, limpiarTodo, telefonoPrueba } from "./helpers/siembra";
import {
  abrirBandejaDe,
  abrirClienta,
  abrirDuena,
  aplicarCupon,
  cerrarBandeja,
  correoSimulacion,
  estadoDe,
  horaLocalDe,
  ir,
  llenarCarrito,
  llenarCheckout,
  mxn,
  numeroAlConfirmar,
  pedidoEnBase,
  pulsarHasta,
} from "./helpers/simulacion";

test.describe.configure({ mode: "serial" });

/** Tarifa de Estafeta que fija `asegurarConfig()`. */
const ENVIO = 200;
const CONTRASENA = "Prueba1234!";

/** Un día como lo escribe «Mi pedido» y los correos: «20 de diciembre de 2026». */
const dia = (instante: Date | string) =>
  formatearInstante(new Date(instante).toISOString(), { day: "numeric", month: "long", year: "numeric" });

/** Los correos que usó la corrida (se borran del Mailpit al terminar). */
const correos: string[] = [];
const correo = (quien: string) => {
  const c = correoSimulacion(quien);
  correos.push(c);
  return c;
};

/** La compensación del pedido, con lo que la clienta eligió. */
async function compensacionDe(pedidoId: string) {
  const filas = await consultaPg<{
    id: string;
    causa: string;
    estado: string;
    monto_de_pago: number;
    monto_transferir: number | null;
    referencia: string | null;
    transferido_en: Date | null;
    saldo_id: string | null;
  }>(
    `select id, causa, estado, monto_de_pago::float8 as monto_de_pago, monto_transferir::float8 as monto_transferir,
            referencia, transferido_en, saldo_id
       from public.compensaciones where pedido_id = $1 order by creado_en`,
    [pedidoId],
  );
  expect(filas, "una sola compensación").toHaveLength(1);
  return filas[0];
}

test.describe("E2E · simulación de punta a punta con la tienda encendida (B7 T3)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");
  // Los códigos salen por correo de verdad: sin `RESEND_API_KEY=` (vacía) en la orden el servidor de
  // prueba tomaría la clave del .env.local. Así van al Mailpit de la pila y nunca salen.
  test.skip(
    process.env.RESEND_API_KEY !== "",
    "Pon RESEND_API_KEY= (vacía) en la orden: así los correos van al Mailpit de la pila y nunca salen de verdad.",
  );

  test.beforeAll(async () => {
    await asegurarConfig();
    await encenderTienda();
  });
  test.afterAll(async () => {
    await cerrarBandeja();
    await apagarTienda();
    // Lo que subió el navegador: limpiarTodo borra las filas, no los archivos.
    const subidos = await consultaPg<{ archivo_url: string }>(
      `select c.archivo_url from public.comprobantes c
         join public.pagos g on g.id = c.pago_id join public.pedidos p on p.id = g.pedido_id
        where p.email like $1 and c.archivo_url is not null`,
      [`${MARCA}-%`],
    );
    await borrarSubidasDePrueba(subidos.map((s) => s.archivo_url));
    await limpiarTodo();
    await admin().from("cupones").delete().ilike("codigo", `${MARCA}-%`);
    for (const c of correos) await borrarCorreosPara(c);
  });

  test("1 · transferencia de contado: compra, comprobante, envío, devolución y reembolso, y la base cuadra", async ({
    browser,
  }) => {
    test.setTimeout(480_000);
    // El reloj de la base puede ir atrás del de la Mac: el corte de I8 e I9 va con holgura.
    const desde = new Date(Date.now() - 5 * 60_000);
    const PRECIO = 640;
    const v = await crearVariante({ precio: PRECIO, stock: 3 });
    const email = correo("contado");
    const telefono = telefonoPrueba();
    const [{ descuentaEnvio }] = await consultaPg<{ descuentaEnvio: boolean }>(
      `select coalesce((select (valor ->> 'revocacion_descuenta_envio')::boolean
                          from public.configuracion where clave = 'banderas_legales'), false) as "descuentaEnvio"`,
    );
    // L1 (T&C 8.4): al devolver todo se regresa el 100 % de lo pagado, envío de ida incluido, salvo
    // la bandera del abogado.
    const devuelto = PRECIO + (descuentaEnvio ? 0 : ENVIO);
    const clienta = await abrirClienta(browser);
    const duena = await abrirDuena(browser);
    const c = clienta.page;
    const d = duena.page;
    const principal = c.getByRole("main");
    const verMiPedido = async (numero: string) => ir(c, `/pedido/${encodeURIComponent(numero)}`);

    try {
      let p = await test.step("1. Compra por pantalla: casillas, WhatsApp y transferencia", async () => {
        await llenarCarrito(c, [{ varianteId: v.varianteId, precio: PRECIO }]);
        await (await llenarCheckout(c, { email, telefono })).click();
        const pedido = await pedidoEnBase(await numeroAlConfirmar(c));
        expect(pedido).toMatchObject({
          email,
          telefono,
          estado: "pendiente_pago",
          subtotal: PRECIO,
          envio: ENVIO,
          descuento: 0,
          total: PRECIO + ENVIO,
        });
        expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 3, stock_reservado: 1 });
        return pedido;
      });

      await test.step("2. Sube su comprobante en «Mi pedido»", async () => {
        await expect(principal.getByRole("heading", { name: "Completa tu transferencia" })).toBeVisible();
        await c
          .locator('input[type="file"][aria-label="Subir comprobante"]')
          .setInputFiles({ name: "comprobante.png", mimeType: "image/png", buffer: PNG_1X1 });
        await expect(c.getByRole("status").filter({ hasText: "¡Comprobante recibido!" })).toBeVisible({
          timeout: 30_000,
        });
        expect(await estadoDe(p.id)).toBe("por_validar");
      });

      await test.step("3. La dueña lo aprueba en Comprobantes y la clienta ve su pago verificado", async () => {
        await ir(d, `/panel/validacion-pagos?pedido=${p.id}`);
        await aprobarEnTarjeta(tarjetaDe(d, p.numero));
        expect(await estadoDe(p.id)).toBe("pagado");
        const [pago] = await consultaPg<{ estado: string; recibido: number }>(
          "select estado, monto_recibido::float8 as recibido from public.pagos where id = $1",
          [p.pagoId],
        );
        expect(pago).toEqual({ estado: "aprobado", recibido: p.total });
        expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 2, stock_reservado: 0 });

        await verMiPedido(p.numero);
        await expect(principal.locator('[aria-current="step"]')).toContainText("Pago verificado");
        await expect(principal).toContainText("Verificamos tu pago. Pronto preparamos tu pedido.");
      });

      const GUIA = `${MARCA}-GUIA`;
      await test.step("4. La dueña pone la guía en Envíos y pulsa «→ En reparto» y «→ Entregado»", async () => {
        const tarjeta = d.getByRole("article").filter({
          has: d.getByRole("link", { name: `Pedido #${p.numero}`, exact: true }),
        });
        await ir(d, "/panel/envios?estado=pagado");
        // Se repite entero en cada intento: escrita antes de hidratar, React borraría la guía.
        await expect(async () => {
          if ((await estadoDe(p.id)) !== "enviado") {
            await tarjeta.getByRole("button", { name: /Estafeta/ }).click({ timeout: 2_000 });
            await tarjeta.getByPlaceholder("Número de guía de la paquetería…").fill(GUIA, { timeout: 2_000 });
            await tarjeta.getByRole("button", { name: "✓ Marcar como enviado" }).click({ timeout: 2_000 });
          }
          expect(await estadoDe(p.id)).toBe("enviado");
        }).toPass({ timeout: 30_000 });

        await ir(d, "/panel/envios?estado=enviado");
        await pulsarHasta(tarjeta.getByRole("button", { name: "→ En reparto" }), async () => (await estadoDe(p.id)) === "en_reparto");
        await ir(d, "/panel/envios?estado=en_reparto");
        await pulsarHasta(tarjeta.getByRole("button", { name: "→ Entregado" }), async () => (await estadoDe(p.id)) === "entregado");

        const [envio] = await consultaPg<{ paqueteria: string; guia: string; hasta: Date | null }>(
          `select paqueteria::text as paqueteria, guia_tracking as guia, public._devolver_hasta(entregado_en) as hasta
             from public.pedidos where id = $1`,
          [p.id],
        );
        expect(envio).toMatchObject({ paqueteria: "estafeta", guia: GUIA });
        expect(envio.hasta, "entregado_en quedó puesto").not.toBeNull();
        await verMiPedido(p.numero);
        await expect(principal.locator('[aria-current="step"]')).toContainText("Entregado");
        await expect(principal).toContainText(`Puedes devolverlo hasta el ${fechaHoraCentro(envio.hasta!.toISOString())}`);
      });

      await test.step("5. La clienta pulsa «Quiero devolverlo» con el código de su correo", async () => {
        await expect(async () => {
          if (!(await principal.getByLabel("Código de 6 dígitos").isVisible())) {
            await principal.getByRole("button", { name: "Quiero devolverlo" }).click({ timeout: 2_000 });
          }
          await expect(principal.getByLabel("Código de 6 dígitos")).toBeVisible({ timeout: 2_000 });
        }).toPass({ timeout: 30_000 });
        const codigo = await codigoDelCorreo(email, `Tu código para cancelar o devolver tu compra ${p.numero}`);
        await principal.getByLabel("Código de 6 dígitos").fill(codigo);
        await principal.getByRole("button", { name: "Confirmar la devolución" }).click();
        await expect(principal).toContainText(/(Registramos|Recibimos) tu solicitud de devolución/, { timeout: 15_000 });
        const [dev] = await consultaPg<{ tipo: string; estado: string }>(
          "select tipo::text as tipo, estado from public.devoluciones where pedido_id = $1",
          [p.id],
        );
        expect(dev).toEqual({ tipo: "revocacion", estado: "solicitada" });
      });

      await test.step("6. La dueña registra que la mandó y la recibe: el pedido se cancela y nace su reembolso", async () => {
        await ir(d, `/panel/reembolsos?pestana=devoluciones&pedido=${p.id}`);
        const tarjeta = d.getByRole("article", { name: `Pedido #${p.numero}` });
        await expect(tarjeta).toContainText("Solicitada");
        const enviada = async () =>
          (
            await consultaPg<{ n: number }>(
              "select count(*)::int as n from public.devoluciones where pedido_id = $1 and enviado_en is not null",
              [p.id],
            )
          )[0].n === 1;
        // B7-ter T1 (D-a): «la mandó el…» no puede ser de antes de la compra, que fue hace un momento
        // (paso 1); el minuto en curso del reloj de la BD nunca es futuro ni anterior a la compra.
        const [{ ahora }] = await consultaPg<{ ahora: Date }>("select date_trunc('minute', now()) as ahora");
        await expect(async () => {
          if (!(await enviada())) {
            const guia = tarjeta.getByLabel("Guía de regreso (opcional)");
            if (!(await guia.isVisible())) await tarjeta.getByText("Registrar que la mandó", { exact: true }).click({ timeout: 2_000 });
            await guia.fill(`${MARCA}-REGRESO`, { timeout: 2_000 });
            await tarjeta.getByLabel("Fecha y hora en que la entregó a la paquetería").fill(horaLocalDe(ahora));
            await tarjeta.getByRole("button", { name: "Guardar envío" }).click({ timeout: 2_000 });
          }
          expect(await enviada()).toBe(true);
        }).toPass({ timeout: 30_000 });

        await ir(d, `/panel/reembolsos?pestana=devoluciones&pedido=${p.id}`);
        await expect(async () => {
          const nota = tarjeta.getByLabel("Nota de la recepción");
          if (!(await nota.isVisible())) await tarjeta.getByText("Devolución recibida", { exact: true }).click({ timeout: 2_000 });
          await nota.fill("Llegó completa y en su caja", { timeout: 2_000 });
        }).toPass({ timeout: 30_000 });
        await tarjeta.getByRole("button", { name: "Marcar recibida" }).click();
        // La confirmación del panel la acepta aceptarConfirmaciones; la tarjeta sale de la lista.
        await expect(tarjeta).toHaveCount(0, { timeout: 20_000 });

        const [ped] = await consultaPg<{ estado: string; origen: string }>(
          "select estado::text as estado, cancelado_origen as origen from public.pedidos where id = $1",
          [p.id],
        );
        expect(ped).toEqual({ estado: "cancelado", origen: "clienta" });
        expect(await compensacionDe(p.id)).toMatchObject({
          causa: "revocacion",
          estado: "esperando_eleccion",
          monto_de_pago: devuelto,
        });
        expect(await inventarioDe(v.varianteId), "las piezas volvieron al inventario").toEqual({
          stock_actual: 3,
          stock_reservado: 0,
        });
      });

      await test.step("7. La clienta elige el reembolso con su CLABE y el código del correo", async () => {
        await verMiPedido(p.numero);
        await expect(principal).toContainText(`Tienes ${mxn(devuelto)} a tu favor por tu cancelación`);
        await principal.getByRole("radio", { name: "Reembolso a mi cuenta bancaria" }).check();
        await principal.getByLabel("CLABE (18 dígitos)").fill(CLABE_PRUEBA);
        await principal.getByLabel("Titular de la cuenta").fill("Clienta de la simulación");
        await principal.getByLabel("Banco", { exact: true }).fill("BBVA");
        const consiento = principal.getByLabel(/Doy mi consentimiento expreso/);
        if ((await consiento.count()) > 0) await consiento.check();
        await principal.getByRole("button", { name: "Continuar" }).click();
        await expect(principal.getByLabel("Código de 6 dígitos")).toBeVisible();
        const codigo = await codigoDelCorreo(email, `Tu código para confirmar tu elección del pedido ${p.numero}`);
        await principal.getByLabel("Código de 6 dígitos").fill(codigo);
        await principal.getByRole("button", { name: "Confirmar", exact: true }).click();
        await expect.poll(async () => (await compensacionDe(p.id)).estado, { timeout: 15_000 }).toBe("por_transferir");
        expect((await compensacionDe(p.id)).monto_transferir).toBe(devuelto);
      });

      await test.step("8. La dueña lo marca transferido con su referencia y la clienta lo ve", async () => {
        await ir(d, `/panel/reembolsos?pestana=por-transferir&pedido=${p.id}`);
        const tarjeta = d.getByRole("article", { name: `Pedido #${p.numero}` });
        await expect(tarjeta).toContainText("terminada en 7899");
        await tarjeta.getByLabel("Clave de rastreo o referencia").fill("SIMB7T3REF");
        await tarjeta.getByRole("button", { name: "Marcar transferido" }).click();
        await expect(tarjeta).toHaveCount(0, { timeout: 20_000 });
        const comp = await compensacionDe(p.id);
        expect(comp).toMatchObject({ estado: "transferido", referencia: "SIMB7T3REF", monto_transferir: devuelto });

        await verMiPedido(p.numero);
        await expect(principal).toContainText(`Te devolvimos ${mxn(devuelto)} el ${dia(comp.transferido_en!)}.`);
      });

      await test.step("9. En la base: los totales cuadran, el inventario volvió y los avisos se encolaron en orden", async () => {
        p = await pedidoEnBase(p.numero);
        expect(p).toMatchObject({ estado: "cancelado", subtotal: PRECIO, envio: ENVIO, total: PRECIO + ENVIO });
        const violaciones = (await violacionesInvariantes(desde)).filter(
          (x) => x.clave === p.numero || x.clave === v.varianteId,
        );
        expect(violaciones, "I1–I9 de este pedido").toEqual([]);
        const bolsa = await bolsaCuadra(p.id);
        expect(bolsa.ok, "I7: la bolsa del pedido").toBe(true);
        expect(bolsa.transferido).toBe(devuelto);
        expect(await reservasCuadran([v.varianteId])).toEqual([]);
        expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 3, stock_reservado: 0 });

        const avisos = await consultaPg<{ tipo: string; vivo: boolean }>(
          `select tipo, descartado_en is null as vivo from public.avisos
            where pedido_id = $1 and para = 'clienta' order by id`,
          [p.id],
        );
        const HITOS = [
          "pedido_recibido",
          "comprobante_recibido",
          "pago_verificado",
          "enviado",
          "entregado",
          "devolucion_solicitada",
          "devolucion_recibida",
          "reembolso_registrado",
          "reembolso_transferido",
        ];
        const hitos = avisos.filter((a) => HITOS.includes(a.tipo));
        expect(hitos.map((a) => a.tipo), "recibido, aprobado, enviado, entregado, devolución y reembolso").toEqual(HITOS);
        expect(hitos.every((a) => a.vivo), "con la tienda encendida nacen vivos").toBe(true);
      });
    } finally {
      await clienta.contexto.close();
      await duena.contexto.close();
    }
  });

  test("2 · invitada con saldo: la tienda cancela, crea su cuenta (M10) y pasa el saldo con su enlace y código", async ({
    browser,
  }) => {
    test.setTimeout(420_000);
    const PRECIO = 520;
    const v = await crearVariante({ precio: PRECIO, stock: 2 });
    const email = correo("invitada");
    const invitada = await abrirClienta(browser);
    const duena = await abrirDuena(browser);
    const c = invitada.page;
    const d = duena.page;
    const principal = c.getByRole("main");

    try {
      const p = await test.step("1. Compra sin cuenta, sube su comprobante y la dueña lo aprueba", async () => {
        await llenarCarrito(c, [{ varianteId: v.varianteId, precio: PRECIO }]);
        await (await llenarCheckout(c, { email })).click();
        const pedido = await pedidoEnBase(await numeroAlConfirmar(c));
        expect(pedido).toMatchObject({ email, clienteId: null, total: PRECIO + ENVIO });
        await c
          .locator('input[type="file"][aria-label="Subir comprobante"]')
          .setInputFiles({ name: "comprobante.png", mimeType: "image/png", buffer: PNG_1X1 });
        await expect(c.getByRole("status").filter({ hasText: "¡Comprobante recibido!" })).toBeVisible({
          timeout: 30_000,
        });
        await ir(d, `/panel/validacion-pagos?pedido=${pedido.id}`);
        await aprobarEnTarjeta(tarjetaDe(d, pedido.numero));
        expect(await estadoDe(pedido.id)).toBe("pagado");
        return pedido;
      });

      const enlace = await test.step("2. La tienda cancela por error de inventario; ella eligió saldo a favor por WhatsApp", async () => {
        await borrarCorreosPara(email);
        await abrirBandejaDe(p.id);
        try {
          await ir(d, `/panel/pedidos/${p.id}`);
          const zona = d.getByRole("region", { name: "Cancelar pedido" });
          await expect(async () => {
            if (!(await zona.getByLabel("Causa de la cancelación").isVisible())) {
              await zona.getByRole("button", { name: "✕ Cancelar pedido" }).click({ timeout: 2_000 });
            }
            await expect(zona.getByLabel("Causa de la cancelación")).toBeVisible({ timeout: 2_000 });
          }).toPass({ timeout: 30_000 });
          await zona.getByLabel("Causa de la cancelación").selectOption("error_inventario");
          await zona.getByLabel("Qué pasa con su dinero").selectOption("credito");
          await zona.getByLabel("¿Por dónde lo eligió?").selectOption("whatsapp");
          await zona.getByLabel("El teléfono del mensaje coincide con el del pedido").check();
          await zona.getByLabel("Qué te dijo (copia su mensaje)").fill("Prefiero saldo a favor para otra compra");
          await zona.getByRole("button", { name: "✕ Confirmar cancelación" }).click();
          // aceptarConfirmaciones acepta «¿Cancelar este pedido?» en cuanto la aserción lo encuentra.
          await expect(zona.getByRole("button", { name: "✕ Confirmar cancelación" })).toHaveCount(0, { timeout: 20_000 });
          await expect.poll(() => estadoDe(p.id)).toBe("cancelado");

          const comp = await compensacionDe(p.id);
          expect(comp).toMatchObject({
            causa: "cancelacion_con_pago",
            estado: "credito_pendiente_cuenta",
            monto_de_pago: p.total,
          });
          expect(await inventarioDe(v.varianteId), "se repone lo que no se envió").toEqual({
            stock_actual: 2,
            stock_reservado: 0,
          });
          // Sin cuenta no le llega otro correo (la premisa descarta su compensacion_ofrecida, 0047 §6):
          // el de la cancelación le dice cómo reclamar el saldo, cómo pedir la bonificación (error de
          // inventario: T&C 9.4, Política 3.3) y trae su enlace.
          const texto = await esperarCorreo(email, `Cancelamos tu pedido ${p.numero}`);
          expect(texto).toContain(
            `Te devolvemos como saldo a favor ${mxn(p.total)} de lo que pagaste. Para usarlo, crea una cuenta o inicia sesión con el correo de este pedido y reclámalo en «Mi pedido».`,
          );
          expect(texto).toContain("Además puedes pedir una bonificación de al menos el 20 %");
          expect(texto, "no promete un correo que no sale").not.toContain("te escribimos aparte");
          const ruta = texto.match(/Ver mi pedido: https?:\/\/[^/\s]+(\/p\/\S+)/)?.[1];
          expect(ruta, "el correo trae su enlace a «Mi pedido»").toBeTruthy();
          return ruta!;
        } finally {
          await cerrarBandeja();
        }
      });

      await test.step("3. Con su enlace, sin cuenta: «Mi pedido» le dice cómo usar su saldo", async () => {
        await ir(c, enlace);
        await expect(c).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
        await expect(principal.getByRole("heading", { name: `Tienes ${mxn(p.total)} de saldo a favor` })).toBeVisible();
        await expect(principal).toContainText(
          "Para usarlo, crea una cuenta o inicia sesión con el correo de este pedido y vuelve a abrir este enlace.",
        );
        await principal.getByRole("link", { name: "Crear mi cuenta" }).click();
        await expect(c).toHaveURL(/\/registro$/);
      });

      await test.step("4. Crea su cuenta con el mismo correo: «Mis pedidos» no muestra ese pedido (M10)", async () => {
        await c.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
        await c.getByRole("textbox", { name: "Nombre" }).fill("Invitada de la simulación");
        await c.getByRole("textbox", { name: "Correo" }).fill(email);
        await c.getByRole("textbox", { name: "Contraseña" }).fill(CONTRASENA);
        await c.getByRole("checkbox", { name: /He leído y acepto el Aviso de Privacidad/ }).check();
        await c.getByRole("button", { name: "Crear cuenta" }).click();
        await c.waitForURL(/\/cuenta$/, { timeout: 20_000 });
        await expect(c.getByRole("heading", { name: "Mis pedidos" })).toBeVisible();
        await expect(c.getByRole("heading", { name: "Aún no tienes pedidos" })).toBeVisible();
        await expect(c.getByText(`Pedido #${p.numero}`)).toHaveCount(0);
        // T&C 11.4: el pedido de invitada no se liga a la cuenta nueva.
        expect((await pedidoEnBase(p.numero)).clienteId).toBeNull();
      });

      await test.step("5. Con su enlace pulsa «Pasar el saldo a favor a mi cuenta» con el código", async () => {
        await ir(c, enlace);
        await expect(c).toHaveURL(new RegExp(`/pedido/${p.numero}$`));
        await expect(async () => {
          if (!(await principal.getByLabel("Código de 6 dígitos").isVisible())) {
            await principal.getByRole("button", { name: "Pasar el saldo a favor a mi cuenta" }).click({ timeout: 2_000 });
          }
          await expect(principal.getByLabel("Código de 6 dígitos")).toBeVisible({ timeout: 2_000 });
        }).toPass({ timeout: 30_000 });
        const codigo = await codigoDelCorreo(email, `Tu código para confirmar tu elección del pedido ${p.numero}`);
        await principal.getByLabel("Código de 6 dígitos").fill(codigo);
        await principal.getByRole("button", { name: "Confirmar", exact: true }).click();
        // Revisión de B7 T8: confirmar recarga «Mi pedido»; la confirmación la pinta la base.
        await expect(principal.getByText(`Pasamos ${mxn(p.total)} a tu saldo a favor.`)).toBeVisible({ timeout: 15_000 });

        const comp = await compensacionDe(p.id);
        expect(comp.estado).toBe("credito_emitido");
        const [s] = await consultaPg<{ monto: number; suyo: boolean }>(
          `select s.monto::float8 as monto,
                  s.cliente_id = (select cl.id from public.clientes cl join auth.users u on u.id = cl.auth_user_id
                                   where lower(u.email) = lower($2)) as suyo
             from public.saldos_a_favor s where s.id = $1`,
          [comp.saldo_id, email],
        );
        expect(s).toEqual({ monto: p.total, suyo: true });
      });

      await test.step("6. Desde /cuenta llega a «Mis preventas y saldo», que muestra su saldo a favor", async () => {
        const [{ vence }] = await consultaPg<{ vence: string }>(
          "select s.expira_en::text as vence from public.saldos_a_favor s join public.compensaciones c on c.saldo_id = s.id where c.pedido_id = $1",
          [p.id],
        );
        // /cuenta no pinta el saldo: lo enlaza su menú lateral.
        await ir(c, "/cuenta");
        await c.getByRole("link", { name: "Mis preventas y saldo" }).click();
        await expect(c).toHaveURL(/\/cuenta\/preventas$/, { timeout: 20_000 });
        await expect(principal).toContainText("Saldo a favor disponible");
        await expect(principal).toContainText(`${mxn(p.total)} · Vence el ${fechaDia(vence)}`);
      });
    } finally {
      await invitada.contexto.close();
      await duena.contexto.close();
    }
  });

  test("3 · puntos: canjea con el botón de /cuenta/puntos y usa ese saldo en el checkout", async ({ browser }) => {
    test.setTimeout(240_000);
    const PRECIO = 450;
    const cuenta = await crearUsuario();
    correos.push(cuenta.email);
    // Puntos sembrados: 60 (alcanza el canje de $50 y no el de $100).
    await consultaPg(
      "insert into public.movimientos_puntos (cliente_id, delta, motivo) values ($1, 60, 'Puntos sembrados (simulación B7 T3)')",
      [cuenta.clienteId],
    );
    await consultaPg(
      `insert into public.cuenta_puntos (cliente_id, puntos) values ($1, 60)
       on conflict (cliente_id) do update set puntos = excluded.puntos`,
      [cuenta.clienteId],
    );
    const v = await crearVariante({ precio: PRECIO, stock: 3 });
    const clienta = await abrirClienta(browser);
    const c = clienta.page;
    try {
      await test.step("1. Canjea 50 puntos con el botón «Canjear»", async () => {
        await entrarPorPantalla(c, cuenta.email, cuenta.password);
        await ir(c, "/cuenta/puntos");
        await expect(c.getByText("60 puntos", { exact: true })).toBeVisible();
        const saldo = async () =>
          (
            await consultaPg<{ n: number }>(
              "select count(*)::int as n from public.saldos_a_favor where cliente_id = $1",
              [cuenta.clienteId],
            )
          )[0].n;
        await pulsarHasta(c.getByRole("button", { name: "Canjear", exact: true }), async () => (await saldo()) === 1);
        await expect(c.getByRole("status").filter({ hasText: "¡Listo!" })).toHaveText(
          "¡Listo! Generamos $50.00 de saldo a favor. Te quedan 10 puntos.",
        );
        const [puntos] = await consultaPg<{ puntos: number }>(
          "select puntos from public.cuenta_puntos where cliente_id = $1",
          [cuenta.clienteId],
        );
        expect(puntos.puntos).toBe(10);
        const [s] = await consultaPg<{ monto: number; estado: string }>(
          "select monto::float8 as monto, estado from public.saldos_a_favor where cliente_id = $1",
          [cuenta.clienteId],
        );
        expect(s).toEqual({ monto: 50, estado: "disponible" });
      });

      await test.step("2. En el checkout usa ese saldo: se descuenta de lo que paga hoy", async () => {
        await llenarCarrito(c, [{ varianteId: v.varianteId, precio: PRECIO }]);
        const boton = await llenarCheckout(c, { email: cuenta.email });
        const casilla = c.getByRole("checkbox", { name: /Usar mi saldo a favor/ });
        await expect(c.getByText(/Usar mi saldo a favor/)).toContainText("$50.00");
        await casilla.check();
        await expect(c.getByText("Saldo a favor aplicado")).toBeVisible();
        await expect(c.getByText("−$50.00")).toBeVisible();
        await boton.click();
        const p = await pedidoEnBase(await numeroAlConfirmar(c));
        expect(p).toMatchObject({ clienteId: cuenta.clienteId, subtotal: PRECIO, envio: ENVIO, total: PRECIO + ENVIO });
        const [pago] = await consultaPg<{ monto: number; estado: string }>(
          "select monto::float8 as monto, estado from public.pagos where id = $1",
          [p.pagoId],
        );
        expect(pago).toEqual({ monto: PRECIO + ENVIO - 50, estado: "pendiente" });
        const [s] = await consultaPg<{ estado: string }>(
          "select estado from public.saldos_a_favor where cliente_id = $1",
          [cuenta.clienteId],
        );
        expect(s.estado).toBe("usado");
      });
    } finally {
      await clienta.contexto.close();
    }
  });

  test("4 · doble clic en «Confirmar pedido», rápido y con la red lenta: un pedido y una redirección", async ({
    browser,
  }) => {
    test.setTimeout(240_000);
    const v = await crearVariante({ precio: 380, stock: 6 });
    for (const lenta of [false, true]) {
      await test.step(lenta ? "Con la red lenta (la acción tarda 2 s)" : "Doble clic rápido", async () => {
        const email = correo(lenta ? "lenta" : "dobleclic");
        const clienta = await abrirClienta(browser);
        const c = clienta.page;
        try {
          await llenarCarrito(c, [{ varianteId: v.varianteId, precio: 380 }]);
          const boton = await llenarCheckout(c, { email });
          // Lo que sale del navegador: la acción que crea el pedido lleva su correo.
          let envios = 0;
          let redirecciones = 0;
          c.on("request", (r) => {
            if (r.method() === "POST" && r.headers()["next-action"] && (r.postData() ?? "").includes(email)) envios++;
            if (r.isNavigationRequest() && r.frame() === c.mainFrame() && /\/pedido\/SK-/.test(r.url())) redirecciones++;
          });
          if (lenta) {
            await c.route("**/checkout", async (ruta) => {
              if (ruta.request().method() === "POST") await new Promise((listo) => setTimeout(listo, 2_000));
              await ruta.continue();
            });
            await boton.click();
            const procesando = c.getByRole("button", { name: "Procesando…" });
            await expect(procesando).toBeDisabled();
            // Mientras espera: otro clic y dos envíos del formulario (Enter, lector de pantalla), que
            // no pasan por el botón deshabilitado: los detiene `yaEnviado` (formulario-checkout.tsx).
            await procesando.click({ force: true });
            await c.locator("form").filter({ has: procesando }).evaluate((f) => {
              (f as HTMLFormElement).requestSubmit();
              (f as HTMLFormElement).requestSubmit();
            });
          } else {
            await boton.dblclick();
          }
          const numero = await numeroAlConfirmar(c);
          await c.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
          expect(envios, "una sola llamada que crea el pedido").toBe(1);
          expect(redirecciones, "una sola redirección a «Mi pedido»").toBe(1);
          const pedidos = await consultaPg<{ numero: string }>("select numero from public.pedidos where email = $1", [
            email,
          ]);
          expect(pedidos.map((x) => x.numero)).toEqual([numero]);
        } finally {
          await clienta.contexto.close();
        }
      });
    }
    // Dos pedidos de una pieza: la otra reserva no existe.
    expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 6, stock_reservado: 2 });
  });

  test("5 · cupón de un solo uso: el pedido que lo usó vence, el cupón vuelve y otra clienta lo usa", async ({
    browser,
  }) => {
    test.setTimeout(240_000);
    const PRECIO = 700;
    const v = await crearVariante({ precio: PRECIO, stock: 4 });
    const codigo = `${MARCA}-UNAVEZ`.toUpperCase();
    const { data: cupon, error } = await admin()
      .from("cupones")
      .insert({ codigo, tipo: "monto", valor: 100, activo: true, minimo_compra: 0, usos_maximos: 1 })
      .select("id")
      .single();
    expect(error).toBeNull();
    const usos = async () =>
      (await consultaPg<{ usos: number }>("select usos_actuales as usos from public.cupones where id = $1", [cupon!.id]))[0]
        .usos;
    const primera = await abrirClienta(browser);
    const otra = await abrirClienta(browser);
    try {
      const p = await test.step("1. Una clienta compra con el cupón y no paga", async () => {
        const c = primera.page;
        await llenarCarrito(c, [{ varianteId: v.varianteId, precio: PRECIO }]);
        await aplicarCupon(c, codigo);
        await expect(c.getByText(`Cupón ${codigo} aplicado`)).toBeVisible();
        await (await llenarCheckout(c, { email: correo("cupon1") })).click();
        const pedido = await pedidoEnBase(await numeroAlConfirmar(c));
        expect(pedido).toMatchObject({ descuento: 100, cuponId: cupon!.id, total: PRECIO - 100 + ENVIO });
        expect(await usos()).toBe(1);
        return pedido;
      });

      await test.step("2. Mientras tanto, a otra clienta el cupón ya no le aplica", async () => {
        await llenarCarrito(otra.page, [{ varianteId: v.varianteId, precio: PRECIO }]);
        await aplicarCupon(otra.page, codigo);
        await expect(otra.page.getByText("El cupón llegó a su límite de usos.")).toBeVisible();
      });

      await test.step("3. Vence el plazo para pagar: el pedido se cancela y el cupón recupera su uso", async () => {
        await vencerPago(p.pagoId, 1);
        await vencerHastaCancelar(p.id);
        const [ped] = await consultaPg<{ estado: string; origen: string }>(
          "select estado::text as estado, cancelado_origen as origen from public.pedidos where id = $1",
          [p.id],
        );
        expect(ped).toEqual({ estado: "cancelado", origen: "plazo" });
        expect(await usos()).toBe(0);
        expect(await inventarioDe(v.varianteId)).toEqual({ stock_actual: 4, stock_reservado: 0 });
      });

      await test.step("4. La otra clienta lo aplica y compra con él", async () => {
        const c = otra.page;
        await ir(c, "/checkout");
        await aplicarCupon(c, codigo);
        await expect(c.getByText(`Cupón ${codigo} aplicado`)).toBeVisible();
        await (await llenarCheckout(c, { email: correo("cupon2") })).click();
        const pedido = await pedidoEnBase(await numeroAlConfirmar(c));
        expect(pedido).toMatchObject({ descuento: 100, cuponId: cupon!.id, total: PRECIO - 100 + ENVIO });
        expect(await usos()).toBe(1);
      });
    } finally {
      await primera.contexto.close();
      await otra.contexto.close();
    }
  });
});
