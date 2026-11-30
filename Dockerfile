# Railway에서 AI 서버(server/)만 실행하는 이미지. 앱(Electron) 빌드와는 무관하다.
FROM node:24-slim
WORKDIR /app
ENV NODE_ENV=production HOST=0.0.0.0 TRUST_PROXY=1 MEMO_DB=/data/usage.sqlite
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force
COPY server ./server
COPY electron ./electron
RUN mkdir -p /data
CMD ["node", "server/index.js"]
