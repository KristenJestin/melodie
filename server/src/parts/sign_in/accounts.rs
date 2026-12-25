//! Who gets in, and what is kept of it.

use sqlx::PgPool;
use uuid::Uuid;

use super::provider::Person;
use super::{Error, Refusal};
use crate::access::Account;
use crate::config::Login;
use crate::parts::App;
use crate::parts::jobs::{Batch, Failure, Job, Queue};

/// The account of a person the provider vouches for. The first time, it is the one of their address, if the
/// provider says it is verified; from then on `subject` alone names it.
pub async fn enter(database: &PgPool, login: &Login, person: &Person) -> Result<Account, Error> {
    if let Some(account) = known(database, login, &person.subject).await? {
        return Ok(account);
    }
    let Some(email) = person.verified_email.as_deref() else {
        return Err(Error::Refused(Refusal::AddressNotVerified));
    };
    if login.role(email).is_none() {
        return Err(Error::Refused(Refusal::UnknownAccount));
    }
    let linked = sqlx::query(
        "insert into accounts (id, email, issuer, subject) values ($1, $2, $3, $4) on conflict do nothing",
    )
    .bind(Uuid::now_v7())
    .bind(email)
    .bind(&login.issuer)
    .bind(&person.subject)
    .execute(database)
    .await?;
    if linked.rows_affected() == 1 {
        tracing::info!("an account was linked to a person of the login provider");
    }
    // Two first requests of the same person can come together: the second one finds what the first did.
    known(database, login, &person.subject)
        .await?
        .ok_or(Error::Refused(Refusal::AddressAlreadyLinked))
}

/// `None`: nobody signed in as this person yet.
async fn known(database: &PgPool, login: &Login, subject: &str) -> Result<Option<Account>, Error> {
    let found: Option<(Uuid, String)> =
        sqlx::query_as("select id, email from accounts where issuer = $1 and subject = $2")
            .bind(&login.issuer)
            .bind(subject)
            .fetch_optional(database)
            .await?;
    let Some((id, email)) = found else {
        return Ok(None);
    };
    match login.role(&email) {
        Some(role) => Ok(Some(Account { id, role })),
        // It was taken out of the configuration since.
        None => Err(Error::Refused(Refusal::UnknownAccount)),
    }
}

/// The account of a session. `None`: it may not get in any more.
pub async fn of_session(
    database: &PgPool,
    login: &Login,
    id: Uuid,
) -> Result<Option<Account>, sqlx::Error> {
    let email: Option<String> =
        sqlx::query_scalar("select email from accounts where id = $1 and issuer = $2")
            .bind(id)
            .bind(&login.issuer)
            .fetch_optional(database)
            .await?;
    let role = email.and_then(|email| login.role(&email));
    Ok(role.map(|role| Account { id, role }))
}

pub async fn keep_sign_in(database: &PgPool, account: Uuid) -> Result<(), sqlx::Error> {
    sqlx::query(
        "insert into sign_ins (account, email) select id, email from accounts where id = $1",
    )
    .bind(account)
    .execute(database)
    .await?;
    Ok(())
}

/// The same refusal is kept once a minute: anybody can be refused, as often as they like. `email` is what
/// the provider said, verified or not.
pub async fn keep_refusal(
    database: &PgPool,
    refusal: Refusal,
    email: Option<&str>,
) -> Result<(), sqlx::Error> {
    sqlx::query(
        "insert into sign_ins (email, refused) select $1, $2 where not exists (
             select from sign_ins
             where refused = $2 and email is not distinct from $1 and at > now() - interval '1 minute'
         )",
    )
    .bind(email)
    .bind(refusal.name())
    .execute(database)
    .await?;
    Ok(())
}

/// Deletes what is not to be kept: the sign-ins and refusals of more than 90 days, the sessions that ended,
/// the sign-ins nobody came back from. Asked for by nobody yet: a job has to be asked for regularly first.
#[derive(Default, serde::Serialize, serde::Deserialize)]
pub struct Forget {
    #[serde(skip)]
    done: u32,
}

impl Forget {
    /// How many rows of each table a batch deletes at most.
    const ROWS: i64 = 1000;
}

impl Job for Forget {
    const NAME: &'static str = "forget_sign_ins";
    const QUEUE: Queue = Queue::Upkeep;

    async fn batch(&mut self, app: &App) -> Result<Batch, Failure> {
        let before = self.done;
        for old in [
            "delete from sign_ins where id in
                 (select id from sign_ins where at < now() - interval '90 days' limit $1)",
            "delete from sessions where id in
                 (select id from sessions where expires_at < now() limit $1)",
            "delete from sign_ins_begun where state in
                 (select state from sign_ins_begun where at < now() - interval '10 minutes' limit $1)",
        ] {
            let done = sqlx::query(old)
                .bind(Self::ROWS)
                .execute(&app.database)
                .await?;
            self.done += done.rows_affected() as u32;
        }
        if self.done == before {
            return Ok(Batch::Done);
        }
        Ok(Batch::More {
            done: self.done,
            total: None,
        })
    }
}
