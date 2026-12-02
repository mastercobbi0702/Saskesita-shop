/**
 * 3j · Tablero (spec §8.3) contra la Supabase LOCAL, por rol: un reembolso
 * vencido sale en rojo, un comprobante en «revisiones», una cancelación de la
 * clienta en «no enviar»; la auxiliar no ve dinero y almacén no ve nada.
 * Se SALTA sin Supabase local.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { cargarTablero, type SeccionTablero } from "@/lib/datos/tablero-admin";
import { crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import { datos, pagar, pedir, sql } from "../helpers/compensaciones";
import { credencialesPresentes } from "../helpers/entorno";
import { conComprobante } from "../helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const CLABE = "012180001234567899";

function elementosDe(secciones: SeccionTablero[], clave: string) {
  const s = secciones.find((x) => x.clave === clave);
  expect(s, `falta la sección ${clave}`).toBeDefined();
  expect(s?.carga.ok, `la sección ${clave} no cargó`).toBe(true);
  return s?.carga.ok ? s.carga.elementos : [];
}

describe.skipIf(!HAY_DB)("tablero del panel (3j)", () => {
  let jefa: UsuarioPrueba;
  let aux: UsuarioPrueba;
  let almacen: UsuarioPrueba;
  const numeros: Record<string, string> = {};

  beforeAll(async () => {
    await asegurarConfig();
    jefa = await crearAdmin("administradora");
    aux = await crearAdmin("auxiliar");
    almacen = await crearAdmin("almacen");

    // Reembolso elegido hace 10 días con el plazo ya vencido → rojo.
    const r = await pedir([{ precio: 610 }]);
    await pagar(jefa, r.pagoId);
    const c = datos<{ compensacion_id: string }>(
      await jefa.sb.rpc("cancelar_pedido_panel", {
        p_pedido_id: r.id,
        p_motivo: "Se dañó en bodega (prueba 3j)",
        p_destino: "ofrecer_eleccion",
      }),
    );
    datos(
      await jefa.sb.rpc("registrar_eleccion_compensacion", {
        p_id: c.compensacion_id,
        p_opcion: "reembolso",
        p_clabe: CLABE,
        p_titular: "Ana Pérez",
        p_banco: "BBVA",
        p_telefono_coincide: true,
        p_nota: "Lo pidió por WhatsApp (prueba 3j)",
      }),
    );
    await sql(
      `update public.compensaciones
          set elegido_en = now() - interval '10 days', disponible_desde = now() - interval '9 days',
              transferir_antes_de = now() - interval '1 day'
        where id = $1`,
      [c.compensacion_id],
    );
    numeros.reembolso = r.numero;

    // Comprobante por revisar.
    const v = await pedir([{ precio: 330 }]);
    await conComprobante(v.pagoId);
    numeros.revision = v.numero;

    // La clienta canceló hoy (ya pagado): no enviar.
    const k = await pedir([{ precio: 290 }]);
    await pagar(jefa, k.pagoId);
    await sql(
      `update public.pedidos set estado = 'cancelado', cancelado_origen = 'clienta', cancelado_en = now()
        where id = $1`,
      [k.id],
    );
    numeros.cancelo = k.numero;
  }, 90_000);

  afterAll(async () => {
    await limpiarTodo();
  });

  it("la administradora ve el reembolso vencido en rojo, la revisión y la cancelación", async () => {
    const t = await cargarTablero(jefa.sb, "administradora");
    expect(t.map((s) => s.clave)).toEqual(
      expect.arrayContaining(["revisiones", "por_transferir", "propuestas", "cancelaciones_clienta", "salud"]),
    );
    expect(elementosDe(t, "por_transferir")).toEqual(
      expect.arrayContaining([expect.objectContaining({ numero: numeros.reembolso, semaforo: "rojo" })]),
    );
    expect(elementosDe(t, "revisiones").map((e) => e.numero)).toContain(numeros.revision);
    expect(elementosDe(t, "cancelaciones_clienta")).toEqual(
      expect.arrayContaining([expect.objectContaining({ numero: numeros.cancelo, semaforo: "rojo" })]),
    );
  });

  it("los rojos van primero en cada sección", async () => {
    const t = await cargarTablero(jefa.sb, "administradora");
    const orden = { rojo: 0, ambar: 1, normal: 2 } as const;
    for (const s of t) {
      if (!s.carga.ok) continue;
      const pesos = s.carga.elementos.map((e) => orden[e.semaforo]);
      expect(pesos, s.clave).toEqual([...pesos].sort((a, b) => a - b));
    }
  });

  it("la auxiliar ve revisiones y cancelaciones, sin dinero, propuestas ni salud", async () => {
    const t = await cargarTablero(aux.sb, "auxiliar");
    const claves = t.map((s) => s.clave);
    expect(claves).toEqual(expect.arrayContaining(["revisiones", "cancelaciones_clienta", "devoluciones"]));
    for (const solo of ["por_transferir", "propuestas", "avisos_sin_entregar", "salud"]) {
      expect(claves).not.toContain(solo);
    }
    expect(elementosDe(t, "revisiones").map((e) => e.numero)).toContain(numeros.revision);
  });

  it("«Ver todo» de devoluciones y reclamaciones lleva a una página que el rol puede abrir", async () => {
    const href = (t: SeccionTablero[], clave: string) => t.find((s) => s.clave === clave)?.href;
    const deAux = await cargarTablero(aux.sb, "auxiliar");
    const deJefa = await cargarTablero(jefa.sb, "administradora");
    for (const clave of ["devoluciones", "reclamaciones"]) {
      expect(href(deAux, clave), `auxiliar · ${clave}`).toBe("/panel/pedidos");
      expect(href(deJefa, clave), `administradora · ${clave}`).toBe("/panel/reembolsos?pestana=devoluciones");
    }
  });

  it("almacén no tiene tablero", async () => {
    expect(await cargarTablero(almacen.sb, "almacen")).toEqual([]);
  });
});
