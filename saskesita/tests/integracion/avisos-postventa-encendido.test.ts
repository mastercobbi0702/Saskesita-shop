/**
 * B4 T12 · Los avisos de postventa con la tienda ENCENDIDA. Todo lo de B4 se
 * probó con la tienda apagada, donde los avisos nacen descartados (corte de
 * `_encolar_aviso`): aquí se enciende `pedido_confiable.activo` dentro de una
 * transacción que se deshace, la administradora hace la acción del panel con su
 * sesión (`comoUsuario`) y se revisa que cada aviso nace vivo (sin
 * `descartado_en`, con la premisa en verdadero) y que su render
 * (`public._render_aviso(a)`) trae lo que el correo necesita:
 * - «Recibimos tu devolución» con el descuento por daño, su motivo y las fotos (C/H3);
 * - «Revisamos tu reclamación» con la explicación de «no procede» (C/H3);
 * - la oferta de una bonificación con su supuesto (C/H5);
 * - la oferta de lo pagado al cancelar desde el panel, con la causa cerrada (C/H17);
 * - «Cancelamos tu pedido» con la etiqueta fija y sin la nota interna (C/H17);
 * - el de una invitada con saldo a favor, su único correo: cómo reclamarlo y la bonificación (B7 T3).
 * Cada render pasa por su plantilla, para ver el texto que de verdad saldría.
 * Lo que se siembra antes (pedido, pago, entrega, la solicitud) se comete con la
 * tienda apagada y lo borra `limpiarTodo()`. Se SALTA sin Supabase local.
 */
import { randomUUID } from "node:crypto";
import type { Client } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ETIQUETA_CANCELACION_PANEL } from "@/lib/avisos/cancelacion-panel";
import { PLANTILLAS } from "@/lib/avisos/plantillas";
import { pesos, type Render } from "@/lib/avisos/plantillas/componer";
import { fijarActivo } from "../helpers/avisos-sql";
import { admin, crearAdmin, type UsuarioPrueba } from "../helpers/clientes";
import {
  codigoCancelacion,
  datos,
  idDeDevolucion,
  entregar,
  enviar,
  pagar,
  pedir,
  type PedidoPrueba,
} from "../helpers/compensaciones";
import { credencialesPresentes } from "../helpers/entorno";
import {
  comoPostgres,
  comoUsuario,
  enTransaccion,
} from "../helpers/pedido-confiable";
import { asegurarConfig, limpiarTodo } from "../helpers/siembra";

const HAY_DB = credencialesPresentes();
const DB = admin();
const SITIO = "https://saskesitashop.com.mx";
/** Un JPEG mínimo (SOI, APP0, EOI): basta para el bucket, que filtra por tipo. */
const JPG = Buffer.from([
  0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff,
  0xd9,
]);
const MOTIVO_DANO = "Rayón profundo en el frente";
const EXPLICACION = "La pieza no tiene defecto de fábrica: el rayón es por uso";
const NOTA_INTERNA = "Nota interna de la tienda: el gato tiró la pieza";

interface AvisoVivo {
  id: string;
  tipo: string;
  para: string;
  datos: Record<string, unknown>;
  descartado_en: Date | null;
  ultimo_error: string | null;
  premisa: boolean;
  render: Render;
}

