# GDD y Plan Técnico — Etapa 1 (v1.0): *PELAGOS: Profundidades Olvidadas*

> [!NOTE]
> **Propuesta de IP 100% original** (namespace técnico recomendado: `pelagos:`).
> - **Identidad visual y narrativa:** Exploración náutica-biopunk integrada en el mundo vanilla de Minecraft (**cobre, vidrio reforzado, pizarra profunda y bioluminiscencia turquesa/ámbar**). El jugador descubre señales acústicas de una antigua red de estaciones de investigación submarina (*Expediciones Batiscafo*), sin copiar estética corporativa espacial, nombres, criaturas ni lore de *Subnautica*.
> - **Enfoque de producto:** Add-On puro (`.mcaddon`) compatible con **cualquier mundo survival o Realm vanilla** (nuevo o existente), **0 funciones experimentales**, **0 sobrescrituras de `player.json`** y preparado desde el día 1 para validar en MCPEDL/CurseForge y escalar hacia el Minecraft Marketplace.

---

## 1. Análisis del Early Game de *Subnautica* (0–200 m) y su Traducción a Bedrock

### 1.1 Por qué enganchan las primeras 1 a 3 horas
El inicio de *Subnautica* funciona como una máquina de tensión y recompensa perfectamente calibrada por cinco pilares:

1. **El bucle "elástico" del oxígeno:** La superficie es seguridad absoluta y el fondo es valor. Cada inmersión genera microdecisiones constantes (*"¿pico un depósito más o subo ya?"*). Cada mejora de tanque estira el elástico y abre espacio vertical nuevo sin cambiar de mapa.
2. **Presión de inventario que motiva la primera base:** Cargar pocos recursos hace tedioso volver siempre a la costa. Construir una base submarina transforma la ansiedad de retorno en un refugio personal que expande tu radio operativo.
3. **Barreras blandas (*soft gating*) en lugar de muros invisibles:** El jugador **ve** el abismo y las entradas de cuevas profundas desde temprano, pero la oscuridad, la falta de aire y la presión le comunican de forma orgánica *"aún no estás listo"*.
4. **Riesgo concentrado en cuevas estrechas:** Las cuevas cambian el miedo abierto por claustrofobia (desorientación + peligros locales) y justifican mecánicas de iluminación y marcación de rutas.
5. **Hitos de cambio de ritmo:** Pasar de nadar lento a usar un propulsor manual, construir el primer hábitat seco y asaltar un gran punto de interés hundido (equivalente funcional al rol de exploración peligrosa de la *Aurora*, pero a escala realizable por 2 personas) dan una curva emocional con inicio, nudo y clímax claro.

### 1.2 Matriz de viabilidad en Minecraft Bedrock (`@minecraft/server@2.12.0`)

Todas las APIs citadas fueron verificadas contra las definiciones estables de `@minecraft/server@2.12.0` y `@minecraft/server-ui@2.4.0` (sin *Beta APIs* ni *Holiday Creator Features*).

| Mecánica inspiradora | Veredicto | Implementación técnica recomendada en Bedrock |
| :--- | :---: | :--- |
| **Oxígeno extendido + HUD de profundidad** | **Traducción directa** | Estado de O2 por jugador en script (`DynamicProperties` + caché en memoria). Mientras `o2 > 15s`, se renueva `water_breathing` sin partículas para suprimir el ahogamiento vanilla prematuro y se muestra O2, profundidad (`m`) y zona en `player.onScreenDisplay.setActionBar(...)`. Al agotarse, se detiene el efecto y se aplica daño controlado de hipoxia + latidos. |
| **Atmósfera y niebla por profundidad** | **Traducción directa** | Uso de la API estable **`player.fogSettings`** (`push` / `remove` / `set`) combinada con definiciones en `RP/fogs/*.json` por zona + sonidos ambientales (`player.playSound`). |
| **Presión hidrostática por altura `Y`** | **Traducción directa** | Evaluación periódica (cada 20 ticks) de `player.location.y`, `player.isInWater`, bloque en `player.getHeadLocation()` y volumen de bases presurizadas registradas. |
| **Propulsor manual submarino** | **Traducción directa** | `player.applyKnockback({ x, z }, verticalStrength)` alineado con `player.getViewDirection()` cada 4 ticks mientras se usa bajo el agua, con partículas de burbujas y consumo de batería en el `ItemStack`. |
| **Base modular + animación de construcción** | **Traducción directa** | `world.structureManager.place(...)` con `waterlogged: false` (mantiene seco el aire interior) y `animationMode: StructureAnimationMode.Layers` + `animationSeconds: 1.5` para efecto visual de ensamblado progresivo. UI de selección con `ActionFormData`. |
| **Escotilla hermética (agua ↔ aire)** | **Adaptar** | En lugar de puertas vanilla que inundan o generan corrientes, un **bloque custom interactivo** (`BlockCustomComponent.onPlayerInteract`) teletransporta suavemente al jugador al interior/exterior de la cámara sellada con sonido neumático y fundido corto (`camera.fade`), garantizando **cero bugs de agua**. |
| **Iluminación portátil en cuevas** | **Adaptar** | Bedrock sin Vibrant Visuals/RTX no emite luz dinámica desde ítems en mano. Solución principal 100% estable: **Bengalas colocables waterlogged** (`minecraft:light_emission: 14`) para marcar cuevas + **Foco de mano** opcional mediante bloque `minecraft:light_block` gestionado exclusivamente sobre bloques de `minecraft:water` fuente con limpieza garantizada. |
| **Escaneo de planos / tecnología** | **Adaptar** | Interacción directa con terminales/cajas de datos en estructuras hundidas (`BlockCustomComponent` / `ItemCustomComponent`), guardando planos desbloqueados en `player.setDynamicProperty(...)` y consultándolos desde la UI de la Estación de Fabricación. |
| **Físicas de inundación / casco agrietado** | **Descartar (v1.0)** | Alto riesgo de lag en móvil y corrupción de bloques de agua. Se reemplaza por integridad/energía abstracta en el Núcleo de Hábitat. |
| **Submarinos caminables / Leviatanes** | **Descartar (v1.0)** | Fuera de alcance para v1.0 y con fuertes límites de colisión de entidades en Bedrock. Reservados para Etapas 2 y 3. |
| **Edición de `player.json`** | **Prohibido** | Rompe compatibilidad con otros Add-Ons y bloquea certificación en el Marketplace. Toda lógica de jugador va por `Script API`, `attachables` y `Custom Components`. |

