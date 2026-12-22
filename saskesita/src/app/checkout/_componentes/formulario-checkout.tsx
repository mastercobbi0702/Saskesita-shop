"use client";

import { lazy, Suspense, useEffect, useMemo, useRef, useState, useTransition } from "react";
import type { HTMLAttributes, ReactNode } from "react";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { useCarrito } from "@/lib/carrito/contexto";
import { enlaceWhatsApp } from "@/lib/contacto";
import { useRefrescoCarrito } from "@/lib/carrito/usar-refresco";
import { pesos } from "@/lib/formato";
import { esCorreoValido, telefonoMx } from "@/lib/validacion";
import {
  crearPedidoAction,
  previsualizarCuponAction,
} from "@/lib/datos/acciones-pedido";
import type { ConfigCheckout } from "@/lib/datos/pedidos";
import type { MetodoPago, Paqueteria } from "@/types/database";
import Boton from "@/components/ui/Boton";
import FotoEnCamino from "@/components/tienda/FotoEnCamino";
import MascotaTrasCarga from "@/components/tienda/MascotaTrasCarga";
import { calcularEnvio } from "@/lib/envio/tarifa";
import { calcularResumen, textoBajoBoton } from "@/lib/checkout/resumen";
import { armarPedido } from "@/lib/checkout/payload";
import { NOMBRE_PAQUETERIA } from "@/lib/checkout/entrega";
import { ajustarCarrito, type AjustePreventa } from "@/lib/preventas/ajuste";
import { ControlAnticipo } from "./control-anticipo";
import type { ErroresCasillas } from "./casillas-legales";
import {
  PUNTOS_ENTREGA_ACAPULCO,
  esPuntoEntregaValido,
} from "@/lib/constantes";
import Icono from "@/components/ui/Icono";

// Copia legal de la fase 3 (A.5): módulo aparte y perezoso, solo con la tienda
// encendida (la «tienda apagada» no paga su peso; H1 del preflight). `lazy` y no
// `next/dynamic`: ahorra su envoltorio y el formulario no se pinta en el servidor.
const BloqueLegal = lazy(() => import("./bloque-legal"));

const PAQUETERIAS: { id: Paqueteria; nombre: string; dias: string }[] = [
  { id: "estafeta", nombre: "Estafeta", dias: "5–10 días hábiles" },
  { id: "fedex", nombre: "FedEx", dias: "5–10 días hábiles" },
  { id: "correos", nombre: "Correos de México", dias: "10–20 días hábiles" },
];

/** Plazos que citan los textos de las formas de pago (los de Configuración). */
type HorasPago = { transferencia: number; contraEntrega: number };

const METODOS: {
  id: MetodoPago;
  titulo: string;
  etiqueta?: string;
  desc: string;
  /** B2 T8 (A/H10): con la tienda encendida, el texto de docs/legal §4.1. */
  descLegal?: (h: HorasPago) => string;
  soloAcapulco?: boolean;
}[] = [
  {
    id: "mercadopago",
    titulo: "Tarjeta o meses sin intereses",
    etiqueta: "Mercado Pago",
    // docs/legal §4.1.
    desc: "Al confirmar te llevamos a Mercado Pago para pagar. Tienes 24 horas para completar el pago; no tienes que subir comprobante.",
  },
  // SPEI: oculto hasta tener flujo de conciliación
  {
    id: "transferencia_manual",
    titulo: "Transferencia manual",
    desc: "Te mostramos la CLABE y nos envías tu comprobante. Sin comisión.",
    descLegal: (h) =>
      `Al confirmar te damos los datos de la cuenta. Tienes ${h.transferencia} horas para pagar y subir tu comprobante en «Mi pedido»; te lo recordamos 24 horas antes de que venza. Nosotros no cobramos comisión; tu banco podría cobrarte la suya.`,
  },
  {
    id: "contra_entrega",
    titulo: "Pago contra entrega",
    etiqueta: "Solo Acapulco",
    desc: "Pagas al recibir tu pedido.",
    descLegal: (h) =>
      `Apartamos tu pedido ${h.contraEntrega} horas corridas, fines de semana incluidos. Coordinamos por WhatsApp y pagas al recibir, solo en efectivo.`,
    soloAcapulco: true,
  },
];

/** CP de Acapulco (zonas 393xx–399xx). */
function esCpAcapulco(cp: string): boolean {
  return /^39[3-9]\d{2}$/.test(cp.trim());
}


