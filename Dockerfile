FROM node:24-bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /portal
COPY package.json ./
COPY prisma ./prisma
RUN npm install --no-audit --no-fund && npx prisma generate
COPY . .
RUN npm run build && mkdir -p .private && chown -R node:node .private dist
ENV NODE_ENV=production
USER node
EXPOSE 3210
CMD ["npm", "start"]
