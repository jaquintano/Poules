# Poules — competiciones internas de esgrima (espada)

Aplicación web instalable (PWA) para llevar una competición amistosa de club de
principio a fin: alta de tiradores, poules, clasificación, cuadro de eliminación
directa y ranking final.

No necesita servidor ni internet: todo se calcula y se guarda **dentro del propio
móvil o tablet**.

---

## Cómo probarla en el ordenador

En la carpeta del proyecto, abre una terminal y arranca un servidor local:

```bash
python -m http.server 8123
```

Luego abre `http://localhost:8123` en el navegador.

> **Por qué hace falta el servidor y no vale con hacer doble clic en `index.html`:**
> los navegadores no dejan que una página abierta "a pelo" desde el disco use la
> base de datos interna (IndexedDB). La app tiene un plan B y seguiría
> funcionando, pero con menos garantías. Con el servidor local se comporta
> exactamente igual que una vez publicada.

## Cómo instalarla en el móvil o la tablet

Una vez publicada en una dirección web (por ejemplo, GitHub Pages):

- **Android / Chrome:** abre la dirección y usa "Añadir a pantalla de inicio".
- **iPhone / iPad:** ábrela **en Safari** (no en Chrome) y usa Compartir →
  "Añadir a pantalla de inicio".

Queda como un icono más, sin barra del navegador.

---

## Qué hace ya (Fase 1)

- **Tiradores del club**: alta, edición y borrado. Se guardan entre
  competiciones.
- **Crear competición**: nombre, fecha, participantes, tocados y minutos por
  asalto, si se elimina a alguien tras poules y con qué porcentaje, y tocados de
  la eliminación directa (15 → 3 periodos, 10 → 2 periodos).
- **Poules**: la app propone el número de poules (busca que todas tengan entre
  5 y 7 tiradores, idealmente 6-7) y reparte en serpentina. Se pueden mover
  tiradores de poule o rehacer el sorteo mientras no haya ningún resultado.
  El orden de los asaltos dentro de cada poule sigue la tabla habitual de la
  FIE para poules de 4 a 7.
- **Resultados de poule**: lista de asaltos y tabla cruzada; se toca y se mete
  el resultado final del asalto. No hay marcador en vivo ni cronómetro. **No se
  admiten empates**: tiene que haber un ganador en cada asalto.
- **Clasificación**: V/M → indicador (TD-TR) → tocados dados, con una columna
  **Clasificado / Eliminado** (previsión mientras las poules siguen abiertas,
  definitiva en cuanto se genera el cuadro). Si dos tiradores empatan en los
  tres criterios, la app los marca en amarillo y avisa para que lo resuelvas tú
  (sorteo o asalto de desempate).
- **Cuadro de eliminación directa**: tamaño = siguiente potencia de dos, exentos
  para los mejor clasificados y siembra estándar (el 1º y el 2º solo se cruzan
  en la final). El ganador avanza solo al guardar el resultado. Se ve de dos
  formas a la vez:
  - la **ronda en juego**, que la app muestra sola y va cambiando según se
    completa cada ronda, con flechas ‹ › para adelantar o retroceder a mano y
    un botón para volver a la ronda en curso;
  - el **cuadro completo en forma de árbol**, con la ronda que estás viendo
    resaltada. En el primer cuadro, cada tirador lleva al lado su puesto en la
    clasificación tras las poules.
- **Ranking final**: campeón, finalista, los **dos semifinalistas empatados en
  3ª posición** (no hay combate por el tercer puesto) y el resto por rondas;
  los eliminados tras poules van detrás en el orden de la clasificación.

Corregir un resultado ya guardado recalcula todo lo que venga después.

## Qué hace ya (Fase 2)

- **Puntos por posición**: tabla configurable por competición. De salida,
  1º 20 · 2º 16 · 3º 12 · 5º-8º 8 · 9º-16º 4 · resto 1. Se pueden cambiar los
  puntos de cada tramo, hasta qué puesto llega cada uno, y añadir o quitar
  tramos.
- **Ranking histórico del club**: suma de todas las competiciones terminadas,
  con puntos, competiciones jugadas, mejor puesto y victorias. Cada competición
  se puede dejar fuera del cómputo con un interruptor en su pestaña «Final».
- **Reparto de poules por ranking**: en cuanto hay histórico, la serpentina usa
  los puntos del club en lugar del azar (los empatados a puntos se barajan).
- **Incorporaciones tardías**: se puede añadir a alguien a una poule ya
  empezada. Los asaltos ya jugados no se tocan; solo se le crean los suyos.
