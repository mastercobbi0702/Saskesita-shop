/**
 * 3a · Configuración de 0036 (spec pedido confiable §2.1 «Configuración»;
 * A.5; mapa §3.4) y las validaciones de los datos de la dueña.
 *
 * Los datos de la dueña (proveedor, tarifas desde 4 piezas, tiempos de entrega,
 * correos de la tienda) nacen VACÍOS: los exige el encendido (3k), nunca el código.
 * Lo que cambia configuración corre en enTransaccion (las suites van en paralelo).
 * Se SALTA sin Supabase local.
 */
import { describe, expect, it } from "vitest";
import { anonimo } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { consultaPg, enTransaccion } from "../helpers/pedido-confiable";

const HAY_DB = credencialesPresentes();

const PLAZOS = {
  transferencia_horas: 48,
  recordatorio_horas_antes: 24,
  reintento_horas: 48,
  contra_entrega_horas: 72,
  mercadopago_horas: 24,
  liquidar_dias: 7,
  recordatorio_liquidar_horas_antes: 48,
  gracia_liquidar_dias: 3,
  tardio_dias: 7,
  retraso_dias: 90,
  llegada_sin_fecha_dias: 60,
  enlace_dias: 30,
  codigo_minutos: 15,
  max_en_revision: 3,
  max_comprobantes: 8,
  max_rechazos: 3,
  subidas_dia_pago: 6,
  cuota_mb_dia: 300,
  cuota_subidas_dia: 400,
  devolucion_envio_dias_habiles: 10,
  reembolso_dias_habiles: 5,
  retraso_oferta_dias_habiles: 3,
  pena_preventa_tope: "todo_lo_adelantado",
  envio_extra_lo_paga_clienta: true,
  // 0047 (B3 T1, D2): sin intentos, espera después de vencer el plazo antes de cancelar sola.
  sin_intentos_espera_horas: 72,
};

const CLAVES: Record<string, unknown> = {
  pedido_confiable: { activo: false, activado_en: null },
  plazos: PLAZOS,
  preventa_no_liquidada: "saldo_a_favor",
  preventa_no_liquidada_legado: "saldo_a_favor",
  tarifas_envio_desde_4: {},
  proveedor: {},
  tiempos_entrega: { paqueteria: {}, acapulco: "" },
  avisos: { pausado: false, correos_tienda: [] },
  compensaciones_preventa: { bono_activo: false, bono_pct: 10, detector_retraso_activo: false },
  horario_atencion: { texto: "lunes a viernes de 11:00 a 17:00 (hora del Centro)" },
  mostrar_agotados: true,
  mercadopago: { activo: false },
  banderas_legales: { consentimiento_expreso_clabe: false, revocacion_descuenta_envio: false },
};

/** Datos completos de ejemplo (no son los de la dueña). */
const PROVEEDOR_COMPLETO = {
  nombre_comercial: "Tienda de Prueba",
  tipo_persona: "fisica",
  titular_o_razon_social: "Persona de Prueba",
  rfc: "PEPR800101AB1",
  domicilio: {
    calle: "Calle Uno",
    numero: "10",
    colonia: "Centro",
    cp: "39300",
    municipio: "Acapulco de Juárez",
    estado: "Guerrero",
  },
  telefono: "744 000 0000",
  correo: "contacto@ejemplo.test",
};

