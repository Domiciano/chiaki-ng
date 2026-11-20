// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
import { NavLink, Route, Routes, useLocation } from 'react-router-dom';
import { useConnectionState } from './signal/context';
import HostsView from './views/HostsView';
import RegisterView from './views/RegisterView';
import StreamView from './views/StreamView';
import SettingsView from './views/SettingsView';
import AddHostView from './views/AddHostView';
import HostSettingsView from './views/HostSettingsView';
import AboutView from './views/AboutView';

export default function App() {
  const conn = useConnectionState();
  const streaming = useLocation().pathname.startsWith('/stream/');
  return (
    <div className={streaming ? 'app app-stream' : 'app'}>
      {!streaming && (
        <header className="topbar">
          <span className="brand">chiaki web</span>
          <nav>
            <NavLink to="/" end>Consolas</NavLink>
            <NavLink to="/add">Agregar</NavLink>
            <NavLink to="/settings">Ajustes</NavLink>
            <NavLink to="/about">Acerca de</NavLink>
          </nav>
          <span className={`conn conn-${conn}`} title="Conexión con el puente">
            {conn === 'open' ? 'Conectado' : conn === 'connecting' ? 'Conectando…' : 'Sin conexión'}
          </span>
        </header>
      )}
      <main className={streaming ? '' : 'content'}>
        <Routes>
          <Route path="/" element={<HostsView />} />
          <Route path="/add" element={<AddHostView />} />
          <Route path="/hosts/:hostId/settings" element={<HostSettingsView />} />
          <Route path="/register" element={<RegisterView />} />
          <Route path="/stream/:hostId" element={<StreamView />} />
          <Route path="/settings" element={<SettingsView />} />
          <Route path="/about" element={<AboutView />} />
          <Route path="*" element={<p>Página no encontrada.</p>} />
        </Routes>
      </main>
    </div>
  );
}
