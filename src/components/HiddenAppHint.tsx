import React, { useState } from 'react';
import { Ghost, X } from 'lucide-react';
import { HIDDEN_APP_HINT_KEY, hiddenAppHint, hiddenAppHintClosed } from '../lib/hiddenAppHint.mjs';
import { isMac } from '../utils/platformUtils';

/** Home's one line on getting the window back while Undetectable hides the app's icons. */
const HiddenAppHint: React.FC<{ shortcut: string[] }> = ({ shortcut }) => {
    const [closed, setClosed] = useState(() => hiddenAppHintClosed(window.localStorage));
    if (closed) return null;
    return (
        <div data-hidden-app-hint className="flex items-center gap-3 rounded-xl border border-border-muted bg-bg-elevated px-4 py-2.5 text-[13px] text-text-secondary">
            <Ghost size={15} strokeWidth={2} className="shrink-0" aria-hidden="true" />
            <span className="flex-1">{hiddenAppHint({ isMac, shortcut })}</span>
            <button
                type="button"
                aria-label="Close"
                onClick={() => {
                    try { localStorage.setItem(HIDDEN_APP_HINT_KEY, '1'); } catch { /* shows again next launch */ }
                    setClosed(true);
                }}
                className="shrink-0 rounded-full p-1 hover:text-text-primary transition-colors"
            >
                <X size={14} />
            </button>
        </div>
    );
};

export default HiddenAppHint;
