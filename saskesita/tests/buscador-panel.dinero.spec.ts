/**
 * Parte 1 (0051) · E2E del buscador del panel y la ficha de clienta, por rol (diseño, «Pruebas»):
 *  - administradora: el número de un pedido la lleva directo a su detalle; el nombre de la clienta, a la lista
 *    (pedidos y clientas) y de ahí a su ficha, que muestra el pedido que hizo «como invitada» (por su
 *    teléfono); axe en /panel/buscar y en la ficha;
 *  - auxiliar: busca y ve pedidos, sin la sección de clientas; la ficha abierta a mano la regresa a /panel;
 *  - almacén: no ve la caja y /panel/buscar la regresa a /panel.
 * Cada rol es una integrante nueva (crearAdmin) que entra por la pantalla con su propia IP (nuevoContexto,
 * R14). Los pedidos se crean como la tienda web (pedir: service role con el auth_uid de la clienta): pasa igual
 * con la tienda apagada y con la suite encendida. Todo lleva la MARCA; el nombre lleva L (la MARCA solo con
 * letras), así la búsqueda solo encuentra lo de esta corrida.
 */
import "./helpers/setup-ws";
import type { Browser, Page } from "@playwright/test";
import { test, expect } from "./fixtures";
import { entrarPorPantalla, nuevoContexto } from "./helpers/acceso";
import { axeDePagina } from "./helpers/axe";
import { crearAdmin, crearUsuario, type UsuarioPrueba } from "./helpers/clientes";
import { credencialesPresentes, MARCA } from "./helpers/entorno";
import { pedir, sql, type PedidoCreado } from "./helpers/pedido-y-pago";
import { asegurarConfig, crearVariante, limpiarTodo, telefonoPrueba } from "./helpers/siembra";

