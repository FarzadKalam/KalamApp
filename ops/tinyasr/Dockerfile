FROM node:24-bookworm-slim AS models
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates curl && rm -rf /var/lib/apt/lists/*
WORKDIR /build
COPY . .
RUN mkdir -p /models \
    && if [ -d /build/models ]; then cp /build/models/*.gz /build/models/*.wasm /models/; fi \
    && node install.mjs /models

FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /service
COPY assets.mjs install.mjs engine.mjs call-channels.mjs file-worker.mjs server.mjs ./
COPY --from=models /models /models
ENV KALAM_TINYASR_HOST=0.0.0.0
USER node
CMD ["node", "server.mjs"]