---

## 2. Diseño Completo de la Etapa 1 (v1.0) sobre Océanos Vanilla

### 2.1 Capas de profundidad (`Y`) calibradas a la topografía vanilla

En la generación moderna de Minecraft Bedrock (1.21+ / 1.26+), el nivel del mar está en **`Y = 62`**, el fondo de los océanos normales se ubica alrededor de **`Y = 45`**, el fondo de los *Deep Oceans* baja hasta **`Y = 30–35`**, y los cañones submarinos/acuíferos perforan desde **`Y = 30`** hacia abajo (`Y < 25`, llegando incluso a `Y = -54`).

```mermaid
flowchart TD
    S["Superficie y Aire (Y >= 63 o Base Presurizada)\nRecarga O2 rapida | Sin presion | Niebla vanilla"] --> Z1
    Z1["ZONA 1: Plataforma Fotica (Y = 62 a 42)\nOceanos normales, kelp y arrecifes\nPresion: Nivel 0 | O2: 1.0x | Niebla turquesa clara"] --> Z2
    Z2["ZONA 2: Talud Crepuscular (Y = 41 a 25)\nFondo de Deep Oceans, canones altos y Estructura Climax\nPresion: Nivel 1 | O2: 1.8x sin Mk.II (1.2x con Mk.II)\nNiebla indigo densa | Depredador estrella"] --> Z3
    Z3["MURO NATURAL: Umbral Hadal (Y <= 24 sumergido)\nAcuiferos profundos y fosas vanilla\nPresion: Critica (Nivel 2+) | Bloqueo organico v1.0\nDano rapido + Alarma + Gancho narrativo Etapa 2"]
```

| Capa | Rango `Y` | Terreno vanilla cubierto | Presión | Drenaje O2 | Reglas de juego y atmósfera |
| :--- | :---: | :--- | :---: | :---: | :--- |
| **Superficie / Base** | `Y >= 63` o interior de base con energía | Nivel del mar y hábitats secos | Ninguna | Recarga (`+20 s/s`) | Recuperación instantánea de O2 y eliminación de niebla de profundidad. |
| **Zona 1 — Plataforma Fótica** | `Y = 62..42` | Océanos normales (`ocean`, `warm_ocean`, `lukewarm_ocean`, `cold_ocean`), bosques de kelp y bocas de cuevas costeras | **Nivel 0 (Segura)** | `1.0x` | Exploración inicial (0–40 min). Niebla ligera turquesa. Sin daño por presión. |
| **Zona 2 — Talud Crepuscular** | `Y = 41..25` | Fondo de *Deep Oceans* (`Y ≈ 30–35`), grietas altas y **Estación Hundida Nereida-IV** | **Nivel 1 (Media)** | `1.8x` (sin Mk.II)<br>`1.2x` (con Mk.II) | Sin **Tanque Presurizado Mk.II**: drenaje acelerado + crujidos de casco + `1 HP` cada 4 s por debajo de `Y = 35`. Con Mk.II: inmunidad al daño de Zona 2. Niebla azul oscuro (~20 bloques de visión). |
| **Muro Natural — Umbral Hadal** | `Y <= 24` *(solo sumergido)* | Acuíferos profundos y grietas abisales vanilla | **Nivel 2+ (Crítica)** | `3.0x` | Alarma sonora + aviso rojo + niebla abisal + `4 HP` cada 1.5 s. Impide explorar acuíferos profundos hasta los equipos de Etapa 2 sin usar barreras invisibles. |

