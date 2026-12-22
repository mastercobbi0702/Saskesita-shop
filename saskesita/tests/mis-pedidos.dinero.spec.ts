/**
 * B7-bis T3 · «Mis pedidos» y la lista de clientas del panel (área 1 de la matriz):
 *  - F5/4 · cada pedido de /cuenta dice su estado con la etiqueta de la clienta, su total, la guía
 *    cuando va en camino («Enviado» y «En reparto»), «Ver preventa» si la espera, y los cancelados
 *    van aparte, al final;
 *  - F5/6 · el número de un pedido ajeno tecleado en la dirección da la página 404;
 *  - F5/8 · con más de 20 pedidos, «Siguiente →» y «← Anterior» recorren las páginas;
 *  - F11/4 · la clienta que se registra por la pantalla aparece en /panel/clientes con su número de
 *    pedidos, aunque haya otras más nuevas que la pasen a otra página.
 * Cada prueba crea sus cuentas y pedidos (MARCA) y entra con su propia IP (`nuevoContexto`). Los
 * estados de «en camino» se ponen por SQL, como hace pedido-cliente.dinero.spec.ts: aquí se prueba
 * lo que pinta la lista, no el camino del panel (eso lo cubren envios.dinero y detalle-pedido.dinero).
 */
import "./helpers/setup-ws";
import { test, expect } from "./fixtures";
import { entrarPorPantalla, nuevoContexto } from "./helpers/acceso";
import { admin, crearUsuario, type UsuarioPrueba } from "./helpers/clientes";
import { crearPedidoComoTienda } from "./helpers/crear-pedido";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { ESTADO_SESION, HAY_SESION_ADMIN } from "./helpers/panel-cobro";
import { consultaPg } from "./helpers/pedido-confiable";
import { asegurarConfig, crearVariante, limpiarTodo, payloadPedido } from "./helpers/siembra";

/** /panel/clientes: 25 por página (listarClientes, src/lib/datos/reportes-admin.ts). */
const POR_PAGINA_CLIENTES = 25;

/** Pesos como los pinta la tienda web (`pesos` de src/lib/formato), armado aquí. */
const mxn = (n: number) =>
  `$${new Intl.NumberFormat("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`;

interface Pedido {
  id: string;
  numero: string;
  total: number;
}

/** Un pedido por transferencia de `cantidad` piezas, ligado a la cuenta de `clienta`. */
async function pedirPara(clienta: UsuarioPrueba, varianteId: string, cantidad = 1): Promise<Pedido> {
  const r = await crearPedidoComoTienda(payloadPedido([{ variante_id: varianteId, cantidad }]), clienta.sb);
  if (r.error) throw new Error(`crear_pedido: ${r.error.message}`);
  const { numero } = r.data as { numero: string };
  const [p] = await consultaPg<{ id: string; total: number; cliente_id: string | null }>(
    "select id, total::float8 as total, cliente_id from public.pedidos where numero = $1",
    [numero],
  );
  expect(p.cliente_id, "el pedido quedó ligado a la cuenta").toBe(clienta.clienteId);
  return { id: p.id, numero, total: p.total };
}

/** Pone el estado (y la guía) por SQL: solo lo que pinta la lista. */
async function ponerEstado(p: Pedido, estado: string, guia: string | null = null): Promise<void> {
  await consultaPg("update public.pedidos set estado = $2::public.estado_pedido, guia_tracking = $3 where id = $1", [
    p.id,
    estado,
    guia,
  ]);
}

