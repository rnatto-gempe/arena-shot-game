/** @module input — Keyboard/mouse capture and throttled sending */
import { setLocalInput } from './game.js';

/** @type {(type: string, payload: object) => void} */
let sendFn = null;

/** @type {() => string} Current game state */
let getStateFn = null;

/** @type {() => {x: number, y: number}|null} Get local player position */
let getPlayerPosFn = null;

const keys = { up: false, down: false, left: false, right: false };
let mouseAngle = 0;
let lastInputSent = 0;
const INPUT_INTERVAL_MS = 50; // 20/s

/** @type {HTMLCanvasElement} */
let canvas = null;

/**
 * @param {HTMLCanvasElement} canvasEl
 * @param {(type: string, payload: object) => void} send
 * @param {() => string} getState
 * @param {() => {x: number, y: number}|null} getPlayerPos
 */
export function initInput(canvasEl, send, getState, getPlayerPos) {
  canvas = canvasEl;
  sendFn = send;
  getStateFn = getState;
  getPlayerPosFn = getPlayerPos;

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  canvas.addEventListener('mousemove', onMouseMove);
  canvas.addEventListener('mousedown', onMouseDown);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  // Throttled input loop
  setInterval(sendInputIfNeeded, INPUT_INTERVAL_MS);
}

export function destroyInput() {
  window.removeEventListener('keydown', onKeyDown);
  window.removeEventListener('keyup', onKeyUp);
  if (canvas) {
    canvas.removeEventListener('mousemove', onMouseMove);
    canvas.removeEventListener('mousedown', onMouseDown);
  }
}

function isPlaying() {
  const state = getStateFn ? getStateFn() : '';
  return state === 'playing';
}

function onKeyDown(e) {
  if (!isPlaying()) return;
  setKey(e.key, true);
}

function onKeyUp(e) {
  setKey(e.key, false);
}

function setKey(key, value) {
  switch (key) {
    case 'w': case 'W': case 'ArrowUp':    keys.up = value; break;
    case 's': case 'S': case 'ArrowDown':  keys.down = value; break;
    case 'a': case 'A': case 'ArrowLeft':  keys.left = value; break;
    case 'd': case 'D': case 'ArrowRight': keys.right = value; break;
    default: return;
  }
  // Feed client-side prediction instantly (no network wait)
  setLocalInput(keys);
}

function onMouseMove(e) {
  if (!isPlaying()) return;
  const rect = canvas.getBoundingClientRect();
  const scaleX = 800 / rect.width;
  const scaleY = 600 / rect.height;
  const mouseX = (e.clientX - rect.left) * scaleX;
  const mouseY = (e.clientY - rect.top) * scaleY;

  const pos = getPlayerPosFn ? getPlayerPosFn() : null;
  if (pos) {
    mouseAngle = Math.atan2(mouseY - pos.y, mouseX - pos.x);
  }
}

function onMouseDown(e) {
  if (e.button !== 0) return;
  if (!isPlaying()) return;
  if (sendFn) sendFn('shoot', { angle: mouseAngle });
}

function sendInputIfNeeded() {
  if (!isPlaying() || !sendFn) return;
  const now = Date.now();
  if (now - lastInputSent < INPUT_INTERVAL_MS) return;
  lastInputSent = now;

  sendFn('input', { up: keys.up, down: keys.down, left: keys.left, right: keys.right });
}
