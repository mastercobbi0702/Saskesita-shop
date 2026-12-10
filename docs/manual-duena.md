# Manual de la tienda web Saskesita

Hola. Este manual es para ti, que llevas la tienda. Aquí está lo que puedes hacer en el panel, paso a paso, y qué hacer cuando algo no sale como esperabas.

Puedes usar el panel desde el celular o desde la computadora. Funciona igual en los dos; solo cambia dónde está el menú (lo vemos abajo).

> Cuando veas **[por confirmar]**, quiere decir que ese punto todavía no está decidido o que depende de algo que se configura fuera de la tienda web. Pregúntale a quien te ayuda con la parte técnica.
>
> Este manual describe la tienda web **con todas sus mejoras ya publicadas y encendidas**. [por confirmar: la fecha en que eso queda en la tienda en línea; hasta entonces, algunas pantallas, correos y plazos pueden no existir todavía o verse distintos]
>
> Los plazos que verás (48 horas para pagar, 7 días para liquidar, etc.) son los que trae la tienda web de fábrica. Los ves en **Configuración → Plazos**.

---

## Índice

1. [Entrar al panel](#1-entrar-al-panel)
2. [Cómo se mueve una por el panel](#2-cómo-se-mueve-una-por-el-panel)
3. [La pantalla «Hoy»](#3-la-pantalla-hoy)
4. [Pedidos de punta a punta](#4-pedidos-de-punta-a-punta)
5. [Catálogo](#5-catálogo)
6. [Portada](#6-portada)
7. [Configuración](#7-configuración)
8. [Correos: cuáles te llegan a ti y cuáles a tus clientas](#8-correos-cuáles-te-llegan-a-ti-y-cuáles-a-tus-clientas)
9. [Rutinas recomendadas](#9-rutinas-recomendadas)
10. [Si algo falla](#10-si-algo-falla)
11. [Otras secciones del panel](#11-otras-secciones-del-panel)

---

## 1. Entrar al panel

### Iniciar sesión

1. Abre `saskesitashop.com.mx/login`.
2. Escribe tu correo y tu contraseña, y toca **Iniciar sesión**.
3. Como eres parte del personal, la tienda web te lleva directo al panel (`/panel`).

Si olvidaste tu contraseña:

1. En la pantalla de inicio de sesión, toca **¿Olvidaste tu contraseña?** (`/recuperar`).
2. Escribe tu correo. Te llega un enlace.
3. Abre el enlace y escribe tu contraseña nueva (`/restablecer`).
4. Vuelves a la pantalla de inicio de sesión con el aviso «¡Contraseña actualizada!».

> El botón **Continuar con Google** también existe, pero es para las clientas. Tú entra con correo y contraseña. [por confirmar: si tu cuenta de personal también puede entrar con Google]

### Verificación en dos pasos (2FA)

La verificación en dos pasos pide, además de tu contraseña, un código de 6 números que cambia cada 30 segundos. Ese código sale de una aplicación autenticadora en tu celular (Google Authenticator, Authy, 1Password u otra parecida). Así, aunque alguien sepa tu contraseña, no puede entrar al panel.

**Para activarla (una sola vez):**

1. En el panel, ve a **Ajustes → Seguridad** (`/panel/seguridad/2fa`).
2. Toca **Activar verificación en dos pasos**.
3. Abre tu aplicación autenticadora y escanea el código QR que aparece. Si no puedes escanearlo, copia el código de texto que sale debajo.
4. Escribe el código de 6 números que te muestra la aplicación.
5. Toca **Verificar y activar**. Debe aparecer: «La verificación en dos pasos quedó activada para tu cuenta».

**Cada vez que entres después de activarla:**

1. Inicias sesión con correo y contraseña.
2. La tienda web te manda a la pantalla **Verificación en dos pasos** (`/verificar-2fa`).
3. Escribes el código de tu aplicación y listo.

> Importante:
> - Solo la cuenta de **administradora** puede abrir la pantalla de Seguridad.
> - Para que funcione, la verificación en dos pasos tiene que estar habilitada en la configuración de la base de datos. Si al tocar «Activar» sale «No se pudo iniciar la verificación en dos pasos», pide que la habiliten. [por confirmar: si ya está habilitada en la tienda en línea]
> - Existe una opción para que el panel **obligue** a todo el personal a activarla antes de entrar. [por confirmar: si ya está encendida]
> - Si pierdes o cambias de celular, no podrás sacar el código. [por confirmar: el procedimiento para recuperar el acceso; hoy no hay un botón en el panel para eso]

### Quién ve qué

Hay tres tipos de cuenta de personal:

| Cuenta | Qué puede ver |
|---|---|
| **Administradora** (tú) | Todo. |
| **Auxiliar** | Hoy, Pedidos, Comprobantes, Envíos y Preventas. No ve dinero de reembolsos, productos ni configuración. |
| **Almacén** | Hoy e Inventario. |

[por confirmar: cómo se da de alta a una auxiliar o a alguien de almacén; no hay una pantalla para eso en el panel]

---

## 2. Cómo se mueve una por el panel

**En la computadora** el menú está a la izquierda, en cinco grupos:

- **Hoy**: la pantalla principal.
- **Ventas**: Pedidos, Comprobantes, Envíos, Reembolsos y créditos, Clientes.
- **Catálogo**: Productos, Preventas, Inventario, Categorías, Series, Fabricantes.
- **Tienda**: Portada, Cupones, Boletín.
- **Ajustes**: Configuración, Textos legales, Seguridad, Reportes.

**En el celular** el menú está abajo, en una barra con botones grandes. Para la administradora son: **Hoy**, **Comprobantes**, **Pedidos**, **Preventas** y **Más**. En **Más** está todo lo demás.

Otros detalles que te van a ayudar:

- Junto a **Comprobantes** sale un número: son los comprobantes por revisar. Ese mismo número aparece en el título de la pestaña del navegador, por ejemplo «(3) Panel · Saskesita».
- Junto a **Reembolsos y créditos** sale otro número: el dinero que tienes que transferir a clientas.
- Si dejas el panel abierto y vuelves después, se actualiza solo.
- Antes de cualquier acción importante (cancelar, aprobar, transferir), el panel te pide confirmar. Lee el mensaje: dice exactamente qué va a pasar.
- Para salir, toca **Cerrar sesión** (abajo a la izquierda en la computadora; arriba a la derecha en el celular).

---

## 3. La pantalla «Hoy»

**Dónde:** `/panel` (es lo primero que ves al entrar).

«Hoy» es tu lista de pendientes. No muestra números de ventas (eso está en Reportes): muestra **lo que tienes que hacer**, ordenado por urgencia. Cada tarjeta dice cuántos casos hay, cuál es el más viejo y trae un botón que te lleva justo a donde lo resuelves.

Colores:

- **Rojo**: ya es urgente o pasó su plazo.
- **Ámbar**: va para urgente.
- Sin color: está a tiempo.

Si no tienes nada pendiente, ves **«Todo al día ✦»**.

Las tarjetas, en el orden en que aparecen:

| Tarjeta | Qué significa | A dónde te lleva |
|---|---|---|
| Comprobantes por revisar | Clientas que subieron su comprobante de transferencia | `/panel/validacion-pagos/rapida` |
| Pagos tardíos por decidir | Pagaron después de que su pedido se canceló por plazo | `/panel/validacion-pagos?pestana=tardios` |
| La clienta canceló: no enviar | Pedidos que la clienta canceló hoy. **No los mandes.** | `/panel/pedidos?estado=cancelado` |
| Contra entregas por coordinar | Entregas en Acapulco para hoy o mañana | `/panel/envios` |
| Por preparar y por enviar | Pedidos pagados sin preparar y enviados sin guía | `/panel/envios` |
| Reembolsos por transferir | Dinero que debes devolver (reembolsos y pagos de más) | `/panel/reembolsos?pestana=por-transferir` |
| Devoluciones y reclamaciones | Devoluciones por recibir y reclamaciones por responder | `/panel/reembolsos?pestana=devoluciones` |
| Propuestas de retraso por confirmar | Preventas muy atrasadas para las que el sistema propone compensar | `/panel/reembolsos?pestana=propuestas` |
| Compensaciones esperando elección | Clientas que llevan más de 7 días sin elegir cómo recibir su dinero | `/panel/reembolsos?pestana=esperando-eleccion` |
| Preventas | Preventas que cierran hoy, liquidaciones que vencen, piezas atrasadas y correos de «¡Llegó!» que no se entregaron | `/panel/preventas` y otras |
| Esperando pago que vence hoy | Transferencias que vencen hoy y todavía no tienen comprobante | `/panel/validacion-pagos?pestana=esperando` |
| Enviados sin entregar | Paquetes con más de 20 días hábiles sin marcarse como entregados | `/panel/envios` |
| Catálogo | Productos sin foto, sin país de origen, preventas sin fecha, poco inventario y gente esperando con «Avísame» | `/panel/productos` o `/panel/inventario` |

> Si una tarjeta trae teléfono, también sale un enlace de **WhatsApp** para escribirle a la clienta directo.

---

## 4. Pedidos de punta a punta

### 4.1 Los estados de un pedido

| Estado (como lo ves en el panel) | Qué quiere decir |
|---|---|
| **Pendiente de pago** | La clienta hizo el pedido y todavía no paga. Lo que pidió queda apartado. |
| **Por validar** | Subió su comprobante y está esperando que lo revises. |
| **Preventa** | Pagó el anticipo de una preventa. Falta que llegue la pieza y que liquide el saldo. |
| **Pagado** | El pago está confirmado. Ya puedes prepararlo. |
| **En preparación** | Lo estás empacando. |
| **Enviado** | Ya salió con su guía de paquetería. |
| **En reparto** | La paquetería lo está entregando. |
| **Entregado** | Ya lo recibió. |
| **Cancelado** | No se surte. |

El camino normal es: **Pendiente de pago → Por validar → Pagado → En preparación → Enviado → En reparto → Entregado**.

### 4.2 Ver la lista y el detalle

- **Lista de pedidos:** `/panel/pedidos`. Arriba hay filtros: Todos, Por validar, Pagado, Preventa, En preparación, Enviado, Entregado y Cancelado.
- **Detalle de un pedido:** toca **Ver** en la lista (`/panel/pedidos/<número>`). Ahí ves:
  - los artículos, el subtotal, el envío y el total (y, si es preventa, el anticipo y el saldo pendiente);
  - la dirección de envío;
  - los pagos y sus comprobantes;
  - los datos de la clienta (correo, teléfono y si compró con cuenta o como invitada);
  - el historial de todo lo que le ha pasado al pedido;
  - las acciones: cambiar estado, capturar guía, cobro contra entrega y cancelar.

**El enlace a «Mi pedido».** Cada clienta recibe por correo un enlace para ver su pedido, subir su comprobante, cancelar o pedir una devolución. En el detalle del pedido ves cuántos enlaces hay y cuándo se usó el último. Desde ahí puedes:

- **Reenviar el enlace**, si la clienta no lo encuentra.
- **Corregir correo** (solo administradora), si lo escribió mal. Escribes el correo correcto y el motivo. Los enlaces viejos dejan de servir, se avisa al correo anterior y llega un enlace nuevo al correcto.
- **Marcar rebotado**, si sabes que un correo no le llegó. Escribes qué pasó.

### 4.3 Pago por transferencia y revisión de comprobantes

**Cómo funciona para la clienta:**

1. Hace su pedido y elige transferencia. Ve tu CLABE, banco y titular (los que pusiste en Configuración).
2. Tiene **48 horas** para transferir y subir su comprobante desde «Mi pedido». 24 horas antes de que venza le llega un recordatorio.
3. Si no sube nada a tiempo, el pedido se cancela solo y lo apartado se libera.

**Dónde revisas:** **Ventas → Comprobantes** (`/panel/validacion-pagos`). Tiene cuatro pestañas:

- **Por revisar**: comprobantes nuevos.
- **Pagos tardíos**: llegaron después de que el pedido se canceló por plazo.
- **Esperando pago**: pedidos que todavía no tienen comprobante.
- **Archivados**: lo que ya revisaste.

**Revisión rápida (ideal en el celular):** `/panel/validacion-pagos/rapida`. Te muestra un comprobante a la vez; al terminar con uno, toca **Siguiente →**.

**Para aprobar un comprobante:**

1. Abre el comprobante (toca la imagen o **Abrir en otra pestaña →** si es PDF).
2. Revisa en tu banco que el dinero sí entró.
3. Toca **✓ Aprobar**.
4. Marca **¿El monto coincide?** Si no coincide, escribe el **Monto recibido**; el panel te dice si sobra o falta.
5. Si quieres, escribe la **Clave de rastreo**.
6. Toca **Confirmar aprobación**. El pedido pasa a **Pagado** y a la clienta le llega el correo «Verificamos tu pago».

> Si pagó **de más**, se crea sola una compensación por la diferencia y la verás en Reembolsos y créditos.

**Para rechazar un comprobante:**

1. Toca **✕ Rechazar**.
2. Elige un motivo rápido o escribe el tuyo. **La clienta lo va a leer**, así que escríbelo con amabilidad:
   - «No se ve la referencia»
   - «El monto no coincide»
   - «No es de esta cuenta»
   - «Otro…»
3. Si el problema es que **faltó dinero**, deja marcada **Falta dinero (no gasta un intento)** y escribe **Cuánto falta**.
4. Toca **Confirmar rechazo**. La clienta recibe el correo «Necesitamos otro comprobante» y tiene **48 horas más** para subir otro.

> Cada clienta tiene **3 intentos**. Un rechazo por «falta dinero» no le gasta un intento.
> Si dos pedidos traen el **mismo archivo**, el panel te avisa con «⚠ Mismo archivo que…».

**Otras acciones en Comprobantes:**

- **Extender plazo** (en «Esperando pago»): le das de 1 a 168 horas más. Escribe el motivo. La clienta recibe un correo con su nuevo plazo.
- **Extender en bloque**: amplía de 1 a 48 horas todos los pagos por transferencia que vencen en las próximas 24 horas (no toca los que ya tienen un comprobante en revisión ni los que llegaron al tope de 7 días).
- **Adjuntar comprobante de WhatsApp**: si la clienta te mandó el comprobante por WhatsApp, lo subes tú.
- **Lo vi en mi banco**: si viste el depósito en tu banco aunque no haya comprobante. Escribes qué viste.
- **Registrar el pago y compensar**: entró dinero, pero el pedido ya no se puede surtir (por ejemplo, un pago tardío). Se registra el pago y se crea una compensación para la clienta.
- **Cerrar sin aviso** (solo administradora): para cerrar una revisión **sin** mandar correo. Úsalo solo si **no entró dinero**.

**Pagos tardíos:** en la pestaña **Pagos tardíos** decides si **✓ Reactivar** el pedido (si todavía hay piezas) o **Registrar el pago y compensar**. Si no se puede reactivar, el panel te dice por qué.

### 4.4 Contra entrega (solo Acapulco)

La contra entrega es para entregar en persona en Acapulco y cobrar en efectivo. Los puntos de entrega son:

- Walmart Las Palmas Diamante (Colosio)
- Zócalo de Acapulco
- Galerías Acapulco
- Galerías Diana

Lo apartado se guarda **72 horas corridas**.

**Dónde:** **Ventas → Envíos**, filtro **Contra entrega por cobrar** (`/panel/envios`), o en el detalle del pedido, sección **Cobro contra entrega**. En «Hoy» salen en la tarjeta «Contra entregas por coordinar».

Pasos:

1. Escríbele a la clienta por WhatsApp para quedar en el punto y la hora.
2. Cuando te pague, toca uno de estos botones:
   - **✓ Pagado**: si te pagó **antes** de entregarle. El pedido pasa a Pagado y se descuenta del inventario. Después lo marcas como Entregado.
   - **Entregado y pagado**: si le entregaste y te pagó **en el mismo momento**. Queda entregado y pagado.
3. Si no se pudo ver a tiempo, puedes **Extender plazo** desde «Esperando pago».

### 4.5 Preventas: anticipo y liquidación

Una preventa es un producto que todavía no llega. La clienta paga un **anticipo** para apartarlo y, cuando llega, paga el **saldo** (liquida).

**El camino de una preventa:**

1. **La clienta aparta:** paga el anticipo (por transferencia, se revisa igual que cualquier comprobante). El pedido queda en **Preventa** y le llega «Tu preventa quedó apartada».
2. **Llega la mercancía:** tú registras la llegada (ve el punto 4.5.1). Las clientas cuyo pedido quedó completo reciben el correo **«¡Llegó tu preventa!»**.
3. **Liquidación:** desde que le llega ese correo, la clienta tiene **7 días** para pagar el saldo. 2 días antes le llega un recordatorio.
4. **Gracia:** si se le pasa, tiene **3 días de gracia**.
5. **Si no liquida:** se cancela su preventa. Lo que pasa con su anticipo depende de la regla que tengas en Configuración (pasa a saldo a favor o se retiene, ve el punto 7).

#### 4.5.1 Registrar que llegó una preventa

**Dónde:** **Catálogo → Preventas** (`/panel/preventas`) → toca el producto (`/panel/preventas/<id>`).

1. En **Registrar llegada**, elige la variante y escribe cuántas **Piezas que llegaron**.
2. Toca **Ver reparto**. El panel te enseña a quién le tocan, en el orden en que compraron.
3. Revisa y toca **Confirmar llegada**.

Ya no se marca pedido por pedido: el reparto se hace solo, en orden de compra.

Si sobraron piezas y alguien sigue esperando, verás **Repartir las N disponibles**.

#### 4.5.2 «Ya le avisé»

Si el correo de «¡Llegó!» no le llegó a la clienta y tú le avisaste por WhatsApp:

1. Ve a **Comprobantes → Esperando pago**.
2. Busca su pedido y toca **Ya le avisé**.
3. En ese momento arranca su plazo de 7 días y se le vuelve a mandar el correo.

> En «Hoy», la tarjeta **Preventas** te avisa si hay correos de liquidación sin entregar.

#### 4.5.3 Otras acciones de la preventa (en `/panel/preventas/<id>`)

- **Cambiar fecha y avisar**: pones la nueva fecha estimada de llegada. A cada clienta con esa preventa abierta le llega el correo «Nueva fecha estimada». Los 90 días se siguen contando desde la fecha que vio cuando compró.
- **Cerrar ahora**: nadie más puede apartar esta preventa.
- **Pasar a existencia**: el producto deja de ser preventa y lo que hay se vende normal.
- **Cancelar la preventa a todas**: cuando el proveedor la cancela. Cada clienta con anticipo verificado recibe su opción de compensación. El producto deja de verse en la tienda web.
- **Saltar** a una clienta de la fila: lo que tenía guardado pasa a la siguiente, y ella conserva su lugar para la próxima llegada.

#### 4.5.4 En el detalle de un pedido con preventa

En `/panel/pedidos/<número>`, sección **Preventa**, puedes marcar renglones y:

- **Registrar llegada de lo marcado.**
- **Cancelar lo marcado…** (porque el proveedor la canceló o por un retraso de más de 90 días). Se le compensa lo que pagó por esos renglones.
- Si el pedido mezcla **existencia y preventa** y la preventa se atrasó, la clienta puede pedir que le mandes ya lo que tienes en existencia. Lo registras con **Registrar lo que pidió**; ella paga un envío extra (lo revisas en Comprobantes) y luego usas **Enviar lo de existencia** con su paquetería y guía.

#### 4.5.5 Retrasos de más de 90 días

Si una preventa pasa de 90 días de retraso, el sistema prepara una **propuesta** de compensación. La ves en **Reembolsos y créditos → Propuestas de retraso**.

- **Confirmar las seleccionadas**: les llega un correo a las clientas para que elijan qué prefieren.
- **Descartar**: solo con uno de dos motivos: «Ya llegó» o «Sí viene: ya moví la fecha estimada».
- Si no haces nada, la propuesta sale sola a los **3 días hábiles**.

### 4.6 Envíos y guía

**Dónde:** **Ventas → Envíos** (`/panel/envios`). Filtros: Todos, Pagado, En preparación, Enviado, En reparto, Esperando pago y Contra entrega por cobrar.

Paqueterías: **Estafeta**, **FedEx** y **Correos de México**.

Pasos para mandar un pedido pagado:

1. (Opcional) Pásalo a **En preparación** cuando lo empaques. A la clienta le llega «Estamos preparando tu pedido».
2. En **Paquetería y guía**, elige la paquetería y escribe el **número de guía**.
3. Toca **✓ Marcar como enviado**. El pedido pasa a **Enviado** y a la clienta le llega «Tu pedido va en camino» con su guía.
4. Cuando sepas que está en reparto, pásalo a **En reparto** (opcional).
5. Cuando lo reciba, pásalo a **Entregado**.

> Si te equivocaste en la guía, cámbiala y toca **Actualizar guía**. El estado no cambia y a la clienta le llega «Actualizamos la guía de tu envío».
> La tienda web no rastrea los paquetes por su cuenta: **tú** marcas En reparto y Entregado. Si un paquete lleva más de 20 días hábiles sin marcarse, sale en «Hoy».
> No se puede preparar ni enviar una preventa que todavía tiene saldo pendiente.

### 4.7 Cancelaciones

**Dónde:** detalle del pedido, sección **Cancelar pedido** (`/panel/pedidos/<número>#cancelar`). Sale en cualquier pedido que no esté entregado ni cancelado.

**Si cancelas tú:**

1. Toca **✕ Cancelar pedido**.
2. Escribe el **Motivo de la cancelación**.
3. Si la clienta ya había pagado, elige **Qué pasa con su dinero**:
   - **Ofrecerle elegir**: le llega un correo para que escoja.
   - **Saldo a favor (ya lo eligió)**.
   - **Reembolso a su cuenta (ya lo eligió)**: te pide titular, banco y CLABE.
   - **Ya se resolvió fuera de la tienda web**: escribes cómo.
4. Si ella lo eligió por WhatsApp o correo, indica por dónde y copia lo que te dijo.
5. Toca **✕ Confirmar cancelación**. Lo apartado se libera y el inventario se repone.

> Si el paquete **ya salió**, el sistema repone el inventario igual, pero la pieza todavía no está contigo. Revisa que regrese antes de venderla otra vez.

**Si la clienta te pidió cancelar por WhatsApp o correo:**

1. Toca **La clienta canceló…**.
2. Indica si fue por WhatsApp o por correo y copia su mensaje.
3. Marca **El teléfono del mensaje coincide con el del pedido**.
4. Si es un pedido mezclado, elige **Todo el pedido** o **Solo lo de preventa**.
5. Toca **Registrar cancelación de la clienta**. Ella elegirá qué hacer con su dinero.

La clienta también puede cancelar ella misma desde «Mi pedido». Cuando lo hace, te llega el correo «La clienta canceló» y aparece en «Hoy» como **«La clienta canceló: no enviar»**.

### 4.8 Devoluciones y «Marcar recibida»

**Dónde:** **Ventas → Reembolsos y créditos → Devoluciones** (`/panel/reembolsos?pestana=devoluciones`).

La clienta puede pedir una devolución desde «Mi pedido» (botón «Quiero devolverlo») o escribirte. Si te escribe, la registras tú con **Registrar una devolución o reclamación** (buscas el pedido, eliges el tipo y por dónde te escribió).

Tipos de devolución:

- Cancelación después de recibir
- Pieza dañada o con defecto
- Faltan piezas
- Llegó una pieza distinta
- Paquete perdido

**Plazos:** tienes **15 días** para responder. A los 10 días la tarjeta se pone en ámbar y a los 15, en rojo («Pasó el plazo legal de 15 días para responder»).

Pasos:

1. Cuando la clienta mande la pieza, captura la guía de regreso y la fecha, y toca **Guardar envío**.
2. Cuando la pieza **te llegue**, toca **Marcar recibida**:
   - Elige si llegó **Por paquetería** o **En persona** en uno de los puntos de Acapulco.
   - Escribe una nota (lo que viste al abrirla).
   - Confirma.
3. Al marcarla recibida:
   - Las piezas regresan al inventario.
   - Se crea el **reembolso**. Si devolvió todo el pedido, el pedido se cancela y el reembolso es por lo pagado, menos lo que no se devuelve (el envío extra ya usado y, si las reglas legales lo piden, el envío). Si devolvió solo algunas piezas, el reembolso es por el valor de esas piezas, sin envío.

**Para rechazar una devolución**, toca **Rechazar devolución** y elige el motivo:

- La pieza está usada
- Llegó incompleta
- Llegó sin su empaque

La pieza se le regresa a la clienta, a su costo.

### 4.9 Reembolsos, saldo a favor y compensaciones

**Dónde:** **Ventas → Reembolsos y créditos** (`/panel/reembolsos`). Solo la administradora la ve.

Una **compensación** es el dinero que le debes a una clienta: por un pedido cancelado con pago, un pago de más, una preventa cancelada o atrasada, una devolución, etc. La clienta elige cómo recibirlo:

- **Reembolso por transferencia** a su CLABE.
- **Saldo a favor** en la tienda web (en algunos casos con un bono extra; ve Configuración).
- **Prefiere esperar** (en preventas atrasadas).
- **Efectivo en un punto de entrega.**
- **Abonar al saldo de su preventa.**

Pestañas:

| Pestaña | Qué hay |
|---|---|
| Por transferir | Reembolsos que ya eligió y tienes que transferir |
| Esperando elección | Clientas que todavía no eligen |
| Propuestas de retraso | Ve el punto 4.5.5 |
| Saldo a favor pendiente de cuenta | Eligieron saldo a favor pero compraron como invitadas: se les entrega cuando creen su cuenta |
| Por atender | Pedidos cancelados con dinero sin compensar |
| Por confirmar (sistema anterior) | Reembolsos que venían de la versión anterior de la tienda |
| Devoluciones | Ve el punto 4.8 |
| Historial | Lo que ya se cerró |

**Para transferir un reembolso:**

1. En **Por transferir**, toca **Mostrar CLABE** y luego **Copiar CLABE**.
2. Haz la transferencia desde tu banco.
3. Vuelve al panel. Elige **Transferencia a su CLABE**, escribe la **Clave de rastreo o referencia** y, si quieres, sube el comprobante.
4. Toca **Marcar transferido** y confirma con **Sí, ya transferí**. A la clienta le llega «Te devolvimos tu dinero» con la referencia.

> Tienes **5 días hábiles** para transferir. La tarjeta te dice desde cuándo y hasta cuándo («Transferir antes del…»).

**Otras acciones:**

- **Registrar elección**: si la clienta te dijo por WhatsApp cómo quiere su dinero. Marca que el mensaje vino del teléfono del pedido.
- **Marcar entregado en efectivo**: si le diste el dinero en persona.
- **Reabrir (rebotó)**: si el banco te regresó la transferencia. La compensación vuelve a esperar su elección y se borra la CLABE. A ella le llega «Tu banco rechazó la transferencia».
- **Registrar bonificación**: le sumas dinero extra, aparte de lo que pagó.
- **Cancelar compensación**: el dinero vuelve a quedar en «Por atender».
- **Ofrecer compensación** (en «Por atender»): para un pedido cancelado con dinero que nadie ha compensado.

**Saldo a favor:** cuando se emite, a la clienta le llega «Tienes saldo a favor» y lo puede usar en su próxima compra. Antes de que venza le llega «Tu saldo a favor vence pronto». [por confirmar: cuánto tiempo dura el saldo a favor antes de vencer]

### 4.10 Mercado Pago

Por ahora la tienda web cobra **solo con transferencia y contra entrega**. Mercado Pago está apagado y se enciende más adelante desde Configuración (ve el punto 7). Mientras esté apagado, las clientas no lo ven.

---

## 5. Catálogo

### 5.1 Productos

**Dónde:** **Catálogo → Productos** (`/panel/productos`). Para uno nuevo: **Nuevo producto** (`/panel/productos/nuevo`). Para cambiar uno: **Editar** (`/panel/productos/<id>/editar`).

El formulario tiene estas partes:

1. **Datos básicos**: nombre, dirección web (se genera sola si la dejas vacía), categoría, precio base, **país de origen**, estado y descripción.
2. **Imágenes del producto**: sube tus fotos.
3. **Preventa**: actívala si el producto todavía no llega (ve el punto 5.3).
4. **Variantes**: talla o color, cada una con su SKU, inventario y precio. Si el producto no tiene variantes, deja una sola fila. Puedes anotar **Detalles del empaque** (por ejemplo, «caja con esquina golpeada»).
5. **Fabricante, serie y especificaciones**: fabricante, serie, escala y material. Salen en «Especificaciones» en la ficha del producto.
6. **Ficha técnica**: datos extra que tú quieras, como «Material → Algodón 100 %».

Al final, toca **Crear producto** o **Guardar cambios**.

**Estados de un producto:**

- **Borrador**: no se ve en la tienda web.
- **Activo**: publicado.
- **Inactivo**: oculto.

> **Para publicar (pasar a Activo) necesitas una foto y el país de origen.** Si falta alguno, lo puedes guardar como borrador, pero no publicarlo. Si un producto que ya estaba publicado se queda sin foto o sin país, sigue publicado, pero aparece en «Hoy» hasta que lo completes.

### 5.2 Fotos

- Solo se aceptan imágenes, de **5 MB como máximo** cada una.
- Para quitar una foto, toca la **✕** de la miniatura.
- Si la subida falla, sale «No se pudo subir una de las imágenes. Inténtalo de nuevo.».

### 5.3 País de origen

Es **obligatorio para publicar** y sale en la ficha del producto. Puedes escribirlo o elegir uno de la lista: Japón, China, Corea del Sur, Taiwán, Estados Unidos, México, Tailandia o Vietnam.

### 5.4 Preventa en el producto

En la sección **Preventa** del formulario:

1. Marca la casilla para activarla.
2. **Anticipo mínimo**: un **porcentaje del precio** o un **monto fijo por pieza**.
3. **Fecha estimada de llegada**: obligatoria y en el futuro si el producto está activo. La clienta ve el mes y el año.
4. **Cierre, cupo y límite** (opcionales):
   - **Cierre de la preventa** (hora del Centro): después de esa hora ya no se aparta. Vacío = sin cierre.
   - **Cupo (piezas)**: vacío = sin límite. Si quedan 10 o menos, la ficha dice «Quedan N lugares».
   - **Límite por persona**: piezas por clienta (mismo correo o teléfono), sumando todos sus pedidos.

> Si una preventa activa se queda sin fecha estimada futura, la lista de productos te avisa: muévela o desactívala.

### 5.5 Existencias (inventario)

**Dónde:** **Catálogo → Inventario** (`/panel/inventario`). Es un solo inventario para la tienda web y los bazares, y cada cambio queda registrado.

Para ajustar:

1. Busca la variante.
2. Usa **−** y **+** o escribe la cantidad nueva.
3. Elige el **Motivo**: **Ajuste**, **Reabasto** o **Merma**.
4. Confirma. El panel te dice de cuánto a cuánto pasa.

Cuando quedan **3 piezas o menos**, la variante sale marcada como **Bajo**.

> Cuando apartan, pagan o cancelan pedidos, el inventario se mueve solo. No lo ajustes a mano por eso.

### 5.6 Agotados

**Dónde:** **Ajustes → Configuración → Mostrar agotados en la tienda** (`/panel/configuracion#agotados`).

- **Encendido**: lo que no se puede comprar sí sale en las listas, marcado y al final.
- **Apagado**: las listas solo muestran lo que se puede comprar. La ficha de cada producto se sigue pudiendo abrir.

### 5.7 «Avísame»

Cuando algo está agotado (o una preventa está llena o cerrada), la clienta puede dejar su correo con **«Avísame»**.

- En **Inventario**, arriba, la sección **Gente esperando con «Avísame»** te dice cuántas personas esperan cada cosa, empezando por lo más pedido.
- **El aviso sale solo**: en cuanto vuelve a haber piezas (por un reabasto, una llegada o un pedido cancelado), o cuando se libera un lugar o se reabre una preventa, a esas personas les llega un correo como «Volvió … a la tienda».
- Cada persona puede darse de baja desde el enlace de su correo.

### 5.8 Categorías, series y fabricantes

- **Categorías** (`/panel/categorias`): los grupos del catálogo.
- **Series** (`/panel/series`): por ejemplo, el anime o la colección. Aquí eliges cuáles salen en la portada con **Mostrar en la portada** y su **Orden**.
- **Fabricantes** (`/panel/fabricantes`): la marca de cada producto.

---

## 6. Portada

**Dónde:** **Tienda → Portada** (`/panel/portada`). Es lo primero que ven las clientas al entrar.

### 6.1 Marquesina de avisos

Es la franja de avisos que se mueve en la parte de arriba.

1. Toca **+ Agregar aviso**.
2. Escribe el texto: **90 caracteres como máximo**.
3. Si quieres, pon **Desde** y **Hasta** (hora del Centro). Sin fechas, el aviso se queda hasta que lo quites.
4. Revisa la vista previa.
5. Toca **Guardar marquesina**.

- Puedes tener hasta **4 avisos**.
- Para quitar uno, toca **Quitar aviso N** y guarda.
- Si no hay avisos vigentes, la marquesina no se muestra.

### 6.2 Destacado

En **Colección destacada del héroe** eliges el producto grande de la portada.

1. Elige el producto en la lista (solo salen productos activos y con foto).
2. Toca **Guardar destacado**.

Si eliges **Ninguno**, la portada usa el producto más nuevo con foto.

### 6.3 Colecciones por serie

La portada también muestra las series que marcaste en **Series**, en el orden que les diste. Para cambiarlas, toca **Elegir y ordenar en Series**.

---

## 7. Configuración

**Dónde:** **Ajustes → Configuración** (`/panel/configuracion`). Solo la administradora la ve. Cada bloque tiene su propio botón de guardar; cuando sale **✓ Guardado**, ya quedó.

### 7.1 Datos bancarios (CLABE)

Son los que ve la clienta cuando elige transferencia.

1. Escribe el **Banco**, el **Titular de la cuenta** y la **CLABE interbancaria** (18 números).
2. Toca **Guardar cambios**.

> Revísala dos veces: si la CLABE está mal, el dinero de las clientas se va a otra cuenta.

### 7.2 Datos de la tienda

- **Contacto**: WhatsApp, correo, ciudad, Facebook e Instagram. Se muestran en la tienda web. **Ese correo también recibe el aviso diario de inventario bajo.**
- **Horario de atención**: lo leen los correos y «Mi pedido».
- **Datos del proveedor**: nombre comercial, tipo de persona (física o moral), titular o razón social, RFC, domicilio para reclamaciones y devoluciones (distinto de tu casa), código postal, teléfono y correo. Salen en «Quién te vende», en el ticket y en los correos. El bloque te dice qué falta.

### 7.3 Envíos

- **Tarifas de envío**: lo que cuesta cada paquetería (Estafeta, FedEx, Correos de México) para pedidos de hasta 3 piezas.
- **Envío desde 4 piezas**: la tarifa por paquetería cuando el pedido trae 4 piezas o más.
- **Envío gratis**: el monto a partir del cual el envío no se cobra.
- **Tiempos de entrega**: mínimo y máximo de días hábiles por paquetería, más el texto de **Entrega en Acapulco**. Con esto, la ficha y el checkout muestran la fecha estimada de entrega antes de pagar.
- **Días inhábiles**: los oficiales ya vienen cargados. Puedes **Agregar día** para tus vacaciones, con su motivo. Los días que agregues alargan los plazos de las clientas, no los de la tienda.

### 7.4 Textos

- **Textos legales** (`/panel/legales`): Términos y condiciones, Aviso de privacidad y Devoluciones. Editas el texto y tocas **Guardar documento**. Mientras no guardes uno, la tienda web muestra su texto oficial.
- **Versiones publicadas de los Términos**: cuando publicas una versión (**Publicar versión**), ya no se puede cambiar ni borrar, y cada pedido guarda la versión que aceptó la clienta.

> Cambia los textos legales solo con el visto bueno del abogado.

### 7.5 Correos de la tienda

En **Correos de la tienda** (`/panel/configuracion#correos`):

1. Escribe los correos que reciben los avisos de la tienda, uno por línea.
2. Toca **Guardar correos**.
3. Toca **Enviar prueba** y **Enviar prueba programada**, y revisa que te lleguen.

Si necesitas silenciar los correos un rato, marca **Pausar los avisos**. Mientras esté marcada, **no sale ningún correo**, ni a ti ni a las clientas. Acuérdate de quitarla.

### 7.6 Otros bloques (cámbialos solo si sabes por qué)

- **Plazos**: solo lectura. Son los tiempos que usa la tienda web (48 h para subir comprobante, 7 días para liquidar, etc.). Cada pago guarda los plazos del momento en que se creó.
- **Bono y detector de retrasos**: el bono en saldo a favor cuando falla el proveedor o hay retraso, y el detector de preventas atrasadas (90 días).
- **Reglas legales (dependen del abogado)**: qué pasa con el anticipo si una preventa no se liquida (pasa a saldo a favor o se retiene), quién paga el envío extra de lo de existencia, si se pide consentimiento al capturar una CLABE y si se descuenta el envío al cancelar después de recibir. Cambia estas reglas solo con el abogado y publica los Términos el mismo día.
- **Mercado Pago**: **Encender Mercado Pago** o **Apagar Mercado Pago**. Para encenderlo, primero tienen que estar listas varias cosas técnicas y el panel te dice cuáles faltan. [por confirmar: cuándo se enciende; hoy está en fase 2]

---

## 8. Correos: cuáles te llegan a ti y cuáles a tus clientas

### 8.1 Los que te llegan a ti

Llegan a los correos que pusiste en **Correos de la tienda**, salvo el de inventario bajo, que llega al correo de **Contacto**.

| Correo | Cuándo |
|---|---|
| Pedido nuevo (o «N pedidos nuevos» si son varios juntos) | Cuando entra un pedido |
| Comprobante por revisar | Cuando una clienta sube su comprobante |
| Pago tardío por revisar | Cuando llega un pago después del plazo |
| Reembolso por transferir | Cuando una clienta elige reembolso |
| La clienta canceló | Cuando una clienta cancela desde «Mi pedido» |
| La clienta quiere devolver piezas | Cuando pide una devolución |
| Resumen del día | Todos los días a las 8:00 a. m. (hora del Centro), solo si hay algo que contar |
| ⚠️ Stock bajo | Todos los días, con las variantes que tienen poco inventario |
| Prueba de correo de la tienda web | Cuando tocas «Enviar prueba» |

### 8.2 Los que les llegan a tus clientas

**Pedido y pago**

- Recibimos tu pedido
- Recuerda subir tu comprobante
- Recibimos tu comprobante
- Necesitamos otro comprobante (cuando lo rechazas)
- Te dimos más tiempo para pagar (cuando extiendes el plazo)
- Pagaste de más
- Verificamos tu pago / Registramos tu pago / Reactivamos tu pedido
- Cancelamos tu pedido (por plazo vencido o porque lo cancelaste tú)

**Envío**

- Estamos preparando tu pedido
- Tu pedido va en camino (con la guía)
- Actualizamos la guía de tu envío
- Tu paquete está en reparto
- Tu pedido fue entregado / Entregado y pagado (contra entrega)

**Preventa**

- Tu preventa quedó apartada
- ¡Llegó tu preventa!
- Te quedan 2 días para pagar tu saldo
- Tu plazo venció: tienes 3 días de gracia
- Recibimos tu saldo
- Cancelamos tu preventa
- Tu preventa se atrasó: ¿qué prefieres?
- Nueva fecha estimada para tu …
- Paga el envío de tus piezas en existencia / Te enviamos tus piezas en existencia

**Dinero**

- Elige cómo recibir tu dinero (y su recordatorio)
- Cancelaste tu compra
- Recibimos tu solicitud de devolución / Recibimos tu devolución
- Registramos tu reembolso / Te devolvimos tu dinero
- Tu banco rechazó la transferencia
- Tienes saldo a favor / Tu saldo a favor vence pronto

**Acceso a «Mi pedido»**

- Tu enlace a «Mi pedido» / Tu enlace nuevo a «Mi pedido» (el enlace dura 30 días)
- Alguien recuperó el acceso a tu pedido
- Cambiamos el correo de tu pedido

**«Avísame»**

- Volvió … a la tienda
- Se liberó un lugar en la preventa de …
- Volvió a abrir la preventa de …

**Cuenta**

- Confirmar el correo y recuperar la contraseña. Estos los manda el sistema de cuentas, no la tienda web. [por confirmar: el texto exacto y el remitente de esos correos]

> Si un correo no se pudo entregar a tiempo, sale en el «Resumen del día» y, si es de una preventa, en «Hoy».

---

## 9. Rutinas recomendadas

### Cada día (unos 15 minutos)

1. Abre **Hoy** (`/panel`) por la mañana. Lee el **Resumen del día** que te llegó por correo.
2. Revisa los **comprobantes** con la **Revisión rápida** (`/panel/validacion-pagos/rapida`). Ideal: dos veces al día, para que nadie espere más de 24 horas (a las 24 horas la tarjeta se pone ámbar y a las 48, roja).
3. Revisa **«La clienta canceló: no enviar»** antes de empacar.
4. Prepara y envía lo **pagado**. Captura las guías el mismo día (`/panel/envios`).
5. Coordina las **contra entregas** de hoy y mañana por WhatsApp.
6. Mira **Esperando pago que vence hoy**: si alguien te avisó que va a pagar, extiéndele el plazo.
7. Si llegó mercancía de preventa, **registra la llegada** en Preventas.
8. Antes de cerrar el día, vuelve a abrir **Hoy** y deja en cero lo que esté en rojo.

### Cada semana (unos 30 minutos)

1. **Reembolsos y créditos**: transfiere lo que esté en «Por transferir» (tienes 5 días hábiles) y revisa «Esperando elección» y «Por atender».
2. **Devoluciones**: que ninguna llegue a 15 días sin respuesta.
3. **Propuestas de retraso**: confírmalas o descártalas antes de que salgan solas.
4. **Catálogo** en «Hoy»: completa fotos, país de origen y fechas de preventa.
5. **Inventario**: revisa lo marcado como **Bajo** y la lista de **«Avísame»** para decidir qué volver a pedir.
6. **Envíos**: revisa los pedidos enviados que no se han marcado como entregados.
7. **Portada**: quita los avisos vencidos y cambia el destacado si hay novedades.
8. **Configuración → Días inhábiles**: si vas a salir de vacaciones, agrégalos con tiempo.
9. **Reportes** (`/panel/reportes`): da un vistazo a las ventas del mes.

---

## 10. Si algo falla

| Lo que pasa | Qué hacer |
|---|---|
| «No se pudieron cargar las tareas de hoy» (o cualquier «No se pudo leer…») | Recarga la página. Si sigue, cierra sesión, vuelve a entrar y avisa a soporte técnico. |
| No me deja entrar al panel y me manda a «Mi cuenta» | Tu cuenta no tiene permiso de personal o está desactivada. Avisa a soporte técnico. |
| Me pide el código de dos pasos y no lo tengo | [por confirmar: procedimiento de recuperación] Avisa a soporte técnico; no crees otra cuenta. |
| «No se pudo iniciar la verificación en dos pasos» | Falta habilitarla en la base de datos. Avisa a soporte técnico. |
| No me llegan los correos de la tienda | Revisa en Configuración → Correos de la tienda que tu correo esté bien escrito y que **Pausar los avisos** esté desmarcada. Toca **Enviar prueba**. Revisa tu carpeta de spam. |
| A una clienta no le llegó un correo | Revisa que su correo esté bien en el detalle del pedido (si no, **Corregir correo**). Usa **Reenviar enlace**. Si sabes que rebotó, toca **Marcar rebotado** y avísale por WhatsApp. En preventas, usa **Ya le avisé**. |
| Un botón dice que no se puede hacer algo | Lee el mensaje: casi siempre dice por qué (por ejemplo, la preventa todavía tiene saldo o hay un comprobante en revisión). Resuelve eso primero. |
| No puedo publicar un producto | Le falta una foto o el país de origen. Guárdalo como borrador y complétalo. |
| Una foto no sube | Debe ser una imagen de menos de 5 MB. Prueba con otra o redúcela. |
| Aprobé un comprobante por error | No hay botón para deshacerlo. [por confirmar: cómo se corrige] Avisa a soporte técnico antes de enviar el pedido. |
| Transferí un reembolso y el banco me lo regresó | En Reembolsos y créditos, toca **Reabrir (rebotó)**. La clienta podrá dar otra CLABE. |
| Cambié algo en Configuración y la tienda web no lo muestra | Espera unos minutos y recarga. Si sigue igual, vuelve a tocar **Guardar** en ese bloque. |
| La tienda web no abre o se ve rota | Avisa a soporte técnico con la hora y una captura de pantalla. |
| Dudas sobre qué hacer con el dinero de una clienta | No lo resuelvas fuera del panel sin registrarlo. Usa las opciones de Reembolsos y créditos, que dejan todo anotado. |

---

## 11. Otras secciones del panel

- **Clientes** (`/panel/clientes`): las clientas con cuenta, su teléfono y si ya compraron.
- **Cupones** (`/panel/cupones`): crea códigos de descuento de porcentaje o de monto fijo. Se pueden activar, desactivar, editar o borrar (quien ya lo usó conserva su descuento).
- **Boletín** (`/panel/boletin`): quién se suscribió desde el pie de la tienda web y quién se dio de baja.
- **Reportes** (`/panel/reportes`): total vendido, pedidos pagados, ticket promedio, ventas por mes, productos más vendidos, pedidos por estado y clientas.
