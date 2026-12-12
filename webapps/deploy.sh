#!/bin/bash
set -euo pipefail

if [ "$#" -lt 3 ]; then
  echo "Usage: $0 <user> <port> <app_name>" >&2
  exit 1
fi

USER=$1
PORT=$2
APP_NAME=$3

LOCAL_DIR="webapps/$APP_NAME/"
REMOTE_DIR="/home/$USER/monorepo/webapps/$APP_NAME"
SSH_OPTS="-o ServerAliveInterval=60 -p $PORT"

if [ ! -d "$LOCAL_DIR" ]; then
  echo "Error: local directory '$LOCAL_DIR' does not exist." >&2
  exit 1
fi

echo "Ensuring remote directory exists: $REMOTE_DIR"
ssh $SSH_OPTS pi-deploy "mkdir -p '$REMOTE_DIR'"

echo "Syncing $APP_NAME files to Raspberry Pi..."
# Use checksum comparison (-c) instead of mtime (-a/-t) so fresh CI checkout timestamps don't bust Docker's build cache
rsync -rlzc --delete \
  --exclude='.env' \
  --exclude='backend/.env' \
  --exclude='frontend/.env' \
  --exclude='frontend/src/environments/environment.ts' \
  --exclude='node_modules/' \
  -e "ssh $SSH_OPTS" \
  "$LOCAL_DIR" "pi-deploy:$REMOTE_DIR/"

if [ "$APP_NAME" = "nginx" ]; then
  # Also sync the root webapps/docker-compose.yml that defines nginx-proxy
  rsync -rlzc \
    -e "ssh $SSH_OPTS" \
    "webapps/docker-compose.yml" "pi-deploy:/home/$USER/monorepo/webapps/docker-compose.yml"

  echo "Reloading nginx-proxy on Raspberry Pi..."
  ssh $SSH_OPTS pi-deploy <<EOF
    set -euo pipefail
    cd "/home/$USER/monorepo/webapps"
    docker compose up -d --remove-orphans
    docker compose exec -T nginx-proxy nginx -t
    docker compose exec -T nginx-proxy nginx -s reload
    docker image prune -f
    echo "[server] Deployment complete for $APP_NAME"
EOF
else
  if [ -n "${GHCR_USER:-}" ] && [ -n "${GHCR_TOKEN:-}" ]; then
    echo "Logging into ghcr.io on Raspberry Pi..."
    printf '%s\n' "$GHCR_TOKEN" | ssh $SSH_OPTS pi-deploy "docker login ghcr.io -u '$GHCR_USER' --password-stdin"
  fi

  if [ "$APP_NAME" = "statify" ]; then
    echo "Pulling statify-backend and building statify-frontend on Raspberry Pi..."
    ssh $SSH_OPTS pi-deploy <<EOF
      set -euo pipefail
      cd "$REMOTE_DIR"
      docker compose pull statify-backend
      DOCKER_BUILDKIT=1 docker compose build statify-frontend
      docker compose up -d --no-build --remove-orphans
      docker image prune -f
      echo "[server] Deployment complete for $APP_NAME"
EOF
  else
    echo "Pulling pre-built images and updating containers for $APP_NAME on Raspberry Pi..."
    ssh $SSH_OPTS pi-deploy <<EOF
      set -euo pipefail
      cd "$REMOTE_DIR"
      docker compose pull
      docker compose up -d --no-build --remove-orphans
      docker image prune -f
      echo "[server] Deployment complete for $APP_NAME"
EOF
  fi
fi
