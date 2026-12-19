FROM node:22-bookworm

WORKDIR /app

RUN apt-get update && apt-get install -y --no-install-recommends \
    python3 \
    python3-pip \
    ffmpeg \
    curl \
    && rm -rf /var/lib/apt/lists/*

RUN pip3 install --break-system-packages -U yt-dlp

# Install Node dependencies from server/
COPY server/package*.json ./

RUN npm ci --omit=dev

# Copy the server application
COPY server/ ./

RUN mkdir -p /app/downloads && chown -R node:node /app

USER node

ENV NODE_ENV=production

EXPOSE 5000

CMD ["npm", "start"]
