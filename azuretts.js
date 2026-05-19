const rp = require('request-promise');
const xmlbuilder = require('xmlbuilder');
require('dotenv').config();

const subscriptionKey = process.env.SUBSCRIPTIONKEY;

function getAccessToken(key) {
  return rp({
    method: 'POST',
    uri: 'https://centralindia.api.cognitive.microsoft.com/sts/v1.0/issuetoken',
    headers: { 'Ocp-Apim-Subscription-Key': key },
  });
}

// Convert text to µ-law audio and stream chunks over the WebSocket back to EnableX.
// Calls onComplete when all audio data has been sent (or on error).
async function playTextToSpeech(ws, voice_id, stream_id, text, onComplete) {
  let accessToken;
  try {
    accessToken = await getAccessToken(subscriptionKey);
  } catch (err) {
    console.error('[TTS] Failed to get Azure access token:', err.message);
    if (onComplete) onComplete();
    return;
  }

  const ssml = xmlbuilder.create('speak')
    .att('version', '1.0')
    .att('xmlns', 'http://www.w3.org/2001/10/synthesis')
    .att('xml:lang', 'en-US')
    .ele('voice')
    .att('name', 'en-US-JennyNeural')
    .txt(text)
    .end()
    .toString();

  console.log(`[TTS] Speaking: "${text}"`);

  let seq = 0;

  rp({
    method: 'POST',
    baseUrl: 'https://centralindia.tts.speech.microsoft.com/',
    url: 'cognitiveservices/v1',
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'cache-control': 'no-cache',
      'User-Agent': 'enablex-tts',
      'X-Microsoft-OutputFormat': 'raw-8khz-8bit-mono-mulaw',
      'Content-Type': 'application/ssml+xml',
    },
    body: ssml,
  })
    .on('response', (response) => {
      console.log(`[TTS] Azure response: ${response.statusCode} ${response.statusMessage}`);
      if (response.statusCode === 200) {
        response.on('data', (chunk) => {
          if (ws.readyState === ws.OPEN) {
            ws.send(JSON.stringify({
              event: 'media',
              voice_id,
              stream_id,
              media: {
                seq: seq++,
                timestamp: Date.now(),
                format: { encoding: 'ulaw', sample_rate: 8000, channels: 1 },
                payload: chunk.toString('base64'),
              },
            }));
          }
        });
      } else {
        console.error(`[TTS] Request failed with status ${response.statusCode}`);
        if (onComplete) onComplete();
      }
    })
    .on('end', () => {
      console.log(`[TTS] Stream complete for: "${text}"`);
      if (onComplete) onComplete();
    })
    .on('error', (err) => {
      console.error('[TTS] Request error:', err.message);
      if (onComplete) onComplete();
    });
}

exports.startPlay = function (ws, voice_id, stream_id, text, onComplete) {
  playTextToSpeech(ws, voice_id, stream_id, text, onComplete);
};