describe.skipIf(!HAY_DB)("3a · configuración de 0036", () => {
  it("siembra las claves de mapa §3.4 con su valor inicial (datos de la dueña vacíos)", async () => {
    const filas = await consultaPg<{ clave: string; valor: unknown }>(
      "select clave, valor from public.configuracion where clave = any ($1)",
      [Object.keys(CLAVES)],
    );
    const valor = Object.fromEntries(filas.map((f) => [f.clave, f.valor]));
    expect(valor).toEqual(CLAVES);
  });

  it("_plazo lee la sub-clave de plazos", async () => {
    const [r] = await consultaPg<{ t: string; x: string | null }>(
      "select public._plazo('transferencia_horas') as t, public._plazo('no_existe') as x",
    );
    expect(Number(r.t)).toBe(48);
    expect(r.x).toBeNull();
  });

  it("obtener_config_publica (anon) conserva lo de hoy y agrega lo de la fase 3", async () => {
    const { data, error } = await anonimo().rpc("obtener_config_publica");
    expect(error, error?.message).toBeNull();
    const c = data as Record<string, unknown>;
    for (const k of ["tarifas_envio", "umbral_envio_gratis", "datos_bancarios", "contacto"]) {
      expect(c, k).toHaveProperty(k);
    }
    expect(c.plazos_publicos).toEqual({
      transferencia_horas: 48,
      contra_entrega_horas: 72,
      liquidar_dias: 7,
      gracia_liquidar_dias: 3,
      devolucion_dias_habiles: 5,
      reembolso_dias_habiles: 5,
    });
    expect(c.horario_atencion).toEqual(CLAVES.horario_atencion);
    expect(c.proveedor).toEqual({});
    expect(c.tiempos_entrega).toEqual(CLAVES.tiempos_entrega);
    expect(c.tarifas_envio_desde_4).toEqual({});
    expect(c.mostrar_agotados).toBe(true);
    expect(c.preventa_no_liquidada).toBe("saldo_a_favor");
    expect(c.preventa_no_liquidada_legado).toBe("saldo_a_favor");
    expect(c.pena_preventa_tope).toBe("todo_lo_adelantado");
    expect(c.banderas_legales).toEqual({ consentimiento_expreso_clabe: false, revocacion_descuenta_envio: false });
    expect(c.pedido_confiable_activo).toBe(false);
    expect(c.avisos_activos).toBe(false);
    expect(c.mercadopago_activo).toBe(false);
    expect(c).toHaveProperty("terminos_version_vigente");
    // Nunca expone claves internas.
    for (const k of ["plazos", "avisos", "compensaciones_preventa", "textos_legales"]) {
      expect(c, k).not.toHaveProperty(k);
    }
  });

  it("avisos_activos = tienda encendida y avisos sin pausa; la versión vigente es la más reciente", async () => {
    await enTransaccion(async (c) => {
      await c.query(
        "update public.configuracion set valor = jsonb_set(valor, '{activo}', 'true') where clave in ('pedido_confiable','mercadopago')",
      );
      await c.query(
        `insert into public.terminos_versiones (version, publicado_en, texto, sha256, incluye_pena_l2)
         values ('950.0', now() + interval '1 minute', 'texto', repeat('a', 64), false)`,
      );
      let { rows } = await c.query("select public.obtener_config_publica() as c");
      expect(rows[0].c.pedido_confiable_activo).toBe(true);
      expect(rows[0].c.avisos_activos).toBe(true);
      expect(rows[0].c.mercadopago_activo).toBe(true);
      expect(rows[0].c.terminos_version_vigente).toBe("950.0");
      await c.query("update public.configuracion set valor = jsonb_set(valor, '{pausado}', 'true') where clave = 'avisos'");
      ({ rows } = await c.query("select public.obtener_config_publica() as c"));
      expect(rows[0].c.avisos_activos).toBe(false);
    });
  });

  it("_clabe_valida usa el algoritmo de Banxico (mismo que validacion.ts)", async () => {
    const [r] = await consultaPg<Record<string, boolean>>(
      `select public._clabe_valida('032180000118359719') as banxico,
              public._clabe_valida('012180001234567890') as semilla,
              public._clabe_valida('00000000000000000') as corta,
              public._clabe_valida('0000000000000000000') as larga,
              public._clabe_valida('03218000011835971a') as letra,
              public._clabe_valida(null) as nula`,
    );
    expect(r).toEqual({ banxico: true, semilla: false, corta: false, larga: false, letra: false, nula: false });
  });

  it("_proveedor_completo exige todos los campos, RFC de 12 o 13 y CP de 5 dígitos", async () => {
    const casos: [string, unknown, boolean][] = [
      ["completo", PROVEEDOR_COMPLETO, true],
      ["persona moral (RFC de 12)", { ...PROVEEDOR_COMPLETO, tipo_persona: "moral", rfc: "TPR800101AB1" }, true],
      ["vacío", {}, false],
      ["sin RFC", { ...PROVEEDOR_COMPLETO, rfc: "" }, false],
      ["RFC corto", { ...PROVEEDOR_COMPLETO, rfc: "PEP800101" }, false],
      ["tipo de persona raro", { ...PROVEEDOR_COMPLETO, tipo_persona: "otra" }, false],
      ["CP de 4", { ...PROVEEDOR_COMPLETO, domicilio: { ...PROVEEDOR_COMPLETO.domicilio, cp: "3930" } }, false],
      ["sin colonia", { ...PROVEEDOR_COMPLETO, domicilio: { ...PROVEEDOR_COMPLETO.domicilio, colonia: " " } }, false],
      ["teléfono corto", { ...PROVEEDOR_COMPLETO, telefono: "744 000" }, false],
      ["correo sin arroba", { ...PROVEEDOR_COMPLETO, correo: "contacto.ejemplo.test" }, false],
    ];
    for (const [nombre, valor, esperado] of casos) {
      const [r] = await consultaPg<{ ok: boolean }>("select public._proveedor_completo($1::jsonb) as ok", [
        JSON.stringify(valor),
      ]);
      expect(r.ok, nombre).toBe(esperado);
    }
  });

  it("_tarifa_envio: de 1 a 3 piezas la normal, desde 4 la nueva; sin la nueva, la normal", async () => {
    await enTransaccion(async (c) => {
      await c.query(
        `update public.configuracion set valor = '{"estafeta": 200, "fedex": 250, "correos": 100}' where clave = 'tarifas_envio'`,
      );
      await c.query("update public.configuracion set valor = '{}' where clave = 'tarifas_envio_desde_4'");
      let { rows } = await c.query(
        "select public._tarifa_envio('estafeta', 3) as tres, public._tarifa_envio('estafeta', 4) as cuatro",
      );
      expect(rows[0]).toEqual({ tres: "200", cuatro: "200" });
      await c.query(
        `update public.configuracion set valor = '{"estafeta": 350, "fedex": 400, "correos": 150}' where clave = 'tarifas_envio_desde_4'`,
      );
      ({ rows } = await c.query(
        `select public._tarifa_envio('estafeta', 3) as tres, public._tarifa_envio('estafeta', 4) as cuatro,
                public._tarifa_envio('correos', 9) as nueve, public._tarifa_envio('fedex', 1) as una`,
      ));
      expect(rows[0]).toEqual({ tres: "200", cuatro: "350", nueve: "150", una: "250" });
    });
  });
});
