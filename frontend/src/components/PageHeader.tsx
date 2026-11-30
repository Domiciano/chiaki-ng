// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// Header of the inner pages (no top bar): back to the consoles, title and subtitle.

import type { ReactNode } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from './Icons';
import logo from '../assets/logo.webp';

export function Logo({ size = 40 }: { size?: number }) {
  return <img className="logo" src={logo} alt="" width={size} height={Math.round(size * 0.76)} />;
}

export default function PageHeader({ title, subtitle, back = '/' }: { title: ReactNode; subtitle?: ReactNode; back?: string }) {
  const navigate = useNavigate();
  return (
    <header className="page-header">
      <button className="icon-button" onClick={() => navigate(back)} aria-label="Volver" title="Volver">
        <Icon name="back" />
      </button>
      <div className="page-title">
        <h2>{title}</h2>
        {subtitle && <p className="muted">{subtitle}</p>}
      </div>
      <Logo size={34} />
    </header>
  );
}
