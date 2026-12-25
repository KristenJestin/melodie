//! The login provider, asked over HTTPS: where it signs people in, its keys, the exchange of a code. And
//! what its tokens say, once they are checked.

use std::sync::{Arc, RwLock};
use std::time::{Duration, Instant};

use jsonwebtoken::errors::ErrorKind;
use jsonwebtoken::jwk::{Jwk, JwkSet};
use jsonwebtoken::{AlgorithmFamily, DecodingKey, Header, Validation, decode, decode_header};
use reqwest::redirect::Policy;
use reqwest::{Certificate, Client};
use serde::Deserialize;
use serde::de::DeserializeOwned;
use serde_json::Value;
use tokio::sync::{Mutex, OwnedMutexGuard};
use tracing::Instrument;
use url::Url;

use super::{Error, Refusal};
use crate::config::Login;

/// How long what the provider published is used without asking again: a key it withdrew is refused after
/// that.
const FRESH: Duration = Duration::from_secs(60 * 60);
/// Between two questions, whatever comes: a token can name any key it likes.
const PAUSE: Duration = Duration::from_secs(5);
/// The same when what is known would do and is only old: whoever asks waits for the answer.
const OLD_PAUSE: Duration = Duration::from_secs(60);
/// For the whole of an answer.
const PATIENCE: Duration = Duration::from_secs(5);

pub struct Provider {
    pub login: Login,
    known: RwLock<Option<Arc<Known>>>,
    /// Held while the provider is asked: when it was so last.
    asked: Arc<Mutex<Option<Instant>>>,
}

/// Without what the configuration holds.
impl std::fmt::Debug for Provider {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("Provider")
    }
}

/// What the provider publishes.
pub struct Known {
    pub authorization: Url,
    token: String,
    keys: JwkSet,
    client: Client,
    since: Instant,
}

/// Its page `/.well-known/openid-configuration`.
#[derive(Deserialize)]
struct Document {
    issuer: String,
    authorization_endpoint: Url,
    token_endpoint: String,
    jwks_uri: String,
}

/// Who a token speaks of.
pub struct Person {
    pub subject: String,
    /// In lower case, and only if the provider says it is verified.
    pub verified_email: Option<String>,
    pub email: Option<String>,
}

#[derive(Deserialize)]
struct Claims {
    sub: String,
    exp: f64,
    azp: Option<String>,
    nonce: Option<String>,
    typ: Option<String>,
    email: Option<String>,
    /// `true` and nothing that looks like it.
    #[serde(default)]
    email_verified: Value,
    /// The token is bound to a key its bearer has to prove, which nobody asks for here.
    cnf: Option<Value>,
}

impl Provider {
    pub fn new(login: Login) -> Provider {
        Provider {
            login,
            known: RwLock::default(),
            asked: Arc::default(),
        }
    }

    /// What the provider publishes, with the key named if there is one: asked again when it is old or does not
    /// hold it. When the provider does not answer, what was known still serves, and one request a minute
    /// waits for it. Without the key named, the provider was asked since this call: else nobody can say that
    /// the key is a wrong one, and the provider counts as unreachable.
    pub(super) async fn known(self: &Arc<Self>, key: Option<&str>) -> Result<Arc<Known>, Error> {
        let read = || self.known.read().expect("nothing panics with it").clone();
        let holds = |known: &Known| key.is_none_or(|key| known.keys.find(key).is_some());
        let enough = |known: &Known| known.since.elapsed() < FRESH && holds(known);
        let called = Instant::now();
        let asked = self.asked.clone();
        let (asked, pause) = match read().filter(|known| holds(known)) {
            Some(known) if enough(&known) => return Ok(known),
            Some(known) => match asked.try_lock_owned() {
                Ok(asked) => (asked, OLD_PAUSE),
                // Somebody asks already.
                Err(_) => return Ok(known),
            },
            None => (asked.lock_owned().await, PAUSE),
        };
        // Another request may have asked meanwhile.
        if !read().is_some_and(|known| enough(&known))
            && asked.is_none_or(|asked| asked.elapsed() > pause)
        {
            // On its own: who asks may go away before the answer, which serves the others.
            let renewed = self.clone().renew(asked).in_current_span();
            let _ = tokio::spawn(renewed).await;
        }
        read()
            .filter(|known| holds(known) || known.since >= called)
            .ok_or(Error::Unreachable)
    }

    async fn renew(self: Arc<Self>, mut asked: OwnedMutexGuard<Option<Instant>>) {
        let answer = tokio::time::timeout(PATIENCE, self.ask()).await;
        let answer = answer.unwrap_or_else(|_| Err("it is too slow to answer".to_owned()));
        *asked = Some(Instant::now());
        match answer {
            Ok(known) => {
                *self.known.write().expect("nothing panics with it") = Some(Arc::new(known));
            }
            Err(cause) => tracing::warn!(cause, "the login provider cannot be asked"),
        }
    }

