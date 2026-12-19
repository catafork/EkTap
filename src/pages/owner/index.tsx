import { Banknote, Bus, LayoutDashboard, Percent, Route as RouteIcon, Users } from 'lucide-react';
import { Route, Routes } from 'react-router';
import { AreaLayout } from '@/components/AreaLayout';
import { NotFound } from '@/components/kit';
import { PayoutList, PayoutStatement } from '@/components/Payouts';
import { Drivers } from './Drivers';
import { Overview } from './Overview';
import { Split } from './Split';
import { Trips } from './Trips';
import { Vehicles } from './Vehicles';

const LINKS = [
  { path: '/owner', label: 'Overview', icon: LayoutDashboard, tab: 'Overview' },
  { path: '/owner/trips', label: 'Trips', icon: RouteIcon, tab: 'Trips' },
  { path: '/owner/buses', label: 'Buses', icon: Bus, tab: 'Buses' },
  { path: '/owner/drivers', label: 'Drivers & phones', icon: Users, tab: 'Drivers' },
  { path: '/owner/split', label: 'Split & lease', icon: Percent },
  { path: '/owner/payouts', label: 'Payouts', icon: Banknote },
];

export function OwnerArea() {
  return (
    <Routes>
      <Route element={<AreaLayout name="My buses" links={LINKS} />}>
        <Route index element={<Overview />} />
        <Route path="trips" element={<Trips />} />
        <Route path="buses" element={<Vehicles />} />
        <Route path="drivers" element={<Drivers />} />
        <Route path="split" element={<Split />} />
        <Route path="payouts" element={<PayoutList area="owner" />} />
        <Route path="payouts/:id" element={<PayoutStatement area="owner" />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
