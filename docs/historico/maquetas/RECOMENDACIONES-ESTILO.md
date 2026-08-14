# Recomendaciones de estética — Saskesita + logo real

**Contexto:** El cliente entregó su logo real (badge circular kawaii) y quiere usarlo tal cual. El diseño aprobado es la **Dirección C "Editorial / Premium"** (boutique sobria, serif Playfair + Inter, rosa palo + dorado + crema). Este documento evalúa cómo hacer convivir ambos y propone un camino.

---

## 1. Lectura del logo

**Qué es:** badge circular con borde punteado rosa, fondo claro, ilustración kawaii de una chica con lentes y suéter, detalles tiernos (gatito, avioncito), el nombre "Saskesita" en tipografía **script** manuscrita y la bajada "TIENDITA ONLINE" en mayúsculas espaciadas.

**Colores aproximados (muestreados del PNG):**

| Rol en el logo | Hex estimado | Descripción |
|---|---|---|
| Rosa principal (relleno/letras script) | **#F090B4** | Rosa chicle / bubblegum, saturado y cálido |
| Rosa borde / sombra | **#E484A8** | Rosa fresa más profundo |
| Rosa claro (degradado interior) | **#FC9CC0 – #F6E2E7** | Rosa algodón |
| Azul del suéter | **#006C9C** | Azul petróleo |
| Terracota / piel-acento | **#B4543C** | Teja cálido |
| Contornos | **#1A1212** | Casi negro, trazo ilustrativo |
| Fondo badge | **#FCFCFC** | Blanco roto |

**Personalidad que transmite:** cercano, tierno, juguetón, artesanal, "hecho con cariño", femenino, infantil-amable, hand-made. Es un logo de **marca-persona** (hay un personaje), no un monograma tipográfico.

**La tensión vs. la Dirección C actual:**