> [!IMPORTANT]
> **Protección de la minería vanilla subterránea:** La presión crítica en `Y <= 24` **nunca** se aplica en cuevas secas. Solo se activa cuando `player.isInWater === true`, el bloque de la cabeza es agua (`minecraft:water`) **y** el jugador está fuera de un hábitat presurizado (adicionalmente verificando columna de agua o inmersión continua > 2 s para evitar falsos positivos al cruzar una cascada minera en `Y = 10`).

---

### 2.2 Recursos mínimos y árbol de crafteo (Progresión de 1 a 3 horas)

Para evitar inflación de inventario y acelerar la producción de arte, el Add-On añade únicamente **4 recursos recolectables + 2 materiales procesados**, apoyándose fuertemente en **cobre, hierro, vidrio, kelp, redstone y cuarzo** de Minecraft vanilla.

#### Inventario mínimo de recursos nuevos
1. **Nódulo Marino (`pelagos:marine_nodule`):** Bloque pequeño mineral en el fondo de Zona 1 (`Y = 54..42`). Al romperlo suelta **Titanio Coralino (`pelagos:corallite_titanium`)** (70%) o cobre/cuarzo vanilla (30%).
2. **Saco de Fosfogel (`pelagos:phosphor_gel`):** Obtenido de la fauna útil de Zona 1 (*Lumenpez*) y depósitos en cuevas superficiales. Se combina con Kelp seco para producir **Caucho Marino (`pelagos:marine_rubber`)** y sirve para luz/baterías.
3. **Cristal Termal (`pelagos:thermal_crystal`):** Aparece en grietas submarinas y zonas profundas (`Y = 44..26`), especialmente cerca de bloques de magma o custodiado por *Erizos Espora*. Se combina con cobre/redstone para fabricar **Célula Energética (`pelagos:energy_cell`)** y mejoras de Zona 2.
4. **Núcleo de Resonancia (`pelagos:resonance_core`):** Pieza única recuperada en la cámara central de la **Estación Hundida Nereida-IV** (Zona 2). Requisito final del **Impulsor Hidrodinámico**.

#### Cadena de progresión paso a paso

```mermaid
flowchart LR
    M0["Min 0-15: Costa y Zona 1\nCobre + Vidrio + Kelp\nNodulos Marinos + Fosfogel"] --> T1["Consola Nautica Basica\nTanque O2 Mk.I (90s)\nAletas + Cuchillo + Bengalas"]
    T1 --> BASE["Min 35-75: Primera Base\nConstructor de Habitat\nModulo + Escotilla + Panel Solar\nEstacion de Fabricacion"]
    BASE --> Z2PREP["Min 75-120: Inmersion Zona 2\nCuevas y Grietas (Y=41..25)\nCristal Termal + Celula Energetica"]
    Z2PREP --> T2["Tanque Presurizado Mk.II (150s)\nInmunidad Presion Zona 2\nBrujula de Sonar + Foco de Mano"]
    T2 --> CLIMAX["Min 120-165: Climax v1.0\nEstacion Hundida Nereida-IV\nNucleo de Resonancia + Plano"]
    CLIMAX --> REWARD["Min 165-180: Recompensa Final\nImpulsor Hidrodinamico\n+ Senal Cifrada Etapa 2 (Y < 25)"]
```

| Paso | Tiempo aprox. | Objetivo del jugador | Receta resumida (Vanilla + Nuevo) | Desbloqueo mecánico |
| :---: | :---: | :--- | :--- | :--- |
| **1** | 0–15 min | **Consola Náutica Portátil** *(o crafteo base)* + **Cuchillo de Buceo** | Cobre + Hierro + Vidrio + Titanio Coralino | Abre acceso al crafteo guiado por UI; recolección rápida de kelp/nódulos y defensa submarina. |
| **2** | 15–35 min | **Tanque O2 Mk.I** + **Aletas** + **Bengalas** | Titanio Coralino + Vidrio + Caucho Marino + Fosfogel | Sube O2 de `45 s` a **`90 s`**, +30% velocidad de nado, iluminación segura en cuevas. |
| **3** | 35–75 min | **Constructor de Hábitat** + **Primera Base Submarina** | Titanio Coralino + Cobre + Redstone + Célula básica | Permite colocar Módulo Central + Escotilla + Panel Solar + Estación de Fabricación en el fondo marino. |
| **4** | 75–120 min | **Tanque Presurizado Mk.II** + **Foco de Mano** + **Brújula de Sonar** | Tanque Mk.I + Cristal Termal + Cuarzo + Célula Energética | Sube O2 a **`150 s`**, anula el daño de Presión Media en **Zona 2 (`Y=41..25`)** y triangula la Estación Hundida. |
| **5** | 120–165 min | Asalto a **Estación Nereida-IV** | Exploración y evasión en Deep Ocean (`Y ≈ 28–35`) | Obtención del **Núcleo de Resonancia** y escaneo del plano del propulsor + Registro de Caja Negra. |
| **6** | 165–180 min | **Impulsor Hidrodinámico** + Decodificación | Núcleo de Resonancia + Titanio Coralino + Célula Energética + Cobre | Movilidad submarina rápida de alto disfrute + gancho narrativo directo hacia `Y < 25` (Etapa 2). |

