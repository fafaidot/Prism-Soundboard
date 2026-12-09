import React, { useLayoutEffect, useRef, useState } from 'react';

export interface FilterTabOption<T extends string = string> {
  id: T;
  label: string;
  count?: number;
}

interface AnimatedFilterTabsProps<T extends string> {
  tabs: readonly FilterTabOption<T>[];
  activeId: T;
  onChange: (id: T) => void;
  ariaLabel: string;
}

export function AnimatedFilterTabs<T extends string>({
  tabs,
  activeId,
  onChange,
  ariaLabel,
}: AnimatedFilterTabsProps<T>) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const buttonRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const [pill, setPill] = useState<{ left: number; width: number; ready: boolean }>({
    left: 0,
    width: 0,
    ready: false,
  });

  const measure = () => {
    const btn = buttonRefs.current[activeId];
    if (!btn) return;
    setPill({
      left: btn.offsetLeft,
      width: btn.offsetWidth,
      ready: true,
    });
  };

  useLayoutEffect(() => {
    measure();
    const container = containerRef.current;
    if (!container || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => measure());
    ro.observe(container);
    return () => ro.disconnect();
  }, [activeId, tabs]);

  return (
    <div
      ref={containerRef}
      className="relative flex items-center gap-0.5 bg-[#0d0d10] p-1 rounded-[20px] border border-white/[0.075]"
      role="tablist"
      aria-label={ariaLabel}
    >
      {/* Gliding Active Pill */}
      <span
        aria-hidden="true"
        style={{
          transform: `translate3d(${pill.left}px, 0, 0)`,
          width: `${pill.width}px`,
          opacity: pill.ready && pill.width > 0 ? 1 : 0,
        }}
        className="pointer-events-none absolute top-1 bottom-1 left-0 rounded-[20px] bg-[#1c1c23] border border-white/[0.15] transition-[transform,width,opacity] duration-260 ease-[cubic-bezier(0.22,1,0.36,1)] will-change-transform"
      />

      {tabs.map((tab) => {
        const isActive = activeId === tab.id;
        return (
          <button
            key={tab.id}
            ref={(el) => {
              buttonRefs.current[tab.id] = el;
            }}
            type="button"
            role="tab"
            aria-selected={isActive}
            onClick={() => onChange(tab.id)}
            className={`relative z-10 h-7 px-3 rounded-[20px] text-[12px] flex items-center gap-1.5 transition-colors duration-200 active:scale-[0.96] cursor-pointer ${
              isActive
                ? 'text-white font-semibold'
                : 'text-zinc-400 hover:text-zinc-200 font-normal'
            }`}
          >
            <span>{tab.label}</span>
            {typeof tab.count === 'number' && (
              <span
                className={`text-[10.5px] tabular-nums transition-colors duration-200 ${
                  isActive ? 'text-zinc-300' : 'text-zinc-500'
                }`}
              >
                {tab.count}
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
