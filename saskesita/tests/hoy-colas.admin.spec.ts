/**
 * H5 · P2/4 · «Hoy» con sus colas de postventa, preventa y envío, en el navegador (proyecto `admin`).
 *
 * Siembra un caso de cada cola del paso y abre /panel como administradora:
 *  - «Devoluciones y reclamaciones»: una reclamación que pasó su «responder antes del» (rojo) y una
 *    devolución sin guía de regreso (ámbar);
 *  - «Propuestas de retraso por confirmar»: una propuesta que ya sale sola (ámbar);
 *  - «Contra entregas por coordinar»: una cuyo apartado de 72 h termina hoy (rojo) y otra mañana (ámbar);
 *  - «Preventas»: una liquidación en gracia (rojo);
 *  - «Enviados sin entregar»: un pedido enviado hace más de 20 días hábiles (ámbar) y, de control, otro
 *    enviado ayer que su botón no debe enseñar (D3: abre solo los atorados).
 * En cada tarjeta comprueba que el caso que enseña es el sembrado (su número y su fecha), el semáforo
 * (atributo, leyenda visible y color del borde), las cifras contra tareas_hoy() en el mismo intento,
 * que el caso abre el detalle de su pedido y que el botón lleva a la lista donde está ese pedido.
 *
 * La base es compartida y cada tarjeta enseña UN caso: el más viejo o el que vence primero. Lo sembrado
 * se fecha para ganar ese lugar: en 2001 (un poco antes en cada corrida, para que lo que deje una corrida
 * cortada nunca se lo gane) o, donde la cola tiene ventana, lo más temprano que cabe en ella. Las copias
 * de esta prueba (--repeat-each) se turnan con un candado y al terminar sacan de «Hoy» lo suyo.
 * También corre con la tienda encendida (`TIENDA_ENCENDIDA=1`).
 */
import "./helpers/setup-ws";
import AxeBuilder from "@axe-core/playwright";
import type { Locator, Page } from "@playwright/test";
import { Client } from "pg";
import { test, expect } from "./fixtures";
import { tomarCandado } from "./helpers/candado";
import { crearAdmin, crearUsuario, type UsuarioPrueba } from "./helpers/clientes";
import { fijarMarcas, sembrarConversacion, sembrarMensaje } from "./helpers/chat";
import { credencialesPresentes } from "./helpers/entorno";
import { DB_URL } from "./helpers/limpieza";
import { aprobarPorRpc } from "./helpers/panel-cobro";
import { consultaPg } from "./helpers/pedido-confiable";
import { pedir, type PedidoCreado } from "./helpers/pedido-y-pago";
import { pedidoEntregado, propuestaRetraso } from "./helpers/reembolsos-e2e";
import { asegurarConfig, crearVariante, limpiarTodo } from "./helpers/siembra";
import { ir } from "./helpers/simulacion";
import { fechaHoraPanel } from "../src/lib/comprobantes/revision";
import { COLAS, cuantoLleva, type ClaveCola } from "../src/lib/hoy/tareas";

/** Una fecha de 2001, 1 ms más vieja por cada segundo de reloj: cada corrida, antes que la anterior. */
const VIEJO = "timestamptz '2001-01-01 12:00-06' - make_interval(secs => extract(epoch from now())::float8 / 1000)";

/** Filas por página de /panel/pedidos y /panel/envios (las de Reembolsos van de la más vieja a la nueva). */
const POR_PAGINA = 25;

interface Cola {
  clave: ClaveCola;
  total: number;
  rojos: number;
  ambar: number;
  caso: { id: string | null; etiqueta: string | null } | null;
}

/** Lo mismo que lee /panel (tareas_hoy, con la sesión de una administradora). */
async function colasDeHoy(jefa: UsuarioPrueba): Promise<Map<ClaveCola, Cola>> {
  const r = await jefa.sb.rpc("tareas_hoy");
  if (r.error || !r.data) throw new Error(`tareas_hoy: ${r.error?.message}`);
  return new Map((r.data as { colas: Cola[] }).colas.map((c) => [c.clave, c]));
}

