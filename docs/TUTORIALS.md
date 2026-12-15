# Tutoriales: lista y textos

Borrador editable de todos los tutoriales y textos de ayuda de la aplicación.
Diseño visual de referencia: https://claude.ai/artifact/YE76BzVyFupeng4pPa84wh
(pantallas 1, 2, 4 y 5; la lista «Primeros pasos» queda descartada).

## Reglas comunes

- **Nunca se imponen.** El de bienvenida se ofrece una vez; los demás se abren desde
  Perfil › Guía y tutoriales, desde el botón **?** de la cabecera o desde su pista en contexto.
- **Lo hace el usuario.** Cada paso pide una acción real y avanza solo cuando se hace.
  El botón «Hazlo por mí» la hace por él con un valor de ejemplo.
- **Todo paso opcional se puede saltar** con «Saltar este paso», sin perder el resto.
  Los pasos opcionales se marcan con *(opcional)*.
- **Siempre se puede salir** con «Salir del recorrido». Al salir se avisa una vez:
  «Puedes retomarlo en Perfil › Guía y tutoriales».
- **Cortos:** 3 a 5 pasos. Si un tutorial pide más, se parte en dos.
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

## 0. Pantalla de bienvenida

Se muestra una sola vez, en el primer inicio de sesión. Pequeña y centrada; nada más.

- **Título:** Hola, {nombre}. ¿Te enseñamos lo básico?
- **Texto:** Cuatro pasos, cerca de un minuto. Lo haces tú, sobre licitaciones reales.
- **Botón principal:** Empezar el recorrido
- **Botón secundario:** Ahora no
- **Nota:** Puedes verlo cuando quieras en Perfil › Guía y tutoriales o con el botón **?**.

Con «Ahora no» se cierra y no vuelve a salir. No se muestra nada más.

---

## 1. Recorrido de bienvenida · «Primeros pasos»

Duración: ~1 min · 4 pasos · se lanza desde la pantalla de bienvenida.

### Paso 1 de 4 · Busca

- **Resalta:** la barra de búsqueda
- **Título:** Busca en tus palabras
- **Texto:** Escribe lo que vendes o lo que haces. Buscamos en el título, el objeto y los pliegos de cada licitación.
- **Tu turno:** escribe algo (por ejemplo «limpieza» o «software de gestión») y pulsa Intro.
- **Avanza cuando:** se lanza una búsqueda con texto
- **Hazlo por mí:** busca «limpieza»

### Paso 2 de 4 · Mira los resultados

- **Resalta:** la primera tarjeta de resultado
- **Título:** Cada tarjeta es una licitación
- **Texto:** Ves el órgano, el presupuesto, el plazo y su estado. El % indica cuánto encaja con lo que buscas.
- **Tu turno:** abre una licitación que te interese para ver el detalle y sus pliegos.
- **Avanza cuando:** se abre el detalle o los pliegos de cualquier resultado
- **Hazlo por mí:** abre el primer resultado
- **Al cerrar el detalle:** «Puedes volver a abrir cualquier licitación cuando quieras.»

### Paso 3 de 4 · Filtra *(opcional)*

- **Resalta:** el botón Filtros y la etiqueta del filtro activo
- **Título:** Ya vienen filtradas
- **Texto:** De entrada solo ves las licitaciones **en plazo** y los **anuncios previos**, de la más reciente a la más antigua. Puedes afinar por ubicación, CPV, presupuesto, fechas…
- **Tu turno:** si quieres, añade un filtro, por ejemplo tu provincia.
- **Avanza cuando:** se añade o cambia cualquier criterio
- **Hazlo por mí:** no se ofrece (el filtro depende de cada uno)
- **Saltar:** «No necesito filtrar ahora»

### Paso 4 de 4 · Guarda una licitación *(opcional)*

- **Resalta:** el icono de guardar de un resultado
- **Título:** Guarda las que te interesen
- **Texto:** Las licitaciones guardadas quedan en Perfil › Guardadas para revisarlas más tarde.
- **Tu turno:** pulsa el icono de guardar en una licitación.
- **Avanza cuando:** se guarda cualquier licitación
- **Saltar:** «Ahora no»

### Final

- **Título:** Ya sabes lo esencial
- **Texto (dinámico):**
  - Si guardó: «Has guardado {N} licitación(es); están en Perfil › Guardadas.»
  - Si filtró: «Tu búsqueda tiene ahora el filtro {filtro}.»
- **Texto fijo:** «Hay más tutoriales en Perfil › Guía y tutoriales: filtros, varios filtros a la vez, alertas y la Red.»
- **Botones:** Seguir buscando · Ver los tutoriales

---

## 2. Filtros

Duración: ~1 min · 4 pasos · desde Perfil › Guía o desde la pista del panel de filtros.

### Paso 1 de 4 · Abre los filtros

