import React from 'react';

/**
 * Talkloom logomark: a speech bubble with a small basketweave cut out of it.
 * Rendered as inline SVG so it inherits `color` (currentColor) and can be
 * styled freely with className.
 *
 * The exact master geometry (brand/talkloom-mark-*.svg): one filled path,
 * cropped to the bubble.
 */
export const TalkloomLogoMark: React.FC<{
    size?: number;
    className?: string;
}> = ({ size = 18, className = '' }) => (
    <svg
        width={size}
        height={size}
        viewBox="148 113 764 764"
        xmlns="http://www.w3.org/2000/svg"
        className={className}
        aria-hidden="true"
    >
        <path
            fill="currentColor"
            d="M153.7 546.89 A380 380 0 1 1 387.65 846.33 C320 862 262 878 206 876 C178 875 168 848 184 826 C206 794 166 636 153.7 546.89 Z M341 276 A37 37 0 0 0 341 350 H475 A37 37 0 0 0 475 276 Z M341 394 A37 37 0 0 0 341 468 H475 A37 37 0 0 0 475 394 Z M556 305 V439 A37 37 0 0 0 630 439 V305 A37 37 0 0 0 556 305 Z M674 305 V439 A37 37 0 0 0 748 439 V305 A37 37 0 0 0 674 305 Z M312 549 V683 A37 37 0 0 0 386 683 V549 A37 37 0 0 0 312 549 Z M430 549 V683 A37 37 0 0 0 504 683 V549 A37 37 0 0 0 430 549 Z M585 520 A37 37 0 0 0 585 594 H719 A37 37 0 0 0 719 520 Z M585 638 A37 37 0 0 0 585 712 H719 A37 37 0 0 0 719 638 Z"
        />
    </svg>
);
