/** @module ui — Screen rendering and DOM management */

/** @type {HTMLDivElement} */
let uiEl = null;

/** @type {HTMLButtonElement|null} */
let muteBtn = null;

/** @type {(type: string, payload: object) => void} */
let sendFn = null;

/** @type {() => object} */
let getStateFn = null;

/** @type {string|null} */
let myName = null;
/** @type {string} */
let myColor = '#FF4444';

/** @type {number|null} */
let countdownTimer = null;

/**
 * @param {HTMLDivElement} el
 * @param {(type: string, payload: object) => void} send
 * @param {() => object} getState
 * @param {() => void} onMuteToggle
 */
export function initUI(el, send, getState, onMuteToggle) {
  uiEl = el;
  sendFn = send;
  getStateFn = getState;

  // Mute button (fixed in app container)
  muteBtn = document.createElement('button');
  muteBtn.id = 'mute-btn';
  muteBtn.textContent = '[SOM OFF]';
  muteBtn.addEventListener('click', () => {
    onMuteToggle();
  });
  document.getElementById('app').appendChild(muteBtn);
}

/** @param {string} text */
export function updateMuteBtn(text) {
  if (muteBtn) muteBtn.textContent = text;
}

// ─── Screens ────────────────────────────────────────────────────────────────

export function showLobby(onlineCount = 0) {
  clearUI();
  const colors = ['#FF4444', '#4444FF', '#44FF44', '#FFFF44', '#AA44FF', '#FF8844', '#44FFFF', '#FF44AA'];

  const div = document.createElement('div');
  div.className = 'screen-lobby';
  div.innerHTML = `
    <h1>ARENA SHOT</h1>
    <p class="subtitle">Battle Royale em tempo real</p>
    <input type="text" id="name-input" maxlength="12" placeholder="Seu nome" autocomplete="off" />
    <div class="color-picker" id="color-picker"></div>
    <div class="online-count" id="online-count">${onlineCount} jogadores online</div>
    <button class="btn-enter" id="btn-enter" disabled>ENTRAR</button>
    <div class="error-msg" id="error-msg"></div>
  `;
  uiEl.appendChild(div);

  // Color buttons
  const picker = div.querySelector('#color-picker');
  colors.forEach((c) => {
    const btn = document.createElement('button');
    btn.className = 'color-btn' + (c === myColor ? ' selected' : '');
    btn.style.background = c;
    btn.title = c;
    btn.addEventListener('click', () => {
      myColor = c;
      picker.querySelectorAll('.color-btn').forEach((b) => b.classList.remove('selected'));
      btn.classList.add('selected');
    });
    picker.appendChild(btn);
  });

  // Name input
  const nameInput = div.querySelector('#name-input');
  if (myName) nameInput.value = myName;
  const btnEnter = div.querySelector('#btn-enter');
  nameInput.addEventListener('input', () => {
    btnEnter.disabled = nameInput.value.trim() === '';
  });
  if (nameInput.value.trim()) btnEnter.disabled = false;

  btnEnter.addEventListener('click', () => {
    const name = nameInput.value.trim();
    if (!name) return;
    myName = name;
    if (sendFn) sendFn('join', { name, color: myColor });
    btnEnter.disabled = true;
  });
}

/** @param {number} count */
export function updateOnlineCount(count) {
  const el = document.getElementById('online-count');
  if (el) el.textContent = `${count} jogadores online`;
}

/** @param {string} msg */
export function showLobbyError(msg) {
  const el = document.getElementById('error-msg');
  if (el) el.textContent = msg;
  const btn = document.getElementById('btn-enter');
  if (btn) btn.disabled = false;
}

/**
 * @param {Array} players
 * @param {number} readyCount
 * @param {number} total
 */
export function showWaiting(players, readyCount, total) {
  clearUI();
  const div = document.createElement('div');
  div.className = 'screen-waiting';
  div.innerHTML = `
    <h2>SALA DE ESPERA</h2>
    <div class="player-list" id="player-list"></div>
    <div class="ready-count" id="ready-count">${readyCount}/${total} prontos</div>
    <button class="btn-ready" id="btn-ready">PRONTO</button>
  `;
  uiEl.appendChild(div);
  renderPlayerList(players);

  const btnReady = div.querySelector('#btn-ready');
  btnReady.addEventListener('click', () => {
    if (sendFn) sendFn('ready', {});
    btnReady.disabled = true;
  });
}

/**
 * @param {Array} players
 * @param {number} readyCount
 * @param {number} total
 */
export function updateWaiting(players, readyCount, total) {
  renderPlayerList(players);
  const rc = document.getElementById('ready-count');
  if (rc) rc.textContent = `${readyCount}/${total} prontos`;
}

/**
 * @param {Array} players
 */
function renderPlayerList(players) {
  const list = document.getElementById('player-list');
  if (!list) return;
  list.innerHTML = '';
  players.forEach((p) => {
    const entry = document.createElement('div');
    entry.className = 'player-entry';
    entry.innerHTML = `
      <div class="player-dot" style="background:${p.color}"></div>
      <span class="player-name">${escapeHtml(p.name)}</span>
      ${p.ready ? '<span class="player-ready-mark">✓</span>' : ''}
    `;
    list.appendChild(entry);
  });
}

