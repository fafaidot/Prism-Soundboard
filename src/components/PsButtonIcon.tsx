import React from 'react';

export type PsButtonType =
  | 'cross'
  | 'circle'
  | 'square'
  | 'triangle'
  | 'l1'
  | 'r1'
  | 'l2'
  | 'r2'
  | 'dpad-up'
  | 'dpad-down'
  | 'dpad-left'
  | 'dpad-right';

interface PsButtonIconProps {
  type: PsButtonType;
  size?: number;
  className?: string;
}

export const PsButtonIcon: React.FC<PsButtonIconProps> = ({
  type,
  size = 16,
  className = '',
}) => {
  switch (type) {
    case 'cross':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" className={`shrink-0 ${className}`} aria-hidden="true">
          <circle cx="12" cy="12" r="10.2" fill="#0d1117" stroke="#7aa2f7" strokeWidth="1.8" />
          <path d="M8.5 8.5L15.5 15.5M15.5 8.5L8.5 15.5" stroke="#c0d6ff" strokeWidth="2.1" strokeLinecap="round" />
        </svg>
      );
    case 'circle':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" className={`shrink-0 ${className}`} aria-hidden="true">
          <circle cx="12" cy="12" r="10.2" fill="#0d1117" stroke="#f7768e" strokeWidth="1.8" />
          <circle cx="12" cy="12" r="4.6" fill="none" stroke="#ff9db0" strokeWidth="2" />
        </svg>
      );
    case 'square':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" className={`shrink-0 ${className}`} aria-hidden="true">
          <circle cx="12" cy="12" r="10.2" fill="#0d1117" stroke="#bb9af7" strokeWidth="1.8" />
          <rect x="7.8" y="7.8" width="8.4" height="8.4" rx="1.2" fill="none" stroke="#e2b8f7" strokeWidth="2" />
        </svg>
      );
    case 'triangle':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" className={`shrink-0 ${className}`} aria-hidden="true">
          <circle cx="12" cy="12" r="10.2" fill="#0d1117" stroke="#4fd6be" strokeWidth="1.8" />
          <path d="M12 7.2L16.8 15.6H7.2L12 7.2Z" fill="none" stroke="#7ef2da" strokeWidth="2" strokeLinejoin="round" />
        </svg>
      );
    case 'l1':
    case 'r1':
      return (
        <span
          className={`inline-flex items-center justify-center h-[16px] px-1.5 rounded-[5px] bg-[#161b24] border border-white/25 text-[9px] font-bold tracking-tight text-slate-200 leading-none shrink-0 ${className}`}
          aria-hidden="true"
        >
          {type.toUpperCase()}
        </span>
      );
    case 'l2':
    case 'r2':
      return (
        <span
          className={`inline-flex items-center justify-center h-[16px] px-1.5 rounded-t-[4px] rounded-b-[7px] bg-[#161b24] border border-white/25 text-[9px] font-bold tracking-tight text-slate-200 leading-none shrink-0 ${className}`}
          aria-hidden="true"
        >
          {type.toUpperCase()}
        </span>
      );
    case 'dpad-up':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" className={`shrink-0 ${className}`} aria-hidden="true">
          <path d="M9.5 3.5H14.5V8.5L12 10.6L9.5 8.5V3.5Z" fill="#e2e8f0" />
          <path d="M9.5 20.5H14.5V15.5L12 13.4L9.5 15.5V20.5Z" fill="rgba(255,255,255,0.22)" />
          <path d="M3.5 9.5V14.5H8.5L10.6 12L8.5 9.5H3.5Z" fill="rgba(255,255,255,0.22)" />
          <path d="M20.5 9.5V14.5H15.5L13.4 12L15.5 9.5H20.5Z" fill="rgba(255,255,255,0.22)" />
        </svg>
      );
    case 'dpad-down':
      return (
        <svg width={size} height={size} viewBox="0 0 24 24" className={`shrink-0 ${className}`} aria-hidden="true">
          <path d="M9.5 3.5H14.5V8.5L12 10.6L9.5 8.5V3.5Z" fill="rgba(255,255,255,0.22)" />
          <path d="M9.5 20.5H14.5V15.5L12 13.4L9.5 15.5V20.5Z" fill="#e2e8f0" />
          <path d="M3.5 9.5V14.5H8.5L10.6 12L8.5 9.5H3.5Z" fill="rgba(255,255,255,0.22)" />
          <path d="M20.5 9.5V14.5H15.5L13.4 12L15.5 9.5H20.5Z" fill="rgba(255,255,255,0.22)" />
        </svg>
      );
    default:
      return null;
  }
};
