# FS-15 · App de iPhone y iPad: modos LAN, Tailscale e Internet

| ID | Versión | Estado | TS relacionadas |
|---|---|---|---|
| FS-15 | v0.5.0 | Borrador | [TS-17](../technical/TS-17-cliente-ios-directo.md), [TS-16](../technical/TS-16-cascara-ios.md), [TS-19](../../v0.2.0/technical/TS-19-modos-de-conexion.md) |

## Objetivo

Una sola app de iPhone y iPad con los tres modos de conexión de [FS-17](../../v0.2.0/functional/FS-17-modos-de-conexion.md), elegibles por consola:

- **LAN:** el iPhone habla con el PS5 él solo en la red de casa, sin el PC, como chiaki o PS Remote Play. Usa `chiaki-lib` compilada para iOS.
- **Tailscale:** pasa por el nodo (el PC de casa). Es la app web dentro de la app nativa ([FS-14](FS-14-app-ios.md)), con la vibración, los gatillos y la luz del DualSense.
- **Internet:** como PS Remote Play fuera de casa. Inicia sesión en PlayStation y conecta con el PS5 a través de internet, sin el PC ni Tailscale. También usa `chiaki-lib`.

## Actores

- El jugador, con un iPhone o un iPad y un DualSense.
- El PS5.
- El PC de casa: el nodo, en modo Tailscale, y AltServer, para renovar la firma de la app.
- PlayStation Network, en modo Internet.

## Historias de usuario

- Como jugador, quiero elegir para cada consola el modo LAN, Tailscale o Internet, o dejarlo en Automático.
- Como jugador, quiero jugar en la Wi-Fi de casa aunque el PC esté apagado.
- Como jugador, quiero jugar fuera de casa sin Tailscale, como con PS Remote Play.
- Como jugador, no quiero volver a registrar el PS5 con un PIN si el nodo ya lo tiene registrado.

## Flujo principal

1. La pantalla **Consolas** es nativa. Junta en una sola lista:
   - las del nodo, si responde;
   - las registradas en el iPhone;
   - las de la cuenta de PlayStation, si hay sesión iniciada.

   Si una consola sale en varias fuentes, se muestra una sola vez.
2. Cada consola tiene **Conexión: Automático / LAN / Tailscale / Internet**, con las reglas de FS-17.
3. **LAN, primera vez:** la app ofrece dos opciones:
   - "Importar del nodo": usa los datos de registro que ya tiene el nodo, sin PIN.
   - "Registrar con PIN": el flujo de chiaki.
4. **Internet, primera vez:** "Iniciar sesión en PlayStation", con la página de Sony dentro de la app. Después la app muestra las consolas de la cuenta y, si hace falta, registra por internet con el PIN.
5. **LAN e Internet:**
   - La pantalla de stream es nativa, con la misma barra de la web: PS, Estadísticas, Desconectar, Suspender PS5, modo de entrada y la tuerca plegable.
   - Funcionan los modos Mando, Teclado y Táctil (FS-05 R5), la vibración, los gatillos y la luz.
6. **Tailscale:** como FS-14, la app web dentro de la app.

## Flujos alternos

- **A1:** el modo forzado no responde: LAN fuera de casa, el nodo caído o Internet sin sesión. La app lo dice y ofrece los modos disponibles (FS-17 A5).
- **A2:** el PS5 está en reposo.
  - En LAN, la app lo despierta en la red.
  - En Internet, lo despierta a través de PSN.
  - En Tailscale, se lo pide al nodo.
- **A3:** el nodo no responde. Sus consolas siguen en la lista si se pueden usar en LAN o en Internet.
- **A4:** aparece "Remote Play already in use". La app muestra el mismo mensaje que la web.
- **A5:** el registro con PIN falla. La app muestra los mismos mensajes que la web ([FS-03](../../v0.1.0/functional/FS-03-registro-consola.md)).

## Reglas

- **R1:** LAN e Internet se comportan como chiaki: mismos ajustes de stream, audio y video sin sincronizar con la cola de audio de chiaki, y las mismas teclas y combos.
- **R2:** los ajustes de stream son por consola y por modo. En Tailscale los guarda el nodo; en LAN e Internet, el iPhone. Internet empieza con el bitrate más bajo de FS-17 R5.
- **R3:** la prioridad de latencia ([TS-13](../../v0.1.0/technical/TS-13-latencia-minima.md)) existe en los tres modos. En LAN e Internet cambia la cola de audio (20, 40 u 80 ms) y si se deja un frame de colchón de video.
- **R4:** el control de datos cuenta las sesiones de los tres modos. Las de LAN e Internet se guardan en el iPhone y se suben al historial del nodo cuando responde.
- **R5:** "Importar del nodo" solo funciona por la red de casa o por Tailscale, y pide confirmación. Las credenciales y los tokens de PlayStation quedan en el Llavero de iOS.
- **R6:** el PC no hace falta en LAN ni en Internet. Solo hace falta para renovar la firma de la app (FS-14).

## Criterios de aceptación

- **CA-15.1** Dado el iPhone en la Wi-Fi de casa con el PC apagado, en LAN, entonces juega con imagen, sonido, mando y vibración.
- **CA-15.2** Dada una consola registrada en el nodo, cuando el jugador pulsa "Importar del nodo", entonces puede jugar en LAN sin PIN.
- **CA-15.3** Dada una consola en Automático, entonces usa LAN en casa, Tailscale fuera de casa con Tailscale, e Internet fuera de casa sin Tailscale y con sesión iniciada. La tarjeta dice cuál.
- **CA-15.4** Dado LAN o Internet con pérdidas, entonces el sonido nunca va más de 3× la cola detrás de la imagen.
- **CA-15.5** Dado LAN en la Wi-Fi de casa, entonces la latencia tecla → imagen es menor o igual que en Tailscale en el mismo iPhone, medida con cámara como CA-04.13.
- **CA-15.6** Dado el iPhone con datos móviles, sin Tailscale y con sesión de PlayStation, en Internet, entonces conecta en menos de 30 s y juega 30 minutos sin cortes de más de 2 s.
- **CA-15.7** Dada una sesión en LAN o Internet, entonces aparece en el consumo de datos de la consola, con su red.

## Fuera de alcance

- PS4.
- App Store y TestFlight (ver FS-14).
