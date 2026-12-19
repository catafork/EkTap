import type { Tier } from '../../shared/cardRecord';
import { cardNumber } from '@/format';
import { useLocale } from '@/i18n/lang';
import { Logo } from '@/Logo';

/** The map is drawn on the upper part of the card only, so that no line runs behind the figures. */
const WIDTH = 340;
const HEIGHT = 104;

/** Numbers from 0 to 1 that are always the same for the same card. */
function numbersOf(uid: string): () => number {
  let state = [...uid].reduce((sum, letter) => (sum * 31 + letter.charCodeAt(0)) >>> 0, 7);
  return () => {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    return state / 2 ** 32;
  };
}

/**
 * A route map of its own for every card, drawn from its number, so that two cards are
 * told apart at a glance. Lines run level or at 45 degrees, as on a transit map.
 */
function RouteArt({ uid }: { uid: string }) {
  const next = numbersOf(uid);
  const lines = [0, 1, 2].map((index) => {
    let x = -10;
    let y = 18 + index * 28 + next() * 14;
    const points = [[x, y]];
    const stops: [number, number][] = [];
    while (x < WIDTH + 10) {
      const level = 40 + next() * 70;
      x += level;
      points.push([x, y]);
      stops.push([x - level / 2, y]);
      const drop = (next() > 0.5 ? 1 : -1) * (12 + next() * 22);
      const turned = y + drop < 10 || y + drop > HEIGHT - 10 ? -drop : drop;
      x += Math.abs(turned);
      y += turned;
      points.push([x, y]);
    }
    return { d: `M${points.map((point) => point.join(' ')).join('L')}`, stops };
  });
  return (
    <svg
      viewBox={`0 0 ${WIDTH} ${HEIGHT}`}
      preserveAspectRatio="xMidYMid slice"
      className="absolute inset-x-0 top-0 h-1/2 w-full"
      aria-hidden="true"
    >
      {lines.map(({ d, stops }, index) => (
        <g key={index} opacity={[0.42, 0.26, 0.16][index]}>
          <path d={d} fill="none" stroke="white" strokeWidth="5" strokeLinejoin="round" />
          {stops.map(([x, y]) => (
            <circle key={`${x}`} cx={x} cy={y} r="5.5" className="fill-sign" stroke="white" strokeWidth="3" />
          ))}
        </g>
      ))}
    </svg>
  );
}

/** A card as it is to its holder: a number plate with whose fare it gets, and what is on it. */
export function CardFace({
  uid,
  tier,
  tierExpiry,
  balancePaisa,
  blocked,
}: {
  uid: string;
  tier: Tier;
  tierExpiry: string;
  balancePaisa: number;
  blocked: boolean;
}) {
  const { t, money, lastDay, tierName } = useLocale();
  return (
    <div className="sign flex aspect-[1.586] w-full max-w-md flex-col justify-between overflow-hidden p-5 sm:p-6">
      {!blocked && <RouteArt uid={uid} />}
      <div className="relative flex items-start justify-between">
        <span className="flex items-center gap-2 font-display text-lg font-bold">
          <Logo tone="onBrand" className="size-7" />
          EkTap
        </span>
        <span
          className={`rounded-md px-2.5 py-1 text-xs font-bold ${
            blocked ? 'bg-warning text-warning-foreground' : 'bg-white text-black'
          }`}
        >
          {blocked ? t('Blocked', 'ब्लक') : tierName(tier)}
        </span>
      </div>
      <div className="relative">
        <p className="lettering-figure">{money(balancePaisa)}</p>
        <p className="mt-2 flex flex-wrap justify-between gap-x-4 text-sm">
          <span className="font-mono tracking-wide">{cardNumber(uid)}</span>
          {(tier === 'STUDENT' || tier === 'SENIOR') && !blocked && (
            <span>{t(`until ${lastDay(tierExpiry)}`, `${lastDay(tierExpiry)} सम्म`)}</span>
          )}
        </p>
      </div>
    </div>
  );
}