- **Retiradas**: los asaltos pendientes del que se retira quedan como no
  disputados y dejan de contar; los ya jugados se conservan (configurable). Si
  la retirada ocurre con el cuadro en marcha, sus rivales pasan de ronda sin
  combatir. Mientras no haya cuadro, una retirada se puede deshacer.
- **Copia de seguridad**: todo (tiradores y competiciones) en un fichero, y
  restauración desde ese fichero. Al restaurar no se borra nada: se añade lo
  que falte y se actualiza lo más reciente. Se puede guardar en Google Drive
  desde el propio móvil (ver abajo).

### Cómo se calcula el ranking del club

No se guarda como un número que se va sumando. Se vuelve a calcular cada vez a
partir de las competiciones terminadas. Por eso, corregir un resultado antiguo,
retirar a un tirador o dejar una competición fuera del cómputo actualiza el
ranking solo, sin tener que recalcular nada a mano.

## Qué falta todavía

**Fase 3** — documento resumen para imprimir/compartir, dictado de nombres por
voz, y evitar el bloqueo de pantalla (Wake Lock).

---

## Cómo está montado

Sin frameworks, sin compilar nada: son ficheros que el navegador entiende
directamente. Para publicar una versión nueva basta con subirlos tal cual.

| Fichero | Qué hace |
|---|---|
| `index.html` | El armazón de la página |
| `css/app.css` | Los estilos (se adapta a modo claro y oscuro) |
| `js/poules.js` | **Cálculo** de poules: reparto, orden de asaltos, clasificación |
| `js/bracket.js` | **Cálculo** del cuadro de directas y del ranking final |
| `js/ranking.js` | **Cálculo** de los puntos y del ranking histórico del club |
| `js/db.js` | Guardado de datos en el dispositivo (IndexedDB) |
| `js/app.js` | Las pantallas y los botones |
| `sw.js` | Hace que funcione sin conexión y sea instalable |
| `manifest.webmanifest` | Nombre e icono de la app instalada |

`poules.js`, `bracket.js` y `ranking.js` son **solo cálculo**: no tocan la
pantalla ni los datos guardados, así que se pueden comprobar por separado sin
arrancar la app.

### Comprobar que las reglas siguen bien

Hay una batería de comprobaciones del motor. Después de cualquier cambio,
lánzala de una de estas dos formas:

- Abre `tests/index.html` en el navegador (con el servidor local en marcha:
  `http://localhost:8123/tests/`). Sale una lista: verde es que va bien.
- O desde la terminal, en la carpeta del proyecto:

```bash
node tests/run.js
```

No toca ningún dato ni ninguna competición guardada.

### Al publicar cambios

Sube el número de `CACHE_VERSION` en `sw.js` para que los dispositivos que ya
tengan la app instalada se traigan la versión nueva.

---

## Número de versión

Abajo del todo en la pantalla principal pone **Versión N**. Sube de uno en uno
con cada cambio que se publica, y sirve para saber qué versión tienes delante
en el móvil: con la caché del navegador no siempre es la última.

Si el número que ves es menor que el último publicado, cierra la aplicación
del todo y vuelve a abrirla.

Al tocar la versión hay que cambiar **dos sitios a la vez**:

- `APP_VERSION` y `APP_VERSION_DATE`, arriba de `js/app.js`
- `CACHE_VERSION` en `sw.js`, al mismo número (`'poules-v8'`)

Si no se suben las dos, el móvil sigue sirviendo los ficheros viejos.

## Estilo de la tabla cruzada

La tabla cruzada de cada poule imita las hojas de resultados de Engarde, que
es lo que se ve en las competiciones oficiales: cada resultado es un cuadro
redondeado, verde menta cuando es victoria y gris cuando es derrota, con la
casilla de una tiradora consigo misma en oscuro.

La notación es la suya: `V` es victoria llegando al tope de tocados, `V3` es
victoria marcando 3 (se acabó el tiempo), y un número suelto son los tocados
que marcó quien perdió. El V/M va con tres decimales y coma, como allí.

El verde es el mismo en modo claro y oscuro, porque es la seña de identidad de
la hoja; los grises sí se adaptan al tema del móvil.

## Avisos sobre los datos

Los datos viven **solo en el dispositivo donde se usa la app**. Consecuencias:

- Dos tablets llevando dos competiciones a la vez son dos instancias
  independientes: no se ven entre sí ni se sincronizan.
- Si se borran los datos del navegador o se cambia de dispositivo, se pierde el
  histórico. Para eso está la copia de seguridad, en la pantalla «Ranking del
  club»: conviene guardarla de vez en cuando.

### Guardar la copia en Google Drive

