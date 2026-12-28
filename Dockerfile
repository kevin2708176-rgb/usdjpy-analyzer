FROM node:24-slim

WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev

COPY client/package.json ./client/
RUN npm --prefix client install

COPY . .
RUN npm --prefix client run build

EXPOSE 3456
ENV PORT=3456
CMD ["node", "server/index.js"]
