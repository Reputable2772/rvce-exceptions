/**
 * Subtle decorative globe watermark placed behind page headers (pointer-events-none).
 */
export function PageHeaderGlobe() {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 360 120"
      className="pointer-events-none absolute right-0 top-0 h-28 w-72 text-[#1769AA]/12 select-none hidden sm:block"
    >
      <circle cx="240" cy="85" r="78" fill="currentColor" fillOpacity="0.35" />
      <ellipse cx="240" cy="85" rx="78" ry="26" fill="none" stroke="currentColor" strokeWidth="1" />
      <ellipse cx="240" cy="85" rx="38" ry="78" fill="none" stroke="currentColor" strokeWidth="1" />
      <line x1="162" y1="85" x2="318" y2="85" stroke="currentColor" strokeWidth="1" />
      <circle cx="205" cy="60" r="3" fill="#1769AA" fillOpacity="0.45" />
      <circle cx="268" cy="52" r="3" fill="#1769AA" fillOpacity="0.45" />
      <circle cx="244" cy="95" r="2.5" fill="#1769AA" fillOpacity="0.45" />
    </svg>
  );
}
