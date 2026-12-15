# Tutoriales: lista y textos

Borrador editable de todos los tutoriales y textos de ayuda de la aplicación.
Diseño visual de referencia: https://claude.ai/artifact/YE76BzVyFupeng4pPa84wh
(pantallas 1, 2, 4 y 5; la lista «Primeros pasos» queda descartada).

## Implementación

Implementado en `search-ui/src/guide/` (los textos están en `tutorials.js`: **si cambias el
texto aquí, cámbialo también allí**). Lo que el usuario ha visto se guarda en el servidor
(`GET/PUT /api/users/me/guide`, columna `users.guide_json`), así que la bienvenida sale una vez por cuenta.

- Bienvenida, los 6 tutoriales, las 6 minidemos, el botón **?** de la
  cabecera y la pestaña *Guía y tutoriales* (`#/cuenta/guia`).
- Cada resultado tiene **«Ver pliegos»** (antes solo se abrían desde Guardadas). El recorrido ya no obliga a abrirlos.
- **Diferencias con este doc:**
  - Red, paso 1: sin CIF de empresa, «Hazlo por mí» no se ofrece (no hay un «órgano grande» fijo).
  - Minidemos: con «reducir movimiento» se ve el fotograma final, quieto, sin botón ▶.
  - M4 usa siempre «obras en plazo en Madrid», porque sus etiquetas tienen que coincidir con la frase.
  - M1 usa siempre «mantenimiento de ascensores»: los resultados que enseña tienen que decirlo con otras palabras, con una errata y en catalán, no la búsqueda del usuario.
- Las sugerencias salen **solo del CIF** del perfil (el registro lo pedirá). Sin CIF, todo es genérico.


- **Nunca se imponen.** El de bienvenida se ofrece una vez; los demás se abren desde
  Perfil › Guía y tutoriales o desde el botón **?** de la cabecera. No hay pistas (puntos azules) en la app.
- **Lo hace el usuario.** Cada paso pide una acción real y avanza solo cuando se hace.
  El botón «Hazlo por mí» la hace por él con un valor de ejemplo.
- **Todo paso opcional se puede saltar** con «Saltar este paso», sin perder el resto.
- **Nunca retiene.** Solo se atenúa la pantalla cuando se pide la primera acción (paso 1); los pasos que
  señalan (resultados, filtros, guardar) dejan la página como está, con el contorno y nada más. Si el usuario
  abre una licitación o un modal suyo, el recorrido se aparta; si cambia de página, queda una píldora
  «{tutorial}: en pausa · Volver al recorrido». Ningún paso obliga a abrir, guardar o comprar nada.
- **Siempre se puede salir** con «Salir del recorrido». Al salir se avisa una vez:
  «Puedes retomarlo en Perfil › Guía y tutoriales».
- **Cortos:** de 2 a 5 pasos. Si un tutorial pide más, se parte en dos.
- **La misma tarjeta, pequeña (320 px)**, en todos los pasos, de arriba abajo:
  1. «Paso N de M» y el título en la misma línea; la ✕ para salir a la derecha.
  2. La barra de progreso (una raya por paso).
  3. El texto.
  4. «Tu turno», destacado, con el icono del gesto (pulsar, escribir, pasar el ratón).
  5. Al pie: **azul solo la acción del paso** («Buscar», «Siguiente», «Finalizar»), a la derecha.
     En gris, poco llamativos: «Hazlo por mí» (a la izquierda de la acción) y «Saltar» (a la izquierda del todo).
     «Buscar» está gris y desactivado hasta que el usuario escribe algo.
- **Transiciones suaves:** la tarjeta, el contorno y el puntero no se rehacen en cada paso: se deslizan a su
  nuevo sitio (≈0,4 s) y el texto cambia con un fundido corto.
- **Gestos:** donde hay que actuar se dibuja el gesto con el color de la app: un puntero que pulsa
  (con onda), un puntero que se desliza (pasar el ratón) o un teclado con cursor (escribir).
- **Mientras la app trabaja** (buscar, interpretar, cargar la red) la tarjeta lo dice con un spinner:
  «Buscando licitaciones…», y el botón que lo lanzó gira. Al cumplirse el paso, «✓ Hecho» un instante.
- **El resaltado** es un contorno sobre el propio elemento, que se mueve con él al hacer scroll, y el
  resto se atenúa. Si lo resaltado está en el panel de filtros, la tarjeta se acopla a la derecha y el
  panel le hace sitio: nunca tapa lo que hay que pulsar.
- **Pasos con recorrido propio:** un paso puede repasar varias cosas (los criterios del panel de filtros),
  una por una con «Siguiente» o saltando a cualquiera desde sus enlaces.
- Lo que el usuario haga se queda (la búsqueda, el filtro, lo guardado). Al acabar se le dice qué ha quedado hecho.

