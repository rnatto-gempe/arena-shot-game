/**
 * @module main — State machine + WebSocket bootstrap for Arena Shot
 */

import { initGame, destroyGame, applyGameUpdate, setPlayerInfo, spawnDeathParticles, markPlayerDead, clearDeadPlayers, getLocalPlayerPos, setLocalInput, setPing } from './game.js';
import { initInput, destroyInput } from './input.js';
import { initUI, updateMuteBtn, showLobby, updateOnlineCount, showLobbyError, showWaiting, updateWaiting, showCountdown, hideCountdown, showHUD, showDeathOverlay, showVictoryOverlay, showReconnectOverlay, hideReconnectOverlay, showKillFeed, getMyName, getMyColor } from './ui.js';
import { initAudio, isMuted, setMuted, playShoot, playDeath, playVictory, playCountdownBeep } from './audio.js';

// ─── Canvas HiDPI setup ──────────────────────────────────────────────────────

const canvas = /** @type {HTMLCanvasElement} */ (document.getElementById('gameCanvas'));
const dpr = window.devicePixelRatio || 1;
canvas.width = 800 * dpr;
canvas.height = 600 * dpr;
canvas.style.width = '800px';
canvas.style.height = '600px';

// ─── State ───────────────────────────────────────────────────────────────────

let state = 'lobby';
let myId = null;
let roomState = { players: [], state: 'waiting' };
let countdownInterval = null;

/** Player info cache from round_start (id -> {color, name}) */
const playerInfoCache = new Map();

function getState() { return state; }
function setState(s) { state = s; }
function getMyId() { return myId; }

// ─── WebSocket ───────────────────────────────────────────────────────────────

const BACKEND_HOST = window.location.host;
const MAX_RETRIES = 10;
const RETRY_DELAY_MS = 2000;

let ws = null;
let retries = 0;

function buildWsUrl() {
  const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
  return `${proto}//${BACKEND_HOST}`;
}

function connect() {
  ws = new WebSocket(buildWsUrl());
  ws.binaryType = 'arraybuffer';
  ws.addEventListener('open', onOpen);
  ws.addEventListener('message', onMessage);
  ws.addEventListener('close', onClose);
  ws.addEventListener('error', () => {});
}

// ─── Ping measurement ─────────────────────────────────────────────────────
let pingStart = 0;
let pingInterval = null;

function startPingLoop() {
  if (pingInterval) clearInterval(pingInterval);
  sendPing();
  pingInterval = setInterval(sendPing, 2000);
}

function stopPingLoop() {
  if (pingInterval) { clearInterval(pingInterval); pingInterval = null; }
}

function sendPing() {
  if (ws && ws.readyState === WebSocket.OPEN) {
    pingStart = performance.now();
    ws.send('{"type":"ping"}');
  }
}

function onOpen() {
  retries = 0;
  setConnIndicator(true);
  hideReconnectOverlay();
  startPingLoop();

  const savedName = sessionStorage.getItem('playerName') || getMyName();
  const savedColor = sessionStorage.getItem('playerColor') || getMyColor();
  if (savedName && state !== 'lobby') {
    send('join', { name: savedName, color: savedColor });
  }
}

function onClose() {
  setConnIndicator(false);
  ws = null;
  stopPingLoop();
  if (retries >= MAX_RETRIES) {
    showReconnectOverlay('Não foi possível reconectar. Recarregue a página.', '');
    return;
  }
  retries++;
  showReconnectOverlay('Reconectando...', `Tentativa ${retries}/${MAX_RETRIES}`);
  setTimeout(connect, RETRY_DELAY_MS);
}

function onMessage(e) {
  let msg;
  try { msg = JSON.parse(typeof e.data === 'string' ? e.data : new TextDecoder().decode(e.data)); } catch { return; }
  const { type, payload } = msg;
  if (!type) return;
  handleMessage(type, payload || {});
}

function send(type, payload = {}) {
  if (type === 'shoot') playShoot();
  if (ws && ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify({ type, payload }));
  }
}

// ─── Message Handlers ────────────────────────────────────────────────────────

function handleMessage(type, payload) {
  switch (type) {
    case 'welcome': handleWelcome(payload); break;
    case 'room_state': handleRoomState(payload); break;
    case 'countdown': handleCountdown(payload); break;
    case 'round_start': handleRoundStart(payload); break;
    case 'game_update': handleGameUpdate(payload); break;
    case 'player_died': handlePlayerDied(payload); break;
    case 'round_end': handleRoundEnd(payload); break;
    case 'pong': setPing(Math.round(performance.now() - pingStart)); break;
    case 'error': handleError(payload); break;
  }
}

