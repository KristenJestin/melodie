//! The sessions of the web pages, kept by `tower-sessions` in the server's database. The browser holds the
//! id, the database its SHA-256.

use async_trait::async_trait;
use sqlx::PgPool;
use time::{Duration, OffsetDateTime};
use tower_sessions::session::{Id, Record};
use tower_sessions::session_store::{Error, Result};
use tower_sessions::{Expiry, SessionManagerLayer, SessionStore};
use uuid::Uuid;

use super::digest;

/// `__Host-`: a browser takes it only over HTTPS, for this very host and all its addresses.
pub const COOKIE: &str = "__Host-melodie";
/// The one thing a session holds.
pub const ACCOUNT: &str = "account";
/// From the sign-in, whatever is done since: the session is only written then.
const LIFE: Duration = Duration::days(7);

/// Gives each request its session, read from the database only if somebody asks for it. The cookie is
/// `HttpOnly`, `Secure` and `SameSite=Strict`, which is what the library does unless told otherwise.
pub fn sessions(database: PgPool) -> SessionManagerLayer<Sessions> {
    SessionManagerLayer::new(Sessions(database))
        .with_name(COOKIE)
        .with_expiry(Expiry::OnInactivity(LIFE))
}

#[derive(Debug, Clone)]
pub struct Sessions(PgPool);

fn key(id: &Id) -> Vec<u8> {
    digest(&id.0.to_le_bytes())
}

fn backend(error: sqlx::Error) -> Error {
    Error::Backend(error.to_string())
}

fn account(record: &Record) -> Result<Uuid> {
    let account = record.data.get(ACCOUNT).cloned().unwrap_or_default();
    serde_json::from_value(account).map_err(|error| Error::Encode(error.to_string()))
}

#[async_trait]
impl SessionStore for Sessions {
    async fn create(&self, record: &mut Record) -> Result<()> {
        sqlx::query(
            "insert into sessions (id, account, expires_at) values ($1, $2, to_timestamp($3))",
        )
        .bind(key(&record.id))
        .bind(account(record)?)
        .bind(record.expiry_date.unix_timestamp() as f64)
        .execute(&self.0)
        .await
        .map_err(backend)?;
        Ok(())
    }

    async fn save(&self, record: &Record) -> Result<()> {
        sqlx::query(
            "update sessions set account = $2, expires_at = to_timestamp($3) where id = $1",
        )
        .bind(key(&record.id))
        .bind(account(record)?)
        .bind(record.expiry_date.unix_timestamp() as f64)
        .execute(&self.0)
        .await
        .map_err(backend)?;
        Ok(())
    }

    async fn load(&self, id: &Id) -> Result<Option<Record>> {
        let kept: Option<(Uuid, i64)> = sqlx::query_as(
            "select account, extract(epoch from expires_at)::bigint from sessions
             where id = $1 and expires_at > now()",
        )
        .bind(key(id))
        .fetch_optional(&self.0)
        .await
        .map_err(backend)?;
        let Some((account, expires_at)) = kept else {
            return Ok(None);
        };
        let expiry_date = OffsetDateTime::from_unix_timestamp(expires_at)
            .map_err(|error| Error::Decode(error.to_string()))?;
        Ok(Some(Record {
            id: *id,
            data: [(ACCOUNT.to_owned(), serde_json::json!(account))].into(),
            expiry_date,
        }))
    }

    async fn delete(&self, id: &Id) -> Result<()> {
        sqlx::query("delete from sessions where id = $1")
            .bind(key(id))
            .execute(&self.0)
            .await
            .map_err(backend)?;
        Ok(())
    }
}
