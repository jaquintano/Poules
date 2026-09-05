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

## Qué falta todavía

**Fase 2** — puntos por posición y ranking histórico acumulado del club,
incorporaciones y bajas de tiradores con la competición ya empezada, copia de
seguridad exportable.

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
| `js/db.js` | Guardado de datos en el dispositivo (IndexedDB) |
| `js/app.js` | Las pantallas y los botones |
| `sw.js` | Hace que funcione sin conexión y sea instalable |
| `manifest.webmanifest` | Nombre e icono de la app instalada |

`poules.js` y `bracket.js` son **solo cálculo**: no tocan la pantalla ni los
datos guardados, así que se pueden comprobar por separado sin arrancar la app.

### Al publicar cambios

Sube el número de `CACHE_VERSION` en `sw.js` para que los dispositivos que ya
tengan la app instalada se traigan la versión nueva.

---

## Avisos sobre los datos

Los datos viven **solo en el dispositivo donde se usa la app**. Consecuencias:

- Dos tablets llevando dos competiciones a la vez son dos instancias
  independientes: no se ven entre sí ni se sincronizan.
- Si se borran los datos del navegador o se cambia de dispositivo, se pierde el
  histórico. La copia de seguridad exportable llegará en la Fase 2.

## Sobre las reglas

Los criterios de clasificación y el sistema de exentos y siembra siguen la
convención de la esgrima de competición (FIE / RFEE / FME), pero aplicados de
forma simplificada y con parámetros libres: esto es una competición interna y
amistosa, no una prueba oficial.

En las poules **no se admiten empates**: si al acabar el tiempo el marcador
está igualado, hay que resolverlo en la pista (por ejemplo con un tocado de
desempate, como el minuto con prioridad de la competición oficial) y meter en
la app el resultado ya desempatado.