/** Una tarjeta de «Hoy» por su título. */
const tarjetaHoy = (page: Page, titulo: string) =>
  page.getByRole("list", { name: "Tareas de hoy" }).getByRole("listitem").filter({ has: page.getByRole("heading", { name: titulo }) });

const contenido = (page: Page) => page.locator("#contenido");

/** El color que el tema le da a una variable (`--rojo`), como lo pinta el navegador. */
async function colorDelTema(page: Page, variable: string): Promise<string> {
  return page.evaluate((v) => {
    const d = document.createElement("div");
    d.style.color = `var(${v})`;
    document.body.append(d);
    const color = getComputedStyle(d).color;
    d.remove();
    return color;
  }, variable);
}

/** Página (0-indexada) de una lista «más recientes primero» en la que sale el pedido, con ese filtro. */
async function paginaDe(id: string, filtro: string): Promise<number> {
  const [r] = await consultaPg<{ antes: number }>(
    `select count(*)::int as antes from public.pedidos pe
      where (${filtro})
        and (pe.creado_en, pe.id) > (select creado_en, id from public.pedidos where id = $1)`,
    [id],
  );
  return Math.floor(r.antes / POR_PAGINA);
}

/** Página de /panel/envios?estado=sin_entregar en la que sale el pedido: la misma regla, del envío más viejo al más reciente. */
async function paginaAtorado(id: string): Promise<number> {
  const [r] = await consultaPg<{ antes: number }>(
    `with s as (select * from public._enviados_sin_entregar())
     select count(*)::int as antes from s
      where (s.enviado_en, s.pedido_id) < (select enviado_en, pedido_id from s where pedido_id = $1)`,
    [id],
  );
  return Math.floor(r.antes / POR_PAGINA);
}

/** Saca de «Hoy» lo sembrado (sin disparadores: ni avisos ni bitácora); `limpiarTodo` lo borra después. */
async function sacarDeHoy(ids: string[]): Promise<void> {
  if (ids.length === 0) return;
  const c = new Client({ connectionString: DB_URL });
  await c.connect();
  try {
    await c.query("begin");
    await c.query("set local session_replication_role = replica");
    await c.query(
      "update public.devoluciones set estado = 'rechazada' where pedido_id = any($1::uuid[]) and estado in ('solicitada', 'recibida')",
      [ids],
    );
    await c.query(
      "update public.compensaciones set estado = 'cancelada' where pedido_id = any($1::uuid[]) and estado = 'propuesta'",
      [ids],
    );
    await c.query(
      `update public.pedidos
          set estado = 'cancelado', cancelado_en = now(), cancelado_origen = 'panel',
              motivo_cancelacion = 'Prueba H5: sale de «Hoy»'
        where id = any($1::uuid[]) and estado in ('pendiente_pago', 'preventa_anticipo')`,
      [ids],
    );
    await c.query(
      "update public.pedidos set estado = 'entregado', entregado_en = now() where id = any($1::uuid[]) and estado in ('enviado', 'en_reparto')",
      [ids],
    );
    await c.query("commit");
  } catch (e) {
    await c.query("rollback").catch(() => {});
    throw e;
  } finally {
    await c.end();
  }
}

const iso = (d: Date) => d.toISOString();

interface Esperada {
  titulo: string;
  /** El nombre del botón: «Ver: Devoluciones y reclamaciones». */
  accion: string;
  semaforo: "rojo" | "ambar";
  /** Las colas de la tarjeta, en su orden. */
  colas: ClaveCola[];
  /** Adónde lleva el botón cuando el caso sembrado es el primero. */
  href: string;
  /** El caso que debe enseñar: el pedido sembrado y el texto de su enlace. */
  pedido: PedidoCreado;
  caso: string | RegExp;
  /** El pedido en la lista a la que lleva el botón, y en qué página sale. */
  enDestino: (page: Page) => Locator;
  pagina: () => Promise<number>;
}

