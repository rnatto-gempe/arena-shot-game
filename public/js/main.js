/**
 * @module main — State machine + WebSocket bootstrap for Arena Shot
 * States: lobby | waiting | playing | dead | victory
 */

import { initGame, destroyGame, applyGameUpdate, spawnDeathParticles, markPlayerDead, clearDeadPlayers, getLocalPlayerPos } from './game.js';
import { initInput, destroyInput } from './input.js';
import { initUI, updateMuteBtn, showLobby, updateOnlineCount, showLobbyError, showWaiting, updateWaiting, showCountdown, hideCountdown, showHUD, showDeathOverlay, showVictoryOverlay, showReconnectOverlay, hideReconnectOverlay, getMyName, getMyColor } from './ui.js';
import { initAudio, isMuted, setMuted, playShoot, playDeath, playVictory, playCountdownBeep } from './audio.js';

// ─── Canvas HiDPI setup ──────────────────────────────────────────────────────

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('gameCanvas'));
const dpr = window.devicePixelRatio || 1;
canvas.width = 800 * dpr;
canvas.height = 600 * dpr;
canvas.style.width = '800px';
canvas.style.height = '600px';

// ─── State ───────────────────────────────────────────────────────────────────

/** @type {'lobby'|'waiting'|'playing'|'dead'|'victory'} */
let state = 'lobby';

/** @type {string|null} My player id from welcome */
let myId = null;

/** @type {object} Latest room state */
let roomState = { players: [], state: 'waiting' };

/** @type {number} Countdown interval id */
let countdownInterval = null;

function getState() {
  return state;
}

function setState(newState) {
  state = newState;
}

function getMyId() {
  return myId;
}

// ─── WebSocket ───────────────────────────────────────────────────────────────

const WS_PATH = '/ws';
const MAX_RETRIES = 10;
const RETRY_DELAY_MS = 2000;

/** @type {WebSocket|null} */
let ws = null;
let retries = 0;
let reconnectTimer = null;

