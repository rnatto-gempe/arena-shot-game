# Game Design Document — Arena Shot

## 1. Conceito

**Arena Shot** é um jogo multiplayer top-down shooter minimalista em tempo real. Jogadores entram num lobby, escolhem nome e cor, entram numa sala e atiram uns nos outros. Um tiro = morte. Último sobrevivente vence o round.

---

## 2. Stack Técnica

| Camada | Tecnologia |
|--------|-----------|
| Frontend | HTML5 Canvas + JavaScript vanilla |
| Comunicação | WebSocket (ws nativo no Node) |
| Backend | Node.js |
| Protocolo | JSON sobre WebSocket |

Sem frameworks, sem bundlers. Máxima simplicidade.

---

## 3. Fluxo do Jogador

```
[Abrir URL] → [Tela de Lobby] → [Digitar nome + escolher cor] → [Entrar na sala] → [Aguardar jogadores] → [Jogo inicia] → [Jogar] → [Morreu? Assiste] → [Round acaba] → [Tela de vitória] → [Novo round]
```

---

## 4. Telas

### 4.1 Lobby (entrada)
- Input de texto: nome do jogador (max 12 chars)
- Seletor de cor: 8 cores pré-definidas (vermelho, azul, verde, amarelo, roxo, laranja, ciano, rosa)
- Botão "ENTRAR"
- Mostra quantidade de jogadores online

### 4.2 Sala de espera
- Lista de jogadores conectados (nome + cor)
- Mínimo 2 jogadores para iniciar
- Countdown de 5s quando todos estão prontos (ou quando alguém clica "PRONTO")
- Host (primeiro jogador) pode forçar início com 2+ jogadores

