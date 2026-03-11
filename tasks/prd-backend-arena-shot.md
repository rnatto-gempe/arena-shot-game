# PRD: Arena Shot — Backend (Servidor WebSocket)

## Introduction

Servidor Node.js que gerencia toda a lógica do jogo Arena Shot: conexões WebSocket, game loop autoritativo, colisões, rounds e estado da sala. Serve também os arquivos estáticos do frontend. Roda local e é exposto via VS Code Port Forwarding.

## Goals

- Servidor HTTP + WebSocket na mesma porta (3000)
- Game loop autoritativo a 20 ticks/s
- Gerenciar sala única global com 2-8 jogadores
- Processar inputs dos clientes e calcular estado do jogo
- Detectar colisões projétil-jogador
- Gerenciar ciclo de rounds (waiting → countdown → playing → victory)
- Servir arquivos estáticos da pasta `public/`

## Contrato de API WebSocket

### Conexão

- **URL**: `ws://localhost:3000` (ou via Port Forward)
- **Protocolo**: JSON sobre WebSocket
- **Formato de mensagem**: `{ "type": string, "payload": object }`

---

### Mensagens: Cliente → Servidor

#### `join` — Jogador entra na sala
```json
{
  "type": "join",
  "payload": {
    "name": "string (max 12 chars)",
    "color": "string (hex: #FF0000)"
  }
}
```
**Resposta esperada**: servidor envia `room_state` para todos.
**Erro**: se sala cheia (8 jogadores), envia `error`.

#### `ready` — Jogador marca como pronto
```json
{
  "type": "ready",
  "payload": {}
}
```
**Resposta esperada**: servidor envia `room_state` atualizado. Se todos prontos e >= 2 jogadores, inicia countdown.

#### `input` — Input de movimento e mira (enviado a cada frame pelo cliente)
```json
{
  "type": "input",
  "payload": {
    "keys": { "w": false, "a": false, "s": true, "d": false },
    "angle": 1.5708
  }
}
```
**Nota**: `angle` em radianos, calculado a partir da posição do mouse.

#### `shoot` — Jogador atira
```json
{
  "type": "shoot",
  "payload": {
    "angle": 1.5708
  }
}
```
**Resposta esperada**: servidor cria projétil se cooldown permitir. Projétil aparece no próximo `game_update`.

---

### Mensagens: Servidor → Cliente

#### `room_state` — Estado completo da sala (ao conectar ou mudança de fase)
```json
{
  "type": "room_state",
  "payload": {
    "players": [
      {
        "id": "abc123",
        "name": "Player1",
        "color": "#FF0000",
        "x": 400,
        "y": 300,
        "angle": 0,
        "alive": true,
        "kills": 0,
        "ready": true
      }
    ],
    "state": "waiting",
    "round": 1
  }
}
```
**Estados possíveis**: `"waiting"` | `"countdown"` | `"playing"` | `"victory"`

#### `welcome` — Confirmação de entrada (enviado apenas ao jogador que entrou)
```json
{
  "type": "welcome",
  "payload": {
    "id": "abc123"
  }
}
```

#### `error` — Erro genérico
```json
{
  "type": "error",
  "payload": {
    "message": "Sala cheia. Máximo 8 jogadores."
  }
}
```

#### `player_joined` — Novo jogador entrou
```json
{
  "type": "player_joined",
  "payload": {
    "id": "abc123",
    "name": "Player1",
    "color": "#FF0000",
    "ready": false
  }
}
```

#### `player_left` — Jogador saiu
```json
{
  "type": "player_left",
  "payload": {
    "playerId": "abc123"
  }
}
```

#### `countdown` — Countdown antes do round
```json
{
  "type": "countdown",
  "payload": {
    "seconds": 3
  }
}
```

#### `round_start` — Round iniciou (posições iniciais de spawn)
```json
{
  "type": "round_start",
  "payload": {
    "players": [
      { "id": "abc123", "x": 100, "y": 100, "angle": 0 },
      { "id": "def456", "x": 700, "y": 500, "angle": 3.14 }
    ]
  }
}
```

