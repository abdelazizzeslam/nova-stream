import React from 'react';

interface CinevaMarkProps {
  className?: string;
}

export const CinevaMark: React.FC<CinevaMarkProps> = ({ className = 'w-10 h-10' }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 512 512"
    className={className}
    aria-hidden="true"
  >
    <defs>
      <radialGradient id="cinevaTileBg" cx="30%" cy="25%" r="85%">
        <stop offset="0%" stopColor="#141E38" />
        <stop offset="60%" stopColor="#0A0F1E" />
        <stop offset="100%" stopColor="#050811" />
      </radialGradient>
      <linearGradient id="cinevaArcGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#22D3EE" />
        <stop offset="45%" stopColor="#06B6D4" />
        <stop offset="100%" stopColor="#7C3AED" />
      </linearGradient>
      <linearGradient id="cinevaPlayGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#67E8F9" />
        <stop offset="100%" stopColor="#A78BFA" />
      </linearGradient>
      <linearGradient id="cinevaRimGrad" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stopColor="#22D3EE" stopOpacity="0.65" />
        <stop offset="100%" stopColor="#7C3AED" stopOpacity="0.55" />
      </linearGradient>
    </defs>
    <rect width="512" height="512" rx="112" fill="url(#cinevaTileBg)" />
    <rect
      x="10"
      y="10"
      width="492"
      height="492"
      rx="102"
      fill="none"
      stroke="url(#cinevaRimGrad)"
      strokeWidth="6"
    />
    <path
      d="M 358 158 A 138 138 0 1 0 358 354"
      fill="none"
      stroke="url(#cinevaArcGrad)"
      strokeWidth="62"
      strokeLinecap="round"
    />
    <path d="M 226 196 L 354 256 L 226 316 Z" fill="url(#cinevaPlayGrad)" />
    <path
      d="M 382 214 A 62 62 0 0 1 382 298"
      fill="none"
      stroke="#22D3EE"
      strokeWidth="18"
      strokeLinecap="round"
    />
  </svg>
);
