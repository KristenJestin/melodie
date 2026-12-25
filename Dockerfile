# The image of the server. Its checks are in deploy/test/, docs/server-install.md says how to start it.
FROM node:24.24.0-alpine3.25 AS web
WORKDIR /melodie/web
COPY web/package.json web/package-lock.json ./
RUN npm ci --ignore-scripts
COPY web .
COPY assets/brand/icon-small.svg /melodie/assets/brand/
RUN npm run build

FROM rust:1.100.1-alpine3.25 AS build
WORKDIR /melodie
COPY . .
COPY --from=web /melodie/web/dist /pages
ARG MELODIE_VERSION=0.0.0-dev
# The pages go inside the program: the image has no Node, and no file of them.
RUN MELODIE_WEB_PAGES=/pages MELODIE_VERSION="$MELODIE_VERSION" CARGO_PROFILE_RELEASE_STRIP=true cargo build -p melodie-server --locked --release

FROM alpine:3.25.1
LABEL org.opencontainers.image.source="https://github.com/KristenJestin/melodie"
LABEL org.opencontainers.image.licenses="AGPL-3.0-only"
# A new volume takes the owner of the folder it covers: the server can write in its cache, and there only.
RUN apk add --no-cache ffmpeg \
    && adduser -D -H -u 10000 melodie \
    && mkdir /music /cache \
    && chown melodie:melodie /cache
COPY --from=build /melodie/target/release/melodie-server /usr/local/bin/
# The default, 127.0.0.1, is the container alone.
ENV MELODIE_LISTEN=0.0.0.0:8080
EXPOSE 8080
USER 10000:10000
ENTRYPOINT ["melodie-server"]
