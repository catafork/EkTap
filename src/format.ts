import { PAISA_PER_RUPEE } from '../shared/money';

/** Shown in Nepal time wherever the browser is. */
const TIME_ZONE = 'Asia/Kathmandu';

const rupeeFormat = new Intl.NumberFormat('en-IN', { maximumFractionDigits: 2 });

/** Paisa as rupees for display, e.g. 123450 → "Rs 1,234.50". The only place paisa become rupees. */
export function rupees(paisa: number): string {
  const whole = paisa % PAISA_PER_RUPEE === 0;
  const text = whole
    ? rupeeFormat.format(paisa / PAISA_PER_RUPEE)
    : (paisa / PAISA_PER_RUPEE).toLocaleString('en-IN', { minimumFractionDigits: 2 });
  return `Rs ${text}`;
}

const dateTimeFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

export function dateTime(iso: string): string {
  return dateTimeFormat.format(new Date(iso));
}

const dayFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: TIME_ZONE,
  day: 'numeric',
  month: 'short',
});

export function day(iso: string): string {
  return dayFormat.format(new Date(iso));
}

/** A card number in groups of four, as printed: 04DE 0000 0000 0001. */
export function cardNumber(number: string): string {
  return number.replace(/(.{4})(?=.)/g, '$1 ');
}

export function km(metres: number | null): string {
  return metres === null ? '—' : `${(metres / 1000).toFixed(1)} km`;
}

const TIER_NAMES: Record<string, string> = {
  REGULAR: 'Regular',
  STUDENT: 'Student',
  SENIOR: 'Senior',
  TOURIST: 'Tourist',
};

export function tierName(tier: string): string {
  return TIER_NAMES[tier] ?? tier;
}
