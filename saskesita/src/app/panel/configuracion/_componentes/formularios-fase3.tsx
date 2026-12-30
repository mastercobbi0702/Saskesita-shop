"use client";

import { useState, type ReactNode } from "react";
import { fechaLarga, NOMBRE_PAQUETERIA } from "@/lib/checkout/entrega";
import { fechaHoraPanel } from "@/lib/comprobantes/revision";
import {
  faltantesProveedor,
  faltantesTiempos,
  normalizarProveedor,
  PAQUETERIAS,
  type Compuerta,
  type Proveedor,
  type TiemposEntrega,
} from "@/lib/config/fase3";
import {
  agregarDiaInhabilAction,
  enviarPruebaCorreoAction,
  guardarConfigAction,
  guardarReglasLegalesAction,
} from "@/lib/datos/acciones-config";
import type { Carga } from "@/lib/datos/comprobantes-admin";
import type { DiaInhabilFila, PruebaCorreo } from "@/lib/datos/configuracion-fase3";
import type { Paqueteria } from "@/types/database";
import { CLASES, MensajesAccion, useAccionPanel } from "../../_componentes/accion-panel";
import type { AvisosConfig, InterruptoresPreventa, ReglasLegales } from "./lectura-config";

/**
 * Formularios de Configuración de la fase 3 (spec pedido confiable §8.7). Cada
 * uno guarda con guardarConfigAction (lista blanca, validación y bitácora en el
 * servidor) y recarga la página al terminar (bug de Next #86055).
 */

function Tarjeta({
  id,
  titulo,
  descripcion,
  children,
}: {
  id: string;
  titulo: string;
  descripcion?: string;
  children: ReactNode;
}) {
  return (
    <section id={id} aria-labelledby={`${id}-titulo`} className="mb-6 rounded-md border border-linea bg-white p-6">
      <h2 id={`${id}-titulo`} className="font-serif text-lg text-tinta">
        {titulo}
      </h2>
      {descripcion ? <p className="mb-4 mt-1 text-xs text-gris">{descripcion}</p> : <div className="mb-4" />}
      {children}
    </section>
  );
}

function Campo({ etiqueta, children }: { etiqueta: string; children: ReactNode }) {
  return (
    <label className="block">
      <span className={CLASES.etiqueta}>{etiqueta}</span>
      {children}
    </label>
  );
}

function Casilla({
  etiqueta,
  checked,
  onChange,
  describe,
}: {
  etiqueta: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  /** id (o ids, separados por espacio) del texto que explica la casilla (aria-describedby). */
  describe?: string;
}) {
  return (
    <label className="flex items-start gap-2 text-sm text-tinta">
      <input
        type="checkbox"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        aria-describedby={describe}
        className="mt-1 h-4 w-4 accent-rosa-vivo"
      />
      <span>{etiqueta}</span>
    </label>
  );
}

function estadoPrueba(p: PruebaCorreo): string {
  if (p.enviado_en) return `enviada el ${fechaHoraPanel(p.enviado_en)}`;
  if (p.descartado_en) return `descartada (${p.ultimo_error ?? "sin motivo"})`;
  if (p.ultimo_error) return `falló: ${p.ultimo_error}`;
  return "pendiente";
}

