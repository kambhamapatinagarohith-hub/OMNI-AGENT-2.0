import { useId } from 'react';

interface OmniAgentLogoProps {
  className?: string;
}

export function OmniAgentLogo({ className = 'h-6 w-6' }: OmniAgentLogoProps) {
  const gradientId = useId();
  return (
    <svg
      viewBox="0 0 28 28"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className={className}
    >
      <defs>
        <linearGradient id={gradientId} x1="2" y1="2" x2="26" y2="26" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1D4ED8" />
          <stop offset="100%" stopColor="#0F172A" />
        </linearGradient>
      </defs>
      <rect x="1" y="1" width="26" height="26" rx="7" fill={`url(#${gradientId})`} />
      {/* Outer precision ring */}
      <circle cx="14" cy="14" r="7.25" stroke="#FFFFFF" strokeOpacity="0.9" strokeWidth="1.6" />
      {/* Four-stage compass ticks (Understand -> Plan -> Execute -> Verify) */}
      <path
        d="M14 4.75V7.25M14 20.75V23.25M4.75 14H7.25M20.75 14H23.25"
        stroke="#93C5FD"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
      {/* Central core */}
      <circle cx="14" cy="14" r="2.6" fill="#FFFFFF" />
    </svg>
  );
}
