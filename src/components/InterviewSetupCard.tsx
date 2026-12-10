import React from 'react';
import { ArrowRight } from 'lucide-react';
import mainui from '../UI_comp/mainui.png';
import { useT } from '../i18n';

/**
 * The launcher's wide card. It opens Settings › Interview, where the résumé,
 * job and notes live that answers draw on. It replaced Natively's carousel of
 * sponsor, affiliate and donation slides.
 */
export const InterviewSetupCard: React.FC<{ onOpen: () => void }> = ({ onOpen }) => {
    const t = useT();
    return (
        <div className="relative isolate h-full w-full overflow-hidden rounded-xl select-none bg-[#0b1a5c]">
            <img src={mainui} alt="" draggable={false} className="absolute inset-0 h-full w-full object-cover" />
            {/* Keeps white text readable where the artwork is brightest. */}
            <div className="absolute inset-0 bg-gradient-to-r from-[#020617]/80 via-[#020617]/45 to-transparent" />
            <div className="relative flex h-full flex-col items-start justify-center gap-4 px-7">
                <div className="max-w-[380px]">
                    <h2 className="text-[24px] font-semibold leading-[1.15] tracking-[-0.02em] text-white">
                        {t('Set up your interview')}
                    </h2>
                    <p className="mt-2 text-[14px] leading-[1.45] text-white/85">
                        {t('Add your résumé, the job and your project notes. Answers use your real experience.')}
                    </p>
                </div>
                <button
                    type="button"
                    onClick={onOpen}
                    className="flex items-center gap-2 rounded-full bg-white px-5 py-2 text-[13px] font-medium text-[#0b1a5c] transition-[background-color,transform] duration-150 ease-out hover:bg-white/90 active:scale-[0.97] focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                >
                    {t('Open interview profile')}
                    <ArrowRight size={14} aria-hidden="true" />
                </button>
            </div>
        </div>
    );
};
