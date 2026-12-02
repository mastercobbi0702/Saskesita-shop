import type { SupabaseClient } from "@supabase/supabase-js";
import type { Rol } from "@/lib/auth/roles";
import { fechaHoraPanel, semaforoRonda, type Semaforo } from "@/lib/comprobantes/revision";
import { pesos } from "@/lib/formato";
import { leerInhabiles, type Inhabiles } from "@/lib/plazos/dias-habiles";
import {
  devolucionSinGuia,
  ETIQUETA_CAUSA,
  ETIQUETA_TIPO_DEVOLUCION,
  saleSolaEl,
  semaforoPropuesta,
  semaforoReclamacion,
  semaforoReembolso,
  type CausaCompensacion,
  type TipoDevolucion,
} from "@/lib/reembolsos/presentacion";

/**
 * Tablero del panel (spec pedido confiable §8.3): las tareas de la fase 3 con
 * semáforo. La fase 6 solo las mueve a «Hoy». Cada sección se lee con la sesión
 * de quien mira; si una lectura falla, esa sección dice «no se pudo cargar».
 */

export type ClaveTablero =
  | "revisiones" | "esperando" | "contra_entrega" | "preventas" | "por_transferir" | "propuestas"
  | "avisos_sin_entregar" | "cancelaciones_clienta" | "devoluciones" | "reclamaciones" | "salud";

export interface ElementoTablero {
  pedidoId: string | null;
  numero: string;
  detalle: string;
  semaforo: Semaforo;
}

export interface SeccionTablero {
  clave: ClaveTablero;
  titulo: string;
  href: string;
  carga: { ok: true; elementos: ElementoTablero[] } | { ok: false };
}

const H = 3_600_000;
const DIA = 24 * H;
const PESO: Record<Semaforo, number> = { rojo: 0, ambar: 1, normal: 2 };

function seccion(clave: ClaveTablero, titulo: string, href: string, elementos: ElementoTablero[] | null): SeccionTablero {
  return {
    clave,
    titulo,
    href,
    carga: elementos
      ? { ok: true, elementos: [...elementos].sort((a, b) => PESO[a.semaforo] - PESO[b.semaforo]) }
      : { ok: false },
  };
}

function semaforoVence(venceEn: string | null, ahora: Date, aviso = DIA): Semaforo {
  if (!venceEn) return "normal";
  const resta = Date.parse(venceEn) - ahora.getTime();
  return resta < 0 ? "rojo" : resta < aviso ? "ambar" : "normal";
}

type PedidoMin = { id: string; numero: string } | { id: string; numero: string }[] | null;
const pedidoDe = (p: PedidoMin) => (Array.isArray(p) ? p[0] : p) ?? { id: null, numero: "" };

interface Plazos {
  gracia: number;
  diasOferta: number;
  diasEnvio: number;
}

async function cobros(sb: SupabaseClient, ahora: Date): Promise<SeccionTablero[]> {
  const [rev, esp] = await Promise.all([
    sb.from("v_revisiones_por_revisar").select("pedido_id, numero, monto, ronda_desde").order("ronda_desde").limit(50),
    sb
      .from("v_pagos_esperando")
      .select("pedido_id, numero, metodo_pago, concepto, monto, vence_en, esperando_aviso")
      .order("vence_en", { ascending: true, nullsFirst: false })
      .limit(100),
  ]);
  type Esp = {
    pedido_id: string;
    numero: string;
    metodo_pago: string | null;
    concepto: string;
    monto: number | string;
    vence_en: string | null;
    esperando_aviso: boolean;
  };
  const esperando = esp.error || !esp.data ? null : (esp.data as Esp[]);
  const fila = (f: Esp): ElementoTablero => ({
    pedidoId: f.pedido_id,
    numero: f.numero,
    detalle: f.esperando_aviso
      ? `${pesos(Number(f.monto))} · esperando que le avises`
      : `${pesos(Number(f.monto))}${f.vence_en ? ` · vence ${fechaHoraPanel(f.vence_en)}` : ""}`,
    semaforo: f.esperando_aviso ? "normal" : semaforoVence(f.vence_en, ahora),
  });
  return [
    seccion(
      "revisiones",
      "Comprobantes por revisar",
      "/panel/validacion-pagos",
      rev.error || !rev.data
        ? null
        : (rev.data as { pedido_id: string; numero: string; monto: number | string; ronda_desde: string }[]).map((r) => ({
            pedidoId: r.pedido_id,
            numero: r.numero,
            detalle: `${pesos(Number(r.monto))} · desde ${fechaHoraPanel(r.ronda_desde)}`,
            semaforo: semaforoRonda(r.ronda_desde, ahora.getTime()),
          })),
    ),
    seccion(
      "esperando",
      "Esperando pago",
      "/panel/validacion-pagos?pestana=esperando",
      // Los saldos de preventa tienen su propia sección.
      esperando?.filter((f) => f.metodo_pago !== "contra_entrega" && f.concepto !== "saldo").map(fila) ?? null,
    ),
    seccion(
      "contra_entrega",
      "Contra entregas por coordinar",
      "/panel/envios",
      esperando?.filter((f) => f.metodo_pago === "contra_entrega").map(fila) ?? null,
    ),
  ];
}

