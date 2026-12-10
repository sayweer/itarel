use crate::chain::{self, Rpc, Verdict};
use axum::extract::{ConnectInfo, State as AxState};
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

pub struct State {
    msk: MasterKey,
    rpc: Rpc,
    network_id: [u8; 32],
    passphrase: String,
    engines: Vec<(String, [u8; 32])>,
    pub key_id: [u8; 32],
    mpk: [u8; 192],
    pop: [u8; 96],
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
            pop: msk.proof_of_possession(),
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

pub fn router(state: Arc<State>) -> Router {
    Router::new()
        .route("/health", get(|| async { "ok" }))
        .route("/v1/info", get(info))
        .route("/v1/key", post(key))
        .layer(CorsLayer::permissive())
        .with_state(state)
}

#[derive(Serialize)]
struct Info {
    version: u32,
    key_id: String,
    mpk: String,
    pop: String,
    network_passphrase: String,
    engines: Vec<String>,
}

async fn info(AxState(s): AxState<Arc<State>>) -> Json<Info> {
    Json(Info {
        version: 1,
        key_id: hex::encode(s.key_id),
        mpk: hex::encode(s.mpk),
        pop: hex::encode(s.pop),
        network_passphrase: s.passphrase.clone(),
        engines: s.engines.iter().map(|(n, _)| n.clone()).collect(),
    })
}

#[derive(Deserialize)]
struct KeyRequest {
    engine: String,
    policy: String,
    caller: String,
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

fn client_ip(s: &State, headers: &HeaderMap, peer: SocketAddr) -> IpAddr {
    if s.trust_proxy {
        if let Some(ip) = headers
            .get("x-forwarded-for")
            .and_then(|v| v.to_str().ok())
            .and_then(|v| v.split(',').next())
            .and_then(|v| v.trim().parse().ok())
        {
            return ip;
        }
    }
    peer.ip()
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
    let caller = chain::parse_address(&req.caller).map_err(|_| ApiError(StatusCode::BAD_REQUEST, "bad_caller"))?;

    let verdict = s.rpc.verdict(engine, &policy, &caller).await.map_err(|e| {
        tracing::warn!(error = %e, "RPC okuması başarısız");
        ApiError(StatusCode::BAD_GATEWAY, "rpc_unavailable")
    })?;
    let grant = match verdict {
        Verdict::Ok(g) => g,
        Verdict::NoGrant => return Err(ApiError(StatusCode::FORBIDDEN, "no_grant")),
        Verdict::Expired => return Err(ApiError(StatusCode::FORBIDDEN, "grant_expired")),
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
