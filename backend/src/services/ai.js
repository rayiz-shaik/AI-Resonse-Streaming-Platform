const { GoogleGenerativeAI } = require('@google/generative-ai');
const { v4: uuidv4 } = require('uuid');
const db = require('../db');
const { StreamMetrics } = require('./metrics');

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

// Tracks active streams so we can abort them on Stop or disconnect
// Key: conversationId → Value: AbortController
const activeStreams = new Map();

function stopGeneration(conversationId) {
  const controller = activeStreams.get(conversationId);
  if (controller) {
    controller.abort();
    activeStreams.delete(conversationId);
    return true;
  }
  return false;
}

// Gemini's chat history has strict rules:
//   1. Must alternate user → model → user → model
//   2. Cannot end on a "user" turn (the current prompt handles that)
//   3. Cannot start with a "model" turn
// This function sanitizes DB messages into a valid Gemini history array.
function buildGeminiHistory(messages, excludeId) {
  const filtered = messages
    .filter(m => m.id !== excludeId && m.content.trim() !== '')
    .map(m => ({
      role: m.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: m.content }],
    }));

  // Walk through and ensure strict alternation.
  // If two consecutive turns have the same role, merge them.
  const cleaned = [];
  for (const msg of filtered) {
    const last = cleaned[cleaned.length - 1];
    if (last && last.role === msg.role) {
      // Merge into the previous turn instead of creating a duplicate role
      last.parts[0].text += '\n' + msg.parts[0].text;
    } else {
      cleaned.push({ role: msg.role, parts: [{ text: msg.parts[0].text }] });
    }
  }

  // History must not end on 'user' — the current prompt is the user turn.
  // If it does, pop that last user message and return it separately
  // so we can prepend it to the current prompt instead.
  let extraUserContext = '';
  if (cleaned.length > 0 && cleaned[cleaned.length - 1].role === 'user') {
    extraUserContext = cleaned.pop().parts[0].text + '\n';
  }

  // History must not start with 'model'
  if (cleaned.length > 0 && cleaned[0].role === 'model') {
    cleaned.shift();
  }

  return { history: cleaned, extraUserContext };
}

async function streamAIResponse({ conversationId, assistantMessageId, res }) {
  const controller = new AbortController();
  activeStreams.set(conversationId, controller);

  const metrics = new StreamMetrics();
  const metricId = uuidv4();
  db.createMetric(metricId, conversationId, assistantMessageId);

  const allMessages = db.getConversationMessages(conversationId);
  const convo = db.getConversation(conversationId);

  // Get the current user's message (the one right before the assistant placeholder)
  const userMessage = allMessages
    .filter(m => m.role === 'user')
    .slice(-1)[0];

  if (!userMessage) {
    res.write(`data: ${JSON.stringify({ type: 'error', message: 'No user message found.' })}\n\n`);
    res.end();
    activeStreams.delete(conversationId);
    return;
  }

  // Build valid Gemini history from everything BEFORE the current user message
  const previousMessages = allMessages.filter(
    m => m.id !== assistantMessageId && m.id !== userMessage.id
  );

  const { history, extraUserContext } = buildGeminiHistory(previousMessages, assistantMessageId);

  // The actual prompt = current user message (+ any orphaned context if needed)
  let promptText = userMessage.content;
  if (extraUserContext) promptText = extraUserContext + promptText;

  // Inject summary as a synthetic exchange at the start of history if available
  if (convo.summary && history.length === 0) {
    // Only inject when history is short — avoids doubling context
    promptText = `[Context from earlier: ${convo.summary}]\n\n${promptText}`;
  }

  let accumulatedContent = '';
  let aborted = false;

  try {
    const model = genAI.getGenerativeModel({
      model: 'gemini-2.0-flash',
      generationConfig: {
        temperature: 0.9,
        maxOutputTokens: 1024,
      },
    });

    const chat = model.startChat({ history });

    console.log(`[stream] Starting for conversation ${conversationId.slice(0, 8)}, history=${history.length} turns`);

    const result = await chat.sendMessageStream(promptText);

    for await (const chunk of result.stream) {
      if (controller.signal.aborted) {
        aborted = true;
        break;
      }

      let token = '';
      try {
        token = chunk.text();
      } catch {
        // Gemini sometimes sends chunks with no text (metadata chunks) — skip them
        continue;
      }

      if (token) {
        accumulatedContent += token;
        metrics.recordFirstToken();
        metrics.addTokens(token.length);
        res.write(`data: ${JSON.stringify({ type: 'token', content: token })}\n\n`);
      }
    }

    const finalMetrics = metrics.finish();
    db.updateMessageContent(assistantMessageId, accumulatedContent, !aborted);
    db.updateMetric(assistantMessageId, finalMetrics);

    const eventType = aborted ? 'stopped' : 'done';
    res.write(`data: ${JSON.stringify({ type: eventType, metrics: finalMetrics, messageId: assistantMessageId })}\n\n`);

    console.log(`[stream] ${eventType} — ${finalMetrics.tokens_generated} tokens in ${finalMetrics.total_latency_ms}ms`);

    // Background summarization every 10 messages (fire and forget)
    const msgCount = db.getConversationMessages(conversationId).length;
    if (msgCount >= 10 && msgCount % 10 === 0) {
      triggerBackgroundSummarization(conversationId).catch(err =>
        console.error('[summary] Failed:', err.message)
      );
    }

  } catch (err) {
    if (controller.signal.aborted || err.name === 'AbortError') {
      db.updateMessageContent(assistantMessageId, accumulatedContent, false);
      res.write(`data: ${JSON.stringify({ type: 'stopped', messageId: assistantMessageId })}\n\n`);
    } else {
      // Log the FULL error so you can see exactly what Gemini rejected
      console.error('[stream] Gemini error:', err.message);
      if (err.status) console.error('[stream] HTTP status:', err.status);
      if (err.errorDetails) console.error('[stream] Details:', JSON.stringify(err.errorDetails));

      // Send a meaningful message to the frontend based on error type
      let userMessage2 = 'Generation failed. Please try again.';
      if (err.status === 400) userMessage2 = 'Bad request to AI — likely a history format issue. Refresh and try again.';
      if (err.status === 401 || err.status === 403) userMessage2 = 'Invalid API key. Check your GEMINI_API_KEY in .env';
      if (err.status === 429) userMessage2 = 'Rate limit hit. Wait a moment and try again.';
      if (err.status === 503) userMessage2 = 'Gemini is temporarily unavailable. Try again in a few seconds.';

      res.write(`data: ${JSON.stringify({ type: 'error', message: userMessage2 })}\n\n`);
    }
  } finally {
    activeStreams.delete(conversationId);
    res.end();
  }
}

async function triggerBackgroundSummarization(conversationId) {
  const messages = db.getConversationMessages(conversationId);
  const transcript = messages
    .filter(m => m.content.trim())
    .map(m => `${m.role.toUpperCase()}: ${m.content}`)
    .join('\n\n');

  const model = genAI.getGenerativeModel({ model: 'gemini-2.0-flash' });
  const result = await model.generateContent(
    `Summarize this conversation in 2-3 sentences, keeping key topics and context:\n\n${transcript}`
  );

  const summary = result.response.text();
  if (summary) {
    db.updateConversationSummary(conversationId, summary);
    console.log(`[summary] Updated for ${conversationId.slice(0, 8)}`);
  }
}

module.exports = { streamAIResponse, stopGeneration };