### Cómo leer cada paso

| Campo | Qué es |
|---|---|
| **Resalta** | Elemento que queda iluminado; el resto se atenúa |
| **Título** | Encabezado de la tarjeta |
| **Texto** | Explicación (máx. ~2 frases) |
| **Tu turno** | La acción que se pide |
| **Avanza cuando** | El evento que da el paso por hecho |
| **Hazlo por mí** | Lo que hace la app si el usuario lo pide |

---

## Lenguaje y tono

### Para quién escribimos

Gente que licita o asesora a quien licita: gerentes, técnicos de licitaciones, consultoras.
**Saben de contratación pública más que nosotros**: CPV, órgano de contratación, pliegos,
solvencia y PLACSP son su día a día. Lo que no saben es **qué hace distinto esta herramienta**.
Cada texto existe para enseñar eso.

### Principios

1. **Ventaja, no instrucciones.** El título dice qué gana el usuario; el texto, cómo lo consigue
   la herramienta. La acción que pedimos va aparte, en «Tu turno», y en pocas palabras.
2. **No explicamos lo obvio**: ni la jerga del sector ni la interfaz evidente (guardar, cerrar,
   volver atrás, «puedes hacerlo cuando quieras»).
3. **Sus datos mejor que adjetivos.** «{N} licitaciones encajan con «{búsqueda}»» convence más que
   «resultados muy relevantes».
4. **Tono de colega experto.** Tuteo, directo y seguro. Sin exclamaciones, sin emojis, sin
   «¡Genial!», «fácil», «simplemente» ni «solo tienes que».
5. **Lo que hace, no cómo.** Decimos qué hace («busca por significado», «convierte tu frase en
   criterios»); no nombramos la IA ni hablamos de «magia». No prometemos lo que no hace.
6. **Breve.** Título de 7 palabras como mucho; texto de 30 como mucho; una idea por paso.
7. **Botones con verbo + objeto** («Ver resultados», «Guardar búsqueda»). Para salir, sin culpa:
   «Ahora no», «Así está bien».
8. **Neutro sin forzar.** «Te damos la bienvenida» en vez de «Bienvenido».

### Así no / así sí

| Así no | Así sí | Por qué |
|---|---|---|
| Puedes volver a abrir cualquier licitación cuando quieras. | *(nada)* | Obvio |
| La puntuación indica la similaritud con tu búsqueda. | Ordenadas por parecido con lo que buscas. | Ventaja antes que mecánica |
| Podemos aplicar filtros. | Ya ves solo lo que está abierto. | Dice lo que ya ha hecho por él |
| Escribe algo. | Escribe lo que ofrece tu empresa. | Le da un motivo |
| ¡Ya eres un experto! | Esto es lo básico. Hay más: | Sin exagerar |

### Vocabulario fijo

| Usamos | No usamos |
|---|---|
| licitación | contrato (salvo cuando ya está adjudicado), concurso |
| órgano de contratación | organismo, entidad |
| pliegos | documentación, PDFs |
| búsqueda guardada | favorito, alerta guardada |
| avisos por email | notificaciones, alertas push |
| filtro (un conjunto de criterios) / criterio (CPV, ubicación…) | usar uno por el otro |
| Red de contratación | grafo, red de nodos |

---

## Argumentos de venta

Lo que la aplicación hace distinto y dónde lo enseñamos. **Revisa la lista:** cada tutorial
debería lucir al menos uno.

| # | Argumento | Dónde se enseña |
|---|---|---|
| A | **Búsqueda por significado**: entiende sinónimos, otros idiomas y erratas; no depende de acertar la palabra exacta | 1 · paso 1 |
| B | **Los pliegos a mano**: criterios de adjudicación, solvencia y clasificación, garantías y condiciones de ejecución como los publica la plataforma, sin buscar el PDF. No es un análisis del pliego: no lo prometemos | *(ya no se enseña en el 1: pendiente)* |
| C | **Puntuación explicada**: por qué está cada resultado y cuánto encaja con cada término (en la tarjeta, no en los pliegos) | 1 · paso 2 |
| D | **Parte de lo útil**: de entrada, solo licitaciones en plazo y anuncios previos | 1 · paso 3 |
| E | **Exigir o preferir**: un criterio flexible baja lo que no lo cumple en vez de excluirlo | 2 · paso 4 |
| F | **Varias búsquedas en una lista**, con color según el filtro que cumple cada resultado | 3 |
| G | **El filtro escrito con palabras**: una frase se convierte en criterios que tú revisas | 4 |
| H | **Avisos de lo nuevo y lo que cambia**: emails con lo publicado y lo actualizado (p. ej. ya adjudicada) desde el último | 5 |
| I | **Red de contratación**: quién gana con qué órgano y cuánto, con condiciones avanzadas | 6 |

