/** @module input — Keyboard/mouse capture, optimized sending */
import { setLocalInput } from './game.js';

let sendFn = null;
let getStateFn = null;
let getPlayerPosFn = null;

const keys = { up: false, down: false, left: false, right: false };
let mouseAngle = 0;
let canvas = null;

// Track last sent state to avoid redundant sends
let lastSentUp = false, lastSentDown = false, lastSentLeft = false, lastSentRight = false;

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
  return getStateFn ? getStateFn() === 'playing' : false;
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

  // Instant local prediction
  setLocalInput(keys);

  // Only send to server if state actually changed
  if (keys.up !== lastSentUp || keys.down !== lastSentDown ||
      keys.left !== lastSentLeft || keys.right !== lastSentRight) {
    lastSentUp = keys.up;
    lastSentDown = keys.down;
    lastSentLeft = keys.left;
    lastSentRight = keys.right;
    if (sendFn) sendFn('input', { up: keys.up, down: keys.down, left: keys.left, right: keys.right });
  }
}

function onMouseMove(e) {
  if (!isPlaying()) return;
  const rect = canvas.getBoundingClientRect();
  const mouseX = (e.clientX - rect.left) * (800 / rect.width);
  const mouseY = (e.clientY - rect.top) * (600 / rect.height);
  const pos = getPlayerPosFn ? getPlayerPosFn() : null;
  if (pos) {
    mouseAngle = Math.atan2(mouseY - pos.y, mouseX - pos.x);
  }
}

function onMouseDown(e) {
  if (e.button !== 0 || !isPlaying()) return;
  if (sendFn) sendFn('shoot', { angle: mouseAngle });
}
