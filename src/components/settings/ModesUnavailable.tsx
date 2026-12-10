// What the Modes panel shows in a build without the premium module: the real
// manager lives there, and without it the panel opened blank.
import React from 'react';
import { X } from 'lucide-react';
import { useT } from '../../i18n';

export const ModesUnavailable: React.FC<{ onClose?: () => void }> = ({ onClose }) => {
  const t = useT();
  return (
    <div data-testid="modes-unavailable" className="relative flex h-full w-full flex-col items-center justify-center px-10 text-center">
      <button
        onClick={onClose}
        aria-label={t('Close')}
        className="absolute right-4 top-4 rounded-lg p-2 text-text-secondary transition-colors hover:bg-bg-item-hover hover:text-text-primary"
      >
        <X size={16} />
      </button>
      <h2 className="text-lg font-semibold text-text-primary">{t('The Modes editor is not part of this build')}</h2>
      <p className="mt-2 max-w-sm text-sm leading-relaxed text-text-secondary">
        {t('Every answer uses the General mode. Live answers, transcription and screenshots all work without it.')}
      </p>
    </div>
  );
};
