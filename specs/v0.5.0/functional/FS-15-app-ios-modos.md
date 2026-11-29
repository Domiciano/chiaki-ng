# FS-15 · App de iPhone y iPad: modo Nodo o modo Directo

| ID | Versión | Estado | TS relacionadas |
|---|---|---|---|
| FS-15 | v0.5.0 | Borrador | [TS-17](../technical/TS-17-cliente-ios-directo.md), [TS-16](../technical/TS-16-cascara-ios.md) |

## Objetivo

Una sola app de iPhone y iPad con la que el jugador elige cómo llegar al PS5:

- **Nodo:** a través del PC de casa (el puente). Es la app web dentro de la app nativa ([FS-14](FS-14-app-ios.md)), con la vibración, los gatillos y la luz del DualSense. Sirve fuera de casa con solo Tailscale y lleva el control de datos y las prioridades de latencia.
- **Directo:** el iPhone habla con el PS5 él solo, como chiaki o como PS Remote Play, sin el PC. Usa `chiaki-lib` compilada para iOS.

## Actores

- El jugador, con un iPhone o un iPad y un DualSense.
- El PS5.
- El PC de casa, que corre el nodo y AltServer. En modo Directo solo hace falta para renovar la firma de la app y, fuera de casa, como ruta de Tailscale al PS5.

## Historias de usuario

- Como jugador, quiero elegir para cada consola si me conecto por el PC de casa o directo al PS5.
- Como jugador, quiero jugar en la Wi-Fi de casa aunque el PC esté apagado.
- Como jugador, quiero que la app elija sola el mejor camino si no tengo preferencia.
- Como jugador, no quiero volver a registrar el PS5 con un PIN si el nodo ya lo tiene registrado.

## Flujo principal

1. Al abrir la app, la pantalla **Consolas** junta dos fuentes:
   - las consolas del nodo, si el nodo responde;
   - las consolas registradas en el propio iPhone, para el modo Directo.

   Si la misma consola está en las dos, sale una sola vez.
2. Cada consola tiene un selector **Conexión**: *Automático* (por defecto), *Nodo* o *Directo*. Se recuerda por consola.
3. **Automático:**
   - Directo si el iPhone encuentra el PS5 en la red (descubrimiento por la red local o por la IP guardada), porque se ahorra un salto.
   - Si no, Nodo.
   - La tarjeta dice qué camino usará: "Directo (misma red)" o "Por el PC de casa".
4. **Directo, primera vez:** la app ofrece dos opciones.
   - **"Importar del nodo":** copia los datos de registro que el nodo ya tiene, sin PIN.
   - **"Registrar con PIN":** el flujo de registro de chiaki, con la cuenta de PSN y el PIN que muestra el PS5.
5. **Jugar en Directo:**
   - La pantalla de stream es nativa, con la misma barra que la web (PS, Estadísticas, Desconectar, Suspender PS5, modo de entrada y tuerca plegable).
   - Están los mismos modos de entrada: Mando, Teclado y Táctil (FS-05 R5).
   - El DualSense vibra, y los gatillos y la luz funcionan.
6. **Jugar por el Nodo:** igual que en FS-14 (la app web dentro de la app).

## Flujos alternos

- **A1:** Directo fuera de casa.
  - Funciona si el PC de casa anuncia la red de casa por Tailscale (*subnet router*, TS-17 §5) y Tailscale está activo en el iPhone.
  - Si no, la app lo dice ("El PS5 no se alcanza directo fuera de casa: usa Nodo") y, en Automático, pasa a Nodo.
- **A2:** Directo con el PS5 en reposo.
  - La app manda la señal de encendido, igual que el botón "Despertar y conectar" de la web.
- **A3:** el nodo no responde.
  - Las consolas del nodo salen grises con "PC de casa sin conexión".
  - Las consolas registradas en el iPhone siguen disponibles en Directo.
- **A4:** "Remote Play already in use".
  - La app lo dice igual que la web: otra app o el nodo tienen la sesión.
- **A5:** el registro con PIN falla.
  - Mismos mensajes que la web ([FS-03](../../v0.1.0/functional/FS-03-registro-consola.md)).

## Reglas

- **R1:** el modo Directo se comporta como chiaki:
  - mismos ajustes de stream (resolución, FPS, bitrate, códec);
  - mismo audio y video: sin sincronizar, con la cola de audio de chiaki;
  - mismas teclas y combos.
- **R2:** los ajustes de stream son por consola y por modo. Los del modo Nodo viven en el nodo; los del modo Directo, en el iPhone.
- **R3:** la prioridad de latencia ([TS-13](../../v0.1.0/technical/TS-13-latencia-minima.md)) existe en los dos modos. En Directo cambia el tamaño de la cola de audio (20 / 40 / 80 ms) y el tiempo de espera del video (0 o un frame).
- **R4:** el control de datos (consumo por sesión, Wi-Fi o datos) también cuenta las sesiones directas. Quedan guardadas en el iPhone y, si el nodo responde, se suben a su historial.
- **R5:** "Importar del nodo" solo funciona por Tailscale o la red de casa, y pide confirmación en el iPhone. Las credenciales quedan en el Llavero de iOS.
- **R6:** el modo Directo no necesita el PC encendido, salvo para A1 y para renovar la firma de la app (FS-14).
- **R7:** el modo Directo por internet sin Tailscale (PSN, como PS Remote Play) queda para cuando exista [v0.2.0](../../v0.2.0/devprogress.md). Hasta entonces, fuera de casa se usa Nodo o Directo por Tailscale.

## Criterios de aceptación

- **CA-15.1** Dado el iPhone en la Wi-Fi de casa con el PC apagado, cuando el jugador conecta en Directo, entonces juega con imagen, sonido, mando y vibración.
- **CA-15.2** Dada una consola registrada en el nodo, cuando el jugador pulsa "Importar del nodo", entonces puede jugar en Directo sin escribir un PIN.
- **CA-15.3** Dada una consola en Automático, en casa la app usa Directo, y con datos móviles sin ruta al PS5 usa Nodo. La tarjeta dice cuál usa en cada caso.
- **CA-15.4** Dado el modo Directo con pérdidas de red, entonces el sonido nunca va más de 3× la cola detrás de la imagen (regla de chiaki).
- **CA-15.5** Dado el modo Directo en la Wi-Fi de casa, entonces la latencia tecla → imagen es menor o igual que la del modo Nodo en el mismo iPhone, medida con cámara como CA-04.13.
- **CA-15.6** Dado el PC con *subnet router* y el iPhone con datos móviles y Tailscale, entonces el modo Directo conecta con el PS5.
- **CA-15.7** Dada una sesión directa, entonces aparece en el consumo de datos de la consola, con su red.

## Fuera de alcance

- PSN (hole punching) en modo Directo: se suma cuando exista v0.2.0.
- PS4: `chiaki-lib` lo soporta, pero queda fuera como en el resto del proyecto.
- App Store y TestFlight (ver FS-14).
