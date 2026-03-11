/** @module audio — Web Audio API sound effects */

/** @type {AudioContext|null} */
let ctx = null;
let muted = true;

/** Call on first user interaction to unlock AudioContext */
export function initAudio() {
  if (!ctx) {
    ctx = new AudioContext();
  }
  if (ctx.state === 'suspended') {
    ctx.resume();
  }
}

export function isMuted() {
  return muted;
}

export function setMuted(value) {
  muted = value;
}

/** @returns {AudioContext|null} */
function getCtx() {
  if (muted || !ctx) return null;
  return ctx;
}

/** Short shoot sound: sine/square sweep 800→200Hz, 50ms */
export function playShoot() {
  const c = getCtx();
  if (!c) return;
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.connect(gain);
  gain.connect(c.destination);
  osc.type = 'square';
  const now = c.currentTime;
  osc.frequency.setValueAtTime(800, now);
  osc.frequency.linearRampToValueAtTime(200, now + 0.05);
  gain.gain.setValueAtTime(0.3, now);
  gain.gain.linearRampToValueAtTime(0, now + 0.05);
  osc.start(now);
  osc.stop(now + 0.05);
}

/** Death sound: white noise + freq drop, 200ms */
export function playDeath() {
  const c = getCtx();
  if (!c) return;
  const bufSize = c.sampleRate * 0.2;
  const buffer = c.createBuffer(1, bufSize, c.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < bufSize; i++) {
    data[i] = (Math.random() * 2 - 1) * (1 - i / bufSize);
  }
  const source = c.createBufferSource();
  source.buffer = buffer;
  const gain = c.createGain();
  source.connect(gain);
  gain.connect(c.destination);
  const now = c.currentTime;
  gain.gain.setValueAtTime(0.4, now);
  gain.gain.linearRampToValueAtTime(0, now + 0.2);
  source.start(now);
}

/** Victory: 3 ascending notes, ~300ms total */
export function playVictory() {
  const c = getCtx();
  if (!c) return;
  const notes = [523.25, 659.25, 783.99]; // C5, E5, G5
  const duration = 0.1;
  notes.forEach((freq, i) => {
    const osc = c.createOscillator();
    const gain = c.createGain();
    osc.connect(gain);
    gain.connect(c.destination);
    osc.type = 'sine';
    const start = c.currentTime + i * duration;
    osc.frequency.setValueAtTime(freq, start);
    gain.gain.setValueAtTime(0.4, start);
    gain.gain.linearRampToValueAtTime(0, start + duration);
    osc.start(start);
    osc.stop(start + duration);
  });
}

/** Countdown beep: 100ms, 440Hz */
export function playCountdownBeep() {
  const c = getCtx();
  if (!c) return;
  const osc = c.createOscillator();
  const gain = c.createGain();
  osc.connect(gain);
  gain.connect(c.destination);
  osc.type = 'sine';
  const now = c.currentTime;
  osc.frequency.setValueAtTime(440, now);
  gain.gain.setValueAtTime(0.3, now);
  gain.gain.linearRampToValueAtTime(0, now + 0.1);
  osc.start(now);
  osc.stop(now + 0.1);
}