En el móvil, el botón **«Guardar copia en Drive o compartir»** abre el menú de
compartir del propio Android. Desde ahí se elige *Guardar en Drive* y el fichero
va al Drive de quien esté usando el teléfono, con su cuenta.

La aplicación **no tiene cuenta de Google ni permiso de acceso a Drive**: se
limita a entregarle el fichero al móvil y es el móvil quien lo coloca. Por eso
no hay nada que configurar, ni registro, ni contraseñas, y cada persona guarda
en su propio Drive.

Para restaurar, «Restaurar desde una copia» abre el selector de ficheros de
Android, donde **Google Drive aparece como origen** junto al almacenamiento del
teléfono.

Un detalle técnico, por si extraña: la copia se comparte con extensión `.txt`
aunque por dentro sea JSON. Chrome solo permite compartir ficheros de una lista
cerrada de tipos y `.json` no está en ella; `.txt` sí. Al restaurar, la
extensión da igual: se comprueba el contenido. El botón «Descargar al
dispositivo» sigue dando un `.json` normal.

Donde no hay menú de compartir (ordenador, navegadores que no lo soportan) la
app enseña solo el botón de descarga, sin romperse.

## Sobre las reglas

Los criterios de clasificación y el sistema de exentos y siembra siguen la
convención de la esgrima de competición (FIE / RFEE / FME), pero aplicados de
forma simplificada y con parámetros libres: esto es una competición interna y
amistosa, no una prueba oficial.

En las poules **no se admiten empates**: si al acabar el tiempo el marcador
está igualado, hay que resolverlo en la pista (por ejemplo con un tocado de
desempate, como el minuto con prioridad de la competición oficial) y meter en
la app el resultado ya desempatado.

## Colocación y colores del cuadro de directas

El cuadro imita los tablones oficiales. La cabeza de serie **1 va arriba del
todo y la 2 abajo del todo**; las demás se reparten de forma que los mejores
no se crucen hasta el final.

El orden se construye doblando el cuadro: cada hueco se parte en dos y se le
añade su pareja (la que suma el tamaño del cuadro más uno), **alternando**
cuál de las dos queda arriba. Esa alternancia es lo que manda la 2 al fondo;
sin ella se quedaría en mitad del tablón.

```
 2  ->  1, 2
 4  ->  1, 4, 3, 2
 8  ->  1, 8, 5, 4, 3, 6, 7, 2
16  ->  1, 16, 9, 8, 5, 12, 13, 4, 3, 14, 11, 6, 7, 10, 15, 2
```

Los emparejamientos son los de siempre (la 1 contra la última, etc.); lo que
cambia es a qué altura se dibuja cada combate.

El cuadro se divide en cuatro cuartos, con un color cada uno de arriba abajo:
**azul, amarillo, verde y rojo**. Sirve para seguir de un vistazo por dónde va
cada tirador. Desde semifinales los cuartos se juntan y las tarjetas vuelven al
color neutro. En cuadros de menos de 8 no se colorea nada.

Las secuencias de 16 y de 64 están copiadas en `tests/engine.js` tal como las
publica la federación, así que si alguien toca la siembra las pruebas avisan.

### Cuadros guardados de antes

El cuadro se guarda ya montado, así que una competición creada antes de
corregir la colocación se quedaría con la antigua para siempre. Al arrancar,
la app recoloca sola los cuadros **que todavía no han empezado**.

Los que ya tienen combates jugados **no se tocan**: los resultados van atados
a su casilla y recolocar a media competición los mezclaría. Si quieres pasar
uno en marcha a la colocación nueva, usa el botón *Rehacer el cuadro con la
clasificación actual*, teniendo en cuenta que se pierden los resultados de
directas ya metidos.

## Repartir las poules

Se admiten poules de **4 a 9 tiradores**. Un club pequeño a veces prefiere una
poule larga (menos jornadas, más asaltos por cabeza) y otras veces varias
cortas, según el tiempo que haya, así que la app ofrece **todas** las formas
posibles dentro de ese margen.

El orden no es arbitrario: delante van las combinaciones que **más aprovechan
las poules de 6 o 7**, que es el tamaño preferido. A igualdad, las que dejan
las poules más cerca de ese tamaño. La primera de la lista es la recomendada.

Cada opción indica cuántos asaltos salen, que es lo que marca lo que dura la
jornada.

```
 8 -> 1 de [8] *      2 de [4,4]
12 -> 2 de [6,6] *    3 de [4,4,4]
15 -> 2 de [8,7] *    3 de [5,5,5]        (el 7 cuenta: [8,7] aprovecha más)
16 -> 3 de [6,5,5] *  2 de [8,8]          4 de [4,4,4,4]
20 -> 3 de [7,7,6] *  4 de [5,5,5,5]      5 de [4,4,4,4,4]
24 -> 4 de [6,6,6,6] * 3 de [8,8,8]       5 de [5,5,5,5,4]  6 de [4,4,4,4,4,4]
```