- **Saturación.** El logo usa un rosa **vivo** (#F090B4); la Dirección C usa rosa **palo apagado** (#E8B4C0). Puestos juntos, el rosa de la web se ve "lavado" o desteñido al lado del logo.
- **Tono de voz.** El logo dice "tiendita tierna y juguetona"; el diseño dice "boutique editorial sobria". Uno sonríe, el otro susurra.
- **Tipografía.** El logo es script manuscrito + sans espaciada; la web es serif Playfair (alto contraste, elegante). No chocan de frente, pero hablan distinto idioma.
- **Jerarquía cromática.** En la web el **protagonista es el dorado** y el rosa es secundario. En el logo el **protagonista es el rosa** y no hay dorado en absoluto. El dorado puede sentirse "pegado" si el logo manda en el header.
- **Lo que SÍ comparten:** ambos son cálidos, rosados, femeninos y "con cariño". La base emocional es la misma; la diferencia es de volumen, no de género.

**Conclusión de la lectura:** no son incompatibles, pero hoy el logo "grita" un poco más fuerte que la web. Hay que subirle medio tono a la web o bajárselo al logo (vía tratamiento), no rehacer todo.

---

## 2. Camino A — Armonizar (mi recomendación)

Mantener la estructura, la tipografía y el alma editorial de la Dirección C, y hacer **ajustes quirúrgicos** para que el logo se sienta nativo y no pegado encima.

### 2.1 Afinar el acento rosa hacia el del logo
- Introducir un **rosa de acento vivo** tomado del logo: `--rosa-vivo:#E484A8` (versión ligeramente desaturada de #F090B4 para que conviva con la elegancia editorial, sin volverse chicle puro).
- Conservar el rosa palo `#E8B4C0` y el rosa suave `#F6E2E7` como **tonos de fondo/relleno** (fondos de sección, hover suaves).
- Así el rosa palo deja de competir con el logo y pasa a ser "el ambiente", mientras el rosa vivo aparece en gestos puntuales que dialogan con el badge.

### 2.2 Dónde usar rosa vivo vs. dorado (jerarquía clara)
- **Rosa vivo (#E484A8):** acciones afectivas y de marca — corazón de favoritos activo, etiqueta "Preventa", subrayado del enlace activo, detalle del eyebrow, borde inferior del logo. Es el color "del personaje".
- **Dorado (#C9A86A):** sigue siendo el color **premium/estructural** — botones outline, filetes (rules), íconos de confianza, hover de navegación. Es el color "de la boutique".
- Regla mental: **dorado = calidad/lujo; rosa vivo = ternura/marca.** Nunca usarlos peleando en el mismo elemento.

### 2.3 Tratamiento del logo (clave para que funcione)
- **Tamaño en header:** badge de **48–56 px** de alto, alineado a la izquierda. No más grande: el badge ya es denso y compite con la navegación si crece.
- **Espacio de respiro:** dejar un *clear-space* generoso alrededor (mínimo medio diámetro del badge); no pegar texto a la circunferencia.
- **Fondo:** el badge tiene fondo blanco/claro propio, así que se posa perfecto sobre la **crema (#FAF4EC)**. No ponerle caja ni borde extra; el borde punteado del logo ya cierra la forma.
- **Acompañamiento:** a la derecha del badge, conservar el wordmark "saskesita" + サスケシタ en Playfair como hoy. El badge aporta calidez; el wordmark aporta el aire editorial. Juntos equilibran. (Opcional: en mobile, mostrar solo el badge.)
- **Versión footer:** sobre fondo tinta oscuro, usar el badge tal cual (su fondo claro lo despega bien del negro) o una versión wordmark.

### 2.4 Tipografía de apoyo
- **No tocar** Playfair Display (títulos) ni Inter (texto): son el ancla premium.
- Añadir UNA fuente script **solo para guiños de marca muy puntuales** (ej. la palabra destacada del hero, una firma "con cariño", el nombre en el footer), que rime con el script del logo. Sugerencia: **Caveat** o **Pacifico** desde Google Fonts. Usar con cuentagotas (1–2 apariciones por pantalla máximo); si se abusa, mata la elegancia.

### 2.5 Microdetalles kawaii sutiles
- Cambiar los íconos `✦` de la franja de confianza por **corazoncitos** o estrellitas tiernas en rosa vivo.
- Corazón de favorito (`♡` → `♥` en hover) en rosa vivo.
- Un par de emojis/sticker tiernos discretos (🎀, 🐱) como detalle decorativo en el hero o en una esquina, sin saturar.
- Bordes de tarjeta con **radio un poco mayor** (de ~2px a ~10–12px) para suavizar la rigidez editorial y rimar con la redondez del badge. Es el ajuste más barato y de mayor impacto.

### Pros / contras del Camino A

**Pros**
- Conserva el 90% del trabajo ya aprobado; cambios baratos y rápidos.
- El logo se ve intencional, no improvisado.
- Mantiene el posicionamiento "premium" que diferencia a Saskesita de la competencia genérica kawaii.
- Bajo riesgo: si algo no convence, se revierte una variable de color.

**Contras**
- No "abraza" del todo la energía juguetona del logo; queda un pequeño contraste de personalidad (boutique con mascota).
- Requiere disciplina al usar el script y el rosa vivo (fácil pasarse).

---

## 3. Camino B — Rediseñar hacia kawaii / pop

Girar la marca completa hacia el universo del logo: alegre, colorido, juguetón, estilo papelería/sticker japonés.

### Cómo se vería
- **Paleta más viva:** rosa chicle #F090B4 como protagonista, azul petróleo #006C9C y terracota #B4543C del logo como secundarios, crema solo como respiro. Posibles pasteles extra (menta, lavanda) para variedad pop.
- **Tipografías redondeadas:** títulos en una display redonda y amable (Fredoka, Baloo 2, Quicksand) en vez de Playfair; script (Pacifico/Caveat) para destacados; texto en una sans redondeada.
- **Ilustraciones y formas:** blobs orgánicos, nubes, estrellas, washi-tape, stickers, mascota del logo reutilizada como personaje guía. Tarjetas muy redondeadas con sombras suaves de color.
- **Tono juguetón:** copy más coloquial y con emojis, microinteracciones (rebotes, corazones que saltan), badges tipo sticker.

### Qué pantallas cambian más
- **Inicio (hero):** cambio total — fondo color sólido/blobs, ilustración protagonista, botones pill grandes.
- **Tarjetas de producto y categorías:** nuevo lenguaje de bordes, colores y badges.
- **Ficha de producto:** chips redondos, bloque de preventa tipo sticker.
- **Footer y header:** colores planos vivos.
- **Panel admin:** menos afectado (es interno), pero conviene unificar acentos.

### Pros / contras del Camino B

**Pros**
- Coherencia total: la web ES el logo, sin tensión.
- Máxima cercanía y "shareabilidad" en redes (Instagram/TikTok), encaja con público joven y femenino.
- Identidad muy memorable y diferenciada en lo emocional.

**Contras**
- **Alto esfuerzo:** rehacer prácticamente todas las maquetas (inicio, ficha, catálogo, carrito, checkout, cuenta, etc.) y redefinir el sistema visual.
- Se pierde el ángulo "premium/editorial" que justifica precios de coleccionista; el kawaii muy pop puede leerse como "barato/juguetería".
- Mayor riesgo de caer en el cliché kawaii genérico (difícil verse premium y muy pop a la vez).
- Retrasa el cronograma del proyecto (estamos en proceso de 10 fases).

---

## 4. Mi recomendación final

**Recomiendo el Camino A (Armonizar).**

Razones:
1. La Dirección C ya está **aprobada** y resuelta; tirarla cuesta tiempo y dinero sin garantía de un mejor resultado.
2. El ángulo **editorial/premium es el diferenciador estratégico** de Saskesita frente a la marea de tiendas kawaii genéricas. Conviene proteger ese posicionamiento, sobre todo vendiendo coleccionables de ticket medio-alto.
3. El logo aporta justo lo que al diseño sobrio le faltaba: **calidez y rostro de marca.** Bien tratado (tamaño contenido, rosa vivo en gestos puntuales, un toque de redondez y de script), el contraste se vuelve un activo: "boutique con corazón", no una contradicción.
4. Es **bajo riesgo y reversible**; si el cliente luego quiere más pop, A es un paso intermedio perfecto hacia B.

**Cuándo elegiría B en su lugar:** si la estrategia de venta gira 100% a redes sociales / público adolescente y el ticket promedio es bajo, donde la energía pop convierte más que el aire premium.

**Paso siguiente sugerido:**
1. El cliente revisa la muestra `propuesta-estilo-ajustado.html` (Camino A aplicado al header + hero + 4 tarjetas).
2. Si aprueba, se consolidan las nuevas variables de color (`--rosa-vivo`, radios, script puntual) en un mini design-token y se propagan al resto de maquetas en un solo pase.
3. Pedir al cliente, idealmente, una **versión del logo en PNG con fondo transparente** (y a mayor resolución si la tiene) para usarlo limpio sobre crema y sobre tinta.

---

## 5. Tabla comparativa

| Eje | Editorial actual (Dirección C) | **Armonizado (Camino A)** | Kawaii / Pop (Camino B) |
|---|---|---|---|
| **Personalidad** | Boutique sobria, elegante, premium | Boutique premium **con calidez y rostro** | Tiendita tierna, juguetona, pop |
| **Paleta** | Rosa palo apagado + dorado + crema | Crema + dorado (premium) + **rosa vivo del logo** en gestos | Rosa chicle protagonista + azul/terracota + pasteles |
| **Tipografía** | Playfair + Inter | Playfair + Inter **+ script puntual** | Display redonda (Fredoka/Baloo) + script + sans redonda |
| **Esfuerzo** | — (ya hecho) | **Bajo** (ajuste de variables y detalles) | **Alto** (rediseño de casi todas las pantallas) |
| **Riesgo** | — | **Bajo** y reversible | Medio-alto (perder premium, cliché kawaii, retraso) |
| **Coherencia con el logo** | Media (tensión visible) | **Alta** (logo se ve nativo) | Total (la web es el logo) |
