// Tracks timing and token counts for a single streaming session.
// One instance is created per AI response, lives until the stream ends.
class StreamMetrics {
  constructor() {
    this.startTime = Date.now();
    this.firstTokenTime = null;
    this.tokenCount = 0;
  }

  // Called on the very first token that arrives from the AI
  recordFirstToken() {
    if (!this.firstTokenTime) {
      this.firstTokenTime = Date.now();
    }
  }

  addTokens(count = 1) {
    this.tokenCount += count;
  }

  // Returns the final snapshot — call this when the stream ends
  finish() {
    const now = Date.now();
    return {
      tokens_generated: this.tokenCount,
      time_to_first_token_ms: this.firstTokenTime
        ? this.firstTokenTime - this.startTime
        : null,
      total_latency_ms: now - this.startTime,
    };
  }
}

module.exports = { StreamMetrics };
