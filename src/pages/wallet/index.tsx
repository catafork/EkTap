import { CreditCard, GraduationCap, Route as RouteIcon } from 'lucide-react';
import { Route, Routes } from 'react-router';
import { AreaLayout } from '@/components/AreaLayout';
import { NotFound } from '@/components/kit';
import { useLocale } from '@/i18n/lang';
import { Cards } from './Cards';
import { Discount } from './Discount';
import { LinkCard } from './LinkCard';
import { Trips } from './Trips';

export function WalletArea() {
  const { t } = useLocale();
  const links = [
    {
      path: '/wallet',
      label: t('My cards', 'मेरा कार्डहरू'),
      icon: CreditCard,
      tab: t('Cards', 'कार्ड'),
    },
    {
      path: '/wallet/trips',
      label: t('Trips', 'यात्राहरू'),
      icon: RouteIcon,
      tab: t('Trips', 'यात्रा'),
    },
    {
      path: '/wallet/discount',
      label: t('Student & senior', 'विद्यार्थी र ज्येष्ठ'),
      icon: GraduationCap,
      tab: t('Discount', 'छुट'),
    },
  ];
  return (
    <Routes>
      <Route element={<AreaLayout name={t('Wallet', 'वालेट')} links={links} />}>
        <Route index element={<Cards />} />
        <Route path="trips" element={<Trips />} />
        <Route path="discount" element={<Discount />} />
        <Route path="link" element={<LinkCard />} />
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
}
