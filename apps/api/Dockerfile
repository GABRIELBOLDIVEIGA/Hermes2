# ---- build ----
FROM node:22-alpine AS build
WORKDIR /app

# openssl e exigido pelo engine do Prisma no Alpine
RUN apk add --no-cache openssl

COPY package.json package-lock.json ./
RUN npm ci

COPY prisma ./prisma
RUN npx prisma generate

COPY tsconfig.json tsconfig.build.json nest-cli.json ./
COPY src ./src
RUN npx nest build

# o seed vira JS aqui para o runtime nao precisar de ts-node
RUN npx tsc prisma/seed.ts prisma/parse-script.ts \
      --outDir dist-seed --module commonjs --target ES2021 \
      --esModuleInterop --skipLibCheck

# ---- runtime ----
FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production

RUN apk add --no-cache openssl

COPY package.json package-lock.json ./
# prisma (CLI) fica para aplicar as migracoes no boot
RUN npm ci --omit=dev && npm install --no-save prisma@5.22.0

COPY --from=build /app/node_modules/.prisma ./node_modules/.prisma
COPY --from=build /app/node_modules/@prisma ./node_modules/@prisma
COPY --from=build /app/dist ./dist
COPY --from=build /app/dist-seed ./dist-seed
COPY prisma ./prisma
COPY docker-entrypoint.sh ./

RUN chmod +x docker-entrypoint.sh

EXPOSE 3333
ENTRYPOINT ["./docker-entrypoint.sh"]
CMD ["node", "dist/main"]
