import React from 'react';

// Renders inline code, bold, and line breaks from the AI response.
// Intentionally minimal — not a full markdown parser, just enough to look good.
function renderContent(text) {
  return text.split('\n').map((line, i, arr) => {
    // Split on **bold** markers
    const parts = line.split(/\*\*(.*?)\*\*/g);
    return (
      <span key={i}>
        {parts.map((part, j) =>
          j % 2 === 1
            ? <strong key={j} className="font-semibold text-white">{part}</strong>
            : part
        )}
        {i < arr.length - 1 && <br />}
      </span>
    );
  });
}

export function Message({ message, isStreaming = false }) {
  const isUser = message.role === 'user';

  return (
    <div className={`flex gap-3 mb-5 msg-enter ${isUser ? 'flex-row-reverse' : 'flex-row'}`}>
      {/* Avatar bubble */}
      <div className={`
        shrink-0 w-7 h-7 rounded-full flex items-center justify-center
        text-[10px] font-mono font-bold tracking-wider
        ${isUser
          ? 'bg-indigo-600 text-white'
          : 'bg-zinc-800 text-zinc-400 border border-zinc-700'}
      `}>
        {isUser ? 'YOU' : 'AI'}
      </div>

      {/* Message bubble */}
      <div className={`
        max-w-[78%] px-4 py-3 rounded-2xl text-sm leading-relaxed break-words
        ${isUser
          ? 'bg-indigo-600 text-white rounded-tr-sm'
          : 'bg-zinc-900 text-zinc-200 border border-zinc-800/80 rounded-tl-sm'}
        ${isStreaming ? 'streaming-cursor' : ''}
      `}>
        {message.content
          ? renderContent(message.content)
          : isStreaming
            ? <span className="text-zinc-500 text-xs">thinking</span>
            : <span className="text-zinc-600 italic text-xs">empty</span>
        }

        {/* Stopped indicator */}
        {message.stopped && !isStreaming && (
          <span className="block mt-2 text-[10px] text-zinc-500 font-mono">
            — generation stopped
          </span>
        )}
      </div>
    </div>
  );
}