test.describe("E2E · H5: «Hoy» con sus colas y su semáforo (P2/4)", () => {
  test.skip(!credencialesPresentes(), "Sin Supabase local: se omite.");

  let jefa: UsuarioPrueba;
  test.beforeAll(async () => {
    test.setTimeout(120_000);
    await asegurarConfig();
    jefa = await crearAdmin("administradora");
  });
  test.afterAll(async () => {
    await limpiarTodo();
  });

  test("cada tarjeta enseña el caso sembrado con su semáforo y sus cifras, y sus enlaces llevan a su pedido", async ({
    page,
  }) => {
    test.setTimeout(360_000);
    // Las copias de esta prueba se turnan (tests/unit/candado-e2e.test.ts: se suelta en un finally).
    const soltar: (() => Promise<void>) | undefined = await tomarCandado("hoy-colas-h5");
    const sembrados: string[] = [];
    const anotar = (p: PedidoCreado) => {
      sembrados.push(p.id);
      return p;
    };
    try {
      const [{ viejo }] = await consultaPg<{ viejo: Date }>(`select ${VIEJO} as viejo`);

      // Reclamación (pieza dañada) registrada por el panel: el pedido es de 2000 y la clienta escribió en
      // 2001; pasó su «responder antes del» (15 días): rojo.
      const reclamacion = anotar(await pedidoEntregado(jefa, 610));
      await consultaPg(
        `update public.pedidos set creado_en = $2::timestamptz - interval '40 days', entregado_en = $2::timestamptz - interval '10 days'
          where id = $1`,
        [reclamacion.id, viejo],
      );
      const rec = await jefa.sb.rpc("registrar_devolucion_panel", {
        p_pedido_id: reclamacion.id,
        p_tipo: "defecto",
        p_origen: "whatsapp",
        p_avisado_en: iso(viejo),
        p_item_ids: null,
        p_nota: "Llegó con la caja rota (e2e H5)",
      });
      if (rec.error) throw new Error(`registrar_devolucion_panel: ${rec.error.message}`);
      const [{ antes_de: responderAntesDe }] = await consultaPg<{ antes_de: Date }>(
        "select responder_antes_de as antes_de from public.devoluciones where pedido_id = $1",
        [reclamacion.id],
      );

      // Devolución (revocación) avisada hace 39 días, sin guía de regreso: ámbar.
      const devolucion = anotar(await pedidoEntregado(jefa, 620));
      await consultaPg(
        "update public.pedidos set creado_en = now() - interval '60 days', entregado_en = now() - interval '40 days' where id = $1",
        [devolucion.id],
      );
      const [{ avisado }] = await consultaPg<{ avisado: Date }>("select now() - interval '39 days' as avisado");
      const dev = await jefa.sb.rpc("registrar_devolucion_panel", {
        p_pedido_id: devolucion.id,
        p_tipo: "revocacion",
        p_origen: "correo",
        p_avisado_en: iso(avisado),
        p_item_ids: null,
        p_nota: "Ya no la quiere (e2e H5)",
      });
      if (dev.error) throw new Error(`registrar_devolucion_panel: ${dev.error.message}`);

      // Propuesta de retraso de 2001: ya le tocaba salir sola (ámbar).
      const { p: retraso, compensacionId } = await propuestaRetraso(jefa);
      anotar(retraso);
      const [{ sale }] = await consultaPg<{ sale: Date }>(
        `update public.compensaciones set propuesta_en = $2 where id = $1
         returning public._mas_dias_habiles(
                     propuesta_en, coalesce((public._config('plazos') ->> 'retraso_oferta_dias_habiles')::int, 3), true) as sale`,
        [compensacionId, viejo],
      );

      // Contra entregas: el apartado de una termina hoy (rojo; lo más temprano sin que venza a media prueba)
      // y el de otra, mañana (ámbar).
      const deContado = await crearVariante({ precio: 340, stock: 10 });
      const item = [{ variante_id: deContado.varianteId, cantidad: 1 }];
      const ceHoy = anotar(await pedir(item, { metodo: "contra_entrega" }));
      const ceManana = anotar(await pedir(item, { metodo: "contra_entrega" }));
      const [{ vence: apartadoHasta }] = await consultaPg<{ vence: Date }>(
        `update public.pagos set vence_en = least(now() + interval '30 minutes', public._fin_de_dia(now())) where id = $1
         returning vence_en as vence`,
        [ceHoy.pagoId],
      );
      await consultaPg("update public.pagos set vence_en = public._fin_de_dia(now() + interval '1 day') where id = $1", [
        ceManana.pagoId,
      ]);

      // Preventa con el anticipo verificado y el saldo vencido, en su primera hora de gracia: rojo.
      const deVenta = await crearVariante({ precio: 900, stock: 5, esPreventa: true, anticipoPct: 50 });
      const liquidacion = anotar(await pedir([{ variante_id: deVenta.varianteId, cantidad: 1 }]));
      await aprobarPorRpc(jefa, liquidacion);
      const [{ vence: liquidarAntes }] = await consultaPg<{ vence: Date }>(
        `insert into public.pagos (pedido_id, tipo, monto, estado, concepto, vence_en)
         select $1, 'transferencia_manual', sum(saldo_monto), 'pendiente', 'saldo',
                now() - make_interval(days => coalesce((public._config('plazos') ->> 'gracia_liquidar_dias')::int, 3))
                      + interval '1 hour'
           from public.pedido_items where pedido_id = $1 and es_preventa
         returning vence_en as vence`,
        [liquidacion.id],
      );

      // Enviado en 2001 y sin entregar (la fecha de envío sale de la bitácora): ámbar. Y otro enviado ayer, que
      // no está atorado: el botón de la tarjeta no debe enseñarlo (D3).
      const enviarSinTriggers = async (p: PedidoCreado, en: Date) => {
        await aprobarPorRpc(jefa, p);
        const c = new Client({ connectionString: DB_URL });
        await c.connect();
        try {
          await c.query("begin");
          await c.query("set local session_replication_role = replica");
          await c.query(
            "update public.pedidos set estado = 'enviado', paqueteria = 'estafeta', guia_tracking = 'GUIA-H5' where id = $1",
            [p.id],
          );
          await c.query(
            `insert into public.auditoria_pedidos (tabla, registro_id, accion, datos_antes, datos_despues, creado_en)
             values ('pedidos', $1, 'UPDATE', '{"estado": "en_preparacion"}'::jsonb, '{"estado": "enviado"}'::jsonb, $2)`,
            [p.id, en],
          );
          await c.query("commit");
        } finally {
          await c.end();
        }
      };
      const enviado = anotar(await pedir(item));
      await enviarSinTriggers(enviado, viejo);
      const enviadoAyer = anotar(await pedir(item));
      await enviarSinTriggers(enviadoAyer, new Date(Date.now() - 86_400_000));

      const esperadas: Esperada[] = [
        {
          titulo: "Devoluciones y reclamaciones",
          accion: "Ver",
          semaforo: "rojo",
          colas: ["reclamaciones", "devoluciones"],
          href: "/panel/reembolsos?pestana=devoluciones",
          pedido: reclamacion,
          caso: `${reclamacion.numero} · responder antes del ${fechaHoraPanel(iso(responderAntesDe))}`,
          enDestino: (p) => p.getByRole("article", { name: `Pedido #${reclamacion.numero}` }),
          pagina: async () => 0,
        },
        {
          titulo: "Propuestas de retraso por confirmar",
          accion: "Confirmar",
          semaforo: "ambar",
          colas: ["retrasos"],
          href: "/panel/reembolsos?pestana=propuestas",
          pedido: retraso,
          caso: `${retraso.numero} · sale sola el ${fechaHoraPanel(iso(sale))}`,
          enDestino: (p) => p.getByRole("article", { name: `Pedido #${retraso.numero}` }),
          pagina: async () => 0,
        },
        {
          titulo: "Contra entregas por coordinar",
          accion: "Ver",
          semaforo: "rojo",
          colas: ["contra_entrega"],
          href: "/panel/envios?estado=contra_entrega",
          pedido: ceHoy,
          caso: `${ceHoy.numero} · apartado hasta el ${fechaHoraPanel(iso(apartadoHasta))}`,
          enDestino: (p) => contenido(p).locator("article").filter({ hasText: `Pedido #${ceHoy.numero}` }),
          // El filtro «Contra entrega por cobrar» de Envíos (listarPedidosEnvio).
          pagina: () =>
            paginaDe(
              ceHoy.id,
              `pe.metodo_pago = 'contra_entrega'
               and pe.estado in ('pendiente_pago', 'pagado', 'en_preparacion', 'enviado', 'en_reparto')
               and exists (select 1 from public.pagos g where g.pedido_id = pe.id and g.estado = 'pendiente' and g.cerrado_en is null)`,
            ),
        },
        {
          titulo: "Preventas",
          accion: "Ver",
          semaforo: "rojo",
          colas: ["cierres_hoy", "liquidaciones", "preventas_atrasadas", "avisos_sin_entregar", "preventas_sin_pieza"],
          href: "/panel/pedidos?estado=preventa_anticipo",
          pedido: liquidacion,
          caso: `${liquidacion.numero} · vence ${fechaHoraPanel(iso(liquidarAntes))}`,
          enDestino: (p) => contenido(p).getByRole("row").filter({ hasText: `#${liquidacion.numero}` }),
          pagina: () => paginaDe(liquidacion.id, "pe.estado = 'preventa_anticipo'"),
        },
        {
          titulo: "Enviados sin entregar",
          accion: "Ver",
          semaforo: "ambar",
          colas: ["enviados_sin_entregar"],
          // D3: solo los atorados (la misma regla que la cola), del envío más viejo al más reciente.
          href: "/panel/envios?estado=sin_entregar",
          pedido: enviado,
          caso: new RegExp(`^el más viejo: ${enviado.numero}, hace \\d+ días$`),
          enDestino: (p) => contenido(p).locator("article").filter({ hasText: `Pedido #${enviado.numero}` }),
          pagina: () => paginaAtorado(enviado.id),
        },
      ];

      // Las cifras: lo que dice tareas_hoy() antes y después de cargar la página (otras pruebas siembran a la
      // vez: si la cola se movió en medio, se vuelve a intentar). Lo sembrado cuenta en cada cola.
      await expect(async () => {
        const antes = await colasDeHoy(jefa);
        await ir(page, "/panel");
        const ahora = await colasDeHoy(jefa);
        for (const t of esperadas) {
          const cuentas = t.colas.map((k) => ahora.get(k)?.total ?? Number.NaN);
          expect(t.colas.map((k) => antes.get(k)?.total ?? Number.NaN), `${t.titulo}: se movió a media lectura`).toEqual(cuentas);
          const tarjeta = tarjetaHoy(page, t.titulo);
          await expect(tarjeta.getByText(`${cuentas.reduce((s, n) => s + n, 0)} pendientes`, { exact: true })).toHaveCount(1, {
            timeout: 2_000,
          });
          const detalle = t.colas
            .filter((k) => ahora.get(k)!.total > 0)
            .map((k) => COLAS[k].parte(ahora.get(k)!.total))
            .join(" · ");
          await expect(tarjeta.getByText(detalle, { exact: true })).toBeVisible({ timeout: 2_000 });
        }
        expect(ahora.get("reclamaciones")!.rojos).toBeGreaterThanOrEqual(1);
        expect(ahora.get("devoluciones")!.ambar).toBeGreaterThanOrEqual(1);
        expect(ahora.get("contra_entrega")!.total).toBeGreaterThanOrEqual(2);
        expect(ahora.get("contra_entrega")!.ambar).toBeGreaterThanOrEqual(1);
        expect(ahora.get("liquidaciones")!.rojos).toBeGreaterThanOrEqual(1);
      }).toPass({ timeout: 90_000 });

      const rojo = await colorDelTema(page, "--rojo");
      const dorado = await colorDelTema(page, "--dorado");
      for (const t of esperadas) {
        await test.step(`${t.titulo}: caso y semáforo`, async () => {
          const tarjeta = tarjetaHoy(page, t.titulo);
          // El semáforo: el atributo, la leyenda (se ve, no es sr-only de 1 px) y el color del borde.
          const leyenda = t.semaforo === "rojo" ? "(urgente)" : "(atención)";
          await expect(tarjeta).toHaveAttribute("data-semaforo", t.semaforo);
          await expect(tarjeta.getByRole("heading", { level: 2 })).toHaveText(`${t.titulo} ${leyenda}`);
          expect((await tarjeta.getByText(leyenda).boundingBox())?.width ?? 0).toBeGreaterThan(1);
          expect(await tarjeta.evaluate((el) => getComputedStyle(el).borderLeftColor)).toBe(t.semaforo === "rojo" ? rojo : dorado);
          // El caso que enseña es el sembrado, con su fecha, y enlaza a su pedido.
          const caso = tarjeta.getByRole("link", { name: t.caso, exact: typeof t.caso === "string" });
          await expect(caso).toHaveAttribute("href", `/panel/pedidos/${t.pedido.id}`);
          await expect(tarjeta.getByRole("link", { name: `${t.accion}: ${t.titulo}` })).toBeVisible();
        });
      }
      // «hace N días» con el reloj de esta máquina, el mismo con el que la página lo calcula.
      const [{ desde }] = await consultaPg<{ desde: Date }>(
        `select max(creado_en) as desde from public.auditoria_pedidos
          where registro_id = $1 and tabla = 'pedidos' and datos_despues ->> 'estado' = 'enviado'`,
        [enviado.id],
      );
      const dias = Number(
        /hace (\d+) días/.exec((await tarjetaHoy(page, "Enviados sin entregar").getByRole("link", { name: /^el más viejo: / }).textContent()) ?? "")?.[1],
      );
      expect(Math.abs(dias - Math.floor((Date.now() - desde.getTime()) / 86_400_000))).toBeLessThanOrEqual(1);

      const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(" | ")}`)).toEqual([]);

      // Cada enlace, de verdad: el caso abre el detalle de su pedido y el botón, la lista donde está.
      for (const t of esperadas) {
        await test.step(`${t.titulo}: a dónde llevan sus enlaces`, async () => {
          await ir(page, "/panel");
          await tarjetaHoy(page, t.titulo).getByRole("link", { name: t.caso, exact: typeof t.caso === "string" }).click();
          await expect(page).toHaveURL(new RegExp(`/panel/pedidos/${t.pedido.id}$`));
          await expect(page.getByRole("heading", { level: 1, name: `Pedido #${t.pedido.numero}` })).toBeVisible();

          await ir(page, "/panel");
          await tarjetaHoy(page, t.titulo).getByRole("link", { name: `${t.accion}: ${t.titulo}` }).click();
          await page.waitForURL((u) => u.pathname !== "/panel");
          await page.waitForLoadState("networkidle").catch(() => {});
          // El pedido está en la lista adonde llevó el botón (si otras pruebas la llenaron, en su página).
          const llego = new URL(page.url());
          await expect(async () => {
            const pagina = await t.pagina();
            if (pagina > 0) {
              const otra = new URL(llego);
              otra.searchParams.set("pagina", String(pagina));
              await ir(page, otra.pathname + otra.search);
            }
            await expect(t.enDestino(page), `Pedido #${t.pedido.numero} en ${page.url()}`).toHaveCount(1, { timeout: 3_000 });
          }).toPass({ timeout: 30_000 });
          expect(llego.pathname + llego.search).toBe(t.href);
        });
      }

      // D3: el botón de «Enviados sin entregar» abre solo los atorados. La lista dice qué enseña y no trae el
      // enviado de ayer en ninguna de sus páginas, aunque sí sale con el filtro «Enviado».
      await test.step("Enviados sin entregar: la lista dice qué enseña y no trae lo enviado hace poco", async () => {
        await ir(page, "/panel");
        await tarjetaHoy(page, "Enviados sin entregar").getByRole("link", { name: "Ver: Enviados sin entregar" }).click();
        await page.waitForURL((u) => u.pathname === "/panel/envios");
        await expect(contenido(page).getByText("Enviados sin entregar hace más de 20 días hábiles")).toBeVisible();
        const deAyer = (p: Page) => contenido(p).locator("article").filter({ hasText: `Pedido #${enviadoAyer.numero}` });
        const [{ n }] = await consultaPg<{ n: number }>("select count(*)::int as n from public._enviados_sin_entregar()");
        for (let pagina = 0; pagina * POR_PAGINA < Math.max(n, 1); pagina++) {
          if (pagina > 0) await ir(page, `/panel/envios?estado=sin_entregar&pagina=${pagina}`);
          await expect(deAyer(page), `página ${pagina}`).toHaveCount(0);
        }
        await expect(async () => {
          const pagina = await paginaDe(enviadoAyer.id, "pe.estado = 'enviado'");
          await ir(page, `/panel/envios?estado=enviado${pagina > 0 ? `&pagina=${pagina}` : ""}`);
          await expect(deAyer(page)).toHaveCount(1, { timeout: 3_000 });
        }).toPass({ timeout: 30_000 });
      });
    } finally {
      try {
        await sacarDeHoy(sembrados);
      } finally {
        await soltar?.();
      }
    }
  });

  // P4·T8 · chat (diseño 11): «Mensajes sin contestar» enseña la conversación más vieja, cuánto lleva y la abre.
  test("«Mensajes sin contestar» dice cuánto lleva la más vieja, la abre y su botón lleva a la bandeja filtrada", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    // El mismo candado que la otra prueba: las dos fechan en 2001 y una no debe ganarle el caso a la otra.
    const soltar: (() => Promise<void>) | undefined = await tomarCandado("hoy-colas-h5");
    let conversacionId: string | null = null;
    try {
      const [{ viejo }] = await consultaPg<{ viejo: Date }>(`select ${VIEJO} as viejo`);
      const clienta = await crearUsuario();
      conversacionId = await sembrarConversacion({ clienteId: clienta.clienteId!, creadaEn: viejo });
      await sembrarMensaje({ conversacionId, autor: "clienta", texto: "¿Tienen la figura en rosa? (e2e H5 chat)", creadoEn: viejo });
      await fijarMarcas(conversacionId, {
        estado: "abierta",
        esperando_desde: viejo,
        tienda_sin_leer_desde: viejo,
        ultimo_mensaje_en: viejo,
        ultimo_autor: "clienta",
      });

      await ir(page, "/panel");
      const tarjeta = tarjetaHoy(page, "Mensajes sin contestar");
      await expect(tarjeta).toHaveCount(1);
      // Más de 48 h esperando: rojo, con su leyenda (el color solo no basta).
      await expect(tarjeta).toHaveAttribute("data-semaforo", "rojo");
      await expect(tarjeta.getByRole("heading", { name: "Mensajes sin contestar" })).toContainText("(urgente)");
      const caso = tarjeta.getByRole("link", { name: `el más viejo lleva ${cuantoLleva(viejo.toISOString())}` });
      await expect(caso).toHaveAttribute("href", `/panel/mensajes/${conversacionId}`);
      await expect(tarjeta.getByRole("link", { name: "Ver: Mensajes sin contestar" })).toHaveAttribute(
        "href",
        COLAS.mensajes_sin_contestar.href,
      );

      // El caso abre la conversación, con el mensaje de la clienta.
      await caso.click();
      await page.waitForURL((u) => u.pathname === `/panel/mensajes/${conversacionId}`);
      await expect(contenido(page).getByRole("log")).toContainText("¿Tienen la figura en rosa? (e2e H5 chat)");

      // «Ver» abre la bandeja en «Sin contestar», con la conversación en la lista.
      await ir(page, "/panel");
      await tarjetaHoy(page, "Mensajes sin contestar").getByRole("link", { name: "Ver: Mensajes sin contestar" }).click();
      await page.waitForURL((u) => u.pathname === "/panel/mensajes" && u.searchParams.get("filtro") === "sin_contestar");
      await expect(contenido(page).getByRole("link", { name: "Sin contestar", exact: true })).toHaveAttribute("aria-current", "page");
      // La que más espera va primero (T5): sale en la primera página.
      await expect(contenido(page).locator(`a[href="/panel/mensajes/${conversacionId}"]`)).toHaveCount(1);
    } finally {
      try {
        // Sale de «Hoy» (y de la bandeja «Sin contestar»); limpiarTodo la borra después.
        if (conversacionId) await fijarMarcas(conversacionId, { esperando_desde: null, tienda_sin_leer_desde: null });
      } finally {
        await soltar?.();
      }
    }
  });
});
