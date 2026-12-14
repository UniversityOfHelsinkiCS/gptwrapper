FROM node:24-alpine AS build

WORKDIR /app

ARG GIT_SHA
ENV REACT_APP_GIT_SHA=$GIT_SHA

ARG VERSION
ENV VERSION=$VERSION
ENV VITE_VERSION=$VERSION

ARG BASE_PATH
ENV PUBLIC_URL=$BASE_PATH

ARG STAGING
ENV STAGING=$STAGING

ARG CI
ENV CI=$CI

COPY package* ./
COPY ./.npmrc ./

RUN npm ci --no-audit --no-fund
COPY . .

RUN npm run build

FROM node:24-alpine

ENV TZ="Europe/Helsinki"

WORKDIR /opt/app-root/src

ARG GIT_SHA
ENV REACT_APP_GIT_SHA=$GIT_SHA

ARG VERSION
ENV VERSION=$VERSION
ENV VITE_VERSION=$VERSION

ARG BASE_PATH
ENV PUBLIC_URL=$BASE_PATH

ARG STAGING
ENV STAGING=$STAGING

ARG CI
ENV CI=$CI

COPY package* ./
COPY ./.npmrc ./

RUN npm ci --omit=dev --ignore-scripts --no-audit --no-fund
COPY . .
COPY --from=build /app/dist ./dist

EXPOSE 8000

CMD ["npm", "run", "prod"]
