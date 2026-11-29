# FS-17 · Tres modos de conexión: LAN, Tailscale e Internet

| ID | Versión | Estado | TS relacionadas |
|---|---|---|---|
| FS-17 | v0.2.0 | Borrador | [TS-19](../technical/TS-19-modos-de-conexion.md), [TS-08](../technical/TS-08-auth-psn.md), [TS-09](../technical/TS-09-holepunch-y-turn.md) |

## Objetivo

El jugador elige, por consola, cómo se conecta al PS5. Hay tres modos, iguales en las tres apps: la web, la de iOS ([FS-15](../../v0.5.0/functional/FS-15-app-ios-modos.md)) y la de SteamOS ([FS-16](../../v0.6.0/functional/FS-16-app-steamos.md)).

| Modo | Cuándo | Camino |
|---|---|---|
| **LAN** | El dispositivo está en la misma red que el PS5 | Directo al PS5, sin el nodo |
| **Tailscale** | Fuera de casa, con Tailscale | Dispositivo ⇄ nodo (el PC de casa) por Tailscale, y nodo ⇄ PS5 por la LAN. El PS5 no puede instalar Tailscale, así que siempre se pasa por el nodo |
| **Internet** | Fuera de casa, sin Tailscale | Lo que hacen chiaki y PS Remote Play: inicio de sesión en PlayStation Network y conexión a través de internet abriendo paso en los routers (*hole punching*), sin el nodo |

## Actores

- El jugador, con cualquiera de las tres apps.
- El PS5.
- El nodo: el PC de casa, solo en el modo Tailscale.
- Los servidores de PlayStation Network, solo en el modo Internet, para el inicio de sesión y para poner en contacto al dispositivo con el PS5.

## Historias de usuario

- Como jugador, quiero elegir el modo de cada consola y que se recuerde.
- Como jugador, quiero jugar fuera de casa aunque el PC esté apagado o no tenga Tailscale, como con PS Remote Play.
- Como jugador, quiero iniciar sesión en PlayStation una vez por app y no volver a hacerlo cada vez.
- Como jugador, quiero ver qué modo está en uso y si funcionaría otro.

## Flujo principal

1. En cada consola, **Ajustes de la consola → Conexión** ofrece LAN, Tailscale, Internet y *Automático*. Automático es el valor por defecto y prueba en ese orden.
2. La tarjeta de la consola muestra el modo que se usará y su estado:
   - "LAN: PS5 en esta red";
   - "Tailscale: PC de casa conectado";
   - "Internet: sesión de PlayStation iniciada".
3. **LAN:** conecta como hoy en casa. Si el PS5 está en reposo, lo despierta.
4. **Tailscale:** conecta al nodo y el nodo al PS5. Es el funcionamiento actual de la web fuera de casa.
5. **Internet, primera vez:** la app pide **iniciar sesión en PlayStation**.
   - Se abre la página de Sony y el jugador entra con su cuenta.
   - La app guarda la sesión y la renueva sola.
   - Luego muestra las consolas de la cuenta y conecta por internet.
   - Si el PS5 no está registrado en esa app, lo registra por internet con el PIN, sin estar en la misma red.
6. Durante la sesión, el overlay muestra el modo ("LAN", "Tailscale: directa o relé", "Internet").

## Flujos alternos

- **A1:** Automático no encuentra el PS5 en la LAN ni el nodo responde.
  - Si hay sesión de PlayStation, usa Internet.
  - Si no, ofrece "Iniciar sesión en PlayStation para jugar por internet".
- **A2:** Internet no logra abrir paso (los dos routers lo impiden). Mensaje: "No se pudo conectar por internet con el PS5. Prueba con Tailscale o revisa UPnP en el router de casa", con el detalle desplegable.
- **A3:** la sesión de PlayStation caducó y no se pudo renovar. La app pide iniciar sesión otra vez, sin perder los ajustes.
- **A4:** el PS5 está en reposo en Internet. Se despierta a través de PlayStation Network, como en chiaki.
- **A5:** el modo forzado no está disponible (por ejemplo, LAN fuera de casa). La app lo dice y ofrece los modos que sí responden, sin cambiarlo sola.

## Reglas

- **R1:** el modo es por consola y por app. Cada app guarda el suyo: la web en el nodo (ajustes de la consola), iOS en el iPhone y SteamOS en el Steam Deck.
- **R2:** en la **web**, el navegador no puede hablar con el PS5 por sí mismo (no tiene acceso a los sockets UDP de Remote Play). Por eso en la web todos los modos usan un nodo; lo que cambia es dónde está el nodo y cómo llega al PS5 (TS-19 §2):
  - **LAN:** el nodo de casa, por la red local (sin pasar por Tailscale).
  - **Tailscale:** el nodo de casa, por Tailscale (como hoy).
  - **Internet:** un nodo que **no** está en la red del PS5 (por ejemplo, el portátil con el que se juega, o un servidor) se conecta al PS5 por PlayStation Network, como chiaki.
- **R3:** la sesión de PlayStation se inicia por app:
  - en la web queda en el nodo;
  - en iOS, en el Llavero;
  - en SteamOS, en la configuración de chiaki-ng.

  Nunca se manda la contraseña a la app: se inicia sesión en la página de Sony y la app guarda solo los tokens.
- **R4:** la prioridad de latencia, el control de datos, los modos de entrada y la cola de audio de chiaki valen igual en los tres modos.
- **R5:** en Internet, el bitrate por defecto es menor (720p a 60 FPS y 10.000 kbps), y se ajusta aparte, como en chiaki-ng (FS-08 R1).
- **R6:** las credenciales de registro de una consola sirven en los tres modos. Si la consola ya está registrada en el nodo, iOS y SteamOS la pueden importar (TS-17 §4).

## Criterios de aceptación

- **CA-17.1** Dada una consola, cuando el jugador elige LAN, Tailscale o Internet en cualquiera de las tres apps, entonces la siguiente conexión usa ese modo y el overlay lo muestra.
- **CA-17.2** LAN: dado el dispositivo en la red de casa con Tailscale apagado (iOS y SteamOS: también con el PC apagado), entonces conecta y juega.
- **CA-17.3** Tailscale: dado el dispositivo con datos móviles y Tailscale, entonces conecta a través del nodo.
- **CA-17.4** Internet: dado el dispositivo con datos móviles, sin Tailscale y con sesión de PlayStation, entonces conecta en menos de 30 s y juega 30 minutos sin cortes de más de 2 s.
- **CA-17.5** Dado Automático en casa, entonces usa LAN. Fuera de casa con Tailscale, usa Tailscale. Fuera de casa sin Tailscale y con sesión de PlayStation, usa Internet.
- **CA-17.6** Dada una consola no registrada en la app, cuando el jugador la registra en Internet con el PIN, entonces queda registrada sin estar en la misma red.
- **CA-17.7** Dada una sesión de PlayStation iniciada, entonces sigue válida al reabrir la app días después (se renueva sola).

## Fuera de alcance

- Un relé propio para el modo Internet: se usa el mismo mecanismo de PlayStation Network que chiaki y PS Remote Play. El relé TURN de [T-31](../../v0.1.0/devprogress.md) es otra cosa: el tramo dispositivo ⇄ nodo en Tailscale.
- PS4.