Si el reparto elegido no deja ninguna poule de 6 o 7, la pantalla lo avisa y
dice cuántos asaltos tira cada uno, pero deja seguir.


## Bajas de tiradores y borrado de competiciones

En **Tiradores del club**, cada tirador se puede quitar de la lista:

- Quien **no ha competido nunca** se borra del todo.
- Quien **ya ha competido** se da de baja: desaparece de la lista, del ranking
  y de los participantes elegibles, pero su nombre se conserva en las
  competiciones ya jugadas, para que el histórico siga leyéndose. Aparece en
  un apartado *Dados de baja* desde el que se le puede volver a dar de alta.

Una competición se borra desde su propia pantalla, en el menú **⋮** de la
esquina. Pide confirmación y avisa de lo que se pierde.

## Quién pasa a la directa

Por defecto pasan todos. Si se quiere cortar, se elige *Eliminar un
porcentaje* y se indica cuánto; la pantalla dice al momento cuántos pasarían
y de qué tamaño saldría el cuadro.

Esta opción está en **dos sitios**: al crear la competición y, una vez
creada, en la pestaña **Clasificación**, mientras no se haya generado el
cuadro. Antes solo estaba al crearla, así que si no se marcaba entonces ya no
había forma de activarla.

Como los empates comparten puesto (1, 2, 2, 4...), el corte puede caer dentro
de un empate y quedar más gente en puesto de pasar que plazas hay. Cuando
pasa, la pantalla lo avisa con los dos números y recuerda deshacer el empate
antes de cerrar las poules.

## Botón «atrás» de Android

El atrás **nunca cierra la aplicación**: en mitad de una competición, salir
sin querer es lo peor que puede pasar. Para cerrarla se usa el botón de
inicio de Android, como con cualquier otra app.

Cada toque de atrás cierra, por este orden:

1. El menú de la esquina, si está abierto.
2. El marcador, si está abierto.
3. Si no estás en el inicio, vuelve al inicio.
4. Ya en el inicio no hace nada; solo recuerda cómo cerrar.

### Cómo está hecho, y por qué así

Se hace por dos caminos a la vez:

1. **Navigation API** (`navigation.addEventListener('navigate', ...)`), que
   es el camino bueno: permite **cancelar** el atrás de verdad, con
   `preventDefault()` sobre los eventos de tipo `traverse`. Está en Chrome
   desde la versión 102, así que cubre Android.

2. Si no estuviera, queda el truco clásico de dejar entradas de historial de
   sobra que el atrás va consumiendo.

El truco clásico por sí solo **no basta**, y conviene saber por qué: Chrome
considera «saltables» las entradas de historial creadas sin que el usuario
haya tocado nada, y el atrás pasa por encima de ellas. Por eso una trampa
puesta al arrancar no sirve, y el atrás se escapaba justo después de abrir la
aplicación. Cancelar la navegación evita ese problema de raíz, porque no hay
carrera: la navegación simplemente no ocurre.

## La caché es compartida con las demás apps del dominio

Esto es lo menos intuitivo de todo el proyecto, y conviene no olvidarlo.

El almacén de caché **lo comparten todas las aplicaciones de un mismo
dominio**, no hay uno por aplicación. En `jaquintano.github.io` conviven
Poules, Pesas, ReaccionEnCadena, Teseo y alguna más, y todas ven exactamente
el mismo almacén.

La consecuencia: el típico «al activarme, borro todas las cachés que no sean
mi versión» **deja a las aplicaciones vecinas sin su copia para funcionar sin
conexión**. Es un fallo invisible desde dentro, porque la aplicación propia
sigue funcionando perfectamente mientras rompe las de al lado. Poules lo tuvo
hasta la versión 20.

Por eso aquí:

- Las cachés llevan el prefijo `poules-` (`PREFIJO` en `sw.js`).
- Al activarse solo se borra lo que lleva ese prefijo.
- Sin conexión se busca **solo dentro de nuestra caja**. Un `caches.match()`
  suelto rebusca en las de todo el dominio y puede devolver el fichero de
  otra aplicación.

`tests/sw.js` carga el `sw.js` de verdad en un entorno de mentira y comprueba
las dos cosas, para que el fallo no vuelva sin que nadie se entere.

### Si alguna vez añades otra app a este dominio

Que use su propio prefijo y que borre solo lo suyo. Dos de las que había no
lo hacían.
