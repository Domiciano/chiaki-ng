// SPDX-License-Identifier: LicenseRef-AGPL-3.0-only-OpenSSL
// The gear on the home screen. No app-wide settings here: those live on each console. Only
// adding a console by IP, the PlayStation account (Internet mode) and the about box.

import PageHeader from '../components/PageHeader';
import AddHostCard from '../components/AddHostCard';
import PsnAccount from '../components/PsnAccount';
import { About } from '../components/About';

export default function SettingsView() {
  return (
    <section>
      <PageHeader title="General" subtitle="Los ajustes de calidad, mando y estadísticas están en el engranaje de cada consola" />
      <AddHostCard />
      <PsnAccount />
      <About />
    </section>
  );
}