const L = MARCA.replace(/[0-9]/g, (d) => "abcdefghij"[Number(d)]);
const NOMBRE = `Ximena ${L} Quintanar`;
const AVISO_INVITADA = "Los marcados «como invitada» los hizo sin entrar a su cuenta, con su mismo correo o teléfono.";
const sinGato = (numero: string) => numero.replace(/^#+/, "");

test.describe("E2E · buscador del panel y ficha de clienta (0051)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");
  // Una sola siembra para las tres pruebas (con fullyParallel, cada worker correría su propio beforeAll).
  test.describe.configure({ mode: "default" });

  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;
  let alm: UsuarioPrueba;
  let clienta: UsuarioPrueba;
  let telefono: string;
  let deCuenta: PedidoCreado;
  let deInvitada: PedidoCreado;

  test.beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin("administradora");
    aux = await crearAdmin("auxiliar");
    alm = await crearAdmin("almacen");
    clienta = await crearUsuario();
    telefono = telefonoPrueba();
    await sql("update public.clientes set nombre = $1, telefono = $2 where id = $3", [
      NOMBRE,
      `+52 ${telefono}`,
      clienta.clienteId,
    ]);
    const v = await crearVariante({ precio: 250, stock: 5 });
    deCuenta = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], {
      sb: clienta.sb,
      email: clienta.email,
      extra: { nombre: NOMBRE },
    });
    // De invitada (sin cuenta), con otro correo y el mismo teléfono: la ficha lo junta por el teléfono.
    deInvitada = await pedir([{ variante_id: v.varianteId, cantidad: 1 }], {
      extra: { nombre: `Recibe ${L}`, telefono },
    });
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  async function entrar(browser: Browser, u: UsuarioPrueba): Promise<Page> {
    const contexto = await nuevoContexto(browser);
    const page = await contexto.newPage();
    await entrarPorPantalla(page, u.email, u.password);
    return page;
  }
  /** Escribe en la caja de la cabecera y busca (un formulario GET: navega sin JavaScript). */
  async function buscar(page: Page, q: string): Promise<void> {
    const caja = page.getByRole("search", { name: "Buscar pedido o clienta" });
    await caja.getByRole("searchbox", { name: "Buscar pedido o clienta" }).fill(q);
    await caja.getByRole("button", { name: "Buscar" }).click();
  }
  async function sinViolaciones(page: Page): Promise<void> {
    const r = await axeDePagina(page, /Panel · Saskesita$/);
    expect(r.violations.map((x) => `${x.id} (${x.nodes.length})`)).toEqual([]);
  }
  const enlaceDe = (page: Page, p: PedidoCreado) =>
    page.getByRole("link", { name: `Ver el pedido #${sinGato(p.numero)}` });

  test("administradora: el número lleva al detalle; el nombre, a la lista y a la ficha con el pedido «como invitada»", async ({
    browser,
  }) => {
    const page = await entrar(browser, jefa);
    const main = page.locator("#contenido");

    // 1. El número, en minúsculas: directo a su detalle.
    await buscar(page, deCuenta.numero.toLowerCase());
    await page.waitForURL(new RegExp(`/panel/pedidos/${deCuenta.id}$`));

    // 2. El nombre, en mayúsculas: la lista con su pedido y su fila de clienta.
    await buscar(page, `XIMENA ${L.toUpperCase()}`);
    await page.waitForURL(/\/panel\/buscar\?q=/);
    await expect(main.getByRole("heading", { name: "Pedidos (1)", level: 2 })).toBeVisible();
    await expect(enlaceDe(page, deCuenta)).toBeVisible();
    await expect(main.getByRole("heading", { name: "Clientas (1)", level: 2 })).toBeVisible();
    await sinViolaciones(page);

    // 3. La ficha: sus datos y sus dos pedidos, el de invitada marcado.
    await main.getByRole("link", { name: NOMBRE }).click();
    await page.waitForURL(new RegExp(`/panel/clientes/${clienta.clienteId}$`));
    await expect(main.getByRole("heading", { name: NOMBRE, level: 1 })).toBeVisible();
    await expect(main.getByText(`+52 ${telefono}`, { exact: true })).toBeVisible();
    await expect(main.getByRole("heading", { name: "Pedidos (2)", level: 2 })).toBeVisible();
    const fila = (p: PedidoCreado) => main.getByRole("row").filter({ has: enlaceDe(page, p) });
    await expect(fila(deInvitada).getByText("como invitada", { exact: true })).toBeVisible();
    await expect(fila(deCuenta).getByText("como invitada", { exact: true })).toHaveCount(0);
    await expect(main.getByText(AVISO_INVITADA)).toBeVisible();
    await sinViolaciones(page);
    await page.context().close();
  });

  test("auxiliar: busca y ve pedidos, sin sección de clientas; la ficha a mano la regresa a /panel", async ({
    browser,
  }) => {
    const page = await entrar(browser, aux);
    const main = page.locator("#contenido");
    await buscar(page, `ximena ${L}`);
    await page.waitForURL(/\/panel\/buscar\?q=/);
    await expect(main.getByRole("heading", { name: "Pedidos (1)", level: 2 })).toBeVisible();
    await expect(enlaceDe(page, deCuenta)).toBeVisible();
    await expect(main.getByRole("heading", { name: /^Clientas/ })).toHaveCount(0);
    await expect(main.getByRole("link", { name: NOMBRE })).toHaveCount(0);
    await page.goto(`/panel/clientes/${clienta.clienteId}`);
    await expect(page).toHaveURL(/\/panel$/);
    await page.context().close();
  });

  test("almacén: no ve la caja y /panel/buscar la regresa a /panel", async ({ browser }) => {
    const page = await entrar(browser, alm);
    await page.goto("/panel");
    await expect(page.locator("#contenido")).toBeVisible();
    await expect(page.getByRole("search", { name: "Buscar pedido o clienta" })).toHaveCount(0);
    await expect(page.locator("#buscar-panel")).toHaveCount(0);
    await page.goto(`/panel/buscar?q=${encodeURIComponent(deCuenta.numero)}`);
    await expect(page).toHaveURL(/\/panel$/);
    await page.context().close();
  });
});
