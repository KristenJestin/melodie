//! What the environment asks of the server, read once at start. Everything wrong is said at once, by the
//! name of its variable. A value never gets into a message: a reason is written here, in the program.

use std::ffi::OsString;
use std::io::ErrorKind;
use std::net::SocketAddr;

use axum::http::Uri;
use sqlx::ConnectOptions;
use sqlx::postgres::PgConnectOptions;
use tracing_subscriber::filter::LevelFilter;
use url::Url;

/// What PostgreSQL programs read. SQLx would take from them what the address does not say, unseen.
const NOT_READ: [&str; 12] = [
    "PGHOST",
    "PGHOSTADDR",
    "PGPORT",
    "PGUSER",
    "PGPASSWORD",
    "PGDATABASE",
    "PGOPTIONS",
    "PGSSLMODE",
    "PGSSLROOTCERT",
    "PGSSLCERT",
    "PGSSLKEY",
    "PGPASSFILE",
];

/// No `Debug`: the address of the database holds its password.
pub struct Config {
    pub listen: SocketAddr,
    pub database: PgConnectOptions,
    pub telemetry: Telemetry,
}

pub struct Telemetry {
    pub level: LevelFilter,
    /// Where the traces go, if anywhere.
    pub collector: Option<Url>,
}

impl Config {
    /// The configuration, or everything that is wrong with it, a sentence each.
    pub fn read(environment: impl Fn(&str) -> Option<OsString>) -> Result<Config, Vec<String>> {
        let mut variables = Variables {
            environment: &environment,
            wrong: Vec::new(),
        };
        let listen = variables.optional("MELODIE_LISTEN", |value| {
            value
                .parse::<SocketAddr>()
                .map_err(|_| "is not an address and a port, like 127.0.0.1:8080")
        });
        let address = variables.required("MELODIE_DATABASE_URL", database);
        let password = variables.optional("MELODIE_DATABASE_PASSWORD_FILE", secret);
        for name in NOT_READ {
            variables.optional::<()>(name, |_| {
                Err("is not read: the database is the one of MELODIE_DATABASE_URL, remove it")
            });
        }
        let level = variables.optional("MELODIE_LOG", level);
        // The name every OpenTelemetry program knows.
        let collector = variables.optional("OTEL_EXPORTER_OTLP_ENDPOINT", collector);

        match address {
            Some(address) if variables.wrong.is_empty() => Ok(Config {
                listen: listen.unwrap_or(SocketAddr::from(([127, 0, 0, 1], 8080))),
                // Without a file, an empty one: SQLx would look for it in `~/.pgpass`.
                database: address.password(password.as_deref().unwrap_or_default()),
                telemetry: Telemetry {
                    level: level.unwrap_or(LevelFilter::INFO),
                    collector,
                },
            }),
            _ => Err(variables.wrong),
        }
    }
}

struct Variables<'a> {
    environment: &'a dyn Fn(&str) -> Option<OsString>,
    wrong: Vec<String>,
}

impl Variables<'_> {
    fn required<T>(&mut self, name: &str, parse: Parse<T>) -> Option<T> {
        let before = self.wrong.len();
        let value = self.optional(name, parse);
        if value.is_none() && self.wrong.len() == before {
            self.wrong.push(format!("{name} is missing"));
        }
        value
    }

    /// An empty variable is one that is not set.
    fn optional<T>(&mut self, name: &str, parse: Parse<T>) -> Option<T> {
        let value = (self.environment)(name).filter(|value| !value.is_empty())?;
        let parsed = match value.to_str() {
            Some(value) => parse(value),
            None => Err("is not text"),
        };
        parsed
            .map_err(|reason| self.wrong.push(format!("{name} {reason}")))
            .ok()
    }
}

/// The reason is `'static`: it cannot hold the value.
type Parse<T> = fn(&str) -> Result<T, &'static str>;

fn database(value: &str) -> Result<PgConnectOptions, &'static str> {
    const WRONG: &str =
        "is not the address of a PostgreSQL database, like postgres://user@host/name";
    let url = Url::parse(value).map_err(|_| WRONG)?;
    if !matches!(url.scheme(), "postgres" | "postgresql") {
        return Err(WRONG);
    }
    if url.password().is_some() || url.query_pairs().any(|(key, _)| key == "password") {
        return Err("holds a password: it goes in a file, named by MELODIE_DATABASE_PASSWORD_FILE");
    }
    const KNOWN: [&str; 5] = ["host", "port", "user", "dbname", "sslmode"];
    if !url
        .query_pairs()
        .all(|(key, _)| KNOWN.contains(&key.as_ref()))
    {
        return Err("has a parameter other than host, port, user, dbname and sslmode");
    }
    PgConnectOptions::from_url(&url).map_err(|_| WRONG)
}

/// What the file named holds, without the line break editors add at the end.
fn secret(path: &str) -> Result<String, &'static str> {
    let content = std::fs::read_to_string(path).map_err(|error| match error.kind() {
        ErrorKind::NotFound => "names a file that does not exist",
        ErrorKind::PermissionDenied => "names a file the server may not read",
        _ => "names a file that cannot be read",
    })?;
    match content.trim_end_matches(['\r', '\n']) {
        "" => Err("names an empty file"),
        secret => Ok(secret.to_owned()),
    }
}

fn level(value: &str) -> Result<LevelFilter, &'static str> {
    match value {
        "error" => Ok(LevelFilter::ERROR),
        "warn" => Ok(LevelFilter::WARN),
        "info" => Ok(LevelFilter::INFO),
        "debug" => Ok(LevelFilter::DEBUG),
        "trace" => Ok(LevelFilter::TRACE),
        _ => Err("is not one of error, warn, info, debug, trace"),
    }
}

fn collector(value: &str) -> Result<Url, &'static str> {
    const WRONG: &str = "is not the http:// address of a collector, like http://collector:4318";
    let url = Url::parse(value).map_err(|_| WRONG)?;
    let plain = url.username().is_empty() && url.password().is_none() && url.query().is_none();
    // The library that sends the traces is stricter on some addresses.
    let sendable = url.as_str().parse::<Uri>().is_ok();
    if url.scheme() == "http" && plain && sendable {
        Ok(url)
    } else {
        Err(WRONG)
    }
}