export function FormCorreosTienda({ inicial, pruebas }: { inicial: AvisosConfig; pruebas: Carga<PruebaCorreo> }) {
  const guardar = useAccionPanel();
  const probar = useAccionPanel();
  const [correos, setCorreos] = useState(inicial.correos_tienda.join("\n"));
  const [pausado, setPausado] = useState(inicial.pausado);
  const sinCorreos = inicial.correos_tienda.length === 0;

  return (
    <Tarjeta
      id="correos"
      titulo="Correos de la tienda"
      descripcion="Reciben los avisos de la tienda: pedido nuevo, comprobante, reembolso por transferir, mensajes sin leer y el resumen diario. El encendido exige al menos un correo y las dos pruebas enviadas."
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          guardar.ejecutar(() =>
            guardarConfigAction("avisos", { pausado, correos_tienda: correos.split(/\s*[\n,;]\s*/) }),
          );
        }}
        className="space-y-3"
      >
        <Campo etiqueta="Correos que reciben los avisos de la tienda (uno por línea)">
          <textarea value={correos} onChange={(e) => setCorreos(e.target.value)} rows={3} className={CLASES.campo} />
        </Campo>
        {/* B7-bis T8 (FX-13): la pausa solo detiene la bandeja de avisos (spec §7). Antes decía «no sale
            ningún correo», pero los códigos que pide la clienta (cancelar o devolver es su derecho, T&C 8.1),
            los correos de la cuenta (Supabase Auth: confirmar y cambiar la contraseña) y el correo diario de
            stock bajo no pasan por la bandeja y sí salen. Lo que caduca en la pausa ya no sale al quitarla:
            «Recibimos tu pedido» (con la fecha límite, T&C 4.2), el recordatorio de pago (caduca al vencer)
            y el «¡Llegó!» de una preventa, que es donde arranca su plazo. Los plazos siguen corriendo,
            pero B7-ter T1 (D-c; T&C 4.2): si el recordatorio del pago no salió, liberar_reservas_vencidas
            no cancela al vencer: recorre el plazo 24 horas, hasta dos veces, y a la tercera cancela.
            «Extender en bloque» sigue siendo la herramienta para una pausa larga (spec pedido-confiable §3.6). */}
        <Casilla
          etiqueta="Pausar los avisos"
          checked={pausado}
          onChange={setPausado}
          describe="correos-pausa-nota correos-pausa-plazos correos-pausa-preventas"
        />
        <div className="space-y-1 text-xs text-gris">
          <p id="correos-pausa-nota">
            En pausa no sale ningún aviso, ni a las clientas ni a la tienda; sí salen los códigos que pide la
            clienta, los correos para confirmar su cuenta o cambiar su contraseña y el correo diario de stock bajo.
            Al quitar la pausa sale lo que esperaba, salvo lo que ya caducó: «Recibimos tu pedido» caduca a las 24
            horas, «¡Llegó tu preventa!» a los 7 días y cada recordatorio de pago al vencer su plazo.
          </p>
          <p id="correos-pausa-plazos">
            Los plazos para pagar siguen corriendo. Si por la pausa a un pedido por transferencia no le salió su
            recordatorio, al vencer no se cancela: su plazo se recorre 24 horas, hasta dos veces, y si sigue sin
            salir se cancela. Si la pausa dura, usa «Extender en bloque» en Comprobantes, pestaña «Esperando
            pago»: alarga los pagos que vencen en las próximas 24 horas.
          </p>
          <p id="correos-pausa-preventas">
            El plazo para pagar el saldo de una preventa empieza cuando sale su «¡Llegó!»; si caducó, avísale por
            WhatsApp y pulsa «Ya le avisé» en Comprobantes, pestaña «Esperando pago». Si por la pausa no le salió su
            recordatorio o el aviso de su gracia, al vencer no se cobra la pena: su plazo se recorre hasta dos veces
            y, si siguen sin salir, la preventa se cancela y lo que pagó queda como saldo a favor que no caduca.
          </p>
        </div>
        <button type="submit" disabled={guardar.pendiente} className={CLASES.primario}>
          Guardar correos
        </button>
        <MensajesAccion pendiente={guardar.pendiente} error={guardar.error} />
      </form>

      <div className="mt-5 border-t border-linea pt-4">
        <h3 className={CLASES.titulo}>Pruebas de correo</h3>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={sinCorreos || probar.pendiente}
            onClick={() => probar.ejecutar(() => enviarPruebaCorreoAction(false))}
            className={CLASES.secundario}
          >
            Enviar prueba
          </button>
          <button
            type="button"
            disabled={sinCorreos || probar.pendiente}
            onClick={() => probar.ejecutar(() => enviarPruebaCorreoAction(true))}
            className={CLASES.secundario}
          >
            Enviar prueba programada
          </button>
        </div>
        {sinCorreos ? <p className="mt-2 text-xs text-gris">Guarda primero un correo de la tienda.</p> : null}
        {!pruebas.ok ? (
          <p role="alert" className="mt-2 text-xs text-[#9a4a4a]">
            No se pudieron leer las pruebas.
          </p>
        ) : pruebas.filas.length === 0 ? (
          <p className="mt-2 text-xs text-gris">Todavía no hay pruebas.</p>
        ) : (
          <ul className="mt-2 space-y-1 text-sm text-tinta">
            {pruebas.filas.map((p) => (
              <li key={p.id}>
                {p.programado ? "Programada" : "Inmediata"} · creada {fechaHoraPanel(p.creado_en)} · {estadoPrueba(p)}
              </li>
            ))}
          </ul>
        )}
        <MensajesAccion pendiente={probar.pendiente} error={probar.error} />
      </div>
    </Tarjeta>
  );
}

