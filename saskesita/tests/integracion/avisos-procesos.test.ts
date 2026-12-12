/**
 * Fase 3f · procesos diarios (§3.7): resumen a la tienda, mantenimiento y el
 * disparo de pg_net hacia /api/avisos/procesar. Todo en una transacción que se
 * deshace (incluidos los secretos de Vault y la cola de pg_net).
 * Se SALTA sin Supabase local.
 */
import type { Client } from "pg";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { credencialesPresentes } from "../helpers/entorno";
import { conectar, fijarActivo, fijarConfig, insertarAviso, sembrarPedido } from "../helpers/avisos-sql";

const hay = credencialesPresentes();
let c: Client;

beforeAll(async () => {
  if (hay) c = await conectar();
});
afterAll(async () => {
  await c?.end();
});
beforeEach(async () => {
  if (!hay) return;
  await c.query("begin");
  await fijarActivo(c, true);
  await fijarConfig(c, "avisos", "pausado", false);
});
afterEach(async () => {
  if (hay) await c.query("rollback");
});

const hoyCentro = async () =>
  (await c.query<{ d: string }>("select ((now() at time zone 'America/Mexico_City')::date)::text as d")).rows[0].d;

describe.skipIf(!hay)("resumen_diario_tienda", () => {
  it("lista las contra entregas que vencen en 24 h y sale una vez al día", async () => {
    const hoy = await hoyCentro();
    await c.query("delete from public.avisos where clave_idem = $1", [`resumen:${hoy}`]);
    const p = await sembrarPedido(c, {
      metodo: "contra_entrega",
      paqueteria: null,
      pagos: [{ venceEn: new Date(Date.now() + 2 * 3600e3).toISOString() }],
    });
    const uno = await c.query<{ n: number }>("select public.resumen_diario_tienda() as n");
    expect(uno.rows[0].n).toBe(1);
    const { rows } = await c.query(
      "select para, datos, caduca_en from public.avisos where clave_idem = $1",
      [`resumen:${hoy}`],
    );
    expect(rows[0].para).toBe("tienda");
    const seccion = rows[0].datos.secciones.find(
      (s: { clave: string }) => s.clave === "contra_entrega_24h",
    );
    expect(seccion.elementos).toContain(p.numero);
    const dos = await c.query<{ n: number }>("select public.resumen_diario_tienda() as n");
    expect(dos.rows[0].n).toBe(0);
  });

  // H9 (preflight): AVISO_NO_ENTREGADO no es un fallo, es «se recorrió el plazo porque faltó un correo».
  it("dice en claro el AVISO_NO_ENTREGADO de las incidencias, sin el texto interno", async () => {
    const hoy = await hoyCentro();
    await c.query("delete from public.avisos where clave_idem = $1", [`resumen:${hoy}`]);
    const p = await sembrarPedido(c, { estado: "preventa_anticipo" });
    await c.query(
      `insert into public.procesos_incidencias (proceso, pedido_id, error, creado_en)
       values ('vencer_anticipos_preventa', $1, 'AVISO_NO_ENTREGADO:gracia_liquidar:' || $2, now())`,
      [p.id, p.pagoIds[0]],
    );
    const uno = await c.query<{ n: number }>("select public.resumen_diario_tienda() as n");
    expect(uno.rows[0].n).toBe(1);
    const { rows } = await c.query("select datos from public.avisos where clave_idem = $1", [
      `resumen:${hoy}`,
    ]);
    const seccion = rows[0].datos.secciones.find((s: { clave: string }) => s.clave === "incidencias");
    expect(seccion.elementos).toContain(
      `Correo de preventa no entregado a tiempo (se recorrió el plazo): ${p.numero}`,
    );
    expect(JSON.stringify(seccion.elementos)).not.toContain("AVISO_NO_ENTREGADO");
  });
});

describe.skipIf(!hay)("_cuota_subidas", () => {
  it("avisa al 70 % de la cuota diaria y entra al resumen", async () => {
    const hoy = await hoyCentro();
    await c.query("delete from public.avisos where clave_idem = $1", [`resumen:${hoy}`]);
    const antes = (await c.query("select public._cuota_subidas() as q")).rows[0].q;
    await c.query(
      `insert into public.rate_limits (clave, ventana_inicio, conteo)
       values ('subidas:global', to_timestamp(floor(extract(epoch from now()) / 86400) * 86400), $1)
       on conflict (clave, ventana_inicio) do update set conteo = excluded.conteo`,
      [Math.ceil(0.7 * antes.tope_subidas)],
    );
    const q = (await c.query("select public._cuota_subidas() as q")).rows[0].q;
    expect(q.al_70).toBe(true);
    await c.query("select public.resumen_diario_tienda()");
    const { rows } = await c.query("select datos from public.avisos where clave_idem = $1", [`resumen:${hoy}`]);
    const seccion = rows[0].datos.secciones.find((s: { clave: string }) => s.clave === "cuota_subidas");
    expect(seccion.elementos[0]).toContain(`de ${q.tope_subidas}`);
  });
});