---

## Minidemos (clips en bucle)

Animaciones cortas que **enseñan** una función en lugar de describirla. En la literatura se llaman
*ToolClips* (Grossman y Fitzmaurice, CHI 2010); en producto, «micro-demos» o «tooltips con vídeo».
Hay una por tutorial (M1–M6).

### Cómo son (todas)

- **No son vídeos grabados:** son componentes React animados con CSS sobre una versión
  simplificada de nuestra interfaz. Se ven nítidas a cualquier tamaño, pesan casi nada, se
  traducen y se retocan con el código.
- **Nuestra interfaz, simplificada:** Inter, fondo `#f4f6fb`, tarjetas blancas de radio 12, acento
  índigo `#4f46e5`, colores de filtro reales. Sin cabecera ni menús: solo lo que actúa.
  Los textos de relleno son barras grises; solo se lee lo que cuenta la demo.
- **Formato:** 480 × 300 (16:10), 6–8 s en bucle, sin sonido.
- **Cursor:** una flecha índigo (la misma mano de los recorridos) que **solo aparece para actuar**.
  Entra junto a su objetivo, viaja en un arco suave con aceleración y frenada de mano (perfil de
  mínimo tirón, 0,3–0,7 s según la distancia), llega un instante antes del clic, se hunde al pulsar con
  un anillo, y se va en cuanto acaba. Si la siguiente acción tarda más de 1,6 s, sale y vuelve. Nunca
  deambula ni se aparca encima de lo que la demo quiere enseñar; el fotograma quieto queda sin cursor
  (salvo cuando lo que se enseña es un *hover*).
- **Ritmo:** acción → resultado → 1,5 s quieta en el estado final → fundido rápido y vuelta a empezar.
- **Rótulo:** una sola línea abajo, fija; el movimiento no compite con la lectura.
- **Movimiento:** suave (`ease-out`, 200–400 ms). Los números cuentan al cambiar (escala
  logarítmica, frenan al llegar), las tarjetas entran deslizando 8 px y las etiquetas «saltan» con
  un pequeño rebote (`backOut`).
- **Accesibilidad:** con «reducir movimiento» se muestra el fotograma final, quieto, con ▶ para
  reproducirla. Cada una lleva un `aria-label` que describe lo que enseña.
- **Datos:** las cifras son ilustrativas y redondas; nada de nombres reales de empresas.
  Para el texto se usa la búsqueda sugerida del usuario cuando la hay.

Las piezas copian las de la aplicación: la tarjeta de resultado (`ResultCard`: etiquetas, puntuación,
marca redondeada del filtro, «No cumple Presupuesto (×0,70)», marcador de Guardar), el panel de
filtros (`FilterWorkspace`: pestañas de filtro sobre banda gris, criterios a la izquierda, recuento y «Ver
resultados» abajo), el email de avisos (`digest.py`) y la ficha de la Red (`red/Details`). **Nada de
tooltips negros**: lo que se explica lo dice la propia interfaz, como en la aplicación.

**Icono de la caja de frase:** `ListFilterPlus` (una lista de filtro con un «+»: tu frase añade criterios),
el mismo que en la aplicación (`NlWords`). No usamos ✨ ni varitas: lo dicen todos y no explican nada.

**Tamaño:** la demo ocupa el ancho de su caja y escala el escenario entero de forma continua (`zoom`,
no `transform`, para que el texto salga nítido). No hay versión recortada ni rótulo corto: al cambiar el
ancho de la ventana la animación sigue igual, solo cambia de tamaño. Las cajas de Perfil › Guía nunca
bajan de 280 px.

### M1 · Buscar por significado (tutorial 1, escaparate)

Rótulo: **Por significado: otras palabras, erratas, otros idiomas**

| s | Qué pasa |
|---|---|
| 0–1,5 | La barra escribe «mantenimiento de ascensores» (siempre esta: los resultados tienen que decirlo de otra manera). Sin cursor: no hay nada que pulsar |
| 1,5–2 | Entran tres tarjetas de resultado con su puntuación (94 %, 91 %, 89 %): «Conservación de aparatos elevadores municipales», «Mantenimeinto de ascensores en colegios» (con la errata, como llegan de la plataforma), «Manteniment dels ascensors municipals» |
| 2–3,2 | En cada título se subraya lo que encaja: otras palabras, la errata, el catalán |
| 3,2–6 | Quieta |

### M2 · Exigir o preferir (tutorial «Filtros»)

Rótulo: **Exige un criterio, o solo prefiérelo**