---

### 2.3 Equipo de buceo de la v1.0 (Detalle de implementación en Bedrock)

Todos los ítems se definen en `BP/items/*.json` con componentes estables + `ItemCustomComponent` registrados en `system.beforeEvents.startup`, y visuales 3D mediante `RP/attachables/*.json` + Blockbench.

| Ítem | Slot / Uso | Efecto en gameplay | Implementación técnica exacta en Bedrock |
| :--- | :--- | :--- | :--- |
| **Tanque O2 Mk.I** (`pelagos:o2_tank_mk1`) | Pecho (`chest`) | +45 s O2 (`90 s` totales). Protección de presión: `0`. | `minecraft:wearable` + `attachable` 3D en espalda. `OxygenSystem` consulta `equippable.getEquipment(EquipmentSlot.Chest)` cada 10 ticks. |
| **Tanque Presurizado Mk.II** (`pelagos:o2_tank_mk2`) | Pecho (`chest`) | +105 s O2 (`150 s` totales). Protección de presión: **`1`** (seguro en Zona 2). | Mismo flujo data-driven que Mk.I leyendo `gear.ts`; además reduce drenaje de Zona 2 de `1.8x` a `1.2x`. |
| **Aletas de Caucho Marino** (`pelagos:marine_fins`) | Pies (`feet`) | Nado notablemente más ágil y fluido. | `minecraft:wearable` + `attachable`. Si `player.isInWater && player.isSwimming`, aplica efecto `dolphins_grace` (nivel 0, 2 s, sin partículas). Fluido en red y sin conflictos con anticheat. |
| **Cuchillo de Buceo** (`pelagos:dive_cutter`) | Mano principal | Corta rápido flora/nódulos; defensa submarina; ahuyenta temporalmente al depredador de Zona 2 al golpearlo. | `minecraft:digger` + `ItemCustomComponent.onHitEntity` que aplica un pequeño retroceso y dispara el evento/tag de retirada temporal (`6 s`) en el *Fauces de Sombra*. |
| **Bengalas Submarinas** (`pelagos:phosphor_flare`) y **Foco de Mano** (`pelagos:dive_lamp`) | Mano secundaria / Colocable | **Bengala:** luz fija (`14`) en cuevas y marcas de salida.<br>**Foco:** ilumina alrededor del buzo mientras nada. | **Bengala:** bloque custom waterlogged con `minecraft:light_emission: 14` y partículas.<br>**Foco:** gestor seguro que coloca `minecraft:light_block` (nivel 12) **solo** sobre `minecraft:water` fuente en `headLocation` cada 5 ticks, guardando coordenadas para restaurar `minecraft:water` al moverse o desconectarse. |
| **Constructor de Hábitat** (`pelagos:habitat_builder`) | Mano principal (clic uso) | Abre menú para construir y desmantelar módulos de base. | `ItemCustomComponent.onUse` → `ActionFormData` (`@minecraft/server-ui`). Valida materiales/profundidad/espacio y llama a `world.structureManager.place(...)`. Agachado + clic en Núcleo de Hábitat desmantela y reembolsa 100%. |
| **Brújula de Sonar** (`pelagos:sonar_compass`) | Mano principal (clic uso) | Emite pulso acústico y muestra distancia/rumbo hacia la Estación Nereida-IV más cercana. | `ItemCustomComponent.onUse` con cooldown de 5 s; calcula vector hacia el sitio registrado en `world.getDynamicProperty`, emite sonido ping y muestra rumbo cardinal + distancia en `actionbar`. |
| **Impulsor Hidrodinámico** (`pelagos:hydro_glider`) | Mano principal (uso bajo agua) | Recompensa final: propulsión direccional 3D rápida con estela de burbujas y luz frontal; batería recargable. | Mientras el jugador activa el ítem bajo el agua (`isInWater`), aplica `player.applyKnockback({ x: dir.x * 0.55, z: dir.z * 0.55 }, dir.y * 0.45)` cada 4 ticks usando `player.getViewDirection()`, consume `pelagos:charge` del `ItemStack` y genera partículas de burbujas. Recargable en la Estación de Fabricación con Células Energéticas. |

---

### 2.4 Base submarina modular (MVP infalible con `.mcstructure`)

Diseñada para que el socio construya las piezas en Creativo con bloques vanilla + bloques custom del Add-On, y el sistema de scripts garantice **cero inundaciones** y **cero lag**.

1. **Módulo Hábitat Central (`pelagos:module_habitat_core`, `7×5×7`):**
   - Estructura sellada de cobre oxidado, pizarra y vidrio con interior seco (`air`) y espacio para cofres/cama.
   - Se coloca con `world.structureManager.place(id, dim, origin, { waterlogged: false, rotation, animationMode: StructureAnimationMode.Layers, animationSeconds: 1.5 })`.
   - Contiene un bloque **Núcleo de Hábitat** que registra el volumen `AABB` (`min`, `max`, `dimensionId`) en `world.setDynamicProperty("pelagos:bases_v1", ...)`.
   - *Extensión rápida (opcional en v1.0):* **Pasillo Conector (`5×5×5`)** con el mismo sistema AABB para ampliar espacio de cofres.