export function FormHorario({ inicial }: { inicial: { texto: string } }) {
  const { pendiente, error, ejecutar } = useAccionPanel();
  const [texto, setTexto] = useState(inicial.texto);
  return (
    <Tarjeta id="horario" titulo="Horario de atención" descripcion="Lo leen los correos y «Mi pedido».">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ejecutar(() => guardarConfigAction("horario_atencion", { texto }));
        }}
        className="space-y-3"
      >
        <Campo etiqueta="Horario de atención">
          <input value={texto} onChange={(e) => setTexto(e.target.value)} required className={CLASES.campo} />
        </Campo>
        <button type="submit" disabled={pendiente} className={CLASES.primario}>
          Guardar horario
        </button>
        <MensajesAccion pendiente={pendiente} error={error} />
      </form>
    </Tarjeta>
  );
}

/**
 * B4 T5 (D1; T&C 8.5 «A DEFINIR CON EL ABOGADO»): tope del descuento por daño de una
 * devolución, en % de lo pagado por las piezas que vuelven. Se cambia aquí cuando el abogado decida.
 */
export function FormTopeDescuento({ inicial }: { inicial: number }) {
  const { pendiente, error, ejecutar } = useAccionPanel();
  const [pct, setPct] = useState(String(inicial));
  return (
    <Tarjeta
      id="tope-descuento"
      titulo="Descuento por daño en devoluciones"
      descripcion="Lo más que se puede descontar cuando una pieza regresa dañada, en % de lo que se pagó por las piezas que vuelven. Siempre con fotos del daño."
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ejecutar(() => guardarConfigAction("devoluciones", { descuento_dano_tope_pct: Number(pct) }));
        }}
        className="space-y-3"
      >
        <Campo etiqueta="Tope del descuento por daño (%)">
          <input
            type="number"
            min="1"
            max="50"
            step="1"
            inputMode="numeric"
            value={pct}
            onChange={(e) => setPct(e.target.value)}
            required
            className={`${CLASES.campo} font-mono`}
          />
        </Campo>
        <button type="submit" disabled={pendiente} className={CLASES.primario}>
          Guardar tope
        </button>
        <MensajesAccion pendiente={pendiente} error={error} />
      </form>
    </Tarjeta>
  );
}

export function FormDiasInhabiles({ dias }: { dias: Carga<DiaInhabilFila> }) {
  const { pendiente, error, ejecutar } = useAccionPanel();
  const [fecha, setFecha] = useState("");
  const [motivo, setMotivo] = useState("");
  return (
    <Tarjeta
      id="dias"
      titulo="Días inhábiles"
      descripcion="Los oficiales (Ley Federal del Trabajo e inhábiles bancarios) vienen cargados y no se pueden quitar. Los que agregues (vacaciones) alargan los plazos de la clienta, no los de la tienda, y quedan en la bitácora."
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ejecutar(() => agregarDiaInhabilAction({ fecha, motivo }));
        }}
        className="flex flex-wrap items-end gap-3"
      >
        <Campo etiqueta="Fecha">
          <input type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} required className={CLASES.campo} />
        </Campo>
        <Campo etiqueta="Motivo del día inhábil">
          <input value={motivo} onChange={(e) => setMotivo(e.target.value)} required minLength={3} maxLength={120} className={CLASES.campo} />
        </Campo>
        <button type="submit" disabled={pendiente} className={CLASES.primario}>
          Agregar día
        </button>
      </form>
      <MensajesAccion pendiente={pendiente} error={error} />
      {!dias.ok ? (
        <p role="alert" className="mt-3 text-xs text-[#9a4a4a]">
          No se pudieron leer los días inhábiles.
        </p>
      ) : (
        <ul className="mt-4 grid grid-cols-1 gap-1 text-sm text-tinta sm:grid-cols-2">
          {dias.filas.map((d) => (
            <li key={d.fecha}>
              {fechaLarga(d.fecha)} · {d.motivo}{" "}
              <span className={`text-xs ${d.fijo ? "text-gris" : "text-dorado-osc"}`}>{d.fijo ? "Oficial" : "Agregado"}</span>
            </li>
          ))}
        </ul>
      )}
    </Tarjeta>
  );
}

export function TablaPlazos({ plazos }: { plazos: [string, string][] }) {
  return (
    <Tarjeta id="plazos" titulo="Plazos" descripcion="Solo lectura: se copian a cada pago al crearlo; cambiarlos no altera pedidos hechos.">
      <dl className="grid grid-cols-[1fr_auto] gap-x-4 gap-y-1 text-sm">
        {plazos.map(([etiqueta, valor]) => (
          <div key={etiqueta} className="contents">
            <dt className="text-gris">{etiqueta}</dt>
            <dd className="font-mono text-tinta">{valor}</dd>
          </div>
        ))}
      </dl>
    </Tarjeta>
  );
}

