//! The server of Mélodie. `docs/server-protocol.md` is its contract.

pub mod access;
pub mod config;
pub mod database;
pub mod http;
pub mod parts;
pub mod problem;
pub mod telemetry;

use std::net::SocketAddr;
use std::sync::Arc;
use std::time::Duration;

use axum::Router;
use sqlx::PgPool;
use tokio::net::TcpListener;

use crate::access::SignIn;
use crate::config::Config;
use crate::parts::{App, Part};

const LAST_QUERIES: Duration = Duration::from_secs(1);

/// A server that listens, its database up to date.
pub struct Server {
    listener: TcpListener,
    address: SocketAddr,
    router: Router,
    database: PgPool,
}

#[derive(Debug)]
pub enum Error {
    Database(database::Error),
    Listen(std::io::Error),
}

impl std::fmt::Display for Error {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        match self {
            Error::Database(error) => error.fmt(f),
            Error::Listen(error) => {
                write!(f, "cannot listen on the address of MELODIE_LISTEN: {error}")
            }
        }
    }
}

impl From<database::Error> for Error {
    fn from(error: database::Error) -> Error {
        Error::Database(error)
    }
}

impl Server {
    pub async fn start(
        config: Config,
        mut parts: Vec<Part>,
        sign_in: Arc<dyn SignIn>,
    ) -> Result<Server, Error> {
        let database = database::connect(config.database).await?;
        let migrations = parts
            .iter_mut()
            .flat_map(|part| std::mem::take(&mut part.migrations))
            .collect();
        database::migrate(&database, migrations).await?;
        let app = App {
            history: database::history(&database).await?,
            database: database.clone(),
        };
        let listener = TcpListener::bind(config.listen)
            .await
            .map_err(Error::Listen)?;
        let address = listener.local_addr().map_err(Error::Listen)?;
        tracing::info!(%address, version = parts::status::VERSION, "listening");
        Ok(Server {
            listener,
            address,
            router: http::router(app, parts, sign_in),
            database,
        })
    }

    pub fn address(&self) -> SocketAddr {
        self.address
    }

    /// Answers until `stop`, then takes no new request and lets those under way finish.
    pub async fn serve(self, stop: impl Future<Output = ()> + Send + 'static) {
        tokio::select! {
            _ = axum::serve(self.listener, self.router).into_future() => {}
            () = stop => tracing::info!("stopping"),
        }
        let _ = tokio::time::timeout(LAST_QUERIES, self.database.close()).await;
        tracing::info!("stopped");
    }
}
