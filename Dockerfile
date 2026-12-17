FROM node:24-slim

WORKDIR /app
RUN chown node:node /app

ARG VITE_REGISTRY_ADDRESS
ENV VITE_REGISTRY_ADDRESS=${VITE_REGISTRY_ADDRESS}

COPY --chown=node:node package*.json ./
COPY --chown=node:node web/package*.json ./web/

USER node

RUN npm ci && npm ci --prefix web

COPY --chown=node:node . .

RUN npm run web:build && npx hardhat compile && mkdir -p /app/runs

ENV NODE_ENV=production

EXPOSE 8787

CMD ["node", "server/server.js"]
