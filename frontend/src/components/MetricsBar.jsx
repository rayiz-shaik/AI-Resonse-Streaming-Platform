import React from 'react';

// Shown below the chat area after each completed AI response.
// Displays token count, time to first token, and total generation time.
export function MetricsBar({ metrics }) {
  if (!metrics) return null;

  const ttft = metrics.time_to_first_token_ms;
  const total = metrics.total_latency_ms;
  const speed = total > 0
    ? ((metrics.tokens_generated / total) * 1000).toFixed(1)
    : null;

  return (
    <div className="flex items-center gap-4 px-5 py-2 border-t border-zinc-800/60 bg-zinc-950/80 text-[11px] font-mono text-zinc-600">
      <span>
        <span className="text-zinc-400">{metrics.tokens_generated}</span> tokens
      </span>
      {ttft != null && (
        <span>
          first token <span className="text-zinc-400">{ttft}ms</span>
        </span>
      )}
      {total != null && (
        <span>
          total <span className="text-zinc-400">{(total / 1000).toFixed(2)}s</span>
        </span>
      )}
      {speed && (
        <span>
          <span className="text-zinc-400">{speed}</span> tok/s
        </span>
      )}
    </div>
  );
}
