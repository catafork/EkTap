/**
 * The EkTap mark: one ride. A dot where you tap on, a ring where you tap off, and the
 * road between them. The same drawing is in public/icon.svg.
 */
export function Logo({
  className = 'size-9',
  tone = 'theme',
}: {
  className?: string;
  /** onBrand: without its own green square, for a surface that is dark already. */
  tone?: 'theme' | 'onBrand';
}) {
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden="true">
      {tone === 'theme' && <rect width="40" height="40" rx="10" className="fill-brand" />}
      <path
        d="M11 29V22a5 5 0 0 1 5-5h8a5 5 0 0 0 5-5"
        fill="none"
        stroke="white"
        strokeWidth="4"
        strokeLinecap="round"
      />
      <circle cx="11" cy="29" r="4.5" fill="white" />
      <circle cx="29" cy="11" r="4.5" className="fill-brand" stroke="white" strokeWidth="3.5" />
    </svg>
  );
}
