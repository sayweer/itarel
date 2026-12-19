use crate::chain::{self, Rpc, Verdict};
use axum::extract::{ConnectInfo, DefaultBodyLimit, State as AxState};
use axum::http::{HeaderMap, StatusCode};
use axum::response::{IntoResponse, Response};
use axum::routing::{get, post};
use axum::{Json, Router};
use governor::{DefaultKeyedRateLimiter, Quota, RateLimiter};
use itarel_crypto::identity::network_id;
use itarel_crypto::server::MasterKey;
use itarel_crypto::Identity;
use rand_core::OsRng;
use serde::{Deserialize, Serialize};
use std::net::{IpAddr, SocketAddr};
use std::num::NonZeroU32;
use std::sync::Arc;
use tower_http::cors::CorsLayer;
use tower_http::timeout::{RequestBodyTimeoutLayer, TimeoutLayer};

pub struct State {
    msk: MasterKey,
    rpc: Rpc,
    network_id: [u8; 32],
    passphrase: String,
    engines: Vec<(String, [u8; 32])>,
    pub key_id: [u8; 32],
    mpk: [u8; 192],
    limiter: DefaultKeyedRateLimiter<IpAddr>,
    trust_proxy: bool,
}

impl State {
    pub fn new(
        msk: MasterKey,
        rpc: Rpc,
        passphrase: String,
        engines: Vec<(String, [u8; 32])>,
        rate_per_min: u32,
        trust_proxy: bool,
    ) -> Self {
        let mpk = msk.public_key();
        let quota = Quota::per_minute(NonZeroU32::new(rate_per_min.max(1)).expect("en az 1"));
        Self {
            key_id: itarel_crypto::key_id(&mpk),
            mpk,
            msk,
            rpc,
            network_id: network_id(&passphrase),
            passphrase,
            engines,
            limiter: RateLimiter::keyed(quota),
            trust_proxy,
        }
    }
}

const REQUEST_TIMEOUT: std::time::Duration = std::time::Duration::from_secs(20);

pub fn router(state: Arc<State>) -> Router {
    Router::new()
        .route("/health", get(|| async { "ok" }))
        .route("/v1/info", get(info))
        .route("/v1/key", post(key))
        // İstek gövdesi birkaç yüz bayttır; varsayılan 2 MB sınırı gereksiz.
        .layer(DefaultBodyLimit::max(4096))
        // Gövdesini ağır ağır gönderen ya da yanıtı asılı kalan istek bağlantıyı sonsuza
        // dek tutmasın. RPC çağrısının kendi sınırı 10 sn'dir.
        .layer(RequestBodyTimeoutLayer::new(REQUEST_TIMEOUT))
        .layer(TimeoutLayer::with_status_code(
            axum::http::StatusCode::GATEWAY_TIMEOUT,
            REQUEST_TIMEOUT,
        ))
        .layer(CorsLayer::permissive())
        .with_state(state)
}

#[derive(Serialize)]
struct Info {
    version: u32,
    key_id: String,
    mpk: String,
    network_passphrase: String,
    engines: Vec<String>,
}

async fn info(AxState(s): AxState<Arc<State>>) -> Json<Info> {
    Json(Info {
        version: 1,
        key_id: hex::encode(s.key_id),
        mpk: hex::encode(s.mpk),
        network_passphrase: s.passphrase.clone(),
        engines: s.engines.iter().map(|(n, _)| n.clone()).collect(),
    })
}

#[derive(Deserialize)]
struct KeyRequest {
    engine: String,
    policy: String,
    caller: String,
    /// İstemcinin bu açılış için kullandığı oturum açık anahtarı (hex). Verilirse zincirdeki
    /// Grant'in aynı oturuma ait olması beklenir: RPC bir defter gerideyse önceki açılışın
    /// Grant'i görülür; o durumda yanıt "henüz yok"tur ve istemci yeniden dener.
    #[serde(default)]
    session_pk: Option<String>,
}

#[derive(Serialize)]
struct KeyResponse {
    key_id: String,
    c1: String,
    c2: String,
    expires_ledger: u32,
}

struct ApiError(StatusCode, &'static str);

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.0, Json(serde_json::json!({ "error": self.1 }))).into_response()
    }
}

/// Hız sınırı anahtarı. Vekil arkasında yalnızca en sağdaki X-Forwarded-For değeri
/// güvenilirdir (vekilin eklediği); soldakileri istemci uydurabilir. IPv6 adresleri /64
/// önekine indirgenir, yoksa tek istemci sınırsız adres döndürebilir.
fn client_ip(s: &State, headers: &HeaderMap, peer: SocketAddr) -> IpAddr {
    let ip = s
        .trust_proxy
        .then(|| {
            // Başlık birden çok satır olabilir; vekilin eklediği en sondakidir.
            headers
                .get_all("x-forwarded-for")
                .iter()
                .next_back()
                .and_then(|v| v.to_str().ok())
                .and_then(|v| v.rsplit(',').next())
                .and_then(|v| v.trim().parse::<IpAddr>().ok())
        })
        .flatten()
        .unwrap_or(peer.ip());
    match ip {
        // IPv4'ten eşlenmiş adres (::ffff:a.b.c.d) /64'e indirgenirse herkes tek kovaya düşer.
        IpAddr::V6(v6) if v6.to_ipv4_mapped().is_some() => {
            IpAddr::V4(v6.to_ipv4_mapped().expect("denetlendi"))
        }
        IpAddr::V6(v6) => {
            let mut seg = v6.segments();
            seg[4..].fill(0);
            IpAddr::V6(seg.into())
        }
        v4 => v4,
    }
}

