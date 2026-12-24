/**
 * Parte 1 (0051) · El buscador del panel contra la base local (buscar_pedidos_panel,
 * buscar_clientas_panel y pedidos_de_clienta_panel). Cada prueba siembra por SQL dentro de
 * una transacción que se deshace (sin triggers: session_replication_role = replica) y llama
 * a la función con la sesión de una administradora de prueba (comoUsuario). Los datos llevan
 * la MARCA de la corrida, o `L` (la MARCA solo con letras), en el número, el correo o el
 * nombre: las búsquedas que deben dar exactamente lo sembrado los incluyen; las que tienen la
 * forma del diseño («ana lopez») solo revisan lo sembrado (`solo`). Se SALTA sin Supabase local.
 *   npx vitest run --project integracion tests/integracion/buscador-panel.test.ts
 */
import { randomInt } from "node:crypto";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { comoPostgres, comoUsuario, enTransaccion } from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
/** La MARCA solo con letras: una palabra única de la corrida que también pasa por la segunda pasada. */
const L = MARCA.replace(/[0-9]/g, (d) => "abcdefghij"[Number(d)]);

let jefa: UsuarioPrueba;
beforeAll(async () => {
  if (HAY_DB) jefa = await crearAdmin("administradora");
}, 60_000);
afterAll(async () => {
  if (HAY_DB) await limpiarTodo();
});

interface FilaPedido {
  id: string;
  numero: string;
  nombre_destinatario: string | null;
  email: string;
  telefono: string | null;
  estado: string;
  metodo_pago: string | null;
  total: string;
  creado_en: Date;
}

const ids = (filas: { id: string }[]) => filas.map((f) => f.id);
/** Los ids de `filas` que son de `mios`, ordenados: lo demás que tenga la base no estorba. */
const solo = (filas: { id: string }[], mios: string[]) =>
  ids(filas)
    .filter((i) => mios.includes(i))
    .sort();
const orden = (lista: string[]) => [...lista].sort();

/** Siembra como postgres y sin triggers; al terminar, de vuelta a la sesión de la administradora. */
async function sembrar<T>(c: Client, fn: () => Promise<T>): Promise<T> {
  await comoPostgres(c);
  await c.query("set local session_replication_role = replica");
  const r = await fn();
  await c.query("set local session_replication_role = origin");
  await comoUsuario(c, jefa.userId);
  return r;
}

let n = 0;
interface OpcionesPedido {
  numero?: string;
  email?: string;
  nombre?: string;
  telefono?: string | null;
  clienteId?: string | null;
  /** Hace cuántos minutos se creó (0: ahora). */
  minutos?: number;
  eliminado?: boolean;
}
async function pedido(c: Client, o: OpcionesPedido = {}): Promise<string> {
  n += 1;
  const { rows } = await c.query<{ id: string }>(
    `insert into public.pedidos (numero, cliente_id, es_invitado, email, telefono, estado, subtotal, envio_costo,
                                 total, metodo_pago, paqueteria, direccion_envio, creado_en, eliminado_en)
     values ($1, $2::uuid, $2::uuid is null, $3, $4, 'pendiente_pago', 100, 0, 100, 'transferencia_manual',
             'estafeta',
             jsonb_build_object('nombre_destinatario', $5::text, 'calle', 'Calle de Prueba 1', 'ciudad', 'Acapulco',
                                'estado', 'Guerrero', 'cp', '39300'),
             now() - make_interval(mins => $6::int), case when $7::boolean then now() end)
     returning id`,
    [
      o.numero ?? `${MARCA}-b${n}`,
      o.clienteId ?? null,
      o.email ?? `${MARCA}-b${n}@saskesita.test`,
      o.telefono ?? null,
      o.nombre ?? "QA Comprador",
      o.minutos ?? 0,
      o.eliminado ?? false,
    ],
  );
  return rows[0].id;
}

/** 4 dígitos que ningún pedido usa como «SK-0dddd», «SK-dddd» ni «#dddd». */
async function numeroLibre(c: Client): Promise<string> {
  const { rows } = await c.query<{ n: string }>(
    `select g::text as n from generate_series(1000, 9999) g
      where not exists (select 1 from public.pedidos p
                         where p.numero in ('SK-' || lpad(g::text, 5, '0'), 'SK-' || g, '#' || g))
      order by random() limit 1`,
  );
  return rows[0].n;
}