    async fn ask(&self) -> Result<Known, String> {
        let client = Client::builder()
            .https_only(true)
            .redirect(Policy::none())
            .timeout(PATIENCE)
            .tls_certs_merge(self.authorities()?)
            .build()
            .map_err(described)?;
        let issuer = &self.login.issuer;
        let page = format!(
            "{}/.well-known/openid-configuration",
            issuer.trim_end_matches('/')
        );
        let document: Document = read(&client, &page).await?;
        // To the letter (OpenID Connect Discovery, 4.3).
        if document.issuer != *issuer {
            return Err(
                "it does not name itself as MELODIE_LOGIN_ISSUER does, perhaps for a final /"
                    .to_owned(),
            );
        }
        if document.authorization_endpoint.scheme() != "https" {
            return Err("its login page is not over HTTPS".to_owned());
        }
        Ok(Known {
            authorization: document.authorization_endpoint,
            token: document.token_endpoint,
            keys: read(&client, &document.jwks_uri).await?,
            client,
            since: Instant::now(),
        })
    }

    /// Read each time, so that one added while the server runs is taken.
    fn authorities(&self) -> Result<Vec<Certificate>, String> {
        let Some(folder) = &self.login.authorities else {
            return Ok(Vec::new());
        };
        let unreadable = |_| "the folder of MELODIE_LOGIN_AUTHORITIES cannot be read".to_owned();
        let mut authorities = Vec::new();
        for file in std::fs::read_dir(folder).map_err(unreadable)? {
            let path = file.map_err(unreadable)?.path();
            if !path
                .extension()
                .is_some_and(|kind| kind == "crt" || kind == "pem")
            {
                continue;
            }
            let read = std::fs::read(&path).ok();
            let certificates = read.and_then(|pem| Certificate::from_pem_bundle(&pem).ok());
            authorities.extend(certificates.ok_or(
                "a file of MELODIE_LOGIN_AUTHORITIES cannot be read, or is not a certificate",
            )?);
        }
        Ok(authorities)
    }

    /// Gives the code back to the provider and reads who came. The other tokens it answers are dropped: the
    /// server asks it nothing in the name of a person.
    pub(super) async fn exchange(
        self: &Arc<Self>,
        code: &str,
        verifier: &str,
        nonce: &str,
    ) -> Result<Person, Error> {
        #[derive(Deserialize)]
        struct Tokens {
            id_token: String,
        }
        let known = self.known(None).await?;
        let sent = known
            .client
            .post(&known.token)
            .form(&[
                ("grant_type", "authorization_code"),
                ("code", code),
                ("redirect_uri", self.return_address().as_str()),
                ("client_id", self.login.client.as_str()),
                ("code_verifier", verifier),
            ])
            .send()
            .await;
        let unreachable = |error: reqwest::Error| {
            tracing::warn!(cause = described(error), "the exchange of a code failed");
            Error::Unreachable
        };
        let answer = sent.map_err(unreachable)?;
        if answer.status().is_client_error() {
            return Err(Error::Refused(Refusal::Code));
        }
        let answer = answer.error_for_status().map_err(unreachable)?;
        let tokens: Tokens = answer.json().await.map_err(unreachable)?;
        let (_, claims) = self.check(&tokens.id_token).await?;
        if claims.nonce.as_deref() != Some(nonce) {
            return Err(Error::Refused(Refusal::Nonce));
        }
        Ok(claims.into())
    }

    /// Where the provider sends the browser back.
    pub fn return_address(&self) -> String {
        format!("{}/v1/sign-in/return", self.login.origin)
    }

    /// Who an application speaks for. An id token says who somebody is and opens nothing: an access token
    /// says what it is in its header (RFC 9068) or, for the providers before it, in its claims. Also when it
    /// expires, in seconds since 1970.
    pub(super) async fn bearer(self: &Arc<Self>, token: &str) -> Result<(Person, f64), Error> {
        let (header, claims) = self.check(token).await?;
        let named = header.typ.as_deref().unwrap_or_default();
        let access = matches!(
            named.to_ascii_lowercase().as_str(),
            "at+jwt" | "application/at+jwt"
        ) || claims.typ.as_deref() == Some("Bearer");
        if !access || claims.cnf.is_some() {
            return Err(Error::Refused(Refusal::Token));
        }
        let expires_at = claims.exp;
        Ok((claims.into(), expires_at))
    }

    /// Signature, issuer, audience and dates. The key says which signatures are taken, never the token.
    async fn check(self: &Arc<Self>, token: &str) -> Result<(Header, Claims), Error> {
        let header = decode_header(token).map_err(refused)?;
        let known = self.known(header.kid.as_deref()).await?;
        let key = match &header.kid {
            Some(id) => known.keys.find(id),
            None => match known.keys.keys.as_slice() {
                [only] => Some(only),
                _ => None,
            },
        };
        let key = key
            .and_then(public)
            .ok_or(Error::Refused(Refusal::Signature))?;
        let mut validation = Validation::new_for_family(key.family());
        validation.validate_nbf = true;
        validation.set_issuer(&[&self.login.issuer]);
        validation.set_audience(&[&self.login.client]);
        validation.set_required_spec_claims(&["exp", "iss", "aud", "sub"]);
        let token = decode::<Claims>(token, &key, &validation).map_err(refused)?;
        // Made for another client, even if it names this one too.
        let azp = token.claims.azp.as_deref();
        if azp.is_some_and(|azp| azp != self.login.client) {
            return Err(Error::Refused(Refusal::Audience));
        }
        if token.claims.sub.is_empty() {
            return Err(Error::Refused(Refusal::Token));
        }
        Ok((token.header, token.claims))
    }
}

