/**
 * B7 T3 · Ayudantes de la simulación de punta a punta con la tienda encendida
 * (tests/simulacion-tienda.encendido.spec.ts): la clienta y la dueña a la vez, cada una en su
 * propio contexto del navegador.
 *  - La clienta: un contexto nuevo, sin sesión y con su propia IP (`nuevoContexto`, `ipDePrueba()`).
 *  - La dueña: la sesión de la administradora compartida (`ESTADO_SESION`, sin enrolar factores,
 *    R14), con su propia IP y los diálogos de confirmación del panel aceptados.
 * Todo por roles, etiquetas y textos, nunca por clases CSS. Sin vitest: los usa Playwright.
 */
import { expect, type Browser, type BrowserContext, type Locator, type Page, type Request } from "@playwright/test";
import { ipDePrueba, nuevoContexto } from "./acceso";
import { marcarCasillasLegales } from "./checkout";
import { aceptarConfirmaciones } from "./confirmacion";
import { MARCA } from "./entorno";
import { esPeticionDeLaAccion } from "./peticion-accion";
import { ESTADO_SESION } from "./panel-cobro";
import { consultaPg } from "./pedido-confiable";
import { telefonoPrueba } from "./siembra";

const CLAVE_CARRITO = "saskesita_carrito_v1";

/** Pesos como los pinta la tienda web (`pesos` de src/lib/formato), armado aquí. */
export const mxn = (n: number) =>
  `$${new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n)}`;

let nCorreo = 0;
/** Un correo de prueba de esta corrida: la limpieza lo borra por la MARCA. */
export const correoSimulacion = (quien: string) => `${MARCA}-sim-${quien}${nCorreo++}@saskesita.test`;

export interface Actora {
  contexto: BrowserContext;
  page: Page;
}

/** La clienta: sin sesión, con su IP y el aviso de cookies ya aceptado. */
export async function abrirClienta(browser: Browser): Promise<Actora> {
  const contexto = await nuevoContexto(browser);
  return { contexto, page: await contexto.newPage() };
}

/** La dueña en el panel, con la sesión de la administradora compartida. */
export async function abrirDuena(browser: Browser): Promise<Actora> {
  const contexto = await browser.newContext({
    storageState: ESTADO_SESION,
    extraHTTPHeaders: { "x-real-ip": ipDePrueba() },
  });
  const page = await contexto.newPage();
  await aceptarConfirmaciones(page);
  return { contexto, page };
}

/**
 * Abre una ruta y espera a que la red quede en reposo (que React termine de hidratar). Toda
 * acción del panel recarga la página sola al terminar (bug de Next #86055): si un `goto` cae
 * encima de esa recarga se reintenta.
 */
export async function ir(page: Page, ruta: string): Promise<void> {
  await expect(async () => {
    await page.goto(ruta);
  }).toPass({ timeout: 20_000 });
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
}

/**
 * Pulsa un botón hasta que pase lo esperado. Un clic que cae antes de hidratar no dispara nada: se
 * vuelve a pulsar. En cuanto un clic dispara su acción (`esPeticionDeLaAccion`: la acción del
 * servidor o, si aún no hidrataba, el envío del formulario) ya no se vuelve a pulsar aunque tarde
 * más que la espera de cada vuelta (la Mac cargada): un segundo clic la repetiría. Solo se espera a
 * que termine.
 */
export async function pulsarHasta(boton: Locator, listo: () => Promise<boolean>): Promise<void> {
  const page = boton.page();
  let pulsado = false;
  let salio = false;
  const alPedir = (req: Request) => {
    if (pulsado && esPeticionDeLaAccion(req, new URL(page.url()).origin)) salio = true;
  };
  page.on("request", alPedir);
  try {
    await expect(async () => {
      if (await listo()) return;
      if (!salio) {
        pulsado = true;
        await boton.click({ timeout: 2_000 });
      }
      await expect.poll(listo, { timeout: 8_000 }).toBe(true);
    }).toPass({ timeout: 60_000 });
  } finally {
    page.off("request", alPedir);
  }
}

export interface Pieza {
  varianteId: string;
  precio: number;
  cantidad?: number;
}

/** Pone las piezas en el carrito (localStorage, como el botón «Agregar») y abre el checkout. */
export async function llenarCarrito(page: Page, piezas: Pieza[]): Promise<void> {
  const articulos = piezas.map((p, i) => ({
    varianteId: p.varianteId,
    slug: `${MARCA}-sim`,
    nombre: `Pieza de la simulación ${i + 1}`,
    categoria: "Figura",
    emoji: "🎎",
    varianteDesc: null,
    precio: p.precio,
    esPreventa: false,
    anticipoPct: null,
    cantidad: p.cantidad ?? 1,
    stockMax: 50,
  }));
  await ir(page, "/checkout");
  await page.evaluate(([clave, valor]) => localStorage.setItem(clave, valor), [CLAVE_CARRITO, JSON.stringify(articulos)] as const);
  await ir(page, "/checkout");
}