/** 10 dígitos que empiezan con 7 (los de las otras pruebas empiezan con 5). */
const tel10 = () => `7${randomInt(100_000_000, 1_000_000_000)}`;

async function buscarPedidos(c: Client, q: string | null, limite?: number | null): Promise<FilaPedido[]> {
  const r =
    limite === undefined
      ? await c.query<FilaPedido>("select * from public.buscar_pedidos_panel($1::text)", [q])
      : await c.query<FilaPedido>("select * from public.buscar_pedidos_panel($1::text, $2::int)", [q, limite]);
  return r.rows;
}

describe.skipIf(!HAY_DB)("buscar_pedidos_panel (0051)", () => {
  it("número de pedido en sus cuatro formas: SK-00042, sk42, #42 y 42", async () => {
    await enTransaccion(async (c) => {
      const s = await sembrar(c, async () => {
        const dA = await numeroLibre(c);
        const a = await pedido(c, { numero: `SK-0${dA}` });
        const dB = await numeroLibre(c);
        const b = await pedido(c, { numero: `#${dB}` });
        return { a, b, dA, dB };
      });
      for (const q of [`SK-0${s.dA}`, `sk${s.dA}`, `Sk-${s.dA}`, `#${s.dA}`, s.dA, ` sk-0${s.dA} `])
        expect(ids(await buscarPedidos(c, q)), q).toEqual([s.a]);
      for (const q of [`#${s.dB}`, s.dB]) expect(ids(await buscarPedidos(c, q)), q).toEqual([s.b]);
      // Solo ceros no es ningún número; y con forma de número no busca en el texto.
      expect(await buscarPedidos(c, "SK-0000")).toEqual([]);
    });
  });

  it("correo completo, parcial y en mayúsculas", async () => {
    await enTransaccion(async (c) => {
      const correo = `${MARCA}-correo.${L}@saskesita.test`;
      const e = await sembrar(c, () => pedido(c, { email: correo }));
      for (const q of [correo, correo.toUpperCase(), `${MARCA}-correo`, `correo.${L}`, `${MARCA}-CORREO.${L.slice(0, 5)}`])
        expect(ids(await buscarPedidos(c, q)), q).toEqual([e]);
    });
  });

  it("nombre sin acentos o incompleto: «ana lopez» encuentra «Ana María López»", async () => {
    await enTransaccion(async (c) => {
      const [a, d] = await sembrar(c, async () => [
        await pedido(c, { nombre: "Ana María López", email: `${MARCA}-${L}@saskesita.test` }),
        await pedido(c, { nombre: "Ana Lozano", email: `${MARCA}-${L}d@saskesita.test` }),
      ]);
      expect(solo(await buscarPedidos(c, "ana lopez"), [a, d])).toEqual([a]);
      for (const q of [`ana lopez ${L}`, `ANA LÓPEZ ${L}`, `ana lop ${L}`, `maria ${L} lopez`, `lópez, ana ${L}`])
        expect(ids(await buscarPedidos(c, q)), q).toEqual([a]);
      expect(ids(await buscarPedidos(c, `ana ${L}`)).sort()).toEqual(orden([a, d]));
    });
  });

  it("teléfono con espacios, guiones, paréntesis o +52 (los últimos 10 dígitos)", async () => {
    await enTransaccion(async (c) => {
      const t = tel10();
      const [t1, t2] = await sembrar(c, async () => [
        await pedido(c, { telefono: `+52 (${t.slice(0, 3)}) ${t.slice(3, 6)}-${t.slice(6)}` }),
        await pedido(c, { telefono: t }),
      ]);
      for (const q of [
        t,
        `${t.slice(0, 3)} ${t.slice(3, 6)} ${t.slice(6)}`,
        `${t.slice(0, 3)}-${t.slice(3, 6)}-${t.slice(6)}`,
        `(${t.slice(0, 3)}) ${t.slice(3, 6)} ${t.slice(6)}`,
        `${t.slice(0, 3)}.${t.slice(3, 6)}.${t.slice(6)}`,
        `+52 ${t}`,
        `+52 1 ${t}`,
        t.slice(3), // 7 dígitos: el final del teléfono
      ])
        expect(ids(await buscarPedidos(c, q)).sort(), q).toEqual(orden([t1, t2]));
      // 6 dígitos ya no es un teléfono.
      expect(solo(await buscarPedidos(c, t.slice(4)), [t1, t2])).toEqual([]);
    });
  });

  it("un error de dedo en el nombre: la segunda pasada tolerante lo encuentra", async () => {
    await enTransaccion(async (c) => {
      const x = await sembrar(c, () => pedido(c, { nombre: `Ximena ${L} Quintanar` }));
      expect(ids(await buscarPedidos(c, `quintanar ${L}`))).toEqual([x]); // primera pasada
      // Error de dedo (la t junto a la r): word_similarity 0.8, con margen sobre el 0.6 del umbral.
      expect(ids(await buscarPedidos(c, `quintanat ${L}`))).toEqual([x]); // segunda pasada
      // Si la primera pasada encuentra algo, no hay segunda.
      const y = await sembrar(c, () => pedido(c, { nombre: `Ximena ${L} Quintanatzin` }));
      expect(ids(await buscarPedidos(c, `quintanat ${L}`))).toEqual([y]);
    });
  });

  it("la segunda pasada no tolera palabras de menos de 4 letras ni palabras con dígitos", async () => {
    await enTransaccion(async (c) => {
      // Sin esas dos reglas las dos entrarían: word_similarity('ana', ' juliana andrade') da 1
      // («ana» al final de una palabra y «an» al principio de la siguiente) y
      // word_similarity('ximena1909', ' ximena1990') da 0.73.
      const [j, x] = await sembrar(c, async () => [
        await pedido(c, { nombre: `Juliana Andrade ${L}` }),
        await pedido(c, { nombre: `Ximena ${L}`, email: `${MARCA}-ximena1990@saskesita.test` }),
      ]);
      expect(ids(await buscarPedidos(c, `juliana ${L}`))).toEqual([j]);
      expect(await buscarPedidos(c, `ana ${L}`)).toEqual([]); // 3 letras: no se tolera
      expect(ids(await buscarPedidos(c, `ximena1990 ${L}`))).toEqual([x]);
      expect(await buscarPedidos(c, `ximena1909 ${L}`)).toEqual([]); // con dígitos: va exacta
    });
  });

  it("un pedido eliminado no aparece (ni por número, ni por teléfono, ni por texto)", async () => {
    await enTransaccion(async (c) => {
      const t = tel10();
      const s = await sembrar(c, async () => {
        const d = await numeroLibre(c);
        const k = await pedido(c, { numero: `SK-0${d}`, telefono: t, nombre: `Eliminada ${L}`, eliminado: true });
        const vivo = await pedido(c, { nombre: `Viva ${L}` });
        return { d, k, vivo };
      });
      expect(await buscarPedidos(c, `SK-0${s.d}`)).toEqual([]);
      expect(solo(await buscarPedidos(c, t), [s.k])).toEqual([]);
      expect(await buscarPedidos(c, `eliminada ${L}`)).toEqual([]);
      expect(ids(await buscarPedidos(c, L))).toEqual([s.vivo]);
    });
  });

  it("el tope: 30 por omisión, de 1 a 100, los más recientes primero", async () => {
    await enTransaccion(async (c) => {
      await sembrar(c, () =>
        c.query(
          `insert into public.pedidos (numero, email, estado, subtotal, envio_costo, total, metodo_pago, paqueteria,
                                       direccion_envio, creado_en)
           select $1 || '-tope-' || g, $1 || '-tope' || g || '@saskesita.test', 'pendiente_pago', 100, 0, 100,
                  'transferencia_manual', 'estafeta', jsonb_build_object('nombre_destinatario', 'Tope ' || $2::text),
                  now() - make_interval(mins => g)
             from generate_series(1, 105) g`,
          [MARCA, L],
        ),
      );
      const q = `tope ${L}`;
      const numeros = (filas: FilaPedido[]) => filas.map((f) => f.numero);
      const primeros = (k: number) => Array.from({ length: k }, (_, i) => `${MARCA}-tope-${i + 1}`);
      expect(numeros(await buscarPedidos(c, q))).toEqual(primeros(30));
      expect(numeros(await buscarPedidos(c, q, null))).toEqual(primeros(30));
      expect(numeros(await buscarPedidos(c, q, 5))).toEqual(primeros(5));
      expect(numeros(await buscarPedidos(c, q, 0))).toEqual(primeros(1));
      expect(numeros(await buscarPedidos(c, q, -3))).toEqual(primeros(1));
      expect(numeros(await buscarPedidos(c, q, 100))).toEqual(primeros(100));
      expect(numeros(await buscarPedidos(c, q, 1000))).toEqual(primeros(100));
    });
  });

  it("sin texto útil (vacía, una letra o solo signos): nada", async () => {
    await enTransaccion(async (c) => {
      await sembrar(c, () => pedido(c, { nombre: `A ${L}` }));
      for (const q of [null, "", "   ", "a", "é", "¿?", "--"]) expect(await buscarPedidos(c, q), String(q)).toEqual([]);
    });
  });
});