export function FormInterruptores({ inicial }: { inicial: InterruptoresPreventa }) {
  const { pendiente, error, ejecutar } = useAccionPanel();
  const [bono, setBono] = useState(inicial.bono_activo);
  const [detector, setDetector] = useState(inicial.detector_retraso_activo);
  return (
    <Tarjeta
      id="interruptores"
      titulo="Bono y detector de retrasos"
      descripcion="Los enciende el encendido de la fase 3; cámbialos solo si sabes por qué."
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ejecutar(() =>
            guardarConfigAction("compensaciones_preventa", { bono_activo: bono, detector_retraso_activo: detector }),
          );
        }}
        className="space-y-3"
      >
        <Casilla
          etiqueta={`Bono del ${inicial.bono_pct} % en saldo a favor cuando falla el proveedor o hay retraso`}
          checked={bono}
          onChange={setBono}
        />
        <Casilla etiqueta="Detector de preventas retrasadas (propuestas a los 90 días)" checked={detector} onChange={setDetector} />
        <button type="submit" disabled={pendiente} className={CLASES.primario}>
          Guardar interruptores
        </button>
        <MensajesAccion pendiente={pendiente} error={error} />
      </form>
    </Tarjeta>
  );
}

export function FormProveedor({ inicial }: { inicial: Proveedor }) {
  const { pendiente, error, ejecutar } = useAccionPanel();
  const [p, setP] = useState<Proveedor>(inicial);
  const faltan = faltantesProveedor(normalizarProveedor(p));
  const campo = (k: Exclude<keyof Proveedor, "domicilio">) => ({
    value: p[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setP({ ...p, [k]: e.target.value }),
  });
  const dom = (k: keyof Proveedor["domicilio"]) => ({
    value: p.domicilio[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => setP({ ...p, domicilio: { ...p.domicilio, [k]: e.target.value } }),
  });
  return (
    <Tarjeta
      id="proveedor"
      titulo="Datos del proveedor"
      descripcion="Se muestran en «Quién te vende», el ticket y los correos. El domicilio es el de reclamaciones y devoluciones, distinto de tu casa. El encendido los exige completos."
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ejecutar(() => guardarConfigAction("proveedor", p));
        }}
        className="grid grid-cols-1 gap-3 sm:grid-cols-2"
      >
        <Campo etiqueta="Nombre comercial">
          <input {...campo("nombre_comercial")} className={CLASES.campo} />
        </Campo>
        <Campo etiqueta="Tipo de persona">
          <select {...campo("tipo_persona")} className={CLASES.campo}>
            <option value="">Elige…</option>
            <option value="fisica">Persona física</option>
            <option value="moral">Persona moral</option>
          </select>
        </Campo>
        <Campo etiqueta="Titular o razón social">
          <input {...campo("titular_o_razon_social")} className={CLASES.campo} />
        </Campo>
        <Campo etiqueta="RFC">
          <input {...campo("rfc")} autoCapitalize="characters" className={`${CLASES.campo} font-mono uppercase`} />
        </Campo>
        <Campo etiqueta="Calle">
          <input {...dom("calle")} className={CLASES.campo} />
        </Campo>
        <Campo etiqueta="Número">
          <input {...dom("numero")} className={CLASES.campo} />
        </Campo>
        <Campo etiqueta="Colonia">
          <input {...dom("colonia")} className={CLASES.campo} />
        </Campo>
        <Campo etiqueta="Código postal">
          <input {...dom("cp")} inputMode="numeric" className={CLASES.campo} />
        </Campo>
        <Campo etiqueta="Municipio">
          <input {...dom("municipio")} className={CLASES.campo} />
        </Campo>
        <Campo etiqueta="Estado">
          <input {...dom("estado")} className={CLASES.campo} />
        </Campo>
        <Campo etiqueta="Teléfono">
          <input {...campo("telefono")} inputMode="tel" className={CLASES.campo} />
        </Campo>
        <Campo etiqueta="Correo del proveedor">
          <input {...campo("correo")} type="email" className={CLASES.campo} />
        </Campo>
        <p role="status" className={`sm:col-span-2 text-xs ${faltan.length ? "text-dorado-osc" : "text-verde"}`}>
          {faltan.length ? `Para el encendido falta: ${faltan.join(", ")}.` : "Completo para el encendido ✓"}
        </p>
        <div className="sm:col-span-2">
          <button type="submit" disabled={pendiente || faltan.length > 0} className={CLASES.primario}>
            Guardar proveedor
          </button>
          <MensajesAccion pendiente={pendiente} error={error} />
        </div>
      </form>
    </Tarjeta>
  );
}

