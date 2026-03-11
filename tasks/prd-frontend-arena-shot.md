# PRD: Arena Shot — Frontend (Cliente do Jogo)

## Introduction

Cliente web do jogo Arena Shot. Aplicação HTML5 Canvas + JavaScript vanilla que conecta no WebSocket do servidor, renderiza a arena, captura inputs do jogador e gerencia todas as telas do jogo (lobby, espera, arena, morte, vitória). Servido como arquivos estáticos pelo backend na porta 3000.

## Goals

- Interface de lobby para entrada no jogo (nome + cor)
- Renderização da arena em Canvas 800x600 a 60fps
- Captura de inputs (WASD/setas + mouse) e envio via WebSocket
- Telas de estado: lobby, sala de espera, arena, morte (overlay), vitória (overlay)
- Feedback visual de conexão e reconexão automática
- Efeitos sonoros via Web Audio API (sem arquivos externos)
- Animações de morte (partículas)
- Interpolação entre ticks do servidor para movimento suave

## Conexão WebSocket

- **URL auto-detect:** `ws://${window.location.host}` ou `wss://` se HTTPS
- **Reconexão:** Se WS desconectar, mostra overlay "Conexão perdida. Reconectando..." e tenta reconectar a cada 2s (max 10 tentativas)
- **Feedback visual:** Indicador de conexão no canto (verde = conectado, vermelho = desconectado)
- **Protocolo:** JSON — `{ "type": string, "payload": object }`

## User Stories

### US-F001: Tela de Lobby
**Description:** Como jogador, quero digitar meu nome, escolher uma cor e entrar na sala para começar a jogar.

**Acceptance Criteria:**
- [ ] Input de nome (max 12 chars, placeholder "Seu nome")
- [ ] 8 botões de cor clicáveis (círculos coloridos, borda branca na selecionada)
- [ ] Cores: `#FF4444, #4444FF, #44FF44, #FFFF44, #AA44FF, #FF8844, #44FFFF, #FF44AA`
- [ ] Botão "ENTRAR" (desabilitado se nome vazio)
- [ ] Mostra "X jogadores online" (atualizado via `room_state`)
- [ ] Ao clicar ENTRAR: envia `join`, aguarda `welcome`, transiciona para sala de espera
- [ ] Se receber `error`: mostra mensagem em vermelho

### US-F002: Tela de Sala de Espera
**Description:** Como jogador, quero ver quem está na sala e marcar que estou pronto para iniciar o round.

**Acceptance Criteria:**
- [ ] Lista de jogadores (círculo da cor + nome)
- [ ] Botão "PRONTO" que envia `ready`
- [ ] Jogador pronto mostra checkmark verde ao lado do nome
- [ ] Mostra "{X}/{total} prontos"
- [ ] Ao receber `countdown`: mostra número grande no centro (5, 4, 3, 2, 1)
- [ ] Ao receber `round_start`: transiciona para arena

### US-F003: Arena — Renderização
**Description:** Como jogador, quero ver a arena com todos os jogadores e projéteis renderizados suavemente.

**Acceptance Criteria:**
- [ ] Canvas 800x600, fundo #1a1a1a
- [ ] Jogadores: círculos de raio 15px, cor sólida, borda branca 2px
- [ ] Nome monospace branco centralizado 20px acima do jogador
- [ ] Bullets: linhas de 12px na cor do dono com trail suave
- [ ] HUD: "Vivos: X/Y" no canto superior esquerdo
- [ ] Render loop via requestAnimationFrame
- [ ] Interpolação entre ticks do servidor para movimento suave

### US-F004: Arena — Input
**Description:** Como jogador, quero me movimentar com WASD/setas, mirar com o mouse e atirar com clique.

**Acceptance Criteria:**
- [ ] WASD e setas movem (envia `input` a no máximo 20/s, throttled ao tick rate)
- [ ] Mouse move a mira (ângulo calculado do centro do jogador ao cursor)
- [ ] Clique esquerdo envia `shoot`
- [ ] Previne context menu no clique direito dentro do canvas
- [ ] Se morto, inputs de jogo são ignorados

### US-F005: Tela de Morte (overlay)
**Description:** Como jogador, ao morrer quero ver quem me eliminou e continuar assistindo a partida.

**Acceptance Criteria:**
- [ ] Ao receber `player_died` com meu id: overlay semi-transparente
- [ ] "VOCÊ MORREU" em vermelho grande
- [ ] "Eliminado por {killerName}" abaixo
- [ ] "Assistindo..." — continua vendo a arena
- [ ] Arena continua renderizando por baixo do overlay

### US-F006: Tela de Vitória (overlay)
**Description:** Como jogador, ao final do round quero ver quem venceu e o placar.

**Acceptance Criteria:**
- [ ] Ao receber `round_end`: overlay com fundo escuro
- [ ] Se eu venci: "VITÓRIA!" em dourado grande
- [ ] Se outro venceu: "{winnerName} VENCEU!" em branco
- [ ] Tabela de scores (nome, kills) ordenada por kills
- [ ] Countdown "Próximo round em X..." (5s)
- [ ] Ao receber novo `room_state` com state `waiting`: volta para sala de espera