/// Hız sınırlayıcının eski kayıtlarını düzenli temizler; yoksa bellek sınırsız büyür.
pub fn spawn_maintenance(state: Arc<State>) {
    tokio::spawn(async move {
        let mut tick = tokio::time::interval(std::time::Duration::from_secs(60));
        loop {
            tick.tick().await;
            state.limiter.retain_recent();
            state.limiter.shrink_to_fit();
        }
    });
}

async fn key(
    AxState(s): AxState<Arc<State>>,
    ConnectInfo(peer): ConnectInfo<SocketAddr>,
    headers: HeaderMap,
    Json(req): Json<KeyRequest>,
) -> Result<Json<KeyResponse>, ApiError> {
    if s.limiter.check_key(&client_ip(&s, &headers, peer)).is_err() {
        return Err(ApiError(StatusCode::TOO_MANY_REQUESTS, "rate_limited"));
    }
    let Some((_, engine)) = s.engines.iter().find(|(n, _)| *n == req.engine) else {
        return Err(ApiError(StatusCode::BAD_REQUEST, "unknown_engine"));
    };
    let policy: [u8; 32] = hex::decode(&req.policy)
        .ok()
        .and_then(|b| b.try_into().ok())
        .ok_or(ApiError(StatusCode::BAD_REQUEST, "bad_policy"))?;
    let caller = chain::parse_address(&req.caller)
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "bad_caller"))?;

    let verdict = s.rpc.verdict(engine, &policy, &caller).await.map_err(|e| {
        tracing::warn!(error = %e, "RPC okuması başarısız");
        ApiError(StatusCode::BAD_GATEWAY, "rpc_unavailable")
    })?;
    let expected: Option<[u8; 48]> = match &req.session_pk {
        Some(h) => Some(
            hex::decode(h)
                .ok()
                .and_then(|b| b.try_into().ok())
                .ok_or(ApiError(StatusCode::BAD_REQUEST, "bad_session_key"))?,
        ),
        None => None,
    };
    let stale = |g: &chain::Grant| expected.is_some_and(|e| e != g.session_pk);
    let grant = match verdict {
        Verdict::Ok(g) if stale(&g) => return Err(ApiError(StatusCode::FORBIDDEN, "no_grant")),
        Verdict::Ok(g) => g,
        Verdict::NoGrant => return Err(ApiError(StatusCode::FORBIDDEN, "no_grant")),
        Verdict::Expired(g) if stale(&g) => {
            return Err(ApiError(StatusCode::FORBIDDEN, "no_grant"))
        }
        Verdict::Expired(_) => return Err(ApiError(StatusCode::FORBIDDEN, "grant_expired")),
        Verdict::UnknownPolicy => return Err(ApiError(StatusCode::NOT_FOUND, "unknown_policy")),
        Verdict::Removed => return Err(ApiError(StatusCode::GONE, "removed")),
    };

    let id = Identity::new(&s.network_id, engine, &policy);
    let (c1, c2) = s
        .msk
        .respond(&id, &grant.session_pk, &mut OsRng)
        .map_err(|_| ApiError(StatusCode::BAD_REQUEST, "bad_session_key"))?;
    tracing::info!(policy = %req.policy, caller = %req.caller, "anahtar payı verildi");
    Ok(Json(KeyResponse {
        key_id: hex::encode(s.key_id),
        c1: hex::encode(c1),
        c2: hex::encode(c2),
        expires_ledger: grant.expires_ledger,
    }))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn state(trust_proxy: bool) -> State {
        let msk = MasterKey::generate(&mut OsRng);
        let rpc = Rpc::new("http://127.0.0.1:1".into());
        State::new(
            msk,
            rpc,
            "Test SDF Network ; September 2015".into(),
            vec![],
            60,
            trust_proxy,
        )
    }

    fn xff(v: &str) -> HeaderMap {
        let mut h = HeaderMap::new();
        h.insert("x-forwarded-for", v.parse().unwrap());
        h
    }

    #[test]
    fn rightmost_forwarded_for_is_used() {
        let peer: SocketAddr = "10.0.0.1:5000".parse().unwrap();
        let s = state(true);
        assert_eq!(
            client_ip(&s, &xff("6.6.6.6, 1.2.3.4"), peer),
            "1.2.3.4".parse::<IpAddr>().unwrap()
        );
        assert_eq!(client_ip(&state(false), &xff("1.2.3.4"), peer), peer.ip());
    }

    #[test]
    fn last_forwarded_for_line_wins_and_mapped_ipv4_is_kept() {
        let s = state(true);
        let peer: SocketAddr = "10.0.0.1:1".parse().unwrap();
        // İstemci kendi satırını gönderir, vekil ayrı bir satır ekler.
        let mut h = HeaderMap::new();
        h.append("x-forwarded-for", "6.6.6.6".parse().unwrap());
        h.append("x-forwarded-for", "1.2.3.4".parse().unwrap());
        assert_eq!(
            client_ip(&s, &h, peer),
            "1.2.3.4".parse::<IpAddr>().unwrap()
        );
        let a: SocketAddr = "[::ffff:1.2.3.4]:1".parse().unwrap();
        let b: SocketAddr = "[::ffff:9.9.9.9]:1".parse().unwrap();
        assert_ne!(
            client_ip(&s, &HeaderMap::new(), a),
            client_ip(&s, &HeaderMap::new(), b)
        );
    }

    #[test]
    fn ipv6_is_grouped_by_64() {
        let a: SocketAddr = "[2001:db8:1:2:aaaa::1]:1".parse().unwrap();
        let b: SocketAddr = "[2001:db8:1:2:bbbb::9]:1".parse().unwrap();
        let s = state(false);
        assert_eq!(
            client_ip(&s, &HeaderMap::new(), a),
            client_ip(&s, &HeaderMap::new(), b)
        );
    }
}
