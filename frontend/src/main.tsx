// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { SignalClient, defaultSignalUrl } from './signal/SignalClient';
import { SignalProvider } from './signal/context';
import './styles.css';

const client = new SignalClient(defaultSignalUrl());

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <SignalProvider client={client}>
      <BrowserRouter>
        <App />
      </BrowserRouter>
    </SignalProvider>
  </StrictMode>,
);
