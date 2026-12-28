# itarel anahtar sunucusu. Depo kökünden derlenir:
#   docker build -f services/keyserver/Dockerfile -t itarel-keyserver .
# Ana anahtar imaja girmez; çalışırken ITAREL_MSK ya da ITAREL_MSK_FILE ile verilir.

FROM rust:1-bookworm AS build
WORKDIR /src
COPY Cargo.toml Cargo.lock ./
COPY crates crates
COPY contracts contracts
COPY services services
COPY interop interop
RUN cargo build --release --locked -p itarel-keyserver

FROM gcr.io/distroless/cc-debian12:nonroot
COPY --from=build /src/target/release/itarel-keyserver /usr/local/bin/itarel-keyserver
ENV ITAREL_BIND=0.0.0.0:8787 RUST_LOG=info
EXPOSE 8787
USER nonroot
ENTRYPOINT ["/usr/local/bin/itarel-keyserver"]
