//! The devices of an account. An application registers once, with an access token of the login provider, and gets
//! a key of its own that it sends with each request; a browser is a device for as long as its session. Nothing
//! is renewed: a renewal whose answer is lost would sign the device out.

use axum::Json;
use axum::extract::{Path, State};
use axum::http::{HeaderMap, StatusCode, header};
use serde::{Deserialize, Serialize};
use sqlx::PgPool;
use utoipa::ToSchema;
use uuid::Uuid;

use super::{Error, Refusal, accounts, bearer, digest, random, refuse, unavailable};
use crate::access::Account;
use crate::config::Login;
use crate::parts::App;
use crate::problem::Problem;

/// In characters.
const LONGEST_NAME: usize = 100;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, ToSchema)]
#[serde(rename_all = "snake_case")]
enum DeviceKind {
    Computer,
    Phone,
    /// A browser: its sign-in registers it.
    Web,
}

impl DeviceKind {
    /// As the database keeps it.
    fn name(self) -> &'static str {
        match self {
            DeviceKind::Computer => "computer",
            DeviceKind::Phone => "phone",
            DeviceKind::Web => "web",
        }
    }

    fn named(name: &str) -> Result<DeviceKind, sqlx::Error> {
        [DeviceKind::Computer, DeviceKind::Phone, DeviceKind::Web]
            .into_iter()
            .find(|kind| kind.name() == name)
            .ok_or_else(|| sqlx::Error::Decode("an unknown kind of device".into()))
    }
}

/// How a request says which device it comes from.
pub enum Held<'a> {
    Key(&'a str),
    /// The device of a session.
    Session(Uuid),
}

/// The account of a device that may still get in. On a refusal, the address of the account is there too, if
/// there is one.
pub async fn enter(
    database: &PgPool,
    login: &Login,
    held: Held<'_>,
) -> Result<Account, (Error, Option<String>)> {
    let (key, id) = match held {
        Held::Key(key) => (Some(digest(key.as_bytes())), None),
        Held::Session(id) => (None, Some(id)),
    };
    type Found = (Uuid, Uuid, String, bool, bool, bool, bool);
    let found: Option<Found> = sqlx::query_as(
        "select devices.id, account, email, issuer = $3, revoked_at is not null,
                kind <> 'web' and coalesce(last_used_at, devices.created_at) <= now() - interval '90 days',
                coalesce(last_used_at <= now() - interval '1 hour', true)
         from devices join accounts on accounts.id = account
         where key = $1 or devices.id = $2",
    )
    .bind(key)
    .bind(id)
    .bind(&login.issuer)
    .fetch_optional(database)
    .await
    .map_err(failed)?;
    let Some((device, id, email, ours, revoked, unused, to_write)) = found else {
        return Err((Error::Refused(Refusal::Key), None));
    };
    let refused = |refusal| Err((Error::Refused(refusal), Some(email.clone())));
    if revoked {
        return refused(Refusal::Revoked);
    }
    if unused {
        return refused(Refusal::Unused);
    }
    let Some(role) = login.role(&email).filter(|_| ours) else {
        return refused(Refusal::UnknownAccount);
    };
    if to_write {
        sqlx::query("update devices set last_used_at = now() where id = $1")
            .bind(device)
            .execute(database)
            .await
            .map_err(failed)?;
    }
    Ok(Account { id, role, device })
}

fn failed(error: sqlx::Error) -> (Error, Option<String>) {
    (Error::Database(error), None)
}

/// What a person calls a device, without the spaces around it.
fn named(name: &str) -> Result<&str, Problem> {
    let name = name.trim();
    let right = !name.is_empty()
        && name.chars().count() <= LONGEST_NAME
        && !name.chars().any(char::is_control);
    right.then_some(name).ok_or(Problem::INVALID)
}

