const BASE = 'http://localhost:3001';

// Send a user message and get back IDs for the conversation + messages
export async function sendMessage({ message, conversationId }) {
  const res = await fetch(`${BASE}/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, conversationId }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to send message');
  }
  return res.json();
}

// Tell the backend to abort the active stream for this conversation
export async function stopGeneration(conversationId) {
  const res = await fetch(`${BASE}/chat/${conversationId}/stop`, { method: 'POST' });
  return res.json();
}

// Reset the last assistant message and prepare for re-streaming
export async function regenerateResponse(conversationId) {
  const res = await fetch(`${BASE}/chat/${conversationId}/regenerate`, { method: 'POST' });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err.error || 'Failed to regenerate');
  }
  return res.json();
}

// Open an SSE connection and wire up callbacks for each event type.
// Returns the EventSource so the caller can close it manually if needed.
export function createSSEConnection(conversationId, messageId, callbacks) {
  const url = new URL(`${BASE}/chat/${conversationId}/stream`);
  if (messageId) url.searchParams.set('messageId', messageId);

  const es = new EventSource(url.toString());

  es.onmessage = (e) => {
    try {
      const data = JSON.parse(e.data);
      switch (data.type) {
        case 'connected': callbacks.onConnected?.(); break;
        case 'token':    callbacks.onToken?.(data.content); break;
        case 'replay':   callbacks.onReplay?.(data.content); break;
        case 'done':     callbacks.onDone?.(data.metrics); es.close(); break;
        case 'stopped':  callbacks.onStopped?.(data.metrics); es.close(); break;
        case 'error':    callbacks.onError?.(data.message); es.close(); break;
      }
    } catch {
      callbacks.onError?.('Unexpected response from server.');
    }
  };

  es.onerror = () => {
    callbacks.onError?.('Connection interrupted.');
  };

  return es;
}