describe.skipIf(!hay)("mantenimiento_diario", () => {
  it("purga códigos de más de 30 días y disparos de más de 7, y reporta", async () => {
    const p = await sembrarPedido(c);
    const cod = await c.query<{ id: string }>(
      `insert into public.codigos_acceso (pedido_id, proposito, codigo_hash, creado_en, expira_en)
       values ($1, 'recuperar_enlace', extensions.digest('123456', 'sha256'),
               now() - interval '31 days', now() - interval '31 days') returning id`,
      [p.id],
    );
    await c.query(
      "insert into public.avisos_disparos (request_id, creado_en) values (-424242, now() - interval '8 days')",
    );
    const { rows } = await c.query("select public.mantenimiento_diario() as r");
    const r = rows[0].r;
    expect(r.codigos).toBeGreaterThanOrEqual(1);
    expect(r.disparos).toBeGreaterThanOrEqual(1);
    expect(typeof r.tamano_cron_detalles).toBe("string");
    const queda = await c.query("select 1 from public.codigos_acceso where id = $1", [cod.rows[0].id]);
    expect(queda.rowCount).toBe(0);
  });
});

describe.skipIf(!hay)("disparar_avisos", () => {
  async function asegurarSecretos(): Promise<void> {
    for (const [valor, nombre] of [
      ["secreto-local", "saskesita_cron_secret"],
      ["http://127.0.0.1:9/api/avisos/procesar", "saskesita_url_avisos"],
    ]) {
      const ya = await c.query("select 1 from vault.decrypted_secrets where name = $1", [nombre]);
      if (!ya.rowCount) await c.query("select vault.create_secret($1, $2)", [valor, nombre]);
    }
  }

  it("con pendientes y secretos: hace el POST y guarda el request_id", async () => {
    await asegurarSecretos();
    await insertarAviso(c, { pedidoId: null, tipo: "prueba", para: "tienda" });
    const { rows } = await c.query<{ id: string | null }>("select public.disparar_avisos()::text as id");
    expect(rows[0].id).not.toBeNull();
    const d = await c.query("select 1 from public.avisos_disparos where request_id = $1", [rows[0].id]);
    expect(d.rowCount).toBe(1);
  });

  it("sin secretos: no dispara y deja la incidencia", async () => {
    await c.query("delete from vault.secrets where name in ('saskesita_cron_secret', 'saskesita_url_avisos')");
    await insertarAviso(c, { pedidoId: null, tipo: "prueba", para: "tienda" });
    const { rows } = await c.query("select public.disparar_avisos() as id");
    expect(rows[0].id).toBeNull();
    const inc = await c.query(
      "select 1 from public.procesos_incidencias where proceso = 'disparar_avisos' and error = 'FALTAN_SECRETOS_VAULT' and creado_en = now()",
    );
    expect(inc.rowCount).toBe(1);
  });

  it("en pausa no dispara", async () => {
    await asegurarSecretos();
    await fijarConfig(c, "avisos", "pausado", true);
    await insertarAviso(c, { pedidoId: null, tipo: "prueba", para: "tienda" });
    const { rows } = await c.query("select public.disparar_avisos() as id");
    expect(rows[0].id).toBeNull();
  });
});

describe.skipIf(!hay)("jobs de pg_cron de la 0036", () => {
  it("existen con su horario; jobid 1 y 2 siguen iguales; avisos-saskesita solo con el snippet", async () => {
    const { rows } = await c.query<{ jobid: string; jobname: string; schedule: string; command: string }>(
      "select jobid, jobname, schedule, command from cron.job where jobname like '%-saskesita' order by jobname",
    );
    const por = Object.fromEntries(rows.map((r) => [r.jobname, r]));
    expect(por["recordatorios-saskesita"].schedule).toBe("15 * * * *");
    expect(por["recordatorios-saskesita"].command).toContain("programar_recordatorios");
    expect(por["resumen-retrasos-saskesita"].schedule).toBe("0 14 * * *");
    expect(por["resumen-retrasos-saskesita"].command).toMatch(/detectar_preventas_retrasadas[\s\S]*resumen_diario_tienda/);
    expect(por["mantenimiento-saskesita"].schedule).toBe("30 10 * * *");
    // pg devuelve el bigint como texto
    expect(Number(por["vencer-anticipos-saskesita"].jobid)).toBe(1);
    expect(Number(por["liberar-reservas-saskesita"].jobid)).toBe(2);
  });
});
