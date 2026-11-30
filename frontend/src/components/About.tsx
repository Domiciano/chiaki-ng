// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Acerca de (FS-01): versions and the AGPL source link, at the end of the app settings.

import { useSignal } from '../signal/context';

declare const __APP_VERSION__: string;

export function About() {
  const signal = useSignal();
  return (
    <div className="card" id="about">
      <h3>Acerca de</h3>
      <div>
        <p>
          <strong>chiaki</strong> {__APP_VERSION__} · puente {signal.bridgeVersion ?? 'desconocido'}
        </p>
        <p className="muted">
          Cliente web de Remote Play para PS5 basado en <code>chiaki-lib</code> de chiaki-ng. El video llega por WebRTC desde el puente de tu casa a
          través de Tailscale.
        </p>
        <p>
          Software libre bajo la licencia AGPL-3.0 (derivado de chiaki-ng, github.com/chiaki-ng/chiaki-ng). Código fuente de esta versión:{' '}
          <a href="https://github.com/Domiciano/chiaki-ng" target="_blank" rel="noreferrer">
            github.com/Domiciano/chiaki-ng
          </a>
          .
        </p>
        <p className="muted">Este navegador no guarda claves de la consola: viven solo en el puente.</p>
      </div>
    </div>
  );
}