function handleWelcome(payload) {
  myId = payload.id;
  sessionStorage.setItem('playerName', getMyName() || payload.name || '');
  sessionStorage.setItem('playerColor', getMyColor() || payload.color || '#FF4444');
  setState('waiting');
  showWaiting(roomState.players || [], countReady(roomState.players), (roomState.players || []).length);
}

function handleRoomState(payload) {
  roomState = payload;
  const playerCount = (payload.players || []).length;

  if (state === 'lobby') { updateOnlineCount(playerCount); return; }

  if ((state === 'waiting' || state === 'victory') && payload.state === 'waiting') {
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

function handleCountdown(payload) {
  if (state !== 'waiting') return;
  showCountdown(payload.value ?? payload.count ?? 0);
  playCountdownBeep();
}

function handleRoundStart(payload) {
  clearCountdown();
  hideCountdown();
  clearDeadPlayers();
  setState('playing');
  showHUD();

  // Cache player info (color, name) — sent once per round
  playerInfoCache.clear();
  if (payload.players) {
    for (const p of payload.players) {
      playerInfoCache.set(p.id, { color: p.color, name: p.name });
    }
    setPlayerInfo(payload.players);
  }
}

function handleGameUpdate(payload) {
  if (state !== 'playing' && state !== 'dead') return;

  // Unpack array format: p=[[id,x,y,alive],...], b=[[id,x,y,angle,color],...]
  const rawPlayers = payload.p ?? payload.players ?? [];
  const rawBullets = payload.b ?? payload.bullets ?? [];

  const players = rawPlayers.map((p) => {
    if (Array.isArray(p)) {
      const info = playerInfoCache.get(p[0]);
      return { id: p[0], x: p[1], y: p[2], alive: p[3] === 1, color: info?.color || '#fff', name: info?.name || '' };
    }
    // Fallback for object format
    return { id: p.i ?? p.id, x: p.x, y: p.y, alive: p.a ?? p.alive, color: p.c ?? p.color, name: p.n ?? p.name };
  });

  const bullets = rawBullets.map((b) => {
    if (Array.isArray(b)) {
      return { id: b[0], x: b[1], y: b[2], angle: b[3], color: b[4] || '#fff' };
    }
    return { id: b.i ?? b.id, x: b.x, y: b.y, angle: b.g ?? b.angle, color: b.c ?? b.color };
  });

  applyGameUpdate({ tick: payload.t ?? payload.tick, players, bullets });
}

function handlePlayerDied(payload) {
  const { playerId, playerName, playerColor, killerName, killerColor, x, y } = payload;

  if (x != null && y != null) spawnDeathParticles(x, y, playerColor || '#fff');
  setTimeout(() => markPlayerDead(playerId), 300);
  playDeath();
  showKillFeed(killerName || '???', killerColor || '#fff', playerName || '???', playerColor || '#fff');

  if (playerId === myId) {
    setState('dead');
    showDeathOverlay(killerName || 'Desconhecido');
  }
}

function handleRoundEnd(payload) {
  setState('victory');
  playVictory();
  const scores = (payload.scores || []).map((s) => ({ name: s.name, kills: s.kills ?? 0 }));
  showVictoryOverlay(payload.winnerId, payload.winnerName || 'Desconhecido', myId, scores, 5, () => {});
}

function handleError(payload) {
  if (state === 'lobby') showLobbyError(payload.message || 'Erro desconhecido');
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
  if (countdownInterval) { clearInterval(countdownInterval); countdownInterval = null; }
}

// ─── Audio unlock ────────────────────────────────────────────────────────────

let audioUnlocked = false;
function unlockAudio() {
  if (audioUnlocked) return;
  audioUnlocked = true;
  initAudio();
  updateMuteBtn('[SOM OFF]');
}

// ─── Init ────────────────────────────────────────────────────────────────────

function init() {
  const uiEl = document.getElementById('ui');
  initUI(uiEl, send, getState, () => {
    unlockAudio();
    const nowMuted = !isMuted();
    setMuted(nowMuted);
    updateMuteBtn(nowMuted ? '[SOM OFF]' : '[SOM ON]');
  });
  initGame(canvas, getMyId);
  initInput(canvas, send, getState, getLocalPlayerPos);
  document.addEventListener('click', unlockAudio, { once: true });
  document.addEventListener('keydown', unlockAudio, { once: true });
  showLobby(0);
  connect();
}

init();
