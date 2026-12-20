/**
 * 3k · Encendido de la fase 3 (spec pedido confiable §2.2; mapa §6).
 * Corre el snippet real `supabase/snippets/0036_activar.sql` DENTRO de una
 * transacción que se deshace. Toma candados fuertes (drop policy en comprobantes
 * y storage.objects), así que corre SOLA:
 *   PRUEBA_ENCENDIDO=1 npx vitest run --project integracion --no-file-parallelism tests/integracion/encendido-0036.test.ts
 */
import { beforeAll, describe, expect, it } from "vitest";
import type { Client } from "pg";
import { credencialesPresentes } from "../helpers/entorno";
import { crearPedidoPrueba, enTransaccion, errorSql, type PedidoPrueba } from "../helpers/pedido-confiable";
import { estaActiva, huella, leerSql, prepararCompuertas } from "../helpers/encendido-bd";

const ACTIVA = credencialesPresentes() && process.env.PRUEBA_ENCENDIDO === "1";

describe.skipIf(!ACTIVA)("0036_activar.sql", () => {
  const ACTIVAR = leerSql("supabase/snippets/0036_activar.sql");
  let preventa: PedidoPrueba;

  beforeAll(async () => {
    preventa = await crearPedidoPrueba({ preventa: true, precio: 1000 });
  });

  /** Deja el pedido de preventa en preventa_anticipo con un saldo que espera su «¡Llegó!». */
  async function saldoSinAviso(c: Client): Promise<string> {
    await c.query("update public.pedidos set estado = 'preventa_anticipo' where id = $1", [preventa.id]);
    const r = await c.query<{ id: string }>(
      `insert into public.pagos (pedido_id, tipo, monto, estado, concepto)
       values ($1, 'transferencia_manual', 700, 'pendiente', 'saldo') returning id`,
      [preventa.id],
    );
    return r.rows[0].id;
  }

  it("con todo listo enciende: banderas, permisos, políticas y el «¡Llegó!» pendiente", async () => {
    await enTransaccion(async (c) => {
      await prepararCompuertas(c);
      const saldo = await saldoSinAviso(c);
      expect(await errorSql(c, ACTIVAR)).toBeNull();

      const h = await huella(c);
      expect(h.activo).toBe(true);
      expect(h.bono).toBe(true);
      expect(h.detector).toBe(true);
      expect(Object.values(h.permisos)).toEqual(Array(8).fill(false));
      expect(h.politicas).toEqual({});

      // Comportamiento, no solo catálogo (spec §12 «Activación»): anon ya no ejecuta.
      await c.query("set local role anon");
      for (const sql of [
        "select public.crear_pedido('{}'::jsonb)",
        "select public.consumir_rate_limit('qa-encendido', 1, 60)",
        "select public.obtener_pedido_publico('SK-00000', 'qa@saskesita.test')",
      ]) {
        expect(await errorSql(c, sql), sql).toMatch(/permission denied for function/);
      }
      await c.query("reset role");

      const { rows: cfg } = await c.query<{ activado_en: string | null }>(
        "select valor ->> 'activado_en' as activado_en from public.configuracion where clave = 'pedido_confiable'",
      );
      expect(cfg[0].activado_en).not.toBeNull();
      const { rows: tl } = await c.query<{ tiene: boolean | null }>(
        "select valor ? 'politica_preventa' as tiene from public.configuracion where clave = 'textos_legales'",
      );
      expect(tl[0]?.tiene ?? false).toBe(false); // borrador legal §6, cambio 23

      const { rows: llego } = await c.query<{ tipo: string; pendiente: boolean; pago: string }>(
        `select tipo, descartado_en is null and enviado_en is null as pendiente, datos ->> 'pago_id' as pago
           from public.avisos where clave_idem = 'act:' || $1`,
        [saldo],
      );
      expect(llego).toEqual([{ tipo: "preventa_llego", pendiente: true, pago: saldo }]);
    });
  });

  const COMPUERTAS: [string, string][] = [
    ["version_esquema", "create or replace function public.version_esquema() returns int language sql immutable as $$ select 35 $$"],
    ["prueba_inmediata", "update public.avisos set enviado_en = null where tipo = 'prueba' and datos ->> 'programado' = 'false'"],
    ["prueba_programada", "update public.avisos set enviado_en = null where tipo = 'prueba' and datos ->> 'programado' = 'true'"],
    ["jobs activos", "select cron.alter_job(jobid, active := false) from cron.job where jobname = 'recordatorios-saskesita'"],
    // B7 T9: el job de avisos vive en el snippet con Vault (0036_programar_avisos.sql); si no se corrió, falta.
    ["jobs activos: faltan avisos-saskesita", "select cron.unschedule('avisos-saskesita')"],
    ["correos_tienda", "update public.configuracion set valor = jsonb_set(valor, '{correos_tienda}', '[]') where clave = 'avisos'"],
    ["proveedor", "update public.configuracion set valor = valor - 'rfc' where clave = 'proveedor'"],
    // D/H05 (opción a): el correo de Contacto no es el del proveedor que citan los Términos y el Aviso.
    ["contacto_proveedor", "update public.configuracion set valor = jsonb_set(valor, '{email}', '\"otra@saskesita.test\"') where clave = 'contacto'"],
    ["tarifas_envio_desde_4", "update public.configuracion set valor = valor - 'fedex' where clave = 'tarifas_envio_desde_4'"],
    ["tiempos_entrega", "update public.configuracion set valor = jsonb_set(valor, '{acapulco}', '\"\"') where clave = 'tiempos_entrega'"],
    ["datos_bancarios", "update public.configuracion set valor = jsonb_set(valor, '{clabe}', '\"012180001234567890\"') where clave = 'datos_bancarios'"],
    // B2 T9 (A/H13): un producto activo sin país de origen (con la tienda apagada sí se puede).
    ["productos_sin_pais", `insert into public.productos (nombre, slug, precio_base, estado)
                            values ('QA encendido sin país', 'qa-encendido-sin-pais', 100, 'activo')`],
    ["terminos", `insert into public.terminos_versiones (version, texto, sha256, incluye_pena_l2, publicado_en)
                  values ('999.1', 'Vigentes desde el [FECHA DE PUBLICACIÓN]', encode(extensions.digest('x', 'sha256'), 'hex'),
                          true, now() + interval '1 second')`],
    // B6 T7 (D/H07): sin el Aviso de privacidad publicado la tienda muestra el viejo.
    ["aviso_privacidad", "delete from public.configuracion where clave = 'legal_aviso_privacidad'"],
    // B7 T9 (M12): sin los días inhábiles de los próximos meses, los plazos en días hábiles se cuentan mal.
    ["festivos: carga los días inhábiles del año siguiente (public.dias_inhabiles)",
     "delete from public.dias_inhabiles where fecha > current_date"],
  ];

  it.each(COMPUERTAS)("sin «%s» no enciende y no cambia nada", async (nombre, romper) => {
    await enTransaccion(async (c) => {
      await prepararCompuertas(c);
      await c.query(romper);
      const antes = await huella(c);
      const error = await errorSql(c, ACTIVAR);
      expect(error ?? "").toMatch(/^ENCENDIDO_BLOQUEADO: /);
      const faltas = error!.replace(/^ENCENDIDO_BLOQUEADO: /, "").split(" · ");
      expect(faltas).toHaveLength(1);
      expect(faltas[0].startsWith(nombre)).toBe(true);
      expect(await huella(c)).toEqual(antes);
    });
  });

  // Mismas notas que pendientesDelBorrador (tests/unit/config-fase3.test.ts): no empiezan con
  // 2+ MAYÚSCULAS y la compuerta de SQL las dejaba pasar.
  const NOTAS_PENDIENTES = [
    "[Con la VARIANTE B de la cláusula 6.9, se agrega…]",
    "[El abogado decide si hace falta una casilla.]",
    "[Dueña: confirmar el domicilio]",
    "[Borrador: revisar con el contador]",
    "[se quita si el abogado lo rechaza]",
    "[RFC]",
  ];
  it.each(NOTAS_PENDIENTES)("Términos con la nota %s no enciende y no cambia nada", async (nota) => {
    await enTransaccion(async (c) => {
      await prepararCompuertas(c);
      await c.query(
        `insert into public.terminos_versiones (version, texto, sha256, incluye_pena_l2, publicado_en)
         values ('999.1', $1, encode(extensions.digest('x', 'sha256'), 'hex'), true, now() + interval '1 second')`,
        [`Cláusula 6.\n${nota}\nFin.`],
      );
      const antes = await huella(c);
      const error = await errorSql(c, ACTIVAR);
      expect(error ?? "").toMatch(/^ENCENDIDO_BLOQUEADO: terminos con texto entre corchetes pendiente: /);
      expect(error).toContain(nota.slice(0, 20));
      expect(await huella(c)).toEqual(antes);
    });
  });

  it("Términos con corchetes que no son notas (enlaces, referencias) sí dejan encender", async () => {
    await enTransaccion(async (c) => {
      await prepararCompuertas(c);
      await c.query(
        `insert into public.terminos_versiones (version, texto, sha256, incluye_pena_l2, publicado_en)
         values ('999.1', $1, encode(extensions.digest('x', 'sha256'), 'hex'), true, now() + interval '1 second')`,
        [
          "Consulta el [Aviso de privacidad](/legal/privacidad) y la cláusula [1]. " +
            "Aviso de privacidad, versión del 15 de enero de 2027.",
        ],
      );
      expect(await errorSql(c, ACTIVAR)).toBeNull();
      expect(await estaActiva(c)).toBe(true);
    });
  });

  // B6 T7: la compuerta del aviso es la función de la 0050; sin ella lo dice, y lo demás se revisa igual.
  it("sin la 0050 no enciende: aviso_privacidad pide aplicarla", async () => {
    await enTransaccion(async (c) => {
      await prepararCompuertas(c);
      await c.query("drop function public.pendientes_aviso_privacidad(boolean)");
      const antes = await huella(c);
      expect(await errorSql(c, ACTIVAR)).toBe("ENCENDIDO_BLOQUEADO: aviso_privacidad: falta aplicar la migración 0050");
      expect(await huella(c)).toEqual(antes);
    });
  });

  it("aviso con otra fecha, con corchetes o con copias de seguridad no enciende", async () => {
    for (const [aviso, falta] of [
      ["Vigente desde el 16 de enero de 2027", "aviso_privacidad: debe decir «Vigente desde el 15 de enero de 2027»"],
      ["Vigente desde el 15 de enero de 2027. [NOMBRE COMERCIAL]", "aviso_privacidad: tiene texto entre corchetes del borrador: [NOMBRE COMERCIAL]"],
      ["Vigente desde el 15 de enero de 2027. Copias de seguridad: cifradas.", "aviso_privacidad: menciona copias de seguridad"],
    ]) {
      await enTransaccion(async (c) => {
        await prepararCompuertas(c);
        await c.query(
          "update public.configuracion set valor = jsonb_build_object('contenido', $1::text) where clave = 'legal_aviso_privacidad'",
          [aviso],
        );
        const error = await errorSql(c, ACTIVAR);
        expect(error ?? "", aviso).toMatch(/^ENCENDIDO_BLOQUEADO: /);
        const faltas = error!.replace(/^ENCENDIDO_BLOQUEADO: /, "").split(" · ");
        expect(faltas, aviso).toHaveLength(1);
        expect(faltas[0].startsWith(falta), faltas[0]).toBe(true);
        expect(await estaActiva(c)).toBe(false);
      });
    }
  });

  // D/H05: el número se compara por sus últimos 10 dígitos (el WhatsApp lleva la lada 52 para wa.me)
  // y el correo sin mayúsculas.
  it("contacto_proveedor: el WhatsApp debe ser el teléfono del proveedor, con o sin lada y espacios", async () => {
    await enTransaccion(async (c) => {
      await prepararCompuertas(c);
      const contacto = (v: Record<string, string>) =>
        c.query("update public.configuracion set valor = valor || $1::jsonb where clave = 'contacto'", [
          JSON.stringify(v),
        ]);
      await contacto({ whatsapp: "+52 744 111 2222" });
      const error = await errorSql(c, ACTIVAR);
      expect(error ?? "").toMatch(/^ENCENDIDO_BLOQUEADO: contacto_proveedor: .*WhatsApp/);
      expect(error).not.toContain(" · ");
      expect(error).not.toMatch(/correo/);

      await contacto({ whatsapp: "+52 1 (744) 000-0000", email: "QA-Tienda@Saskesita.test" });
      expect(await errorSql(c, ACTIVAR)).toBeNull();
      expect(await estaActiva(c)).toBe(true);
    });
  });

  // B7 T9 (M12): cuentan los oficiales (fijo); un día propio de la administradora (agregar_dia_inhabil)
  // no carga el año. Con los oficiales hasta 179 días no enciende; hasta 181, sí.
  it("festivos: solo cuentan los oficiales y bastan 180 días", async () => {
    await enTransaccion(async (c) => {
      await prepararCompuertas(c);
      await c.query("delete from public.dias_inhabiles where fecha > current_date");
      await c.query(
        `insert into public.dias_inhabiles (fecha, motivo, fijo)
         values (current_date + 179, 'Oficial de prueba (B7 T9)', true),
                (current_date + 400, 'Vacaciones de prueba (B7 T9)', false)`,
      );
      expect(await errorSql(c, ACTIVAR)).toBe(
        "ENCENDIDO_BLOQUEADO: festivos: carga los días inhábiles del año siguiente (public.dias_inhabiles)",
      );
      expect(await estaActiva(c)).toBe(false);
      await c.query(
        "insert into public.dias_inhabiles (fecha, motivo, fijo) values (current_date + 181, 'Oficial de prueba (B7 T9)', true)",
      );
      expect(await errorSql(c, ACTIVAR)).toBeNull();
      expect(await estaActiva(c)).toBe(true);
    });
  });

  it("sin fecha estimada en una preventa no enciende (preventas_sin_fecha)", async () => {
    await enTransaccion(async (c) => {
      await prepararCompuertas(c);
      // En producción el encendido va antes de la 0040, cuyo CHECK ya no deja una preventa sin fecha;
      // aquí se quita dentro de la transacción (se deshace) para probar la compuerta.
      await c.query("alter table public.productos drop constraint if exists chk_productos_preventa_fecha");
      await c.query("update public.productos set fecha_estimada_llegada = null where id = $1", [preventa.productoId]);
      const error = await errorSql(c, ACTIVAR);
      expect(error ?? "").toMatch(/^ENCENDIDO_BLOQUEADO: preventas_sin_fecha: 1 /);
      expect(await estaActiva(c)).toBe(false);
    });
  });

  it("productos activos sin país no encienden (productos_sin_pais, A/H13)", async () => {
    await enTransaccion(async (c) => {
      await prepararCompuertas(c);
      await c.query("update public.productos set pais_origen = null where id = $1", [preventa.productoId]);
      const error = await errorSql(c, ACTIVAR);
      expect(error ?? "").toMatch(/^ENCENDIDO_BLOQUEADO: .*productos_sin_pais: 1 /);
      expect(await estaActiva(c)).toBe(false);
    });
  });

  it("es re-ejecutable: no mueve activado_en y vuelve a quitar los permisos", async () => {
    await enTransaccion(async (c) => {
      await prepararCompuertas(c);
      expect(await errorSql(c, ACTIVAR)).toBeNull();
      const leer = async () =>
        (await c.query<{ v: unknown }>("select valor as v from public.configuracion where clave = 'pedido_confiable'"))
          .rows[0].v;
      const primero = await leer();
      // Alguien re-aplicó la 0036, que vuelve a dar crear_pedido a anon (3b).
      await c.query("grant execute on function public.crear_pedido(jsonb) to anon, authenticated");
      expect(await errorSql(c, ACTIVAR)).toBeNull();
      expect(await leer()).toEqual(primero);
      expect((await huella(c)).permisos["public.crear_pedido(jsonb)|anon"]).toBe(false);
    });
  });
});

