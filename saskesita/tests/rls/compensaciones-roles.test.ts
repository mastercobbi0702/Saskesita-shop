/**
 * RLS · roles de 3e. Las RPC de panel las ejecuta authenticated pero revisan
 * el rol adentro: la clienta y almacén reciben ROL_INSUFICIENTE; la auxiliar
 * solo cancela, registra y recibe devoluciones; el dinero es de la
 * administradora. Tablas: compensaciones y cuentas solo la administradora;
 * devoluciones también la auxiliar.
 * Se SALTA sin Supabase local.
 */
import { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { admin, anonimo, crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { DB_URL } from "../helpers/limpieza";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";
import { codigoDe, compensacionesDe, datos, idDeDevolucion, entregar, enviar, pagar, pedir } from "../helpers/compensaciones";

const HAY_DB = credencialesPresentes();
const NADA = "00000000-0000-0000-0000-000000000000";
const HACE_UN_MINUTO = () => new Date(Date.now() - 60_000).toISOString();

const SERVIDOR_3E = [
  "solicitar_codigo_cancelacion", "cancelar_por_clienta", "solicitar_devolucion", "confirmar_recibido",
  "solicitar_codigo_confirmacion", "elegir_compensacion", "reclamar_credito_pendiente",
];

/** Argumentos válidos en tipo; con NADA, ninguna escribe nada. */
const SOLO_ADMINISTRADORA: Record<string, () => Record<string, unknown>> = {
  registrar_eleccion_compensacion: () => ({
    p_id: NADA, p_opcion: "credito", p_clabe: null, p_titular: null, p_banco: null,
    p_telefono_coincide: true, p_nota: "Prueba de roles 3e",
  }),
  marcar_compensacion_transferida: () => ({ p_id: NADA, p_referencia: "SPEI-0000", p_ruta: null }),
  reabrir_compensacion: () => ({ p_id: NADA, p_motivo: "Prueba de roles 3e" }),
  cancelar_compensacion: () => ({ p_id: NADA, p_nota: "Prueba de roles 3e" }),
  // B4 T8 (0048 §5.3, C/H5): la bonificación aparte sustituye a registrar_bonificacion (borrada).
  registrar_bonificacion_pedido: () => ({
    p_pedido_id: NADA, p_supuesto: "entrega_tardia", p_monto: 10,
    p_reclamado_en: HACE_UN_MINUTO(), p_nota: "Prueba de roles B4",
  }),
  registrar_compensacion_manual: () => ({
    p_pedido_id: NADA, p_causa: "cancelacion_con_pago", p_monto_de_pago: 10,
    p_opciones: ["reembolso"], p_nota: "Prueba de roles 3e",
  }),
  rechazar_devolucion: () => ({ p_devolucion_id: NADA, p_motivo: "incompleta", p_nota: "Prueba de roles 3e" }),
};

const PERSONAL: Record<string, () => Record<string, unknown>> = {
  cancelar_por_clienta_panel: () => ({
    p_pedido_id: NADA, p_origen: "whatsapp", p_avisado_en: HACE_UN_MINUTO(),
    p_telefono_coincide: true, p_nota: "Prueba de roles 3e",
  }),
  registrar_devolucion_panel: () => ({
    p_pedido_id: NADA, p_tipo: "defecto", p_origen: "whatsapp", p_avisado_en: HACE_UN_MINUTO(),
    p_item_ids: null, p_nota: "Prueba de roles 3e",
  }),
  marcar_devolucion_enviada: () => ({ p_devolucion_id: NADA, p_guia: null, p_enviado_en: null }),
  marcar_devolucion_recibida: () => ({ p_devolucion_id: NADA, p_nota: "Prueba de roles 3e" }),
};

const PANEL = { ...SOLO_ADMINISTRADORA, ...PERSONAL };

describe.skipIf(!HAY_DB)("RLS · roles de compensaciones y devoluciones (3e)", () => {
  const c = new Client({ connectionString: DB_URL });
  let jefa: UsuarioPrueba;
  let auxiliar: UsuarioPrueba;
  let almacen: UsuarioPrueba;
  let clienta: UsuarioPrueba;

  beforeAll(async () => {
    await c.connect();
    await asegurarConfig();
    jefa = await crearAdmin();
    auxiliar = await crearAdmin("auxiliar");
    almacen = await crearAdmin("almacen");
    clienta = await crearUsuario();
  }, 120_000);

  afterAll(async () => {
    await c.end();
    await limpiarTodo();
  }, 120_000);

  it("existen las 7 de servidor y las 11 de panel; las de panel: authenticated sí, anon no", async () => {
    const nombres = [...SERVIDOR_3E, ...Object.keys(PANEL)];
    const { rows } = await c.query<{ proname: string; anon: boolean; aut: boolean; srv: boolean }>(
      `select p.proname,
              has_function_privilege('anon', p.oid, 'execute') as anon,
              has_function_privilege('authenticated', p.oid, 'execute') as aut,
              has_function_privilege('service_role', p.oid, 'execute') as srv
         from pg_proc p
        where p.pronamespace = 'public'::regnamespace and p.proname = any($1)`,
      [nombres],
    );
    expect(rows.map((r) => r.proname).sort()).toEqual([...nombres].sort());
    expect(rows.filter((r) => r.proname in PANEL && (r.anon || !r.aut))).toEqual([]);
    expect(rows.filter((r) => SERVIDOR_3E.includes(r.proname) && (r.anon || r.aut || !r.srv))).toEqual([]);
  });

  it("anon no ejecuta ninguna de panel", async () => {
    for (const [fn, args] of Object.entries(PANEL)) {
      const r = await anonimo().rpc(fn, args());
      expect(r.error?.message ?? "", fn).toMatch(/permission denied/i);
    }
  });

  it("la clienta y almacén reciben ROL_INSUFICIENTE en todas las de panel", async () => {
    for (const quien of [clienta, almacen]) {
      for (const [fn, args] of Object.entries(PANEL)) {
        expect(codigoDe(await quien.sb.rpc(fn, args())), fn).toBe("ROL_INSUFICIENTE");
      }
    }
  }, 60_000);

  it("la auxiliar: no toca el dinero, pero sí cancela, registra y recibe devoluciones", async () => {
    for (const [fn, args] of Object.entries(SOLO_ADMINISTRADORA)) {
      expect(codigoDe(await auxiliar.sb.rpc(fn, args())), fn).toBe("ROL_INSUFICIENTE");
    }
    for (const [fn, args] of Object.entries(PERSONAL)) {
      const r = await auxiliar.sb.rpc(fn, args());
      expect(codigoDe(r), fn).not.toBe("ROL_INSUFICIENTE");
      expect(r.error?.message ?? "", fn).not.toMatch(/permission denied|schema cache/i);
    }
  }, 60_000);

  it("compensaciones y cuentas: solo la administradora; devoluciones: también la auxiliar", async () => {
    const u = await crearUsuario();
    const p = await pedir([{ precio: 400 }], { clienta: u });
    await pagar(jefa, p.pagoId);
    datos(await admin().rpc("cancelar_por_clienta", {
      p_numero: p.numero, p_token: null, p_auth_uid: u.userId, p_codigo: null, p_item_ids: null,
    }));
    const [comp] = await compensacionesDe(p.id);
    datos(await jefa.sb.rpc("registrar_eleccion_compensacion", {
      p_id: comp.id, p_opcion: "reembolso", p_clabe: "012180001234567899", p_titular: "Ana Pérez López",
      p_banco: "BBVA", p_telefono_coincide: true, p_nota: "Por WhatsApp (prueba de roles 3e)",
    }));

    const q = await pedir([{ precio: 300 }], { clienta: u });
    await pagar(jefa, q.pagoId);
    await enviar(q.id);
    await entregar(q.id);
    const dev = idDeDevolucion(await auxiliar.sb.rpc("registrar_devolucion_panel", {
      p_pedido_id: q.id, p_tipo: "defecto", p_origen: "whatsapp", p_avisado_en: HACE_UN_MINUTO(),
      p_item_ids: null, p_nota: "Llegó rota (prueba de roles 3e)",
    }));

    const filas = async (quien: UsuarioPrueba | null, tabla: string, col: string, id: string) => {
      const { data } = await (quien ? quien.sb : anonimo()).from(tabla).select(col).eq(col, id);
      return (data ?? []).length;
    };

    expect(await filas(jefa, "compensaciones", "id", comp.id)).toBe(1);
    expect(await filas(jefa, "compensacion_cuentas", "compensacion_id", comp.id)).toBe(1);
    expect(await filas(jefa, "devoluciones", "id", dev)).toBe(1);
    expect(await filas(auxiliar, "devoluciones", "id", dev)).toBe(1);
    for (const quien of [auxiliar, almacen, u, null]) {
      expect(await filas(quien, "compensaciones", "id", comp.id)).toBe(0);
      expect(await filas(quien, "compensacion_cuentas", "compensacion_id", comp.id)).toBe(0);
    }
    for (const quien of [almacen, u, null]) {
      expect(await filas(quien, "devoluciones", "id", dev)).toBe(0);
    }
  }, 120_000);

  // B4 T2 (0048 §2.3–§2.4, D11): el paquete por volver lo registra quien lo recibe, también almacén.
  describe("B4 T2 · «Paquete por volver»: administradora, auxiliar y almacén", () => {
    const REGRESO: Record<string, () => Record<string, unknown>> = {
      registrar_regreso_paquete: () => ({ p_pedido_id: NADA, p_volvio: true, p_nota: "Prueba de roles B4" }),
      paquetes_por_volver: () => ({}),
    };

    it("existen; authenticated sí, anon no", async () => {
      const { rows } = await c.query<{ proname: string; anon: boolean; aut: boolean }>(
        `select p.proname,
                has_function_privilege('anon', p.oid, 'execute') as anon,
                has_function_privilege('authenticated', p.oid, 'execute') as aut
           from pg_proc p
          where p.pronamespace = 'public'::regnamespace and p.proname = any($1)`,
        [Object.keys(REGRESO)],
      );
      expect(rows.map((r) => r.proname).sort()).toEqual(Object.keys(REGRESO).sort());
      expect(rows.filter((r) => r.anon || !r.aut)).toEqual([]);
    });

    it("anon no las ejecuta y la clienta recibe ROL_INSUFICIENTE", async () => {
      for (const [fn, args] of Object.entries(REGRESO)) {
        expect((await anonimo().rpc(fn, args())).error?.message ?? "", fn).toMatch(/permission denied/i);
        expect(codigoDe(await clienta.sb.rpc(fn, args())), fn).toBe("ROL_INSUFICIENTE");
      }
    });

    it("administradora, auxiliar y almacén sí pasan el rol", async () => {
      for (const quien of [jefa, auxiliar, almacen]) {
        for (const [fn, args] of Object.entries(REGRESO)) {
          const r = await quien.sb.rpc(fn, args());
          expect(codigoDe(r), fn).not.toBe("ROL_INSUFICIENTE");
          expect(r.error?.message ?? "", fn).not.toMatch(/permission denied|schema cache/i);
        }
        expect(codigoDe(await quien.sb.rpc("registrar_regreso_paquete", REGRESO.registrar_regreso_paquete()))).toBe(
          "PEDIDO_INEXISTENTE",
        );
      }
    }, 60_000);
  });

  // B4 T4 (0048 §4.1–§4.3, C/H3): el descuento por daño es dinero: solo la administradora.
  // El cuerpo común (_recibir_devolucion) no lo ejecuta nadie desde fuera.
  describe("B4 T4 · descuento por daño: solo la administradora; _recibir_devolucion de nadie", () => {
    const conDescuento = () => ({
      p_devolucion_id: NADA, p_descuento: 10, p_motivo: "Rayón profundo (prueba de roles B4)",
      p_fotos: [`${NADA}/${NADA}.jpg`], p_nota: "Prueba de roles B4",
    });

    it("recibir_devolucion_con_descuento: authenticated sí, anon no; _recibir_devolucion: nadie", async () => {
      const { rows } = await c.query<{ proname: string; anon: boolean; aut: boolean; srv: boolean }>(
        `select p.proname,
                has_function_privilege('anon', p.oid, 'execute') as anon,
                has_function_privilege('authenticated', p.oid, 'execute') as aut,
                has_function_privilege('service_role', p.oid, 'execute') as srv
           from pg_proc p
          where p.pronamespace = 'public'::regnamespace
            and p.proname in ('recibir_devolucion_con_descuento', '_recibir_devolucion')
          order by p.proname`,
      );
      // Como las demás del panel (R3), la pública conserva el execute de service_role; adentro
      // sin sesión de panel da ROL_INSUFICIENTE.
      expect(rows).toMatchObject([
        { proname: "_recibir_devolucion", anon: false, aut: false, srv: false },
        { proname: "recibir_devolucion_con_descuento", anon: false, aut: true },
      ]);
    });

    it("anon no la ejecuta; la clienta, almacén y la auxiliar reciben ROL_INSUFICIENTE; la administradora pasa", async () => {
      expect((await anonimo().rpc("recibir_devolucion_con_descuento", conDescuento())).error?.message ?? "").toMatch(
        /permission denied/i,
      );
      for (const quien of [clienta, almacen, auxiliar]) {
        expect(codigoDe(await quien.sb.rpc("recibir_devolucion_con_descuento", conDescuento()))).toBe(
          "ROL_INSUFICIENTE",
        );
      }
      expect(codigoDe(await jefa.sb.rpc("recibir_devolucion_con_descuento", conDescuento()))).toBe(
        "DEVOLUCION_NO_RECIBIBLE",
      );
    }, 60_000);

    it("_recibir_devolucion no se llama por la API, ni con la llave de servicio", async () => {
      const args = {
        p_devolucion_id: NADA, p_nota: "Prueba de roles B4", p_punto_entrega: null, p_descuento: null,
        p_motivo: null, p_fotos: null, p_reingresar: true,
      };
      for (const sb of [jefa.sb, admin()]) {
        expect((await sb.rpc("_recibir_devolucion", args)).error?.message ?? "").toMatch(/permission denied/i);
      }
    });
  });
});