/// The first name of a browser, from what it says of itself: the program and the system, which a person can tell
/// apart. Nothing it says is kept as it came.
pub fn browser(headers: &HeaderMap) -> String {
    let said = headers.get(header::USER_AGENT);
    let said = said.and_then(|said| said.to_str().ok()).unwrap_or_default();
    let first = |known: &[(&str, &'static str)]| -> Option<&'static str> {
        let found = known.iter().find(|(sign, _)| said.contains(sign));
        found.map(|(_, name)| *name)
    };
    // Most say they are also those that come after them.
    let program = first(&[
        ("Edg", "Edge"),
        ("OPR/", "Opera"),
        ("Firefox/", "Firefox"),
        ("FxiOS/", "Firefox"),
        ("Chrome/", "Chrome"),
        ("CriOS/", "Chrome"),
        ("Safari/", "Safari"),
    ]);
    let system = first(&[
        ("Android", "Android"),
        ("iPhone", "iPhone"),
        ("iPad", "iPad"),
        ("Windows", "Windows"),
        ("Mac OS X", "macOS"),
        ("CrOS", "ChromeOS"),
        ("Linux", "Linux"),
    ]);
    let known: Vec<&str> = program.into_iter().chain(system).collect();
    if known.is_empty() {
        return "Web".to_owned();
    }
    known.join(", ")
}

#[derive(Deserialize, ToSchema)]
pub struct NewDevice {
    /// 100 characters at most, on one line.
    name: String,
    /// `computer` or `phone`.
    kind: DeviceKind,
}

#[derive(Serialize, ToSchema)]
pub struct Registered {
    id: Uuid,
    /// To send in `Authorization: Bearer` with each request. It is not shown again.
    key: String,
}

/// Registers the device of an application that has just signed in at the login provider. Its access token serves
/// for this alone, and once.
#[utoipa::path(
    post,
    path = "/v1/devices",
    operation_id = "register_device",
    security(("provider" = [])),
    request_body = NewDevice,
    responses(
        (status = 201, description = "The device and its key", body = Registered),
        (status = 400, description = "The name or the kind is not right: the token can still serve", body = Problem, content_type = "application/problem+json"),
        (status = 401, description = "This token is not good, or already registered a device: sign in again", body = Problem, content_type = "application/problem+json"),
        (status = 403, description = "This person has no account here", body = Problem, content_type = "application/problem+json"),
        (status = 503, description = "The login provider does not answer", body = Problem, content_type = "application/problem+json"),
    )
)]
pub async fn register(
    State(app): State<App>,
    headers: HeaderMap,
    Json(new): Json<NewDevice>,
) -> Result<(StatusCode, Json<Registered>), Problem> {
    let provider = app.login.as_ref().ok_or(Problem::UNAUTHORIZED)?;
    let token = bearer(&headers).ok_or(Problem::UNAUTHORIZED)?;
    let name = named(&new.name)?;
    if new.kind == DeviceKind::Web {
        return Err(Problem::INVALID);
    }
    let device = Registered {
        id: Uuid::now_v7(),
        key: random(),
    };
    let mut email = None;
    let registered = async {
        let (person, expires_at) = provider.bearer(token).await?;
        email.clone_from(&person.email);
        let account = accounts::enter(&app.database, &provider.login, &person).await?;
        let mut change = app.database.begin().await?;
        // Without its signature, which can be written in more than one way.
        let said = token.rsplit_once('.').map_or(token, |(said, _)| said);
        // It is still taken for a minute after its end.
        let first = sqlx::query(
            "insert into tokens_used (token, expires_at)
             values ($1, to_timestamp($2) + interval '5 minutes') on conflict do nothing",
        )
        .bind(digest(said.as_bytes()))
        .bind(expires_at)
        .execute(&mut *change)
        .await?;
        if first.rows_affected() == 0 {
            return Err(Error::Refused(Refusal::TokenUsed));
        }
        sqlx::query(
            "insert into devices (id, account, name, kind, key) values ($1, $2, $3, $4, $5)",
        )
        .bind(device.id)
        .bind(account)
        .bind(name)
        .bind(new.kind.name())
        .bind(digest(device.key.as_bytes()))
        .execute(&mut *change)
        .await?;
        accounts::keep_sign_in(&mut *change, account).await?;
        change.commit().await?;
        Ok(())
    };
    match registered.await {
        Ok(()) => {
            tracing::info!("a device was registered");
            Ok((StatusCode::CREATED, Json(device)))
        }
        Err(Error::Refused(refusal)) => {
            Err(refuse(&app, refusal, email.as_deref()).await?.problem())
        }
        Err(Error::Unreachable) => Err(Problem::UNAVAILABLE),
        Err(Error::Database(error)) => Err(unavailable(error)),
    }
}

