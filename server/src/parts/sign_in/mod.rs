//! The sign-in, the accounts and their devices. The login provider does the login; here, its tokens are checked
//! and tell the account, once per device. An application then sends the key it was given; for the web pages the
//! server does the exchange, and the browser only holds the cookie of a session.

mod accounts;
mod devices;
mod provider;
mod sessions;

use std::pin::Pin;
use std::time::Duration;

use axum::Json;
use axum::extract::{Query, State};
use axum::http::request::Parts;
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{AppendHeaders, IntoResponse, Response};
use base64::Engine;
use base64::prelude::BASE64_URL_SAFE_NO_PAD;
use serde::{Deserialize, Serialize};
use tower_sessions::Session;
use utoipa::{IntoParams, ToSchema};
use utoipa_axum::router::OpenApiRouter;
use utoipa_axum::routes;
use uuid::Uuid;

use super::jobs::Kind;
use super::{App, Part};
use crate::access::{Account, Role, SignIn};
use crate::database::migration;
use crate::problem::Problem;

use devices::Held;

pub use accounts::Forget;
pub use provider::Provider;
pub use sessions::sessions;

/// What the browser holds between its departure to the provider and its return: the `state`. `Lax` and not
/// `Strict`: it comes back from another site, where a browser keeps a strict cookie to itself.
const BEGUN: &str = "__Host-melodie-sign-in";

pub fn part() -> Part {
    Part {
        routes: OpenApiRouter::new()
            .routes(routes!(begin))
            .routes(routes!(finish))
            .routes(routes!(sign_out))
            .routes(routes!(account))
            .routes(routes!(devices::list, devices::register))
            .routes(routes!(devices::rename, devices::revoke)),
        migrations: vec![
            migration(
                20261225100000,
                "accounts",
                include_str!("migrations/20261225100000_accounts.sql"),
            ),
            migration(
                20261225140000,
                "devices",
                include_str!("migrations/20261225140000_devices.sql"),
            ),
        ],
        // Anybody can begin a sign-in: what nobody came back from does not pile up for a day.
        jobs: vec![Kind::every(
            Duration::from_secs(60 * 60),
            &Forget::default(),
        )],
    }
}

/// Why somebody does not get in. The names are kept in the database.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Refusal {
    /// The return is not the one of a sign-in this browser began, or it was played already.
    State,
    Nonce,
    /// The provider sent the browser back with an error.
    Provider,
    /// The provider does not take the code.
    Code,
    Signature,
    Issuer,
    Audience,
    Expired,
    /// The token cannot be read, or is not of the right kind.
    Token,
    AddressNotVerified,
    UnknownAccount,
    AddressAlreadyLinked,
    /// The token registered a device already.
    TokenUsed,
    /// No device has this key.
    Key,
    Revoked,
    /// The device did not come for 90 days.
    Unused,
}

impl Refusal {
    fn name(self) -> &'static str {
        match self {
            Refusal::State => "state",
            Refusal::Nonce => "nonce",
            Refusal::Provider => "provider",
            Refusal::Code => "code",
            Refusal::Signature => "signature",
            Refusal::Issuer => "issuer",
            Refusal::Audience => "audience",
            Refusal::Expired => "expired",
            Refusal::Token => "token",
            Refusal::AddressNotVerified => "address_not_verified",
            Refusal::UnknownAccount => "unknown_account",
            Refusal::AddressAlreadyLinked => "address_already_linked",
            Refusal::TokenUsed => "token_used",
            Refusal::Key => "device_key",
            Refusal::Revoked => "device_revoked",
            Refusal::Unused => "device_unused",
        }
    }

    /// For who signs in: doing it again can help, or this person has no account here.
    fn problem(self) -> Problem {
        match self {
            Refusal::AddressNotVerified
            | Refusal::UnknownAccount
            | Refusal::AddressAlreadyLinked => Problem::NOT_ALLOWED,
            _ => Problem::UNAUTHORIZED,
        }
    }
}

#[derive(Debug)]
enum Error {
    Refused(Refusal),
    /// The provider does not answer, or not as it should. The cause is already in the log.
    Unreachable,
    Database(sqlx::Error),
}

impl From<sqlx::Error> for Error {
    fn from(error: sqlx::Error) -> Error {
        Error::Database(error)
    }
}

fn unavailable(error: impl std::fmt::Display) -> Problem {
    tracing::warn!(%error, "the accounts cannot be read or changed");
    Problem::UNAVAILABLE
}

/// Says it in the log and keeps it. `email`: whom it is about, when the provider said it.
async fn refuse(app: &App, refusal: Refusal, email: Option<&str>) -> Result<Refusal, Problem> {
    tracing::warn!(reason = refusal.name(), "a sign-in was refused");
    accounts::keep_refusal(&app.database, refusal, email)
        .await
        .map_err(unavailable)?;
    Ok(refusal)
}

fn digest(bytes: &[u8]) -> Vec<u8> {
    let digest = aws_lc_rs::digest::digest(&aws_lc_rs::digest::SHA256, bytes);
    digest.as_ref().to_vec()
}