| s | Qué pasa |
|---|---|
| 0–1 | El panel de filtros; el cursor pulsa Presupuesto, que se rellena con el color del filtro |
| 1–1,8 | El cursor arrastra el mínimo de la barra hasta 100.000 €; el recuento baja de 1.240 a 310 |
| 1,8–2,9 | Aparece «Flexibilizar»; el cursor lo pulsa: «≈ Flexible · −30 %», y el recuento vuelve a 1.240 |
| 2,9–3,5 | El cursor pulsa «Ver resultados» y el panel se cierra |
| 3,5–4,6 | La lista: arriba las que cumplen (92 %, 85 %); al final las que no, con «No cumple Presupuesto (×0,70)» |
| 4,6–6,6 | Quieta |

### M3 · Dos búsquedas, una lista (tutorial «Varios filtros a la vez»)

Rótulo: **Dos filtros, una sola lista**

| s | Qué pasa |
|---|---|
| 0–1 | Pestaña «● Filtro A»; tres tarjetas con su marca azul (redondeada, separada del borde, como en la app) |
| 1–1,5 | El cursor pulsa «+», justo a la derecha de las pestañas, como en la aplicación: se abre hueco y salta «● Filtro B», con la línea «Contratos que cumplen Filtro A o Filtro B» |
| 1,9–2,3 | Se abre hueco y entra una tarjeta con la marca cian |
| 2,5–3,4 | Una tarjeta azul gana la segunda marca, cian |
| 3,4–5,6 | Quieta |

Colores: los dos primeros reales de `INCLUDE_COLORS` (azul y cian).

### M4 · Dilo en una frase (tutorial «Autofiltros»)

Rótulo: **Dilo en una frase y el filtro se rellena**

| s | Qué pasa |
|---|---|
| 0–1,5 | En la caja de frase de arriba del panel de filtros se escribe «obras en plazo en Madrid» (siempre esta) |
| 1,5–2,3 | El cursor pulsa «Interpretar»; el botón gira su indicador de carga, como en la aplicación |
| 2,3–2,9 | Saltan las etiquetas de «Entendido:» (Tipo: Obras · Estado: En plazo · Ubicación: Madrid), que se quedan |
| 3–3,9 | De cada etiqueta sale una chispa a su criterio, que muestra su valor al lado («Tipo · Obras») y su contador «1» |
| 4–4,6 | El recuento del pie baja de 48.210 a 312 |
| 4,6–6,4 | Quieta |

### M5 · Lo nuevo y lo que cambia, en tu email (tutorial «Búsquedas y avisos»)

Rótulo: **Lo nuevo y lo que cambia, en tu email**

| s | Qué pasa |
|---|---|
| 0–1 | El cursor pulsa «Guardar búsqueda» y se abre la ventana |
| 1–2 | En «Avisos por email» se elige «Cada día · 8:00» y se pulsa Guardar |
| 2–2,9 | La ventana se encoge hacia la esquina y se convierte en la campana, que suena |
| 2,9–3,9 | Entra el email como lo escribe `digest.py`: «Suscripción diaria · 3 novedades», «{búsqueda}», *Nuevas publicaciones (2)*, *Actualizadas (1)* |
| 4,4–4,9 | En la actualizada, «En plazo» cambia a «Adjudicada» y aparece «Adjudicada a Limpiezas Norte SL por 212.000 €» |
| 4,9–6,75 | Quieta |
| 6,75–7,2 | El email se archiva: sale hacia la derecha, cada vez más rápido, con un leve giro, y vuelve la lista |
| 7,2–7,6 | Fundido |

### M6 · Quién gana con quién (tutorial «Red de contratación»)

Rótulo: **Quién gana con quién, y por cuánto**

| s | Qué pasa |
|---|---|
| 0–1 | Aparece el órgano, «Ayto. Móstoles» |
| 0,6–2 | Salen líneas hacia seis empresas; cada una del tamaño de lo que ha ganado |
| 2,5 | El cursor pulsa la mayor, «Limpiezas Norte»: se resalta y las demás se apagan |
| 2,6–3,6 | La red deja sitio y entra la ficha, como en el panel de la Red: NIF, contratos ganados, adjudicado y «Órganos con los que más ganó», fila a fila |
| 3,4–4 | Sus otros órganos entran en la red |
| 4–6,4 | Quieta |

---

## Sugerencias personalizadas

Para que «Hazlo por mí» y los ejemplos usen el negocio del usuario. **Implementado y con tests,
sin desplegar** (aún no ha corrido contra el Neo4j ni el Ollama reales). En el frontend:
`useSuggestions(user)` (`components/useSuggestions.js`), que `App.jsx` ya llama una vez; los tutoriales
leen ese mismo valor, sin volver a pedirlo. El perfil tiene un campo opcional «CIF de la empresa».

Respuesta:

`GET /api/users/me/suggestions`