async function preventas(sb: SupabaseClient, ahora: Date, plazos: Plazos): Promise<SeccionTablero> {
  const { data, error } = await sb
    .from("pagos")
    .select("id, monto, vence_en, pedidos!inner(id, numero, estado)")
    .eq("concepto", "saldo")
    .eq("estado", "pendiente")
    .is("cerrado_en", null)
    .eq("pedidos.estado", "preventa_anticipo")
    .order("vence_en", { ascending: true, nullsFirst: false })
    .limit(100);
  const elementos =
    error || !data
      ? null
      : (data as { monto: number | string; vence_en: string | null; pedidos: PedidoMin }[]).map((p) => {
          const ped = pedidoDe(p.pedidos);
          const base = { pedidoId: ped.id, numero: ped.numero };
          if (!p.vence_en) return { ...base, detalle: "Esperando el aviso «¡Llegó!»", semaforo: "normal" as Semaforo };
          const vence = Date.parse(p.vence_en);
          const finGracia = vence + plazos.gracia * DIA;
          if (ahora.getTime() <= vence) {
            return {
              ...base,
              detalle: `${pesos(Number(p.monto))} · liquida antes del ${fechaHoraPanel(p.vence_en)}`,
              semaforo: semaforoVence(p.vence_en, ahora, 2 * DIA),
            };
          }
          if (ahora.getTime() <= finGracia) {
            return {
              ...base,
              detalle: `En gracia hasta el ${fechaHoraPanel(new Date(finGracia).toISOString())}`,
              semaforo: "ambar" as Semaforo,
            };
          }
          return { ...base, detalle: "Venció la gracia: lo resuelve el proceso diario", semaforo: "rojo" as Semaforo };
        });
  return seccion("preventas", "Preventas por liquidar y en gracia", "/panel/pedidos?estado=preventa_anticipo", elementos);
}

async function dinero(sb: SupabaseClient, ahora: Date, inh: Inhabiles, plazos: Plazos): Promise<SeccionTablero[]> {
  const [trans, prop, inc] = await Promise.all([
    sb
      .from("compensaciones")
      .select("causa, monto_transferir, monto_de_pago, elegido_en, disponible_desde, transferir_antes_de, pedidos(id, numero)")
      .eq("estado", "por_transferir")
      .order("transferir_antes_de", { ascending: true, nullsFirst: false })
      .limit(100),
    sb
      .from("compensaciones")
      .select("propuesta_en, creado_en, pedidos(id, numero)")
      .eq("estado", "propuesta")
      .order("propuesta_en", { ascending: true, nullsFirst: false })
      .limit(100),
    sb
      .from("procesos_incidencias")
      .select("error, creado_en, pedidos(id, numero)")
      .like("error", "AVISO_NO_ENTREGADO:%")
      .gte("creado_en", new Date(ahora.getTime() - 14 * DIA).toISOString())
      .order("creado_en", { ascending: false })
      .limit(50),
  ]);
  type Trans = {
    causa: CausaCompensacion;
    monto_transferir: number | string | null;
    monto_de_pago: number | string;
    elegido_en: string | null;
    disponible_desde: string | null;
    transferir_antes_de: string | null;
    pedidos: PedidoMin;
  };
  return [
    seccion(
      "por_transferir",
      "Por transferir (pagos de más y reembolsos)",
      "/panel/reembolsos?pestana=por-transferir",
      trans.error || !trans.data
        ? null
        : (trans.data as Trans[]).map((c) => {
            const ped = pedidoDe(c.pedidos);
            return {
              pedidoId: ped.id,
              numero: ped.numero,
              detalle:
                `${ETIQUETA_CAUSA[c.causa]} · ${pesos(Number(c.monto_transferir ?? c.monto_de_pago))}` +
                (c.transferir_antes_de ? ` · antes del ${fechaHoraPanel(c.transferir_antes_de)}` : ""),
              semaforo: semaforoReembolso(c, inh, ahora),
            };
          }),
    ),
    seccion(
      "propuestas",
      "Propuestas de retraso",
      "/panel/reembolsos?pestana=propuestas",
      prop.error || !prop.data
        ? null
        : (prop.data as { propuesta_en: string | null; creado_en: string; pedidos: PedidoMin }[]).map((c) => {
            const ped = pedidoDe(c.pedidos);
            const desde = c.propuesta_en ?? c.creado_en;
            return {
              pedidoId: ped.id,
              numero: ped.numero,
              detalle: `Sale sola el ${fechaHoraPanel(saleSolaEl(desde, plazos.diasOferta, inh).toISOString())}`,
              semaforo: semaforoPropuesta(desde, plazos.diasOferta, inh, ahora),
            };
          }),
    ),
    seccion(
      "avisos_sin_entregar",
      "Preventas con un aviso sin entregar (plazo recorrido)",
      "/panel/configuracion#correos",
      inc.error || !inc.data
        ? null
        : (inc.data as { error: string; creado_en: string; pedidos: PedidoMin }[]).map((i) => {
            const ped = pedidoDe(i.pedidos);
            return {
              pedidoId: ped.id,
              numero: ped.numero,
              detalle: `Falta: ${i.error.split(":")[1] ?? "un aviso"} · ${fechaHoraPanel(i.creado_en)}`,
              semaforo: "rojo" as Semaforo,
            };
          }),
    ),
  ];
}

