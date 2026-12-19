/** The EkTap mark: contactless waves in a blue circle, as on the conductor app's icon. */
export function Logo({
  className = 'size-9',
  tone = 'theme',
}: {
  className?: string;
  /** onBrand: white waves for use on the fixed blue card. */
  tone?: 'theme' | 'onBrand';
}) {
  const onBrand = tone === 'onBrand';
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
      {!onBrand && <circle cx="20" cy="20" r="20" className="fill-primary-container" />}
      <g
        fill="none"
        strokeLinecap="round"
        strokeWidth="3"
        className={onBrand ? 'stroke-white' : 'stroke-on-primary-container'}
      >
        <path d="M14 16.5a5 5 0 0 1 0 7" />
        <path d="M19 13a10 10 0 0 1 0 14" />
        <path d="M24 9.5a15 15 0 0 1 0 21" />
      </g>
    </svg>
  );
}
