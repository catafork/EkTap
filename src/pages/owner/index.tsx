import { Banknote, Bus, LayoutDashboard, MapPinned, Percent, Route as RouteIcon, Users } from 'lucide-react';
import { Route, Routes } from 'react-router';
import { AreaLayout } from '@/components/AreaLayout';
import { NotFound } from '@/components/kit';
import { PayoutList, PayoutStatement } from '@/components/Payouts';
import { useLocale } from '@/i18n/lang';
import { Demo } from './Demo';
import { Drivers } from './Drivers';
import { Overview } from './Overview';
import { Split } from './Split';
import { Trips } from './Trips';
import { Vehicles } from './Vehicles';

export function OwnerArea() {
  const { t } = useLocale();
  const links = [
    {
      path: '/owner',
      label: t('Overview', 'सारांश'),
      icon: LayoutDashboard,
      tab: t('Overview', 'सारांश'),
    },
    {
      path: '/owner/demo',
      label: t('Move a bus', 'बस सार्नुहोस्'),
      icon: MapPinned,
      tab: t('Map', 'नक्सा'),
    },
    {
      path: '/owner/trips',
      label: t('Trips', 'यात्राहरू'),
      icon: RouteIcon,
      tab: t('Trips', 'यात्रा'),
    },
    { path: '/owner/buses', label: t('Buses', 'बसहरू'), icon: Bus, tab: t('Buses', 'बस') },
    {
      path: '/owner/drivers',
      label: t('Drivers & phones', 'चालक र फोन'),
      icon: Users,
    },
    { path: '/owner/split', label: t('Split & lease', 'बाँडफाँट र ठेक्का'), icon: Percent },
    { path: '/owner/payouts', label: t('Payouts', 'भुक्तानी'), icon: Banknote },
  ];
  return (
    <Routes>
      <Route element={<AreaLayout name={t('My buses', 'मेरा बसहरू')} links={links} />}>
        <Route index element={<Overview />} />
        <Route path="trips" element={<Trips />} />
        <Route path="buses" element={<Vehicles />} />
        <Route path="drivers" element={<Drivers />} />
        <Route path="split" element={<Split />} />
        <Route path="payouts" element={<PayoutList area="owner" />} />
        <Route path="payouts/:id" element={<PayoutStatement area="owner" />} />
        <Route path="demo" element={<Demo />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
