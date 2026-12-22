/**
 * B5 T10 · el ciclo completo de una preventa por pantalla, con la tienda encendida
 * (inv:preventas/PV-03/9, PV-08/3, PV-08/5 y PV-08/8):
 *  1. la clienta aparta en el checkout con las tres casillas y «Confirmar pedido»;
 *  2. sube el comprobante del anticipo en «Mi pedido» (su enlace /p/<código>);
 *  3. la dueña lo aprueba en «Validación de pagos»: preventa_anticipo y «Mi pedido»
 *     en el paso «Apartado» (PV-03/9);
 *  4. en «Preventas», «Piezas que llegaron» = 1, «Ver reparto» y «Confirmar llegada»;
 *  5. en «Esperando pago», «Ya le avisé»: corre el plazo del saldo;
 *  6. «Mi pedido» dice «¡Llegó! Liquida $X»; sube el comprobante del saldo: por_validar (PV-08/3);
 *  7. la dueña lo aprueba: pagado y la pieza sale del inventario (PV-08/5);
 *  8. en el pedido, «→ En preparación», FedEx (en el checkout eligió Estafeta), guía y
 *     «Marcar como enviado» (PV-08/8);
 *  9. los avisos apartado, preventa_llego, preventa_liquidada y enviado quedaron vivos.
 * La clienta es una invitada: su contexto va SIN sesión (`nuevoContexto`), porque un
 * `browser.newContext` a secas hereda el `storageState` del `test.use` (la administradora).
 * La bandeja de avisos queda en pausa (encenderTienda): ningún paso depende de un correo.
 *   PRUEBA_ENCENDIDO=1 CRON_SECRET=<desechable> RESEND_API_KEY= \
 *     npx playwright test -c playwright.fase7a.config.ts --project=encendido --workers 1 \
 *     tests/preventa-ciclo.encendido.spec.ts
 */
