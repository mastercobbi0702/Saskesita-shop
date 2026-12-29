/**
 * B2 T4 · Purgas de `mantenimiento_diario` (§3.7; hueco E/P-12 y Faltantes 20).
 * Una fila a cada lado del límite de CADA purga: solo se va la vieja y el
 * contador del jsonb coincide.
 * - códigos de acceso: 30 días;
 * - registro de accesos y avisos: 180 días;
 * - disparos de pg_net: 7 días;
 * - CLABE completa: 60 días después de `transferido`, y se quedan titular,
 *   banco y últimos 4 (Aviso de privacidad §5);
 * - «Avísame»: lo avisado, a los 90 días; lo pendiente, a los 12 meses;
 * - `rate_limits`: las ventanas de más de 1 día.
 * - chat (0053): los mensajes a los 12 meses, las fotos sin mandar a las 24 h y las conversaciones vacías a los 7 días.
 * Una segunda corrida da 0 en todos.
 *
 * Todo dentro de una transacción que se deshace (`enTransaccion`), en lectura
 * repetible: una primera corrida limpia lo viejo que ya hubiera en la base
 * local y las demás suites, que corren en paralelo, no se cuelan en la cuenta.
 * Se SALTA sin Supabase local.
 */
import type { Client } from "pg";
import { describe, expect, it } from "vitest";
import { insertarAviso, sembrarPedido } from "../helpers/avisos-sql";
import { credencialesPresentes, MARCA } from "../helpers/entorno";
import { enTransaccion } from "../helpers/pedido-confiable";

const HAY_DB = credencialesPresentes();

type Resultado = Record<string, unknown>;

const mantenimiento = async (c: Client): Promise<Resultado> =>
  (await c.query<{ r: Resultado }>("select public.mantenimiento_diario() as r")).rows[0].r;

/** Los contadores del jsonb (sin `tamano_cron_detalles`, que es texto). */
const contadores = (r: Resultado): Record<string, unknown> =>
  Object.fromEntries(Object.entries(r).filter(([k]) => k !== "tamano_cron_detalles"));

const existe = async (c: Client, tabla: string, columna: string, valor: unknown): Promise<boolean> =>
  ((await c.query(`select 1 from ${tabla} where ${columna} = $1`, [valor])).rowCount ?? 0) > 0;

const hace = (intervalo: string) => `now() - interval '${intervalo}'`;

