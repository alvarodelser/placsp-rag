# Tutoriales: lista y textos

Borrador editable de todos los tutoriales y textos de ayuda de la aplicación.
Diseño visual de referencia: https://claude.ai/artifact/YE76BzVyFupeng4pPa84wh
(pantallas 1, 2, 4 y 5; la lista «Primeros pasos» queda descartada).

## Implementación

Implementado en `search-ui/src/guide/` (los textos están en `tutorials.js` y `hints.js`: **si cambias el
texto aquí, cámbialo también allí**). Lo que el usuario ha visto se guarda en el servidor
(`GET/PUT /api/users/me/guide`, columna `users.guide_json`), así que la bienvenida sale una vez por cuenta.

- Bienvenida, los 6 tutoriales, las 6 pistas en contexto, las 6 minidemos, el botón **?** de la
  cabecera y la pestaña *Guía y tutoriales* (`#/cuenta/guia`).
- Cada resultado tiene ahora **«Ver pliegos»** (antes solo se abrían desde Guardadas): lo necesita el paso 2.
- **Diferencias con este doc:**
  - Red, paso 1: sin CIF de empresa, «Hazlo por mí» no se ofrece (no hay un «órgano grande» fijo).
  - Minidemos: con «reducir movimiento» se ve el fotograma final, quieto, sin botón ▶.
  - M4 usa siempre «obras en plazo en Madrid», porque sus etiquetas tienen que coincidir con la frase.
- Las sugerencias salen **solo del CIF** del perfil (el registro lo pedirá). Sin CIF, todo es genérico.


- **Nunca se imponen.** El de bienvenida se ofrece una vez; los demás se abren desde
  Perfil › Guía y tutoriales, desde el botón **?** de la cabecera o desde su pista en contexto.
- **Lo hace el usuario.** Cada paso pide una acción real y avanza solo cuando se hace.
  El botón «Hazlo por mí» la hace por él con un valor de ejemplo.
- **Todo paso opcional se puede saltar** con «Saltar este paso», sin perder el resto.
  Los pasos opcionales se marcan con *(opcional)*.
- **Siempre se puede salir** con «Salir del recorrido». Al salir se avisa una vez:
  «Puedes retomarlo en Perfil › Guía y tutoriales».
- **Cortos:** de 2 a 5 pasos. Si un tutorial pide más, se parte en dos.
- Barra de progreso «Paso N de M» en todos los pasos.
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
5. **Precisión con la IA.** Decimos qué hace («busca por significado», «convierte tu frase en
   criterios»), nunca «magia». No prometemos lo que no hace.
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
| B | **Pliegos ya leídos**: criterios de adjudicación, solvencia y clasificación, garantías y condiciones de ejecución, sin abrir el PDF | 1 · paso 2 |
| C | **Puntuación explicada**: por qué está cada resultado y cuánto encaja con cada término | 1 · paso 2; pista |
| D | **Parte de lo útil**: de entrada, solo licitaciones en plazo y anuncios previos | 1 · paso 3 |
| E | **Exigir o preferir**: un criterio flexible baja lo que no lo cumple en vez de excluirlo | 2 · paso 4 |
| F | **Varias búsquedas en una lista**, con color según el filtro que cumple cada resultado | 3 |
| G | **El filtro escrito con palabras**: la IA convierte una frase en criterios que tú revisas | 4 |
| H | **Avisos solo de lo nuevo**: emails con lo publicado o actualizado desde el último | 5 |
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
- **Formato:** 480 × 300 (16:10), 6–8 s en bucle, sin sonido. Un cursor-punto índigo hace las
  acciones, con un anillo al «pulsar».
- **Ritmo:** acción → resultado → 1,5 s quieta en el estado final → fundido rápido y vuelta a empezar.
- **Rótulo:** una sola línea abajo, fija; el movimiento no compite con la lectura.
- **Movimiento:** suave (`ease-out`, 200–400 ms). Los números cuentan al cambiar, las tarjetas
  entran deslizando 8 px y las etiquetas «saltan» con un pequeño rebote.
- **Accesibilidad:** con «reducir movimiento» se muestra el fotograma final, quieto, con ▶ para
  reproducirla. Cada una lleva un `aria-label` que describe lo que enseña.