async function clientas(
  sb: SupabaseClient,
  ahora: Date,
  inh: Inhabiles,
  plazos: Plazos,
  esAdministradora: boolean,
): Promise<SeccionTablero[]> {
  const [canc, dev, recl] = await Promise.all([
    sb
      .from("pedidos")
      .select("id, numero, cancelado_en")
      .eq("estado", "cancelado")
      .eq("cancelado_origen", "clienta")
      .gte("cancelado_en", new Date(ahora.getTime() - 7 * DIA).toISOString())
      .order("cancelado_en", { ascending: false })
      .limit(50),
    sb
      .from("devoluciones")
      .select("tipo, estado, avisado_en, solicitada_en, enviado_en, recibida_en, responder_antes_de, pedidos(id, numero)")
      .in("estado", ["solicitada", "recibida"])
      .order("solicitada_en")
      .limit(100),
    esAdministradora
      ? sb
          .from("compensaciones")
          .select("causa, reclamado_en, creado_en, pedidos(id, numero)")
          .in("causa", ["defecto", "paqueteria"])
          .in("estado", ["propuesta", "esperando_eleccion", "por_transferir"])
          .limit(100)
      : Promise.resolve({ data: [], error: null }),
  ]);
  type Dev = {
    tipo: TipoDevolucion;
    estado: string;
    avisado_en: string;
    solicitada_en: string;
    enviado_en: string | null;
    recibida_en: string | null;
    responder_antes_de: string | null;
    pedidos: PedidoMin;
  };
  const devs = dev.error || !dev.data ? null : (dev.data as Dev[]);
  const reclamaciones =
    devs === null || recl.error || !recl.data
      ? null
      : [
          ...devs
            .filter((d) => d.tipo !== "revocacion")
            .map((d) => {
              const ped = pedidoDe(d.pedidos);
              return {
                pedidoId: ped.id,
                numero: ped.numero,
                detalle: `${ETIQUETA_TIPO_DEVOLUCION[d.tipo]} · responder antes del ${fechaHoraPanel(
                  d.responder_antes_de ?? new Date(Date.parse(d.solicitada_en) + 15 * DIA).toISOString(),
                )}`,
                semaforo: semaforoReclamacion({ desde: d.solicitada_en, responderAntesDe: d.responder_antes_de }, ahora),
              };
            }),
          ...(recl.data as { causa: CausaCompensacion; reclamado_en: string | null; creado_en: string; pedidos: PedidoMin }[]).map(
            (c) => {
              const ped = pedidoDe(c.pedidos);
              const desde = c.reclamado_en ?? c.creado_en;
              return {
                pedidoId: ped.id,
                numero: ped.numero,
                detalle: `${ETIQUETA_CAUSA[c.causa]} · compensación ofrecida, falta su elección`,
                semaforo: semaforoReclamacion({ desde, responderAntesDe: null }, ahora),
              };
            },
          ),
        ];
  // Reembolsos es solo de la administradora: a la auxiliar se le manda a Pedidos.
  const hrefDev = esAdministradora ? "/panel/reembolsos?pestana=devoluciones" : "/panel/pedidos";
  return [
    seccion(
      "cancelaciones_clienta",
      "La clienta canceló: no enviar",
      "/panel/pedidos?estado=cancelado",
      canc.error || !canc.data
        ? null
        : (canc.data as { id: string; numero: string; cancelado_en: string }[]).map((p) => ({
            pedidoId: p.id,
            numero: p.numero,
            detalle: `Canceló el ${fechaHoraPanel(p.cancelado_en)}`,
            semaforo: "rojo" as Semaforo,
          })),
    ),
    seccion(
      "devoluciones",
      "Devoluciones por recibir",
      hrefDev,
      devs
        ?.filter((d) => d.tipo === "revocacion" && d.estado === "solicitada")
        .map((d) => {
          const ped = pedidoDe(d.pedidos);
          const sinGuia = devolucionSinGuia(d, plazos.diasEnvio, inh, ahora);
          return {
            pedidoId: ped.id,
            numero: ped.numero,
            detalle: sinGuia
              ? `Sin guía de regreso después de ${plazos.diasEnvio} días hábiles`
              : `Avisó el ${fechaHoraPanel(d.avisado_en)}`,
            semaforo: (sinGuia ? "ambar" : "normal") as Semaforo,
          };
        }) ?? null,
    ),
    seccion("reclamaciones", "Reclamaciones por responder", hrefDev, reclamaciones),
  ];
}

