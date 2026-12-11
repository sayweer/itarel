# Heroku için ince katman: CI'nin ghcr.io'ya koyduğu derlenmiş sunucuyu alır.
# Heroku kabuk bekler; distroless imajda kabuk olmadığı için ikili debian-slim'e taşınır.
FROM ghcr.io/sayweer/itarel-keyserver:latest AS bin

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates \
 && rm -rf /var/lib/apt/lists/* && useradd -r -u 10001 itarel
COPY --from=bin /usr/local/bin/itarel-keyserver /usr/local/bin/itarel-keyserver
USER itarel
ENV RUST_LOG=info ITAREL_TRUST_PROXY=1
# Heroku PORT'u verir; sunucu onu kullanır.
CMD ["/usr/local/bin/itarel-keyserver"]