- **Datos:** las cifras son ilustrativas y redondas; nada de nombres reales de empresas.
  Para el texto se usa la búsqueda sugerida del usuario cuando la hay.

### M1 · Buscar por significado (tutorial 1, escaparate)

Rótulo: **Por significado, con los pliegos ya leídos**

| s | Qué pasa |
|---|---|
| 0–1,5 | La barra de búsqueda escribe letra a letra «{búsqueda sugerida}» (genérica: «software de nóminas») |
| 1,5–2,5 | Entran tres tarjetas en cascada, cada una con su chip de puntuación (94 %, 89 %, 81 %) |
| 2,5–3 | El cursor pulsa la primera |
| 3–5 | Se despliega el resumen del pliego: barras de criterios de adjudicación (Precio 60 · Técnica 40) que crecen, y chips «Solvencia: 200.000 €» y «Garantía 5 %» |
| 5–6,5 | Quieta |

### M2 · Exigir o preferir (tutorial 2, pista de «flexible»)

Rótulo: **Lo que no cumple baja, no desaparece**

| s | Qué pasa |
|---|---|
| 0–1 | Panel con pestañas; el cursor pulsa Presupuesto y marca «más de 100.000 €» |
| 1–2 | El recuento cuenta hacia abajo (1.240 → 310) y dos tarjetas salen de la lista |
| 2,5–3 | El cursor pulsa «flexible»; aparece el deslizador de penalización en 30 % |
| 3–4,5 | Las dos tarjetas vuelven al final de la lista, atenuadas y con la etiqueta «−30 %»; el recuento sube a 1.240 |
| 4,5–6 | Quieta |

### M3 · Dos búsquedas, una lista (tutorial 3)

Rótulo: **Dos búsquedas, una lista**

| s | Qué pasa |
|---|---|
| 0–1 | Pestaña de filtro índigo «Limpieza · Madrid»; lista con tres tarjetas marcadas en índigo |
| 1–2 | El cursor pulsa «+ filtro»; aparece una pestaña naranja «Jardinería · Toledo» |
| 2–3,5 | Entran tarjetas naranjas intercaladas por fecha; una tarjeta recibe las dos marcas |
| 3,5–4,5 | El cursor pasa por la tarjeta con dos marcas: un tooltip dice «Cumple los dos filtros» |
| 4,5–6 | Quieta |

### M4 · Dilo en una frase (tutorial 4, pista de la caja ✨)

Rótulo: **Dilo en una frase; la IA monta el filtro**

| s | Qué pasa |
|---|---|
| 0–1,5 | La caja ✨ escribe «{ejemplo sugerido}» (genérico: «obras en plazo en Madrid») |
| 1,5–2,5 | El cursor pulsa «Interpretar»; el brillo ✨ recorre el botón |
| 2,5–3,5 | Debajo saltan tres etiquetas de «Entendido»: Tipo: Obras · Estado: En plazo · Ubicación: Madrid |
| 3,5–4,5 | Cada etiqueta vuela a su pestaña de criterio, que se marca con un punto índigo |
| 4,5–6 | El recuento aparece («312 licitaciones») y queda quieta |

### M5 · Solo lo nuevo, en tu email (tutorial 5)

Rótulo: **Solo lo nuevo, en tu email**

| s | Qué pasa |
|---|---|
| 0–1 | El cursor pulsa «Guardar búsqueda» y se abre la ventana, simplificada |
| 1–2 | En «Avisos por email» se elige «Cada día · 8:00» y se pulsa Guardar |
| 2–3 | La ventana se pliega en una campana que se va a la esquina |
| 3–5 | Desde arriba entra una tarjeta de email: «3 licitaciones nuevas para "{búsqueda}"», con tres filas que aparecen una a una con la etiqueta «Nueva» |
| 5–6,5 | Quieta |

### M6 · Quién gana con quién (tutorial 6, primera visita a la Red)

Rótulo: **Quién gana con quién, y por cuánto**

