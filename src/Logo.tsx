/** The EkTap mark: contactless waves on a blue tile, as on the apps' icons. */
export function Logo({
  className = 'size-9',
  tone = 'theme',
}: {
  className?: string;
  /** onBrand: white waves only, for use on the blue card. */
  tone?: 'theme' | 'onBrand';
}) {
  const onBrand = tone === 'onBrand';
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
      {!onBrand && (
        <>
          <defs>
            <linearGradient id="ektap-logo" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0" stopColor="#0b57d0" />
              <stop offset="1" stopColor="#4c8df6" />
            </linearGradient>
          </defs>
          <rect width="40" height="40" rx="11" fill="url(#ektap-logo)" />
        </>
      )}
      <g fill="none" strokeLinecap="round" strokeWidth="3" className="stroke-white">
        <path d="M14 16.5a5 5 0 0 1 0 7" />
        <path d="M19 13a10 10 0 0 1 0 14" />
        <path d="M24 9.5a15 15 0 0 1 0 21" />
      </g>
    </svg>
  );
}
