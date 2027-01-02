/** The Q-Lock mark: a padlock whose keyhole tail makes it a Q. Plain SVG attributes, so next/og can draw it too. */
export function Mark({ size, color = "#8cd4ff", ground = "#090a0c" }: { size: number; color?: string; ground?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true" focusable="false">
      <path d="M20 30 V20 a12 12 0 0 1 24 0 V30" fill="none" stroke={color} strokeWidth="6" strokeLinecap="round" />
      <rect x="10" y="26" width="44" height="34" rx="10" fill={color} />
      <circle cx="31" cy="42" r="8" fill="none" stroke={ground} strokeWidth="5" />
      <path d="M35 46 L42 53" stroke={ground} strokeWidth="5" strokeLinecap="round" />
    </svg>
  );
}
