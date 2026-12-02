import React, { useState } from 'react';
import { tx, type Language } from '../i18n/translations';
import type { BrandKey } from '../types/erp';

interface BrandMarkProps {
  brand: BrandKey;
  compact?: boolean;
  lang?: Language;
}

export const TechnoEvidentLogo: React.FC<{ className?: string }> = ({ className = 'h-12 w-auto' }) => {
  const [failed, setFailed] = useState(false);

  if (failed) {
    return (
      <div className="inline-flex items-center gap-2.5">
        <div className="grid grid-cols-4 gap-0.5">
          {Array.from({ length: 12 }).map((_, i) => (
            <span
              key={i}
              className={`h-1.5 w-1.5 rounded-full ${
                i % 3 === 1 ? 'bg-[#2e9e6b]' : 'bg-[#0077d9]'
              }`}
            />
          ))}
        </div>
        <span className="text-base font-bold tracking-tight text-[#072f5e]">
          TECHNO <span className="text-[#0077d9]">Evident</span>
        </span>
      </div>
    );
  }

  return (
    <img
      src="/assets/aistudio/WhatsApp_Image_2026-09-27_at_2.47.45_PM_a2d1403a.jpeg"
      alt="Techno Evident — Solutions for non profit organizations"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-contain mix-blend-multiply ${className}`}
    />
  );
};

export const WhiteLabelBrandLogo: React.FC<{
  brand: BrandKey;
  size?: 'sm' | 'md';
}> = ({ brand, size = 'md' }) => {
  const iconCls = size === 'sm' ? 'h-6 w-6' : 'h-8 w-8';
  const textCls = size === 'sm' ? 'text-lg' : 'text-xl';

  return (
    <div className="inline-flex items-center gap-2">
      {brand === 'TaleemPro' && (
        <svg viewBox="0 0 32 32" className={iconCls} fill="none" strokeWidth="2.1">
          <path d="M5 10c0-2.5 2-4 5-4h12c3 0 5 1.5 5 4v10c0 2-1.5 3.5-4 3.5" stroke="#072f5e" strokeLinecap="round" />
          <path d="M9 26l7-7 7 7M9 14l7 6 7-6" stroke="#18a4d9" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      )}
      {brand === 'EdSof' && (
        <svg viewBox="0 0 32 32" className={iconCls} fill="none" strokeWidth="2">
          <path d="M6 19l11-11 7 4-11 11-7-4z" stroke="#072f5e" strokeLinejoin="round" />
          <path d="M6 19v4l7 4 11-11v-4" stroke="#18a4d9" strokeLinejoin="round" />
          <path d="M13 14l4-4" stroke="#18a4d9" strokeLinecap="round" />
        </svg>
      )}
      {brand === 'PhilSof' && (
        <svg viewBox="0 0 32 32" className={iconCls} fill="none" strokeWidth="2">
          <ellipse cx="16" cy="16" rx="12" ry="5.5" transform="rotate(45 16 16)" stroke="#072f5e" />
          <ellipse cx="16" cy="16" rx="12" ry="5.5" transform="rotate(-45 16 16)" stroke="#18a4d9" />
          <circle cx="16" cy="16" r="2.2" fill="#0077d9" />
        </svg>
      )}
      <span className={`${textCls} font-bold tracking-tight text-[#072f5e] whitespace-nowrap`}>
        {brand === 'TaleemPro' && (
          <>
            Taleem<span className="text-[#18a4d9]">Pro</span>
          </>
        )}
        {brand === 'EdSof' && (
          <>
            Ed<span className="text-[#18a4d9]">Sof</span>
          </>
        )}
        {brand === 'PhilSof' && (
          <>
            Phil<span className="text-[#18a4d9]">Sof</span>
          </>
        )}
      </span>
    </div>
  );
};

export const BrandMark: React.FC<BrandMarkProps> = ({ brand, compact = false, lang = 'en' }) => {
  const subtitleMap: Record<BrandKey, string> = {
    TaleemPro: tx(lang, 'TaleemPro · Academic Suite', 'تعلیم پرو · تعلیمی سوٹ'),
    EdSof: tx(lang, 'Campus Management ERP', 'کیمپس مینجمنٹ ای آر پی'),
    PhilSof: tx(lang, 'Philanthropy & Trust Suite', 'رفاہی اور ٹرسٹ سوٹ'),
  };

  return (
    <div className="flex items-center gap-2.5 min-w-0">
      <WhiteLabelBrandLogo brand={brand} size="sm" />
      {!compact && (
        <div className="min-w-0 border-s border-slate-200 ps-2.5">
          <div className="truncate text-xs font-bold text-[#0077d9] whitespace-nowrap">
            {tx(lang, 'StaffPay', 'اسٹاف پے')}
          </div>
          <div className="truncate text-[10px] font-medium text-slate-500">
            {subtitleMap[brand]}
          </div>
        </div>
      )}
    </div>
  );
};
