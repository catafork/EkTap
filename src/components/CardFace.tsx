import type { Tier } from '../../shared/cardRecord';
import { cardNumber, lastDay, rupees, tierName } from '@/format';
import { Logo } from '@/Logo';

const WIDTH = 340;
const HEIGHT = 214;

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
    let y = 40 + index * 55 + next() * 40;
    const points = [[x, y]];
    const stops: [number, number][] = [];
    while (x < WIDTH + 10) {
      const level = 40 + next() * 70;
      x += level;
      points.push([x, y]);
      stops.push([x - level / 2, y]);
      const drop = (next() > 0.5 ? 1 : -1) * (18 + next() * 34);
      const turned = y + drop < 14 || y + drop > HEIGHT - 14 ? -drop : drop;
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
      className="absolute inset-0 size-full"
      aria-hidden="true"
    >
      {lines.map(({ d, stops }, index) => (
        <g key={index} opacity={[0.3, 0.18, 0.12][index]}>
          <path d={d} fill="none" stroke="white" strokeWidth="5" strokeLinejoin="round" />
          {stops.map(([x, y]) => (
            <circle key={`${x}`} cx={x} cy={y} r="5.5" fill="#0a4d38" stroke="white" strokeWidth="3" />
          ))}
        </g>
      ))}
    </svg>
  );
}

/** A card as it is to its holder: whose fare it gets, and what is on it. */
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
  return (
    <div
      className={`relative isolate flex aspect-[1.586] w-full max-w-md flex-col justify-between overflow-hidden rounded-3xl p-5 text-white ${
        blocked ? 'bg-[#4b5350]' : 'bg-[#0a5c42]'
      }`}
    >
      <RouteArt uid={uid} />
      <div className="relative flex items-start justify-between">
        <span className="flex items-center gap-2 font-display text-lg font-bold">
          <Logo tone="onBrand" className="size-7" />
          EkTap
        </span>
        <span className="rounded-full bg-black/35 px-3 py-1 text-xs font-semibold">
          {blocked ? 'Blocked' : tierName(tier)}
        </span>
      </div>
      <div className="relative">
        <p className="font-display text-3xl font-bold tabular-nums">{rupees(balancePaisa)}</p>
        <p className="mt-1 flex flex-wrap justify-between gap-x-4 text-sm text-white">
          <span className="font-mono tracking-wide">{cardNumber(uid)}</span>
          {(tier === 'STUDENT' || tier === 'SENIOR') && !blocked && (
            <span>until {lastDay(tierExpiry)}</span>
          )}
        </p>
      </div>
    </div>
  );
}
