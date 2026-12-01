/**
 * Fase 3f · RPC del panel para avisos y procesos (§3.6, §8 «Alertas»).
 * Corren por REST con sesiones reales de administradora, auxiliar y almacén.
 * Se SALTA sin Supabase local.
 */
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { credencialesPresentes } from "../helpers/entorno";
import { comoPostgres, comoUsuario } from "../helpers/pedido-confiable";
import { limpiarTodo } from "../helpers/siembra";
import { avisosSql, conectar, insertarAviso, sembrarPedido } from "../helpers/avisos-sql";

const hay = credencialesPresentes();
let c: Client;
let adm: UsuarioPrueba;
let aux: UsuarioPrueba;
let alm: UsuarioPrueba;
const sueltos: number[] = [];
const pedidos: string[] = [];

beforeAll(async () => {
  if (!hay) return;
  c = await conectar();
  [adm, aux, alm] = await Promise.all([crearAdmin("administradora"), crearAdmin("auxiliar"), crearAdmin("almacen")]);
});
afterAll(async () => {
  if (!hay) return;
  await c.query("delete from public.avisos where id = any($1::bigint[]) or pedido_id = any($2::uuid[])", [
    sueltos,
    pedidos,
  ]);
  await limpiarTodo();
  await c.end();
});

describe.skipIf(!hay)("salud_procesos", () => {
  it("la administradora ve jobs, avisos, pg_net, disparos e incidencias", async () => {
    const { data, error } = await adm.sb.rpc("salud_procesos");
    expect(error).toBeNull();
    expect(Object.keys(data).sort()).toEqual(
      ["activo", "avisos", "disparos", "incidencias", "jobs", "pausado", "pg_net"].sort(),
    );
    expect(data.jobs.map((j: { jobname: string }) => j.jobname)).toContain("liberar-reservas-saskesita");
    expect(typeof data.pg_net.worker_arriba).toBe("boolean");
  });

  it("la auxiliar no puede (ROL_INSUFICIENTE)", async () => {
    const { error } = await aux.sb.rpc("salud_procesos");
    expect(error?.message).toMatch(/ROL_INSUFICIENTE/);
  });
});

describe.skipIf(!hay)("alertas_panel", () => {
  it("marca un aviso pendiente de hace más de 30 minutos", async () => {
    const id = await insertarAviso(c, {
      pedidoId: null,
      tipo: "prueba",
      para: "tienda",
      enviarDesde: new Date(Date.now() - 40 * 60e3).toISOString(),
    });
    sueltos.push(id);
    const { data, error } = await aux.sb.rpc("alertas_panel");
    expect(error).toBeNull();
    const claves = data.alertas.map((a: { clave: string }) => a.clave);
    expect(claves).toContain("avisos_atrasados");
    expect(data.alertas.every((a: { nivel: string; texto: string }) => a.nivel === "rojo" && a.texto.length > 10)).toBe(true);
    expect(typeof data.por_revisar).toBe("number");
  });

  // Con el proveedor caído `marcar_aviso` deja los avisos fallidos en espera (enviar_desde futuro,
  // 5 min · 2^intentos): no cuentan como «vencidos», pero `sin_envios` debe encenderse igual.
  async function clavesConFallidoEnEspera(ultimoEnvioHaceHoras: number): Promise<string[]> {
    await c.query("begin");
    try {
      // Aislado y revertido: nada vencido ni enviado en las últimas 2 h salvo lo que siembra la prueba.
      await c.query("update public.avisos set descartado_en = now() where enviado_en is null and descartado_en is null");
      await c.query("update public.avisos set enviado_en = now() - interval '3 hours' where enviado_en > now() - interval '2 hours'");
      await insertarAviso(c, {
        pedidoId: null,
        tipo: "prueba",
        para: "tienda",
        enviadoEn: new Date(Date.now() - ultimoEnvioHaceHoras * 3600e3).toISOString(),
      });
      const fallido = await insertarAviso(c, {
        pedidoId: null,
        tipo: "prueba",
        para: "tienda",
        enviarDesde: new Date(Date.now() + 20 * 60e3).toISOString(),
      });
      await c.query("update public.avisos set ultimo_error = 'x', intentos = 3 where id = $1", [fallido]);
      await comoUsuario(c, aux.userId);
      const { rows } = await c.query("select public.alertas_panel() as r");
      return rows[0].r.alertas.map((a: { clave: string }) => a.clave);
    } finally {
      await comoPostgres(c);
      await c.query("rollback");
    }
  }

  it("sin_envios se enciende con avisos fallidos en espera y el último envío de hace más de 2 h", async () => {
    const claves = await clavesConFallidoEnEspera(3);
    expect(claves).toContain("sin_envios");
    expect(claves).not.toContain("avisos_atrasados");
  });

  it("sin_envios no se enciende si hubo un envío en las últimas 2 h", async () => {
    expect(await clavesConFallidoEnEspera(0.5)).not.toContain("sin_envios");
  });

  it("almacén no puede (ROL_INSUFICIENTE)", async () => {
    const { error } = await alm.sb.rpc("alertas_panel");
    expect(error?.message).toMatch(/ROL_INSUFICIENTE/);
  });
});