describe.skipIf(!HAY_DB)("mantenimiento_diario: purgas a cada lado del límite (E/P-12)", () => {
  it("borra solo lo viejo de cada purga, el contador coincide y la segunda corrida da 0", async () => {
    await enTransaccion(async (c) => {
      await c.query("set transaction isolation level repeatable read");
      await mantenimiento(c); // lo viejo que ya hubiera en la base local

      const p = await sembrarPedido(c, { pagos: [{ estado: "aprobado", monto: 600 }] });

      // Códigos de acceso: 30 días.
      const codigo = async (dias: string) =>
        (
          await c.query<{ id: string }>(
            `insert into public.codigos_acceso (pedido_id, proposito, codigo_hash, creado_en, expira_en)
             values ($1, 'recuperar_enlace', extensions.digest($2, 'sha256'), ${hace(dias)}, ${hace(dias)})
             returning id`,
            [p.id, `${MARCA}-${dias}`],
          )
        ).rows[0].id;
      const codViejo = await codigo("31 days");
      const codNuevo = await codigo("29 days");

      // Registro de accesos: 180 días después de expirar.
      const acceso = async (dias: string) =>
        (
          await c.query<{ id: string }>(
            `insert into public.pedido_accesos (pedido_id, token_hash, origen, creado_en, expira_en)
             values ($1, extensions.digest($2, 'sha256'), 'checkout', ${hace(dias)}, ${hace(dias)})
             returning id`,
            [p.id, `${MARCA}-acceso-${dias}`],
          )
        ).rows[0].id;
      const accViejo = await acceso("181 days");
      const accNuevo = await acceso("179 days");

      // Avisos: 180 días después de enviados.
      const aviso = (dias: number) =>
        insertarAviso(c, {
          pedidoId: p.id,
          tipo: "prueba",
          enviadoEn: new Date(Date.now() - dias * 86_400e3).toISOString(),
          creadoEn: new Date(Date.now() - dias * 86_400e3).toISOString(),
        });
      const avViejo = await aviso(181);
      const avNuevo = await aviso(179);

      // Disparos de pg_net: 7 días.
      const reqViejo = -Math.floor(Math.random() * 1e9) - 1;
      const reqNuevo = reqViejo - 1;
      await c.query(
        `insert into public.avisos_disparos (request_id, creado_en)
         values ($1, ${hace("8 days")}), ($2, ${hace("6 days")})`,
        [reqViejo, reqNuevo],
      );

      // CLABE: 60 días después de transferido; titular, banco y últimos 4 se quedan.
      const transferida = async (dias: string) => {
        const { rows } = await c.query<{ id: string }>(
          `insert into public.compensaciones (pedido_id, causa, opciones, monto_de_pago, estado,
                                              opcion_elegida, monto_transferir, transferido_en)
           values ($1, 'proveedor', '{reembolso}', 100, 'transferido', 'reembolso', 100, ${hace(dias)})
           returning id`,
          [p.id],
        );
        await c.query(
          `insert into public.compensacion_cuentas (compensacion_id, clabe, clabe_ultimos4, titular, banco)
           values ($1, '000000000000001234', '1234', 'QA Titular', 'Banco QA')`,
          [rows[0].id],
        );
        return rows[0].id;
      };
      const clabeVieja = await transferida("61 days");
      const clabeNueva = await transferida("59 days");

      // «Avísame»: avisado, 90 días; pendiente, 12 meses.
      const { rows: prod } = await c.query<{ id: string }>(
        "insert into public.productos (nombre, slug) values ('QA purga avisame', $1) returning id",
        [`${MARCA}-purga-avisame`],
      );
      const avisame = async (sufijo: string, creado: string, avisado: string | null) =>
        (
          await c.query<{ id: string }>(
            `insert into public.avisame (tipo, producto_id, email, creado_en, avisado_en)
             values ('preventa_lugar', $1, $2, ${hace(creado)}, ${avisado ? hace(avisado) : "null"})
             returning id`,
            [prod[0].id, `${MARCA}-avisame-${sufijo}@saskesita.test`],
          )
        ).rows[0].id;
      const avisadoViejo = await avisame("a1", "100 days", "91 days");
      const avisadoNuevo = await avisame("a2", "100 days", "89 days");
      const pendienteViejo = await avisame("p1", "13 months", null);
      const pendienteNuevo = await avisame("p2", "11 months", null);

      // rate_limits: ventanas de más de 1 día.
      await c.query(
        `insert into public.rate_limits (clave, ventana_inicio, conteo)
         values ($1, ${hace("25 hours")}, 1), ($2, ${hace("23 hours")}, 1)`,
        [`${MARCA}:viejo`, `${MARCA}:nuevo`],
      );

      // 0053 (chat): un mensaje a cada lado de los 12 meses, una foto sin mandar a cada lado de las 24 h y
      // una conversación vacía a cada lado de los 7 días.
      const { rows: conv } = await c.query<{ id: string }>(
        `insert into public.conversaciones (pedido_id, creada_en) values ($1, ${hace("13 months")}) returning id`,
        [p.id],
      );
      const charla = conv[0].id;
      const mensaje = async (intervalo: string) =>
        (
          await c.query<{ id: string }>(
            `insert into public.mensajes (conversacion_id, autor, texto, creado_en)
             values ($1, 'clienta', 'QA purga', ${hace(intervalo)})
             returning id`,
            [charla],
          )
        ).rows[0].id;
      const msjViejo = await mensaje("12 months 1 day");
      const msjNuevo = await mensaje("12 months -1 day");
      const foto = async (horas: string) =>
        (
          await c.query<{ id: string }>(
            `insert into public.mensajes_fotos (conversacion_id, ruta, mime, tamano_bytes, subida_por, subida_en)
             values ($1, $2 || '/' || gen_random_uuid()::text || '.jpg', 'image/jpeg', 5242880, 'clienta', ${hace(horas)})
             returning id`,
            [charla, charla],
          )
        ).rows[0].id;
      const fotoVieja = await foto("25 hours");
      const fotoNueva = await foto("23 hours");
      const vacia = async (dias: string) => {
        const { rows: cl } = await c.query<{ id: string }>(
          "insert into public.clientes (nombre, email) values ('QA purga chat', $1) returning id",
          [`${MARCA}-purga-chat-${dias.replace(" ", "-")}@saskesita.test`],
        );
        return (
          await c.query<{ id: string }>(
            `insert into public.conversaciones (cliente_id, creada_en) values ($1, ${hace(dias)}) returning id`,
            [cl[0].id],
          )
        ).rows[0].id;
      };
      const vaciaVieja = await vacia("8 days");
      const vaciaNueva = await vacia("6 days");

      const r = await mantenimiento(c);
      expect(contadores(r)).toEqual({
        codigos: 1,
        accesos: 1,
        avisos: 1,
        disparos: 1,
        clabes: 1,
        cron_detalles: 0,
        saldos_expirados: 0,
        avisame_borrados: 2,
        rate_limits_borrados: 1,
        chat_mensajes: 1,
        chat_fotos: 0,
        chat_fotos_pendientes: 1,
        chat_conversaciones: 0,
        chat_vacias: 1,
        chat_recalculadas: 1,
      });

      expect(await existe(c, "public.codigos_acceso", "id", codViejo)).toBe(false);
      expect(await existe(c, "public.codigos_acceso", "id", codNuevo)).toBe(true);
      expect(await existe(c, "public.pedido_accesos", "id", accViejo)).toBe(false);
      expect(await existe(c, "public.pedido_accesos", "id", accNuevo)).toBe(true);
      expect(await existe(c, "public.avisos", "id", avViejo)).toBe(false);
      expect(await existe(c, "public.avisos", "id", avNuevo)).toBe(true);
      expect(await existe(c, "public.avisos_disparos", "request_id", reqViejo)).toBe(false);
      expect(await existe(c, "public.avisos_disparos", "request_id", reqNuevo)).toBe(true);
      expect(await existe(c, "public.avisame", "id", avisadoViejo)).toBe(false);
      expect(await existe(c, "public.avisame", "id", avisadoNuevo)).toBe(true);
      expect(await existe(c, "public.avisame", "id", pendienteViejo)).toBe(false);
      expect(await existe(c, "public.avisame", "id", pendienteNuevo)).toBe(true);
      expect(await existe(c, "public.rate_limits", "clave", `${MARCA}:viejo`)).toBe(false);
      expect(await existe(c, "public.rate_limits", "clave", `${MARCA}:nuevo`)).toBe(true);
      expect(await existe(c, "public.mensajes", "id", msjViejo)).toBe(false);
      expect(await existe(c, "public.mensajes", "id", msjNuevo)).toBe(true);
      expect(await existe(c, "public.mensajes_fotos", "id", fotoVieja)).toBe(false);
      expect(await existe(c, "public.mensajes_fotos", "id", fotoNueva)).toBe(true);
      expect(await existe(c, "public.conversaciones", "id", vaciaVieja)).toBe(false);
      expect(await existe(c, "public.conversaciones", "id", vaciaNueva)).toBe(true);
      expect(await existe(c, "public.conversaciones", "id", charla)).toBe(true);

      const { rows: cuentas } = await c.query<{
        compensacion_id: string;
        clabe: string | null;
        clabe_ultimos4: string;
        titular: string;
        banco: string;
        purgada: boolean;
      }>(
        `select compensacion_id, clabe, clabe_ultimos4, titular, banco, purgada_en is not null as purgada
           from public.compensacion_cuentas where compensacion_id = any($1::uuid[])`,
        [[clabeVieja, clabeNueva]],
      );
      const cuenta = Object.fromEntries(cuentas.map((k) => [k.compensacion_id, k]));
      expect(cuenta[clabeVieja]).toMatchObject({
        clabe: null,
        clabe_ultimos4: "1234",
        titular: "QA Titular",
        banco: "Banco QA",
        purgada: true,
      });
      expect(cuenta[clabeNueva]).toMatchObject({ clabe: "000000000000001234", purgada: false });

      const otra = await mantenimiento(c);
      expect(contadores(otra)).toEqual({
        codigos: 0,
        accesos: 0,
        avisos: 0,
        disparos: 0,
        clabes: 0,
        cron_detalles: 0,
        saldos_expirados: 0,
        avisame_borrados: 0,
        rate_limits_borrados: 0,
        chat_mensajes: 0,
        chat_fotos: 0,
        chat_fotos_pendientes: 0,
        chat_conversaciones: 0,
        chat_vacias: 0,
        chat_recalculadas: 0,
      });
    });
  }, 60_000);
});
