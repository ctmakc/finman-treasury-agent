FROM node:20-alpine
WORKDIR /app
COPY package.json ./
COPY server.js ./
COPY lib ./lib
COPY public ./public
COPY scripts ./scripts
RUN mkdir -p /app/data && chown -R node:node /app
USER node
ENV PORT=3000 STORE_FILE=/app/data/store.json
EXPOSE 3000
CMD ["node", "server.js"]
