# FS-16 · App para SteamOS: modo Directo o modo Nodo

| ID | Versión | Estado | TS relacionadas |
|---|---|---|---|
| FS-16 | v0.6.0 | Borrador | [TS-18](../technical/TS-18-cliente-steamos.md) |

## Objetivo

Jugar al PS5 desde SteamOS (Steam Deck u otro equipo con SteamOS) con una sola app. El jugador elige por consola cómo conectarse:

- **Directo:** el equipo habla con el PS5 él solo, como PS Remote Play o chiaki.
- **Nodo:** pasa por el computador que está en la misma red que el PS5 (el puente de este proyecto). Así se tienen el control de datos, las prioridades de latencia y la conexión fuera de casa con solo Tailscale.

## Actores

- El jugador, con SteamOS en modo Juego, usando los mandos integrados o un DualSense.
- El PS5.
- El PC de casa, que corre el nodo. Solo hace falta para el modo Nodo.

## Historias de usuario

- Como jugador, quiero abrir la app desde la biblioteca de Steam en modo Juego y manejarla entera con el mando.
- Como jugador, quiero conectarme directo al PS5 cuando estoy en casa, sin depender del PC.
- Como jugador, quiero conectarme por el PC de casa cuando estoy fuera, sin tocar la red.
- Como jugador, quiero la vibración y el giroscopio del Steam Deck, y los gatillos del DualSense si lo conecto.

## Flujo principal

1. La app aparece en la biblioteca de Steam y se abre en pantalla completa en modo Juego.
2. La pantalla **Consolas** junta:
   - las consolas que el equipo descubre en la red local, para Directo;
   - las del nodo, si hay un nodo configurado.

   Cada consola tiene el selector **Conexión**: *Automático*, *Directo* o *Nodo*.
3. **Automático:** igual que en iOS ([FS-15](../../v0.5.0/functional/FS-15-app-ios-modos.md)).
   - Si el PS5 responde directo, se usa Directo.
   - Si no, Nodo.
   - La tarjeta dice cuál se usará.
4. **Directo:** es chiaki-ng de siempre.
   - Mismo registro con PIN e importación de credenciales.
   - Mismos ajustes, el mismo renderizado y los mismos mandos (giroscopio y hápticos del Steam Deck).
5. **Nodo:**
   - La app pide la dirección del nodo una vez (por ejemplo `https://domi.tailbd1455.ts.net`).
   - Conecta a la señalización del puente y recibe imagen y sonido por WebRTC, como el navegador.
   - Manda el mando por el mismo canal de entrada.
   - La interfaz de la sesión es la misma que en Directo.
6. Al terminar, la app pregunta "¿Wi-Fi o datos?" y la sesión entra en el consumo de datos de la consola, en los dos modos.

## Flujos alternos

- **A1:** el nodo no responde. Sus consolas salen grises con "PC de casa sin conexión", y las directas siguen disponibles.
- **A2:** Directo fuera de casa sin ruta al PS5. En Automático pasa a Nodo; en Directo forzado lo dice y ofrece Nodo.
- **A3:** el PS5 está en reposo.
  - En Directo, la app lo despierta como chiaki-ng.
  - En Nodo, se lo pide al puente ("Despertar y conectar").
- **A4:** "Remote Play already in use", con el mismo mensaje que la web.

## Reglas

- **R1:** el modo Directo es chiaki-ng sin cambios de comportamiento. Toda mejora de chiaki-ng le llega al recompilar.
- **R2:** en modo Nodo se juega con las mismas teclas, combos, overlay y salida que en Directo. Solo cambia el transporte.
- **R3:** en modo Nodo, el audio sigue la regla de chiaki: la cola de chiaki-ng, alimentada por WebRTC.
- **R4:** en modo Nodo, el overlay suma:
  - la prioridad de latencia;
  - la ruta de Tailscale (directa o relé);
  - los datos de la sesión, como la web.
- **R5:** la app se maneja entera con el mando del Steam Deck, sin ratón ni teclado, salvo para escribir la dirección del nodo, que usa el teclado en pantalla de Steam.
- **R6:** se distribuye como Flatpak. Se instala una vez en modo Escritorio y se añade a Steam como juego que no es de Steam, igual que chiaki-ng hoy.

## Criterios de aceptación

- **CA-16.1** Dado el Steam Deck en la Wi-Fi de casa con el PC apagado, cuando el jugador conecta en Directo, entonces juega con imagen, sonido, mandos, giroscopio y vibración.
- **CA-16.2** Dado el Steam Deck fuera de casa con Tailscale, cuando el jugador conecta en Nodo, entonces juega, y el overlay muestra la ruta y los datos.
- **CA-16.3** Dada una consola en Automático, entonces en casa usa Directo y fuera de casa, sin ruta al PS5, usa Nodo.
- **CA-16.4** Dado el modo Nodo con pérdidas, entonces el sonido nunca va más de 3× la cola detrás de la imagen.
- **CA-16.5** Dado el modo Nodo en la Wi-Fi de casa, entonces la latencia tecla → imagen queda a 15 ms o menos de la del modo Directo, medida con cámara como CA-04.13.
- **CA-16.6** Dada la app en modo Juego, entonces se puede añadir un nodo, elegir el modo, jugar y salir usando solo el mando.

## Fuera de alcance

- Publicar en Flathub: es un paquete propio, aunque se puede proponer a chiaki-ng más adelante.
- Moonlight / Sunshine en SteamOS: Moonlight ya tiene su app.
- PSN (hole punching) en Directo fuera de casa: lo hereda de chiaki-ng, que ya lo soporta, pero no es objetivo de esta versión.
