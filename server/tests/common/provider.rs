//! A login provider of the tests' own: OpenID Connect over HTTPS, with an authority made for one test. It
//! says whatever a test asks it to.

use std::collections::HashMap;
use std::net::SocketAddr;
use std::sync::{Arc, Mutex};
use std::time::{SystemTime, UNIX_EPOCH};

use axum::body::Bytes;
use axum::extract::State;
use axum::http::StatusCode;
use axum::routing::{get, post};
use axum::serve::Listener;
use axum::{Json, Router};
use base64::Engine;
use base64::prelude::BASE64_URL_SAFE_NO_PAD;
use jsonwebtoken::jwk::Jwk;
use jsonwebtoken::{Algorithm, EncodingKey, Header};
use rcgen::{BasicConstraints, CertificateParams, DnType, IsCa, Issuer, KeyPair, KeyUsagePurpose};
use serde_json::{Value, json};
use tempfile::TempDir;
use tokio::net::{TcpListener, TcpStream};
use tokio_rustls::TlsAcceptor;
use tokio_rustls::rustls::ServerConfig;
use tokio_rustls::rustls::crypto::aws_lc_rs;
use tokio_rustls::rustls::pki_types::PrivateKeyDer;
use tokio_rustls::server::TlsStream;
use uuid::Uuid;

pub const CLIENT: &str = "melodie";
const KEY: &str = "invented-key";

pub struct Provider {
    pub issuer: String,
    /// The folder that holds the certificate of its authority.
    pub authorities: TempDir,
    key: EncodingKey,
    key_name: &'static str,
    /// A key it does not publish.
    stranger: EncodingKey,
    shared: Arc<Shared>,
}

struct Shared {
    issuer: String,
    keys: Mutex<Value>,
    /// What each code gives, once.
    grants: Mutex<HashMap<String, Grant>>,
}

struct Grant {
    challenge: String,
    id_token: String,
}

/// Given beside each id token: the server has no use for them.
pub const ACCESS: &str = "invented-access-token-beside";
pub const REFRESH: &str = "invented-refresh-token-beside";

impl Provider {
    pub async fn start() -> Provider {
        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let issuer = format!("https://{}/auth/v1/", listener.local_addr().unwrap());

        let authority_key = KeyPair::generate().unwrap();
        let mut authority = CertificateParams::new(Vec::new()).unwrap();
        authority.is_ca = IsCa::Ca(BasicConstraints::Unconstrained);
        authority.key_usages = vec![KeyUsagePurpose::KeyCertSign];
        authority
            .distinguished_name
            .push(DnType::CommonName, "An invented authority");
        let authorities = tempfile::tempdir().unwrap();
        std::fs::write(
            authorities.path().join("invented.crt"),
            authority.self_signed(&authority_key).unwrap().pem(),
        )
        .unwrap();

        let tls_key = KeyPair::generate().unwrap();
        let certificate = CertificateParams::new(vec!["127.0.0.1".to_owned()])
            .unwrap()
            .signed_by(&tls_key, &Issuer::from_params(&authority, &authority_key))
            .unwrap();
        let tls = ServerConfig::builder_with_provider(Arc::new(aws_lc_rs::default_provider()))
            .with_safe_default_protocol_versions()
            .unwrap()
            .with_no_client_auth()
            .with_single_cert(
                vec![certificate.der().clone()],
                PrivateKeyDer::try_from(tls_key.serialize_der()).unwrap(),
            )
            .unwrap();

        let key = signing_key();
        let shared = Arc::new(Shared {
            issuer: issuer.clone(),
            keys: Mutex::new(published(&key, KEY)),
            grants: Mutex::default(),
        });
        let routes = Router::new()
            .route("/auth/v1/.well-known/openid-configuration", get(document))
            .route("/auth/v1/keys", get(keys))
            .route("/auth/v1/token", post(token))
            .with_state(shared.clone());
        let listener = Tls {
            listener,
            acceptor: TlsAcceptor::from(Arc::new(tls)),
        };
        tokio::spawn(async move { axum::serve(listener, routes).await });
        Provider {
            issuer,
            authorities,
            key,
            key_name: KEY,
            stranger: signing_key(),
            shared,
        }
    }

    /// What a token says of this person when everything is right.
    pub fn person(&self, subject: &str, email: &str) -> Value {
        json!({
            "iss": self.issuer, "aud": CLIENT, "azp": CLIENT, "sub": subject,
            "email": email, "email_verified": true, "iat": now(), "exp": now() + 300,
            "jti": Uuid::now_v7(),
        })
    }

    /// A token as this provider signs it. `typ`: `JWT` for an id token, `at+jwt` for an access token.
    pub fn sign(&self, typ: &str, claims: &Value) -> String {
        sign(&self.key, self.key_name, typ, claims)
    }