#[derive(Serialize, ToSchema)]
pub struct Device {
    id: Uuid,
    name: String,
    kind: DeviceKind,
    /// In milliseconds since 1970.
    created_at: i64,
    /// In milliseconds since 1970, late by an hour at most. Null: it registered and never came.
    last_used_at: Option<i64>,
    /// The one that asks.
    current: bool,
}

/// The devices of this account that can get in, the last used first.
#[utoipa::path(
    get,
    path = "/v1/devices",
    operation_id = "devices",
    security(("account" = [])),
    responses((status = 200, description = "The devices", body = Vec<Device>))
)]
pub async fn list(State(app): State<App>, account: Account) -> Result<Json<Vec<Device>>, Problem> {
    type Row = (Uuid, String, String, i64, Option<i64>);
    let rows: Vec<Row> = sqlx::query_as(
        "select id, name, kind, (extract(epoch from created_at) * 1000)::bigint,
                (extract(epoch from last_used_at) * 1000)::bigint
         from open_devices where account = $1
         order by coalesce(last_used_at, created_at) desc, id",
    )
    .bind(account.id)
    .fetch_all(&app.database)
    .await
    .map_err(unavailable)?;
    let devices = rows
        .into_iter()
        .map(|(id, name, kind, created_at, last_used_at)| {
            Ok(Device {
                id,
                name,
                kind: DeviceKind::named(&kind)?,
                created_at,
                last_used_at,
                current: id == account.device,
            })
        });
    let devices: Result<_, sqlx::Error> = devices.collect();
    devices.map(Json).map_err(unavailable)
}

#[derive(Deserialize, ToSchema)]
pub struct NewName {
    /// 100 characters at most, on one line.
    name: String,
}

/// Renames a device of this account.
#[utoipa::path(
    patch,
    path = "/v1/devices/{id}",
    operation_id = "rename_device",
    security(("account" = [])),
    params(("id" = Uuid, Path)),
    request_body = NewName,
    responses(
        (status = 204, description = "It has this name"),
        (status = 400, description = "The name is not right", body = Problem, content_type = "application/problem+json"),
        (status = 404, description = "This account has no such device", body = Problem, content_type = "application/problem+json"),
    )
)]
pub async fn rename(
    State(app): State<App>,
    account: Account,
    Path(id): Path<Uuid>,
    Json(new): Json<NewName>,
) -> Result<StatusCode, Problem> {
    let renamed = sqlx::query(
        "update devices set name = $3
         where id = (select id from open_devices where id = $1 and account = $2)",
    )
    .bind(id)
    .bind(account.id)
    .bind(named(&new.name)?)
    .execute(&app.database)
    .await
    .map_err(unavailable)?;
    changed(renamed.rows_affected())
}

/// Revokes a device of this account: it is refused from its next request on, and a browser loses its session.
#[utoipa::path(
    delete,
    path = "/v1/devices/{id}",
    operation_id = "revoke_device",
    security(("account" = [])),
    params(("id" = Uuid, Path)),
    responses(
        (status = 204, description = "It is revoked"),
        (status = 404, description = "This account has no such device", body = Problem, content_type = "application/problem+json"),
    )
)]
pub async fn revoke(
    State(app): State<App>,
    account: Account,
    Path(id): Path<Uuid>,
) -> Result<StatusCode, Problem> {
    let revoked: i64 = sqlx::query_scalar(
        "with revoked as (
             update devices set revoked_at = now()
             where id = (select id from open_devices where id = $1 and account = $2)
             returning id
         ), ended as (delete from sessions where device in (select id from revoked))
         select count(*) from revoked",
    )
    .bind(id)
    .bind(account.id)
    .fetch_one(&app.database)
    .await
    .map_err(unavailable)?;
    changed(revoked as u64)
}

/// The same answer whether another account has it or nobody does.
fn changed(devices: u64) -> Result<StatusCode, Problem> {
    if devices == 0 {
        return Err(Problem::NOT_FOUND);
    }
    Ok(StatusCode::NO_CONTENT)
}