```json
{
  "status": "ready | pending",
  "generic": true,
  "company": {"name": "…", "nif": "… | null", "source": "profile | db | web"},
  "searches": [{"text": "…", "why": "… | null"}],
  "filter_examples": ["…"],
  "province": {"nuts": "ES300", "name": "Madrid"}
}
```

- Nunca bloquea: si `status` es `pending`, ya trae el conjunto genérico y se usa ese.
- La empresa sale **solo del CIF del perfil** (`source: "profile"`). Sin CIF, la respuesta es genérica
  al momento (`generic: true`, `company: null`).

Cómo lo usan los tutoriales:

| Dónde | Usa | Si falta |
|---|---|---|
| 1 · paso 1 «Hazlo por mí» y M1 | `searches[0].text` | Siempre hay al menos 3 (genéricas) |
| 1 · paso 3 y 2 · paso 2 «Hazlo por mí» | `province` | No se ofrece el botón |
| 4 · paso 1 ejemplos y M4 | `filter_examples` | Siempre presentes |
| 5 · búsqueda si no hay ninguna activa | `searches[0].text` | Genéricas |
| 6 · paso 1 «Hazlo por mí» | `company` | Un órgano grande |
| Final del 1, línea opcional | `company.name` | Se omite |

**Mostrar el porqué.** Cuando `generic` es `false`, «Hazlo por mí» del paso 1 del recorrido 1 puede
enseñar `why` debajo de la sugerencia: «Basada en lo que has ganado: 3 lotes con este CPV». Demuestra
que la herramienta conoce su negocio; si `why` es `null`, no se muestra nada.

---

## 0. Pantalla de bienvenida

Se muestra una sola vez, en el primer inicio de sesión. Pequeña y centrada; nada más.

- **Título:** Te damos la bienvenida, {nombre}. ¿Hacemos juntos tu primera búsqueda?
- **Botón principal:** Empezar · 1 min
- **Botón secundario:** Ahora no
- **Nota:** Lo tienes siempre en tu perfil.

Con «Ahora no» se cierra y no vuelve a salir. No se muestra nada más.

---

## 1. Recorrido de bienvenida · «Primeros pasos»

Duración: ~1 min · 4 pasos · se lanza desde la pantalla de bienvenida.
Argumentos que luce: A, C, D (ver *Argumentos de venta*) · Minidemo: M1.

### Paso 1 de 4 · Búsqueda de contratos

- **Resalta:** la barra de búsqueda (única pantalla atenuada del recorrido)
- **Título:** Búsqueda de contratos
- **Texto:** Buscamos por significado: entendemos sinónimos, otros idiomas y erratas.
- **Tu turno:** escribe lo que ofrece tu empresa.
- **Avanza cuando:** se lanza una búsqueda con texto
- **Pie:** «Hazlo por mí» (gris) · **Buscar** (gris hasta que escribe; entonces azul y busca lo escrito)
- **Línea pequeña:** «Hazlo por mí busca «{sugerida}».» (+ «Sugerida para tu empresa: {why}» si la hay);
  genérica: «software de gestión de nóminas»

### Paso 2 de 4 · Resultados

- **Resalta:** la primera tarjeta de resultado, entera. Sin atenuar
- **Título:** Resultados
- **Texto:** {N} licitaciones encajan con «{búsqueda}», ordenadas por similitud semántica a tu búsqueda.
  *(si el total no es exacto: «Más de {N}…»)*
- **Tu turno:** nada; puede abrir la que quiera, el recorrido se aparta mientras la lee
- **Pie:** Siguiente

### Paso 3 de 4 · Filtros *(opcional)*

- **Resalta:** el botón Filtros; con el panel abierto, el panel (la tarjeta se acopla a la derecha). Sin atenuar
- **Título:** Filtros
- **Texto:** Ya te hemos filtrado las licitaciones en plazo. Puedes cambiarlo o afinar por:
  **Ubicación · CPV · Presupuesto · Fechas · Estado** — cada uno es un enlace que abre esa pestaña
  (y el panel, si está cerrado)
- **Tu turno, según lo que haga** (el puntero se desliza de un sitio a otro):
  1. Panel cerrado → «abre el panel de filtros» · puntero en **Filtros**
  2. Panel abierto, sin cambios → «elige una ubicación, o cualquier criterio de la izquierda» · puntero en la
     pestaña **Ubicación** (y luego en el mapa). Si va a otra pestaña: «elige lo que quieras: el recuento de
     abajo te dice cuántas quedan», sin puntero
  3. Algo cambió → «el recuento ya cuenta tu filtro. Pulsa «Ver resultados»» · puntero en **Ver resultados**