/**
 * Show countdown number
 * @param {number} n
 * @param {() => void} [onZero]
 */
export function showCountdown(n, onZero) {
  let el = document.getElementById('countdown-display');
  if (!el) {
    el = document.createElement('div');
    el.id = 'countdown-display';
    el.className = 'countdown-display';
    uiEl.appendChild(el);
  }
  el.textContent = String(n);

  if (n <= 0) {
    el.remove();
    if (onZero) onZero();
  }
}

export function hideCountdown() {
  const el = document.getElementById('countdown-display');
  if (el) el.remove();
  if (countdownTimer) {
    clearInterval(countdownTimer);
    countdownTimer = null;
  }
}

export function showHUD() {
  clearUI();
  const hud = document.createElement('div');
  hud.className = 'hud';
  hud.id = 'hud';
  uiEl.appendChild(hud);
}

export function updateHUD(alive, total) {
  const el = document.getElementById('hud');
  // HUD is drawn on canvas; this is a fallback DOM element
  if (el) el.textContent = `Vivos: ${alive}/${total}`;
}

/**
 * @param {string} killerName
 */
export function showDeathOverlay(killerName) {
  // Don't clear UI — arena renders behind
  let overlay = document.getElementById('overlay-death');
  if (overlay) return;
  overlay = document.createElement('div');
  overlay.id = 'overlay-death';
  overlay.className = 'overlay-death';
  overlay.innerHTML = `
    <div class="death-title">VOCÊ MORREU</div>
    <div class="death-killer">Eliminado por ${escapeHtml(killerName)}</div>
    <div class="death-watching">Assistindo...</div>
  `;
  uiEl.appendChild(overlay);
}

/**
 * @param {string|null} winnerId
 * @param {string} winnerName
 * @param {string|null} myId
 * @param {Array} scores — [{name, kills}]
 * @param {number} countdownSec
 * @param {() => void} onCountdownEnd
 */
export function showVictoryOverlay(winnerId, winnerName, myId, scores, countdownSec, onCountdownEnd) {
  clearUI();
  const isWinner = winnerId === myId;
  const overlay = document.createElement('div');
  overlay.className = 'overlay-victory';

  const sortedScores = [...scores].sort((a, b) => b.kills - a.kills);
  const rows = sortedScores.map((s) => `<tr><td>${escapeHtml(s.name)}</td><td>${s.kills}</td></tr>`).join('');

  overlay.innerHTML = `
    <div class="victory-title ${isWinner ? 'winner' : 'loser'}">
      ${isWinner ? 'VITÓRIA!' : escapeHtml(winnerName) + ' VENCEU!'}
    </div>
    <table class="score-table">
      <thead><tr><th>Jogador</th><th>Kills</th></tr></thead>
      <tbody>${rows}</tbody>
    </table>
    <div class="next-round" id="next-round">Próximo round em ${countdownSec}...</div>
  `;
  uiEl.appendChild(overlay);

  let remaining = countdownSec;
  const timer = setInterval(() => {
    remaining--;
    const el = document.getElementById('next-round');
    if (el) el.textContent = `Próximo round em ${remaining}...`;
    if (remaining <= 0) {
      clearInterval(timer);
      onCountdownEnd();
    }
  }, 1000);
}

export function showReconnectOverlay(msg, sub) {
  let overlay = document.getElementById('overlay-reconnect');
  if (!overlay) {
    overlay = document.createElement('div');
    overlay.id = 'overlay-reconnect';
    overlay.className = 'overlay-reconnect';
    document.getElementById('app').appendChild(overlay);
  }
  overlay.innerHTML = `<p>${escapeHtml(msg)}</p>${sub ? `<p class="reconnect-sub">${escapeHtml(sub)}</p>` : ''}`;
}

export function hideReconnectOverlay() {
  const overlay = document.getElementById('overlay-reconnect');
  if (overlay) overlay.remove();
}

// ─── Kill Feed ──────────────────────────────────────────────────────────────

/**
 * Show a kill notification to all players (top-right corner)
 * @param {string} killerName
 * @param {string} killerColor
 * @param {string} victimName
 * @param {string} victimColor
 */
export function showKillFeed(killerName, killerColor, victimName, victimColor) {
  let container = document.getElementById('kill-feed');
  if (!container) {
    container = document.createElement('div');
    container.id = 'kill-feed';
    document.getElementById('app').appendChild(container);
  }

  const entry = document.createElement('div');
  entry.className = 'kill-feed-entry';
  entry.innerHTML = `
    <span style="color:${killerColor};font-weight:bold">${escapeHtml(killerName)}</span>
    <span style="color:#888"> eliminou </span>
    <span style="color:${victimColor};font-weight:bold">${escapeHtml(victimName)}</span>
  `;
  container.appendChild(entry);

  // Auto-remove after 4 seconds
  setTimeout(() => {
    entry.classList.add('fade-out');
    setTimeout(() => entry.remove(), 500);
  }, 4000);
}

// ─── Helpers ────────────────────────────────────────────────────────────────

function clearUI() {
  if (uiEl) uiEl.innerHTML = '';
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function getMyName() {
  return myName;
}

export function getMyColor() {
  return myColor;
}
