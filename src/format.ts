import { PAISA_PER_RUPEE, rupeesToPaisa } from '../shared/money';
import { addDays, nepalDayStart } from '../shared/nepalTime';
import { nepaliDigits } from '../shared/nepali';
import type { Lang } from './i18n/lang';

/** Shown in Nepal time wherever the browser is. */
const TIME_ZONE = 'Asia/Kathmandu';

const rupeeFormat = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });

/** Paisa as rupees for display, e.g. 123450 → "Rs 1,234.50". The only place paisa become rupees. */
export function rupees(paisa: number): string {
  const size = Math.abs(paisa) / PAISA_PER_RUPEE;
  const text = Number.isInteger(size)
    ? rupeeFormat.format(size)
    : size.toLocaleString('en-IN', { minimumFractionDigits: 2 });
  return `${paisa < 0 ? '-' : ''}Rs ${text}`;
}

/** The months in Nepali. Chrome does not know them. */
const MONTHS_NE: Record<string, string> = {
  Jan: 'जनवरी',
  Feb: 'फेब्रुअरी',
  Mar: 'मार्च',
  Apr: 'अप्रिल',
  May: 'मे',
  Jun: 'जुन',
  Jul: 'जुलाई',
  Aug: 'अगस्ट',
  Sep: 'सेप्टेम्बर',
  Sept: 'सेप्टेम्बर',
  Oct: 'अक्टोबर',
  Nov: 'नोभेम्बर',
  Dec: 'डिसेम्बर',
};

/** A date format that can be written in either language. */
function dateFormat(options: Intl.DateTimeFormatOptions) {
  const format = new Intl.DateTimeFormat('en-GB', { timeZone: TIME_ZONE, ...options });
  return (iso: string, lang: Lang): string => {
    const date = new Date(iso);
    if (lang === 'en') return format.format(date);
    const parts = format
      .formatToParts(date)
      .map(({ type, value }) => (type === 'month' ? MONTHS_NE[value] : value));
    return nepaliDigits(parts.join(''));
  };
}

const writeDateTime = dateFormat({
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function dateTime(iso: string, lang: Lang = 'en'): string {
  return writeDateTime(iso, lang);
}

const writeDay = dateFormat({ day: 'numeric', month: 'short' });

export function day(iso: string, lang: Lang = 'en'): string {
  return writeDay(iso, lang);
}

/** A card number in groups of four, as printed: 04DE 0000 0000 0001. */
export function cardNumber(number: string): string {
  return number.replace(/(.{4})(?=.)/g, '$1 ');
}

export function km(metres: number | null): string {
  return metres === null ? '—' : `${(metres / 1000).toFixed(1)} km`;
}

/** A fare region like KATHMANDU_VALLEY, as "Kathmandu Valley". */
export function regionName(region: string): string {
  return region
    .toLowerCase()
    .replace(/(^|_)(.)/g, (_match, gap: string, letter: string) => (gap && ' ') + letter.toUpperCase());
}

const TIER_NAMES: Record<string, Record<Lang, string>> = {
  REGULAR: { en: 'Regular', ne: 'साधारण' },
  STUDENT: { en: 'Student', ne: 'विद्यार्थी' },
  SENIOR: { en: 'Senior', ne: 'ज्येष्ठ नागरिक' },
  TOURIST: { en: 'Tourist', ne: 'पर्यटक' },
};

export function tierName(tier: string, lang: Lang = 'en'): string {
  return TIER_NAMES[tier]?.[lang] ?? tier;
}

/** Paisa from what someone typed in rupees. */
export function paisaFrom(rupeesText: string): number {
  return rupeesToPaisa(Number(rupeesText));
}

const writeFullDate = dateFormat({ day: 'numeric', month: 'short', year: 'numeric' });

export function fullDate(iso: string, lang: Lang = 'en'): string {
  return writeFullDate(iso, lang);
}

/** The last day something is valid, for an expiry that is the first moment after it. */
export function lastDay(expiry: string, lang: Lang = 'en'): string {
  return fullDate(new Date(Date.parse(expiry) - 1).toISOString(), lang);
}

/** A Nepal day like 2026-12-19, as "19 Dec". */
export function dayOf(date: string, lang: Lang = 'en'): string {
  return day(`${date}T12:00:00+05:45`, lang);
}

/** A month like 2026-12, as "December 2026". */
export function monthOf(month: string): string {
  return new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric' }).format(
    new Date(`${month}-15T12:00:00`),
  );
}

/** The last moment of a chosen date in Nepal, as the API takes it: the start of the next day. */
export function endOfDay(date: string): string {
  return nepalDayStart(addDays(date, 1))!.toISOString();
}

export function count(number: number, one: string, many = `${one}s`): string {
  return `${number} ${number === 1 ? one : many}`;
}