- **Mientras elige:** cada vez que cambia el recuento de contratos del pie, el número da un pequeño salto con
  un brillo, y brillan también las cifras y gráficos de la pestaña que se recalculan (recuentos de CPV, mapa,
  barras de presupuesto y fechas, casillas de estado/tipo)
- **Avanza cuando:** se cierra el panel con los filtros cambiados
- **Pie:** «Así está bien» (gris) · «Filtrar por {provincia}» (gris; solo si la conocemos)

### Paso 4 de 4 · Guardar

- **Resalta:** el marcador de guardar del primer resultado. Sin atenuar
- **Título:** Guardar
- **Texto:** Guarda las que vas a preparar: quedan en tu perfil.
- **Tu turno:** si quieres, pulsa el marcador de una.
- **Avanza cuando:** guarda cualquier licitación, o pulsa **Finalizar**
- **Pie:** Finalizar (azul). Guardar nunca es obligatorio

### Final

Una sola cosa que hacer después, con una sola minidemo; el resto, una lista quieta.

- **Título:** ✓ Ya tienes lo básico
- **Línea dinámica (solo si aplica):** «Tu búsqueda queda filtrada.» · «Tienes licitaciones guardadas en tu perfil.»
- **Siguiente paso** (bloque destacado, minidemo M5):
  «Que las licitaciones te encuentren» · «Te escribimos cuando salga algo nuevo para «{búsqueda}», o cambie lo que sigues.»
  Botón azul: **Recibir avisos de «{búsqueda}»** (abre «Guardar búsqueda»); si no buscó, «Ver cómo» (tutorial 5)
- **Cuando quieras** (lista sin animaciones, cada fila abre su tutorial; enlace «Todos los tutoriales»):

| Fila | Línea | Tutorial |
|---|---|---|
| Escríbelo con palabras | «Obras en plazo en Madrid», y el filtro se rellena. | 4 |
| Exigir o preferir | Lo que no cumple un criterio baja en la lista, no desaparece. | 2 |
| Red de contratación | Quién gana con qué órgano, y por cuánto. | 6 |

- **Pie:** Seguir buscando (gris)

---

## 2. Filtros

Duración: ~1 min · 4 pasos · desde Perfil › Guía.
Argumentos que luce: D, E · Minidemo: M2.

### Paso 1 de 4 · El panel

- **Resalta:** botón Filtros · gesto: pulsar
- **Título:** Todos los criterios en un panel
- **Texto:** El recuento se actualiza mientras eliges, antes de ver un solo resultado.
- **Tu turno:** abre los filtros.
- **Avanza cuando:** se abre el panel
- **Hazlo por mí:** «Abrir los filtros»

### Paso 2 de 4 · Un repaso, criterio a criterio *(opcional)*

Un recorrido dentro del paso: abre cada pestaña y resalta su vista. Cada criterio es un enlace de la
tarjeta; «Siguiente: {criterio}» pasa al siguiente y «Terminar» cierra el paso. Saltar: «Saltar el repaso».

| Enlace | Pestaña | Título | Texto |
|---|---|---|---|
| CPV | CPV | CPV por niveles | Baja del grupo a la clase o al código exacto. Cada nivel dice cuántas licitaciones tiene con lo que ya has elegido. |
| Ubicación | Ubicación | Sobre el mapa | Marca comunidades o provincias. Cada zona muestra cuántas licitaciones tiene. |
| Órgano | Órgano de contratación | Órganos de contratación | Añade uno o varios por nombre o identificador: ves los contratos de cualquiera de ellos. |
| Empresa | Empresa | Lo que ganó otra empresa | Por nombre o NIF, las licitaciones que ganó. Sirve para seguir a tu competencia. |
| Fechas | Publicación | Tres fechas, tres pestañas | Publicación, adjudicación y fin de presentación. Las barras muestran cuántas caen cada mes. |
| Presupuesto | Presupuesto | Dónde está el dinero | Arrastra los extremos. La forma de la barra dice cuántas licitaciones hay en cada tramo de importe. |
| Estado | Estado | En qué punto está | Por defecto, lo que aún acepta ofertas. En Resultado eliges cómo terminó: adjudicado, desierto o cancelado. |
| Tipo | Tipo | Tipo y procedimiento | Obras, servicios o suministros. En Procedimiento, cómo se adjudica: abierto, negociado, contrato menor… |
| Actualización | Última actualización | Fuera lo abandonado | Descarta expedientes que nadie ha tocado en PLACSP en meses. Por defecto, 4. |
| Avanzado | Avanzado | Condiciones a medida | Describe un patrón, como «contratos con una sola oferta». Empieza por un ejemplo y cámbialo. |

### Paso 3 de 4 · Elige

