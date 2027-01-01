# Demo server with everything it needs: ffmpeg, MediaMTX, yt-dlp, and the built player.
#   docker build -t rtsp-over-websocket .
#   docker run --rm -p 127.0.0.1:4000:4000 rtsp-over-websocket     -> http://127.0.0.1:4000/
# See "Running with Docker" in README.md.

FROM node:22-trixie-slim AS build
WORKDIR /app
COPY package.json ./
RUN npm install --no-audit --no-fund
COPY . .
RUN npm run build:player && npm run build:server
# Only what the server loads when it runs.
RUN mkdir /runtime && cd /runtime && npm init -y >/dev/null \
  && npm install --no-audit --no-fund "express@$(node -p "require('/app/node_modules/express/package.json').version")" "ws@$(node -p "require('/app/node_modules/ws/package.json').version")"

FROM bluenviron/mediamtx:1.19.3 AS mediamtx
FROM denoland/deno:bin AS deno

FROM node:22-trixie-slim
RUN apt-get update -q \
  && apt-get install -y -q --no-install-recommends ca-certificates curl ffmpeg python3 tini \
  && rm -rf /var/lib/apt/lists/*
COPY --from=mediamtx /mediamtx /mediamtx.yml /opt/mediamtx/
COPY --from=deno --chown=node:node /deno /home/node/.deno/bin/deno
WORKDIR /app
COPY --from=build /runtime/node_modules node_modules
COPY --from=build /app/dist dist
COPY scripts scripts
USER node
# YouTube changes often: build the image again when videos stop working.
RUN node scripts/ensure-yt-dlp.js && /home/node/.local/bin/yt-dlp --version
# The certificate for HTTPS has to come from outside (RTSP_WS_TLS_KEY, RTSP_WS_TLS_CERT).
ENV NODE_ENV=production RTSP_WS_PROTOCOL=http
EXPOSE 4000 4001
HEALTHCHECK --start-period=20s CMD curl -fsS http://127.0.0.1:4000/health || curl -fsSk https://127.0.0.1:4001/health || exit 1
ENTRYPOINT ["tini", "--"]
CMD ["sh", "-c", "node scripts/ensure-mediamtx.js && exec node dist/server/index.js"]