2. **Escotilla Estanca sin bugs de agua (`pelagos:airlock_hatch`):**
   - Bloque custom integrado en la pared del módulo (y colocable en otros muros del hábitat).
   - **Nunca se abre físicamente:** al interactuar (`BlockCustomComponent.onPlayerInteract`), detecta si el jugador está dentro del AABB de la base o fuera en el agua y lo teletransporta 1.8 bloques al lado opuesto (`player.teleport`), reproduciendo un sonido de compuerta hidráulica y un fundido de cámara ultra breve (`0.15 s`). Resultado: interior 100% seco siempre.
3. **Colector Solar Marino (`pelagos:solar_collector`, bloque o mini-estructura `3×2×3` sobre el techo del hábitat):**
   - En lugar de cables complejos, cualquier Colector Solar situado dentro de un radio de 12 bloques del Núcleo de Hábitat alimenta la base automáticamente.
   - Eficiencia por profundidad: **100%** en Zona 1 (`Y >= 42`), **50%** en Zona 2 (`Y = 41..25`, requiere 2 paneles para soportar recarga rápida) y **0%** si está bajo techo sólido sin acceso a la columna de agua superior.
   - **Efecto de energía activa:** cualquier jugador dentro del AABB de una base energizada **recarga O2 al instante**, **anula la presión de Zona 2** y puede recargar el Impulsor Hidrodinámico.
4. **Estación de Fabricación Náutica (`pelagos:fabricator_bench`):**
   - Bloque custom interactivo (1×1) que abre un menú por categorías (`ActionFormData` → *Equipo*, *Base*, *Energía*, *Mejoras* y *Bitácora*). Muestra materiales faltantes con claridad y solo habilita ítems cuyos planos estén desbloqueados, haciendo el crafteo intuitivo en PC, móvil y consola.

---

### 2.5 Fauna original (5 criaturas viables en Blockbench)

Tope estricto de **5 criaturas**, todas con geometría voxelizada compatible con Minecraft vanilla, jerarquía simple de **3 a 7 huesos en Blockbench** e **IA 100% nativa en JSON** (`BP/entities/*.json` + `BP/spawn_rules/*.json`, sin loops pesados en script).

| # | Nombre original (`ID`) | Zona (`Y`) | Rol mecánico | Diseño visual y complejidad Blockbench | Comportamiento JSON nativo |
| :-: | :--- | :---: | :--- | :--- | :--- |
| **1** | **Lumenpez** (`pelagos:lumen_fin`) | Zona 1 (`62..42`) | **Pez útil** (recurso + comida táctica) | Pez rechoncho azul petróleo con bulbo dorsal ámbar brillante (*4 huesos*: cuerpo, cola, 2 aletas). | Nada en cardúmenes de 3–5; huye del jugador (`avoid_mob_type`). Suelta **Saco de Fosfogel** y filete cocinable que recupera hambre + `+10 s` de O2. |
| **2** | **Manta Velero** (`pelagos:sail_ray`) | Zona 1–2 (`58..35`) | **Ambiental llamativa** (identidad y guía visual) | Raya estilizada con franjas bioluminiscentes turquesa (*5 huesos*: torso, 2 alas, cola larga). | Pacífica, planeo lento en grupos de 2–3 sobre arrecifes y bordes de *Deep Ocean*. Aporta escala y belleza inmediata a océanos vanilla. |
| **3** | **Erizo Espora** (`pelagos:spore_urchin`) | Cuevas Zona 1 (`52..38`) | **Amenaza de cueva** (riesgo al minar) | Organismo anclado semiesférico con espinas luminosas que se expanden (*3 huesos*: base, corona, núcleo). | Inmóvil cerca de vetas de Cristal Termal. Al detectar jugador a `< 4.5` bloques, avisa 1.5 s (inflado + sonido) y emite pulso tóxico (daño leve + `-15 s` O2, sin romper bloques). |
| **4** | **Fauces de Sombra** (`pelagos:dusk_maw`) | Zona 2 (`41..25`) y Pecio | **Depredador estrella** (tensión y sigilo) | Escualo abisal alargado con cresta oscura, mandíbula y franjas rojo-ámbar (*7 huesos*: cabeza, mandíbula, 2 segmentos torso, cola, 2 aletas). | Patrulla el lecho de *Deep Oceans* y la Estación Nereida-IV. Emite **gruñido grave audible a 24 bloques** antes de embestir. Se retira `6–8 s` si recibe un corte del Cuchillo de Buceo o si se coloca una Bengala cerca. |
| **5** | **Velo Nocturno** (`pelagos:veil_jelly`) | Zona 2 baja / Borde (`36..20`) | **Ambiente profundo** (frontera visual) | Medusa campana translúcida violeta/cian con 4 tentáculos oscilantes (*5 huesos*, animación sinusoidal simple). | Flota lentamente en columnas verticales junto a cañones y el borde de `Y = 25`. Contacto con tentáculos aplica descarga leve (`2 HP` + lentitud breve), señalizando el umbral del abismo. |

