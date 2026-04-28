# Use official Node.js LTS slim image
FROM node:20-alpine

# Set working directory
WORKDIR /app

# Set production environment
ENV NODE_ENV=production

# Copy dependency files first (layer caching)
COPY package*.json ./

# Install production dependencies only
RUN npm install --omit=dev

# Copy application source
COPY server.js .

# Cloud Run injects PORT env var; default to 8080
EXPOSE 8080

# Start the server
CMD ["node", "server.js"]