test.describe("E2E · «Mis pedidos» en Mi cuenta (B7-bis T3)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");

  test.beforeAll(async () => {
    await asegurarConfig();
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("cada pedido con su estado, su total, la guía en camino, «Ver preventa» y los cancelados al final (F5/4)", async ({
    browser,
  }) => {
    test.setTimeout(90_000);
    const clienta = await crearUsuario();
    const v = await crearVariante({ precio: 310, stock: 30 });
    // Cantidades distintas: cada tarjeta tiene su propio total.
    const esperando = await pedirPara(clienta, v.varianteId, 1);
    const pagado = await pedirPara(clienta, v.varianteId, 2);
    const enviado = await pedirPara(clienta, v.varianteId, 3);
    const enReparto = await pedirPara(clienta, v.varianteId, 4);
    const preventa = await pedirPara(clienta, v.varianteId, 5);
    const entregado = await pedirPara(clienta, v.varianteId, 6);
    const cancelado = await pedirPara(clienta, v.varianteId, 7);
    const GUIA_ENVIADO = `${MARCA}ENV1`.toUpperCase();
    const GUIA_REPARTO = `${MARCA}REP2`.toUpperCase();
    await ponerEstado(pagado, "pagado");
    await ponerEstado(enviado, "enviado", GUIA_ENVIADO);
    await ponerEstado(enReparto, "en_reparto", GUIA_REPARTO);
    await ponerEstado(preventa, "preventa_anticipo");
    await ponerEstado(entregado, "entregado", `${MARCA}ENT3`.toUpperCase());
    await ponerEstado(cancelado, "cancelado");

    const contexto = await nuevoContexto(browser);
    try {
      const page = await contexto.newPage();
      await entrarPorPantalla(page, clienta.email, clienta.password);
      await page.goto("/cuenta");
      const principal = page.getByRole("main");
      const tarjeta = (p: Pedido) => principal.locator("article").filter({ hasText: `Pedido #${p.numero}` });

      const casos: [Pedido, string, string | null, boolean][] = [
        [esperando, "Esperando tu pago", null, false],
        [pagado, "Pagado", null, false],
        [enviado, "Enviado", GUIA_ENVIADO, false],
        [enReparto, "En reparto", GUIA_REPARTO, false],
        [preventa, "Apartado", null, true],
        [entregado, "Entregado", null, false],
        [cancelado, "Cancelado", null, false],
      ];
      await expect(principal.locator("article")).toHaveCount(casos.length);
      for (const [p, etiqueta, guia, conPreventa] of casos) {
        const t = tarjeta(p);
        await expect(t, `#${p.numero}`).toHaveCount(1);
        await expect(t.getByText(etiqueta, { exact: true })).toBeVisible();
        await expect(t.getByText(mxn(p.total), { exact: true })).toBeVisible();
        await expect(t.getByRole("link", { name: "Ver detalle" })).toHaveAttribute(
          "href",
          `/cuenta/pedidos/${p.numero}`,
        );
        // La guía solo mientras va en camino: el entregado ya no la muestra aunque la tenga.
        if (guia) await expect(t.getByText(`Guía ${guia}`, { exact: true })).toBeVisible();
        else await expect(t.getByText(/^Guía /)).toHaveCount(0);
        const verPreventa = t.getByRole("link", { name: "Ver preventa" });
        if (conPreventa) await expect(verPreventa).toHaveAttribute("href", "/cuenta/preventas");
        else await expect(verPreventa).toHaveCount(0);
      }

      // Los cancelados, aparte y al final.
      const encabezado = principal.getByRole("heading", { name: "Cancelados" });
      await expect(encabezado).toBeVisible();
      const y = async (l: import("@playwright/test").Locator) => (await l.boundingBox())!.y;
      const yCancelados = await y(encabezado);
      for (const [p] of casos.slice(0, -1)) expect(await y(tarjeta(p))).toBeLessThan(yCancelados);
      expect(await y(tarjeta(cancelado))).toBeGreaterThan(yCancelados);
    } finally {
      await contexto.close();
    }
  });

  test("el número de un pedido ajeno tecleado en la dirección da la página 404 (F5/6)", async ({ browser }) => {
    const clienta = await crearUsuario();
    const otra = await crearUsuario();
    const v = await crearVariante({ precio: 280, stock: 5 });
    const suyo = await pedirPara(clienta, v.varianteId);
    const ajeno = await pedirPara(otra, v.varianteId);

    const contexto = await nuevoContexto(browser);
    try {
      const page = await contexto.newPage();
      await entrarPorPantalla(page, clienta.email, clienta.password);

      // Control: el suyo abre.
      await page.goto(`/cuenta/pedidos/${suyo.numero}`);
      await expect(page.getByRole("main").getByRole("heading", { name: `Pedido #${suyo.numero}` })).toBeVisible();

      const respuesta = await page.goto(`/cuenta/pedidos/${ajeno.numero}`);
      expect(respuesta?.status()).toBe(404);
      await expect(page.getByRole("heading", { name: "No encontramos esta página" })).toBeVisible();
      await expect(page.getByText(`Pedido #${ajeno.numero}`)).toHaveCount(0);
      await expect(page.getByRole("link", { name: "Ver el catálogo" })).toHaveAttribute("href", "/catalogo");
    } finally {
      await contexto.close();
    }
  });

  test("con más de 20 pedidos, «Siguiente →» y «← Anterior» recorren las páginas (F5/8)", async ({ browser }) => {
    test.setTimeout(120_000);
    const clienta = await crearUsuario();
    const v = await crearVariante({ precio: 150, stock: 40 });
    // 21 pedidos: 20 en la primera página (POR_PAGINA_CUENTA) y el más viejo en la segunda.
    const pedidos: Pedido[] = [];
    for (let i = 0; i < 21; i++) pedidos.push(await pedirPara(clienta, v.varianteId));
    const [masViejo] = pedidos;
    const masNuevo = pedidos[pedidos.length - 1];

    const contexto = await nuevoContexto(browser);
    try {
      const page = await contexto.newPage();
      await entrarPorPantalla(page, clienta.email, clienta.password);
      await page.goto("/cuenta");
      const principal = page.getByRole("main");
      const paginacion = principal.getByRole("navigation", { name: "Paginación" });

      await expect(principal.locator("article")).toHaveCount(20);
      await expect(paginacion).toContainText("Página 1 de 2");
      await expect(paginacion).toContainText("(21 en total)");
      await expect(principal.getByText(`Pedido #${masNuevo.numero}`)).toBeVisible();
      await expect(principal.getByText(`Pedido #${masViejo.numero}`)).toHaveCount(0);
      await expect(paginacion.getByRole("link", { name: "← Anterior" })).toHaveCount(0);

      await paginacion.getByRole("link", { name: "Siguiente →" }).click();
      await expect(page).toHaveURL(/\/cuenta\?pagina=1$/);
      await expect(paginacion).toContainText("Página 2 de 2");
      await expect(principal.locator("article")).toHaveCount(1);
      await expect(principal.getByText(`Pedido #${masViejo.numero}`)).toBeVisible();
      await expect(paginacion.getByRole("link", { name: "Siguiente →" })).toHaveCount(0);

      await paginacion.getByRole("link", { name: "← Anterior" }).click();
      await expect(page).toHaveURL(/\/cuenta$/);
      await expect(principal.locator("article")).toHaveCount(20);
      await expect(paginacion).toContainText("Página 1 de 2");
    } finally {
      await contexto.close();
    }
  });

  test.describe("panel", () => {
    test.use({ storageState: ESTADO_SESION });
    test.skip(!HAY_SESION_ADMIN, "Sin sesión de admin (auth.setup): se omite.");

    test("la clienta que se registra por la pantalla aparece en Clientes con su número de pedidos (F11/4)", async ({
      browser,
      page,
    }) => {
      const correo = `${MARCA}-alta-${Date.now().toString(36)}@saskesita.test`;
      const nombre = `Clienta ${MARCA}`;
      const contexto = await nuevoContexto(browser);
      try {
        const registro = await contexto.newPage();
        await registro.goto("/registro");
        await registro.getByRole("textbox", { name: "Nombre" }).fill(nombre);
        await registro.getByRole("textbox", { name: "Correo" }).fill(correo);
        await registro.getByRole("textbox", { name: "Contraseña" }).fill("Prueba1234!");
        await registro.getByRole("checkbox", { name: /He leído y acepto/ }).check();
        await registro.getByRole("button", { name: "Crear cuenta" }).click();
        await expect(registro).toHaveURL(/\/cuenta$/);
      } finally {
        await contexto.close();
      }

      // Dos pedidos suyos, como los crea la tienda con su sesión.
      const { data: ficha, error } = await admin()
        .from("clientes")
        .select("id, auth_user_id")
        .eq("email", correo)
        .single();
      expect(error).toBeNull();
      const v = await crearVariante({ precio: 220, stock: 5 });
      for (let i = 0; i < 2; i++) {
        const r = await crearPedidoComoTienda({
          ...payloadPedido([{ variante_id: v.varianteId, cantidad: 1 }]),
          auth_uid: ficha!.auth_user_id,
        });
        expect(r.error).toBeNull();
      }

      // B7-ter T3 ([11]): la lista va de la más nueva a la más vieja, 25 por página. Otras pruebas dan de
      // alta cuentas a la par y empujan la suya a la página siguiente; aquí se dan de alta 26 después de
      // ella para que siempre le pase. Su página se calcula con su lugar en la base, en el mismo intento.
      await consultaPg(
        `insert into public.clientes (nombre, email)
         select 'Relleno ' || g, $1 || '-relleno-' || g || '@saskesita.test' from generate_series(1, 26) g`,
        [MARCA],
      );
      const fila = page.locator("tbody tr").filter({ hasText: correo });
      await expect(async () => {
        const [{ antes }] = await consultaPg<{ antes: number }>(
          `select count(*)::int as antes from public.clientes c, public.clientes yo
            where yo.email = $1 and (c.creado_en, c.id) > (yo.creado_en, yo.id)`,
          [correo],
        );
        await page.goto(`/panel/clientes?pagina=${Math.floor(antes / POR_PAGINA_CLIENTES)}`);
        await expect(page.getByRole("heading", { name: "Clientes", level: 1 })).toBeVisible();
        await expect(fila).toHaveCount(1, { timeout: 2_000 });
      }).toPass({ timeout: 30_000 });
      await expect(fila.getByText(nombre, { exact: true })).toBeVisible();
      await expect(fila.locator("td").nth(3)).toHaveText("2");
      await expect(fila.getByText("Sin teléfono")).toBeVisible();
    });
  });
});