describe.skipIf(!hay)("enviar_aviso_prueba", () => {
  it("inmediata y programada; no la descarta el corte de la tienda apagada", async () => {
    const inm = await adm.sb.rpc("enviar_aviso_prueba", { p_programado: false });
    const prog = await adm.sb.rpc("enviar_aviso_prueba", { p_programado: true });
    expect(inm.error).toBeNull();
    expect(prog.error).toBeNull();
    sueltos.push(Number(inm.data), Number(prog.data));
    const { rows } = await c.query(
      "select id, tipo, para, datos, descartado_en, enviar_desde > now() as despues from public.avisos where id = any($1::bigint[]) order by id",
      [[inm.data, prog.data]],
    );
    expect(rows.map((r) => [r.tipo, r.para, r.descartado_en, r.despues])).toEqual([
      ["prueba", "tienda", null, false],
      ["prueba", "tienda", null, true],
    ]);
    expect(rows[1].datos).toEqual({ programado: true });
  });

  it("la auxiliar no puede", async () => {
    const { error } = await aux.sb.rpc("enviar_aviso_prueba", { p_programado: false });
    expect(error?.message).toMatch(/ROL_INSUFICIENTE/);
  });
});

describe.skipIf(!hay)("marcar_aviso_rebotado", () => {
  it("la auxiliar marca el rebote de un correo enviado; reglas de nota, estado y rol", async () => {
    const p = await sembrarPedido(c, { estado: "preventa_anticipo", renglones: [{ preventa: true }] });
    pedidos.push(p.id);
    const enviado = await insertarAviso(c, {
      pedidoId: p.id,
      tipo: "preventa_llego",
      enviadoEn: new Date().toISOString(),
    });
    const pendiente = await insertarAviso(c, { pedidoId: p.id, tipo: "recordatorio_liquidar" });

    const corta = await aux.sb.rpc("marcar_aviso_rebotado", { p_aviso_id: enviado, p_nota: "no" });
    expect(corta.error?.message).toMatch(/MOTIVO_INVALIDO/);
    const sinEnviar = await aux.sb.rpc("marcar_aviso_rebotado", {
      p_aviso_id: pendiente,
      p_nota: "La clienta dice que no le llegó",
    });
    expect(sinEnviar.error?.message).toMatch(/AVISO_NO_ENVIADO/);
    const almacen = await alm.sb.rpc("marcar_aviso_rebotado", {
      p_aviso_id: enviado,
      p_nota: "La clienta dice que no le llegó",
    });
    expect(almacen.error?.message).toMatch(/ROL_INSUFICIENTE/);

    const ok = await aux.sb.rpc("marcar_aviso_rebotado", {
      p_aviso_id: enviado,
      p_nota: "La clienta dice que no le llegó",
    });
    expect(ok.error).toBeNull();
    const fila = (await avisosSql(c, p.id)).find((a) => Number(a.id) === enviado)!;
    expect(fila.rebotado_en).not.toBeNull();
  });
});
