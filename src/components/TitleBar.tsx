import React, { useState, useEffect } from 'react';
import prismLogo from '../assets/Prism.png';

interface TitleBarProps {
  onOpenSettings?: () => void;
  accentColor?: string;
  isMicActive?: boolean;
  deletedCount?: number;
  onOpenDeletedArchive?: () => void;
}

export const TitleBar: React.FC<TitleBarProps> = () => {
  const [isMaximized, setIsMaximized] = useState(false);

  useEffect(() => {
    if (!window.soundboardAPI) return;
    const syncMaximized = () => {
      window.soundboardAPI?.isMaximized().then((max) => setIsMaximized(!!max)).catch(() => {});
    };
    syncMaximized();
    window.addEventListener('resize', syncMaximized);
    return () => window.removeEventListener('resize', syncMaximized);
  }, []);

  const handleMinimize = () => {
    window.soundboardAPI?.minimizeWindow();
  };

  const handleMaximize = async () => {
    await window.soundboardAPI?.maximizeWindow();
    const max = await window.soundboardAPI?.isMaximized();
    setIsMaximized(!!max);
  };

  const handleClose = () => {
    window.soundboardAPI?.closeWindow();
  };

  return (
    <header
      data-tauri-drag-region
      onDoubleClick={handleMaximize}
      className="h-[36px] w-full bg-[#060608] text-zinc-400 flex items-center justify-between border-b border-white/[0.065] select-none drag-region z-50 pl-3 pr-0"
    >
      {/* Left: App Icon + Concise Title */}
      <div className="flex items-center gap-2 no-drag-region">
        <img
          src={prismLogo}
          alt="PRISM"
          className="w-4 h-4 object-contain pointer-events-none"
        />
        <span className="text-[12px] font-semibold text-white">
          PRISM
        </span>
      </div>

      {/* Right: Native Windows 11 Caption Buttons */}
      <div className="flex items-center h-full no-drag-region">
        <button
          type="button"
          onClick={handleMinimize}
          aria-label="Minimize"
          className="no-drag-region h-full w-[46px] flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.06] active:bg-white/[0.04] transition-colors"
        >
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
            <path d="M1 5.5H9" stroke="currentColor" strokeWidth="1" />
          </svg>
        </button>
        <button
          type="button"
          onClick={handleMaximize}
          aria-label={isMaximized ? 'Restore' : 'Maximize'}
          className="no-drag-region h-full w-[46px] flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/[0.06] active:bg-white/[0.04] transition-colors"
        >
          {isMaximized ? (
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
              <path d="M2.5 3.5H7.5V8.5H2.5V3.5Z" stroke="currentColor" strokeWidth="1" />
              <path d="M3.5 3.5V1.5H8.5V6.5H7.5" stroke="currentColor" strokeWidth="1" />
            </svg>
          ) : (
            <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
              <rect x="1.5" y="1.5" width="7" height="7" stroke="currentColor" strokeWidth="1" />
            </svg>
          )}
        </button>
        <button
          type="button"
          onClick={handleClose}
          aria-label="Close"
          className="no-drag-region h-full w-[46px] flex items-center justify-center text-zinc-400 hover:text-white hover:bg-[#c42b1c] active:bg-[#b3271a] transition-colors"
        >
          <svg width="10" height="10" viewBox="0 0 10 10" fill="none" aria-hidden="true">
            <path d="M1.5 1.5L8.5 8.5M8.5 1.5L1.5 8.5" stroke="currentColor" strokeWidth="1.1" />
          </svg>
        </button>
      </div>
    </header>
  );
};