| s | Qué pasa |
|---|---|
| 0–1 | Un nodo de órgano aparece en el centro |
| 1–2,5 | Salen líneas hacia seis empresas; cada nodo crece según el importe adjudicado |
| 2,5–3,5 | El cursor pasa por la empresa mayor: se iluminan sus líneas y sale el tooltip «4 contratos · 1,2 M€» |
| 3,5–5 | Al pulsar, se despliegan sus otros órganos: la red crece un nivel |
| 5–6,5 | Quieta |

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
Argumentos que luce: A, B, C, D (ver *Argumentos de venta*) · Minidemo: M1.

### Paso 1 de 4 · Busca

- **Resalta:** la barra de búsqueda
- **Título:** Busca como lo dirías
- **Texto:** Buscamos por significado, no por palabras exactas: entendemos sinónimos, otros idiomas y erratas.
- **Tu turno:** escribe lo que ofrece tu empresa.
- **Avanza cuando:** se lanza una búsqueda con texto
- **Hazlo por mí:** busca la primera búsqueda sugerida para su empresa (ver *Sugerencias personalizadas*); genérica: «software de gestión de nóminas»

### Paso 2 de 4 · Resultados y pliegos

- **Resalta:** la primera tarjeta de resultado
- **Título:** {N} licitaciones encajan con «{búsqueda}»
  *(si el total no es exacto: «Más de {N} licitaciones encajan…»)*
- **Texto:** Ordenadas por parecido con lo que buscas. Abre una: los pliegos ya están leídos, con criterios de adjudicación, solvencia y garantías, sin abrir el PDF.
- **Tu turno:** abre la que más te interese.
- **Avanza cuando:** se abre el detalle o los pliegos de cualquier resultado
- **Hazlo por mí:** abre los pliegos del primer resultado

### Paso 3 de 4 · Filtra *(opcional)*

- **Resalta:** el botón Filtros y la etiqueta del filtro activo
- **Título:** Ya ves solo lo que está abierto
- **Texto:** Partimos de licitaciones en plazo y anuncios previos, de la más reciente a la más antigua. Afina por ubicación, CPV, presupuesto o fechas.
- **Tu turno:** si quieres, filtra por tu provincia.
- **Avanza cuando:** se añade o cambia cualquier criterio
- **Hazlo por mí:** filtra por {provincia sugerida}; si no la conocemos, no se ofrece
- **Saltar:** «Así está bien»

### Paso 4 de 4 · Guarda *(opcional)*

- **Resalta:** el icono de guardar de un resultado
- **Título:** Guarda las que vas a preparar
- **Texto:** Quedan en tu perfil, en Guardadas.
- **Tu turno:** guarda una.
- **Avanza cuando:** se guarda cualquier licitación
- **Saltar:** «Ahora no»

### Final · escaparate

- **Título:** Esto es lo básico. Hay más:
- **Línea dinámica (solo si aplica):**
  - Si filtró: «Tu búsqueda queda filtrada por {filtro}.»
  - Si guardó: «{N} guardada(s) en tu perfil.»
- **Escaparate:** cuatro tarjetas, cada una con su minidemo y una línea. Al pulsar una se abre su tutorial.

| Tarjeta (minidemo) | Línea | Tutorial |
|---|---|---|
| Exigir o preferir (M2) | Lo que no cumple un criterio baja en la lista, no desaparece. | 2 |
| Escríbelo con palabras (M4) | «Obras en plazo en Madrid», y la IA monta el filtro. | 4 |
| Avisos (M5) | Te escribimos solo cuando sale algo nuevo que encaja. | 5 |
| Red de contratación (M6) | Quién gana con qué órgano, y por cuánto. | 6 |

- **Botón principal (si buscó):** Recibir avisos de «{búsqueda}» → abre «Guardar búsqueda»
- **Botones:** Seguir buscando · Ver todos los tutoriales

---

## 2. Filtros

Duración: ~45 s · 3 pasos · desde Perfil › Guía o desde la pista del panel de filtros.
Argumentos que luce: D, E · Minidemo: M2.

### Paso 1 de 3 · El panel

- **Resalta:** botón Filtros
- **Título:** Diez criterios en un solo panel
- **Texto:** CPV, ubicación, órgano, fechas, presupuesto, estado, resultado, tipo y procedimiento. El recuento se actualiza mientras eliges.
- **Tu turno:** abre los filtros. Aqui seria cool que cada una de las categorias se a un link
- **Avanza cuando:** se abre el panel

