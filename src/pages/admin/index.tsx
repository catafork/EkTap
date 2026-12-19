import { useEffect } from 'react';
import {
  Banknote,
  Building2,
  CircleDollarSign,
  CreditCard,
  Flag,
  GraduationCap,
  LayoutDashboard,
  MapPinned,
  ReceiptText,
  Route as RouteIcon,
  ScrollText,
  Users,
  Wallet,
} from 'lucide-react';
import { Route, Routes, useLocation } from 'react-router';
import type { AdminOperator, AdminTopUp, AdminVerification, Anomaly } from '../../../shared/api';
import { listOf, useLoad } from '@/api';
import { AreaLayout } from '@/components/AreaLayout';
import { NotFound } from '@/components/kit';
import { PayoutList, PayoutStatement } from '@/components/Payouts';
import { OnlyLang } from '@/i18n/lang';
import { Anomalies } from './Anomalies';
import { Applications } from './Applications';
import { Audit } from './Audit';
import { CardDetail } from './CardDetail';
import { Cards } from './Cards';
import { Companies } from './Companies';
import { Concessions } from './Concessions';
import { Fares } from './Fares';
import { Overview } from './Overview';
import { People } from './People';
import { RouteDetailPage, RouteList } from './RoutePages';
import { TopUps } from './TopUps';
import { TripPage, Trips } from './Trips';

/** What waits for an admin. Counted to 100 at most, which is enough for a badge. */
async function loadWaiting() {
  const [anomalies, applications, topUps, operators] = await Promise.all([
    listOf<Anomaly>('/admin/anomalies?status=OPEN'),
    listOf<AdminVerification>('/admin/verifications?status=PENDING'),
    listOf<AdminTopUp>('/admin/topups?review=true'),
    listOf<AdminOperator>('/admin/operators'),
  ]);
  return {
    anomalies,
    applications: applications.length,
    topUps: topUps.length,
    companies: operators.filter((operator) => operator.status === 'PENDING').length,
  };
}

export type Waiting = Awaited<ReturnType<typeof loadWaiting>>;

/** For EkTap's own people. These pages are in English only. */
export function AdminArea() {
  const { data: waiting, failed, reload } = useLoad(loadWaiting);
  const { pathname } = useLocation();
  // Counted again on each page, as what was done on the last one changes them.
  useEffect(() => {
    void reload();
  }, [pathname, reload]);

  const links = [
    { path: '/admin', label: 'Overview', icon: LayoutDashboard, tab: 'Overview' },
    { path: '/admin/trips', label: 'Live trips', icon: RouteIcon, tab: 'Trips' },
    {
      path: '/admin/anomalies',
      label: 'Anomalies',
      icon: Flag,
      count: waiting?.anomalies.length,
      tab: 'Anomalies',
      group: 'Needs a person',
    },
    {
      path: '/admin/applications',
      label: 'Applications',
      icon: GraduationCap,
      count: waiting?.applications,
    },
    { path: '/admin/topups', label: 'Top-ups', icon: Wallet, count: waiting?.topUps },
    { path: '/admin/cards', label: 'Cards', icon: CreditCard, group: 'Manage', tab: 'Cards' },
    {
      path: '/admin/companies',
      label: 'Bus companies',
      icon: Building2,
      count: waiting?.companies,
    },
    { path: '/admin/routes', label: 'Routes & stops', icon: MapPinned },
    { path: '/admin/fares', label: 'Fares', icon: CircleDollarSign },
    { path: '/admin/people', label: 'People', icon: Users },
    { path: '/admin/payouts', label: 'Payouts', icon: Banknote, group: 'Records' },
    { path: '/admin/concessions', label: 'Concession record', icon: ReceiptText },
    { path: '/admin/audit', label: 'Audit log', icon: ScrollText },
  ];

  return (
    <OnlyLang value="en">
      <Routes>
        <Route element={<AreaLayout name="Admin" links={links} />}>
          <Route
              index
              element={<Overview waiting={waiting} failed={failed} onRetry={() => void reload()} />}
            />
          <Route path="trips" element={<Trips />} />
          <Route path="trips/:id" element={<TripPage />} />
          <Route path="anomalies" element={<Anomalies />} />
          <Route path="applications" element={<Applications />} />
          <Route path="topups" element={<TopUps />} />
          <Route path="cards" element={<Cards />} />
          <Route path="cards/:uid" element={<CardDetail />} />
          <Route path="companies" element={<Companies />} />
          <Route path="routes" element={<RouteList />} />
          <Route path="routes/:id" element={<RouteDetailPage />} />
          <Route path="fares" element={<Fares />} />
          <Route path="people" element={<People />} />
          <Route path="payouts" element={<PayoutList area="admin" />} />
          <Route path="payouts/:id" element={<PayoutStatement area="admin" />} />
          <Route path="concessions" element={<Concessions />} />
          <Route path="audit" element={<Audit />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </OnlyLang>
  );
}
