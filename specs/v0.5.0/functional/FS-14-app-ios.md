# FS-14 · App para iPhone y iPad (cáscara nativa)

| ID | Versión | Estado | TS relacionadas |
|---|---|---|---|
| FS-14 | v0.5.0 | Borrador | [TS-16](../technical/TS-16-cascara-ios.md), [TS-17](../technical/TS-17-cliente-ios-directo.md) |

## Objetivo

Sentir en el iPhone y el iPad la vibración, los gatillos adaptativos y la luz del DualSense, que ningún navegador de iOS permite ([FS-05](../../v0.1.0/functional/FS-05-control-bluetooth.md) R4). La app nativa es solo una cáscara: carga la misma app web desde el PC de casa y añade lo que Safari no expone. Se instala con AltStore, sin App Store ni cuenta de desarrollador de pago.

Es el **modo Tailscale** de la app. La misma app tiene los modos **LAN** e **Internet**, que no usan el PC ([FS-15](FS-15-app-ios-modos.md), [FS-17](../../v0.2.0/functional/FS-17-modos-de-conexion.md)), y el jugador elige el modo por consola.

## Actores

Jugador con iPhone o iPad y un DualSense conectado por Bluetooth. El PC de casa, que sirve la app web y corre AltServer para renovar la firma.

## Historias de usuario

- Como jugador, quiero que el DualSense vibre en el iPhone igual que en Chrome de un computador.
- Como jugador, quiero sentir los gatillos adaptativos y ver la luz del mando en los juegos de PS5.
- Como jugador, quiero que las mejoras de la app lleguen sin reinstalar nada.
- Como jugador, no quiero tener que renovar la app a mano cada semana.

## Flujo principal

1. **Instalación (una vez):** en el PC se instala AltServer (con iTunes e iCloud descargados de la web de Apple). Con el iPhone conectado por cable, AltServer instala AltStore en el iPhone con el Apple ID del jugador. En el iPhone se activa el Modo de desarrollador (iOS 16 o posterior).
2. **"Instala la app" desde la app web:** en Safari de iPhone o iPad, Ajustes muestra la sección "App para iPhone" con dos pasos:
   - "Paso 1: AltStore". Guía corta para instalar AltStore desde el PC (no se puede hacer desde la web: AltServer lo instala por cable la primera vez).
   - "Paso 2: Instalar la app". Botón que abre AltStore con la fuente de la app servida por el propio PC (`altstore://source?url=https://<pc>/ios/source.json`). AltStore la instala, la firma con el Apple ID del jugador y desde entonces avisa de las nuevas versiones de la cáscara. Si el jugador prefiere no añadir la fuente, un segundo botón instala solo el archivo (`altstore://install?url=https://<pc>/ios/stream-shell.ipa`).
3. La app abre la misma dirección que hoy se usa en Safari (`https://<pc>.<tailnet>.ts.net`, por Tailscale). Todo se ve y funciona igual que en la app web.
4. Con el DualSense conectado, la vibración, los gatillos adaptativos y la luz funcionan sin ajustes extra. "Probar vibración" en Ajustes hace vibrar el mando.
5. **Renovación:** la firma gratuita dura 7 días. AltStore la renueva sola en segundo plano cuando el iPhone está en la Wi-Fi de casa y AltServer corre en el PC.

## Flujos alternos

- **A1:** si faltan 2 días o menos para que caduque la firma, la app lo avisa en la pantalla de Consolas: "Renueva la app: abre AltStore en la Wi-Fi de casa".
- **A2:** si la firma caducó (más de 7 días fuera de casa), iOS no abre la app. La app web en Safari sigue funcionando sin vibración, y la cáscara vuelve a funcionar al renovarla desde AltStore en casa.
- **A3:** si el PC no responde, la cáscara muestra el mismo error de conexión que Safari, con un botón para reintentar.
- **A5:** si AltStore no está instalado, el botón del paso 2 no abre nada; la app web lo detecta (la página sigue visible pasados 2 s) y muestra "Primero instala AltStore (paso 1)".
- **A4:** si el mando no es un DualSense (DualShock 4, Xbox), la vibración funciona; los gatillos adaptativos no existen y se ignoran.

## Reglas

- **R1:** en modo Tailscale la interfaz de la sesión es la app web. La pantalla de Consolas es nativa y compartida con LAN e Internet (FS-15, TS-17 §2), y además están el aviso de A1 y el error de A3. Las mejoras de la app web llegan sin reinstalar.
- **R2:** la cáscara solo se reinstala si cambia su parte nativa (versión propia en `VERSION` del repositorio de la cáscara).
- **R3:** la app web detecta la cáscara y le pasa la vibración, los gatillos, la luz y el número de jugador. En Safari todo sigue igual que hoy.
- **R4:** la intensidad de la vibración de Ajustes ([FS-06](../../v0.1.0/functional/FS-06-ajustes.md)) se aplica también en la cáscara.
- **R6:** la sección "App para iPhone" solo aparece en iPhone y iPad fuera de la cáscara. Dentro de la cáscara, Ajustes muestra su versión y la fecha de caducidad de la firma.
- **R7:** no hay instalación directa sin AltStore: la instalación desde una web (`itms-services`) exige una cuenta de desarrollador de pago y registrar cada dispositivo.
- **R5:** con la cuenta gratuita de Apple, AltStore permite 3 apps instaladas a la vez y 10 identificadores de app por semana. La cáscara usa uno solo y fijo.

## Criterios de aceptación

- **CA-14.1** Dado el DualSense conectado al iPhone, cuando el jugador pulsa "Probar vibración" en la cáscara, entonces el mando vibra.
- **CA-14.2** Dado un juego de PS5 con vibración (Astro's Playroom), entonces el mando vibra en el iPhone durante el juego.
- **CA-14.3** Dado un juego de PS5 con gatillos adaptativos, entonces se nota la resistencia en L2 y R2.
- **CA-14.4** Dada una sesión, entonces la luz del mando toma el color que manda el PS5.
- **CA-14.5** Dado un cambio en la app web, cuando el jugador vuelve a abrir la cáscara, entonces ve el cambio sin reinstalar.
- **CA-14.6** Dado el iPhone en la Wi-Fi de casa con AltServer corriendo, entonces la firma se renueva sola antes de caducar, durante 3 semanas seguidas sin intervención.
- **CA-14.8** Dado AltStore instalado, cuando el jugador pulsa "Instalar la app" en Ajustes desde Safari, entonces AltStore añade la fuente e instala la cáscara sin usar el PC.
- **CA-14.9** Dada una versión nueva de la cáscara publicada en el PC, entonces AltStore la ofrece como actualización.
- **CA-14.7** Dada la cáscara, entonces la latencia tecla → imagen queda a ±5 ms de la de Safari en el mismo iPhone.

## Fuera de alcance

- Publicar en la App Store o en TestFlight.
- Audio háptico HD del DualSense (lo que entrega el PS5 se resume en vibración, como en la web).
- Android: Chrome ya permite la vibración.
