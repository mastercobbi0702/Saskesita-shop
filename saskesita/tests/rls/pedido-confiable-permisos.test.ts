/**
 * 3a · Permisos de las funciones que crea 3a en 0036 (mapa §3 «Convenciones»,
 * §3.2 y §3.3). [C] sin grant (tampoco service_role); [P] authenticated con su
 * revisión de rol adentro; las públicas, también anon.
 * Las Tareas 4 a 8 agregan sus funciones debajo de su comentario.
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAdmin, crearUsuario, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { comoUsuario, consultaPg, enTransaccion } from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();

type Permisos = { anon: boolean; authenticated: boolean; service_role: boolean };
const C: Permisos = { anon: false, authenticated: false, service_role: false };
const PANEL: Permisos = { anon: false, authenticated: true, service_role: true };
const PUBLICA: Permisos = { anon: true, authenticated: true, service_role: true };

const FUNCIONES_3A: [string, Permisos][] = [
  // Tarea 2
  ["public.version_esquema()", PUBLICA],
  ["public._solo_servidor()", C],
  ["public.es_personal(public.rol_admin[])", PANEL],
  ["public._config(text)", C],
  ["public._plazo(text)", C],
  ["public._descuadre_reservas(uuid[])", C],
  // Tarea 4
  ["public.obtener_config_publica()", PUBLICA],
  ["public._proveedor_completo(jsonb)", C],
  ["public._clabe_valida(text)", C],
  ["public._tarifa_envio(public.paqueteria,integer)", C],
  // Tarea 5
  ["public._fin_de_dia(timestamptz)", C],
  ["public._fin_de_mes(date)", C],
  ["public._vence_contra_entrega(timestamptz)", C],
  ["public.dias_habiles_entre(timestamptz,timestamptz,boolean)", PANEL],
  ["public._mas_dias_habiles(timestamptz,integer,boolean)", C],
  ["public.agregar_dia_inhabil(date,text)", PANEL],
  ["public.publicar_terminos(text,text,boolean)", PANEL],
  ["public.obtener_terminos(text)", PUBLICA],
  ["public._dias_inhabiles_fijos()", C],
  ["public._audit_dias_inhabiles()", C],
  ["public._terminos_inmutables()", C],
  // Tarea 6
  ["public._hash(text)", C],
  ["public._nuevo_token()", C],
  ["public._emitir_acceso(uuid,text)", C],
  ["public._acceso_pedido(text,text,uuid)", C],
  ["public._encolar_aviso(uuid,text,text,jsonb,text,timestamptz,timestamptz)", C],
  // Tarea 7
  ["public._saldos_monto_original()", C],
  ["public._bolsa(uuid)", C],
  ["public._compensaciones_tope()", C],
  ["public._crear_compensacion(uuid,text,text[],numeric,numeric,uuid,uuid[],text,text)", C],
  ["public._emitir_credito(uuid)", C],
  ["public._aprobar_pago_sin_monto(uuid)", C],
  // Tarea 8
  ["public._pagos_guarda()", C],
  ["public._pagos_sincroniza_comprobantes()", C],
  ["public._pedidos_origen_cancelacion()", C],
  ["public._pedidos_libera_apartados()", C],
  ["public._pedidos_escritura_directa()", C],
  ["public._inventario_reservado_directo()", C],
  ["public._clientes_identidad()", C],
  // Tarea 10 y 11
  ["public._comprobantes_antes_insertar()", C],
  ["public._comprobantes_despues_insertar()", C],
  ["public._comprobantes_inmutables()", C],
  ["public._relleno_0036(uuid[])", C],
  ["public._informe_0036(jsonb)", C],
];

describe.skipIf(!HAY_DB)("3a · permisos de las funciones de 0036", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;
  let almacen: UsuarioPrueba;
  let clienta: UsuarioPrueba;

  beforeAll(async () => {
    jefa = await crearAdmin();
    aux = await crearAdmin("auxiliar");
    almacen = await crearAdmin("almacen");
    clienta = await crearUsuario();
  }, 120_000);

  afterAll(async () => {
    await limpiarTodo();
  }, 120_000);

  it.each(FUNCIONES_3A)("%s", async (firma, esperado) => {
    const [r] = await consultaPg<Permisos>(
      `select has_function_privilege('anon', $1, 'execute') as anon,
              has_function_privilege('authenticated', $1, 'execute') as authenticated,
              has_function_privilege('service_role', $1, 'execute') as service_role`,
      [firma],
    );
    expect(r).toEqual(esperado);
  });

  it("es_personal distingue los roles del panel", async () => {
    const roles = async (u: UsuarioPrueba) =>
      enTransaccion(async (c) => {
        await comoUsuario(c, u.userId);
        const { rows } = await c.query(
          `select public.es_personal('{administradora}') as a,
                  public.es_personal('{administradora,auxiliar}') as b,
                  public.es_personal('{almacen}') as c`,
        );
        return rows[0];
      });
    expect(await roles(jefa)).toEqual({ a: true, b: true, c: false });
    expect(await roles(aux)).toEqual({ a: false, b: true, c: false });
    expect(await roles(almacen)).toEqual({ a: false, b: false, c: true });
    expect(await roles(clienta)).toEqual({ a: false, b: false, c: false });
  });

  it("_solo_servidor deja pasar a postgres (SQL Editor y pg_cron)", async () => {
    const [r] = await consultaPg<{ ok: string }>("select public._solo_servidor()::text as ok");
    expect(r.ok).toBe("");
  });
});