---

### 2.6 Hito / Clímax de la v1.0: Estación Hundida *Nereida-IV*

#### Evaluación técnica: ¿`feature_rules`, Data-Driven Jigsaw o Script API?

| Enfoque | Ventajas | Limitaciones críticas para el Clímax |
| :--- | :--- | :--- |
| **`feature_rules` (`structure_template_feature`)** | 100% nativo, sin experimentales, ideal para objetos pequeños. | Límite práctico de `16×16` por chunk; **sin espaciado mínimo garantizado** (pueden aparecer 2 juntas o ninguna en 3,000 bloques); **no aparece en chunks ya explorados** de mundos existentes/Realms. |
| **Data-Driven Jigsaw (`worldgen/structure_set`)** | Estable sin experimentales en Bedrock 1.21+/1.26+; soporta `spacing`/`separation`, proyección `sea_floor` y `/locate`. | **Solo genera en chunks nuevos** (inservible en océanos ya explorados de Realms viejos) y dificulta garantizar coordenadas exactas para la Brújula de Sonar. |
| **Spawn controlado por Script API *(Recomendado para el Clímax)*** | Funciona en **mundos nuevos y existentes/Realms**, permite estructuras de hasta `32×32`, garantiza separación mínima, evita sobrescribir construcciones del jugador y entrega coordenadas exactas a la **Brújula de Sonar**. | Requiere que el jugador explore hacia un `deep_ocean` (chunk cargado) para materializar la estructura. |

> [!TIP]
> **Estrategia híbrida recomendada para v1.0:**
> - Usar **`feature_rules`** solo para pequeños depósitos superficiales (**Nódulos Marinos** 1×1 y vetas de **Cristal Termal** 1×1 en chunks nuevos, complementados por un generador pasivo ligero si se juega en un océano antiguo ya generado).
> - Usar **Spawn controlado por Script API** para la estructura clímax **Estación Nereida-IV** (`~22×12×22` bloques): cuando el jugador usa la **Brújula de Sonar** o entra en un bioma `deep_ocean` a más de `350` bloques de otro pecio/base con fondo en `Y = 28..36`, el script busca un área de fondo natural (solo agua/arena/grava/piedra), coloca la estación con `world.structureManager.place(...)` y registra el sitio en `world.setDynamicProperty("pelagos:climax_sites_v1", ...)`.

#### Diseño jugable de la *Estación Nereida-IV*
- **Diseño espacial:** Casco inclinado partido en dos secciones conectadas por un corredor inundado con boquetes iluminados por luces de emergencia ámbar parpadeantes. Exterior patrullado por **1–2 Fauces de Sombra**.
- **Reto:** El jugador debe llegar con **Tanque Presurizado Mk.II** (o construir una mini-base de apoyo en el borde del cañón a ~60 bloques), usar **Bengalas** para no desorientarse en la niebla oscura de Zona 2, disuadir a los depredadores y encontrar la **Cámara de Control**.
- **Recompensa:**
  1. Extrae el **Núcleo de Resonancia** de un pedestal interactivo.
  2. Escanea el **Terminal de Planos** → desbloquea el **Impulsor Hidrodinámico**.
  3. Obtiene cofres con botín útil (Titanio Coralino, Células Energéticas, Cobre, Cristal Termal).
- **Gancho narrativo para Etapa 2:** Al regresar a la base y leer la **Caja Negra de la Nereida-IV** en la Estación de Fabricación, recibe el mensaje final de la v1.0:
  > *"Registro #04 — Sonda detectó una caverna térmica masiva bajo los acuíferos (Y < 25). La presión superó el límite del casco Mk.II. Transmisión interrumpida. Siguiente objetivo: Planos de Refuerzo Abisal Mk.III y Cápsula Batiscafo [Próxima expansión: Etapa 2]."*

---

## 3. Arquitectura Modular y Plan de Escalado (Etapas 2 y 3)

### 3.1 Principios *Data-Driven* y compatibilidad con mundos existentes

La regla de oro para poder añadir **Etapa 2** (`Y = 24..-20`, acuíferos profundos, Bioreactor, Cápsula Batiscafo) y **Etapa 3** (`Y < -20`, fosa abisal, fauna Apex/Leviatán, Generador Geotermal) sin reescribir la v1.0 ni romper partidas guardadas es **separar completamente los datos declarativos del motor de reglas** y **versionar toda persistencia**.