describe.skipIf(!ACTIVA)("0036_desactivar.sql", () => {
  const ACTIVAR = leerSql("supabase/snippets/0036_activar.sql");
  const DESACTIVAR = leerSql("supabase/reversa/0036_desactivar.sql");

  it("después de encender, deja permisos, políticas y banderas como estaban", async () => {
    await enTransaccion(async (c) => {
      await prepararCompuertas(c);
      const antes = await huella(c);
      expect(antes.activo).toBe(false);
      expect(await errorSql(c, ACTIVAR)).toBeNull();
      expect(await huella(c)).not.toEqual(antes);
      expect(await errorSql(c, DESACTIVAR)).toBeNull();
      expect(await huella(c)).toEqual(antes);
    });
  });

  it("con la tienda apagada no cambia nada (re-ejecutable)", async () => {
    await enTransaccion(async (c) => {
      const antes = await huella(c);
      expect(await errorSql(c, DESACTIVAR)).toBeNull();
      expect(await errorSql(c, DESACTIVAR)).toBeNull();
      expect(await huella(c)).toEqual(antes);
    });
  });
});

describe.skipIf(!ACTIVA)("anunciar_enlaces.sql", () => {
  const ACTIVAR = leerSql("supabase/snippets/0036_activar.sql");
  const ANUNCIAR = leerSql("supabase/snippets/anunciar_enlaces.sql");
  const corte = new Date(Date.now() - 60_000);
  let real: PedidoPrueba;
  let demo: PedidoPrueba;

  beforeAll(async () => {
    real = await crearPedidoPrueba();
    demo = await crearPedidoPrueba();
  });

  function conParametros(excluir: string[]): string {
    const sql = ANUNCIAR.replace(/v_corte\s+timestamptz := null;/, `v_corte timestamptz := '${corte.toISOString()}';`).replace(
      /v_excluir\s+text\[\]\s+:= '\{\}';/,
      `v_excluir text[] := '{${excluir.join(",")}}';`,
    );
    expect(sql).not.toBe(ANUNCIAR);
    return sql;
  }

  async function enlaces(c: Client) {
    return (
      await c.query<{ numero: string; pendiente: boolean; ultimo_error: string | null }>(
        `select pe.numero, (a.descartado_en is null and a.enviado_en is null) as pendiente, a.ultimo_error
           from public.avisos a join public.pedidos pe on pe.id = a.pedido_id
          where a.tipo = 'enlace_pedido' and pe.id = any($1::uuid[])
          order by pe.numero`,
        [[real.id, demo.id]],
      )
    ).rows;
  }

  it("encola un enlace por pedido abierto, descarta los de demostración y no duplica", async () => {
    await enTransaccion(async (c) => {
      await prepararCompuertas(c);
      expect(await errorSql(c, ACTIVAR)).toBeNull();
      const sql = conParametros([demo.numero]);
      expect(await errorSql(c, sql)).toBeNull();
      const esperado = [
        { numero: real.numero, pendiente: true, ultimo_error: null },
        { numero: demo.numero, pendiente: false, ultimo_error: "demostracion" },
      ].sort((x, y) => x.numero.localeCompare(y.numero));
      expect(await enlaces(c)).toEqual(esperado);
      expect(await errorSql(c, sql)).toBeNull();
      expect(await enlaces(c)).toEqual(esperado);
    });
  });

  it("sin corte o con la tienda apagada no encola nada", async () => {
    await enTransaccion(async (c) => {
      expect(await errorSql(c, ANUNCIAR)).toMatch(/FALTA_CORTE/);
      expect(await errorSql(c, conParametros([]))).toMatch(/TIENDA_APAGADA/);
      expect(await enlaces(c)).toEqual([]);
    });
  });
});
