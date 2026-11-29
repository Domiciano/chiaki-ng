# FS-16 · App para SteamOS: modos LAN, Tailscale e Internet

| ID | Versión | Estado | TS relacionadas |
|---|---|---|---|
| FS-16 | v0.6.0 | Borrador | [TS-18](../technical/TS-18-cliente-steamos.md), [TS-19](../../v0.2.0/technical/TS-19-modos-de-conexion.md) |

## Objetivo

Jugar al PS5 desde SteamOS (Steam Deck u otro equipo con SteamOS) con una sola app y los tres modos de conexión de [FS-17](../../v0.2.0/functional/FS-17-modos-de-conexion.md), elegibles por consola:

- **LAN:** el equipo habla con el PS5 él solo en la red de casa, como chiaki.
- **Tailscale:** pasa por el nodo (el computador que está en la misma red que el PS5), porque el PS5 no puede estar en Tailscale. Así se tienen el control de datos y las prioridades de latencia del nodo.
- **Internet:** como PS Remote Play fuera de casa. Inicia sesión en PlayStation y conecta por internet, sin el PC ni Tailscale.

## Actores

- El jugador, con SteamOS en modo Juego, usando los mandos integrados o un DualSense.
- El PS5.
- El PC de casa: el nodo, en modo Tailscale.
- PlayStation Network, en modo Internet.

## Historias de usuario

- Como jugador, quiero abrir la app desde la biblioteca de Steam en modo Juego y manejarla entera con el mando.
- Como jugador, quiero elegir LAN, Tailscale o Internet para cada consola, o dejarlo en Automático.
- Como jugador, quiero la vibración y el giroscopio del Steam Deck, y los gatillos del DualSense si lo conecto.

## Flujo principal

1. La app aparece en la biblioteca de Steam y se abre a pantalla completa en modo Juego.
2. La pantalla **Consolas** junta en una sola lista las consolas de tres fuentes:
   - las de la red local;
   - las del nodo, si hay uno configurado;
   - las de la cuenta de PlayStation, si hay sesión iniciada.

   Cada consola tiene **Conexión: Automático / LAN / Tailscale / Internet**.
3. **LAN** e **Internet** son chiaki-ng de siempre: mismo registro con PIN, mismo inicio de sesión en PlayStation, mismos ajustes, render y mandos (giroscopio y hápticos del Steam Deck).
4. **Tailscale:**
   - La app pide la dirección del nodo una vez (por ejemplo `https://domi.tailbd1455.ts.net`).
   - Conecta a la señalización del puente y recibe la imagen y el sonido por WebRTC.
   - Manda el mando por el mismo canal de entrada, con la misma interfaz de sesión.
5. Al terminar, la app pregunta "¿Wi-Fi o datos?". La sesión entra en el consumo de datos de la consola, sea cual sea el modo.

## Flujos alternos

- **A1:** el modo elegido no responde. La app lo dice y ofrece los modos disponibles (FS-17 A5).
- **A2:** el PS5 está en reposo. En LAN e Internet la app lo despierta como chiaki-ng; en Tailscale, se lo pide al nodo.
- **A3:** aparece "Remote Play already in use". La app muestra el mismo mensaje que la web.

## Reglas

- **R1:** LAN e Internet son chiaki-ng sin cambios de comportamiento. Toda mejora de chiaki-ng les llega al recompilar.
- **R2:** en Tailscale se juega con las mismas teclas, combos, overlay y salida. Solo cambia el transporte.
- **R3:** en Tailscale, el audio sigue la regla de chiaki: la cola de chiaki-ng, alimentada por el DataChannel de audio.
- **R4:** el overlay muestra el modo, y en Tailscale también la ruta (directa o relé) y los datos de la sesión, como la web.
- **R5:** todo se maneja con el mando del Steam Deck. La dirección del nodo y el inicio de sesión de Sony usan el teclado en pantalla de Steam.
- **R6:** se distribuye como Flatpak. Se instala una vez en modo Escritorio y se añade a Steam como juego que no es de Steam, igual que chiaki-ng hoy.

## Criterios de aceptación

- **CA-16.1** Dado el Steam Deck en la Wi-Fi de casa con el PC apagado, en LAN, entonces juega con imagen, sonido, mandos, giroscopio y vibración.
- **CA-16.2** Dado el Steam Deck fuera de casa con Tailscale, en Tailscale, entonces juega, y el overlay muestra la ruta y los datos.
- **CA-16.3** Dada una consola en Automático, entonces usa LAN en casa, Tailscale fuera con Tailscale, e Internet fuera sin Tailscale y con sesión iniciada.
- **CA-16.4** Dado Tailscale con pérdidas, entonces el sonido nunca va más de 3× la cola detrás de la imagen.
- **CA-16.5** Dado Tailscale en la Wi-Fi de casa, entonces la latencia tecla → imagen queda a ≤15 ms de la de LAN, medida con cámara como CA-04.13.
- **CA-16.6** Dada la app en modo Juego, entonces se puede añadir un nodo, iniciar sesión en PlayStation, elegir el modo, jugar y salir usando solo el mando y el teclado en pantalla de Steam.
- **CA-16.7** Dado el Steam Deck con datos (punto de acceso del móvil), sin Tailscale, en Internet, entonces conecta en menos de 30 s y juega 30 minutos sin cortes de más de 2 s.

## Fuera de alcance

- Publicar en Flathub: es un paquete propio, aunque se puede proponer a chiaki-ng más adelante.
- Moonlight / Sunshine en SteamOS: Moonlight ya tiene su app.
