require('dotenv').config();
const { GoogleGenerativeAI } = require('@google/generative-ai');

async function test() {
  console.log('Key loaded:', process.env.GEMINI_API_KEY ? 'YES' : 'NO - check your .env file');
  
  try {
    const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);
    const model = genAI.getGenerativeModel({ model: 'gemini-2.0-flash' });
    const result = await model.generateContent('Say hello in one word.');
    console.log('✅ API works! Response:', result.response.text());
  } catch (err) {
    console.error('❌ API failed:', err.message);
    if (err.status) console.error('   HTTP status:', err.status);
  }
}
test();