### US-F007: Feedback de Conexão
**Description:** Como jogador, quero saber se estou conectado e reconectar automaticamente se cair.

**Acceptance Criteria:**
- [ ] Indicador no canto superior direito: bolinha verde (conectado) ou vermelha (desconectado)
- [ ] Se WS desconectar: overlay "Conexão perdida" + tentativa de reconexão a cada 2s
- [ ] Após 10 tentativas: "Não foi possível reconectar. Recarregue a página."
- [ ] Ao reconectar: re-envia `join` automaticamente (salva nome/cor em sessionStorage)

### US-F008: Efeitos Sonoros (Web Audio API)
**Description:** Como jogador, quero ouvir feedback sonoro de tiros, mortes e vitórias.

**Acceptance Criteria:**
- [ ] Som de tiro: onda curta senoidal/square (50ms, freq 800→200Hz)
- [ ] Som de morte: ruído branco + queda de freq (200ms)
- [ ] Som de vitória: sequência de 3 notas ascendentes (300ms)
- [ ] Som de countdown: beep curto a cada segundo (100ms, 440Hz)
- [ ] Todos gerados via Web Audio API, sem arquivos externos
- [ ] Botão mute/unmute no canto (inicia mutado, unmute no primeiro clique do usuário)

### US-F009: Animação de Morte
**Description:** Como jogador, quero ver uma animação de partículas quando alguém morre.

**Acceptance Criteria:**
- [ ] Ao receber `player_died`: partículas na posição do jogador morto
- [ ] 8-12 partículas na cor do jogador, expandem e somem em 300ms
- [ ] Jogador morto desaparece do canvas

## Functional Requirements

- FR-F1: Toda comunicação via WebSocket no formato `{ type, payload }`
- FR-F2: URL do WS detectada automaticamente a partir de `window.location`
- FR-F3: Canvas 800x600 com render loop a 60fps via requestAnimationFrame
- FR-F4: Inputs enviados a no máximo 20/s (sincronizado com tick rate do servidor), NÃO a cada frame
- FR-F5: Reconexão automática a cada 2s (max 10 tentativas)
- FR-F6: Nome e cor salvos em sessionStorage para reconexão
- FR-F7: Sons gerados 100% via Web Audio API, sem assets externos
- FR-F8: Mensagens inválidas ou desconhecidas do servidor são ignoradas silenciosamente
- FR-F9: Todas as telas gerenciadas como estados (lobby, waiting, playing, dead, victory)
- FR-F10: AudioContext DEVE ser criado/resumido apenas após primeira interação do usuário (click/keydown) para respeitar autoplay policy dos browsers
- FR-F11: Canvas deve usar `devicePixelRatio` para renderizar nítido em telas HiDPI/Retina (canvas interno maior, CSS mantém 800x600)
- FR-F12: Mensagem `welcome` deve ser processada ANTES de `room_state`. Se `room_state` chegar antes, armazenar e processar após receber `welcome`
- FR-F13: Ao receber `room_state` com state=`waiting` durante um countdown visual, cancelar o countdown imediatamente
- FR-F14: Reconexão re-envia `join` e aceita novo ID do servidor (não tenta retomar sessão anterior)
- FR-F15: Posição de morte para partículas (US-F009) obtida do campo `x,y` no payload de `player_died`
- FR-F16: Interpolação baseada no campo `tick` do `game_update`, não no timestamp de recebimento

## Non-Goals

- Responsividade mobile / touch controls
- Chat ou comunicação textual
- Customização de controles
- Animações complexas ou sprites
- Frameworks CSS ou JS (tudo vanilla)
- Bundlers ou build tools

## Design Considerations

- **Dark theme:** fundo #1a1a1a, UI em tons de cinza e branco
- **Minimalista:** sem sombras, gradientes ou texturas
- **Tipografia:** monospace para tudo
- **Cores dos jogadores:** saturadas e distintas entre si
- **Overlays:** semi-transparentes (#000 com opacity 0.7)

## Technical Considerations

- Arquivos servidos pelo backend como estáticos em `public/`
- Sem frameworks, sem bundlers — JavaScript vanilla com ES modules (type="module")
- Canvas 2D API para renderização
- Web Audio API para sons (AudioContext, OscillatorNode, GainNode)
- sessionStorage para persistir nome/cor entre reconexões
- requestAnimationFrame para render loop
- Interpolação linear entre posições do tick anterior e atual

## Estrutura de Arquivos

```
public/
├── index.html
├── css/
│   └── style.css
└── js/
    ├── main.js        # Entry point, conexão WS, state machine
    ├── game.js        # Render loop, Canvas, interpolação
    ├── input.js       # Captura teclado/mouse
    ├── ui.js          # Telas (lobby, espera, morte, vitória)
    └── audio.js       # Sons via Web Audio API
```

## Success Metrics

- Lobby funcional: nome + cor + entrar em < 5s
- Render suave a 60fps sem jank
- Inputs responsivos (< 1 frame de latência local)
- Reconexão automática funciona sem intervenção do usuário
- Sons audíveis e não irritantes

## Open Questions

- Nenhuma (escopo bem definido pelo Game Design e contrato WS do backend)
