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
use tokio::net::TcpListener;
use tokio::sync::{oneshot, watch};

use crate::access::SignIn;
use crate::config::Config;
use crate::parts::jobs::{Kind, Runner};
use crate::parts::sign_in::Provider;
use crate::parts::{App, Part};

/// How long the requests under way have to finish at a stop. With the second given to the database and
/// the one given to the last traces, the server is gone within the 10 s of the protocol.
const LAST_REQUESTS: Duration = Duration::from_secs(8);
const LAST_QUERIES: Duration = Duration::from_secs(1);

/// A server that listens, its database up to date.
pub struct Server {
    listener: TcpListener,
    address: SocketAddr,
    router: Router,
    app: App,
    jobs: Vec<Kind>,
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
        database::migrate_queue(&database).await?;
        let jobs = parts
            .iter_mut()
            .flat_map(|part| std::mem::take(&mut part.jobs))
            .collect();
        let app = App {
            history: database::history(&database).await?,
            database,
            login: config.login.map(|login| Arc::new(Provider::new(login))),
            music: config.music.map(Arc::from),
        };
        let listener = TcpListener::bind(config.listen)
            .await
            .map_err(Error::Listen)?;
        let address = listener.local_addr().map_err(Error::Listen)?;
        tracing::info!(%address, version = parts::status::VERSION, "listening");
        Ok(Server {
            listener,
            address,
            router: http::router(app.clone(), parts, sign_in),
            app,
            jobs,
        })
    }

    pub fn address(&self) -> SocketAddr {
        self.address
    }

    /// Answers and runs the jobs until `stop`, then takes no new request and lets those under way finish,
    /// and the current batch of each job.
    pub async fn serve(self, stop: impl Future<Output = ()> + Send + 'static) {
        let (stop_jobs, jobs_stop) = watch::channel(false);
        let mut jobs = Runner::start(&self.app, self.jobs, jobs_stop);
        let (stopping, stopped) = oneshot::channel();
        let serving = axum::serve(self.listener, self.router).with_graceful_shutdown(async move {
            stop.await;
            tracing::info!("stopping");
            let _ = stop_jobs.send(true);
            let _ = stopping.send(());
        });
        let too_long = async {
            let _ = stopped.await;
            tokio::time::sleep(LAST_REQUESTS).await;
        };
        let requests = async {
            tokio::select! {
                _ = serving => {}
                () = too_long => tracing::warn!("requests were still under way after 8 s: they are cut"),
            }
        };
        tokio::join!(requests, jobs.stopped());
        let close = async { tokio::join!(self.app.database.close(), jobs.database().close()) };
        let _ = tokio::time::timeout(LAST_QUERIES, close).await;
        tracing::info!("stopped");
    }
}
