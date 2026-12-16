# syntax=docker/dockerfile:1
FROM node:22-alpine AS build
WORKDIR /app
COPY package.json package-lock.json* ./
RUN npm install
COPY . .
ARG VITE_API_BASE_URL=
ARG VITE_BASE=/
ARG VITE_GOOGLE_CLIENT_ID=
ARG VITE_AUTH_MODE=dev
ENV VITE_API_BASE_URL=$VITE_API_BASE_URL \
    VITE_BASE=$VITE_BASE \
    VITE_GOOGLE_CLIENT_ID=$VITE_GOOGLE_CLIENT_ID \
    VITE_AUTH_MODE=$VITE_AUTH_MODE
RUN npm run build

FROM nginx:1.27-alpine
ENV PORT=80 \
    GATEWAY_UPSTREAM=gateway:8080
COPY default.conf.template /etc/nginx/templates/default.conf.template
COPY --from=build /app/dist /usr/share/nginx/html
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
