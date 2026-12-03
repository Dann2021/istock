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
  return (
    <div className="flex items-center gap-2.5 min-w-0">
      <div
        className="flex shrink-0 items-center justify-center rounded-lg bg-[#4f6bff] text-white"
        style={{ width: size, height: size }}
      >
        <svg
          width={Math.round(size * 0.6)}
          height={Math.round(size * 0.6)}
          viewBox="0 0 24 24"
          fill="none"
          aria-hidden="true"
        >
          <path
            d="M6 7h12l1 13H5L6 7Z"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
          <path
            d="M9 7V5a3 3 0 0 1 6 0v2"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
          />
          <path
            d="m9.5 13.5 1.8 1.8 3.5-3.8"
            stroke="currentColor"
            strokeWidth="1.9"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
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
