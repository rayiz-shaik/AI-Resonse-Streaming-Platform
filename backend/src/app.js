require('dotenv').config();
const express = require('express');
const cors = require('cors');
const chatRouter = require('./routes/chat');

const app = express();
const PORT = process.env.PORT || 3001;

// Catch anything that slips past try/catch blocks — logs the real error
process.on('unhandledRejection', (reason) => {
  console.error('[unhandled rejection]', reason);
});

app.use(cors({
  origin: 'http://localhost:5173',
  credentials: true,
}));

app.use(express.json());

app.get('/health', (req, res) => {
  // Also validates the API key is at least set (not that it's valid)
  res.json({
    status: 'ok',
    timestamp: Date.now(),
    gemini_key_set: !!process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'your_gemini_api_key_here',
  });
});

app.use('/chat', chatRouter);

app.use((err, req, res, next) => {
  console.error('[express error]', err.stack);
  res.status(500).json({ error: 'Internal server error.' });
});

app.listen(PORT, () => {
  console.log(`\n  Backend running  →  http://localhost:${PORT}`);
  console.log(`  Health check     →  http://localhost:${PORT}/health`);
  const keySet = !!process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'your_gemini_api_key_here';
  console.log(`  Gemini key set   →  ${keySet ? 'YES ✓' : 'NO ✗  ← open .env and paste your key'}\n`);
});
