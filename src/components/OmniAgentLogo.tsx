import { useId } from 'react';

interface OmniAgentLogoProps {
  className?: string;
}

export function OmniAgentLogo({ className = 'h-6 w-6' }: OmniAgentLogoProps) {
  const uid = useId();
  const baseGradId = `${uid}-base`;
  const rimGradId = `${uid}-rim`;
  const coreGlowId = `${uid}-glow`;
  const sheenGradId = `${uid}-sheen`;

  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={baseGradId} x1="2" y1="2" x2="30" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#3B82F6" />
          <stop offset="42%" stopColor="#1D4ED8" />
          <stop offset="78%" stopColor="#1E295B" />
          <stop offset="100%" stopColor="#091229" />
        </linearGradient>
        <linearGradient id={rimGradId} x1="3" y1="2" x2="29" y2="30" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#BAE6FD" stopOpacity="0.95" />
          <stop offset="45%" stopColor="#60A5FA" stopOpacity="0.55" />
          <stop offset="100%" stopColor="#312E81" stopOpacity="0.4" />
        </linearGradient>
        <radialGradient id={coreGlowId} cx="50%" cy="46%" r="48%">
          <stop offset="0%" stopColor="#7DD3FC" stopOpacity="0.65" />
          <stop offset="52%" stopColor="#38BDF8" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#1D4ED8" stopOpacity="0" />
        </radialGradient>
        <linearGradient id={sheenGradId} x1="6" y1="2" x2="24" y2="18" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.34" />
          <stop offset="55%" stopColor="#FFFFFF" stopOpacity="0.08" />
          <stop offset="100%" stopColor="#FFFFFF" stopOpacity="0" />
        </linearGradient>
      </defs>

      {/* Deep metallic blue tile */}
      <rect x="1.5" y="1.5" width="29" height="29" rx="8.5" fill={`url(#${baseGradId})`} />

      {/* Top specular glass reflection */}
      <path
        d="M10 2.25H22C26.28 2.25 29.75 5.72 29.75 10V11.5C24.5 14.8 17.5 16.4 2.25 14.2V10C2.25 5.72 5.72 2.25 10 2.25Z"
        fill={`url(#${sheenGradId})`}
      />

      {/* Luminous core halo */}
      <circle cx="16" cy="16" r="11" fill={`url(#${coreGlowId})`} />

      {/* Metallic precision rim */}
      <rect
        x="1.5"
        y="1.5"
        width="29"
        height="29"
        rx="8.5"
        stroke={`url(#${rimGradId})`}
        strokeWidth="1.2"
      />

      {/* Outer precision ring */}
      <circle cx="16" cy="16" r="8.25" stroke="#FFFFFF" strokeOpacity="0.92" strokeWidth="1.75" />

      {/* Four-stage compass ticks */}
      <path
        d="M16 5.25V7.9M16 24.1V26.75M5.25 16H7.9M24.1 16H26.75"
        stroke="#BAE6FD"
        strokeWidth="1.6"
        strokeLinecap="round"
      />

      {/* Luminous inner core */}
      <circle cx="16" cy="16" r="3.4" fill="#FFFFFF" />
      <circle cx="15" cy="15" r="1.15" fill="#E0F2FE" fillOpacity="0.9" />
    </svg>
  );
}