#### `game_update` — Tick do jogo (20x/s durante estado `playing`)
```json
{
  "type": "game_update",
  "payload": {
    "tick": 142,
    "players": [
      { "id": "abc123", "x": 150, "y": 120, "angle": 0.78, "alive": true },
      { "id": "def456", "x": 650, "y": 480, "angle": 2.35, "alive": true }
    ],
    "bullets": [
      { "id": "b001", "ownerId": "abc123", "x": 200, "y": 150, "angle": 0.78 }
    ]
  }
}
```

#### `player_died` — Jogador morreu
```json
{
  "type": "player_died",
  "payload": {
    "playerId": "def456",
    "killerId": "abc123",
    "killerName": "Player1",
    "x": 650,
    "y": 480
  }
}
```

#### `round_end` — Round terminou
```json
{
  "type": "round_end",
  "payload": {
    "winnerId": "abc123",
    "winnerName": "Player1",
    "scores": [
      { "id": "abc123", "name": "Player1", "kills": 2 },
      { "id": "def456", "name": "Player2", "kills": 0 }
    ]
  }
}
```
**Nota**: `winnerId` é `null` em caso de empate.

---

## User Stories

### US-B001: HTTP Server + Static Files
**Description:** Como desenvolvedor, preciso de um servidor HTTP que sirva os arquivos estáticos da pasta `public/` e inicie o WebSocket na mesma porta.

**Acceptance Criteria:**
- [ ] Servidor inicia na porta 3000 (ou PORT env var)
- [ ] Serve `public/` como arquivos estáticos
- [ ] `GET /` retorna `public/index.html`
- [ ] WebSocket aceita conexões em `ws://localhost:3000`
- [ ] Log no console: `Server running on port 3000`

### US-B002: Conexão e Join
**Description:** Como jogador, ao me conectar e enviar `join`, recebo confirmação e entro na sala.

**Acceptance Criteria:**
- [ ] Ao receber `join`, cria Player com id único (8 chars aleatórios)
- [ ] Envia `welcome` com o id ao jogador que entrou
- [ ] Envia `player_joined` para os demais jogadores
- [ ] Envia `room_state` completo para todos
- [ ] Se sala cheia (8), envia `error` e fecha conexão
- [ ] Valida name (max 12 chars, trim) e color (hex válido)
- [ ] Ao desconectar, envia `player_left` para os demais

### US-B003: Sala de Espera e Ready
**Description:** Como jogador, posso marcar "pronto" e quando todos estiverem prontos o countdown inicia.

**Acceptance Criteria:**
- [ ] Recebe `ready`, marca jogador como `ready: true`
- [ ] Envia `room_state` atualizado para todos
- [ ] Quando todos `ready` e `players.length >= 2`, inicia countdown
- [ ] Envia `countdown` a cada segundo (5, 4, 3, 2, 1)
- [ ] Se jogador sair durante countdown e `players.length < 2`, cancela countdown
- [ ] Se novo jogador entrar durante countdown, cancela countdown e volta para waiting

### US-B004: Game Loop e Movimento
**Description:** Como servidor, processo inputs dos jogadores e atualizo posições a 20 ticks/s.

**Acceptance Criteria:**
- [ ] Game loop roda a cada 50ms (20 ticks/s) durante estado `playing`
- [ ] Processa `input` de cada jogador: aplica movimento baseado em keys e deltaTime
- [ ] Velocidade do jogador: 200px/s
- [ ] Jogador não sai dos limites da arena (0-800 em X, 0-600 em Y, considerando raio 15)
- [ ] Envia `game_update` com posições de todos os jogadores e bullets a cada tick

### US-B005: Tiro e Projéteis
**Description:** Como servidor, processo tiros e movimento dos projéteis.

**Acceptance Criteria:**
- [ ] Recebe `shoot`, cria bullet se cooldown >= 500ms desde último tiro do jogador
- [ ] Bullet se move a 600px/s na direção do `angle`
- [ ] Remove bullet ao sair dos limites da arena
- [ ] Bullet inclusa no `game_update` a cada tick
- [ ] Ignora `shoot` se jogador está morto