function buildWsUrl() {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${window.location.host}${WS_PATH}`;
}

function connect() {
  const url = buildWsUrl();
  ws = new WebSocket(url);

  ws.addEventListener('open', onOpen);
  ws.addEventListener('message', onMessage);
  ws.addEventListener('close', onClose);
  ws.addEventListener('error', () => { /* handled by close */ });
}

function onOpen() {
  retries = 0;
  setConnIndicator(true);
  hideReconnectOverlay();

  // Re-join if we have saved session data
  const savedName = sessionStorage.getItem('playerName') || getMyName();
  const savedColor = sessionStorage.getItem('playerColor') || getMyColor();
  if (savedName && state !== 'lobby') {
    send('join', { name: savedName, color: savedColor });
  }
}

function onClose() {
  setConnIndicator(false);
  ws = null;

  if (retries >= MAX_RETRIES) {
    showReconnectOverlay(
      'Não foi possível reconectar. Recarregue a página.',
      ''
    );
    return;
  }

  retries++;
  showReconnectOverlay(
    'Reconectando...',
    `Tentativa ${retries}/${MAX_RETRIES}`
  );
  reconnectTimer = setTimeout(() => {
    connect();
  }, RETRY_DELAY_MS);
}

/**
 * @param {MessageEvent} e
 */
function onMessage(e) {
  let msg;
  try {
    msg = JSON.parse(e.data);
  } catch {
    return;
  }
  const { type, payload } = msg;
  if (!type) return;
  handleMessage(type, payload || {});
}

/**
 * @param {string} type
 * @param {object} payload
 */
function send(type, payload = {}) {
  if (type === 'shoot') playShoot();
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type, payload }));
  }
}

// ─── Message Handlers ────────────────────────────────────────────────────────

/**
 * @param {string} type
 * @param {object} payload
 */
function handleMessage(type, payload) {
  switch (type) {
    case 'welcome':
      handleWelcome(payload);
      break;
    case 'room_state':
      handleRoomState(payload);
      break;
    case 'countdown':
      handleCountdown(payload);
      break;
    case 'round_start':
      handleRoundStart(payload);
      break;
    case 'game_update':
      handleGameUpdate(payload);
      break;
    case 'player_died':
      handlePlayerDied(payload);
      break;
    case 'round_end':
      handleRoundEnd(payload);
      break;
    case 'error':
      handleError(payload);
      break;
    default:
      // Unknown types silently ignored
      break;
  }
}

function handleWelcome(payload) {
  myId = payload.id;
  sessionStorage.setItem('playerName', getMyName() || payload.name || '');
  sessionStorage.setItem('playerColor', getMyColor() || payload.color || '#FF4444');
  setState('waiting');
  showWaiting(
    (roomState.players || []),
    countReady(roomState.players),
    (roomState.players || []).length
  );
}

function handleRoomState(payload) {
  roomState = payload;

  const playerCount = (payload.players || []).length;

  if (state === 'lobby') {
    updateOnlineCount(playerCount);
    return;
  }

  if (state === 'waiting' || state === 'victory') {
    if (payload.state === 'waiting') {
      clearCountdown();
      hideCountdown();
      if (state === 'victory') {
        setState('waiting');
        showWaiting(payload.players, countReady(payload.players), playerCount);
        return;
      }
      updateWaiting(payload.players, countReady(payload.players), playerCount);
    }
  }
}

function handleCountdown(payload) {
  if (state !== 'waiting') return;
  const n = payload.value ?? payload.count ?? payload.n ?? 0;
  showCountdown(n);
  playCountdownBeep();
}

function handleRoundStart() {
  clearCountdown();
  hideCountdown();
  clearDeadPlayers();
  setState('playing');
  showHUD();
}

function handleGameUpdate(payload) {
  if (state !== 'playing' && state !== 'dead') return;
  applyGameUpdate(payload);
}

function handlePlayerDied(payload) {
  const { id, killerId, killerName, x, y, color } = payload;

  // Spawn particles
  if (x != null && y != null) {
    spawnDeathParticles(x, y, color || '#fff');
  }

  // Remove from canvas after a short delay (300ms for particle animation)
  setTimeout(() => markPlayerDead(id), 300);

  playDeath();

  if (id === myId) {
    setState('dead');
    showDeathOverlay(killerName || 'Desconhecido');
  }
}

function handleRoundEnd(payload) {
  setState('victory');
  playVictory();

  const scores = (payload.scores || []).map((s) => ({ name: s.name, kills: s.kills ?? 0 }));
  showVictoryOverlay(
    payload.winnerId,
    payload.winnerName || 'Desconhecido',
    myId,
    scores,
    5,
    () => {
      // onCountdownEnd: wait for room_state with waiting to trigger showWaiting
    }
  );
}

function handleError(payload) {
  if (state === 'lobby') {
    showLobbyError(payload.message || 'Erro desconhecido');
  }
}

// ─── Helpers ─────────────────────────────────────────────────────────────────

function setConnIndicator(connected) {
  const el = document.getElementById('conn-indicator');
  if (!el) return;
  el.classList.toggle('connected', connected);
  el.classList.toggle('disconnected', !connected);
}

function countReady(players) {
  if (!Array.isArray(players)) return 0;
  return players.filter((p) => p.ready).length;
}

function clearCountdown() {
  if (countdownInterval) {
    clearInterval(countdownInterval);
    countdownInterval = null;
  }
}

// ─── Audio unlock ────────────────────────────────────────────────────────────

let audioUnlocked = false;

function unlockAudio() {
  if (audioUnlocked) return;
  audioUnlocked = true;
  initAudio();
  // Auto-unmute on first user interaction (per spec: starts muted)
  // setMuted(false); // keep muted until user clicks mute button
  updateMuteBtn('[SOM OFF]');
}

// ─── Init ────────────────────────────────────────────────────────────────────

function init() {
  const uiEl = /** @type {HTMLDivElement} */ (document.getElementById('ui'));

  initUI(uiEl, send, getState, () => {
    // Mute toggle callback
    unlockAudio();
    const nowMuted = !isMuted();
    setMuted(nowMuted);
    updateMuteBtn(nowMuted ? '[SOM OFF]' : '[SOM ON]');
  });

  initGame(canvas, getMyId);

  initInput(canvas, send, getState, getLocalPlayerPos);

  // Unlock audio on any interaction
  document.addEventListener('click', unlockAudio, { once: true });
  document.addEventListener('keydown', unlockAudio, { once: true });

  // Show lobby
  showLobby(0);

  // Start WS connection
  connect();
}

init();
