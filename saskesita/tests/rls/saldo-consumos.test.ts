/**
 * B2 T2 · 0046 · `saldo_consumos` (D/H03): qué saldo consumió cada pedido.
 *
 * - RLS encendida y sin políticas: solo la escriben y leen las funciones
 *   definer (crear_pedido y, desde T3, la reposición).
 * - anon y authenticated no tienen ningún privilegio; service_role solo lee.
 * - T3: los ayudantes de la reposición (`_reponer_saldo_usado` y
 *   `_asignar_saldo_usado`) no los ejecuta ningún rol de la API.
 *
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  admin,
  anonimo,
  crearUsuario,
  type UsuarioPrueba,
} from "../helpers/clientes";
import { darSaldo, pedir, type PedidoPrueba } from "../helpers/compensaciones";
import { credencialesPresentes } from "../helpers/entorno";
import { consultaPg } from "../helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const SIN_PERMISO = "42501";

describe.skipIf(!HAY_DB)(
  "0046 · saldo_consumos solo la leen las funciones y el servidor",
  () => {
    let clienta: UsuarioPrueba;
    let pedido: PedidoPrueba;

    beforeAll(async () => {
      await asegurarConfig();
      clienta = await crearUsuario();
      await darSaldo(clienta.clienteId!, 50);
      pedido = await pedir([{ precio: 120 }], {
        clienta,
        usarSaldo: true,
        metodo: "contra_entrega",
      });
    }, 120_000);
    afterAll(async () => {
      await limpiarTodo();
    }, 120_000);

    it("tiene RLS encendida y ninguna política", async () => {
      const [t] = await consultaPg<{ rls: boolean; politicas: string }>(
        `select c.relrowsecurity as rls,
              (select count(*) from pg_policies p
                where p.schemaname = 'public' and p.tablename = 'saldo_consumos')::text as politicas
         from pg_class c where c.oid = 'public.saldo_consumos'::regclass`,
      );
      expect(t).toEqual({ rls: true, politicas: "0" });
    });

    it("anon y authenticated no tienen privilegios; service_role solo lee", async () => {
      const filas = await consultaPg<{
        rol: string;
        priv: string;
        tiene: boolean;
      }>(
        `select r.rol, x.priv, has_table_privilege(r.rol, 'public.saldo_consumos', x.priv) as tiene
         from unnest(array['anon','authenticated','service_role']) as r(rol)
        cross join unnest(array['select','insert','update','delete','truncate','references','trigger']) as x(priv)
        order by 1, 2`,
      );
      const tiene = filas
        .filter((f) => f.tiene)
        .map((f) => `${f.rol}:${f.priv}`);
      expect(tiene).toEqual(["service_role:select"]);
    });

    it("los ayudantes de la reposición no los ejecuta anon, authenticated ni service_role", async () => {
      const filas = await consultaPg<{
        fn: string;
        rol: string;
        puede: boolean;
      }>(
        `select f.fn, r.rol, has_function_privilege(r.rol, f.fn, 'execute') as puede
           from unnest(array['public._reponer_saldo_usado(uuid,uuid,numeric)',
                             'public._asignar_saldo_usado(uuid,numeric)']) as f(fn)
          cross join unnest(array['anon','authenticated','service_role']) as r(rol)
          order by 1, 2`,
      );
      expect(filas).toHaveLength(6);
      expect(filas.filter((f) => f.puede)).toEqual([]);
    });

    it("por la API, anon y la clienta reciben error de permiso; el servidor sí ve la fila", async () => {
      const anon = await anonimo().from("saldo_consumos").select("*").limit(1);
      expect(anon.error?.code, anon.error?.message).toBe(SIN_PERMISO);

      const propia = await clienta.sb
        .from("saldo_consumos")
        .select("*")
        .eq("pedido_id", pedido.id);
      expect(propia.error?.code, propia.error?.message).toBe(SIN_PERMISO);

      const servidor = await admin()
        .from("saldo_consumos")
        .select("monto")
        .eq("pedido_id", pedido.id);
      expect(servidor.error, servidor.error?.message).toBeNull();
      expect((servidor.data ?? []).map((f) => Number(f.monto))).toEqual([50]);

      const escribe = await admin()
        .from("saldo_consumos")
        .insert({ pedido_id: pedido.id, monto: 1 });
      expect(escribe.error?.code, escribe.error?.message).toBe(SIN_PERMISO);
    });
  },
);