export function FormReglasLegales({ inicial }: { inicial: ReglasLegales }) {
  const { pendiente, error, ejecutar } = useAccionPanel();
  const [r, setR] = useState<ReglasLegales>(inicial);
  return (
    <Tarjeta
      id="reglas"
      titulo="Reglas legales (dependen del abogado)"
      descripcion="Cámbialas solo con el visto bueno del abogado y publica el mismo día los Términos que las dicen. Cada cambio queda en la bitácora; los pedidos ya hechos conservan su regla."
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ejecutar(
            () => guardarReglasLegalesAction(r),
            "Estas reglas dependen del visto bueno del abogado y quedan en la bitácora. ¿Guardar?",
          );
        }}
        className="space-y-3"
      >
        <Campo etiqueta="Preventa no liquidada (pedidos nuevos)">
          <select value={r.regla} onChange={(e) => setR({ ...r, regla: e.target.value as ReglasLegales["regla"] })} className={CLASES.campo}>
            <option value="saldo_a_favor">Pasa a saldo a favor (sin pena)</option>
            <option value="retener">Se retiene lo adelantado (pena)</option>
          </select>
        </Campo>
        <Campo etiqueta="Preventas con términos anteriores">
          <select value={r.legado} onChange={(e) => setR({ ...r, legado: e.target.value as ReglasLegales["legado"] })} className={CLASES.campo}>
            <option value="saldo_a_favor">Pasa a saldo a favor (sin pena)</option>
            <option value="retener">Se retiene lo adelantado (pena)</option>
          </select>
        </Campo>
        <Campo etiqueta="Qué se retiene con la pena">
          <select value={r.tope} onChange={(e) => setR({ ...r, tope: e.target.value as ReglasLegales["tope"] })} className={CLASES.campo}>
            <option value="todo_lo_adelantado">Todo lo adelantado (el envío se devuelve siempre)</option>
            <option value="anticipo_minimo">Solo el anticipo mínimo</option>
          </select>
        </Campo>
        <Casilla
          etiqueta="La clienta paga el envío extra de lo de existencia (carrito mixto atrasado)"
          checked={r.envioExtraPagaClienta}
          onChange={(v) => setR({ ...r, envioExtraPagaClienta: v })}
        />
        <Casilla
          etiqueta="Pedir consentimiento expreso al capturar la CLABE"
          checked={r.consentimientoClabe}
          onChange={(v) => setR({ ...r, consentimientoClabe: v })}
        />
        <Casilla
          etiqueta="Descontar el envío al cancelar después de recibir"
          checked={r.revocacionDescuentaEnvio}
          onChange={(v) => setR({ ...r, revocacionDescuentaEnvio: v })}
        />
        <button type="submit" disabled={pendiente} className={CLASES.primario}>
          Guardar reglas
        </button>
        <MensajesAccion pendiente={pendiente} error={error} />
      </form>
    </Tarjeta>
  );
}

export function FormTiemposEntrega({ inicial }: { inicial: TiemposEntrega }) {
  const { pendiente, error, ejecutar } = useAccionPanel();
  const [t, setT] = useState<TiemposEntrega>(inicial);
  const faltan = faltantesTiempos(t);
  const rango = (k: Paqueteria, lado: "min" | "max") => ({
    value: t.paqueteria[k][lado] || "",
    onChange: (e: React.ChangeEvent<HTMLInputElement>) =>
      setT({ ...t, paqueteria: { ...t.paqueteria, [k]: { ...t.paqueteria[k], [lado]: Number(e.target.value) || 0 } } }),
  });
  return (
    <Tarjeta
      id="tiempos"
      titulo="Tiempos de entrega"
      descripcion="Días hábiles por paquetería; la ficha y el checkout muestran la entrega estimada antes de pagar. El encendido los exige completos."
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ejecutar(() => guardarConfigAction("tiempos_entrega", t));
        }}
        className="space-y-3"
      >
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
          {PAQUETERIAS.flatMap((k) => [
            <Campo key={`${k}-min`} etiqueta={`${NOMBRE_PAQUETERIA[k]}: mínimo de días hábiles`}>
              <input type="number" min="1" max="60" step="1" {...rango(k, "min")} className={CLASES.campo} />
            </Campo>,
            <Campo key={`${k}-max`} etiqueta={`${NOMBRE_PAQUETERIA[k]}: máximo de días hábiles`}>
              <input type="number" min="1" max="60" step="1" {...rango(k, "max")} className={CLASES.campo} />
            </Campo>,
          ])}
        </div>
        <Campo etiqueta="Entrega en Acapulco">
          <input value={t.acapulco} onChange={(e) => setT({ ...t, acapulco: e.target.value })} className={CLASES.campo} />
        </Campo>
        {faltan.length ? <p className="text-xs text-dorado-osc">{faltan.join(" ")}</p> : null}
        <button type="submit" disabled={pendiente || faltan.length > 0} className={CLASES.primario}>
          Guardar tiempos
        </button>
        <MensajesAccion pendiente={pendiente} error={error} />
      </form>
    </Tarjeta>
  );
}

