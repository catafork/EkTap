import { CreditCard, GraduationCap, Route as RouteIcon } from 'lucide-react';
import { Route, Routes } from 'react-router';
import { AreaLayout } from '@/components/AreaLayout';
import { NotFound } from '@/components/kit';
import { Cards } from './Cards';
import { Discount } from './Discount';
import { Trips } from './Trips';

const LINKS = [
  { path: '/wallet', label: 'My cards', icon: CreditCard, tab: 'Cards' },
  { path: '/wallet/trips', label: 'Trips', icon: RouteIcon, tab: 'Trips' },
  { path: '/wallet/discount', label: 'Student & senior', icon: GraduationCap, tab: 'Discount' },
];

export function WalletArea() {
  return (
    <Routes>
      <Route element={<AreaLayout name="Wallet" links={LINKS} />}>
        <Route index element={<Cards />} />
        <Route path="trips" element={<Trips />} />
        <Route path="discount" element={<Discount />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