```mermaid
flowchart TD
    MAIN["src/main.ts\nBootstrap + StartupEvent Custom Components + Schema Migrations"] --> DATA
    MAIN --> SYS

    subgraph DATA["Capa Data-Driven (src/config/)"]
        Z["zones.ts\nRangos Y, presion, fogId, multiplicador O2"]
        G["gear.ts\nTanques, aletas, propulsores, tiers de proteccion"]
        M["modules.ts\nCatalogo .mcstructure, costos, AABB, energia"]
        R["recipes.ts y blueprints.ts\nRecetas del Fabricador y arbol de desbloqueo"]
        W["worldSites.ts\nReglas de spawn de Climax y futuras estructuras"]
    end

    subgraph SYS["Motores Genericos (src/systems/)"]
        OX["OxygenSystem\nCalcula O2, HUD y estado de inmersion"]
        PR["PressureSystem\nEvalua capa Y vs. IPressureShieldProvider"]
        FG["AtmosphereSystem\nControla player.fogSettings y audio por zona"]
        BS["BaseSystem\nRegistro AABB, energia, escotillas y .mcstructure"]
        FB["FabricatorSystem\nUI ActionFormData generada desde recipes.ts"]
        ST["SiteDirectorSystem\nSpawn controlado de Nereida-IV y Sonar"]
    end

    DATA --> SYS
    SYS --> PERSIST["Persistencia Versionada (DynamicProperties)\npelagos:schema_version | pelagos:bases_v1 | pelagos:blueprints"]
```

### 3.2 Contratos clave que permiten escalar sin reescribir

1. **Interfaz `IPressureShieldProvider`:** `PressureSystem` no pregunta *"¿tiene el Tanque Mk.II?"*; consulta una lista de proveedores registrados (`GearShieldProvider`, `BaseShieldProvider` en v1.0; en Etapa 2 se añade `VehicleShieldProvider` para un batiscafo en 1 archivo sin tocar `PressureSystem`).
2. **Zonas extensibles por datos (`src/config/zones.ts`):** En v1.0, `Y <= 24` apunta a una sola zona crítica (`lethal_hadal_wall`). En Etapa 2 basta con dividir ese rango en `zone_3_aquifers (Y = 24..-20, pressureTier: 2)` y desplazar `lethal_hadal_wall` a `Y <= -21`, sin cambiar una sola línea de lógica de presión ni niebla!
3. **Módulos y fuentes de energía desacoplados (`src/config/modules.ts`):** Cada estructura almacena `{ id, origin, bounds, rotation, powerCapacity, powerDemand, tier }`. Agregar en Etapa 2 una *Sala de Escáner*, un *Bioreactor* o un *Muelle Submarino* equivale únicamente a sumar un objeto de datos + su `.mcstructure`.
4. **Identificadores inmutables + Migrador de esquema (`src/core/migrations.ts`):**
   - Nunca cambiar un `itemId`, `blockId` o `structureId` tras lanzar la v1.0.
   - Al arrancar (`worldLoad`), leer `world.getDynamicProperty("pelagos:schema_version")` (inicia en `1`) y ejecutar migraciones incrementales (`v1 → v2 → v3`) sobre bases o planos guardados si se añaden campos nuevos.
5. **Presupuesto de ticks escalonado (`src/core/scheduler.ts`):**
   - `4 ticks`: solo jugadores usando activamente el **Impulsor Hidrodinámico** o el **Foco de Mano**.
   - `10 ticks` (0.5 s): actualización de O2, HUD `actionbar` y aletas.
   - `20 ticks` (1.0 s): evaluación de presión, cambio de zona y actualización de `player.fogSettings` (solo llama `push`/`remove` cuando la zona *cambia*, nunca cada segundo).
   - `100 ticks` (5.0 s): evaluación pasiva de energía solar de bases y candidatos de `deep_ocean` para sitios clímax.

---

## 4. Límites Estrictos, Roadmap y Mitigación de Riesgos

### 4.1 Qué queda EXPLÍCITAMENTE fuera de la v1.0 (*Scope Guardrails*)

> [!WARNING]
> Romper cualquiera de estos límites multiplicará por 3× el tiempo de producción y pondrá en riesgo el lanzamiento de la Etapa 1 para un equipo de 2 personas.

- **NO** habrá Leviatanes, jefes gigantes ni criaturas multi-entidad.
- **NO** habrá submarinos pilotables ni vehículos con interior navegable (el *Impulsor Hidrodinámico* cubre la fantasía de velocidad en v1.0).
- **NO** habrá físicas de inundación, agujeros en el casco ni bombeo de agua bloque a bloque.
- **NO** habrá mapa custom obligatorio ni herramienta externa de terreno (debe funcionar sobre cualquier semilla o Realm vanilla).
- **NO** se sobrescribirá `player.json`, `client.player.json` ni tablas de loot vanilla destructivas.
- **NO** se usarán *Experimental Toggles* (*Beta APIs*, etc.).
- **NO** habrá sistema propio de sed/hambre ni biomas oceánicos completamente nuevos.
- **NO** habrá cables físicos de energía (la red energética funciona por radio al Núcleo de Hábitat).
- **Topes duros de contenido v1.0:** máximo **5 criaturas**, **4 recursos recolectables nuevos**, **1 estructura clímax** y **1 módulo base principal** (+ escotilla, panel solar y fabricador).

