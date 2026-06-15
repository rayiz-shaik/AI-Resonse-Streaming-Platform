const express = require('express');
const { v4: uuidv4 } = require('uuid');
const db = require('../db');
const { streamAIResponse, stopGeneration } = require('../services/ai');
const { chatLimiter } = require('../middleware/rateLimiter');

const router = express.Router();

// ─── POST /chat ───────────────────────────────────────────────────────────────
// Accepts a user message, creates (or continues) a conversation,
// saves the user message, pre-creates an empty assistant message,
// and returns IDs so the client knows what to stream next.
router.post('/', chatLimiter, (req, res) => {
  const { message, conversationId: existingId } = req.body;

  if (!message || typeof message !== 'string' || !message.trim()) {
    return res.status(400).json({ error: 'Message cannot be empty.' });
  }

  let conversationId = existingId;

  if (!conversationId) {
    // Brand new conversation
    conversationId = uuidv4();
    db.createConversation(conversationId);
  } else {
    // Make sure it actually exists
    const existing = db.getConversation(conversationId);
    if (!existing) {
      return res.status(404).json({ error: 'Conversation not found.' });
    }
  }

  // Persist user message
  const userMessageId = uuidv4();
  db.createMessage(userMessageId, conversationId, 'user', message.trim());

  // Pre-create an empty assistant placeholder.
  // The streaming endpoint will fill this in token by token.
  // This way, even if the client disconnects mid-stream, we know which row to update.
  const assistantMessageId = uuidv4();
  db.createMessage(assistantMessageId, conversationId, 'assistant', '', false);

  res.json({ conversationId, userMessageId, assistantMessageId });
});

// ─── GET /chat/:conversationId/stream ─────────────────────────────────────────
// SSE endpoint. The client opens this after POST /chat.
// If the message is already complete (reconnect scenario), we replay it instantly.
// Otherwise we call the AI and stream tokens as they arrive.
router.get('/:conversationId/stream', async (req, res) => {
  const { conversationId } = req.params;
  const { messageId } = req.query;

  const conversation = db.getConversation(conversationId);
  if (!conversation) {
    return res.status(404).json({ error: 'Conversation not found.' });
  }

  // SSE headers — these tell the browser this is a persistent event stream
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no'); // prevents nginx from buffering the stream

  // Reconnect case: client came back after a disconnect
  if (messageId) {
    const existingMsg = db.getMessage(messageId);
    if (existingMsg?.is_complete) {
      // Already done — replay the full content then close
      res.write(`data: ${JSON.stringify({ type: 'replay', content: existingMsg.content, messageId })}\n\n`);
      res.write(`data: ${JSON.stringify({ type: 'done' })}\n\n`);
      return res.end();
    }
  }

  // Confirm the connection is alive before we start generating
  res.write(`data: ${JSON.stringify({ type: 'connected' })}\n\n`);

  // Find the assistant message to stream into
  const assistantMessageId = messageId || db.getLastAssistantMessage(conversationId)?.id;
  if (!assistantMessageId) {
    res.write(`data: ${JSON.stringify({ type: 'error', message: 'No pending message to stream.' })}\n\n`);
    return res.end();
  }

  // If client disconnects (tab close, network drop), stop the AI generation
  // but keep whatever content was already saved to DB
  req.on('close', () => {
    stopGeneration(conversationId);
  });

  await streamAIResponse({ conversationId, assistantMessageId, res });
});

// ─── POST /chat/:conversationId/stop ──────────────────────────────────────────
// Explicit "Stop" button — aborts the active stream for this conversation
router.post('/:conversationId/stop', (req, res) => {
  const { conversationId } = req.params;
  const stopped = stopGeneration(conversationId);
  res.json({ stopped });
});

// ─── POST /chat/:conversationId/regenerate ────────────────────────────────────
// Clears the last assistant message content and marks it incomplete
// so the stream endpoint will re-run the AI for that same message slot.
router.post('/:conversationId/regenerate', (req, res) => {
  const { conversationId } = req.params;

  // Stop whatever might still be running
  stopGeneration(conversationId);

  const lastAssistant = db.getLastAssistantMessage(conversationId);
  if (!lastAssistant) {
    return res.status(400).json({ error: 'Nothing to regenerate.' });
  }

  // Reset the message so it streams fresh
  db.updateMessageContent(lastAssistant.id, '', false);

  res.json({ conversationId, assistantMessageId: lastAssistant.id });
});

// ─── GET /chat/:conversationId ────────────────────────────────────────────────
// Returns the full conversation history (used when loading a saved chat)
router.get('/:conversationId', (req, res) => {
  const { conversationId } = req.params;
  const conversation = db.getConversation(conversationId);
  if (!conversation) {
    return res.status(404).json({ error: 'Conversation not found.' });
  }
  const messages = db.getConversationMessages(conversationId);
  res.json({ conversation, messages });
});

module.exports = router;