interface FilaClienta {
  id: string;
  nombre: string | null;
  email: string | null;
  telefono: string | null;
  creado_en: Date;
  pedidos: string;
}

let nc = 0;
/** Una clienta sin cuenta de auth (solo la fila de clientes). `null` deja el campo vacío. */
async function clienta(
  c: Client,
  o: { nombre?: string | null; email?: string | null; telefono?: string | null; minutos?: number } = {},
): Promise<string> {
  nc += 1;
  const { rows } = await c.query<{ id: string }>(
    `insert into public.clientes (nombre, email, telefono, creado_en)
     values ($1, $2, $3, now() - make_interval(mins => $4::int)) returning id`,
    [
      o.nombre === undefined ? `Clienta ${L}` : o.nombre,
      o.email === undefined ? `${MARCA}-c${nc}@saskesita.test` : o.email,
      o.telefono ?? null,
      o.minutos ?? 0,
    ],
  );
  return rows[0].id;
}

async function buscarClientas(c: Client, q: string | null, limite?: number | null): Promise<FilaClienta[]> {
  const r =
    limite === undefined
      ? await c.query<FilaClienta>("select * from public.buscar_clientas_panel($1::text)", [q])
      : await c.query<FilaClienta>("select * from public.buscar_clientas_panel($1::text, $2::int)", [q, limite]);
  return r.rows;
}