### 4.3 Arena (jogo)
- Canvas 800x600
- Visão top-down
- Fundo escuro (cinza #1a1a1a)
- Jogadores são círculos coloridos com nome acima
- Tiros são linhas/traços rápidos na cor do jogador
- Placar no canto superior: jogadores vivos restantes

### 4.4 Tela de morte (overlay)
- "VOCÊ MORREU" + nome de quem matou
- Continua vendo a arena (modo espectador)
- Texto "Aguardando próximo round..."

### 4.5 Tela de vitória (overlay)
- Nome e cor do vencedor em destaque
- "VITÓRIA!" em grande
- Placar do round (kills de cada jogador)
- Countdown 5s para próximo round

---

## 5. Mecânicas

### 5.1 Movimento
- WASD ou setas para mover
- Velocidade constante: 200px/s
- Jogador não sai dos limites da arena

### 5.2 Mira e Tiro
- Mouse controla a direção da mira
- Clique esquerdo atira
- Cooldown entre tiros: 500ms
- Projétil viaja em linha reta a 600px/s
- Projétil desaparece ao sair da arena ou ao atingir alguém
- Sem munição limitada (apenas cooldown)

### 5.3 Vida e Morte
- 1 hit = morte instantânea
- Jogador morto vira espectador
- Sem respawn durante o round

### 5.4 Round
- Inicia quando countdown da sala termina
- Jogadores spawnam em posições aleatórias (distância mínima entre si)
- Acaba quando resta apenas 1 jogador vivo
- Caso todos morram simultaneamente: empate (nenhum vencedor)
- Após tela de vitória (5s), novo round começa automaticamente

---

## 6. Modelo de Dados

### Jogador (Player)
```
{
  id: string,          // gerado pelo servidor (uuid curto)
  name: string,        // escolhido no lobby
  color: string,       // hex da cor escolhida
  x: number,           // posição X na arena
  y: number,           // posição Y na arena
  angle: number,       // ângulo da mira (radianos)
  alive: boolean,      // vivo ou morto
  kills: number,       // kills no round atual
  ready: boolean       // pronto na sala de espera
}
```

### Projétil (Bullet)
```
{
  id: string,
  ownerId: string,     // quem atirou
  x: number,
  y: number,
  angle: number,       // direção do tiro
  speed: number        // 600px/s
}
```

### Sala (Room)
```
{
  id: string,
  players: Player[],
  bullets: Bullet[],
  state: 'waiting' | 'countdown' | 'playing' | 'victory',
  round: number,
  winnerId: string | null
}
```

---

## 7. Protocolo WebSocket (mensagens JSON)

### Cliente → Servidor

| Tipo | Payload | Quando |
|------|---------|--------|
| `join` | `{ name, color }` | Entra na sala |
| `ready` | `{}` | Clica pronto |
| `input` | `{ keys: {w,a,s,d}, angle }` | A cada frame |
| `shoot` | `{ angle }` | Clique do mouse |

### Servidor → Cliente

| Tipo | Payload | Quando |
|------|---------|--------|
| `room_state` | `{ players, state, round }` | Ao conectar / mudança de estado |
| `game_update` | `{ players, bullets }` | A cada tick (20x/s) |
| `player_joined` | `{ player }` | Novo jogador entra |
| `player_left` | `{ playerId }` | Jogador sai |
| `player_died` | `{ playerId, killerId }` | Alguém morreu |
| `round_start` | `{ players }` | Round inicia (posições iniciais) |
| `round_end` | `{ winnerId, scores }` | Round termina |
| `countdown` | `{ seconds }` | Countdown ativo |

---

## 8. Arquitetura Servidor

### Game Loop (server-side authoritative)
- Tick rate: 20 ticks/segundo (50ms)
- Servidor é a autoridade: calcula posições, colisões, mortes
- Cliente envia inputs, servidor processa e envia estado
- Cliente faz interpolação visual entre ticks

### Colisão
- Jogador: círculo de raio 15px
- Projétil: ponto (raio 3px)
- Colisão projétil-jogador: distância entre centros < 18px (15+3)
- Projétil não colide com o dono

### Estrutura de Arquivos
```
game-wss/
├── server/
│   ├── index.js          # HTTP + WebSocket server
│   ├── game.js           # Game loop, lógica do jogo
│   ├── room.js           # Gerenciamento de sala
│   └── player.js         # Classe Player
├── public/
│   ├── index.html         # Página única
│   ├── css/
│   │   └── style.css      # Estilos minimalistas
│   └── js/
│       ├── main.js        # Entry point, conexão WS
│       ├── game.js        # Render loop, Canvas
│       ├── input.js       # Captura teclado/mouse
│       └── ui.js          # Telas (lobby, espera, morte, vitória)
├── package.json
└── GAME_DESIGN.md
```

---

## 9. Constantes do Jogo

```
ARENA_WIDTH = 800
ARENA_HEIGHT = 600
PLAYER_RADIUS = 15
PLAYER_SPEED = 200        // px/s
BULLET_SPEED = 600         // px/s
BULLET_RADIUS = 3
SHOOT_COOLDOWN = 500       // ms
TICK_RATE = 20             // ticks/s
MIN_PLAYERS = 2
MAX_PLAYERS = 8
COUNTDOWN_SECONDS = 5
VICTORY_SECONDS = 5
MIN_SPAWN_DISTANCE = 100   // px entre spawns
```

---

## 10. Regras Especiais

1. **Desconexão**: jogador sai, é removido imediatamente. Se restar 1, vence.
2. **Sala vazia**: sala é destruída quando todos saem.
3. **Nome duplicado**: permitido (ID é único, nome é cosmético).
4. **Cor duplicada**: permitido (jogadores podem ter a mesma cor).
5. **Sala única**: v1 terá apenas 1 sala global. Futuro: múltiplas salas.
6. **Sem chat**: comunicação é via gameplay apenas.
7. **Sem power-ups**: apenas atirar e desviar.

---

## 11. Visual (diretrizes)

- **Minimalista e escuro**: fundo cinza escuro, sem texturas
- **Jogadores**: círculos sólidos com borda branca fina (2px)
- **Nomes**: fonte monospace branca, centralizada acima do jogador
- **Tiros**: linhas de 12px de comprimento na cor do jogador, com leve trail
- **Morte**: pequena animação de "explosão" (partículas simples, 300ms)
- **UI**: fontes grandes, botões simples, sem sombras ou gradientes

---

## 12. Escopo v1 (MVP)

**Incluído:**
- [x] Lobby com nome e cor
- [x] Sala única global
- [x] Movimentação WASD
- [x] Mira com mouse
- [x] Tiro com cooldown
- [x] 1 hit kill
- [x] Detecção de vitória
- [x] Tela de vitória com placar
- [x] Auto-restart de round

**Excluído (futuro):**
- [ ] Múltiplas salas
- [ ] Obstáculos na arena
- [ ] Power-ups
- [ ] Chat
- [ ] Placar persistente
- [ ] Autenticação
- [ ] Mobile (touch controls)
