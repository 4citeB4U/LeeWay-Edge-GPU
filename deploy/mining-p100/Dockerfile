FROM node:24-alpine

WORKDIR /app
COPY package.json ./
COPY mining ./mining
COPY scripts/p100-control-plane.mjs ./scripts/p100-control-plane.mjs

ENV NODE_ENV=production
ENV PORT=8080
USER node
EXPOSE 8080
HEALTHCHECK --interval=30s --timeout=3s --start-period=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:8080/health').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))"

CMD ["node", "scripts/p100-control-plane.mjs"]