### Paso 2 de 3 · Elige

- **Resalta:** las pestañas de criterio y el recuento
- **Título:** Elige y mira cuántas quedan
- **Texto:** Varias opciones dentro de un criterio suman (Madrid o Toledo); criterios distintos se exigen a la vez.
- **Tu turno:** elige un criterio.
- **Avanza cuando:** algún criterio tiene valor
- **Hazlo por mí:** Ubicación → {provincia sugerida}; sin provincia, CPV → {CPV sugerido}; sin ninguno, no se ofrece

### Paso 3 de 3 · Exigir o preferir *(opcional)*

- **Resalta:** el botón «flexible» del criterio elegido Aqui estaria cool una minidemo representando como sumaria la puntuacion de un criterio felxibel con una visualizacion
- **Título:** Exigir o solo preferir
- **Texto:** Un criterio flexible no deja fuera lo que no lo cumple: lo baja en la lista según la penalización que elijas.
- **Tu turno:** si quieres, hazlo flexible.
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

Duración: ~45 s · 3 pasos · desde Perfil › Guía o desde la pista de la caja ✨ del panel de filtros.
Funciona igual en Búsqueda y en la Red; los ejemplos son los de la vista en la que se abre.
Argumento que luce: G · Minidemo: M4.

### Paso 1 de 3 · Dilo

- **Resalta:** la caja ✨ «O escríbelo con palabras»
- **Título:** Dilo en una frase
- **Texto:** La IA convierte lo que escribes en criterios: tipo, lugar, estado, fechas, importe, órganos o empresas.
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

Duración: ~1 min · 4 pasos · desde Perfil › Guía o desde la pista de la primera visita a la Red.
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

## Ayuda en contexto

Un punto azul (*hotspot*) la **primera vez** que el usuario llega a algo complejo. Al pulsarlo se abre
una tarjeta con la minidemo, una línea y un enlace. «Entendido» la cierra para siempre.
Se pueden desactivar todas en Perfil › Guía y tutoriales.

| Dónde | Título | Texto | Minidemo | Enlace |
|---|---|---|---|---|
| Primera visita a la Red | Quién gana con quién | Parte de una empresa o un órgano y ve sus adjudicaciones como una red. | M6 | Tutorial 6 |
| Caja ✨ del panel de filtros | Dilo en una frase | La IA monta el filtro; tú lo revisas antes de aplicarlo. | M4 | Tutorial 4 |
| Botón «flexible» | Exigir o solo preferir | Lo que no lo cumple baja en la lista, no desaparece. | M2 | Tutorial 2 |
| Pestaña Avanzado (condiciones Cypher) | Condiciones a medida | Describe un patrón, como «contratos con una sola oferta». Empieza por un ejemplo. | — | Ver un ejemplo |
| % de puntuación de un resultado | Por qué está aquí | Cuánto encaja con cada término de tu búsqueda. | — | — |
| Segundo filtro creado | Dos búsquedas, una lista | El color de cada resultado dice qué filtro cumple. | M3 | Tutorial 3 |

---

## Perfil › Guía y tutoriales

- **Cabecera:** Recorrido de bienvenida · 1 min · {completado el fecha | sin hacer} · botón **Ver de nuevo**
- **Tutoriales:** una tarjeta por tutorial con su minidemo (en pausa hasta pasar el ratón), su línea,
  el estado *Visto* / *Nuevo* y el botón *Repetir* / *Ver*.

| Tutorial | Línea |
|---|---|
| Filtros | Exige o solo prefiere: tú decides qué deja fuera. |
| Varios filtros | Dos búsquedas en una sola lista. |
| Autofiltros | Dilo en una frase; la IA monta el filtro. |
| Búsquedas y avisos | Solo lo nuevo, en tu email. |
| Red de contratación | Quién gana con quién, y por cuánto. |

- **Ajustes:**
  - Interruptor: «Pistas la primera vez que abro algo»
  - Botón: «Reiniciar la guía», con el subtexto «Las pistas y el recorrido vuelven a empezar.»
