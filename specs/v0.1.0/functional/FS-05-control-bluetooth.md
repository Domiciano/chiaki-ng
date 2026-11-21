# FS-05 · Control Bluetooth

| ID | Versión | Estado | TS relacionadas |
|---|---|---|---|
| FS-05 | v0.1.0 | Borrador | [TS-03](../technical/TS-03-webrtc-y-senalizacion.md), [TS-05](../technical/TS-05-mapeo-de-entrada.md) |

## Objetivo

Jugar con un DualSense o un DS4 emparejado por Bluetooth **al equipo del navegador**, sin configuración.

## Actores

Jugador.

## Historias de usuario

- Como jugador, quiero emparejar mi DualSense por Bluetooth con mi computador y que la web lo reconozca, para jugar sin cables.
- Como jugador, quiero sentir la vibración del juego en el control.
- Como jugador sin control a mano, quiero navegar los menús del PS5 con el teclado.

## Flujo principal

1. El jugador empareja el control con su sistema operativo (en el DualSense, PS + Create hasta que parpadee).
2. Abre el stream (FS-04) y pulsa cualquier botón del control. Los navegadores solo exponen el gamepad después de una interacción.
3. La UI muestra "Control conectado: <nombre>".
4. Todo lo que hace el jugador con el control llega al PS5: botones, sticks y gatillos analógicos.
5. Cuando el juego vibra, el control vibra, si el navegador lo soporta.

## Flujos alternos

- **A1:** si no hay control, se muestra "Pulsa un botón del control para activarlo, o usa el teclado". El respaldo de teclado queda activo.
- **A2:** si el control se desconecta a mitad de partida, el PS5 recibe el estado en reposo (nada pulsado) y la UI avisa "Control desconectado".
- **A3:** si el navegador no reporta un mapeo `standard`, la UI avisa "Control no reconocido por completo; algunos botones pueden no funcionar".

## Reglas

- **R1:** el control se usa a través del navegador. No se empareja con el PS5 ni con el puente.
- **R2:** PS + Options y PS + Create mantenidos 1 s son atajos locales y no se envían al PS5 (TS-05).
- **R3:** en v0.1.0 no hay giroscopio, touchpad (salvo el clic), gatillos adaptativos ni luz: llegan en v0.3.0 por WebHID ([FS-09](../../v0.3.0/functional/FS-09-retroalimentacion-dualsense.md)), que solo existe en Chrome y Edge de escritorio (Windows, macOS, ChromeOS). En el iPhone, el iPad y Android los gatillos adaptativos no son posibles desde el navegador.
- **R4:** los juegos de PS5 no mandan rumble clásico al DualSense: mandan la vibración como audio háptico. El puente la convierte en rumble ([TS-05](../technical/TS-05-mapeo-de-entrada.md#vibración-de-los-juegos-de-ps5)), así que el control vibra en los juegos de PS5 y de PS4, si el navegador tiene `vibrationActuator`. La intensidad se elige en Ajustes ([FS-06](FS-06-ajustes.md)), con un botón "Probar vibración" que dice si el navegador puede hacer vibrar el mando. **iPhone y iPad no lo permiten en ningún navegador** (WebKit no implementa `vibrationActuator` en iOS, aunque sí en Safari de Mac); funciona en Chrome y Edge de Android, Windows y Mac. En iOS lo resuelve la cáscara nativa de v0.5.0 ([FS-14](../../v0.5.0/functional/FS-14-app-ios.md)).
- **R5:** sin mando ni teclado, el botón de entrada de la barra del stream tiene un tercer estado, **Táctil** (Mando → Teclado → Táctil → Mando): un mando transparente sobre la imagen, dispuesto como un DualSense: abajo a cada lado un stick analógico; encima, más pequeños, la cruceta (izquierda) y △○✕□ (derecha); arriba, uno al lado del otro, L2 L1 y R1 R2 (los gatillos hacia fuera); en el centro Create, Options, Panel (clic del panel táctil), L3 y R3. Tocar fuera de los controles no hace nada. En vertical la imagen queda justo encima de la fila L2 L1 · R1 R2, sin taparla y lejos de la barra de estado; en horizontal van sobre la imagen, a los lados. Varios dedos a la vez. Tocar los controles no cuenta como actividad para la barra plegable (FS-04 R6). Durante la sesión la página no hace zoom ni se desplaza con ningún gesto.

## Criterios de aceptación

- **CA-05.1** Dado un DualSense emparejado por Bluetooth a un computador con Chrome, cuando el jugador pulsa un botón en la vista de stream, entonces la UI lo reconoce y puede navegar el menú del PS5 sin configurar nada.
- **CA-05.2** Dado un control reconocido, entonces los 18 botones de la tabla de TS-05 producen la acción esperada en el PS5.
- **CA-05.3** Dado un juego que usa los gatillos analógicos, entonces la presión parcial de L2/R2 se refleja de forma proporcional.
- **CA-05.4** Dado un control en Chrome con `vibrationActuator`, cuando el juego envía rumble, entonces el control vibra.
- **CA-05.9** Dado un DualSense en Chrome y un juego de PS5 que vibra (por ejemplo, Astro's Playroom), entonces el control vibra con intensidad proporcional y se detiene cuando el juego deja de vibrar, con un retraso menor de 100 ms.
- **CA-05.10** Dada la intensidad "Apagada", entonces el control no vibra.
- **CA-05.5** Dado un control desconectado a mitad de partida, entonces el PS5 no queda con ningún botón o stick pegado.
- **CA-05.6** Dado un DS4 por Bluetooth, entonces CA-05.1 y CA-05.2 también se cumplen.
- **CA-05.7** Sin control, las flechas, `Enter`, `Backspace`, `Esc` y `Tab` permiten navegar el menú del PS5.
- **CA-05.11** Dado el modo Táctil en un iPhone, cuando el jugador mantiene ✕ y mueve el stick izquierdo con otro dedo, entonces el PS5 recibe las dos entradas a la vez, y al soltar no queda nada pulsado.
- **CA-05.12** Dada una sesión en el iPhone o el iPad, cuando el jugador pellizca, toca dos veces o desliza sobre la imagen o los controles, entonces la página no hace zoom ni se desplaza.
- **CA-05.8** Dado un control reconocido, la latencia de entrada agregada por el navegador y el puente es menor de 10 ms en LAN (medida en el spike con marcas de tiempo en el puente).

## Fuera de alcance

- Varios controles o jugadores locales.
- Remapeo de botones.
- Controles de Xbox u otros (podrían funcionar por el mapeo `standard`, pero no se garantizan).