- **Resalta:** el panel entero (con el recuento abajo) · gesto: pulsar en la vista del criterio
- **Título:** Elige y mira cuántas quedan
- **Texto:** Varias opciones de un criterio suman (Madrid o Toledo); criterios distintos se exigen a la vez. Abajo, el recuento.
- **Tu turno:** marca una opción en cualquier criterio.
- **Avanza cuando:** cambia algún criterio
- **Hazlo por mí:** Ubicación → {provincia sugerida}; sin provincia, Madrid

### Paso 4 de 4 · Exigir o preferir *(opcional)*

- **Resalta:** el botón «Flexibilizar» del criterio elegido · gesto: pulsar
  Pendiente: una minidemo que muestre cómo suma la puntuación de un criterio flexible.
- **Título:** Exigir o solo preferir
- **Texto:** Un criterio flexible no deja fuera lo que no lo cumple: lo baja en la lista según la penalización que elijas.
- **Tu turno:** pulsa «Flexibilizar» en el criterio que elegiste.
- **Avanza cuando:** un criterio pasa a flexible
- **Saltar:** «Prefiero exigirlo»

### Final

- **Enlace:** Busca varias cosas en una sola lista → tutorial 3

---

## 3. Varios filtros a la vez

Duración: ~30 s · 2 pasos · si no hay ningún filtro con criterios, el paso 1 crea uno con la búsqueda sugerida.
Argumento que luce: F · Minidemo: M3.

### Paso 1 de 2 · Otro filtro

- **Resalta:** botón «+ filtro»
- **Título:** Dos búsquedas en una sola lista
- **Texto:** Cada filtro es un conjunto de criterios. Con dos, ves lo que cumpla cualquiera de ellos, sin repetir búsquedas.
- **Tu turno:** añade un segundo filtro con algún criterio.
- **Avanza cuando:** hay dos filtros con criterios
- **Hazlo por mí:** duplica el filtro actual y cambia la ubicación

### Paso 2 de 2 · El color

- **Resalta:** la marca de color de un resultado
- **Título:** El color dice de dónde viene
- **Texto:** Cada licitación lleva el color del filtro que cumple; si cumple varios, todos.
- **Tu turno:** pasa el ratón por una marca.
- **Avanza cuando:** hover o clic en la marca

---

## 4. Autofiltros · el filtro escrito con palabras

Duración: ~45 s · 3 pasos · desde Perfil › Guía.
Funciona igual en Búsqueda y en la Red; los ejemplos son los de la vista en la que se abre.
Argumento que luce: G · Minidemo: M4.

### Paso 1 de 3 · Dilo

- **Resalta:** la caja de frase «O con palabras»
- **Título:** Dilo en una frase
- **Texto:** Lo que escribes se convierte en criterios: tipo, lugar, estado, fechas, importe, órganos o empresas.
- **Tu turno:** escribe una frase o pulsa un ejemplo.
- **Ejemplos (se pueden pulsar):** {filter_examples sugeridos}; genéricos: «obras en plazo en Madrid» ·
  «limpieza adjudicada en 2025 de más de 100.000 €» · en la Red: «empresas que ganaron obras en Andalucía»
- **Avanza cuando:** llega la respuesta
- **Si la respuesta es «No es un filtro»:** «No vemos un filtro en esa frase. Prueba con qué, dónde o cuándo.» El paso se repite.

### Paso 2 de 3 · Revisa

- **Resalta:** la línea «Entendido:» con sus etiquetas
- **Título:** Nada se aplica sin tu visto bueno
- **Texto:** Cada etiqueta es un criterio entendido. Si un nombre no está en nuestros datos, te lo decimos debajo.
- **Avanza cuando:** botón «Lo he revisado»

### Paso 3 de 3 · Ajusta y aplica

- **Resalta:** las pestañas ya rellenas y el botón «Ver resultados»
- **Título:** Un filtro normal, listo para retocar
- **Texto:** Los criterios quedan en sus pestañas y sustituyen a los del filtro en el que estás.
- **Tu turno:** ajusta lo que quieras y pulsa «Ver resultados».
- **Avanza cuando:** se aplica el filtro

---

## 5. Guardar búsqueda y avisos

Duración: ~30 s · 2 pasos · si no hay búsqueda activa, se lanza la búsqueda sugerida.
Argumento que luce: H · Minidemo: M5.

### Paso 1 de 2 · Guarda

- **Resalta:** botón «Guardar búsqueda»
- **Título:** Que las licitaciones te encuentren
- **Texto:** Guardamos el texto y los filtros. Cuando se publique o actualice algo que encaje, te escribimos.
- **Tu turno:** guarda esta búsqueda.
- **Avanza cuando:** se abre la ventana de guardar

### Paso 2 de 2 · El ritmo

