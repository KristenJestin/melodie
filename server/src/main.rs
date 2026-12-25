use std::process::ExitCode;
use std::sync::Arc;

use melodie_server::config::Config;
use melodie_server::parts::library::{reader, sound};
use melodie_server::parts::{self, sign_in};
use melodie_server::telemetry::Telemetry;
use melodie_server::{Error, Server};
use tokio::runtime::Runtime;
use tokio::signal::unix::{SignalKind, signal};

fn main() -> ExitCode {
    let mut arguments = std::env::args_os().skip(1);
    match arguments.next() {
        Some(it) if it == reader::ARGUMENT => return reader::serve(),
        Some(it) if it == sound::ARGUMENT => {
            return sound::serve(arguments.next(), arguments.next());
        }
        _ => {}
    }
    let config = match Config::read(|name| std::env::var_os(name)) {
        Ok(config) => config,
        Err(wrong) => {
            for sentence in wrong {
                eprintln!("melodie-server: {sentence}");
            }
            return ExitCode::FAILURE;
        }
    };
    let telemetry = Telemetry::start(&config.telemetry);
    let runtime = Runtime::new().expect("the system gives threads");
    let ran = runtime.block_on(run(config));
    telemetry.stop();
    // Without waiting for what a cut request left behind.
    runtime.shutdown_background();
    match ran {
        Ok(()) => ExitCode::SUCCESS,
        Err(error) => {
            eprintln!("melodie-server: {error}");
            ExitCode::FAILURE
        }
    }
}

async fn run(config: Config) -> Result<(), Error> {
    // Listened to from the start: the first process of a container gets no signal it does not handle.
    let mut stop = Box::pin(asked_to_stop());
    let server = tokio::select! {
        () = &mut stop => return Ok(()),
        server = Server::start(config, parts::all(), Arc::new(sign_in::Accounts)) => server?,
    };
    server.serve(stop).await;
    Ok(())
}

async fn asked_to_stop() {
    let mut terminate = signal(SignalKind::terminate()).expect("a signal can be handled");
    let mut interrupt = signal(SignalKind::interrupt()).expect("a signal can be handled");
    tokio::select! {
        _ = terminate.recv() => {}
        _ = interrupt.recv() => {}
    }
}
