import { useRef, useState, useCallback } from 'react';
import { createSSEConnection, stopGeneration } from '../services/api';

// Encapsulates the entire SSE lifecycle so ChatWindow stays clean.
// - Manages the EventSource ref (so React re-renders don't recreate it)
// - Buffers incoming tokens and exposes streamingContent for live display
// - Cleans up properly on stop, done, or error
export function useSSE() {
  const esRef = useRef(null);       // The active EventSource connection
  const [isStreaming, setIsStreaming] = useState(false);
  const [streamingContent, setStreamingContent] = useState('');
  const [metrics, setMetrics] = useState(null);
  const [error, setError] = useState(null);

  const startStream = useCallback((conversationId, messageId, onComplete) => {
    // Close any lingering connection before starting a new one
    if (esRef.current) esRef.current.close();

    setIsStreaming(true);
    setStreamingContent('');
    setError(null);
    setMetrics(null);

    // Local buffer — we accumulate tokens here and sync to state on each chunk.
    // Using a local var (not state) avoids stale closures inside the SSE callback.
    let buffer = '';

    const es = createSSEConnection(conversationId, messageId, {
      onConnected: () => setIsStreaming(true),

      onToken: (token) => {
        buffer += token;
        setStreamingContent(buffer); // triggers a re-render with the latest content
      },

      onReplay: (content) => {
        buffer = content;
        setStreamingContent(content);
      },

      onDone: (m) => {
        setIsStreaming(false);
        setMetrics(m || null);
        onComplete?.(buffer, m, false);
        buffer = '';
      },

      onStopped: (m) => {
        setIsStreaming(false);
        setMetrics(m || null);
        onComplete?.(buffer, m, true); // third arg = wasStopped
        buffer = '';
      },

      onError: (msg) => {
        setError(msg);
        setIsStreaming(false);
      },
    });

    esRef.current = es;
  }, []);

  const stop = useCallback(async (conversationId) => {
    if (esRef.current) esRef.current.close();
    if (conversationId) await stopGeneration(conversationId);
    setIsStreaming(false);
  }, []);

  const cleanup = useCallback(() => {
    if (esRef.current) { esRef.current.close(); esRef.current = null; }
  }, []);

  return { startStream, stop, cleanup, isStreaming, streamingContent, metrics, error };
}
