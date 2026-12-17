interface GhostMarkProps {
  size?: number;
  className?: string;
}

export function GhostMark({ size = 28, className }: GhostMarkProps) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      className={className ? `brand-ghost ${className}` : "brand-ghost"}
      aria-hidden="true"
    >
      {/* Pencil held in left hand */}
      <g transform="rotate(-16 12.5 36.5)">
        <path
          d="M9.8 25 L12.5 19.2 L15.2 25 Z"
          fill="var(--surface)"
          stroke="var(--ink)"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path d="M11.3 21.9 L12.5 19.2 L13.7 21.9 Z" fill="var(--ink)" />
        <rect
          x="9.8"
          y="25"
          width="5.4"
          height="15.8"
          fill="var(--accent)"
          stroke="var(--ink)"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <rect
          x="9.8"
          y="40.8"
          width="5.4"
          height="2.8"
          fill="var(--surface)"
          stroke="var(--ink)"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
        <path
          d="M9.8 43.6 H15.2 V45.4 A2.2 2.2 0 0 1 13 47.6 H12 A2.2 2.2 0 0 1 9.8 45.4 Z"
          fill="var(--surface)"
          stroke="var(--ink)"
          strokeWidth="1.6"
          strokeLinejoin="round"
        />
      </g>

      {/* Borderless ghost body */}
      <path
        d="M21 33 C21 15 27 9 37 9 C47 9 53 15 53 33 C53 43 55 49 56 53 C56.5 55.5 54.5 57 52 56 C49.5 55 48 54 46 55.5 C43.5 57.5 41 57.5 38.5 55.5 C37.5 54.7 36.5 54.7 35.5 55.5 C33 57.5 30.5 57.5 28 55.5 C26 54 24.5 55 22 56 C19.5 57 17.5 55.5 18 53 C19 49 20.5 44 21 40 C17.5 40 14.2 39 13.2 36.8 C12.5 34.8 14.5 33 18 33 Z"
        fill="var(--surface)"
        stroke="var(--ink)"
        strokeWidth="1.95"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Gripping left thumb over pencil */}
      <ellipse
        cx="12.6"
        cy="36.6"
        rx="2.7"
        ry="3.3"
        fill="var(--surface)"
        stroke="var(--ink)"
        strokeWidth="1.8"
      />

      {/* Round teal-tinted glasses */}
      <line
        x1="21.2"
        y1="29"
        x2="23"
        y2="29"
        stroke="var(--ink)"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <line
        x1="51"
        y1="29"
        x2="52.8"
        y2="29"
        stroke="var(--ink)"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <path
        d="M35 28.5 Q37 26.8 39 28.5"
        stroke="var(--ink)"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
      <circle
        cx="29"
        cy="29"
        r="6"
        className="brand-ghost-lens"
        stroke="var(--ink)"
        strokeWidth="1.85"
      />
      <circle
        cx="45"
        cy="29"
        r="6"
        className="brand-ghost-lens"
        stroke="var(--ink)"
        strokeWidth="1.85"
      />

      {/* Deadpan half-lidded eyes */}
      <line
        x1="26.2"
        y1="28.2"
        x2="31.8"
        y2="28.2"
        stroke="var(--ink)"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path d="M27.1 28.4 A1.9 1.9 0 0 0 30.9 28.4 Z" fill="var(--ink)" />
      <line
        x1="42.2"
        y1="28.2"
        x2="47.8"
        y2="28.2"
        stroke="var(--ink)"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <path d="M43.1 28.4 A1.9 1.9 0 0 0 46.9 28.4 Z" fill="var(--ink)" />

      {/* Deadpan mouth */}
      <line
        x1="35"
        y1="35.4"
        x2="39"
        y2="35.4"
        stroke="var(--ink)"
        strokeWidth="1.75"
        strokeLinecap="round"
      />

      {/* Right hand tucked inside body */}
      <path
        d="M45.5 41.5 C45.5 47.4 48.2 49.4 50 47.2 C51 45.8 51.3 43.8 51.3 42.5"
        stroke="var(--ink)"
        strokeWidth="1.85"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

interface BrandLogoProps {
  size?: "sm" | "md";
}

export function BrandLogo({ size = "sm" }: BrandLogoProps) {
  const iconSize = size === "md" ? 36 : 28;
  return (
    <span className={`brand-lockup brand-lockup-${size}`}>
      <GhostMark size={iconSize} />
      <span className="brand-wordmark">
        doom<span className="brand-wordmark-accent">-ed</span>
      </span>
    </span>
  );
}