export default function FormularioCheckout({
  config,
  saldoDisponible,
  mercadoPagoActivo,
  quienTeVende,
  avisoPrivacidad,
}: {
  config: ConfigCheckout;
  saldoDisponible: number;
  mercadoPagoActivo: boolean;
  /** «Quién te vende» (3g); lo pinta el servidor. */
  quienTeVende: ReactNode;
  /** Aviso de privacidad simplificado (3g); lo pinta el servidor. */
  avisoPrivacidad: ReactNode;
}) {
  const { articulos, cargado, vaciar, cambiarCantidad, quitar, avisoTope } = useCarrito();
  const [pendiente, startTransition] = useTransition();
  const router = useRouter();
  // B2 T7 (A/H1): antes de confirmar, el carrito se pone al día con la BD.
  const { listo, avisos, refrescar } = useRefrescoCarrito();
  const mensajesCarrito = avisoTope ? [...avisos, avisoTope] : avisos;

  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  const [email, setEmail] = useState("");
  const [calle, setCalle] = useState("");
  const [ciudad, setCiudad] = useState("");
  const [estado, setEstado] = useState("");
  const [cp, setCp] = useState("");
  const [paqueteria, setPaqueteria] = useState<Paqueteria>("estafeta");
  // Default: Mercado Pago si está configurado; si no, un método que SÍ cobra
  // (transferencia manual). Evita que el default sea una opción no operativa.
  const [metodoPago, setMetodoPago] = useState<MetodoPago>(
    mercadoPagoActivo ? "mercadopago" : "transferencia_manual",
  );
  // Punto de entrega personal (T&C sección E): solo aplica a contra entrega.
  const [puntoEntrega, setPuntoEntrega] = useState("");
  const [usarSaldo, setUsarSaldo] = useState(false);
  // Anticipo elegido por renglón de preventa (§9.1); si falta, el mínimo.
  const [anticipos, setAnticipos] = useState<Record<string, number>>({});
  // Casillas de aceptación (A.3; docs/legal §4.4): nacen sin marcar.
  const [aceptaTerminos, setAceptaTerminos] = useState(false);
  const [aceptaPena, setAceptaPena] = useState(false);
  const [aceptaPrivacidad, setAceptaPrivacidad] = useState(false);
  const [erroresCasillas, setErroresCasillas] = useState<ErroresCasillas>({});
  // Cupón (solo aplica a pedidos de contado, sin preventa). El descuento vale
  // para el subtotal con que se calculó (`clave`); null = hay que volver a pedirlo.
  const [cuponInput, setCuponInput] = useState("");
  const [cupon, setCupon] = useState<{
    codigo: string;
    descuento: number;
    clave: string | null;
  } | null>(null);
  const [cuponError, setCuponError] = useState<string | null>(null);
  const [cuponPendiente, setCuponPendiente] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Fase 5 (spec preventas §2): cierre, cupo o límite → el carrito ofrece ajustar la cantidad.
  const [ajuste, setAjuste] = useState<AjustePreventa | null>(null);
  // Revisión de B7 T8: el tope de la 3.7 dice «escríbenos»: junto al mensaje va con qué escribirnos.
  const [escribenos, setEscribenos] = useState(false);
  // Guarda contra doble pedido: se pone `true` al primer envío válido y bloquea
  // reenvíos aunque la UI alcance a re-renderizar. Solo se libera si falla.
  const yaEnviado = useRef(false);

  const acapulco = esCpAcapulco(cp);
  // Mismo cálculo que crear_pedido (0036 §B1): lo que se cobra es lo que se
  // muestra (LFPC 7 Bis). Tarifa por piezas, anticipo elegido y cupón solo de contado.
  const resumen = calcularResumen({
    articulos,
    anticipos,
    tarifas: config.tarifas,
    tarifasDesde4: config.tarifasDesde4,
    umbral: config.umbralEnvioGratis,
    paqueteria,
    metodo: metodoPago,
    descuentoCupon: cupon?.descuento ?? 0,
    saldoDisponible,
    usarSaldo,
  });
  const { subtotal, envio, descuento, total, saldoPosterior, saldoAplicado, tienePreventa } =
    resumen;
  const aPagarFinal = resumen.aPagar;
  // B2 T7 (A/H1): el descuento del cupón se guarda en pesos. Si el subtotal
  // cambia (precio al día, stock que baja la cantidad) o la BD respondió
  // PRECIO_CAMBIO, se vuelve a pedir con el subtotal de ahora: crear_pedido lo
  // recalcula y, con el viejo, cada «Confirmar pedido» daría PRECIO_CAMBIO.
  const claveCupon = `${subtotal}|${tienePreventa}`;
  const cuponPorRevisar = cupon !== null && cupon.clave !== claveCupon;
  useEffect(() => {
    if (!cupon || cupon.clave === claveCupon) return;
    let vigente = true;
    previsualizarCuponAction(cupon.codigo, subtotal, tienePreventa)
      .then((res) => {
        if (!vigente) return;
        if (res.ok) {
          setCupon({ codigo: res.codigo, descuento: res.descuento, clave: claveCupon });
        } else {
          setCupon(null);
          setCuponError(res.motivo);
        }
      })
      .catch(() => {
        if (!vigente) return;
        setCupon(null);
        setCuponError("Tu subtotal cambió; vuelve a aplicar tu cupón.");
      });
    return () => {
      vigente = false;
    };
  }, [cupon, claveCupon, subtotal, tienePreventa]);
  // «Confirmar pedido» espera a que el carrito y el cupón estén al día.
  const alDia = listo && !cuponPorRevisar;
  const envioGratis = subtotal >= config.umbralEnvioGratis;
  // Copia legal de la fase 3: solo con la tienda encendida (mapa §7).
  const legal = config.pedidoConfiableActivo;
  const horasPago: HorasPago = {
    transferencia: config.plazosPublicos?.transferencia_horas ?? 48,
    contraEntrega: config.plazosPublicos?.contra_entrega_horas ?? 72,
  };
  const pidePena = legal && saldoPosterior > 0;
  // La casilla de la pena vale para el anticipo y el saldo que leyó: si cambian,
  // se desmarca y se limpia su error (ajuste de estado durante el render).
  const cifrasPena = `${resumen.preventa.reduce((s, r) => s + r.elegido, 0)}|${saldoPosterior}`;
  const [cifrasLeidas, setCifrasLeidas] = useState(cifrasPena);
  if (cifrasLeidas !== cifrasPena) {
    setCifrasLeidas(cifrasPena);
    setAceptaPena(false);
    setErroresCasillas((e) => ({ ...e, pena: undefined }));
  }
  // AA: al cambiar una casilla se limpia su error, sin esperar otro envío.
  const alCambiar = (clave: keyof ErroresCasillas, fijar: (v: boolean) => void) => (v: boolean) => {
    fijar(v);
    setErroresCasillas((e) => ({ ...e, [clave]: undefined }));
  };

  const itemsResumen = useMemo(() => articulos, [articulos]);

  // Región viva (WCAG 4.1.3): qué cambió en el carrito desde que lo armó.
  // El role va en un <div> que envuelve la lista: en el <ul> le quitaría su rol de lista (WCAG 1.3.1).
  const avisosCarrito = mensajesCarrito.length > 0 && (
    <div
      role="status"
      className="mb-[14px] rounded-[12px] border border-[#E6CDD4] bg-rosa-suave p-[12px_14px] text-left text-[12.5px] text-[#5a4750]"
    >
      <ul className="space-y-1">
        {mensajesCarrito.map((m, i) => (
          <li key={i}>{m}</li>
        ))}
      </ul>
    </div>
  );

  // WhatsApp si la tienda tiene número (no el marcador del seed); si no, la página de Contacto.
  const wa = escribenos
    ? enlaceWhatsApp(config.contacto?.whatsapp, "Hola, llegué al límite de pedidos abiertos y quiero hacer otro pedido.")
    : null;
  const enlaceEscribenos = escribenos ? (
    wa ? (
      <a href={wa} target="_blank" rel="noopener noreferrer" className="mt-2 block font-semibold underline">
        Escríbenos por WhatsApp
      </a>
    ) : (
      <Link href="/contacto" className="mt-2 block font-semibold underline">
        Escríbenos
      </Link>
    )
  ) : null;

  if (!cargado) {
    return <div className="py-24 text-center text-gris">Cargando…</div>;
  }

  if (articulos.length === 0) {
    return (
      <div className="mx-auto max-w-[520px] py-20 text-center">
        {/* Si el carrito se vació al confirmar (SIN_STOCK, producto apagado), aquí se dice por qué. */}
        {error && (
          <p role="alert" className="mb-[14px] rounded-[12px] border border-[#E6B0B0] bg-[#FBEDED] p-[12px_14px] text-[13px] text-rojo">
            {error}
            {enlaceEscribenos}
          </p>
        )}
        {avisosCarrito}
        <span className="relative mx-auto block h-[120px] w-[120px]">
          <MascotaTrasCarga momento="se_asoma" tamano={120} chispas={false} className="inset-0" />
        </span>
        <h2 className="mt-3 font-serif text-[22px]">Tu carrito está vacío</h2>
        <p className="mt-2 text-[14px] text-gris">
          Tu carrito espera algo bonito. Agrega algo antes de pagar.
        </p>
        <Boton href="/catalogo" className="mt-6">
          Ver catálogo
        </Boton>
      </div>
    );
  }

  function enviar() {
    setError(null);
    setAjuste(null);
    setEscribenos(false);

    // Bloqueo síncrono contra doble pedido: si ya se disparó un envío válido,
    // no permitimos un segundo (cubre dobles clics más rápido que el re-render).
    if (yaEnviado.current) return;
    // Sin el carrito y el cupón al día no se confirma (el botón ya está deshabilitado).
    if (!alDia) return;

    if (!nombre.trim()) return setError("Escribe tu nombre.");
    // Correo normalizado a minúsculas y validado con una regex real.
    const emailNormalizado = email.trim().toLowerCase();
    if (!esCorreoValido(emailNormalizado))
      return setError("Escribe un correo válido.");
    if (!calle.trim() || !ciudad.trim() || !estado.trim() || !cp.trim())
      return setError("Completa tu dirección de envío.");
    if (metodoPago === "contra_entrega" && !acapulco)
      return setError(
        "El pago contra entrega solo está disponible en Acapulco.",
      );
    if (metodoPago === "contra_entrega" && tienePreventa)
      return setError(
        "Las preventas se pagan por transferencia: tu anticipo aparta la pieza.",
      );
    if (metodoPago === "contra_entrega" && !esPuntoEntregaValido(puntoEntrega))
      return setError("Elige un punto de entrega en Acapulco.");
    // B2 T8 (A/H5; T&C 5.3): la entrega se coordina por WhatsApp.
    if (metodoPago === "contra_entrega" && !telefonoMx(telefono)) {
      setError("Para pago contra entrega necesitamos tu WhatsApp (10 dígitos).");
      document.getElementById("telefono")?.focus();
      return;
    }

    if (legal) {
      const faltan: ErroresCasillas = {
        terminos: aceptaTerminos ? undefined : "Para continuar, acepta los Términos y la Política de cancelaciones.",
        pena: !pidePena || aceptaPena ? undefined : "Para apartar tu preventa, acepta sus condiciones.",
        privacidad: aceptaPrivacidad ? undefined : "Para continuar, confirma que leíste el Aviso de privacidad.",
      };
      setErroresCasillas(faltan);
      const primera = (["terminos", "pena", "privacidad"] as const).find((k) => faltan[k]);
      if (primera) {
        document.getElementById(`acepta-${primera}`)?.focus();
        return;
      }
    }

    // A partir de aquí el envío es válido: marcamos para impedir reenvíos.
    yaEnviado.current = true;

    startTransition(async () => {
      try {
        const resultado = await crearPedidoAction({
          email: emailNormalizado,
          nombre: nombre.trim(),
          telefono: telefono.trim() || undefined,
          direccion: {
            calle: calle.trim(),
            ciudad: ciudad.trim(),
            estado: estado.trim(),
            cp: cp.trim(),
            // El punto de entrega solo viaja con contra entrega; en cualquier
            // otro método se omite (la acción lo ignora de todas formas).
            puntoEntrega:
              metodoPago === "contra_entrega" ? puntoEntrega.trim() : undefined,
          },
          paqueteria,
          metodoPago,
          usarSaldo,
          cupon: cupon?.codigo,
          aceptaTerminos,
          aceptaPrivacidad,
          aceptaPenaPreventa: pidePena && aceptaPena,
          // Renglones con el precio y el anticipo que vio, y las cifras del
          // resumen: crear_pedido los compara al centavo (B2 T6, A/H1).
          ...armarPedido(resumen, articulos),
        });

        if (resultado.ok) {
          // C-005: el pedido YA existe. Pase lo que pase terminamos fuera del
          // checkout (nunca se reenvía: crearía un duplicado). Recarga dura a
          // «Mi pedido», que ya lee la cookie del enlace (§3.8); con Mercado
          // Pago, a su página de pago, que regresa a «Mi pedido».
          vaciar();
          window.location.assign(
            resultado.urlPago ?? `/pedido/${encodeURIComponent(resultado.numero)}`,
          );
        } else {
          // Fallo lógico devuelto por la acción: liberamos el bloqueo para reintentar.
          yaEnviado.current = false;
          // B2 T7 (A/H1): la BD rechazó lo que vio la clienta (precio, anticipo,
          // stock, producto apagado): el carrito se pone al día antes del mensaje,
          // y con PRECIO_CAMBIO también lo que pinta el servidor (envío, saldo).
          await refrescar();
          if (resultado.precioCambio) {
            router.refresh();
            // El cupón también se vuelve a pedir, aunque el subtotal no cambie
            // (lo que cambió pudo ser el propio cupón).
            setCupon((c) => (c ? { ...c, clave: null } : c));
          }
          setError(resultado.error);
          setAjuste(resultado.ajuste ?? null);
          setEscribenos(resultado.escribenos === true);
        }
      } catch {
        // La promesa RECHAZÓ (red caída, error de servidor, etc.): liberamos el
        // bloqueo y mostramos un error genérico para que el cliente reintente.
        yaEnviado.current = false;
        setError("No pudimos crear tu pedido, intenta de nuevo.");
      }
    });
  }

  function aplicarAjuste() {
    if (!ajuste) return;
    for (const x of ajustarCarrito(articulos, ajuste)) {
      if (x.cantidad > 0) cambiarCantidad(x.varianteId, x.cantidad);
      else quitar(x.varianteId);
    }
    setAjuste(null);
    setError(null);
  }

  async function aplicarCupon() {
    const codigo = cuponInput.trim();
    if (!codigo) return;
    // El subtotal con que se pide; si cambia mientras tanto, se vuelve a pedir.
    const clave = claveCupon;
    setCuponError(null);
    setCuponPendiente(true);
    try {
      const res = await previsualizarCuponAction(
        codigo,
        subtotal,
        tienePreventa,
      );
      if (res.ok) {
        setCupon({ codigo: res.codigo, descuento: res.descuento, clave });
      } else {
        setCupon(null);
        setCuponError(res.motivo);
      }
    } catch {
      setCuponError("No se pudo validar el cupón, intenta de nuevo.");
    } finally {
      setCuponPendiente(false);
    }
  }

  function quitarCupon() {
    setCupon(null);
    setCuponInput("");
    setCuponError(null);
  }

  const tarifaTexto = (id: Paqueteria) => {
    const monto = calcularEnvio({
      tarifas: config.tarifas,
      tarifasDesde4: config.tarifasDesde4,
      umbral: config.umbralEnvioGratis,
      paqueteria: id,
      piezas: resumen.piezas,
      subtotal,
      metodo: metodoPago,
    });
    return monto === 0 ? "Gratis" : pesos(monto);
  };
  // Días de cada paquetería: los de Configuración (A.5). Mientras la dueña
  // no los capture, los de siempre.
  const diasDe = (p: (typeof PAQUETERIAS)[number]) => {
    const r = config.tiemposEntrega?.paqueteria[p.id];
    return r ? `${r.min}–${r.max} días hábiles` : p.dias;
  };

  return (
    // C-037: el checkout es un <form> real → Enter envía y los lectores de
    // pantalla lo anuncian como formulario. `noValidate` porque la validación
    // es propia (mensajes en español, no los nativos del navegador).
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        enviar();
      }}
    >
      {/* Pasos. El último paso ("Listo") es el destino; los tres previos están
          activos en el formulario, por lo que marcamos el 3º (Pago) como actual.
          MÓVIL: con las 4 etiquetas visibles el indicador mide ~411px y en un
          teléfono de 390px (334px útiles) desbordaba la página a 426px de
          ancho. Bajo `sm` solo se ve la etiqueta del paso actual; las demás
          siguen en el árbol de accesibilidad (sr-only). */}
      <div className="flex items-center justify-center gap-2 py-[30px] text-[13px] text-tinta">
        {["Datos", "Envío", "Pago", "Listo"].map((etiqueta, i) => (
          <div
            key={etiqueta}
            className="flex items-center gap-2"
            aria-current={i === 2 ? "step" : undefined}
          >
            <span
              className={`flex h-[26px] w-[26px] flex-shrink-0 items-center justify-center rounded-full text-[12px] ${
                i < 3
                  ? "bg-rosa-vivo text-white"
                  : "border border-linea bg-white text-gris"
              }`}
            >
              {i + 1}
            </span>
            <span
              className={`${i < 3 ? "" : "text-gris"} ${
                i === 2 ? "" : "sr-only sm:not-sr-only"
              }`}
            >
              {etiqueta}
            </span>
            {i < 3 && (
              <span
                aria-hidden="true"
                className="mx-1 h-px w-5 bg-linea sm:mx-3 sm:w-8"
              />
            )}
          </div>
        ))}
      </div>

      {/* `minmax(0,1fr)` / `min-w-0`: sin esto, un texto largo sin espacios
          (nombre de producto, correo) ensancha la columna más allá de la
          pantalla en vez de partirse. */}
      <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-9 pb-20 md:grid-cols-[minmax(0,1.5fr)_minmax(0,0.9fr)]">
        {/* Columna de formulario */}
        <div className="min-w-0">
          {/* Datos */}
          <section className="mb-6 rounded-[16px] border border-linea bg-white p-7">
            <h2 className="mb-[18px] flex items-center gap-[10px] font-serif text-[20px]">
              <span className="flex h-[22px] w-[22px] items-center justify-center rounded-full bg-rosa-vivo text-[12px] text-white">
                1
              </span>
              Tus datos
            </h2>
            <div className="grid grid-cols-1 gap-[14px] sm:grid-cols-2">
              <Campo
                etiqueta="Nombre"
                valor={nombre}
                onChange={setNombre}
                placeholder="Tu nombre completo"
                name="nombre"
                autoComplete="name"
              />
              <Campo
                etiqueta="Teléfono (WhatsApp)"
                valor={telefono}
                onChange={setTelefono}
                placeholder="744 000 0000"
                tipo="tel"
                name="telefono"
                id="telefono"
                autoComplete="tel"
                inputMode="tel"
                // B2 T8 (A/H5): con contra entrega es obligatorio.
                requerido={metodoPago === "contra_entrega"}
              />
            </div>
            <Campo
              etiqueta="Correo"
              valor={email}
              onChange={setEmail}
              placeholder="correo@ejemplo.com"
              tipo="email"
              name="email"
              autoComplete="email"
            />
            <p className="mt-1 text-[12px] text-gris">
              Te enviaremos la confirmación y el seguimiento a este correo.
            </p>
          </section>

          {/* Envío */}
          <section className="mb-6 rounded-[16px] border border-linea bg-white p-7">
            <h2 className="mb-[18px] flex items-center gap-[10px] font-serif text-[20px]">
              <span className="flex h-[22px] w-[22px] items-center justify-center rounded-full bg-rosa-vivo text-[12px] text-white">
                2
              </span>
              Envío
            </h2>
            <Campo
              etiqueta="Dirección"
              valor={calle}
              onChange={setCalle}
              placeholder="Calle, número, colonia"
              name="calle"
              autoComplete="street-address"
            />
            <div className="grid grid-cols-1 gap-[14px] sm:grid-cols-3">
              <Campo
                etiqueta="Ciudad"
                valor={ciudad}
                onChange={setCiudad}
                placeholder="Acapulco"
                name="ciudad"
                autoComplete="address-level2"
              />
              <Campo
                etiqueta="Estado"
                valor={estado}
                onChange={setEstado}
                placeholder="Guerrero"
                name="estado"
                autoComplete="address-level1"
              />
              <Campo
                etiqueta="Código postal"
                valor={cp}
                onChange={setCp}
                placeholder="39300"
                name="cp"
                autoComplete="postal-code"
                inputMode="numeric"
              />
            </div>

            <div
              id="etiqueta-paqueteria"
              className="mt-2 text-[12px] uppercase tracking-[0.1em] text-gris"
            >
              Paquetería
            </div>
            {/* Radios accesibles (WCAG 2.2 AA · SC 2.1.1/4.1.2): <input type="radio">
                nativo oculto (peer sr-only) dentro de un <label> estilizado. Esto
                da navegación con flechas, roving focus y semántica de grupo gratis;
                el estilo activo se aplica con peer-checked: y el foco con
                peer-focus-visible:. */}
            <div
              role="radiogroup"
              aria-labelledby="etiqueta-paqueteria"
              className="mt-2 flex flex-col gap-[10px]"
            >
              {PAQUETERIAS.map((p) => (
                <label
                  key={p.id}
                  className="flex cursor-pointer items-center gap-[14px] rounded-[12px] border border-linea bg-white p-[14px_16px] text-left transition-colors hover:border-rosa-palo has-[:checked]:border-rosa-vivo has-[:checked]:bg-rosa-suave has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-rosa-vivo"
                >
                  <input
                    type="radio"
                    name="paqueteria"
                    value={p.id}
                    checked={paqueteria === p.id}
                    onChange={() => setPaqueteria(p.id)}
                    className="peer sr-only"
                  />
                  <span className="relative h-[18px] w-[18px] flex-shrink-0 rounded-full border border-gris peer-checked:border-rosa-vivo peer-checked:after:absolute peer-checked:after:inset-[3px] peer-checked:after:rounded-full peer-checked:after:bg-rosa-vivo" />
                  <span className="flex-1">
                    <b className="text-[14.5px]">{p.nombre}</b>
                    <span className="block text-[12.5px] text-gris">
                      Entrega estimada {diasDe(p)}
                    </span>
                  </span>
                  <span className="font-serif text-[15px]">
                    {tarifaTexto(p.id)}
                  </span>
                </label>
              ))}
            </div>
            {envioGratis && (
              <p className="mt-2 text-[12px] text-verde">
                <Icono nombre="regalo" /> ¡Tu compra supera {pesos(config.umbralEnvioGratis)}: envío
                gratis!
              </p>
            )}
          </section>

          {/* Pago */}
          <section className="rounded-[16px] border border-linea bg-white p-7">
            <h2 className="mb-[18px] flex items-center gap-[10px] font-serif text-[20px]">
              <span className="flex h-[22px] w-[22px] items-center justify-center rounded-full bg-rosa-vivo text-[12px] text-white">
                3
              </span>
              Método de pago
            </h2>
            {/* Radios accesibles (WCAG 2.2 AA · SC 2.1.1/4.1.2): fieldset agrupa los
                <input type="radio"> nativos (navegación con flechas y roving focus).
                La leyenda sr-only da el nombre del grupo a los lectores de pantalla. */}
            <fieldset className="flex flex-col gap-[10px] border-0 p-0">
              <legend className="sr-only">Método de pago</legend>
              {METODOS.filter(
                (m) => m.id !== "mercadopago" || mercadoPagoActivo,
              ).map((m) => {
                // Contra entrega: solo en Acapulco y nunca con preventa (los
                // términos exigen un pago registrado para apartar una preventa).
                const bloqueadoPorPreventa =
                  m.id === "contra_entrega" && tienePreventa;
                const deshabilitado =
                  (m.soloAcapulco && !acapulco) || bloqueadoPorPreventa;
                return (
                  <label
                    key={m.id}
                    className={`flex items-start gap-[14px] rounded-[12px] border border-linea bg-white p-[14px_16px] text-left transition-colors hover:border-rosa-palo has-[:checked]:border-rosa-vivo has-[:checked]:bg-rosa-suave has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-rosa-vivo ${
                      deshabilitado
                        ? "cursor-not-allowed opacity-50"
                        : "cursor-pointer"
                    }`}
                  >
                    <input
                      type="radio"
                      name="metodoPago"
                      value={m.id}
                      checked={metodoPago === m.id}
                      disabled={deshabilitado}
                      onChange={() => setMetodoPago(m.id)}
                      className="peer sr-only"
                    />
                    <span className="relative mt-[2px] h-[18px] w-[18px] flex-shrink-0 rounded-full border border-gris peer-checked:border-rosa-vivo peer-checked:after:absolute peer-checked:after:inset-[3px] peer-checked:after:rounded-full peer-checked:after:bg-rosa-vivo" />
                    <span className="flex-1">
                      <span className="text-[14.5px] font-semibold">
                        {m.titulo}
                        {m.etiqueta && (
                          <span className="ml-2 rounded-full border border-rosa-palo px-2 py-[1px] text-[10.5px] font-normal uppercase tracking-[0.06em] text-dorado-osc">
                            {m.etiqueta}
                          </span>
                        )}
                      </span>
                      <span className="block text-[12.5px] text-gris">
                        {bloqueadoPorPreventa
                          ? legal
                            ? // docs/legal §4.1 (con Mercado Pago, su variante).
                              `Las preventas se apartan con anticipo por transferencia${mercadoPagoActivo ? " o con Mercado Pago" : ""}.`
                            : "Las preventas se pagan por transferencia: tu anticipo aparta la pieza."
                          : deshabilitado
                            ? "Disponible solo si tu CP es de Acapulco."
                            : legal && m.descLegal
                              ? m.descLegal(horasPago)
                              : m.desc}
                      </span>
                    </span>
                  </label>
                );
              })}
            </fieldset>

            {/* Punto de entrega personal (T&C sección E): el pago contra
                entrega es en persona, en uno de los 4 puntos oficiales de
                Acapulco. Solo se muestra con ese método ELEGIDO. */}
            {metodoPago === "contra_entrega" && (
              <div className="mt-4">
                <label
                  htmlFor="punto-entrega"
                  className="mb-[6px] block text-[12px] uppercase tracking-[0.1em] text-gris"
                >
                  Punto de entrega
                </label>
                <select
                  id="punto-entrega"
                  name="puntoEntrega"
                  required
                  value={puntoEntrega}
                  onChange={(e) => setPuntoEntrega(e.target.value)}
                  className="w-full rounded-[10px] border border-linea bg-white px-[13px] py-[12px] font-sans text-[14px] text-tinta outline-none focus:border-rosa-vivo"
                >
                  <option value="" disabled>
                    Elige un punto de entrega
                  </option>
                  {PUNTOS_ENTREGA_ACAPULCO.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </select>
                {/* docs/legal §4.1 «Debajo del punto de entrega» (B2 T8, A/H5). */}
                <p className="mt-1 text-[12px] text-gris">
                  Te escribimos por WhatsApp para acordar día y hora dentro de
                  las {horasPago.contraEntrega} horas de tu apartado.
                </p>
              </div>
            )}
          </section>
        </div>

        {/* Resumen */}
        <div
          // Con la copia legal el resumen es más alto que la pantalla: fijo no se alcanzaría el botón.
          className={`min-w-0 rounded-[16px] border border-linea bg-white p-6 ${legal ? "" : "md:sticky md:top-5"}`}
        >
          <h2 className="mb-[14px] font-serif text-[20px]">Tu pedido</h2>
          {avisosCarrito}

          {itemsResumen.map((a) => (
            <div
              key={a.varianteId}
              className="mb-[14px] flex items-center gap-3"
            >
              <span className="relative block h-[54px] w-[54px] flex-shrink-0 overflow-hidden rounded-[10px] border border-linea bg-crema">
                {a.imagen ? (
                  <Image src={a.imagen} alt="" fill sizes="54px" className="object-contain p-1" />
                ) : (
                  <FotoEnCamino compacta />
                )}
              </span>
              <span className="min-w-0 flex-1">
                <span className="block break-words text-[13.5px]">
                  {a.nombre}
                </span>
                <span className="block text-[11.5px] text-gris">
                  {[a.varianteDesc, a.esPreventa ? "Preventa" : null]
                    .filter(Boolean)
                    .join(" · ")}
                  {a.cantidad > 1 ? ` · x${a.cantidad}` : ""}
                </span>
              </span>
              <span className="whitespace-nowrap text-[14px]">
                {pesos(a.precio * a.cantidad)}
              </span>
            </div>
          ))}

          <div className="my-[14px] h-px bg-linea" />
          <div className="mb-[10px] flex justify-between text-[14px] text-[#4a463f]">
            <span>Subtotal</span>
            <span>{pesos(subtotal)}</span>
          </div>
          <div className="mb-[10px] flex justify-between text-[14px] text-[#4a463f]">
            <span>
              Envío ({resumen.piezas} {resumen.piezas === 1 ? "pieza" : "piezas"},{" "}
              {NOMBRE_PAQUETERIA[paqueteria]})
            </span>
            <span>{envio === 0 ? "Gratis" : pesos(envio)}</span>
          </div>
          <div className="my-[14px] h-px bg-linea" />

          {/* Cupón (solo pedidos de contado, sin preventa). */}
          {!tienePreventa && (
            <div className="mb-3">
              {cupon ? (
                <div className="flex items-center justify-between rounded-[10px] border border-verde/40 bg-[#eef6ef] px-3 py-2 text-[13px]">
                  <span className="text-verde">
                    Cupón <b>{cupon.codigo}</b> aplicado
                  </span>
                  <button
                    type="button"
                    onClick={quitarCupon}
                    className="text-[12px] text-gris underline hover:text-rojo"
                  >
                    Quitar
                  </button>
                </div>
              ) : (
                <div>
                  <label
                    htmlFor="cupon"
                    className="mb-[6px] block text-[12px] uppercase tracking-[0.1em] text-gris"
                  >
                    ¿Tienes un cupón?
                  </label>
                  <div className="flex gap-2">
                    <input
                      id="cupon"
                      value={cuponInput}
                      onChange={(e) => setCuponInput(e.target.value)}
                      // C-037: dentro del <form>, Enter aquí aplicaría el CUPÓN,
                      // no debe enviar el pedido.
                      onKeyDown={(e) => {
                        if (e.key === "Enter") {
                          e.preventDefault();
                          aplicarCupon();
                        }
                      }}
                      placeholder="CÓDIGO"
                      className="min-w-0 flex-1 rounded-[10px] border border-linea px-3 py-2 text-[14px] uppercase outline-none focus:border-rosa-vivo"
                    />
                    <button
                      type="button"
                      onClick={aplicarCupon}
                      disabled={cuponPendiente || !cuponInput.trim()}
                      className="shrink-0 rounded-[10px] border border-rosa-vivo px-4 py-2 text-[13px] font-medium text-rosa-vivo transition-colors hover:bg-rosa-suave disabled:opacity-50"
                    >
                      {cuponPendiente ? "…" : "Aplicar"}
                    </button>
                  </div>
                  {cuponError && (
                    <p className="mt-1 text-[12px] text-rojo">{cuponError}</p>
                  )}
                </div>
              )}
            </div>
          )}

          {descuento > 0 && (
            <div className="mb-[10px] flex justify-between text-[14px] text-verde">
              <span>Descuento ({cupon?.codigo})</span>
              <span>−{pesos(descuento)}</span>
            </div>
          )}

          {resumen.preventa.map((r) => (
            <ControlAnticipo
              key={r.varianteId}
              renglon={r}
              nombre={articulos.find((a) => a.varianteId === r.varianteId)?.nombre ?? ""}
              valor={anticipos[r.varianteId]}
              onCambiar={(v) =>
                setAnticipos((prev) => {
                  const siguiente = { ...prev };
                  if (v === undefined) delete siguiente[r.varianteId];
                  else siguiente[r.varianteId] = v;
                  return siguiente;
                })
              }
            />
          ))}

          {saldoPosterior > 0 && (
            <div className="my-[8px] rounded-[12px] border border-[#E6CDD4] bg-rosa-suave p-[12px_14px] text-[12.5px] text-[#5a4750]">
              Llevas preventa · hoy pagas el{" "}
              <b className="text-dorado-osc">anticipo</b>.
              <br />
              Saldo posterior:{" "}
              <b className="text-dorado-osc">{pesos(saldoPosterior)}</b>
            </div>
          )}

          {/* Saldo a favor (puntos canjeados): solo si el cliente con sesión tiene */}
          {saldoDisponible > 0 && (
            <label className="my-2 flex cursor-pointer items-start gap-2 rounded-[12px] border border-[#E6CDD4] bg-rosa-suave p-[12px_14px] text-[13px] text-[#5a4750]">
              <input
                type="checkbox"
                checked={usarSaldo}
                onChange={(e) => setUsarSaldo(e.target.checked)}
                className="mt-[3px] accent-rosa-vivo"
              />
              <span>
                Usar mi saldo a favor (
                <b className="text-dorado-osc">{pesos(saldoDisponible)}</b>)
                <span className="block text-[11.5px] text-gris">
                  Se descuenta de lo que pagas hoy.
                </span>
              </span>
            </label>
          )}

          {saldoAplicado > 0 && (
            <div className="mb-[10px] flex justify-between text-[14px] text-verde">
              <span>Saldo a favor aplicado</span>
              <span>−{pesos(saldoAplicado)}</span>
            </div>
          )}

          <div className="mt-1 flex justify-between text-[16px] text-tinta">
            {/* B2 T8 (A/H10; docs/legal §4.2): con contra entrega se paga al recibir. */}
            <span>{legal && metodoPago === "contra_entrega" ? "Pagas al recibir, en efectivo:" : "A pagar hoy"}</span>
            <b className="font-serif text-[20px]">{pesos(aPagarFinal)}</b>
          </div>
          {saldoPosterior === 0 && (
            <div className="mt-1 text-right text-[12px] text-gris">
              Total del pedido: {pesos(total)}
            </div>
          )}

          {legal && (
            <Suspense fallback={null}>
              <BloqueLegal
                config={config}
                articulos={articulos}
                resumen={resumen}
                metodo={metodoPago}
                paqueteria={paqueteria}
                aceptaTerminos={aceptaTerminos}
                onTerminos={alCambiar("terminos", setAceptaTerminos)}
                aceptaPena={aceptaPena}
                onPena={alCambiar("pena", setAceptaPena)}
                aceptaPrivacidad={aceptaPrivacidad}
                onPrivacidad={alCambiar("privacidad", setAceptaPrivacidad)}
                pidePena={pidePena}
                errores={erroresCasillas}
                avisoPrivacidad={avisoPrivacidad}
                quienTeVende={quienTeVende}
              />
            </Suspense>
          )}

          {/* Mensaje de error anunciado por lectores de pantalla (aria-live). */}
          {error && (
            <div
              role="alert"
              className="mt-4 rounded-[12px] border border-[#E6B0B0] bg-[#FBEDED] p-[12px_14px] text-[13px] text-rojo"
            >
              {error}
              {enlaceEscribenos}
              {ajuste && (
                <button
                  type="button"
                  onClick={aplicarAjuste}
                  className="mt-2 block min-h-[44px] rounded-full border border-rojo bg-white px-4 text-[12.5px] font-semibold text-rojo"
                >
                  {ajuste.maximo > 0 ? `Ajustar mi carrito a ${ajuste.maximo}` : "Quitar esta preventa de mi carrito"}
                </button>
              )}
            </div>
          )}

          <Boton
            type="submit"
            disabled={pendiente || !alDia}
            className="mt-4 block w-full py-[15px] tracking-[0.1em] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {pendiente ? "Procesando…" : alDia ? "Confirmar pedido" : "Actualizando precios…"}
          </Boton>
          {/* Aviso legal: la compradora entrega datos personales aquí, así que
              debe ver y poder abrir el aviso de privacidad y los términos antes
              de confirmar (LFPDPPP). Abren en pestaña nueva para no perder el
              formulario a medio llenar. */}
          {!legal && (
            <p className="mt-3 text-center text-[12px] leading-relaxed text-gris">
              Al confirmar tu pedido aceptas nuestros{" "}
              <Link
                href="/legal/terminos"
                target="_blank"
                className="underline hover:text-tinta"
              >
                Términos y condiciones
              </Link>{" "}
              y el{" "}
              <Link
                href="/legal/aviso-privacidad"
                target="_blank"
                className="underline hover:text-tinta"
              >
                Aviso de privacidad
              </Link>
              .
            </p>
          )}
          {legal && (
            <p className="mt-2 text-center text-[12px] text-gris">
              {/* docs/legal §4.5. */}
              {textoBajoBoton(resumen, metodoPago, horasPago.contraEntrega)}
            </p>
          )}
          <Link
            href="/carrito"
            className="mt-3 block text-center text-[12.5px] text-gris underline hover:text-tinta"
          >
            ← Volver al carrito
          </Link>
        </div>
      </div>
    </form>
  );
}