describe.skipIf(!HAY_DB)("buscar_clientas_panel (0051)", () => {
  it("clientas por nombre, correo y teléfono, con su número de pedidos (sin los eliminados)", async () => {
    await enTransaccion(async (c) => {
      const t = tel10();
      const correo = `${MARCA}-ana.${L}@saskesita.test`;
      const [a, b] = await sembrar(c, async () => {
        const a = await clienta(c, {
          nombre: "Ana María López",
          email: correo,
          telefono: `+52 ${t.slice(0, 3)} ${t.slice(3, 6)} ${t.slice(6)}`,
        });
        const b = await clienta(c, { nombre: `Beatriz ${L}` });
        await pedido(c, { clienteId: a });
        await pedido(c, { clienteId: a });
        await pedido(c, { clienteId: a, eliminado: true });
        return [a, b];
      });
      expect(solo(await buscarClientas(c, "ana lopez"), [a, b])).toEqual([a]);
      for (const q of [
        `ana lopez ${L}`,
        correo,
        correo.toUpperCase(),
        `${MARCA}-ana`,
        t,
        `+52 (${t.slice(0, 3)}) ${t.slice(3, 6)}-${t.slice(6)}`,
        t.slice(3),
        `lopes ana ${L}`, // error de dedo: la segunda pasada
      ])
        expect(ids(await buscarClientas(c, q)), q).toEqual([a]);
      const conL = await buscarClientas(c, L);
      expect(ids(conL).sort()).toEqual(orden([a, b]));
      expect(Number(conL.find((f) => f.id === a)!.pedidos)).toBe(2);
      expect(Number(conL.find((f) => f.id === b)!.pedidos)).toBe(0);
      // Por número de pedido no se buscan clientas.
      expect(await buscarClientas(c, "SK-00001")).toEqual([]);
    });
  });

  it("el tope de clientas: 30 por omisión, las más recientes primero", async () => {
    await enTransaccion(async (c) => {
      await sembrar(c, () =>
        c.query(
          `insert into public.clientes (nombre, email, creado_en)
           select 'Tope ' || $2::text || ' ' || g, $1 || '-ctope' || g || '@saskesita.test',
                  now() - make_interval(mins => g)
             from generate_series(1, 35) g`,
          [MARCA, L],
        ),
      );
      const correos = (filas: FilaClienta[]) => filas.map((f) => f.email);
      const primeras = (k: number) => Array.from({ length: k }, (_, i) => `${MARCA}-ctope${i + 1}@saskesita.test`);
      expect(correos(await buscarClientas(c, `tope ${L}`))).toEqual(primeras(30));
      expect(correos(await buscarClientas(c, `tope ${L}`, 100))).toEqual(primeras(35));
      expect(correos(await buscarClientas(c, `tope ${L}`, 0))).toEqual(primeras(1));
    });
  });
});