async function salud(sb: SupabaseClient, ahora: Date): Promise<SeccionTablero> {
  const { data, error } = await sb.rpc("salud_procesos");
  if (error || !data) return seccion("salud", "Salud de los procesos", "/panel/configuracion#correos", null);
  const s = data as {
    activo: boolean;
    pausado: boolean;
    jobs: { jobname: string; ultima: { status: string; inicio: string } | null }[];
    avisos: { pendientes: number; pendiente_mas_viejo_en: string | null };
  };
  const e: ElementoTablero[] = [];
  const nota = (detalle: string, semaforo: Semaforo) => e.push({ pedidoId: null, numero: "", detalle, semaforo });
  if (!s.activo) nota("La tienda nueva está apagada: los avisos a las clientas no salen todavía.", "normal");
  if (s.pausado) nota("Los avisos están en pausa (Configuración → Correos de la tienda).", "ambar");
  const viejo = s.avisos?.pendiente_mas_viejo_en;
  if (s.avisos?.pendientes > 0 && viejo && ahora.getTime() - Date.parse(viejo) > 30 * 60_000) {
    nota(`${s.avisos.pendientes} correo(s) sin enviar desde ${fechaHoraPanel(viejo)}`, "rojo");
  }
  for (const j of s.jobs ?? []) {
    if (j.ultima?.status === "failed") nota(`Falló ${j.jobname} el ${fechaHoraPanel(j.ultima.inicio)}`, "rojo");
  }
  return seccion("salud", "Salud de los procesos", "/panel/configuracion#correos", e);
}

export async function cargarTablero(sb: SupabaseClient, rol: Rol, ahora: Date = new Date()): Promise<SeccionTablero[]> {
  if (rol === "almacen") return [];
  const esAdministradora = rol === "administradora";
  const [inhLeidos, conf] = await Promise.all([
    leerInhabiles(sb),
    sb.from("configuracion").select("valor").eq("clave", "plazos").maybeSingle<{ valor: Record<string, unknown> }>(),
  ]);
  // shortcut: si no se pudieron leer los días inhábiles, el semáforo cuenta solo fines de semana.
  const inh: Inhabiles = inhLeidos ?? new Map();
  const pz = conf.data?.valor ?? {};
  const plazos: Plazos = {
    gracia: Number(pz.gracia_liquidar_dias ?? 3),
    diasOferta: Number(pz.retraso_oferta_dias_habiles ?? 3),
    diasEnvio: Number(pz.devolucion_envio_dias_habiles ?? 10),
  };
  const partes = await Promise.all([
    cobros(sb, ahora),
    preventas(sb, ahora, plazos).then((s) => [s]),
    esAdministradora ? dinero(sb, ahora, inh, plazos) : Promise.resolve([]),
    clientas(sb, ahora, inh, plazos, esAdministradora),
    esAdministradora ? salud(sb, ahora).then((s) => [s]) : Promise.resolve([]),
  ]);
  return partes.flat();
}
