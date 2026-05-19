const fs = require('fs');
const http = require('http');
const https = require('https');
const { EventEmitter } = require('events');
const express = require('express');
const bodyParser = require('body-parser');
const { createDecipher } = require('crypto');
require('dotenv').config();

const logger = require('./logger');
const { acceptCall, streamAudio, hangupCall } = require('./voiceapi');
const state = require('./sharedState');

// Start WebSocket server (side-effect: listens on WS_PORT)
require('./websocketserver');

const app = express();
const eventEmitter = new EventEmitter();

let server;
let callVoiceId;
const sseMsg = [];
const servicePort = process.env.SERVICE_PORT || 3000;

// Forward all conversation events from the WSS server to SSE clients
state.emitter.on('conversation', (event) => {
  sseMsg.push(JSON.stringify(event));
});

function shutdown() {
  server.close(() => {
    logger.error('Shutting down the server');
    process.exit(0);
  });
  setTimeout(() => { process.exit(1); }, 10000);
}

function onError(error) {
  if (error.syscall !== 'listen') throw error;
  switch (error.code) {
    case 'EACCES':
      logger.error(`Port ${servicePort} requires elevated privileges`);
      process.exit(1);
      break;
    case 'EADDRINUSE':
      logger.error(`Port ${servicePort} is already in use`);
      process.exit(1);
      break;
    default:
      throw error;
  }
}

function onListening() {
  const webhookUrl = `${process.env.PUBLIC_WEBHOOK_URL}/event`;
  logger.info(`Listening on Port ${servicePort}`);
  logger.info(`Webhook URL for inbound calls: ${webhookUrl}`);
}

function createAppServer() {
  if (process.env.LISTEN_SSL !== 'false') {
    const options = {
      key: fs.readFileSync(process.env.CERTIFICATE_SSL_KEY).toString(),
      cert: fs.readFileSync(process.env.CERTIFICATE_SSL_CERT).toString(),
    };
    if (process.env.CERTIFICATE_SSL_CACERTS) {
      options.ca = [fs.readFileSync(process.env.CERTIFICATE_SSL_CACERTS).toString()];
    }
    server = https.createServer(options, app);
  } else {
    server = http.createServer(app);
  }
  app.set('port', servicePort);
  server.listen(servicePort);
  server.on('error', onError);
  server.on('listening', onListening);
}

app.use(bodyParser.json());
app.use(bodyParser.urlencoded({ extended: false }));
app.use(express.static('client'));

if (process.env.ENABLEX_APP_ID && process.env.ENABLEX_APP_KEY) {
  createAppServer();
} else {
  logger.error('Please set env variables - ENABLEX_APP_ID, ENABLEX_APP_KEY');
}

process.on('SIGINT', () => {
  logger.info('Caught interrupt signal');
  shutdown();
});

// Server-Sent Events — streams call state and conversation events to the browser
app.get('/event-stream', (req, res) => {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache',
    Connection: 'keep-alive',
  });

  const id = (new Date()).toLocaleTimeString();
  const interval = setInterval(() => {
    if (sseMsg.length > 0) {
      const data = sseMsg.shift();
      res.write(`id: ${id}\n`);
      res.write(`data: ${data}\n\n`);
    }
  }, 100);

  req.on('close', () => clearInterval(interval));
});

// Webhook from EnableX — receives call lifecycle events
app.post('/event', (req, res) => {
  let jsonObj;
  if (req.headers['x-algoritm'] !== undefined) {
    const key = createDecipher(req.headers['x-algoritm'], process.env.ENABLEX_APP_ID);
    let decryptedData = key.update(req.body.encrypted_data, req.headers['x-format'], req.headers['x-encoding']);
    decryptedData += key.final(req.headers['x-encoding']);
    jsonObj = JSON.parse(decryptedData);
  } else {
    jsonObj = req.body;
  }
  console.log('Webhook event:', JSON.stringify(jsonObj));
  res.send();
  res.status(200);
  sseMsg.push(JSON.stringify({ type: 'webhook_raw', payload: jsonObj }));
  eventEmitter.emit('voicestateevent', jsonObj);
});

// Hang up the active call
app.post('/end-call', (req, res) => {
  if (callVoiceId) {
    hangupCall({ voice_id: callVoiceId }, () => {});
    callVoiceId = null;
  }
  res.json({ success: true });
});

function handleCallStateEvent(voiceEvent) {
  switch (voiceEvent.state) {
    case 'incomingcall':
      console.log(`[${voiceEvent.voice_id}] Incoming call received`);
      callVoiceId = voiceEvent.voice_id;
      sseMsg.push(JSON.stringify({ type: 'call_state', state: 'incoming', msg: 'Incoming call received' }));
      setTimeout(() => acceptCall({ voice_id: voiceEvent.voice_id }, () => {}), 1000);
      break;
    case 'connected':
      console.log(`[${voiceEvent.voice_id}] Call connected — starting audio stream to ${process.env.WSS_URL}`);
      callVoiceId = voiceEvent.voice_id;
      sseMsg.push(JSON.stringify({ type: 'call_state', state: 'connected', msg: 'Call connected!' }));
      streamAudio({ voice_id: voiceEvent.voice_id, url: process.env.WSS_URL }, (streamresponse) => {
        console.log(`Stream API response: ${streamresponse}`);
      });
      break;
    case 'disconnected':
      console.log(`[${voiceEvent.voice_id}] Call disconnected`);
      sseMsg.push(JSON.stringify({ type: 'call_state', state: 'disconnected', msg: 'Call disconnected' }));
      callVoiceId = null;
      break;
    default:
      console.log(`Unknown call state: ${voiceEvent.state}`);
  }
}

function voiceEventHandler(voiceEvent) {
  console.log('Voice event received:', JSON.stringify(voiceEvent));
  if (voiceEvent.state) handleCallStateEvent(voiceEvent);
}

eventEmitter.on('voicestateevent', voiceEventHandler);
