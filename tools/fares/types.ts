export type FareLabel = 'OFFICIAL' | 'CALCULATED' | 'ESTIMATED';

export type FareSlab = {
  upToKm: number;
  farePaisa: number;
};

export type DotmRoute = {
  id: number;
  origin: string;
  destination: string;
  route: string;
  distanceKm: number;
  distanceMetres: number;
  oldFarePaisa: number;
  normalFarePaisa: number;
  deluxeFarePaisa: number;
  superDeluxeFarePaisa: number;
};

export type DotmCargoRoute = {
  id: number;
  origin: string;
  destination: string;
  teraiMetres: number;
  hillyMetres: number;
  maxFarePaisa: number;
};

export type DotmNotice = {
  title: string;
  url: string;
  dateText: string | null;
  pdfUrl: string | null;
};

export type DotmSnapshot = {
  fetchedAt: string;
  sourceUrl: string;
  notice: DotmNotice | null;
  checksum: string;
  passengerRoutes: DotmRoute[];
  cargoRoutes: DotmCargoRoute[];
};

export type KoshiRoute = {
  id: number;
  origin: string;
  destination: string;
  route: string;
  distanceKm: number;
  oldFareRupees: number;
  fareRupees: number;
  farePaisa: number;
  terrain: 'TERAI' | 'MIXED' | 'HILLY';
  confirmed: boolean;
  note?: string;
};

export type KoshiJeepRoute = {
  id: number;
  corridor: 'MECHI' | 'KOSHI';
  route: string;
  distanceKm: number;
  oldFareRupees: number;
  fareRupees: number;
  farePaisa: number;
};

export type KoshiDataFile = {
  region: 'KOSHI';
  noticeTitle: string;
  noticeUrl: string;
  pdfUrl: string;
  noticeDateBs: string;
  priorNoticeDateBs: string;
  dotmAdjustmentDateBs: string;
  fuelPriceRupeesPerLitre: number;
  reductionPercent: number;
  minimumFareRupees: number | null;
  deluxeMultiplierPercent: number;
  superDeluxeMultiplierPercent: number | null;
  concessionPercentStated: boolean;
  perKmTenThousandths: {
    localUpTo35Km: number;
    teraiMedium35To250Km: number;
    teraiLongAbove250Km: number;
    chure: number;
    hilly: number;
    jeepTerai: number;
    jeepHilly: number;
  };
  unconfirmed: string[];
  routes: KoshiRoute[];
  jeepRoutes: KoshiJeepRoute[];
};

export type ProposedFareTable = {
  id: string;
  region: string;
  title: string;
  label: FareLabel;
  effectiveFrom: string;
  noticeDate: string;
  noticeUrl: string;
  pdfUrl: string | null;
  slabs: FareSlab[];
  aboveTopSlabPaisa: number;
  notes: string[];
  unconfirmed: string[];
};

export type ProposalsFile = {
  generatedAt: string;
  sourceNoticeCount: number;
  proposals: ProposedFareTable[];
};
