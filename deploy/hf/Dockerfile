# Hugging Face Spaces (Docker) için: CI'nin ghcr.io'ya koyduğu derlenmiş sunucuyu çalıştırır.
FROM ghcr.io/sayweer/itarel-keyserver:latest AS bin

FROM debian:bookworm-slim
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates \
 && rm -rf /var/lib/apt/lists/* && useradd -m -u 1000 user
COPY --from=bin /usr/local/bin/itarel-keyserver /usr/local/bin/itarel-keyserver
USER user
# Space'in proxy'si tek bir adresten bağlandığı için X-Forwarded-For okunur.
ENV RUST_LOG=info ITAREL_BIND=0.0.0.0:7860 ITAREL_TRUST_PROXY=1
EXPOSE 7860
CMD ["/usr/local/bin/itarel-keyserver"]
