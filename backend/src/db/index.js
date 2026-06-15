const Database = require('better-sqlite3');
const fs = require('fs');
const path = require('path');

const DB_PATH = path.join(__dirname, '../../data/chat.db');
const SCHEMA_PATH = path.join(__dirname, 'schema.sql');

// Make sure /data directory exists before opening the DB
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

const db = new Database(DB_PATH);

// WAL mode allows concurrent reads while a write is happening.
// This matters because SSE streams read messages while the AI is writing tokens.
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Boot the schema (CREATE TABLE IF NOT EXISTS — safe to run every startup)
const schema = fs.readFileSync(SCHEMA_PATH, 'utf8');
db.exec(schema);

// ─── Conversations ────────────────────────────────────────────────────────────

function createConversation(id) {
  const now = Date.now();
  db.prepare(`
    INSERT INTO conversations (id, created_at, updated_at)
    VALUES (?, ?, ?)
  `).run(id, now, now);
  return getConversation(id);
}

function getConversation(id) {
  return db.prepare(`SELECT * FROM conversations WHERE id = ?`).get(id);
}

function updateConversationTimestamp(id) {
  db.prepare(`
    UPDATE conversations
    SET updated_at = ?, message_count = message_count + 1
    WHERE id = ?
  `).run(Date.now(), id);
}

function updateConversationSummary(id, summary) {
  db.prepare(`UPDATE conversations SET summary = ? WHERE id = ?`).run(summary, id);
}

// ─── Messages ─────────────────────────────────────────────────────────────────

function createMessage(id, conversationId, role, content, isComplete = true) {
  const now = Date.now();
  db.prepare(`
    INSERT INTO messages (id, conversation_id, role, content, created_at, is_complete)
    VALUES (?, ?, ?, ?, ?, ?)
  `).run(id, conversationId, role, content, now, isComplete ? 1 : 0);
  updateConversationTimestamp(conversationId);
  return getMessage(id);
}

function getMessage(id) {
  return db.prepare(`SELECT * FROM messages WHERE id = ?`).get(id);
}

function updateMessageContent(id, content, isComplete = false) {
  db.prepare(`
    UPDATE messages SET content = ?, is_complete = ? WHERE id = ?
  `).run(content, isComplete ? 1 : 0, id);
}

function getConversationMessages(conversationId) {
  return db.prepare(`
    SELECT * FROM messages
    WHERE conversation_id = ?
    ORDER BY created_at ASC
  `).all(conversationId);
}

function getLastAssistantMessage(conversationId) {
  return db.prepare(`
    SELECT * FROM messages
    WHERE conversation_id = ? AND role = 'assistant'
    ORDER BY created_at DESC
    LIMIT 1
  `).get(conversationId);
}

// ─── Metrics ──────────────────────────────────────────────────────────────────

function createMetric(id, conversationId, messageId) {
  db.prepare(`
    INSERT INTO metrics (id, conversation_id, message_id, created_at)
    VALUES (?, ?, ?, ?)
  `).run(id, conversationId, messageId, Date.now());
}

function updateMetric(messageId, updates) {
  const fields = Object.keys(updates).map(k => `${k} = ?`).join(', ');
  const values = [...Object.values(updates), messageId];
  db.prepare(`UPDATE metrics SET ${fields} WHERE message_id = ?`).run(...values);
}

function getMetric(messageId) {
  return db.prepare(`SELECT * FROM metrics WHERE message_id = ?`).get(messageId);
}

module.exports = {
  createConversation,
  getConversation,
  updateConversationSummary,
  createMessage,
  getMessage,
  updateMessageContent,
  getConversationMessages,
  getLastAssistantMessage,
  createMetric,
  updateMetric,
  getMetric,
};