- **Resalta:** botón Filtros
- **Título:** Todos los criterios en un panel
- **Texto:** CPV, ubicación, órgano de contratación, fechas de publicación y de presentación, presupuesto, estado, resultado, tipo y procedimiento.
- **Tu turno:** abre el panel de filtros.
- **Avanza cuando:** se abre el panel

### Paso 2 de 4 · Elige un criterio

- **Resalta:** las pestañas de criterio
- **Título:** Un criterio, varias opciones
- **Texto:** Dentro de un criterio, marcar varias opciones suma resultados: «Madrid o Toledo».
- **Tu turno:** elige un criterio y marca al menos una opción.
- **Avanza cuando:** el criterio tiene valor
- **Hazlo por mí:** Ubicación → la provincia del usuario si se conoce; si no, Madrid

### Paso 3 de 4 · Combina criterios *(opcional)*

- **Resalta:** otra pestaña de criterio
- **Título:** Varios criterios se suman
- **Texto:** Criterios distintos se exigen a la vez: «en Madrid **y** de más de 100.000 €».
- **Tu turno:** añade un segundo criterio, por ejemplo el presupuesto.
- **Avanza cuando:** hay dos criterios con valor
- **Saltar:** «Con uno me basta»

### Paso 4 de 4 · Exigir o preferir *(opcional)*

- **Resalta:** el botón «flexible» de un criterio
- **Título:** Exigir o solo preferir
- **Texto:** Un criterio flexible no excluye las licitaciones que no lo cumplen: las baja en la lista según la penalización que elijas.
- **Tu turno:** si quieres, haz flexible uno de tus criterios.
- **Avanza cuando:** un criterio pasa a flexible
- **Saltar:** «Prefiero que sea estricto»

### Final

- **Texto:** Los filtros activos aparecen como etiquetas sobre los resultados; quítalos con ×.

---

## 3. Varios filtros a la vez

Duración: ~1 min · 3 pasos · requiere tener al menos un filtro (si no, el paso 1 pide crearlo).

> Idea clave: cada **filtro** es un conjunto de criterios que se cumplen a la vez; varios filtros se suman (se ve lo que cumpla **cualquiera** de ellos).

### Paso 1 de 3 · Tu primer filtro

- **Resalta:** la pestaña del filtro actual (con su color)
- **Título:** Esto es un filtro
- **Texto:** Un filtro reúne criterios que se cumplen a la vez. Cada filtro tiene un color.
- **Tu turno:** comprueba que tu filtro tiene al menos un criterio.
- **Avanza cuando:** el filtro tiene un criterio

### Paso 2 de 3 · Añade otro filtro

- **Resalta:** botón «+ filtro»
- **Título:** Busca dos cosas distintas a la vez
- **Texto:** Por ejemplo, «limpieza en Madrid» **o** «jardinería en Toledo», en una sola lista.
- **Tu turno:** añade un segundo filtro con algún criterio.
- **Avanza cuando:** hay dos filtros con criterios
- **Hazlo por mí:** crea un segundo filtro copiando el primero con otra provincia

### Paso 3 de 3 · Reconoce de dónde viene cada resultado

- **Resalta:** la marca de color de un resultado
- **Título:** El color dice qué filtro cumple
- **Texto:** Cada licitación lleva el color del filtro o filtros que cumple.
- **Tu turno:** pasa el ratón por la marca de color de un resultado.
- **Avanza cuando:** hover o clic en la marca

---

## 4. Autofiltros

> **POR DEFINIR.** No encuentro «autofiltros» en la aplicación todavía. Describe qué hacen
> y completo los pasos. Plantilla:

### Paso 1 de N · {título}

- **Resalta:**
- **Título:**
- **Texto:**
- **Tu turno:**
- **Avanza cuando:**

---

## 5. Guardar búsqueda y alertas

Duración: ~1 min · 3 pasos · requiere una búsqueda activa (si no hay, el paso 1 pide hacerla).

### Paso 1 de 3 · Guarda la búsqueda

- **Resalta:** botón «Guardar búsqueda»
- **Título:** No repitas la búsqueda cada día
- **Texto:** Guardamos el texto y todos los filtros tal cual están ahora.
- **Tu turno:** pulsa «Guardar búsqueda».
- **Avanza cuando:** se abre la ventana de guardar

### Paso 2 de 3 · Ponle nombre y avisos

- **Resalta:** campos Nombre y «Avisos por email»
- **Título:** Elige cada cuánto te escribimos
- **Texto:** Te enviamos solo las licitaciones nuevas o actualizadas desde el último aviso. Si eliges «sin avisos», queda guardada para abrirla cuando quieras.
- **Tu turno:** dale un nombre, elige la frecuencia y guarda.
- **Avanza cuando:** se guarda la búsqueda
- **Saltar:** «No quiero guardarla» (termina el tutorial)

### Paso 3 de 3 · Dónde encontrarla

- **Resalta:** menú de usuario → Suscripciones
- **Título:** Tus búsquedas y avisos, en un sitio
- **Texto:** En Perfil › Suscripciones puedes cambiar la frecuencia, pausar los avisos o borrar la búsqueda. En Perfil hay un interruptor para pausar todos los emails a la vez.
- **Tu turno:** ninguno; botón «Entendido».

