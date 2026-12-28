type IconProps = { className?: string };

const svg = (className = 'h-5 w-5') => ({
  className,
  viewBox: '0 0 24 24',
  fill: 'none',
  stroke: 'currentColor',
  strokeWidth: 1.8,
  strokeLinecap: 'round' as const,
  strokeLinejoin: 'round' as const,
  'aria-hidden': true,
});

export function BrandLogo({ dark = false, size = 'md' }: { dark?: boolean; size?: 'sm' | 'md' }) {
  const box = size === 'sm' ? 'h-8 w-8 rounded-lg' : 'h-10 w-10 rounded-xl';
  const icon = size === 'sm' ? 'h-4.5 w-4.5' : 'h-5.5 w-5.5';
  return (
    <div className="inline-flex items-center gap-2.5 select-none">
      <div className={`${box} grid place-items-center bg-gradient-to-br from-indigo-500 to-violet-600 text-white shadow-sm shadow-indigo-500/30`}>
        <svg className={icon} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 3l7 3v5.5c0 4.6-3 8.8-7 10-4-1.2-7-5.4-7-10V6l7-3z" />
          <path d="M9 12.2l2 2 4.2-4.4" />
        </svg>
      </div>
      <div className="leading-none">
        <span className={`block font-[var(--font-display)] font-bold tracking-tight ${size === 'sm' ? 'text-base' : 'text-lg'} ${dark ? 'text-white' : 'text-slate-900'}`}>
          ExamGuard
        </span>
      </div>
    </div>
  );
}

export const IconShieldCheck = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <path d="M12 3l7 3v5.5c0 4.6-3 8.8-7 10-4-1.2-7-5.4-7-10V6l7-3z" />
    <path d="M9 12.2l2 2 4.2-4.4" />
  </svg>
);

export const IconCode = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <path d="M8 9l-3 3 3 3" />
    <path d="M16 9l3 3-3 3" />
    <path d="M13.5 7l-3 10" />
  </svg>
);

export const IconUsers = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
    <circle cx="9" cy="7" r="4" />
    <path d="M22 21v-2a4 4 0 0 0-3-3.87" />
    <path d="M16 3.13a4 4 0 0 1 0 7.75" />
  </svg>
);

export const IconUserPlus = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
    <circle cx="8.5" cy="7" r="4" />
    <path d="M20 8v6M23 11h-6" />
  </svg>
);

export const IconSearch = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <circle cx="11" cy="11" r="7" />
    <path d="M20 20l-3.5-3.5" />
  </svg>
);

export const IconEye = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
    <circle cx="12" cy="12" r="3" />
  </svg>
);

export const IconEyeOff = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <path d="M17.94 17.94A10.1 10.1 0 0 1 12 19c-6.5 0-10-7-10-7a18.5 18.5 0 0 1 4.06-4.94" />
    <path d="M9.9 5.24A9.8 9.8 0 0 1 12 5c6.5 0 10 7 10 7a18.5 18.5 0 0 1-2.16 3.19" />
    <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
    <path d="M3 3l18 18" />
  </svg>
);

export const IconCheck = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <path d="M20 6L9 17l-5-5" />
  </svg>
);

export const IconCheckCircle = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <circle cx="12" cy="12" r="9" />
    <path d="M8.5 12.5l2.3 2.3 4.7-5" />
  </svg>
);

export const IconX = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <path d="M18 6L6 18M6 6l12 12" />
  </svg>
);

export const IconBan = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <circle cx="12" cy="12" r="9" />
    <path d="M5.64 5.64l12.72 12.72" />
  </svg>
);

export const IconKey = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <circle cx="7.5" cy="15.5" r="4.5" />
    <path d="M10.7 12.3L20 3M17 6l3 3M14.5 8.5l2.5 2.5" />
  </svg>
);

export const IconLogOut = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
    <path d="M16 17l5-5-5-5M21 12H9" />
  </svg>
);

