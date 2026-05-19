// core modules
const { request } = require('https');
// modules installed from npm
const btoa = require('btoa');
require('dotenv').config();
// application modules
const logger = require('./logger');

// EnableX server REST API call default options
const httpOptions = {
  host: 'api.enablex.io',
  port: 443,
  headers: {
    Authorization: `Basic ${btoa(`${process.env.ENABLEX_APP_ID}:${process.env.ENABLEX_APP_KEY}`)}`,
    'Content-Type': 'application/json',
  },
};

// To initiate Rest API Call to EnableX Server API
const connectEnablexServer = (data, callback) => {
  logger.info(`REQ URI:- ${httpOptions.method} ${httpOptions.host}:${httpOptions.port}${httpOptions.path}`);
  logger.info(`REQ PARAM:- ${data}`);

  const req = request(httpOptions, (res) => {
    let body = '';
    res.on('data', (response) => {
      body += response;
    });

    res.on('end', () => {
      callback(body);
    });

    res.on('error', (e) => {
      logger.info(`Got error: ${e.message}`);
    });
  });

  if (data == null) {
    req.end();
  } else {
    req.end(data);
  }
};


// Voice API to accept incomingcall
function stopStream(body, callback) {
 httpOptions.path = `/voice/v1/call/${body.voice_id}/stream`;
 httpOptions.method = 'DELETE';

 connectEnablexServer('', (response) => {
  logger.info(`RESPONSE:- ${response}`);
  callback(response);
 });
}

// Voice API to accept incomingcall
function acceptCall(body, callback) {
 httpOptions.path = `/voice/v1/call/${body.voice_id}/accept`;
 httpOptions.method = 'PUT';

 connectEnablexServer('', (response) => {
  logger.info(`RESPONSE:- ${response}`);
  callback(response);
 });
}

// Voice API call to play IVR using TTS
function streamAudio(body, callback) {
  httpOptions.path = `/voice/v1/call/${body.voice_id}/stream`;
  httpOptions.method = 'PUT';

  const postData = JSON.stringify({
      wss_host : body.url,//"wss://10.55.16.246:9090",
  });

  connectEnablexServer(postData, (response) => {
    logger.info(`RESPONSE:- ${response}`);
    callback(response);
  });
}

// Voice API to start the Recording
function startRecording(callVoiceId, recordingName, callback) {
  httpOptions.path = `/voice/v1/call/${callVoiceId}/recording`;
  httpOptions.method = 'PUT';

  const postData = JSON.stringify({
    start : true,
    //recording_name : recordingName
  });

  connectEnablexServer(postData, (response) => {
    logger.info(`RESPONSE:- ${response}`);
    callback(response);
  });
}

// Voice API to stop the Recording
function stopRecording(callVoiceId, callback) {
  httpOptions.path = `/voice/v1/call/${callVoiceId}/recording`;
  httpOptions.method = 'PUT';

  const postData = JSON.stringify({
    stop : true,
  });

  connectEnablexServer(postData, (response) => {
    logger.info(`RESPONSE:- ${response}`);
    callback(response);
  });
}

// Voice API to bridge the call
function bridgeCall(body , callback) {
  httpOptions.path = `/voice/v1/call/${body.voice_id}/connect`;
  httpOptions.method = 'PUT';

  const postData = JSON.stringify({
    from : body.from,
    to : body.to
  });

  connectEnablexServer(postData, (response) => {
    logger.info(`RESPONSE:- ${response}`);
    callback(response);
  });
}

// Voice API call to hangup the call
function hangupCall(body, callback) {
  httpOptions.path = `/voice/v1/call/${body.voice_id}`;
  httpOptions.method = 'DELETE';
  connectEnablexServer('', (response) => {
    logger.info(`RESPONSE:- ${response}`);
    callback(response);
  });
}

module.exports = {
  acceptCall,
  streamAudio,
  startRecording,
  stopRecording,
  hangupCall,
  stopStream
};

