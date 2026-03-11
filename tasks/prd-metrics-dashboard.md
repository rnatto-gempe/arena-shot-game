# PRD: Arena Shot — Metrics Dashboard

## Introduction

Aplicação web standalone que conecta no WebSocket do servidor Arena Shot e exibe métricas em tempo real. Roda separadamente do jogo — pode ser aberta como arquivo HTML estático ou servida com `npx serve dashboard/`. Mostra estado do servidor, sala, jogadores, feed de eventos e histórico de rounds.

## Goals

- Conectar no WS do servidor e se inscrever como subscriber de métricas
- Exibir métricas do servidor (uptime, tick rate, memória) em tempo real
- Exibir estado da sala (round, jogadores, bullets) em tempo real
- Mostrar tabela de jogadores com stats individuais
- Feed de eventos ao vivo (joins, kills, round end)
- Histórico dos últimos 20 rounds
- Visual dark theme profissional, sem frameworks

## Conexão

- **URL configurável:** Input no topo para digitar `ws://localhost:3000` (default)
- **Envia** `{ "type": "metrics_subscribe" }` ao conectar
- **Recebe** `metrics_update` (1/s) e `metrics_event` (instantâneos)

## User Stories

### US-M001: Conexão e Status
**Description:** Como operador, quero conectar no servidor e ver o status da conexão.

**Acceptance Criteria:**
- [ ] Input de URL do servidor (default: `ws://localhost:3000`)
- [ ] Botão "Conectar" / "Desconectar"
- [ ] Status: "Conectado" (verde) / "Desconectado" (vermelho)
- [ ] Ao conectar, envia `metrics_subscribe`
- [ ] Se falhar, mostra erro: "Não foi possível conectar em {url}"

### US-M002: Painel de Servidor
**Description:** Como operador, quero ver métricas de saúde do servidor (uptime, tick rate, memória).

**Acceptance Criteria:**
- [ ] Uptime formatado (Xh Xm Xs)
- [ ] Tick rate atual e média de duração do tick (ms)
- [ ] Peak tick duration (ms)
- [ ] Memória RAM usada (MB)
- [ ] Atualiza a cada `metrics_update`

### US-M003: Painel da Sala
**Description:** Como operador, quero ver o estado atual da sala de jogo.

**Acceptance Criteria:**
- [ ] Estado atual da sala (badge colorido: waiting=amarelo, countdown=laranja, playing=verde, victory=azul)
- [ ] Round atual
- [ ] Jogadores conectados / vivos / mortos
- [ ] Bullets ativas
- [ ] Total de kills no round / all-time
- [ ] Total de rounds jogados

### US-M004: Tabela de Jogadores
**Description:** Como operador, quero ver uma tabela detalhada com stats de cada jogador.

**Acceptance Criteria:**
- [ ] Tabela com colunas: Cor | Nome | Status | Kills (round) | Kills (total) | Rounds Won | Latência
- [ ] Status: "Vivo" (verde), "Morto" (vermelho), "Lobby" (cinza)
- [ ] Ordenada por kills total (desc)
- [ ] Linha highlighted para o jogador vivo com mais kills

### US-M005: Feed de Eventos
**Description:** Como operador, quero ver eventos do jogo em tempo real conforme acontecem.

**Acceptance Criteria:**
- [ ] Lista scrollável de eventos em tempo real (últimos 50)
- [ ] Formato: `[HH:MM:SS] Evento`
- [ ] Eventos com ícones/cores:
  - 🟢 `Player1 entrou`
  - 🔴 `Player1 saiu`
  - 💀 `Player1 eliminou Player2`
  - 🏁 `Round 3 iniciou`
  - 🏆 `Player1 venceu o round 3 (45.2s)`
- [ ] Auto-scroll para o mais recente

### US-M006: Histórico de Rounds
**Description:** Como operador, quero ver o histórico dos rounds jogados.

**Acceptance Criteria:**
- [ ] Tabela com últimos 20 rounds
- [ ] Colunas: Round | Vencedor | Jogadores | Duração
- [ ] Round atual highlighted

### US-M007: Visual do Dashboard
**Description:** Como operador, quero um dashboard visualmente limpo e profissional com dark theme.

**Acceptance Criteria:**
- [ ] Layout dark theme (#0d1117 fundo, cards #161b22, bordas #30363d)
- [ ] Grid responsivo: 2 colunas no topo (servidor + sala), tabela jogadores, feed + histórico lado a lado
- [ ] Fonte monospace
- [ ] Sem frameworks CSS — CSS puro com grid/flexbox
- [ ] Título: "Arena Shot — Mission Control"

## Functional Requirements

- FR-M1: Dashboard conecta via WebSocket e envia `metrics_subscribe`
- FR-M2: Recebe `metrics_update` a cada 1s com snapshot completo
- FR-M3: Recebe `metrics_event` instantaneamente para eventos (joins, kills, round end)
- FR-M4: URL do servidor configurável via input (default `ws://localhost:3000`)
- FR-M5: Feed de eventos mantém últimos 50 eventos com auto-scroll
- FR-M6: Tabela de jogadores ordenada por kills total (desc)
- FR-M7: Histórico mostra últimos 20 rounds
- FR-M8: Todos os dados atualizados em tempo real sem refresh da página
- FR-M9: Reconexão automática a cada 3s se WS desconectar (max 20 tentativas), com status visual "Reconectando..."
- FR-M10: Ao reconectar, re-envia `metrics_subscribe` automaticamente

## Non-Goals

- Controle remoto do servidor (start/stop/restart)
- Edição de configurações do jogo
- Autenticação ou login
- Persistência local de dados (tudo em memória)
- Gráficos de série temporal (charts)
- Frameworks CSS ou JS

## Design Considerations

- **Dark theme GitHub-style:** `#0d1117` fundo, `#161b22` cards, `#30363d` bordas
- **Cards:** bordas arredondadas (8px), padding 16px
- **Badges de estado:** cores semânticas (verde=playing, amarelo=waiting, etc.)
- **Tabelas:** linhas alternadas com hover sutil
- **Feed:** estilo terminal/log, monospace, cores por tipo de evento
- **Layout:** CSS Grid principal, flexbox interno nos cards

## Technical Considerations

- Aplicação 100% standalone — não depende do backend para ser servida
- Recomendado servir via `npx serve dashboard/` (protocolo `file://` pode bloquear WebSocket em Firefox/Safari)
- JavaScript vanilla, sem build tools
- WebSocket nativo do browser
- Formatação de dados (uptime, memória) feita no cliente
- Sem dependências externas

## Estrutura de Arquivos

```
dashboard/
├── index.html
├── css/
│   └── style.css
└── js/
    └── main.js        # Conexão WS métricas + render de todos os painéis
```

## Success Metrics

- Conecta e mostra dados em < 2s após clicar "Conectar"
- Updates visuais a cada 1s sem flicker
- Eventos aparecem no feed em < 100ms após ocorrerem
- Dashboard funciona em qualquer browser moderno
- Layout legível em telas >= 1024px

## Open Questions

- Nenhuma (escopo bem definido pelo contrato de métricas do backend)
