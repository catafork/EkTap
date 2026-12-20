import type { FareSlab } from '../../shared/fares';

export type ProposalLabel = 'OFFICIAL' | 'CALCULATED' | 'ESTIMATED';

export type FareProposal = {
  id: string;
  region: string;
  title: string;
  label: ProposalLabel;
  effectiveFrom: string;
  noticeDate: string;
  noticeUrl: string;
  pdfUrl: string | null;
  slabs: FareSlab[];
  aboveTopSlabPaisa: number;
  notes: string[];
  unconfirmed: string[];
};

export const FARE_PROPOSALS_GENERATED_AT = "2026-12-20T01:28:46.976Z";

export const FARE_PROPOSALS: readonly FareProposal[] = [
  {
    "id": "koshi-local-2083-03-23",
    "region": "KOSHI_LOCAL",
    "title": "Koshi local buses (1 to 35 km)",
    "label": "CALCULATED",
    "effectiveFrom": "2026-12-21T00:00:00.000Z",
    "noticeDate": "2083/03/23 BS",
    "noticeUrl": "https://moial.koshi.gov.np/content/647/very-important-notice-of-the-ministry-of/",
    "pdfUrl": "https://giwmscdnone.gov.np/media/pdf_upload/jaruri%20suchana_k8vffbm.pdf",
    "slabs": [
      {
        "upToKm": 1,
        "farePaisa": 400
      },
      {
        "upToKm": 2,
        "farePaisa": 700
      },
      {
        "upToKm": 3,
        "farePaisa": 1100
      },
      {
        "upToKm": 4,
        "farePaisa": 1500
      },
      {
        "upToKm": 5,
        "farePaisa": 1900
      },
      {
        "upToKm": 6,
        "farePaisa": 2200
      },
      {
        "upToKm": 7,
        "farePaisa": 2600
      },
      {
        "upToKm": 8,
        "farePaisa": 3000
      },
      {
        "upToKm": 9,
        "farePaisa": 3300
      },
      {
        "upToKm": 10,
        "farePaisa": 3700
      },
      {
        "upToKm": 11,
        "farePaisa": 4100
      },
      {
        "upToKm": 12,
        "farePaisa": 4500
      },
      {
        "upToKm": 13,
        "farePaisa": 4800
      },
      {
        "upToKm": 14,
        "farePaisa": 5200
      },
      {
        "upToKm": 15,
        "farePaisa": 5600
      },
      {
        "upToKm": 16,
        "farePaisa": 5900
      },
      {
        "upToKm": 17,
        "farePaisa": 6300
      },
      {
        "upToKm": 18,
        "farePaisa": 6700
      },
      {
        "upToKm": 19,
        "farePaisa": 7100
      },
      {
        "upToKm": 20,
        "farePaisa": 7400
      },
      {
        "upToKm": 21,
        "farePaisa": 7800
      },
      {
        "upToKm": 22,
        "farePaisa": 8200
      },
      {
        "upToKm": 23,
        "farePaisa": 8500
      },
      {
        "upToKm": 24,
        "farePaisa": 8900
      },
      {
        "upToKm": 25,
        "farePaisa": 9300
      },
      {
        "upToKm": 26,
        "farePaisa": 9700
      },
      {
        "upToKm": 27,
        "farePaisa": 10000
      },
      {
        "upToKm": 28,
        "farePaisa": 10400
      },
      {
        "upToKm": 29,
        "farePaisa": 10800
      },
      {
        "upToKm": 30,
        "farePaisa": 11100
      },
      {
        "upToKm": 31,
        "farePaisa": 11500
      },
      {
        "upToKm": 32,
        "farePaisa": 11900
      },
      {
        "upToKm": 33,
        "farePaisa": 12300
      },
      {
        "upToKm": 34,
        "farePaisa": 12600
      },
      {
        "upToKm": 35,
        "farePaisa": 13000
      }
    ],
    "aboveTopSlabPaisa": 13000,
    "notes": [
      "One slab per km using the official Koshi 2083/03/23 local rate of Rs 3.7120/km rounded to whole rupees.",
      "No minimum short-hop fare is printed in the PDF, so confirm 1 to 5 km charges with Koshi MOIAL before going live.",
      "aboveTopSlabPaisa is set to the 35 km cap (Rs 130) because the current backend schema requires a flat value above slab 35; routes past 35 km should use Rs 3.6117/km."
    ],
    "unconfirmed": [
      "Minimum fare for Koshi local buses is not stated in the 2083/03/23 PDF.",
      "Exact concession percentages for students and seniors are not printed in the Koshi PDF.",
      "Backend currently cannot express a continuing per-km rate above 35 km."
    ]
  },
  {
    "id": "koshi-biratnagar-dharan-2083-03-23",
    "region": "KOSHI_BIRATNAGAR_DHARAN",
    "title": "Biratnagar to Dharan (41 km)",
    "label": "CALCULATED",
    "effectiveFrom": "2026-12-21T00:00:00.000Z",
    "noticeDate": "2083/03/23 BS",
    "noticeUrl": "https://moial.koshi.gov.np/content/647/very-important-notice-of-the-ministry-of/",
    "pdfUrl": "https://giwmscdnone.gov.np/media/pdf_upload/jaruri%20suchana_k8vffbm.pdf",
    "slabs": [
      {
        "upToKm": 1,
        "farePaisa": 400
      },
      {
        "upToKm": 2,
        "farePaisa": 700
      },
      {
        "upToKm": 3,
        "farePaisa": 1100
      },
      {
        "upToKm": 4,
        "farePaisa": 1500
      },
      {
        "upToKm": 5,
        "farePaisa": 1900
      },
      {
        "upToKm": 6,
        "farePaisa": 2200
      },
      {
        "upToKm": 7,
        "farePaisa": 2600
      },
      {
        "upToKm": 8,
        "farePaisa": 3000
      },
      {
        "upToKm": 9,
        "farePaisa": 3300
      },
      {
        "upToKm": 10,
        "farePaisa": 3700
      },
      {
        "upToKm": 11,
        "farePaisa": 4100
      },
      {
        "upToKm": 12,
        "farePaisa": 4500
      },
      {
        "upToKm": 13,
        "farePaisa": 4800
      },
      {
        "upToKm": 14,
        "farePaisa": 5200
      },
      {
        "upToKm": 15,
        "farePaisa": 5600
      },
      {
        "upToKm": 16,
        "farePaisa": 5900
      },
      {
        "upToKm": 17,
        "farePaisa": 6300
      },
      {
        "upToKm": 18,
        "farePaisa": 6700
      },
      {
        "upToKm": 19,
        "farePaisa": 7100
      },
      {
        "upToKm": 20,
        "farePaisa": 7400
      },
      {
        "upToKm": 21,
        "farePaisa": 7800
      },
      {
        "upToKm": 22,
        "farePaisa": 8200
      },
      {
        "upToKm": 23,
        "farePaisa": 8500
      },
      {
        "upToKm": 24,
        "farePaisa": 8900
      },
      {
        "upToKm": 25,
        "farePaisa": 9300
      },
      {
        "upToKm": 26,
        "farePaisa": 9700
      },
      {
        "upToKm": 27,
        "farePaisa": 10000
      },
      {
        "upToKm": 28,
        "farePaisa": 10400
      },
      {
        "upToKm": 29,
        "farePaisa": 10800
      },
      {
        "upToKm": 30,
        "farePaisa": 11100
      },
      {
        "upToKm": 31,
        "farePaisa": 11500
      },
      {
        "upToKm": 32,
        "farePaisa": 11900
      },
      {
        "upToKm": 33,
        "farePaisa": 12300
      },
      {
        "upToKm": 34,
        "farePaisa": 12600
      },
      {
        "upToKm": 35,
        "farePaisa": 13000
      },
      {
        "upToKm": 36,
        "farePaisa": 13000
      },
      {
        "upToKm": 37,
        "farePaisa": 13400
      },
      {
        "upToKm": 38,
        "farePaisa": 13700
      },
      {
        "upToKm": 39,
        "farePaisa": 14100
      },
      {
        "upToKm": 40,
        "farePaisa": 14400
      },
      {
        "upToKm": 41,
        "farePaisa": 14900
      }
    ],
    "aboveTopSlabPaisa": 14900,
    "notes": [
      "Only the full 41 km fare (Rs 149) is printed in the notice (Koshi 2083/03/23 PDF row 43, old Rs 152).",
      "Slabs from 1 to 40 km are calculated from Koshi official per-km rates (Rs 3.7120/km up to 35 km, Rs 3.6117/km from 36 to 40 km) rounded to whole rupees.",
      "Full 41 km distance and above costs exactly Rs 149 (14900 paisa). Applies identically in reverse (Dharan to Biratnagar). Deluxe adds 20% only with VFTC bluebook certification."
    ],
    "unconfirmed": [
      "Only the full 41 km fare is printed in the official notice; intermediate 1 to 40 km fares are calculated from per-km rates.",
      "Minimum fare for short hops (1 to 5 km) is not printed in the Koshi 2083/03/23 PDF.",
      "Super Deluxe (+44%) is not stated in the Koshi 2083/03/23 notice."
    ]
  }
];