export function FormTarifasDesde4({ inicial }: { inicial: Record<Paqueteria, number> }) {
  const { pendiente, error, ejecutar } = useAccionPanel();
  const [v, setV] = useState(inicial);
  return (
    <Tarjeta
      id="tarifas4"
      titulo="Envío desde 4 piezas"
      descripcion="Tarifa por paquetería cuando el pedido trae 4 piezas o más; hasta 3 piezas se cobra la de «Tarifas de envío». El encendido exige las tres."
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ejecutar(() => guardarConfigAction("tarifas_envio_desde_4", v));
        }}
        className="space-y-3"
      >
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          {PAQUETERIAS.map((k) => (
            <Campo key={k} etiqueta={`${NOMBRE_PAQUETERIA[k]} (4 piezas o más)`}>
              <input
                type="number"
                min="0.01"
                step="0.01"
                inputMode="decimal"
                value={v[k] || ""}
                onChange={(e) => setV({ ...v, [k]: Number(e.target.value) || 0 })}
                required
                className={`${CLASES.campo} font-mono`}
              />
            </Campo>
          ))}
        </div>
        <button type="submit" disabled={pendiente} className={CLASES.primario}>
          Guardar tarifas desde 4 piezas
        </button>
        <MensajesAccion pendiente={pendiente} error={error} />
      </form>
    </Tarjeta>
  );
}

const TEXTO_COMPUERTA_OK: Record<Compuerta["clave"], string> = {
  token: "Token de producción",
  secreto: "Secreto del webhook",
  tienda: "Tienda nueva encendida",
  terminos: "Términos con la cláusula de Mercado Pago",
};

export function FormMercadoPago({ activo, compuertas }: { activo: boolean; compuertas: Compuerta[] }) {
  const { pendiente, error, ejecutar } = useAccionPanel();
  const listas = compuertas.every((c) => c.ok);
  return (
    <Tarjeta
      id="mercadopago"
      titulo="Mercado Pago"
      descripcion="Se enciende aparte, después del encendido de la fase 3. Mientras esté apagado, la tienda web no lo ofrece."
    >
      <p className="mb-3 text-sm text-tinta">Mercado Pago está {activo ? "encendido" : "apagado"}.</p>
      <ul className="mb-4 space-y-1 text-sm">
        {compuertas.map((c) => (
          <li key={c.clave} className={c.ok ? "text-verde" : "text-dorado-osc"}>
            <span aria-hidden="true">{c.ok ? "✓ " : "✗ "}</span>
            <span className="sr-only">{c.ok ? "Cumple: " : "Falta: "}</span>
            {c.ok ? TEXTO_COMPUERTA_OK[c.clave] : c.texto}
          </li>
        ))}
      </ul>
      {activo ? (
        <button
          type="button"
          disabled={pendiente}
          onClick={() =>
            ejecutar(
              () => guardarConfigAction("mercadopago", { activo: false }),
              "Las clientas dejarán de ver Mercado Pago al pagar. ¿Apagarlo?",
            )
          }
          className={CLASES.peligro}
        >
          Apagar Mercado Pago
        </button>
      ) : (
        <button
          type="button"
          disabled={pendiente || !listas}
          onClick={() => ejecutar(() => guardarConfigAction("mercadopago", { activo: true }))}
          className={CLASES.primario}
        >
          Encender Mercado Pago
        </button>
      )}
      <MensajesAccion pendiente={pendiente} error={error} />
    </Tarjeta>
  );
}
