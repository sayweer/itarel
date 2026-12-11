//! itarel anahtar sunucusu, Vercel Rust fonksiyonu olarak. Bağımsız sunucuyla aynı
//! router, aynı kripto ve zincir okuması (`itarel-keyserver`); yalnızca giriş katmanı farklı.
//! Ortam değişkenleri için `services/keyserver/src/main.rs` başlığına bakın.

use axum::extract::{ConnectInfo, Request};
use axum::http::Uri;
use axum::middleware::{self, Next};
use axum::response::Response;
use std::net::{IpAddr, Ipv4Addr, SocketAddr};
use tower::ServiceBuilder;
use vercel_runtime::axum::VercelLayer;
use vercel_runtime::{run, Error};

/// Vercel'in yönlendirmesine uyum:
/// - İstemci adresini `x-real-ip`ten alır. Bu başlığı Vercel'in kendisi yazar, istemci
///   değiştiremez. Hız sınırlayıcı adresi bağlantı bilgisinden (ConnectInfo) okur.
/// - Her yol `/api/keyserver`e yeniden yazılır (vercel.json); ön ek varsa atılır.
async fn adapt(mut req: Request, next: Next) -> Response {
    let ip = req
        .headers()
        .get("x-real-ip")
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.trim().parse::<IpAddr>().ok())
        .unwrap_or(IpAddr::V4(Ipv4Addr::UNSPECIFIED));
    req.extensions_mut()
        .insert(ConnectInfo(SocketAddr::new(ip, 0)));
    if let Some(rest) = req.uri().path().strip_prefix("/api/keyserver") {
        let path = if rest.is_empty() { "/" } else { rest };
        let pq = match req.uri().query() {
            Some(q) => format!("{path}?{q}"),
            None => path.to_string(),
        };
        if let Ok(uri) = pq.parse::<Uri>() {
            *req.uri_mut() = uri;
        }
    }
    next.run(req).await
}

#[tokio::main]
async fn main() -> Result<(), Error> {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into()),
        )
        .without_time()
        .init();
    let state = itarel_keyserver::state_from_env().map_err(|e| Error::from(e.to_string()))?;
    let router = itarel_keyserver::api::router(state);
    let service = ServiceBuilder::new()
        .layer(VercelLayer::new())
        .layer(middleware::from_fn(adapt))
        .service(router);
    run(service).await
}