export const IconRefresh = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <path d="M21 12a9 9 0 1 1-2.64-6.36L21 8" />
    <path d="M21 3v5h-5" />
  </svg>
);

export const IconAlert = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 8v4.5M12 16h.01" />
  </svg>
);

export const IconClock = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <circle cx="12" cy="12" r="9" />
    <path d="M12 7v5l3 2" />
  </svg>
);

export const IconLock = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <rect x="4" y="11" width="16" height="10" rx="2" />
    <path d="M8 11V7a4 4 0 0 1 8 0v4" />
  </svg>
);

export const IconBuilding = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <path d="M4 21V5a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2v16" />
    <path d="M16 9h2a2 2 0 0 1 2 2v10M2 21h20" />
    <path d="M8 7h4M8 11h4M8 15h4" />
  </svg>
);

export const IconMail = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="M3 7l9 6 9-6" />
  </svg>
);

export const IconChevronLeft = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <path d="M15 18l-6-6 6-6" />
  </svg>
);

export const IconChevronRight = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <path d="M9 18l6-6-6-6" />
  </svg>
);

export const IconCopy = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <rect x="9" y="9" width="12" height="12" rx="2" />
    <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
  </svg>
);

export const IconSparkles = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <path d="M12 3l1.8 4.8L18.5 9.5l-4.7 1.7L12 16l-1.8-4.8L5.5 9.5l4.7-1.7L12 3z" />
    <path d="M19 16l.8 2.2L22 19l-2.2.8L19 22l-.8-2.2L16 19l2.2-.8L19 16z" />
  </svg>
);

export const IconClipboard = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <rect x="8" y="2" width="8" height="4" rx="1" />
    <path d="M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2" />
    <path d="M9 12h6M9 16h4" />
  </svg>
);

export const IconPlus = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <path d="M12 5v14M5 12h14" />
  </svg>
);

export const IconTrash = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <path d="M3 6h18M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
    <path d="M10 11v6M14 11v6" />
  </svg>
);

export const IconEdit = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <path d="M12 20h9" />
    <path d="M16.5 3.5a2.12 2.12 0 0 1 3 3L7 19l-4 1 1-4 12.5-12.5z" />
  </svg>
);

export const IconPlay = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <polygon points="6 4 20 12 6 20 6 4" />
  </svg>
);

export const IconSend = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <path d="M22 2L11 13" />
    <path d="M22 2l-7 20-4-9-9-4 20-7z" />
  </svg>
);

export const IconMaximize = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <path d="M8 3H5a2 2 0 0 0-2 2v3M21 8V5a2 2 0 0 0-2-2h-3M3 16v3a2 2 0 0 0 2 2h3M16 21h3a2 2 0 0 0 2-2v-3" />
  </svg>
);

export const IconActivity = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <polyline points="22 12 18 12 15 21 9 3 6 12 2 12" />
  </svg>
);

export const IconArrowLeft = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <path d="M19 12H5M12 19l-7-7 7-7" />
  </svg>
);

export const IconLayers = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <polygon points="12 2 2 7 12 12 22 7 12 2" />
    <polyline points="2 17 12 22 22 17" />
    <polyline points="2 12 12 17 22 12" />
  </svg>
);

export const IconCalendar = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <rect x="3" y="4" width="18" height="18" rx="2" />
    <path d="M16 2v4M8 2v4M3 10h18" />
  </svg>
);

export const IconAlertTriangle = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
    <path d="M12 9v4M12 17h.01" />
  </svg>
);

export const IconTerminal = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <polyline points="4 17 10 11 4 5" />
    <line x1="12" y1="19" x2="20" y2="19" />
  </svg>
);

export const IconAward = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <circle cx="12" cy="8" r="6" />
    <path d="M15.477 12.89L17 22l-5-3-5 3 1.523-9.11" />
  </svg>
);

export const IconDownload = ({ className }: IconProps) => (
  <svg {...svg(className)}>
    <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
    <polyline points="7 10 12 15 17 10" />
    <line x1="12" y1="15" x2="12" y2="3" />
  </svg>
);

