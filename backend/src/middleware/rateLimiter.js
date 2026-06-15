const rateLimit = require('express-rate-limit');

// Limits how many new messages a single IP can send per minute.
// In a production app with auth, swap req.ip for req.user.id.
const chatLimiter = rateLimit({
  windowMs: 60 * 1000,  // 1 minute window
  max: 15,              // 15 requests per minute per IP
  standardHeaders: true,
  legacyHeaders: false,
  message: {
    error: 'Slow down — too many messages. Wait a moment and try again.',
  },
  keyGenerator: (req) => req.ip,
});

module.exports = { chatLimiter };