---

### 4.2 Roadmap de ejecución (Equipo de 2 personas — 7 a 8 semanas)

| Hito | Duración | Programador (Código / TS / IA) | Socio (Creativo / Arte / QA) | Criterio de salida (*Done*) |
| :--- | :---: | :--- | :--- | :--- |
| **Hito 1: Prototipo Mecánico** | Semanas 1–2 | Implementar `OxygenSystem`, `PressureSystem`, `AtmosphereSystem` (`fogSettings`), HUD, Tanques Mk.I/II, Aletas, Impulsor (`applyKnockback`) y Base placeholder con Escotilla por teletransporte. | Probar sensaciones de buceo, calibrar tiempos de O2 (45s / 90s / 150s), niebla y velocidad de nado en océanos vanilla reales. | El ciclo sumergirse → gestionar O2 → entrar a base seca → sentir presión en Zona 2 y muro en `Y < 25` ya es divertido con bloques placeholder. |
| **Hito 2: Progresión, Bases y Clímax** | Semanas 3–4 | Implementar `FabricatorSystem` (`ActionFormData`), `blueprints`, `SiteDirectorSystem` (spawn controlado en `deep_ocean` + Brújula de Sonar), Bengalas, Foco seguro y `feature_rules` de nódulos. | Construir en Creativo y exportar `.mcstructure` de: Módulo Hábitat, Pasillo opcional, Colector Solar y la **Estación Nereida-IV** completa (con narrativa ambiental). | Se puede jugar de minuto 1 a minuto 180 en survival puro hasta fabricar el Impulsor Hidrodinámico y leer la Caja Negra. |
| **Hito 3: Fauna, Modelos y Audio** | Semanas 5–6 | Crear `BP/entities/*.json`, `spawn_rules/*.json`, tablas de loot, `attachables` y disparadores de sonido (crujidos de presión, alarma, escotilla, sonar, latidos). | Modelar, texturizar y animar en **Blockbench** las 5 criaturas (3–7 huesos c/u), íconos 16×16 y modelos 3D de tanques, aletas, cuchillo e impulsor. | Cero placeholders; la Zona 1 se siente viva y la Zona 2 genera tensión real al oír al *Fauces de Sombra* en la niebla. |
| **Hito 4: Optimización, QA y Lanzamiento** | Semanas 7–8 | Optimizar presupuesto de ticks, pruebas de migración y limpieza de `light_block`, validar Content Log con **0 errores**, preparar `.mcaddon` final. | Pruebas de juego completas en **móvil gama media**, PC y Realm multijugador (2–4 jugadores), en mundo nuevo y mundo antiguo; capturas, ficha MCPEDL/CurseForge y tráiler corto (60 s). | Lanzamiento público v1.0 en MCPEDL y CurseForge con feedback instrumentado para decidir Etapa 2. |

---

### 4.3 Principales riesgos técnicos en Bedrock y cómo mitigarlos

| Riesgo técnico | Impacto | Mitigación concreta desde el diseño |
| :--- | :---: | :--- |
| **Caídas de FPS / TPS en móviles y Realms** | Alto | Escalonar ticks (`4 / 10 / 20 / 100`), cachear equipo y bases en memoria (nunca parsear JSON de `DynamicProperties` por tick), delegar toda IA de criaturas al motor JSON nativo y limitar el Foco de mano a 1 bloque cada 5 ticks. |
| **Bugs de agua y bloques *waterlogged* en bases** | Alto | Colocar `.mcstructure` siempre con `waterlogged: false`; usar **Escotilla por teletransporte** en vez de puertas abiertas al mar; validar que el área destino solo contenga agua/aire antes de colocar módulos. |
| **Falsos positivos de presión al minar en cuevas vanilla** | Alto | Solo activar presión si `isInWater && headBlock === "minecraft:water"` + exclusión de bases presurizadas + tiempo de gracia de `2 s` al cruzar agua corriente subterránea. |
| **Bloques de luz fantasma (`light_block`) huérfanos** | Medio | El gestor del Foco solo reemplaza bloques de `minecraft:water` fuente (`liquid_depth === 0`), guarda la coordenada en memoria/propiedad temporal y limpia al moverse, soltar el ítem, morir o salir (`playerLeave`). Las **Bengalas colocables** actúan como sistema de luz principal libre de riesgo. |
| **Desincronización entre burbujas vanilla y O2 del tanque** | Medio | Renovar `water_breathing` (duración 2 s, `showParticles: false`) mientras `o2 > 15 s`; si un jugador bebe una poción de *Water Breathing* vanilla, pausar el drenaje del tanque en lugar de anular la mecánica vanilla (sinergia positiva). |
| **Bloqueo al querer escalar al Marketplace** | Alto | Cumplir desde v1.0 las reglas de Marketplace: IP 100% original, namespace único `pelagos:`, **cero overrides de `player.json`**, **cero Experimental Toggles** y Content Log limpio. |