export interface Compradora {
  email: string;
  /** 10 dígitos; por omisión, uno de prueba que no choca con nadie. */
  telefono?: string;
  nombre?: string;
}

/**
 * Llena el checkout como la clienta: sus datos con el WhatsApp, Estafeta, transferencia y las
 * casillas legales. Devuelve «Confirmar pedido», ya habilitado.
 */
export async function llenarCheckout(page: Page, c: Compradora): Promise<Locator> {
  await page.getByPlaceholder("Tu nombre completo").fill(c.nombre ?? "Clienta de la simulación");
  await page.getByPlaceholder("correo@ejemplo.com").fill(c.email);
  await page.getByRole("textbox", { name: "Teléfono (WhatsApp)" }).fill(`+52 ${c.telefono ?? telefonoPrueba()}`);
  await page.getByPlaceholder("Calle, número, colonia").fill("Calle de Prueba 1");
  await page.getByPlaceholder("Acapulco").fill("Acapulco");
  await page.getByPlaceholder("Guerrero").fill("Guerrero");
  await page.getByPlaceholder("39300").fill("39300");
  await page.getByRole("radio", { name: /Estafeta/ }).check({ force: true });
  await page.getByRole("radio", { name: /Transferencia manual/ }).check({ force: true });
  await marcarCasillasLegales(page);
  const boton = page.getByRole("button", { name: "Confirmar pedido" });
  await expect(boton).toBeEnabled();
  return boton;
}

/** Espera «Mi pedido» después de confirmar y devuelve el número del pedido. */
export async function numeroAlConfirmar(page: Page): Promise<string> {
  await page.waitForURL(/\/pedido\/SK-\d+/, { timeout: 30_000 });
  return decodeURIComponent(new URL(page.url()).pathname.split("/").pop()!);
}

/** Aplica un cupón en el resumen del checkout. */
export async function aplicarCupon(page: Page, codigo: string): Promise<void> {
  await page.getByLabel("¿Tienes un cupón?").fill(codigo);
  await page.getByRole("button", { name: "Aplicar", exact: true }).click();
}

export interface PedidoSimulado {
  id: string;
  numero: string;
  pagoId: string;
  email: string;
  telefono: string | null;
  estado: string;
  clienteId: string | null;
  subtotal: number;
  envio: number;
  descuento: number;
  total: number;
  cuponId: string | null;
}

/** El pedido como quedó en la base, con su pago inicial. */
export async function pedidoEnBase(numero: string): Promise<PedidoSimulado> {
  const [p] = await consultaPg<PedidoSimulado>(
    `select p.id, p.numero, p.email, p.telefono, p.estado::text as estado, p.cliente_id as "clienteId",
            p.subtotal::float8 as subtotal, p.envio_costo::float8 as envio, p.descuento::float8 as descuento,
            p.total::float8 as total, p.cupon_id as "cuponId",
            (select g.id from public.pagos g where g.pedido_id = p.id and g.concepto in ('completo', 'anticipo')
              order by g.creado_en limit 1) as "pagoId"
       from public.pedidos p where p.numero = $1`,
    [numero],
  );
  if (!p) throw new Error(`No está el pedido ${numero}`);
  return p;
}

/** Estado actual del pedido. */
export const estadoDe = async (pedidoId: string) =>
  (await consultaPg<{ estado: string }>("select estado::text as estado from public.pedidos where id = $1", [pedidoId]))[0]
    .estado;

/**
 * Abre la bandeja de avisos solo para lo que sigue de `pedidoId`: lo suyo que esperaba se
 * descarta (así sale solo el correo del paso que se prueba) y los correos salen al Mailpit de la
 * pila (playwright.config.ts con PRUEBA_ENCENDIDO=1 y RESEND_API_KEY vacía).
 */
export async function abrirBandejaDe(pedidoId: string): Promise<void> {
  await consultaPg(
    `update public.avisos set descartado_en = now(), ultimo_error = 'e2e_simulacion'
      where pedido_id = $1 and enviado_en is null and descartado_en is null`,
    [pedidoId],
  );
  await consultaPg(
    `update public.configuracion set valor = valor || '{"pausado": false}'::jsonb where clave = 'avisos'`,
  );
}

/** Vuelve a pausar la bandeja (como la deja `encenderTienda`). */
export async function cerrarBandeja(): Promise<void> {
  await consultaPg(
    `update public.configuracion set valor = valor || '{"pausado": true}'::jsonb where clave = 'avisos'`,
  );
}

/** `AAAA-MM-DDThh:mm` de hace `msAtras` en la hora de esta máquina (la del navegador de la prueba). */
export function horaLocal(msAtras: number): string {
  return horaLocalDe(new Date(Date.now() - msAtras));
}

/** `AAAA-MM-DDThh:mm` de ese instante en la hora de esta máquina (la del navegador de la prueba). */
export function horaLocalDe(d: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}