describe.skipIf(!HAY_DB)(
  "B4 T12 · avisos de postventa con la tienda encendida",
  () => {
    let jefa: UsuarioPrueba;
    const subidas: string[] = [];

    beforeAll(async () => {
      await asegurarConfig();
      jefa = await crearAdmin();
    }, 120_000);
    afterAll(async () => {
      if (subidas.length) await DB.storage.from("devoluciones").remove(subidas);
      await limpiarTodo();
    }, 120_000);

    /** Pedido pagado por transferencia; con `entregado`, además enviado y entregado. */
    async function pagado(
      precios: number[],
      entregado = false,
    ): Promise<PedidoPrueba> {
      const p = await pedir(precios.map((precio) => ({ precio })));
      await pagar(jefa, p.pagoId);
      if (entregado) {
        await enviar(p.id);
        await entregar(p.id);
      }
      return p;
    }

    /** «Quiero devolverlo» de la invitada, por su enlace y con su código. */
    async function solicitada(p: PedidoPrueba, ids: string[]): Promise<string> {
      const { codigo } = await codigoCancelacion(p);
      const r = datos<{ ok: boolean; devolucion_id: string }>(
        await DB.rpc("solicitar_devolucion", {
          p_numero: p.numero,
          p_token: p.token,
          p_auth_uid: null,
          p_codigo: codigo,
          p_item_ids: ids,
        }),
      );
      expect(r.ok).toBe(true);
      return r.devolucion_id;
    }

    /**
     * Con la tienda encendida y la sesión de la administradora, corre `accion` y
     * devuelve los avisos que nacieron en esa transacción (mismo `creado_en`) con
     * su premisa y su render. Todo se deshace al final.
     */
    async function conTiendaEncendida(
      pedidoId: string,
      accion: (c: Client) => Promise<unknown>,
    ): Promise<{ resultado: unknown; avisos: AvisoVivo[] }> {
      return enTransaccion(async (c) => {
        await fijarActivo(c, true);
        await comoUsuario(c, jefa.userId);
        const resultado = await accion(c);
        await comoPostgres(c);
        const { rows } = await c.query<AvisoVivo>(
          `select a.id, a.tipo, a.para, a.datos, a.descartado_en, a.ultimo_error,
                public._premisa_aviso(a) as premisa, public._render_aviso(a) as render
           from public.avisos a
          where a.pedido_id = $1 and a.creado_en = now()
          order by a.id`,
          [pedidoId],
        );
        return { resultado, avisos: rows };
      });
    }

    /** El aviso de ese tipo, vivo: sin descartar, sin error y con la premisa en verdadero. */
    function vivo(avisos: AvisoVivo[], tipo: string): AvisoVivo {
      const a = avisos.find((x) => x.tipo === tipo);
      expect(
        a,
        `nace el aviso ${tipo} (nacieron: ${avisos.map((x) => x.tipo).join(", ")})`,
      ).toBeDefined();
      expect(a!.descartado_en, `${tipo} nace vivo`).toBeNull();
      expect(a!.ultimo_error, `${tipo} sin error`).toBeNull();
      expect(a!.premisa, `${tipo} con la premisa en verdadero`).toBe(true);
      expect(a!.para).toBe("clienta");
      return a!;
    }

    const texto = (a: AvisoVivo) =>
      PLANTILLAS[a.tipo as keyof typeof PLANTILLAS](
        a.render,
        SITIO,
      ).parrafos.join("\n");

    it("devolucion_recibida con descuento: nace viva con el descuento, el motivo y las fotos", async () => {
      const p = await pagado([250, 250], true);
      const dev = await solicitada(p, [p.itemIds[0]]);
      const ruta = `${dev}/${randomUUID()}.jpg`;
      const { error } = await DB.storage
        .from("devoluciones")
        .upload(ruta, JPG, { contentType: "image/jpeg" });
      expect(error, error?.message).toBeNull();
      subidas.push(ruta);

      const { avisos } = await conTiendaEncendida(p.id, (c) =>
        c.query(
          `select public.recibir_devolucion_con_descuento($1, 40, $2, array[$3], 'Llegó con daño (T12)', null, false) as r`,
          [dev, MOTIVO_DANO, ruta],
        ),
      );
      expect(
        avisos.every((a) => a.descartado_en === null),
        "todos nacen vivos",
      ).toBe(true);
      const a = vivo(avisos, "devolucion_recibida");
      expect(a.datos).toMatchObject({
        devolucion_id: dev,
        descuento_dano: 40,
        motivo_dano: MOTIVO_DANO,
        fotos: [ruta],
      });
      expect(a.render.para).toEqual([
        expect.stringContaining("@saskesita.test"),
      ]);
      expect(a.render.devolucion).toMatchObject({
        tipo: "revocacion",
        estado: "compensada",
      });
      // Lo que se devuelve: la pieza de $250 menos los $40 del daño.
      expect(
        a.render.compensaciones.map((k) => [k.causa, Number(k.monto_de_pago)]),
      ).toEqual([["revocacion", 210]]);
      const t = texto(a);
      expect(t).toContain(`Descontamos ${pesos(40)} por daño: ${MOTIVO_DANO}.`);
      expect(t).toContain("Te adjuntamos las fotos del daño.");
      expect(t).toContain(pesos(210));
    });

    it("devolucion_rechazada: la reclamación que no procede nace viva con la explicación", async () => {
      const p = await pagado([300], true);
      const dev = idDeDevolucion(
        await jefa.sb.rpc("registrar_devolucion_panel", {
          p_pedido_id: p.id,
          p_tipo: "defecto",
          p_origen: "correo",
          p_avisado_en: new Date(Date.now() - 3600_000).toISOString(),
          p_item_ids: null,
          p_nota: "Aviso por correo (T12)",
        }),
      );

      const { resultado, avisos } = await conTiendaEncendida(p.id, (c) =>
        c.query(
          "select public.rechazar_devolucion($1, 'no_procede', $2) as r",
          [dev, EXPLICACION],
        ),
      );
      expect(
        (resultado as { rows: { r: { ok: boolean } }[] }).rows[0].r,
      ).toEqual({ ok: true });
      const a = vivo(avisos, "devolucion_rechazada");
      expect(a.datos).toEqual({
        devolucion_id: dev,
        motivo: "no_procede",
        explicacion: EXPLICACION,
      });
      expect(a.render.devolucion).toMatchObject({
        tipo: "defecto",
        estado: "rechazada",
      });
      const t = texto(a);
      expect(t).toContain(`Tu reclamación no procede: ${EXPLICACION}.`);
      expect(t).toContain("sin costo para ti");
    });

    it("compensacion_ofrecida de una bonificación: nace viva con su supuesto y en dinero", async () => {
      const p = await pagado([500], true);
      const [{ total }] = (
        await DB.from("pedidos").select("total").eq("id", p.id)
      ).data!;
      const monto = Math.round(Number(total) * 50) / 100; // la mitad: entre el 20 % y el 100 %

      const { avisos } = await conTiendaEncendida(p.id, (c) =>
        c.query(
          `select public.registrar_bonificacion_pedido($1, 'entrega_tardia', $2, now() - interval '2 hours',
                'Llegó 10 días tarde; la pidió por WhatsApp (T12)', null) as r`,
          [p.id, monto],
        ),
      );
      const a = vivo(avisos, "compensacion_ofrecida");
      expect(a.datos).toMatchObject({ supuesto: "entrega_tardia" });
      const [k] = a.render.compensaciones;
      expect(k.causa).toBe("bonificacion");
      expect(Number(k.monto_de_pago)).toBe(monto);
      expect(k.opciones).toContain("reembolso");
      const t = texto(a);
      expect(t).toContain(
        `Te damos una bonificación de ${pesos(monto)} porque no te entregamos tu pieza en el plazo que te ofrecimos`,
      );
      expect(t).toContain("Es aparte de cualquier reembolso");
    });

    it("cancelar desde el panel: «Cancelamos tu pedido» con la etiqueta fija y la oferta con la causa cerrada, sin la nota interna", async () => {
      const p = await pagado([400]);

      const { avisos } = await conTiendaEncendida(p.id, (c) =>
        c.query(
          `select public.cancelar_pedido_panel($1, 'error_inventario', 'ofrecer_eleccion', null, $2) as r`,
          [p.id, NOTA_INTERNA],
        ),
      );
      expect(
        avisos.every((a) => a.descartado_en === null),
        "todos nacen vivos",
      ).toBe(true);
      for (const a of avisos)
        expect(JSON.stringify(a.render), a.tipo).not.toContain(NOTA_INTERNA);

      const cancelado = vivo(avisos, "cancelado");
      expect(cancelado.render.pedido?.motivo_cancelacion).toBe(
        ETIQUETA_CANCELACION_PANEL.error_inventario,
      );
      expect(cancelado.render.pedido?.cancelado_origen).toBe("panel");
      expect(cancelado.render.compensaciones.map((k) => k.causa)).toEqual([
        "cancelacion_con_pago",
      ]);
      const tc = texto(cancelado);
      expect(tc).toContain(
        `Motivo: ${ETIQUETA_CANCELACION_PANEL.error_inventario}`,
      );
      expect(tc).toContain("Una cancelación nuestra nunca te cuesta.");

      const oferta = vivo(avisos, "compensacion_ofrecida");
      expect(oferta.datos).toMatchObject({
        causa_cancelacion: "error_inventario",
      });
      const [k] = oferta.render.compensaciones;
      expect(k.causa).toBe("cancelacion_con_pago");
      expect(k.opciones).toEqual(["reembolso", "credito"]);
      // T&C 9.4: una cancelación de la tienda por su causa le da derecho a pedir la bonificación.
      expect(texto(oferta)).toContain(
        "puedes pedir una bonificación de al menos el 20 % de lo que pagaste",
      );
    });

    // B7 T3 (revisión; Política 3.3, C/H17): con destino «saldo a favor» y una invitada, la
    // compensación queda en credito_pendiente_cuenta y su compensacion_ofrecida la descarta la
    // premisa (0047 §6): «Cancelamos tu pedido» es su único correo y lleva cómo reclamar el saldo y
    // cómo pedir la bonificación. El aviso «cancelado» no trae la causa: sale de la etiqueta fija.
    it("cancelar desde el panel con saldo a favor para una invitada: «Cancelamos tu pedido» dice cómo reclamarlo y la bonificación", async () => {
      const p = await pagado([400]);
      const hoy = new Date().toLocaleDateString("en-CA", {
        timeZone: "America/Mexico_City",
      });
      const constancia = {
        medio: "whatsapp",
        fecha: hoy,
        telefono_coincide: true,
        nota: "Prefiere saldo a favor, lo dijo por WhatsApp",
      };

      const { avisos } = await conTiendaEncendida(p.id, (c) =>
        c.query(
          `select public.cancelar_pedido_panel($1, 'error_inventario', 'credito', $2::jsonb, $3) as r`,
          [p.id, JSON.stringify(constancia), NOTA_INTERNA],
        ),
      );
      const aLaClienta = avisos
        .filter((a) => a.para === "clienta" && a.descartado_en === null && a.premisa)
        .map((a) => a.tipo);
      expect(aLaClienta, "no le sale otro correo").toEqual(["cancelado"]);

      const cancelado = vivo(avisos, "cancelado");
      expect(cancelado.datos).not.toHaveProperty("causa_cancelacion");
      expect(cancelado.render.compensaciones.map((k) => k.estado)).toEqual([
        "credito_pendiente_cuenta",
      ]);
      const tc = texto(cancelado);
      expect(tc).toContain(
        "Para usarlo, crea una cuenta o inicia sesión con el correo de este pedido y reclámalo en «Mi pedido».",
      );
      expect(tc).toContain(
        "Además puedes pedir una bonificación de al menos el 20 % de lo que pagaste, en dinero",
      );
      expect(tc).not.toContain(NOTA_INTERNA);
    });
  },
);