### US-B006: Colisão e Morte
**Description:** Como servidor, detecto colisão entre projéteis e jogadores.

**Acceptance Criteria:**
- [ ] A cada tick, checa distância de cada bullet com cada jogador vivo
- [ ] Colisão: distância entre centros < 18px (raio jogador 15 + raio bullet 3)
- [ ] Bullet NÃO colide com seu dono (ownerId)
- [ ] Ao colidir: marca jogador como `alive: false`, remove bullet
- [ ] Envia `player_died` com `playerId`, `killerId` e `killerName`
- [ ] Incrementa `kills` do jogador que matou

### US-B007: Round End e Victory
**Description:** Como servidor, detecto quando o round acabou e gerencio o ciclo de rounds.

**Acceptance Criteria:**
- [ ] A cada tick, conta jogadores vivos
- [ ] Se `aliveCount === 1`: round termina, jogador restante é o vencedor
- [ ] Se `aliveCount === 0`: round termina em empate (`winnerId: null`)
- [ ] Envia `round_end` com winnerId, winnerName e scores
- [ ] Muda estado para `victory`
- [ ] Após 5 segundos, reseta todos os jogadores (alive, kills, ready)
- [ ] Incrementa round counter
- [ ] Muda estado para `waiting`, envia `room_state`

### US-B008: Spawn Positions
**Description:** Como servidor, gero posições iniciais de spawn com distância mínima entre jogadores.

**Acceptance Criteria:**
- [ ] Ao iniciar round, gera posições aleatórias para cada jogador
- [ ] Distância mínima entre qualquer par de spawns: 100px
- [ ] Spawn dentro da arena com margem de 50px das bordas
- [ ] Envia `round_start` com as posições de spawn

### US-B009: API REST de Métricas
**Description:** Como operador, quero acessar `GET /api/metrics` para obter um snapshot completo do estado do servidor e da sala.

**Endpoint:** `GET /api/metrics`

**Response:**
```json
{
  "server": {
    "uptime": 3600,
    "tickRate": 20,
    "currentTick": 72000,
    "avgTickDuration": 2.3,
    "peakTickDuration": 8.1,
    "memoryUsage": {
      "rss": 45678912,
      "heapUsed": 12345678,
      "heapTotal": 20000000
    }
  },
  "room": {
    "state": "playing",
    "round": 3,
    "playersConnected": 5,
    "playersAlive": 3,
    "playersDead": 2,
    "bulletsActive": 7,
    "totalKillsThisRound": 2,
    "totalKillsAllTime": 14,
    "totalRoundsPlayed": 2
  },
  "players": [
    {
      "id": "abc123",
      "name": "Player1",
      "color": "#FF0000",
      "alive": true,
      "kills": 1,
      "killsAllTime": 5,
      "roundsWon": 1,
      "connected": true,
      "latency": 23
    }
  ],
  "history": {
    "roundResults": [
      { "round": 1, "winnerId": "abc123", "winnerName": "Player1", "playerCount": 4, "duration": 45.2 },
      { "round": 2, "winnerId": "def456", "winnerName": "Player2", "playerCount": 5, "duration": 32.1 }
    ]
  },
  "timestamp": 1710000000000
}
```

**Acceptance Criteria:**
- [ ] `GET /api/metrics` retorna JSON com status 200
- [ ] Inclui uptime, tick rate, avg/peak tick duration
- [ ] Inclui memory usage (process.memoryUsage())
- [ ] Inclui estado da sala, contagem de jogadores, bullets
- [ ] Inclui lista de jogadores com stats individuais
- [ ] Inclui histórico dos últimos 20 rounds
- [ ] Response time < 5ms (dados já em memória)

### US-B010: WebSocket de Métricas (stream)
**Description:** Como operador, quero me inscrever via WebSocket para receber updates de métricas a cada 1 segundo.

**Canal:** conexões WS que enviam `{ "type": "metrics_subscribe" }` recebem updates.

```json
// Cliente envia:
{ "type": "metrics_subscribe", "payload": {} }

// Servidor envia a cada 1s:
{
  "type": "metrics_update",
  "payload": {
    // mesmo formato do GET /api/metrics
  }
}
```