/// 256 bits nobody can guess, in characters an address and a cookie take.
fn random() -> String {
    let mut bytes = [0; 32];
    aws_lc_rs::rand::fill(&mut bytes).expect("the system gives random bytes");
    BASE64_URL_SAFE_NO_PAD.encode(bytes)
}

/// The sign-in of the built server.
pub struct Accounts;

impl SignIn for Accounts {
    fn account<'a>(
        &'a self,
        app: &'a App,
        request: &'a Parts,
    ) -> Pin<Box<dyn Future<Output = Result<Option<Account>, Problem>> + Send + 'a>> {
        Box::pin(async move {
            let Some(provider) = &app.login else {
                return Ok(None);
            };
            if !request.headers.contains_key(header::AUTHORIZATION) {
                return from_session(app, provider, request).await;
            }
            match bearer(&request.headers) {
                Some(key) => from_device(app, provider, Held::Key(key)).await,
                None => Ok(None),
            }
        })
    }
}

/// What a request sends in `Authorization: Bearer`.
fn bearer(headers: &HeaderMap) -> Option<&str> {
    let said = headers.get(header::AUTHORIZATION)?.to_str().ok()?;
    let (scheme, said) = said.split_once(' ')?;
    scheme.eq_ignore_ascii_case("bearer").then(|| said.trim())
}

async fn from_device(
    app: &App,
    provider: &Provider,
    held: Held<'_>,
) -> Result<Option<Account>, Problem> {
    match devices::enter(&app.database, &provider.login, held).await {
        Ok(account) => Ok(Some(account)),
        Err((Error::Refused(refusal), email)) => {
            refuse(app, refusal, email.as_deref()).await?;
            Ok(None)
        }
        Err((Error::Unreachable, _)) => Err(Problem::UNAVAILABLE),
        Err((Error::Database(error), _)) => Err(unavailable(error)),
    }
}

/// The browser sends its cookie by itself, whoever makes it ask: a request that changes something also has
/// to come from a page of this server.
async fn from_session(
    app: &App,
    provider: &Provider,
    request: &Parts,
) -> Result<Option<Account>, Problem> {
    let Some(session) = request.extensions.get::<Session>() else {
        return Ok(None);
    };
    let id: Option<Uuid> = session.get(sessions::DEVICE).await.map_err(unavailable)?;
    let Some(id) = id else {
        return Ok(None);
    };
    let account = from_device(app, provider, Held::Session(id)).await?;
    let ours = request
        .headers
        .get(header::ORIGIN)
        .is_some_and(|origin| origin.as_bytes() == provider.login.origin.as_bytes());
    if account.is_some() && !request.method.is_safe() && !ours {
        tracing::warn!("a change asked from another origin was refused");
        return Err(Problem::NOT_ALLOWED);
    }
    Ok(account)
}

/// Sends the browser to the login page of the provider.
#[utoipa::path(
    get,
    path = "/v1/sign-in",
    security(()),
    responses(
        (status = 303, description = "To the login provider"),
        (status = 404, description = "No login provider is configured", body = Problem, content_type = "application/problem+json"),
        (status = 503, description = "The login provider does not answer", body = Problem, content_type = "application/problem+json"),
    )
)]
async fn begin(State(app): State<App>, session: Session) -> Result<Response, Problem> {
    let provider = app.login.as_ref().ok_or(Problem::NOT_FOUND)?;
    let known = provider.known(None).await.map_err(|error| match error {
        Error::Database(error) => unavailable(error),
        _ => Problem::UNAVAILABLE,
    })?;
    // Noted now: the browser does not send its strict cookie when it comes back from another site.
    let replaces: Option<Uuid> = session.get(sessions::DEVICE).await.map_err(unavailable)?;
    let (state, nonce, verifier) = (random(), random(), random());
    sqlx::query(
        "insert into sign_ins_begun (state, nonce, verifier, replaces) values ($1, $2, $3, $4)",
    )
    .bind(digest(state.as_bytes()))
    .bind(&nonce)
    .bind(&verifier)
    .bind(replaces)
    .execute(&app.database)
    .await
    .map_err(unavailable)?;
    let mut page = known.authorization.clone();
    page.query_pairs_mut()
        .append_pair("response_type", "code")
        .append_pair("client_id", &provider.login.client)
        .append_pair("redirect_uri", &provider.return_address())
        .append_pair("scope", "openid email")
        .append_pair("state", &state)
        .append_pair("nonce", &nonce)
        .append_pair(
            "code_challenge",
            &BASE64_URL_SAFE_NO_PAD.encode(digest(verifier.as_bytes())),
        )
        .append_pair("code_challenge_method", "S256");
    let cookie = format!("{BEGUN}={state}; Path=/; Max-Age=600; HttpOnly; Secure; SameSite=Lax");
    let headers = [
        (header::LOCATION, page.to_string()),
        (header::SET_COOKIE, cookie),
    ];
    Ok((StatusCode::SEE_OTHER, headers).into_response())
}

/// What the provider sends the browser back with.
#[derive(Deserialize, IntoParams)]
#[into_params(parameter_in = Query)]
struct Return {
    state: Option<String>,
    code: Option<String>,
    error: Option<String>,
}