function Campo({
  etiqueta,
  valor,
  onChange,
  placeholder,
  tipo = "text",
  name,
  autoComplete,
  inputMode,
  id,
  requerido,
}: {
  etiqueta: string;
  valor: string;
  onChange: (v: string) => void;
  placeholder?: string;
  tipo?: string;
  /** `name` del input (lo usan los gestores de contraseñas y el autocompletado). */
  name?: string;
  /** Token de `autocomplete` adecuado al campo (name, tel, email, etc.). */
  autoComplete?: string;
  /** Teclado virtual sugerido en móvil (tel, numeric…). */
  inputMode?: HTMLAttributes<HTMLInputElement>["inputMode"];
  /** Para llevar el foco al campo cuando falta (p. ej. el WhatsApp). */
  id?: string;
  /** Obligatorio según lo elegido: se anuncia con `aria-required`. */
  requerido?: boolean;
}) {
  return (
    <label className="mb-[14px] block">
      <span className="mb-[6px] block text-[12px] uppercase tracking-[0.1em] text-gris">
        {etiqueta}
      </span>
      <input
        type={tipo}
        name={name}
        id={id}
        aria-required={requerido || undefined}
        autoComplete={autoComplete}
        inputMode={inputMode}
        value={valor}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="w-full rounded-[10px] border border-linea bg-white px-[13px] py-[12px] font-sans text-[14px] text-tinta outline-none focus:border-rosa-vivo"
      />
    </label>
  );
}
