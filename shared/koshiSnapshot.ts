import type { DotmBusClass, DotmNotice, DotmPassengerRoute } from './dotm.js';
import { roundToNearestRupee } from './money.js';

export const KOSHI_NOTICE_URL =
  'https://moial.koshi.gov.np/content/647/very-important-notice-of-the-ministry-of/';
export const KOSHI_PDF_URL =
  'https://giwmscdnone.gov.np/media/pdf_upload/jaruri%20suchana_k8vffbm.pdf';
export const KOSHI_EFFECTIVE_BS = '2083/03/23';

export const KOSHI_NOTICE: DotmNotice = {
  title:
    'कोशी प्रदेशभित्र सञ्चालन हुने सार्वजनिक यात्रुबाहक सवारी साधनको भाडादर समायोजन (२०८३।०३।२३)',
  path: '/content/647/very-important-notice-of-the-ministry-of/',
  url: KOSHI_NOTICE_URL,
  pdfUrl: KOSHI_PDF_URL,
};

export const KOSHI_PER_KM_TEN_THOUSANDTHS = {
  localUpTo35Km: 37120,
  teraiMedium35To250Km: 36117,
  teraiLongAbove250Km: 35327,
  chure: 38891,
  hilly: 57835,
  jeepTerai: 48940,
  jeepHilly: 76269,
} as const;

export const KOSHI_DELUXE_PERCENT = 120;
export const KOSHI_SUPER_DELUXE_PERCENT = 144;

export type KoshiTerrain = 'TERAI' | 'CHURE' | 'HILLY';

export function koshiBaseRateTenThousandths(distanceMetres: number, terrain: KoshiTerrain): number {
  if (terrain === 'HILLY') return KOSHI_PER_KM_TEN_THOUSANDTHS.hilly;
  if (terrain === 'CHURE') return KOSHI_PER_KM_TEN_THOUSANDTHS.chure;
  if (distanceMetres <= 35_000) return KOSHI_PER_KM_TEN_THOUSANDTHS.localUpTo35Km;
  if (distanceMetres <= 250_000) return KOSHI_PER_KM_TEN_THOUSANDTHS.teraiMedium35To250Km;
  return KOSHI_PER_KM_TEN_THOUSANDTHS.teraiLongAbove250Km;
}

export function koshiStatutoryFarePaisa(
  distanceMetres: number,
  terrain: KoshiTerrain,
  busClass: DotmBusClass,
): { farePaisa: number; ratePerKmPaisa: number; rateTenThousandths: number } {
  if (!Number.isFinite(distanceMetres) || distanceMetres <= 0) {
    return { farePaisa: 0, ratePerKmPaisa: 0, rateTenThousandths: 0 };
  }
  const rateTenThousandths = koshiBaseRateTenThousandths(distanceMetres, terrain);
  const normalPaisa = roundToNearestRupee(Math.round((distanceMetres * rateTenThousandths) / 100_000));
  const percent =
    busClass === 'DELUXE'
      ? KOSHI_DELUXE_PERCENT
      : busClass === 'SUPER_DELUXE'
        ? KOSHI_SUPER_DELUXE_PERCENT
        : 100;
  return {
    farePaisa: roundToNearestRupee(Math.round((normalPaisa * percent) / 100)),
    ratePerKmPaisa: Math.round(rateTenThousandths / 100),
    rateTenThousandths,
  };
}