**Acceptance Criteria:**
- [ ] Cliente WS pode se inscrever enviando `metrics_subscribe`
- [ ] Servidor envia `metrics_update` a cada 1 segundo para inscritos
- [ ] Subscriber de métricas NÃO aparece como jogador na sala
- [ ] Ao desconectar, remove da lista de subscribers
- [ ] Máximo 5 subscribers de métricas simultâneos

### US-B011: Eventos de Métricas em Tempo Real
**Description:** Como operador, quero receber eventos instantâneos (kills, joins, round end) sem esperar o polling de 1s.

```json
// Quando jogador conecta:
{ "type": "metrics_event", "payload": { "event": "player_joined", "name": "Player1", "timestamp": 1710000000000 } }

// Quando jogador morre:
{ "type": "metrics_event", "payload": { "event": "player_died", "killerName": "P1", "victimName": "P2", "timestamp": 1710000000000 } }

// Quando round termina:
{ "type": "metrics_event", "payload": { "event": "round_end", "winnerName": "Player1", "round": 3, "duration": 45.2, "timestamp": 1710000000000 } }

// Quando jogador desconecta:
{ "type": "metrics_event", "payload": { "event": "player_left", "name": "Player1", "timestamp": 1710000000000 } }
```

**Acceptance Criteria:**
- [ ] Envia `metrics_event` instantaneamente para subscribers
- [ ] Eventos: `player_joined`, `player_left`, `player_died`, `round_start`, `round_end`
- [ ] Cada evento inclui timestamp

---

## Functional Requirements

- FR-B1: Servidor HTTP na porta 3000 serve `public/` e aceita WebSocket
- FR-B2: Toda mensagem WS segue formato `{ type, payload }`
- FR-B3: Servidor é a única autoridade sobre estado do jogo
- FR-B4: Game loop a 20 ticks/s durante estado `playing`
- FR-B5: Colisão calculada por distância euclidiana
- FR-B6: Cooldown de tiro de 500ms por jogador
- FR-B7: Round automático: waiting → countdown → playing → victory → waiting
- FR-B8: Desconexão remove jogador imediatamente e notifica os demais
- FR-B9: Mensagens inválidas ou fora de contexto são ignoradas silenciosamente (ex: `shoot` durante `waiting`)
- FR-B10: Toda mensagem WS recebida deve ser parseada com try/catch. JSON inválido é ignorado e logado, NUNCA crasha o servidor
- FR-B11: Se jogador envia `join` durante estado `playing`, ele entra como espectador (alive: false) e participa a partir do próximo round
- FR-B12: Servidor guarda apenas o último `input` de cada jogador e processa no próximo tick (descarta intermediários)
- FR-B13: Spawn positions usam posições pré-calculadas em grid como fallback se o algoritmo aleatório falhar após 50 tentativas
- FR-B14: Victory timer (5s) verifica se há jogadores conectados antes de resetar. Se sala vazia, cancela o timer
- FR-B15: `game_update` inclui campo `tick` (número sequencial) para o cliente fazer interpolação baseada em tick, não em tempo de recebimento
- FR-B16: `player_died` inclui campos `x` e `y` com a posição do jogador no momento da morte (para animação de partículas no cliente)

## Non-Goals

- Autenticação ou sessão persistente
- Múltiplas salas
- Banco de dados ou persistência
- Rate limiting sofisticado
- HTTPS/WSS (VS Code Port Forward cuida disso)

## Technical Considerations

- Usar `ws` (npm) para WebSocket — leve e sem dependências
- `http` nativo do Node para servir estáticos (sem Express)
- IDs gerados com `crypto.randomBytes(4).toString('hex')`
- `setInterval` para game loop (50ms)
- Estrutura de sala como singleton (v1 = 1 sala)

## Success Metrics

- Suporta 8 jogadores simultâneos sem lag perceptível
- Tick rate estável a 20/s
- Latência de input < 100ms em rede local
- Zero crashes durante um round completo

## Open Questions

- Nenhuma (escopo bem definido pelo Game Design)
