const fs = require('fs');
const http = require('http');
const https = require('https');
const sdk = require('microsoft-cognitiveservices-speech-sdk');
const WebSocket = require('ws');
const { WaveFile } = require('wavefile');
const { constants } = require('crypto');
require('dotenv').config();

const azureplay = require('./azuretts');
const state = require('./sharedState');

const WS_PORT = process.env.WS_PORT || 9091;
const GREETING_TEXT = process.env.GREETING_TEXT || 'Hello, thank you for calling. How can I help you today?';

// Build the server — use HTTPS/WSS when SSL is configured, plain HTTP/WS otherwise
let server;
if (process.env.LISTEN_SSL !== 'false') {
  const options = {
    key: fs.readFileSync(process.env.CERTIFICATE_SSL_KEY).toString(),
    cert: fs.readFileSync(process.env.CERTIFICATE_SSL_CERT).toString(),
    secureOptions:
      constants.SSL_OP_NO_SSLv2 |
      constants.SSL_OP_NO_SSLv3 |
      constants.SSL_OP_NO_TLSv1 |
      constants.SSL_OP_NO_TLSv1_1,
    ciphers: [
      'ECDHE-ECDSA-AES128-GCM-SHA256',
      'ECDHE-RSA-AES128-GCM-SHA256',
      'ECDHE-ECDSA-AES256-GCM-SHA384',
      'ECDHE-RSA-AES256-GCM-SHA384',
      'ECDHE-ECDSA-CHACHA20-POLY1305',
      'ECDHE-RSA-CHACHA20-POLY1305',
      'DHE-RSA-AES128-GCM-SHA256',
      'DHE-RSA-AES256-GCM-SHA384',
    ].join(':'),
    honorCipherOrder: true,
  };
  server = https.createServer(options);
} else {
  server = http.createServer();
}

const wss = new WebSocket.Server({ server });

// Azure Speech config — shared across connections (recognizer instances are per-connection)
const subscriptionKey = process.env.SUBSCRIPTIONKEY;
const speechConfig = sdk.SpeechConfig.fromSubscription(subscriptionKey, 'centralindia');

const autoDetectLangConfig = sdk.AutoDetectSourceLanguageConfig.fromLanguages([
  'en-IN',
  'hi-IN',
]);

wss.on('connection', (ws) => {
  console.log('[WSS] Client connected');

  // Each call gets its own recognizer so audio streams don't bleed across connections
  const recognizeStream = sdk.AudioInputStream.createPushStream();
  const audioConfig = sdk.AudioConfig.fromStreamInput(recognizeStream);
  const recognizer = sdk.SpeechRecognizer.FromConfig(speechConfig, autoDetectLangConfig, audioConfig);

  let voiceId = null;
  let streamId = null;
  let initialized = false;
  let speaking = false;

  // Partial recognition — shown in UI in real time
  recognizer.recognizing = (s, e) => {
    if (e.result.text) {
      state.emitter.emit('conversation', { type: 'user_speaking', text: e.result.text });
    }
  };

  // Final recognition — emit conversation event when the user finishes speaking
  recognizer.recognized = (s, e) => {
    if (e.result.reason === sdk.ResultReason.RecognizedSpeech && e.result.text) {
      if (speaking) {
        // Ignore speech captured while bot is still sending audio
        return;
      }
      const text = e.result.text;
      const detectedLang = e.result.properties.get(
        sdk.PropertyId.SpeechServiceConnection_AutoDetectSourceLanguageResult
      );
      console.log(`[WSS] User said: "${text}" (lang: ${detectedLang})`);
      state.emitter.emit('conversation', { type: 'user_speaks', text });
    }
  };

  recognizer.canceled = (s, e) => {
    console.error(`[WSS] Recognition canceled: ${e.errorDetails}`);
  };

  recognizer.sessionStarted = () => console.log('[WSS] Azure recognition session started');
  recognizer.sessionStopped = () => console.log('[WSS] Azure recognition session stopped');

  recognizer.startContinuousRecognitionAsync();

  ws.on('message', (data) => {
    try {
      const json = JSON.parse(data.toString());

      if (json.event !== 'media') {
        console.log('[WSS] Non-media event:', JSON.stringify(json));
      }

      if (json.event === 'media') {
        voiceId = json.voice_id;
        streamId = json.stream_id;

        // Play greeting as soon as audio starts flowing
        if (!initialized) {
          initialized = true;
          speaking = true;
          state.emitter.emit('conversation', { type: 'bot_speaks', text: GREETING_TEXT });
          azureplay.startPlay(ws, voiceId, streamId, GREETING_TEXT, () => {
            setTimeout(() => {
              speaking = false;
              console.log('[WSS] Greeting complete — listening for caller');
            }, 2000);
          });
        }

        // Convert µ-law 8kHz → PCM 16kHz for Azure STT
        const muLawBuffer = Buffer.from(json.media.payload, 'base64');
        const wav = new WaveFile();
        wav.fromScratch(1, json.media.format.sample_rate || 8000, '8m', muLawBuffer);
        wav.fromMuLaw();
        wav.toSampleRate(16000);
        wav.toBitDepth('16');
        recognizeStream.write(wav.data.samples);
      }
    } catch (err) {
      console.error('[WSS] Message handling error:', err);
    }
  });

  ws.on('close', () => {
    console.log('[WSS] Client disconnected');
    recognizeStream.close();
    recognizer.stopContinuousRecognitionAsync();
    state.emitter.emit('conversation', { type: 'call_ended', msg: 'Call ended.' });
  });

  ws.on('error', (err) => {
    console.error('[WSS] WebSocket error:', err);
  });
});

const protocol = process.env.LISTEN_SSL !== 'false' ? 'wss' : 'ws';
server.listen(WS_PORT, () => {
  console.log(`[WSS] Server listening on ${protocol}://localhost:${WS_PORT}`);
});
