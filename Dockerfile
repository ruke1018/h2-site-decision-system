# H2-Site Decision System - Autonomous Agent & Web Server Container
# Uses Node.js 22 LTS slim (includes built-in node:sqlite, zero native compilation needed)
FROM node:22-slim

WORKDIR /app

# Copy full project source
COPY package.json ./
COPY sql ./sql
COPY data ./data
COPY scripts ./scripts
COPY src ./src
COPY web ./web
COPY web_v2 ./web_v2
COPY docs ./docs
COPY deliverables ./deliverables
COPY README.md vercel.json ./
COPY .github ./.github

# Ensure runtime directories exist & run initial verified build at image creation
RUN mkdir -p data/incoming data/processed data/quarantine outputs dist dist_v2 \
    && node scripts/auto_agent.mjs --once --force

ENV NODE_ENV=production
ENV HOST=0.0.0.0
ENV AGENT_POLL_SECONDS=10

EXPOSE 4173 4174

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.PORT || 4174) + '/').then(r => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

# Default command runs the autonomous data-watching & re-analysis agent
CMD ["node", "scripts/auto_agent.mjs", "--watch"]