- **Resalta:** «Avisos por email»
- **Título:** Solo lo nuevo, al ritmo que elijas
- **Texto:** Cada email trae lo publicado o actualizado desde el anterior. Frecuencias, pausas y bajas, en Perfil › Suscripciones.
- **Tu turno:** elige la frecuencia y guarda.
- **Avanza cuando:** se guarda la búsqueda
- **Saltar:** «No quiero guardarla» (termina el tutorial)

---

## 6. Red de contratación

Duración: ~1 min · 4 pasos · desde Perfil › Guía.
Argumento que luce: I · Minidemo: M6.

### Paso 1 de 4 · Empieza por alguien

- **Resalta:** buscador de la Red (Empresas / Órganos)
- **Título:** Quién gana con quién
- **Texto:** Parte de una empresa (nombre o NIF) o de un órgano de contratación y ve sus adjudicaciones como una red.
- **Tu turno:** busca una empresa o un órgano.
- **Avanza cuando:** se carga un nodo
- **Hazlo por mí:** carga **la empresa del usuario** si la conocemos; si no, un órgano grande

### Paso 2 de 4 · Lee la red

- **Resalta:** el grafo y la leyenda
- **Título:** Toda la relación de un vistazo
- **Texto:** Empresas, órganos y contratos, unidos por quién adjudicó, ganó u ofertó.
- **Tu turno:** pasa el ratón por un nodo.
- **Avanza cuando:** hover sobre un nodo

### Paso 3 de 4 · Sigue el hilo *(opcional)*

- **Resalta:** un nodo vecino y, después, el recorrido de lo cargado
- **Título:** Sigue el hilo
- **Texto:** Cada nodo muestra sus vecinos agrupados por tipo. Amplía desde cualquiera; arriba queda el camino para volver.
- **Tu turno:** abre un nodo y amplía la red desde él.
- **Avanza cuando:** se carga un segundo nodo
- **Saltar:** «Con esto me basta»

### Paso 4 de 4 · Pregunta *(opcional)*

- **Resalta:** los filtros de la Red y la pestaña Avanzado
- **Título:** Lo que un filtro normal no puede
- **Texto:** Filtra por adjudicación, importe, CPV o ubicación. En Avanzado escribes condiciones propias: «contratos con una sola oferta».
- **Tu turno:** si quieres, aplica un filtro.
- **Avanza cuando:** cambia un filtro de la Red
- **Saltar:** «Ahora no»

---

## Perfil › Guía y tutoriales

- **Arriba:** «Guía y tutoriales», «De lo básico a lo avanzado. Pasa el ratón por una tarjeta para verlo en
  marcha.» y el progreso: «{n} de {total} hechos», con una barra.
- **Un bloque por tema** (`LEVELS` en `tutorials.js`), de lo básico a lo avanzado. Su cabecera (número,
  título, línea, «hechos/total» y una flecha) lo pliega y despliega. Empieza plegado si ya están hechos
  todos sus tutoriales (el número pasa a ✓); lo que el usuario elige se recuerda en este dispositivo.
- **Una tarjeta por tutorial**, el recorrido de bienvenida el primero del tema 1: su minidemo (en pausa
  hasta pasar el ratón), su título, su línea, la etiqueta **Hecho ✓** o **Sin hacer**, el botón
  **Empezar** / **Repetir** y «{n} pasos · hecho el {fecha}».
- Al terminar un tutorial, su tarjeta «hecho» ofrece **el siguiente en este orden** («Siguiente: {título}»),
  salvo que el tutorial diga otro; tras el último, solo «Cerrar».

| Tema | Línea | Tutoriales |
|---|---|---|
| 1 · Empezar | Buscar, decir en una frase lo que quieres y enterarte de lo nuevo. | Recorrido de bienvenida · Autofiltros · Búsquedas y avisos |
| 2 · Filtros | Criterios exactos o flexibles, y varias búsquedas en una lista. | Filtros · Varios filtros a la vez |
| 3 · Red de contratación | Quién gana con qué órgano, y por cuánto. | Red de contratación |

Por qué este orden: primero lo que da valor sin aprender nada (buscar, describir lo que quieres en una
frase, que te avisen); luego los filtros, del panel de criterios a combinar varios; y al final la Red,
que es otra forma de mirar los datos.

| Tutorial | Línea |
|---|---|
| Recorrido de bienvenida | Buscar por significado, ver los pliegos y guardar lo que preparas. |
| Autofiltros | Dilo en una frase y el filtro se rellena. |
| Búsquedas y avisos | Solo lo nuevo, en tu email. |
| Filtros | Exige o solo prefiere: tú decides qué deja fuera. |
| Varios filtros | Dos búsquedas en una sola lista. |
| Red de contratación | Quién gana con quién, y por cuánto. |

- **Sin botón de reinicio:** cada tutorial se puede repetir desde su tarjeta; no hace falta reiniciar la guía.
