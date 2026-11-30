// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// No top bar: the home screen is the consoles (with "add" as the last tile). Each console opens
// its settings and history; the app settings hang off the gear on the home header.
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import HostsView from './views/HostsView';
import RegisterView from './views/RegisterView';
import StreamView from './views/StreamView';
import SettingsView from './views/SettingsView';
import HostSettingsView from './views/HostSettingsView';
import HostHistoryView from './views/HostHistoryView';

export default function App() {
  const streaming = useLocation().pathname.startsWith('/stream/');
  return (
    <div className={streaming ? 'app app-stream' : 'app'}>
      <main className={streaming ? '' : 'content'}>
        <Routes>
          <Route path="/" element={<HostsView />} />
          <Route path="/hosts/:hostId/settings" element={<HostSettingsView />} />
          <Route path="/hosts/:hostId/history" element={<HostHistoryView />} />
          <Route path="/register" element={<RegisterView />} />
          <Route path="/stream/:hostId" element={<StreamView />} />
          <Route path="/settings" element={<SettingsView />} />
          {/* old links */}
          <Route path="/add" element={<Navigate to="/" replace />} />
          <Route path="/about" element={<Navigate to="/settings" replace />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