const KOSHI_TUPLES: readonly (readonly [number, string, string, string, number, number, number])[] = [
  [1001, 'Ilam', 'Sunmai', 'Ilam-Sunmai', 62, 366, 359],
  [1002, 'Kakadbhitta', 'Itahari', 'Kakadbhitta-Itahari', 93, 343, 336],
  [1003, 'Kakadbhitta', 'Dharan', 'Kakadbhitta-Dharan', 111, 411, 403],
  [1004, 'Kakadbhitta', 'Biratnagar', 'Kakadbhitta-Biratnagar', 116, 429, 421],
  [1005, 'Kakadbhitta', 'Bhadrapur', 'Kakadbhitta-Birtamod-Bhadrapur', 35, 130, 128],
  [1006, 'Dharan', 'Beltar', 'Dharan-Rampur-Beltar', 51, 203, 198],
  [1007, 'Dharan', 'Itahara', 'Dharan-Itahara', 69, 256, 251],
  [1008, 'Dharan', 'Rangeli', 'Dharan-Itahari-Kanepokhari-Rangeli', 62, 229, 225],
  [1009, 'Dharan', 'Bihibare', 'Dharan-Itahari-Dachhikhola-Bihibare', 52, 192, 189],
  [1010, 'Dharan', 'Baklauri', 'Dharan-Itahari-Pakali-Baklauri', 28, 104, 102],
  [1011, 'Dharan', 'Dangischool', 'Dharan-Itahari-Bansbari-Dangischool', 39, 144, 141],
  [1012, 'Dharan', 'Hoklabari', 'Dharan-Itahari-Lakshmimarg-Hoklabari', 50, 186, 182],
  [1013, 'Dharan', 'Inaruwa', 'Dharan-Inaruwa', 38, 144, 141],
  [1014, 'Dharan', 'Dangischool', 'Dharan-Engineering College-Dangischool', 22, 82, 81],
  [1015, 'Dharan', 'Bayarban', 'Dharan-Keroun-Bayarban', 54, 200, 196],
  [1016, 'Dharan', 'Gaighat', 'Dharan-Rampur-Gaighat', 72, 285, 279],
  [1017, 'Dharan', 'Gauriganj', 'Dharan-Gauriganj', 88, 328, 321],
  [1018, 'Dharan', 'Bahuni', 'Dharan-Dangihat-Bahuni', 45, 167, 164],
  [1019, 'Dharan', 'Dewanganj', 'Dharan-Duhabi-Dewanganj', 48, 177, 174],
  [1020, 'Dharan', 'Dhankuta', 'Dharan-Dhankuta', 54, 319, 313],
  [1021, 'Dharan', 'Katari', 'Dharan-Rampur-Katari', 123, 487, 478],
  [1022, 'Dharan', 'Basantapur', 'Dharan-Basantapur', 93, 548, 537],
  [1023, 'Dharan', 'Namjedanda', 'Dharan-Bhedetar-Namjedanda', 23, 137, 134],
  [1024, 'Dharan', 'Madhumalla', 'Dharan-Madhumalla', 62, 229, 225],
  [1025, 'Dharan', 'Letang', 'Dharan-Letang', 49, 181, 177],
  [1026, 'Dharan', 'Pathari', 'Dharan-Shanishchare-Pathari', 51, 189, 185],
  [1027, 'Phidim', 'Taplejung', 'Phidim-Taplejung', 85, 503, 493],
  [1028, 'Biratnagar', 'Itahara', 'Biratnagar-Itahara', 75, 275, 269],
  [1029, 'Biratnagar', 'Rangeli', 'Biratnagar-Itahari-Kanepokhari-Rangeli', 66, 246, 241],
  [1030, 'Biratnagar', 'Bihibare', 'Biratnagar-Itahari-Dachhikhola-Bihibare', 56, 208, 203],
  [1031, 'Biratnagar', 'Baklauri', 'Biratnagar-Itahari-Pakali-Baklauri', 32, 119, 117],
  [1032, 'Biratnagar', 'Dangischool', 'Biratnagar-Itahari-Bansbari-Dangischool', 43, 160, 156],
  [1033, 'Biratnagar', 'Hoklabari', 'Biratnagar-Itahari-Lakshmimarg-Hoklabari', 54, 200, 196],
  [1034, 'Biratnagar', 'Inaruwa', 'Biratnagar-Inaruwa', 43, 160, 156],
  [1035, 'Biratnagar', 'Jante', 'Biratnagar-Kanepokhari-Letang-Jante', 61, 225, 221],
  [1036, 'Biratnagar', 'Kerabari', 'Biratnagar-Kerabari', 45, 167, 164],
  [1037, 'Biratnagar', 'Bayarban', 'Biratnagar-Keroun-Bayarban', 60, 222, 217],
  [1038, 'Biratnagar', 'Goldhap', 'Biratnagar-Goldhap', 114, 422, 413],
  [1039, 'Biratnagar', 'Gauriganj', 'Biratnagar-Gauriganj', 94, 347, 340],
  [1040, 'Biratnagar', 'Bahuni', 'Biratnagar-Dangihat-Bahuni', 51, 190, 186],
  [1041, 'Biratnagar', 'Madhuban', 'Biratnagar-Duhabi-Inaruwa-Madhuban', 39, 144, 141],
  [1042, 'Biratnagar', 'Dewanganj', 'Biratnagar-Duhabi-Dewanganj', 28, 106, 104],
  [1043, 'Biratnagar', 'Dharan', 'Biratnagar-Dharan', 41, 152, 149],
  [1044, 'Biratnagar', 'Bhadrapur', 'Biratnagar-Bhadrapur', 115, 433, 424],
  [1045, 'Biratnagar', 'Madhumalla', 'Biratnagar-Madhumalla', 66, 246, 241],
  [1046, 'Biratnagar', 'Letang', 'Biratnagar-Letang', 54, 200, 196],
  [1047, 'Biratnagar', 'Pathari', 'Biratnagar-Shanishchare-Pathari', 57, 213, 208],
  [1048, 'Birtabazar', 'Gherabari', 'Birtamod-Gherabari', 35, 132, 129],
  [1049, 'Birtabazar', 'Taplejung', 'Birtamod-Taplejung', 240, 1415, 1387],
  [1050, 'Birtabazar', 'Kechana', 'Birtamod-Bhadrapur-Kechana', 39, 144, 141],
  [1051, 'Birtabazar', 'Jhapabazar', 'Birtamod-Surunga-Jhapabazar', 30, 113, 110],
  [1052, 'Birtabazar', 'Madargachi', 'Birtamod-Surunga-Madargachi', 21, 80, 78],
  [1053, 'Birtabazar', 'Ilam', 'Birtamod-Ilam', 84, 495, 485],
  [1054, 'Bhadrapur', 'Dhankuta', 'Bhadrapur-Dhankuta', 164, 727, 712],
  [1055, 'Bhadrapur', 'Dharan', 'Bhadrapur-Dharan', 110, 409, 401],
  [1056, 'Bhadrapur', 'Gauriganj', 'Bhadrapur-Birtamod-Gauriganj', 67, 249, 244],
  [1057, 'Bhadrapur', 'Baghmari', 'Bhadrapur-Birtamod-Baghmari', 55, 204, 200],
  [1058, 'Bhadrapur', 'Rajgadh', 'Bhadrapur-Lakshmipur-Rajgadh', 40, 148, 145],
  [1059, 'Bhadrapur', 'Bahundangi', 'Bhadrapur-Birtamod-Bahundangi', 50, 186, 182],
  [1060, 'Dharan', 'Terhathum', 'Dharan-Basantapur-Terhathum', 119, 701, 687],
  [1061, 'Biratnagar', 'Terhathum', 'Biratnagar-Basantapur-Terhathum', 160, 853, 836],
  [1062, 'Biratnagar', 'Dhankuta', 'Biratnagar-Dhankuta', 95, 471, 462],
  [1063, 'Biratnagar', 'Basantapur', 'Biratnagar-Basantapur', 134, 701, 687],
];

export const KOSHI_PASSENGER_ROUTES: readonly DotmPassengerRoute[] = KOSHI_TUPLES.map(
  ([id, origin, destination, route, km, oldRs, normalRs]) => {
    const normalFarePaisa = normalRs * 100;
    const deluxeFarePaisa = roundToNearestRupee(
      Math.round((normalFarePaisa * KOSHI_DELUXE_PERCENT) / 100),
    );
    const superDeluxeFarePaisa = roundToNearestRupee(
      Math.round((normalFarePaisa * KOSHI_SUPER_DELUXE_PERCENT) / 100),
    );
    return {
      id,
      origin,
      destination,
      route,
      distanceMetres: km * 1000,
      oldFarePaisa: oldRs * 100,
      normalFarePaisa,
      deluxeFarePaisa,
      superDeluxeFarePaisa,
      source: 'KOSHI',
    };
  },
);
