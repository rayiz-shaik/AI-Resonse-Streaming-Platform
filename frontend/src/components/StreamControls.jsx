import React from 'react';

// Two-state control: shows Stop while streaming, Regenerate when idle.
// Only one appears at a time.
export function StreamControls({ isStreaming, onStop, onRegenerate, canRegenerate }) {
  if (isStreaming) {
    return (
      <button
        onClick={onStop}
        className="
          flex items-center gap-1.5 px-3 py-2 text-xs font-mono
          bg-zinc-800 hover:bg-red-950/60
          text-zinc-400 hover:text-red-400
          border border-zinc-700 hover:border-red-900
          rounded-xl transition-all duration-150 shrink-0
        "
      >
        <span className="w-2 h-2 rounded-sm bg-current" />
        Stop
      </button>
    );
  }

  if (canRegenerate) {
    return (
      <button
        onClick={onRegenerate}
        className="
          flex items-center gap-1.5 px-3 py-2 text-xs font-mono
          bg-zinc-800 hover:bg-zinc-700
          text-zinc-500 hover:text-zinc-200
          border border-zinc-700
          rounded-xl transition-all duration-150 shrink-0
        "
      >
        ↺ Retry
      </button>
    );
  }

  return null;
}
