import React, { useId } from 'react';

interface LoomVoiceLogoProps {
  size?: number;
}

const BUBBLE_PATH =
  'M62 12C35.8 12 16 31.2 16 56C16 66.8 19.9 76.7 26.5 84.3L16.2 101.8C15.2 103.5 16.9 105.4 18.7 104.7L39.6 96.4C46.5 99.6 54.1 101.4 62 101.4C88.2 101.4 108 82.2 108 56.8C108 31.2 88.2 12 62 12Z';

const TRANSLATE_CJK_PATH =
  'M50.2 32.8V39.3M37.7 39.3H62.7M58.2 39.3C56.5 49 50.2 56.8 40 61.8M44.4 45.8C48.6 52 54.4 57.3 61.2 61.3';
const TRANSLATE_LATIN_PATH = 'M65.2 79.3L75.7 52.3L86.2 79.3M69.2 70.8H82.2';

/**
 * Solid 3D sculpted speech-bubble mark for LoomVoice (solar gold -> tangerine -> coral-rose).
 */
export const LoomVoiceLogo: React.FC<LoomVoiceLogoProps> = ({ size = 22 }) => {
  const uid = useId().replace(/:/g, '');
  const gBody = `lv-body-${uid}`;
  const gFold = `lv-fold-${uid}`;
  const gSpec = `lv-spec-${uid}`;
  const gRim = `lv-rim-${uid}`;
  const gRidge = `lv-ridge-${uid}`;
  const clipId = `lv-clip-${uid}`;

  return (
    <svg
      width={size}
      height={size}
      viewBox="10 8 102 102"
      fill="none"
      aria-hidden="true"
      style={{ flexShrink: 0, display: 'block' }}
    >
      <defs>
        <radialGradient id={gBody} cx="36%" cy="28%" r="76%" fx="30%" fy="22%">
          <stop offset="0%" stopColor="#FFF08A" />
          <stop offset="28%" stopColor="#FFD23F" />
          <stop offset="60%" stopColor="#FF8634" />
          <stop offset="86%" stopColor="#EC4372" />
          <stop offset="100%" stopColor="#B82558" />
        </radialGradient>

        <linearGradient id={gFold} x1="22" y1="92" x2="102" y2="28" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFD84D" stopOpacity="0.9" />
          <stop offset="48%" stopColor="#FF7F3A" stopOpacity="0.72" />
          <stop offset="100%" stopColor="#D92D68" stopOpacity="0.92" />
        </linearGradient>

        <radialGradient id={gSpec} cx="34%" cy="24%" r="48%">
          <stop offset="0%" stopColor="#FFFFFF" stopOpacity="0.72" />
          <stop offset="45%" stopColor="#FFF2A6" stopOpacity="0.26" />
          <stop offset="100%" stopColor="#FFD23F" stopOpacity="0" />
        </radialGradient>

        <radialGradient id={gRim} cx="76%" cy="82%" r="46%">
          <stop offset="0%" stopColor="#FFBA6B" stopOpacity="0.48" />
          <stop offset="60%" stopColor="#FF6B78" stopOpacity="0.16" />
          <stop offset="100%" stopColor="#EC4372" stopOpacity="0" />
        </radialGradient>

        <linearGradient id={gRidge} x1="26" y1="68" x2="96" y2="46" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFF5B8" stopOpacity="0.88" />
          <stop offset="50%" stopColor="#FFE082" stopOpacity="0.45" />
          <stop offset="100%" stopColor="#FF9EB5" stopOpacity="0.72" />
        </linearGradient>

        <clipPath id={clipId}>
          <path d={BUBBLE_PATH} />
        </clipPath>
      </defs>

      <g clipPath={`url(#${clipId})`}>
        <rect width="120" height="120" fill={`url(#${gBody})`} />

        <path
          d="M12 72C28 52 52 44 76 50C93 54 106 46 116 34V114H12V72Z"
          fill={`url(#${gFold})`}
          opacity="0.65"
        />

        <path
          d="M14 58C31 74 58 76 80 61C94 52 104 42 114 36C106 54 94 72 74 82C51 93 28 89 14 78V58Z"
          fill={`url(#${gRidge})`}
          opacity="0.44"
        />

        <ellipse
          cx="43"
          cy="33"
          rx="30"
          ry="22"
          transform="rotate(-18 43 33)"
          fill={`url(#${gSpec})`}
        />

        <rect width="120" height="120" fill={`url(#${gRim})`} />

        <g
          transform="translate(0 1.3)"
          stroke="#FFF6CC"
          strokeOpacity="0.34"
          strokeWidth="5.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        >
          <path d={TRANSLATE_CJK_PATH} />
          <path d={TRANSLATE_LATIN_PATH} />
        </g>

        <g
          stroke="#190C18"
          strokeOpacity="0.92"
          strokeWidth="5.4"
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
        >
          <path d={TRANSLATE_CJK_PATH} />
          <path d={TRANSLATE_LATIN_PATH} />
        </g>

        <path
          d={BUBBLE_PATH}
          stroke="#FFFFFF"
          strokeOpacity="0.24"
          strokeWidth="2.5"
          fill="none"
        />
      </g>
    </svg>
  );
};
