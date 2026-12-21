FROM node:20-alpine
WORKDIR /app
COPY package.json ./
RUN npm install
COPY . .
EXPOSE 5173
# Le volume node_modules de docker-compose survit aux reconstructions et masque celui de l'image :
# on le resynchronise avec package.json quand une dépendance manque.
CMD ["sh", "-c", "rm -rf node_modules/.vite && (npm ls --depth=0 >/dev/null 2>&1 || npm install --no-package-lock --no-audit --no-fund) && npm run dev -- --host 0.0.0.0 --port 5173"]
