import React, { useState, useEffect, useCallback } from 'react';
import { Delete, Lock, ArrowRight, Wifi } from 'lucide-react';
import prismLogo from '../../assets/Prism.png';

interface PinGateProps {
  hostName: string;
  lockMessage?: string | null;
  savedName?: string;
  pinLengths?: number[];
  onClearSavedName?: () => void;
  onSubmitPin: (pin: string) => Promise<void>;
}

export const PinGate: React.FC<PinGateProps> = ({
  hostName,
  lockMessage,
  savedName,
  pinLengths = [4],
  onClearSavedName,
  onSubmitPin,
}) => {
  const [pin, setPin] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(lockMessage || null);
  const [shaking, setShaking] = useState(false);

  const normalizedLengths = pinLengths.length > 0 ? pinLengths : [4];
  const maxPinLen = Math.min(6, Math.max(4, ...normalizedLengths));

  useEffect(() => {
    if (lockMessage) setError(lockMessage);
  }, [lockMessage]);

  const tryUnlock = useCallback(
    async (candidate: string) => {
      if (submitting || candidate.length < 4) return;
      setSubmitting(true);
      setError(null);
      try {
        await onSubmitPin(candidate);
      } catch (err: any) {
        setError(err?.message || 'Incorrect PIN');
        setShaking(true);
        navigator.vibrate?.([30, 40, 30]);
        setTimeout(() => {
          setShaking(false);
          setPin('');
        }, 380);
      } finally {
        setSubmitting(false);
      }
    },
    [onSubmitPin, submitting]
  );

  const pressDigit = useCallback(
    (d: string) => {
      if (submitting || pin.length >= maxPinLen) return;
      navigator.vibrate?.(10);
      setError(null);
      const next = pin + d;
      setPin(next);
      // Automatically submit once the expected PIN length is reached
      if (
        (normalizedLengths.length === 1 && next.length === normalizedLengths[0]) ||
        (normalizedLengths.length > 1 && next.length === maxPinLen)
      ) {
        tryUnlock(next);
      }
    },
    [maxPinLen, normalizedLengths, pin, submitting, tryUnlock]
  );

  const handleBackspace = useCallback(() => {
    if (submitting || pin.length === 0) return;
    navigator.vibrate?.(8);
    setPin((p) => p.slice(0, -1));
  }, [pin.length, submitting]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key >= '0' && e.key <= '9') {
        pressDigit(e.key);
      } else if (e.key === 'Backspace') {
        handleBackspace();
      } else if (e.key === 'Enter' && pin.length >= 4) {
        tryUnlock(pin);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [handleBackspace, pin, pressDigit, submitting, tryUnlock]);

  const digits = ['1', '2', '3', '4', '5', '6', '7', '8', '9'];

  return (
    <div className="min-h-[100dvh] w-full bg-[#060608] flex flex-col items-center justify-between px-6 py-8 pb-[max(2rem,env(safe-area-inset-bottom))] select-none relative overflow-hidden">
      {/* Top Host Header */}
      <div className="w-full max-w-sm flex items-center justify-between pt-1 relative z-10">
        <div className="flex items-center gap-2.5">
          <img src={prismLogo} alt="PRISM" className="w-5 h-5 object-contain" />
          <span className="text-[14.5px] font-semibold tracking-tight text-white">Prism Deck</span>
        </div>
        <div className="flex items-center gap-1.5 px-3 py-1 rounded-[20px] bg-[#111114] border border-white/[0.08] text-[11px] font-medium text-zinc-300">
          <Wifi size={12} className="text-zinc-300" />
          <span className="max-w-[130px] truncate">{hostName || 'PRISM PC'}</span>
        </div>
      </div>

      {/* PIN Display */}
      <div className="w-full max-w-xs flex flex-col items-center gap-4 my-auto relative z-10 prism-mobile-enter">
        <div className="w-11 h-11 rounded-full bg-white text-[#060608] flex items-center justify-center">
          <Lock size={18} strokeWidth={2.2} />
        </div>

        <div className="text-center space-y-1">
          <h1 className="text-[19px] font-semibold tracking-tight text-white">Enter PIN</h1>
          <p className="text-[12.5px] text-zinc-400">
            Owner or Friend PIN from Prism
          </p>
          {savedName && (
            <div className="pt-1 flex items-center justify-center">
              <span className="inline-flex items-center gap-1.5 px-3 py-0.5 rounded-[20px] bg-[#111114] border border-white/[0.08] text-[11px] text-zinc-300">
                <span>
                  <strong className="text-white">{savedName}</strong>
                </span>
                {onClearSavedName && (
                  <button
                    type="button"
                    onClick={onClearSavedName}
                    className="font-semibold text-white hover:underline cursor-pointer"
                  >
                    Change
                  </button>
                )}
              </span>
            </div>
          )}
        </div>

        {/* PIN Slots */}
        <div className={`flex items-center justify-center gap-2.5 py-2 ${shaking ? 'animate-pin-shake' : ''}`}>
          {Array.from({ length: Math.max(4, maxPinLen) }, (_, idx) => {
            const filled = idx < pin.length;
            return (
              <div
                key={idx}
                className={`w-11 h-13 rounded-[16px] border flex items-center justify-center font-mono-tabular text-[22px] font-bold transition-all duration-150 ${
                  filled
                    ? 'bg-[#1a1a22] border-white text-white scale-105'
                    : 'bg-[#111114] border-white/[0.08] text-zinc-600'
                }`}
              >
                {filled ? '•' : ''}
              </div>
            );
          })}
        </div>

        {/* Feedback */}
        <div className="h-5 flex items-center justify-center">
          {error && <span className="text-[12.5px] font-medium text-rose-400">{error}</span>}
        </div>

        {/* Numeric Keypad */}
        <div className="w-full grid grid-cols-3 gap-2.5 pt-1">
          {digits.map((d) => (
            <button
              key={d}
              type="button"
              onClick={() => pressDigit(d)}
              className="h-14 rounded-[20px] bg-[#111114] active:bg-[#1e1e26] border border-white/[0.075] text-[21px] font-semibold text-white transition-all duration-150 active:scale-95 cursor-pointer"
            >
              {d}
            </button>
          ))}

          <button
            type="button"
            onClick={handleBackspace}
            disabled={pin.length === 0 || submitting}
            aria-label="Delete digit"
            className="h-14 rounded-[20px] bg-[#0d0d10] active:bg-[#1a1a22] border border-white/[0.065] text-zinc-300 flex items-center justify-center disabled:opacity-35 active:scale-95 transition-all duration-150 cursor-pointer"
          >
            <Delete size={19} />
          </button>

          <button
            type="button"
            onClick={() => pressDigit('0')}
            className="h-14 rounded-[20px] bg-[#111114] active:bg-[#1e1e26] border border-white/[0.075] text-[21px] font-semibold text-white transition-all duration-150 active:scale-95 cursor-pointer"
          >
            0
          </button>

          <button
            type="button"
            onClick={() => tryUnlock(pin)}
            disabled={pin.length < 4 || submitting}
            aria-label="Unlock"
            className={`h-14 rounded-[20px] border flex items-center justify-center font-bold transition-all duration-150 active:scale-95 cursor-pointer ${
              pin.length >= 4
                ? 'bg-white border-white text-[#060608]'
                : 'bg-[#0d0d10] border-white/[0.065] text-zinc-500 opacity-50'
            }`}
          >
            {submitting ? (
              <span className="w-5 h-5 rounded-full border-2 border-[#060608]/30 border-t-[#060608] animate-spin" />
            ) : (
              <ArrowRight size={21} strokeWidth={2.4} />
            )}
          </button>
        </div>
      </div>

      <p className="text-[11px] text-zinc-500 relative z-10">
        PIN required on each session
      </p>
    </div>
  );
};
