import React from "react";

interface BrandLogoProps {
  size?: number;
  showWordmark?: boolean;
  storeName?: string;
}

export const BrandLogo: React.FC<BrandLogoProps> = ({
  size = 34,
  showWordmark = true,
  storeName,
}) => {
  const px = Math.round(size * 0.62);

  return (
    <div className="flex items-center gap-2.5 min-w-0">
      <div
        className="flex shrink-0 items-center justify-center border border-[var(--border-hairline)] bg-[var(--bg-surface)] text-[var(--text-main)] shadow-sm"
        style={{ width: size, height: size, borderRadius: size * 0.3 }}
      >
        <svg
          width={px}
          height={px}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <rect
            x="3.2"
            y="3.2"
            width="7.6"
            height="7.6"
            rx="2.2"
            fill="currentColor"
          />
          <rect
            x="13.2"
            y="3.2"
            width="7.6"
            height="7.6"
            rx="2.2"
            fill="currentColor"
            fillOpacity="0.55"
          />
          <rect
            x="3.2"
            y="13.2"
            width="7.6"
            height="7.6"
            rx="2.2"
            fill="currentColor"
            fillOpacity="0.55"
          />
          <circle cx="17" cy="17" r="3.8" fill="#FFB020" />
        </svg>
      </div>
      {showWordmark && (
        <span className="font-display text-base font-bold tracking-tight text-slate-900 dark:text-slate-100 whitespace-nowrap truncate">
          {storeName || "iStock"}
        </span>
      )}
    </div>
  );
};
