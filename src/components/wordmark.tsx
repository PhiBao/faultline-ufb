// Wordmark + seismograph mark. The zigzag is the mark; it works alone at 16px
// (favicon, T20) and underlines the wordmark with a fault breaking through.

export function SeismoMark({
  width = 24,
  height = 16,
  live = false,
  className,
}: {
  width?: number;
  height?: number;
  live?: boolean;
  className?: string;
}) {
  return (
    <svg
      viewBox="0 0 48 32"
      width={width}
      height={height}
      aria-hidden="true"
      className={className}
    >
      <path
        d="M0 16 h10 l4 -10 l6 20 l5 -14 l4 8 l3 -6 h16"
        fill="none"
        stroke="var(--fault)"
        strokeWidth="2.5"
        strokeLinejoin="miter"
        strokeLinecap="square"
        className={live ? "trace-live" : undefined}
        style={live ? { transformOrigin: "center" } : undefined}
      />
    </svg>
  );
}

export function Wordmark({ live = false }: { live?: boolean }) {
  return (
    <span className="inline-flex flex-col gap-0.5">
      <span
        className="font-display font-medium text-text"
        style={{ letterSpacing: "0.04em" }}
      >
        FAULTLINE
      </span>
      <SeismoMark width={120} height={12} live={live} />
    </span>
  );
}
