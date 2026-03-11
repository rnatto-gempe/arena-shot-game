document.addEventListener('DOMContentLoaded', () => {
  // === WebSocket Connection ===
  const urlInput = /** @type {HTMLInputElement} */ (document.getElementById('ws-url'));
  const btnConnect = document.getElementById('btn-connect');
  const statusEl = document.getElementById('connection-status');
  const statusText = statusEl.querySelector('.status-text');

  /** @type {WebSocket|null} */
  let ws = null;
  let reconnectTimer = null;
  let reconnectAttempts = 0;
  const MAX_RECONNECT = 20;
  const RECONNECT_DELAY = 3000;
  let userDisconnected = false;

  function setStatus(state, text) {
    statusEl.className = `status ${state}`;
    statusText.textContent = text;
  }

  function sendSubscribe() {
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'metrics_subscribe' }));
    }
  }

  function connect(url) {
    userDisconnected = false;
    setStatus('reconnecting', 'Conectando...');
    try {
      ws = new WebSocket(url);
    } catch (e) {
      setStatus('disconnected', `Não foi possível conectar em ${url}`);
      scheduleReconnect(url);
      return;
    }

    ws.addEventListener('open', () => {
      reconnectAttempts = 0;
      setStatus('connected', 'Conectado');
      btnConnect.textContent = 'Desconectar';
      btnConnect.classList.add('connected');
      sendSubscribe();
    });

    ws.addEventListener('close', () => {
      if (userDisconnected) return;
      setStatus('disconnected', 'Desconectado');
      btnConnect.textContent = 'Conectar';
      btnConnect.classList.remove('connected');
      scheduleReconnect(url);
    });

    ws.addEventListener('error', () => {
      if (ws.readyState !== WebSocket.OPEN) {
        setStatus('disconnected', `Não foi possível conectar em ${url}`);
      }
    });

    ws.addEventListener('message', (event) => {
      try {
        const msg = JSON.parse(event.data);
        handleMessage(msg);
      } catch (_) { /* ignore malformed */ }
    });
  }

  function scheduleReconnect(url) {
    if (userDisconnected) return;
    if (reconnectAttempts >= MAX_RECONNECT) return;
    reconnectAttempts++;
    setStatus('reconnecting', 'Reconectando...');
    reconnectTimer = setTimeout(() => {
      if (!userDisconnected) connect(url);
    }, RECONNECT_DELAY);
  }

  function disconnect() {
    userDisconnected = true;
    clearTimeout(reconnectTimer);
    if (ws) {
      ws.close();
      ws = null;
    }
    setStatus('disconnected', 'Desconectado');
    btnConnect.textContent = 'Conectar';
    btnConnect.classList.remove('connected');
  }

  btnConnect.addEventListener('click', () => {
    if (ws && ws.readyState === WebSocket.OPEN) {
      disconnect();
    } else {
      reconnectAttempts = 0;
      connect(urlInput.value.trim() || 'ws://localhost:3000');
    }
  });

  // === Message Handler (stub — extended in later stories) ===
  /** @param {{ type: string, [key: string]: any }} msg */
  function handleMessage(msg) {
    if (msg.type === 'metrics_update') {
      updateServerPanel(msg);
      updateRoomPanel(msg);
      updatePlayersTable(msg);
    } else if (msg.type === 'metrics_event') {
      addEvent(msg);
      if (msg.event === 'round_end') addRoundHistory(msg);
    }
  }

  // === Server Panel (US-003) ===
  function formatUptime(seconds) {
    const h = Math.floor(seconds / 3600);
    const m = Math.floor((seconds % 3600) / 60);
    const s = Math.floor(seconds % 60);
    return `${h}h ${m}m ${s}s`;
  }

  function updateServerPanel(msg) {
    const set = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };
    const srv = msg.server || {};
    set('server-uptime', srv.uptime != null ? formatUptime(srv.uptime) : '—');
    set('server-tickrate', srv.tickRate != null ? srv.tickRate : '—');
    set('server-avg-tick', srv.avgTickDuration != null ? `${srv.avgTickDuration.toFixed(2)} ms` : '—');
    set('server-peak-tick', srv.peakTickDuration != null ? `${srv.peakTickDuration.toFixed(2)} ms` : '—');
    set('server-memory', srv.memoryMB != null ? `${srv.memoryMB.toFixed(1)} MB` : '—');
  }

  // === Room Panel (US-004) ===
  const STATE_CLASSES = ['waiting', 'countdown', 'playing', 'victory'];

  function updateRoomPanel(msg) {
    const set = (id, val) => {
      const el = document.getElementById(id);
      if (el) el.textContent = val;
    };
    const room = msg.room || {};

    // State badge
    const badge = document.getElementById('room-state');
    if (badge && room.state) {
      STATE_CLASSES.forEach(c => badge.classList.remove(c));
      badge.classList.add(room.state);
      badge.textContent = room.state;
    }

    set('room-round-number', room.round != null ? room.round : '—');
    set('room-connected', room.connected != null ? room.connected : '—');
    set('room-alive', room.alive != null ? room.alive : '—');
    set('room-dead', room.dead != null ? room.dead : '—');
    set('room-bullets', room.bullets != null ? room.bullets : '—');
    set('room-kills-round', room.killsRound != null ? room.killsRound : '—');
    set('room-kills-total', room.killsTotal != null ? room.killsTotal : '—');
    set('room-rounds-total', room.roundsTotal != null ? room.roundsTotal : '—');
  }

  // === Players Table (US-005) ===
  function updatePlayersTable(msg) {
    const tbody = document.getElementById('players-tbody');
    if (!tbody) return;
    const players = msg.players || [];

    // Sort by total kills descending
    const sorted = [...players].sort((a, b) => (b.killsTotal || 0) - (a.killsTotal || 0));

    // Find alive player with most kills for highlight
    const topAlive = sorted.find(p => p.status === 'alive');

    tbody.innerHTML = '';
    sorted.forEach(p => {
      const tr = document.createElement('tr');
      if (topAlive && p.id === topAlive.id) tr.classList.add('highlight');

      const statusMap = { alive: ['Vivo', 'status-alive'], dead: ['Morto', 'status-dead'], lobby: ['Lobby', 'status-lobby'] };
      const [statusLabel, statusClass] = statusMap[p.status] || ['—', ''];

      tr.innerHTML = `
        <td><span class="player-color" style="background:${p.color || '#888'}"></span></td>
        <td>${escHtml(p.name || '—')}</td>
        <td class="${statusClass}">${statusLabel}</td>
        <td>${p.killsRound != null ? p.killsRound : '—'}</td>
        <td>${p.killsTotal != null ? p.killsTotal : '—'}</td>
        <td>${p.roundsWon != null ? p.roundsWon : '—'}</td>
        <td>${p.latency != null ? `${p.latency} ms` : '—'}</td>
      `;
      tbody.appendChild(tr);
    });
  }

  // === Event Feed (US-006) ===
  const MAX_EVENTS = 50;
  /** @type {string[]} */
  const events = [];

  const EVENT_ICONS = {
    join: '🟢',
    leave: '🔴',
    kill: '💀',
    round_start: '🚩',
    round_win: '🏆',
  };

  function formatTime(ts) {
    const d = ts ? new Date(ts) : new Date();
    return d.toTimeString().slice(0, 8);
  }

  function addEvent(msg) {
    const feed = document.getElementById('event-feed');
    if (!feed) return;

    const icon = EVENT_ICONS[msg.event] || '•';
    let text = msg.text || msg.event || '';

    if (msg.event === 'kill') text = `${escHtml(msg.killer || '?')} eliminou ${escHtml(msg.victim || '?')}`;
    if (msg.event === 'round_win') text = `${escHtml(msg.winner || '?')} venceu o round ${msg.round || '?'} (${msg.duration != null ? msg.duration + 's' : '?'})`;

    const time = formatTime(msg.timestamp);
    const eventClass = `event-${msg.event?.replace('_', '-') || 'generic'}`;
    const html = `<div class="event-item ${eventClass}"><span class="event-time">[${time}]</span> ${icon} ${text}</div>`;

    events.push(html);
    if (events.length > MAX_EVENTS) events.shift();

    feed.innerHTML = events.join('');
    feed.scrollTop = feed.scrollHeight;
  }

  // === Round History (US-007) ===
  /** @type {Array<{round: number, winner: string, players: number, duration: number}>} */
  const roundHistory = [];
  const MAX_HISTORY = 20;
  let currentRound = null;

  function addRoundHistory(msg) {
    const tbody = document.getElementById('history-tbody');
    if (!tbody) return;

    roundHistory.unshift({
      round: msg.round,
      winner: msg.winner || '—',
      players: msg.players,
      duration: msg.duration,
    });
    if (roundHistory.length > MAX_HISTORY) roundHistory.pop();
    currentRound = msg.round + 1;

    tbody.innerHTML = roundHistory.map((r, i) => `
      <tr class="${i === 0 ? 'current-round' : ''}">
        <td>${r.round}</td>
        <td>${escHtml(r.winner)}</td>
        <td>${r.players != null ? r.players : '—'}</td>
        <td>${r.duration != null ? r.duration + 's' : '—'}</td>
      </tr>
    `).join('');
  }

  // === Utilities ===
  function escHtml(str) {
    return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }
});