import "./helpers/setup-ws";
import type { Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { ipDePrueba, nuevoContexto } from "./helpers/acceso";
import { aceptarConfirmaciones } from "./helpers/confirmacion";
import { apagarTienda, encenderTienda } from "./helpers/encendido";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { crearPreventaProducto, renglonDe } from "./helpers/fila";
import { aprobarEnTarjeta, ESTADO_SESION, HAY_SESION_ADMIN, PNG_1X1, tarjetaDe } from "./helpers/panel-cobro";
import { borrarSubidasDePrueba, consultaPg, tokenDe } from "./helpers/pedido-confiable";
import { asegurarConfig, inventarioDe, limpiarTodo } from "./helpers/siembra";

test.describe.configure({ mode: "serial" });
// El panel con la sesión de la administradora compartida (sin enrolar factores, R14);
// la clienta va en un contexto aparte, sin sesión (`nuevoContexto`).
test.use({ storageState: ESTADO_SESION });

const CLAVE_CARRITO = "saskesita_carrito_v1";
const PRECIO = 1000;
const ANTICIPO_PCT = 50;
/** Lo que falta tras el anticipo, calculado aparte: no se lee de la BD que se está probando. */
const SALDO = (PRECIO * (100 - ANTICIPO_PCT)) / 100;
/** Los avisos que deja cada paso del ciclo; con la bandeja en pausa quedan vivos, sin salir. */
const AVISOS_DEL_CICLO = ["apartado", "preventa_llego", "preventa_liquidada", "enviado"];

/** Pesos como los pinta la tienda web (`pesos` de src/lib/formato). */
const mxn = (n: number) =>
  `$${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`;

const pedidoDe = async (id: string) =>
  (
    await consultaPg<{ estado: string; paqueteria: string | null; guia_tracking: string | null }>(
      "select estado::text as estado, paqueteria::text as paqueteria, guia_tracking from public.pedidos where id = $1",
      [id],
    )
  )[0];

const saldoDe = async (pedidoId: string) =>
  (
    await consultaPg<{ id: string; monto: string; estado: string; vence_en: Date | null }>(
      "select id, monto, estado::text as estado, vence_en from public.pagos where pedido_id = $1 and concepto = 'saldo'",
      [pedidoId],
    )
  )[0] ?? null;

/** Llena el checkout como `alCheckout` de checkout-legal.encendido.spec.ts, con la preventa en el carrito. */
async function alCheckout(clienta: Page, articulo: Record<string, unknown>, email: string) {
  await clienta.addInitScript(
    ([clave, a]) => window.localStorage.setItem(clave as string, JSON.stringify(a)),
    [CLAVE_CARRITO, [articulo]] as const,
  );
  await clienta.goto("/checkout");
  await clienta.getByPlaceholder("Tu nombre completo").fill("QA Preventa");
  await clienta.getByPlaceholder("correo@ejemplo.com").fill(email);
  await clienta.getByPlaceholder("Calle, número, colonia").fill("Calle de Prueba 1");
  await clienta.getByPlaceholder("Acapulco").fill("Acapulco");
  await clienta.getByPlaceholder("Guerrero").fill("Guerrero");
  await clienta.getByPlaceholder("39300").fill("39300");
  await clienta.getByRole("radio", { name: /Estafeta/ }).check({ force: true });
  await clienta.getByRole("radio", { name: /Transferencia manual/ }).check({ force: true });
}

/** Sube un comprobante desde «Mi pedido» y espera a que la tienda web lo reciba. */
async function subir(clienta: Page, nombre: string) {
  await clienta
    .locator('input[type="file"][aria-label="Subir comprobante"]')
    .setInputFiles({ name: nombre, mimeType: "image/png", buffer: PNG_1X1 });
  await expect(clienta.getByRole("status").filter({ hasText: "¡Comprobante recibido!" })).toBeVisible({
    timeout: 30_000,
  });
}

test.describe("E2E · ciclo completo de una preventa (B5 T10)", () => {
  test.skip(
    process.env.PRUEBA_ENCENDIDO !== "1" || !credencialesPresentes() || !process.env.CRON_SECRET,
    "Solo con PRUEBA_ENCENDIDO=1, Supabase local y CRON_SECRET.",
  );
  test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

  const pedidos: string[] = [];
  test.beforeAll(async () => {
    await asegurarConfig();
    await encenderTienda();
  });
  test.afterAll(async () => {
    await apagarTienda();
    // Lo que subió el navegador: limpiarTodo borra las filas, no los archivos.
    const subidos = await consultaPg<{ archivo_url: string }>(
      `select c.archivo_url from public.comprobantes c join public.pagos g on g.id = c.pago_id
        where g.pedido_id = any($1::uuid[]) and c.archivo_url is not null`,
      [pedidos],
    );
    await borrarSubidasDePrueba(subidos.map((c) => c.archivo_url));
    await limpiarTodo();
  });

  test("apartar, aprobar, llegar, avisar, liquidar, aprobar y enviar", async ({ page, browser }) => {
    test.setTimeout(300_000);
    await page.setExtraHTTPHeaders({ "x-real-ip": ipDePrueba() });
    const contexto = await nuevoContexto(browser);
    const clienta = await contexto.newPage();
    const loQueSigue = clienta.getByRole("region", { name: "Lo que sigue" });

    const prod = await crearPreventaProducto({ precio: PRECIO });
    const [ficha] = await consultaPg<{ slug: string; nombre: string; fecha: string }>(
      "select slug, nombre, fecha_estimada_llegada::text as fecha from public.productos where id = $1",
      [prod.productoId],
    );
    const email = `${MARCA}-ciclo-preventa@saskesita.test`;
    let pedido = { id: "", numero: "" };

    await test.step("1. La clienta aparta con las tres casillas y «Confirmar pedido»", async () => {
      await alCheckout(
        clienta,
        {
          varianteId: prod.varianteId, slug: ficha.slug, nombre: ficha.nombre, categoria: "Figura", emoji: "🎎",
          varianteDesc: null, precio: PRECIO, esPreventa: true, anticipoPct: ANTICIPO_PCT, cantidad: 1, stockMax: 99,
          fechaEstimada: ficha.fecha,
        },
        email,
      );
      await clienta.getByRole("checkbox", { name: /Leí y acepto los Términos/ }).check();
      await clienta.getByRole("checkbox", { name: /Leí el Aviso de privacidad/ }).check();
      await clienta.getByRole("checkbox", { name: /Acepto las condiciones de mi preventa/ }).check();
      await clienta.getByRole("button", { name: /Confirmar pedido/ }).click();
      await clienta.waitForURL(/\/pedido\/SK-\d+/, { timeout: 30_000 });

      // El pedido, leído por su correo: de una invitada, sin cuenta ligada.
      const filas = await consultaPg<{
        id: string; numero: string; estado: string; paqueteria: string; acepto: boolean; invitada: boolean;
      }>(
        `select id, numero, estado::text as estado, paqueteria::text as paqueteria,
                acepto_terminos_en is not null and acepto_pena_preventa_en is not null as acepto,
                cliente_id is null as invitada
           from public.pedidos where email = $1`,
        [email],
      );
      expect(filas).toHaveLength(1);
      expect(filas[0]).toMatchObject({ estado: "pendiente_pago", paqueteria: "estafeta", acepto: true, invitada: true });
      pedido = { id: filas[0].id, numero: filas[0].numero };
      pedidos.push(pedido.id);
    });

    await test.step("2. Sube el comprobante del anticipo en «Mi pedido»", async () => {
      await clienta.goto(`/p/${await tokenDe(pedido.id)}`);
      await expect(clienta).toHaveURL(new RegExp(`/pedido/${pedido.numero}$`));
      await subir(clienta, "anticipo.png");
      await expect.poll(async () => (await pedidoDe(pedido.id)).estado).toBe("por_validar");
    });

    await test.step("3. La dueña aprueba el anticipo: preventa_anticipo (PV-03/9)", async () => {
      await page.goto(`/panel/validacion-pagos?pedido=${pedido.id}`);
      await aprobarEnTarjeta(tarjetaDe(page, pedido.numero));
      await expect.poll(async () => (await pedidoDe(pedido.id)).estado).toBe("preventa_anticipo");
      expect(await saldoDe(pedido.id), "el saldo no existe hasta que llega la pieza").toBeNull();
      // Y «Mi pedido» de la clienta lo dice: el paso en curso es «Apartado».
      await clienta.reload();
      await expect(clienta.locator('li[aria-current="step"]')).toContainText("Apartado");
      await expect(loQueSigue).toContainText("Tu pieza está apartada.");
    });

    await test.step("4. «Preventas»: llega 1 pieza, «Ver reparto» y «Confirmar llegada»", async () => {
      await page.goto(`/panel/preventas/${prod.productoId}`);
      await page.getByLabel("Piezas que llegaron").fill("1");
      await page.getByRole("button", { name: "Ver reparto" }).click();
      const previa = page.getByRole("region", { name: "Vista previa del reparto" });
      await expect(previa).toContainText(pedido.numero);
      await previa.getByRole("button", { name: "Confirmar llegada" }).click();
      await page.locator("dialog[data-confirmacion][open] [data-confirmar]").click();
      await expect.poll(async () => (await renglonDe(pedido.id, prod.varianteId)).llegada, { timeout: 15_000 }).toBe(true);
      // La acción termina con la recarga dura del panel (useAccionPanel, bug de Next #86055), que se lleva
      // la vista previa: hasta que llega, el goto del paso 5 se cruzaba con ella y salía cortado.
      await expect(previa).toHaveCount(0, { timeout: 15_000 });
      expect(await inventarioDe(prod.varianteId)).toEqual({ stock_actual: 1, stock_reservado: 1 });
      const saldo = await saldoDe(pedido.id);
      expect(saldo).toMatchObject({ estado: "pendiente", vence_en: null });
      expect(Number(saldo!.monto), "el saldo es el precio menos el anticipo").toBe(SALDO);
    });

    await test.step("5. «Esperando pago»: «Ya le avisé» arranca el plazo del saldo", async () => {
      const { id: saldoId } = (await saldoDe(pedido.id))!;
      await aceptarConfirmaciones(page);
      await page.goto(`/panel/validacion-pagos?pestana=esperando&pedido=${pedido.id}`);
      const tarjeta = tarjetaDe(page, pedido.numero);
      await expect(tarjeta.getByText(/Esperando aviso/)).toBeVisible();
      // Tras el éxito la tarjeta sale de la lista: solo se hace clic mientras siga esperando aviso.
      // El fin del día de hoy + 7, antes y después del clic: si cae justo en la medianoche
      // del Centro, vale cualquiera de los dos.
      const sieteDias = async () =>
        (
          await consultaPg<{ siete: Date }>("select public._fin_de_dia(now() + interval '7 days') as siete")
        )[0].siete.getTime();
      const antes = await sieteDias();
      await expect(async () => {
        if ((await saldoDe(pedido.id))!.vence_en === null) {
          await tarjeta.getByRole("button", { name: "Ya le avisé" }).click({ timeout: 2_000 });
        }
        expect((await saldoDe(pedido.id))!.vence_en).not.toBeNull();
      }).toPass({ timeout: 30_000 });
      expect([antes, await sieteDias()]).toContain((await saldoDe(pedido.id))!.vence_en!.getTime());
      expect((await saldoDe(pedido.id))!.id).toBe(saldoId);
    });

    await test.step("6. «¡Llegó! Liquida $X» y sube el comprobante del saldo: por_validar (PV-08/3)", async () => {
      await clienta.reload();
      await expect(loQueSigue.getByRole("heading", { name: `¡Llegó! Liquida ${mxn(SALDO)}` })).toBeVisible();
      // Los datos para transferir el saldo, los de la configuración de la tienda.
      const [banco] = await consultaPg<{ clabe: string; titular: string }>(
        "select valor->>'clabe' as clabe, valor->>'titular' as titular from public.configuracion where clave = 'datos_bancarios'",
      );
      expect(banco?.clabe, "la tienda tiene su CLABE en la configuración local").toBeTruthy();
      await expect(loQueSigue).toContainText("CLABE");
      await expect(loQueSigue).toContainText(banco.clabe);
      await expect(loQueSigue).toContainText(banco.titular);
      await subir(clienta, "saldo.png");
      await expect.poll(async () => (await pedidoDe(pedido.id)).estado).toBe("por_validar");
    });

    await test.step("7. La dueña aprueba el saldo: pagado y la pieza sale del inventario (PV-08/5)", async () => {
      await page.goto(`/panel/validacion-pagos?pedido=${pedido.id}`);
      await aprobarEnTarjeta(tarjetaDe(page, pedido.numero));
      await expect.poll(async () => (await pedidoDe(pedido.id)).estado).toBe("pagado");
      expect((await saldoDe(pedido.id))!.estado).toBe("aprobado");
      expect(await inventarioDe(prod.varianteId)).toEqual({ stock_actual: 0, stock_reservado: 0 });
    });

    await test.step("8. «→ En preparación», FedEx, guía y «Marcar como enviado» (PV-08/8)", async () => {
      const guia = `${MARCA}-CICLO-E2E`;
      await page.goto(`/panel/pedidos/${pedido.id}`);
      const acciones = page.locator("section").filter({
        has: page.getByRole("heading", { name: "Acciones", exact: true }),
      });
      await expect(async () => {
        if ((await pedidoDe(pedido.id)).estado === "pagado") {
          await acciones.getByRole("button", { name: "→ En preparación" }).click({ timeout: 2_000 });
        }
        expect((await pedidoDe(pedido.id)).estado).toBe("en_preparacion");
      }).toPass({ timeout: 30_000 });
      await expect(async () => {
        if ((await pedidoDe(pedido.id)).estado !== "enviado") {
          // Otra paquetería que la del checkout: así se ve que el panel la escribió.
          await acciones.getByRole("button", { name: /FedEx/ }).click({ timeout: 2_000 });
          await acciones.getByPlaceholder(/Número de guía/).fill(guia);
          await acciones.getByRole("button", { name: /Marcar como enviado/ }).click({ timeout: 2_000 });
        }
        expect((await pedidoDe(pedido.id)).estado).toBe("enviado");
      }).toPass({ timeout: 30_000 });
      expect(await pedidoDe(pedido.id)).toEqual({ estado: "enviado", paqueteria: "fedex", guia_tracking: guia });
    });

    await test.step("9. Cada paso dejó su aviso, vivo (la bandeja en pausa no los descarta)", async () => {
      const vivos = await consultaPg<{ tipo: string }>(
        "select distinct tipo from public.avisos where pedido_id = $1 and descartado_en is null and tipo = any($2::text[])",
        [pedido.id, AVISOS_DEL_CICLO],
      );
      expect(vivos.map((a) => a.tipo).sort()).toEqual([...AVISOS_DEL_CICLO].sort());
    });

    await contexto.close();
  });
});