/// The return from the login page: checks who came and gives the browser its session.
#[utoipa::path(
    get,
    path = "/v1/sign-in/return",
    security(()),
    params(Return),
    responses(
        (status = 303, description = "Signed in: to the page of the server, with a session cookie"),
        (status = 401, description = "This return is not good: sign in again", body = Problem, content_type = "application/problem+json"),
        (status = 403, description = "This person has no account here", body = Problem, content_type = "application/problem+json"),
        (status = 503, description = "The login provider does not answer", body = Problem, content_type = "application/problem+json"),
    )
)]
async fn finish(
    State(app): State<App>,
    session: Session,
    headers: HeaderMap,
    Query(back): Query<Return>,
) -> Result<Response, Problem> {
    let provider = app.login.as_ref().ok_or(Problem::NOT_FOUND)?;
    let mut email = None;
    let entered = async {
        let (nonce, verifier, replaces) = begun(&app, &headers, back.state.as_deref()).await?;
        if back.error.is_some() {
            return Err(Error::Refused(Refusal::Provider));
        }
        let code = back.code.as_deref();
        let code = code.ok_or(Error::Refused(Refusal::Provider))?;
        let person = provider.exchange(code, &verifier, &nonce).await?;
        email.clone_from(&person.email);
        let account = accounts::enter(&app.database, &provider.login, &person).await?;
        Ok((account, replaces))
    };
    let (account, replaces) = match entered.await {
        Ok(entered) => entered,
        Err(Error::Refused(refusal)) => {
            return Err(refuse(&app, refusal, email.as_deref()).await?.problem());
        }
        Err(Error::Unreachable) => return Err(Problem::UNAVAILABLE),
        Err(Error::Database(error)) => return Err(unavailable(error)),
    };
    // A new id, and the old session ends: who knew it before the sign-in knows nothing of this one.
    session.cycle_id().await.map_err(unavailable)?;
    session
        .insert(sessions::ACCOUNT, account)
        .await
        .map_err(unavailable)?;
    session
        .insert(sessions::BROWSER, devices::browser(&headers))
        .await
        .map_err(unavailable)?;
    session
        .insert(sessions::REPLACES, replaces)
        .await
        .map_err(unavailable)?;
    accounts::keep_sign_in(&app.database, account)
        .await
        .map_err(unavailable)?;
    tracing::info!("signed in");
    let headers = [
        (header::LOCATION, "/".to_owned()),
        (header::SET_COOKIE, taken_back(BEGUN)),
    ];
    Ok((StatusCode::SEE_OTHER, headers).into_response())
}

/// The nonce and the verifier of the sign-in this browser began, which it can come back from only once, and
/// the device it was then.
async fn begun(
    app: &App,
    headers: &HeaderMap,
    state: Option<&str>,
) -> Result<(String, String, Option<Uuid>), Error> {
    let held = headers
        .get_all(header::COOKIE)
        .iter()
        .filter_map(|cookies| cookies.to_str().ok())
        .flat_map(|cookies| cookies.split(';'))
        .filter_map(|cookie| cookie.trim().split_once('='))
        .find_map(|(name, value)| (name == BEGUN).then_some(value));
    let refused = Error::Refused(Refusal::State);
    let Some(state) = state.filter(|state| held == Some(state)) else {
        return Err(refused);
    };
    sqlx::query_as(
        "delete from sign_ins_begun where state = $1 and at > now() - interval '10 minutes'
         returning nonce, verifier, replaces",
    )
    .bind(digest(state.as_bytes()))
    .fetch_optional(&app.database)
    .await?
    .ok_or(refused)
}

/// A browser takes back a `__Host-` cookie only with the attributes it came with.
fn taken_back(cookie: &str) -> String {
    format!("{cookie}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict")
}

#[derive(Serialize, ToSchema)]
struct SignedIn {
    /// The address of the account in the server's configuration: its name here.
    email: String,
    role: Role,
}

/// Who is signed in.
#[utoipa::path(
    get,
    path = "/v1/account",
    security(("account" = [])),
    responses((status = 200, description = "The account of this request", body = SignedIn))
)]
async fn account(State(app): State<App>, account: Account) -> Result<Json<SignedIn>, Problem> {
    let email = sqlx::query_scalar("select email from accounts where id = $1")
        .bind(account.id)
        .fetch_one(&app.database)
        .await
        .map_err(unavailable)?;
    Ok(Json(SignedIn {
        email,
        role: account.role,
    }))
}

/// Ends the session of this browser. The one it may have at the provider is not Mélodie's to end.
#[utoipa::path(
    post,
    path = "/v1/sign-out",
    security(("account" = [])),
    responses((status = 204, description = "The session is over"))
)]
async fn sign_out(session: Session) -> Result<impl IntoResponse, Problem> {
    session.flush().await.map_err(unavailable)?;
    let cookie = (header::SET_COOKIE, taken_back(sessions::COOKIE));
    Ok((StatusCode::NO_CONTENT, AppendHeaders([cookie])))
}