    /// Signs with another key from now on, which it does not publish yet.
    pub fn change_key(&mut self) {
        self.key = signing_key();
        self.key_name = "invented-new-key";
    }

    pub fn publish_its_key(&self) {
        *self.shared.keys.lock().unwrap() = published(&self.key, self.key_name);
    }

    /// The same, under the name of its key and with another one.
    pub fn sign_as_a_stranger(&self, typ: &str, claims: &Value) -> String {
        sign(&self.stranger, KEY, typ, claims)
    }

    /// The code the browser comes back with: it gives this id token, once, to who began with `challenge`.
    pub fn grant(&self, challenge: &str, id_token: &str) -> String {
        let mut grants = self.shared.grants.lock().unwrap();
        let code = format!("invented-code-{}-{}", grants.len(), now());
        let grant = Grant {
            challenge: challenge.to_owned(),
            id_token: id_token.to_owned(),
        };
        grants.insert(code.clone(), grant);
        code
    }
}

/// A token that says it needs no signature.
pub fn unsigned(typ: &str, claims: &Value) -> String {
    let encode = |part: Value| BASE64_URL_SAFE_NO_PAD.encode(part.to_string());
    let header = json!({"alg": "none", "typ": typ, "kid": KEY});
    format!("{}.{}.", encode(header), encode(claims.clone()))
}

pub fn now() -> u64 {
    let since = SystemTime::now().duration_since(UNIX_EPOCH);
    since.unwrap().as_secs()
}

fn signing_key() -> EncodingKey {
    let pair = KeyPair::generate_for(&rcgen::PKCS_ECDSA_P256_SHA256).unwrap();
    EncodingKey::from_ec_der(&pair.serialize_der())
}

fn published(key: &EncodingKey, name: &str) -> Value {
    let mut key = Jwk::from_encoding_key(key, Algorithm::ES256).unwrap();
    key.common.key_id = Some(name.to_owned());
    json!({ "keys": [key] })
}

fn sign(key: &EncodingKey, name: &str, typ: &str, claims: &Value) -> String {
    let mut header = Header::new(Algorithm::ES256);
    header.typ = Some(typ.to_owned());
    header.kid = Some(name.to_owned());
    jsonwebtoken::encode(&header, claims, key).unwrap()
}

async fn document(State(shared): State<Arc<Shared>>) -> Json<Value> {
    let issuer = &shared.issuer;
    Json(json!({
        "issuer": issuer,
        "authorization_endpoint": format!("{issuer}authorize"),
        "token_endpoint": format!("{issuer}token"),
        "jwks_uri": format!("{issuer}keys"),
    }))
}

async fn keys(State(shared): State<Arc<Shared>>) -> Json<Value> {
    Json(shared.keys.lock().unwrap().clone())
}

/// The exchange, as RFC 6749 and RFC 7636 want it.
async fn token(
    State(shared): State<Arc<Shared>>,
    body: Bytes,
) -> Result<Json<Value>, (StatusCode, Json<Value>)> {
    let sent: HashMap<String, String> = url::form_urlencoded::parse(&body).into_owned().collect();
    let sent = |name: &str| sent.get(name).cloned().unwrap_or_default();
    let refused = (
        StatusCode::BAD_REQUEST,
        Json(json!({"error": "invalid_grant"})),
    );
    let Some(grant) = shared.grants.lock().unwrap().remove(&sent("code")) else {
        return Err(refused);
    };
    let verifier = sent("code_verifier");
    let challenge = ::aws_lc_rs::digest::digest(&::aws_lc_rs::digest::SHA256, verifier.as_bytes());
    if sent("grant_type") != "authorization_code"
        || sent("client_id") != CLIENT
        || !sent("redirect_uri").ends_with("/v1/sign-in/return")
        || BASE64_URL_SAFE_NO_PAD.encode(challenge) != grant.challenge
    {
        return Err(refused);
    }
    Ok(Json(json!({
        "token_type": "Bearer", "expires_in": 300,
        "access_token": ACCESS, "refresh_token": REFRESH, "id_token": grant.id_token,
    })))
}

struct Tls {
    listener: TcpListener,
    acceptor: TlsAcceptor,
}

impl Listener for Tls {
    type Io = TlsStream<TcpStream>;
    type Addr = SocketAddr;

    async fn accept(&mut self) -> (Self::Io, SocketAddr) {
        loop {
            let (stream, address) = self.listener.accept().await.unwrap();
            // Who does not trust the certificate goes away here.
            if let Ok(stream) = self.acceptor.accept(stream).await {
                return (stream, address);
            }
        }
    }

    fn local_addr(&self) -> std::io::Result<SocketAddr> {
        self.listener.local_addr()
    }
}
