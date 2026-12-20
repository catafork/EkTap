import { Download } from 'lucide-react';
import { APP_DOWNLOAD_URL, APP_VERSION } from '@/appDownload';
import { Button } from '@/components/Button';
import { formatNumber, useLang } from '@/i18n/lang';

export function Reader() {
  const lang = useLang();
  const ne = lang === 'ne';
  const version = formatNumber(APP_VERSION.slice(1), lang);

  return (
    <div className="pt-3 lg:pt-6">
      <title>{ne ? 'चालकका लागि · EkTap' : 'For drivers · EkTap'}</title>
      <div className="sign max-w-2xl space-y-6 px-6 py-8 sm:p-10">
        <h1 className="lettering-hero text-balance">
          {ne ? 'तपाईंको फोनले भाडा लिन्छ' : 'Your phone takes the fares'}
        </h1>
        <p className="max-w-md text-lg text-muted-foreground">
          {ne
            ? 'यसले बाटोको दूरी नाप्छ, प्रत्येक भाडा हिसाब गर्छ, र नेटवर्कबिना पनि दिनभर चल्छ। प्रत्येक सिंकमा तपाईंको हिस्सा अद्यावधिक हुन्छ।'
            : 'It measures the road, works out each fare, and keeps going all day without signal. Your share updates at each sync.'}
        </p>
        <div>
          <Button asChild size="xl">
            <a href={APP_DOWNLOAD_URL}>
              <Download />
              {ne ? 'एप डाउनलोड गर्नुहोस्' : 'Download the app'}
            </a>
          </Button>
          <p className="mt-3 text-sm text-muted-foreground">
            {ne
              ? `संस्करण ${version}। एनएफसी भएको एन्ड्रोइड ८ वा नयाँ।`
              : `Version ${version}. Android 8 or newer, with NFC.`}
          </p>
        </div>
      </div>
    </div>
  );
}
