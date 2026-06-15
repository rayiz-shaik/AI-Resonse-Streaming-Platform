import React, { useState, useRef, useCallback, useEffect } from 'react';
import { Message } from './Message';
import { MetricsBar } from './MetricsBar';
import { StreamControls } from './StreamControls';
import { useSSE } from '../hooks/useSSE';
import { sendMessage, regenerateResponse } from '../services/api';

export function ChatWindow() {
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState('');
  const [conversationId, setConversationId] = useState(null);
  const [streamingMsgId, setStreamingMsgId] = useState(null); // which msg is actively streaming
  const [isSending, setIsSending] = useState(false);
  const [lastMetrics, setLastMetrics] = useState(null);

  const bottomRef = useRef(null);
  const textareaRef = useRef(null);

  const { startStream, stop, isStreaming, streamingContent, error } = useSSE();

  // Keep scroll pinned to bottom as tokens arrive
  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingContent]);

  const handleSend = useCallback(async () => {
    const text = input.trim();
    if (!text || isSending || isStreaming) return;

    setInput('');
    setIsSending(true);
    setLastMetrics(null);

    // Add user message and an empty assistant placeholder to the UI immediately.
    // This gives instant feedback before the server even responds.
    const tempAssistantId = `pending-${Date.now()}`;
    setMessages(prev => [
      ...prev,
      { id: `user-${Date.now()}`, role: 'user', content: text },
      { id: tempAssistantId, role: 'assistant', content: '' },
    ]);

    try {
      const result = await sendMessage({ message: text, conversationId });

      // First message in a new chat — lock in the conversationId
      if (!conversationId) setConversationId(result.conversationId);

      // Replace the temp placeholder with the real DB-assigned ID
      setMessages(prev =>
        prev.map(m =>
          m.id === tempAssistantId
            ? { ...m, id: result.assistantMessageId }
            : m
        )
      );

      setStreamingMsgId(result.assistantMessageId);

      // Open the SSE stream — tokens will land in useSSE's streamingContent
      startStream(result.conversationId, result.assistantMessageId, (finalContent, metrics, wasStopped) => {
        // When stream ends, commit final content to the message list
        setMessages(prev =>
          prev.map(m =>
            m.id === result.assistantMessageId
              ? { ...m, content: finalContent, stopped: wasStopped }
              : m
          )
        );
        setLastMetrics(metrics);
        setStreamingMsgId(null);
      });
    } catch (err) {
      // Roll back the optimistic UI on failure
      setMessages(prev => prev.filter(m => !m.id.startsWith('pending-') && !m.id.startsWith('user-')));
      alert(err.message);
    } finally {
      setIsSending(false);
    }
  }, [input, isSending, isStreaming, conversationId, startStream]);

  const handleStop = useCallback(async () => {
    if (conversationId) await stop(conversationId);
  }, [conversationId, stop]);

  const handleRegenerate = useCallback(async () => {
    if (!conversationId || isStreaming) return;
    setLastMetrics(null);

    try {
      const result = await regenerateResponse(conversationId);

      // Wipe the last assistant message content in UI so it shows the cursor again
      setMessages(prev =>
        prev.map((m, i) =>
          i === prev.length - 1 && m.role === 'assistant'
            ? { ...m, content: '', stopped: false }
            : m
        )
      );

      setStreamingMsgId(result.assistantMessageId);

      startStream(result.conversationId, result.assistantMessageId, (finalContent, metrics, wasStopped) => {
        setMessages(prev =>
          prev.map(m =>
            m.id === result.assistantMessageId
              ? { ...m, content: finalContent, stopped: wasStopped }
              : m
          )
        );
        setLastMetrics(metrics);
        setStreamingMsgId(null);
      });
    } catch (err) {
      alert(err.message);
    }
  }, [conversationId, isStreaming, startStream]);

  // Enter = send, Shift+Enter = newline
  const handleKeyDown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  // Auto-resize textarea up to 160px
  const handleInput = (e) => {
    setInput(e.target.value);
    e.target.style.height = 'auto';
    e.target.style.height = `${Math.min(e.target.scrollHeight, 160)}px`;
  };

  // Merge live streaming content into the message being generated
  const displayMessages = messages.map(m =>
    m.id === streamingMsgId && isStreaming
      ? { ...m, content: streamingContent }
      : m
  );

  const lastMsg = displayMessages[displayMessages.length - 1];
  const canRegenerate = lastMsg?.role === 'assistant' && !isStreaming && messages.length >= 2;

  return (
    <div className="flex flex-col h-screen bg-[#0a0a0a]">

      {/* ── Header ─────────────────────────────────────────────────────── */}
      <header className="flex items-center justify-between px-6 py-4 border-b border-zinc-800/70">
        <div className="flex items-center gap-2.5">
          <div className={`w-2 h-2 rounded-full transition-colors ${isStreaming ? 'bg-indigo-400 animate-pulse' : 'bg-zinc-600'}`} />
          <span className="font-mono text-xs text-zinc-500 tracking-wide">
            {conversationId ? `chat / ${conversationId.slice(0, 8)}` : 'new conversation'}
          </span>
        </div>
        {isStreaming && (
          <span className="text-[10px] font-mono text-indigo-500 tracking-widest uppercase animate-pulse">
            generating
          </span>
        )}
      </header>

      {/* ── Messages ───────────────────────────────────────────────────── */}
      <main className="flex-1 overflow-y-auto px-5 py-6">
        {displayMessages.length === 0 && (
          <div className="flex flex-col items-center justify-center h-full gap-2 text-center select-none">
            <div className="text-5xl opacity-20">◈</div>
            <p className="text-zinc-600 text-sm font-mono">start typing below</p>
          </div>
        )}

        {displayMessages.map((msg, i) => (
          <Message
            key={msg.id || i}
            message={msg}
            isStreaming={msg.id === streamingMsgId && isStreaming}
          />
        ))}

        {error && (
          <p className="text-center text-red-500/70 text-xs font-mono py-2">{error}</p>
        )}

        <div ref={bottomRef} />
      </main>

      {/* ── Metrics bar ────────────────────────────────────────────────── */}
      <MetricsBar metrics={lastMetrics} />

      {/* ── Input area ─────────────────────────────────────────────────── */}
      <footer className="px-4 pb-5 pt-3 border-t border-zinc-800/70 bg-zinc-950/60">
        <div className="flex items-end gap-2 max-w-3xl mx-auto">

          {/* Textarea */}
          <textarea
            ref={textareaRef}
            value={input}
            onChange={handleInput}
            onKeyDown={handleKeyDown}
            placeholder={isStreaming ? 'Generating...' : 'Type a message — Enter to send'}
            rows={1}
            disabled={isStreaming}
            className="
              flex-1 bg-zinc-900 border border-zinc-700/80
              rounded-2xl px-4 py-3 text-sm text-zinc-200
              placeholder:text-zinc-600
              focus:outline-none focus:border-indigo-600/70
              resize-none transition-colors duration-150
              disabled:opacity-40
            "
            style={{ minHeight: '48px', maxHeight: '160px' }}
          />

          {/* Stop / Regenerate */}
          <StreamControls
            isStreaming={isStreaming}
            onStop={handleStop}
            onRegenerate={handleRegenerate}
            canRegenerate={canRegenerate}
          />

          {/* Send button — hidden while streaming */}
          {!isStreaming && (
            <button
              onClick={handleSend}
              disabled={!input.trim() || isSending}
              className="
                shrink-0 w-10 h-10 rounded-xl
                bg-indigo-600 hover:bg-indigo-500
                disabled:opacity-25 disabled:cursor-not-allowed
                flex items-center justify-center
                transition-colors duration-150
              "
            >
              <svg className="w-4 h-4 text-white" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2.5}>
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14M12 5l7 7-7 7" />
              </svg>
            </button>
          )}
        </div>
      </footer>
    </div>
  );
}