/// A key that anybody may know. A provider that published a secret one would let anybody sign.
fn public(key: &Jwk) -> Option<DecodingKey> {
    let key = DecodingKey::from_jwk(key).ok()?;
    (key.family() != AlgorithmFamily::Hmac).then_some(key)
}

fn refused(error: jsonwebtoken::errors::Error) -> Error {
    Error::Refused(match error.kind() {
        ErrorKind::InvalidSignature | ErrorKind::InvalidAlgorithm => Refusal::Signature,
        ErrorKind::InvalidIssuer => Refusal::Issuer,
        ErrorKind::InvalidAudience => Refusal::Audience,
        ErrorKind::ExpiredSignature => Refusal::Expired,
        _ => Refusal::Token,
    })
}

impl From<Claims> for Person {
    fn from(claims: Claims) -> Person {
        // ASCII alone, as the configuration.
        let email = claims.email.map(|email| email.to_ascii_lowercase());
        Person {
            subject: claims.sub,
            verified_email: email
                .clone()
                .filter(|_| claims.email_verified == Value::Bool(true)),
            email,
        }
    }
}

async fn read<T: DeserializeOwned>(client: &Client, address: &str) -> Result<T, String> {
    let answer = client.get(address).send().await.map_err(described)?;
    let answer = answer.error_for_status().map_err(described)?;
    answer.json().await.map_err(described)
}

/// The whole chain, where the reason is, without the address asked.
fn described(error: reqwest::Error) -> String {
    let error = error.without_url();
    let mut said = error.to_string();
    let mut cause = std::error::Error::source(&error);
    while let Some(error) = cause {
        said = format!("{said}: {error}");
        cause = error.source();
    }
    said
}

/// Here and not in `tests/`: keys more than an hour old cannot be had from outside.
#[cfg(test)]
mod tests {
    use std::net::TcpListener;

    use serde_json::json;

    use super::*;

    const SHORT: Duration = Duration::from_secs(1);

    /// A provider that never answers: the system accepts the connections, and nobody reads them. One key of it
    /// has been known for two hours.
    fn hanging() -> (TcpListener, Arc<Provider>) {
        let silent = TcpListener::bind("127.0.0.1:0").unwrap();
        let issuer = format!("https://{}/", silent.local_addr().unwrap());
        let provider = Provider::new(Login {
            origin: "https://music.example.test".to_owned(),
            issuer: issuer.clone(),
            client: "melodie".to_owned(),
            authorities: None,
            accounts: Vec::new(),
        });
        let key = json!({"kty": "oct", "kid": "invented-key", "k": "aW52ZW50ZWQ"});
        *provider.known.write().unwrap() = Some(Arc::new(Known {
            authorization: issuer.parse().unwrap(),
            token: issuer,
            keys: serde_json::from_value(json!({ "keys": [key] })).unwrap(),
            client: Client::new(),
            since: Instant::now() - 2 * FRESH,
        }));
        (silent, Arc::new(provider))
    }

    /// How long a request with a token of the known key waits.
    async fn wait(provider: &Arc<Provider>) -> Duration {
        let begun = Instant::now();
        assert!(provider.known(Some("invented-key")).await.is_ok());
        begun.elapsed()
    }

    #[tokio::test]
    async fn a_provider_that_hangs_does_not_hold_who_has_a_known_key() {
        let (_silent, provider) = hanging();
        let (asks, other) = tokio::join!(wait(&provider), async {
            tokio::time::sleep(Duration::from_millis(200)).await;
            wait(&provider).await
        });
        assert!(asks < PATIENCE + SHORT, "who asks waited {asks:?}");
        assert!(other < SHORT, "another one waited {other:?}");
        // Nor does it start again as soon as a wrong key may be asked about.
        tokio::time::sleep(PAUSE + SHORT).await;
        let later = wait(&provider).await;
        assert!(later < SHORT, "a later one waited {later:?}");
    }

    #[tokio::test]
    async fn a_request_given_up_does_not_leave_its_wait_to_the_next_one() {
        let (_silent, provider) = hanging();
        let given_up = tokio::time::timeout(SHORT, wait(&provider)).await;
        assert!(given_up.is_err(), "it did not wait");
        let next = wait(&provider).await;
        assert!(next < SHORT, "the next one waited {next:?}");
        // The question went to its end without anybody, and counts.
        tokio::time::sleep(PATIENCE + SHORT).await;
        let later = wait(&provider).await;
        assert!(later < SHORT, "a later one waited {later:?}");
    }
}