interface FilaFicha extends FilaPedido {
  como_invitada: boolean;
}
async function ficha(c: Client, id: string): Promise<FilaFicha[]> {
  return (await c.query<FilaFicha>("select * from public.pedidos_de_clienta_panel($1::uuid)", [id])).rows;
}

describe.skipIf(!HAY_DB)("pedidos_de_clienta_panel (0051)", () => {
  it("ficha: los de su cuenta y los de invitada por correo o teléfono, sin los de otra cuenta con el mismo teléfono", async () => {
    await enTransaccion(async (c) => {
      const t = tel10();
      const correo = `${MARCA}-carla.${L}@saskesita.test`;
      const r = await sembrar(c, async () => {
        const carla = await clienta(c, {
          nombre: `Carla ${L}`,
          email: correo,
          telefono: `(${t.slice(0, 3)}) ${t.slice(3, 6)} ${t.slice(6)}`,
        });
        const otra = await clienta(c, { nombre: `Otra ${L}`, telefono: t });
        return {
          carla,
          otra,
          cuenta: await pedido(c, { clienteId: carla, minutos: 30 }),
          porCorreo: await pedido(c, { email: ` ${correo.toUpperCase()} `, minutos: 20 }),
          porTelefono: await pedido(c, { telefono: `+52 1 ${t}`, minutos: 10 }),
          deOtra: await pedido(c, { clienteId: otra, telefono: t, minutos: 5 }),
          ajeno: await pedido(c, { telefono: tel10(), minutos: 3 }),
          eliminado: await pedido(c, { email: correo, eliminado: true }),
        };
      });
      const f = await ficha(c, r.carla);
      expect(ids(f)).toEqual([r.porTelefono, r.porCorreo, r.cuenta]);
      expect(f.map((x) => x.como_invitada)).toEqual([true, true, false]);
      // La otra cuenta con el mismo teléfono: el suyo y el de invitada con ese teléfono, nunca el de Carla.
      expect(ids(await ficha(c, r.otra))).toEqual([r.deOtra, r.porTelefono]);
    });
  });

  it("ficha: una clienta sin correo ni teléfono solo trae los de su cuenta; un id que no existe, nada", async () => {
    await enTransaccion(async (c) => {
      const r = await sembrar(c, async () => {
        const sola = await clienta(c, { nombre: `Sola ${L}`, email: null, telefono: null });
        const corta = await clienta(c, { nombre: `Corta ${L}`, email: "  ", telefono: "12345" });
        const vacia = await clienta(c, { nombre: `Vacía ${L}`, email: "", telefono: "" });
        return {
          sola,
          corta,
          vacia,
          deSola: await pedido(c, { clienteId: sola }),
          deCorta: await pedido(c, { clienteId: corta }),
          deVacia: await pedido(c, { clienteId: vacia }),
          invitada: await pedido(c, { email: `${MARCA}-x${L}@saskesita.test` }),
          // El mismo teléfono corto que Corta: con menos de 10 dígitos no se junta.
          conLaMismaCola: await pedido(c, { telefono: "12345" }),
          // Sin dígitos en el teléfono y con el correo en blanco: un dato vacío tampoco junta.
          sinDatos: await pedido(c, { telefono: "sin dato", email: "  " }),
        };
      });
      expect(ids(await ficha(c, r.sola))).toEqual([r.deSola]);
      expect(ids(await ficha(c, r.corta))).toEqual([r.deCorta]);
      expect(ids(await ficha(c, r.vacia))).toEqual([r.deVacia]);
      expect(await ficha(c, "00000000-0000-4000-8000-000000000000")).toEqual([]);
    });
  });
});
