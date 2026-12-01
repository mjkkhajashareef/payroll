import React from 'react';
import { TRANSLATIONS, type Language } from '../i18n/translations';

interface MandatoryFooterProps {
  lang?: Language;
  className?: string;
}

export const MandatoryFooter: React.FC<MandatoryFooterProps> = ({
  lang = 'en',
  className = '',
}) => {
  const t = TRANSLATIONS[lang];
  return (
    <footer
      dir="ltr"
      className={`w-full border-t border-slate-200/80 bg-white/90 px-4 py-3 text-center text-xs text-slate-600 ${className}`}
    >
      <div className="mx-auto max-w-6xl space-y-0.5 leading-relaxed">
        <p className="font-medium text-[#072f5e]">{t.footerLine1}</p>
        <p className="text-slate-500">{t.footerLine2}</p>
      </div>
    </footer>
  );
};
