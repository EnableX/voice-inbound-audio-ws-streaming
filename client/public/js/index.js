/* ── DOM refs ──────────────────────────────────────── */
const btnEnd      = document.getElementById('btnEnd');
const statusBadge = document.getElementById('statusBadge');
const statusText  = document.getElementById('statusText');
const callInfo    = document.getElementById('callInfo');
const callId      = document.getElementById('callId');
const convoBody   = document.getElementById('convoBody');
const convoHint   = document.getElementById('convoHint');

/* ── State ─────────────────────────────────────────── */
let partialRow = null;   // the current "caller is speaking..." bubble row

/* ── SSE connection ────────────────────────────────── */
const evtSource = new EventSource('/event-stream');

evtSource.onmessage = function (e) {
  let event;
  try { event = JSON.parse(e.data); } catch (_) { return; }

  switch (event.type) {
    case 'call_state':
      handleCallState(event);
      break;
    case 'bot_speaks':
      addBotBubble(event.text);
      break;
    case 'user_speaking':
      updatePartialBubble(event.text);
      break;
    case 'user_speaks':
      finalizePartialBubble(event.text);
      break;
    case 'call_ended':
      appendSystemPill('Call ended.');
      setStatus('disconnected', 'Call ended');
      showIdleState();
      break;
    case 'webhook_raw':
      appendWebhookRaw(event.payload);
      break;
    default:
      break;
  }
};

evtSource.onerror = function () {
  console.warn('SSE connection error — will retry automatically');
};

/* ── End call button ───────────────────────────────── */
btnEnd.addEventListener('click', function () {
  fetch('/end-call', { method: 'POST' })
    .then(() => {
      setStatus('disconnected', 'Call ended');
      appendSystemPill('Call ended by operator.');
      showIdleState();
    })
    .catch(err => console.error('End call error:', err));
});

/* ── Status helpers ────────────────────────────────── */
function setStatus(type, text) {
  statusBadge.className = 'status-badge status-' + type;
  statusText.textContent = text;
}

function handleCallState(event) {
  switch (event.state) {
    case 'incoming':
      setStatus('incoming', 'Incoming call…');
      appendSystemPill('Incoming call received — accepting…');
      convoHint.textContent = 'Accepting call…';
      break;
    case 'connected':
      setStatus('connected', 'Connected');
      appendSystemPill('Call connected — bot is listening');
      convoHint.textContent = 'Live conversation';
      callInfo.style.display = 'block';
      btnEnd.style.display = 'block';
      break;
    case 'disconnected':
      setStatus('disconnected', 'Disconnected');
      appendSystemPill('Call disconnected');
      showIdleState();
      break;
    default:
      break;
  }
}

function showIdleState() {
  btnEnd.style.display = 'none';
  callInfo.style.display = 'none';
  callId.textContent = '—';
  convoHint.textContent = 'Waiting for an inbound call…';
}

/* ── Conversation rendering ────────────────────────── */
function addBotBubble(text) {
  hideEmptyState();
  const row = document.createElement('div');
  row.className = 'msg-row bot';
  row.innerHTML = `
    <div class="msg-col">
      <div class="msg-label">Bot</div>
      <div class="bubble bot">${escHtml(text)}</div>
    </div>
    <div class="avatar bot"><i class="fas fa-robot"></i></div>
  `;
  convoBody.appendChild(row);
  scrollBottom();
}

function updatePartialBubble(text) {
  hideEmptyState();
  if (!partialRow) {
    partialRow = document.createElement('div');
    partialRow.className = 'msg-row user';
    partialRow.innerHTML = `
      <div class="avatar user"><i class="fas fa-user"></i></div>
      <div class="msg-col">
        <div class="msg-label">Caller (speaking…)</div>
        <div class="bubble partial" id="partialBubble"></div>
      </div>
    `;
    convoBody.appendChild(partialRow);
  }
  document.getElementById('partialBubble').textContent = text;
  scrollBottom();
}

function finalizePartialBubble(text) {
  hideEmptyState();
  if (partialRow) {
    partialRow.innerHTML = `
      <div class="avatar user"><i class="fas fa-user"></i></div>
      <div class="msg-col">
        <div class="msg-label">Caller</div>
        <div class="bubble user">${escHtml(text)}</div>
      </div>
    `;
    partialRow = null;
  } else {
    const row = document.createElement('div');
    row.className = 'msg-row user';
    row.innerHTML = `
      <div class="avatar user"><i class="fas fa-user"></i></div>
      <div class="msg-col">
        <div class="msg-label">Caller</div>
        <div class="bubble user">${escHtml(text)}</div>
      </div>
    `;
    convoBody.appendChild(row);
  }
  scrollBottom();
}

function appendSystemPill(text) {
  const row = document.createElement('div');
  row.className = 'msg-row system';
  row.innerHTML = `<div class="system-pill">${escHtml(text)}</div>`;
  convoBody.appendChild(row);
  scrollBottom();
}

function hideEmptyState() {
  const es = document.getElementById('emptyState');
  if (es) es.remove();
}

function scrollBottom() {
  convoBody.scrollTop = convoBody.scrollHeight;
}

function appendWebhookRaw(payload) {
  var formatted;
  try { formatted = JSON.stringify(payload, null, 2); } catch(_) { formatted = String(payload); }
  var safe = formatted.replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  var ts = new Date().toLocaleTimeString();
  var row = document.createElement('div');
  row.className = 'msg-row system';
  row.innerHTML = '<details style="max-width:80%;text-align:left">'
    + '<summary style="cursor:pointer;color:#0057b8;font-size:0.78rem;font-weight:600;list-style:none;">&#x2691; Webhook Event <span style="color:#aaa;font-size:0.7rem;font-weight:400">' + ts + '</span></summary>'
    + '<pre style="background:#f4f6f9;border:1px solid #dde;padding:8px 10px;border-radius:6px;font-size:0.7rem;max-height:180px;overflow:auto;margin-top:6px;white-space:pre-wrap;word-break:break-all;">' + safe + '</pre>'
    + '</details>';
  convoBody.appendChild(row);
  scrollBottom();
}

/* ── Utility ───────────────────────────────────────── */
function escHtml(str) {
  const d = document.createElement('div');
  d.textContent = str;
  return d.innerHTML;
}
