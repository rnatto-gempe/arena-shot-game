#!/bin/bash
# Arena Shot — Start server + tunnel

set -e

GREEN='\033[0;32m'
CYAN='\033[0;36m'
YELLOW='\033[1;33m'
BOLD='\033[1m'
NC='\033[0m'

# Kill old processes
lsof -ti:3000 2>/dev/null | xargs kill 2>/dev/null || true
pkill -f ngrok 2>/dev/null || true
sleep 1

# Build
echo -e "${YELLOW}Compilando...${NC}"
npx tsc

# Get local network IP
LOCAL_IP=$(ipconfig getifaddr en0 2>/dev/null || ipconfig getifaddr en1 2>/dev/null || echo "127.0.0.1")

# Start server on 0.0.0.0 (accepts connections from any network)
PORT=3000 node dist/server.js &
SERVER_PID=$!
sleep 2

if ! lsof -ti:3000 >/dev/null 2>&1; then
  echo "ERRO: Servidor não iniciou!"
  exit 1
fi

# Start ngrok in background
ngrok http 3000 --log=stdout --log-format=logfmt > /tmp/ngrok.log 2>&1 &
NGROK_PID=$!

# Poll for ngrok URL
TUNNEL_URL=""
for i in $(seq 1 20); do
  sleep 1
  # Try API first
  TUNNEL_URL=$(curl -s http://127.0.0.1:4040/api/tunnels 2>/dev/null | python3 -c "import sys,json; tunnels=json.load(sys.stdin).get('tunnels',[]); print(next((t['public_url'] for t in tunnels if t['public_url'].startswith('https')), ''))" 2>/dev/null || true)
  if [ -n "$TUNNEL_URL" ]; then break; fi
  # Try parsing log
  TUNNEL_URL=$(grep -o 'url=https://[^ ]*' /tmp/ngrok.log 2>/dev/null | head -1 | cut -d= -f2 || true)
  if [ -n "$TUNNEL_URL" ]; then break; fi
done

echo ""
echo -e "${GREEN}=============================================${NC}"
echo -e "${GREEN}        ARENA SHOT — ONLINE!${NC}"
echo -e "${GREEN}=============================================${NC}"
echo ""
echo -e "  ${BOLD}REDE LOCAL (mesma Wi-Fi):${NC}"
echo -e "  ${CYAN}http://${LOCAL_IP}:3000${NC}"
echo ""
if [ -n "$TUNNEL_URL" ]; then
  echo -e "  ${BOLD}URL PÚBLICA (qualquer lugar):${NC}"
  echo -e "  ${CYAN}${TUNNEL_URL}${NC}"
else
  echo -e "  ${YELLOW}Tunnel ngrok não iniciou.${NC}"
  echo -e "  ${YELLOW}Use a URL de rede local acima.${NC}"
fi
echo ""
echo -e "${GREEN}=============================================${NC}"
echo -e "  Ctrl+C para encerrar tudo"
echo -e "${GREEN}=============================================${NC}"
echo ""

# Cleanup on exit
cleanup() {
  echo ""
  echo -e "${YELLOW}Encerrando...${NC}"
  kill $SERVER_PID 2>/dev/null || true
  kill $NGROK_PID 2>/dev/null || true
  pkill -f ngrok 2>/dev/null || true
  echo -e "${GREEN}Encerrado.${NC}"
}
trap cleanup EXIT INT TERM

wait $SERVER_PID
