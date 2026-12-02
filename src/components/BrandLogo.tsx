import React, { useId } from 'react';

interface BrandLogoProps {
  size?: number;
  className?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({ size = 40, className = '' }) => {
  const uid = useId().replace(/:/g, '');
  const bgId = `ht-bg-${uid}`;
  const glowId = `ht-glow-${uid}`;
  const rimId = `ht-rim-${uid}`;
  const blueId = `ht-blue-${uid}`;
  const emeraldId = `ht-em-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 240 240"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={bgId} x1="20" y1="12" x2="220" y2="232" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#122449" />
          <stop offset="52%" stopColor="#091329" />
          <stop offset="100%" stopColor="#050b18" />
        </linearGradient>

        <radialGradient id={glowId} cx="0" cy="0" r="1" gradientUnits="userSpaceOnUse" gradientTransform="translate(152 92) rotate(130) scale(132)">
          <stop offset="0%" stopColor="#3B82F6" stopOpacity="0.28" />
          <stop offset="55%" stopColor="#06B6D4" stopOpacity="0.06" />
          <stop offset="100%" stopColor="#050B18" stopOpacity="0" />
        </radialGradient>

        <linearGradient id={rimId} x1="24" y1="14" x2="216" y2="226" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#93C5FD" stopOpacity="0.45" />
          <stop offset="45%" stopColor="#2563EB" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#10B981" stopOpacity="0.32" />
        </linearGradient>

        <linearGradient id={blueId} x1="48" y1="42" x2="188" y2="196" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#60A5FA" />
          <stop offset="50%" stopColor="#3B82F6" />
          <stop offset="100%" stopColor="#1D4ED8" />
        </linearGradient>

        <linearGradient id={emeraldId} x1="94" y1="146" x2="174" y2="86" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#059669" />
          <stop offset="50%" stopColor="#10B981" />
          <stop offset="100%" stopColor="#6EE7B7" />
        </linearGradient>
      </defs>

      {/* Precision Dark Squircle Container */}
      <rect x="2" y="2" width="236" height="236" rx="56" fill={`url(#${bgId})`} />
      <rect x="2" y="2" width="236" height="236" rx="56" fill={`url(#${glowId})`} />
      <rect x="3" y="3" width="234" height="234" rx="55" stroke={`url(#${rimId})`} strokeWidth="2.5" />

      {/* Subtle Outer Chronograph Track */}
      <circle
        cx="132"
        cy="132"
        r="58"
        fill="#0D1E3F"
        fillOpacity="0.55"
        stroke="#1E3A6E"
        strokeOpacity="0.65"
        strokeWidth="2"
      />

      {/* Architectural Monogram "h" Vertical Stem */}
      <rect x="52" y="42" width="22" height="156" rx="11" fill={`url(#${blueId})`} />

      {/* Continuous "h" Arch + Precision Chronometer Ring */}
      <path
        d="M 74 128 A 58 58 0 1 1 132 190"
        stroke={`url(#${blueId})`}
        strokeWidth="18"
        strokeLinecap="round"
        fill="none"
      />

      {/* Subtle Emerald Progress Accent on Lower Arc */}
      <path
        d="M 152 186.5 A 58 58 0 0 0 185.5 154"
        stroke={`url(#${emeraldId})`}
        strokeWidth="6"
        strokeLinecap="round"
        opacity="0.85"
      />

      {/* Precision Dial Micro-Indices */}
      <g stroke="#93C5FD" strokeWidth="4.5" strokeLinecap="round" opacity="0.65">
        <line x1="132" y1="86" x2="132" y2="95" />
        <line x1="178" y1="132" x2="169" y2="132" />
        <line x1="132" y1="178" x2="132" y2="169" />
      </g>

      {/* Sharp Emerald Verified Chronometer Checkmark */}
      <path
        d="M 103 133 L 123 153 L 166 105"
        stroke={`url(#${emeraldId})`}
        strokeWidth="14"
        strokeLinecap="round"
        strokeLinejoin="round"
      />

      {/* Luminous Center Pivot Dot */}
      <circle cx="123" cy="153" r="4.5" fill="#ECFDF5" />
    </svg>
  );
};