---

## 6. Red de contratación

Duración: ~1,5 min · 5 pasos · desde Perfil › Guía o desde la pista que sale la primera vez que se abre la Red.

### Paso 1 de 5 · Busca una empresa o un órgano

- **Resalta:** buscador de la Red y sus pestañas (Empresas / Órganos)
- **Título:** Empieza por alguien
- **Texto:** Busca una empresa por nombre o NIF, o un órgano de contratación por nombre.
- **Tu turno:** busca y elige una empresa o un órgano.
- **Avanza cuando:** se carga un nodo en la red
- **Hazlo por mí:** carga un órgano grande de ejemplo

### Paso 2 de 5 · Lee la red

- **Resalta:** el grafo y la leyenda de tipos de nodo y enlace
- **Título:** Quién contrata con quién
- **Texto:** Cada punto es una empresa, un órgano o un contrato; cada línea, una relación (adjudicó, ganó, presentó oferta). La leyenda indica qué es cada cosa.
- **Tu turno:** pasa el ratón por un nodo.
- **Avanza cuando:** hover sobre cualquier nodo

### Paso 3 de 5 · Abre el detalle

- **Resalta:** un nodo vecino
- **Título:** Ve sus vecinos
- **Texto:** Al hacer clic se abre el panel con su detalle y todo lo que tiene alrededor, agrupado por tipo.
- **Tu turno:** haz clic en un nodo.
- **Avanza cuando:** se abre el panel de detalle

### Paso 4 de 5 · Amplía la red *(opcional)*

- **Resalta:** el botón para añadir el nodo a la red / el recorrido de lo cargado
- **Título:** Sigue el hilo
- **Texto:** Añade un vecino para ver también sus relaciones. Arriba queda el recorrido de lo que has cargado, por si quieres volver atrás.
- **Tu turno:** amplía la red desde un vecino.
- **Avanza cuando:** se carga un segundo nodo
- **Saltar:** «Con esto me basta»

### Paso 5 de 5 · Filtra la red *(opcional)*

- **Resalta:** los filtros de la Red
- **Título:** Quédate con lo que importa
- **Texto:** Filtra por fechas de adjudicación, importe, CPV, ubicación o tipo de contrato. En «Avanzado» puedes escribir condiciones propias.
- **Tu turno:** si quieres, aplica un filtro.
- **Avanza cuando:** cambia cualquier filtro de la Red
- **Saltar:** «Ahora no»

---

## Ayuda en contexto

Pistas sueltas, no tutoriales: un punto azul la **primera vez** que el usuario llega a algo
complejo. Al pulsarlo se abre una tarjeta pequeña. «Entendido» la cierra para siempre.
Se pueden desactivar todas en Perfil › Guía y tutoriales.

| Dónde | Título | Texto | Enlace |
|---|---|---|---|
| Primera vez en la Red | Esto es la Red de contratación | Muestra qué empresas ganan con qué órganos, y cuánto. Empieza buscando una empresa o un órgano. | Ver el tutorial de la Red |
| Filtros › Avanzado (condiciones Cypher) | Pregunta lo que los filtros no pueden | Una condición describe un patrón, p. ej. «contratos con una sola oferta». Empieza por un ejemplo y cámbialo. | Ver un ejemplo |
| Botón «flexible» de un criterio | Exigir o solo preferir | Si es flexible, lo que no lo cumpla no desaparece: baja en la lista. | Ver el tutorial de filtros |
| El % de puntuación de un resultado | Por qué está aquí | Indica cuánto encaja con tu texto y tus criterios. Pasa el ratón para ver el detalle de cada término. | — |
| Segundo filtro creado | Ahora tienes dos filtros | Ves lo que cumpla cualquiera de ellos; el color dice cuál. | Ver el tutorial de varios filtros |
| Primeros pliegos abiertos | Los pliegos, sin salir de aquí | Resumen de condiciones, plazos y criterios, con el documento original al lado. | — |

---

## Perfil › Guía y tutoriales

- **Cabecera:** Recorrido de bienvenida · 4 pasos · ~1 min · {completado el fecha | sin hacer} · botón **Ver de nuevo**
- **Por temas** (tarjeta por tutorial, con estado *Visto* / *Nuevo* y botón *Repetir* / *Ver ahora*):
  1. Filtros: criterios, combinarlos y hacerlos flexibles.
  2. Varios filtros a la vez: busca varias cosas en una sola lista.
  3. Autofiltros: {por definir}
  4. Guardar búsqueda y alertas: avisos por email de lo nuevo.
  5. Red de contratación: quién contrata con quién.
- **Ajustes:**
  - Interruptor: «Pistas la primera vez que abro algo», con el subtexto «Un punto azul marca lo que aún no has visto.»
  - Botón: «Reiniciar la guía», con el subtexto «Las pistas vuelven a salir como el primer día.»
