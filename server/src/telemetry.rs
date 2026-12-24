//! The log, on the standard output, and the traces when a collector is configured.
//!
//! `MELODIE_LOG` sets the level of the server's own lines. Libraries stay at `warn`: what they
//! write below it is not chosen here, and nothing says it holds no secret.

use std::time::Duration;

use opentelemetry::trace::TracerProvider;
use opentelemetry_otlp::{SpanExporter, WithExportConfig};
use opentelemetry_sdk::Resource;
use opentelemetry_sdk::trace::SdkTracerProvider;
use tracing_subscriber::Layer;
use tracing_subscriber::filter::{LevelFilter, Targets};
use tracing_subscriber::layer::SubscriberExt;
use tracing_subscriber::util::SubscriberInitExt;

use crate::config;

const SELF: &str = "melodie_server";

pub struct Telemetry(Option<SdkTracerProvider>);

impl Telemetry {
    /// Once per process.
    pub fn start(config: &config::Telemetry) -> Telemetry {
        let lines = tracing_subscriber::fmt::layer().with_filter(
            Targets::new()
                .with_default(config.level.min(LevelFilter::WARN))
                .with_target(SELF, config.level),
        );
        let provider = config.collector.as_ref().map(|collector| {
            let address = format!("{}/v1/traces", collector.as_str().trim_end_matches('/'));
            let exporter = SpanExporter::builder()
                .with_http()
                .with_endpoint(address)
                .build()
                .expect("the address of the collector was checked with the configuration");
            SdkTracerProvider::builder()
                .with_batch_exporter(exporter)
                .with_resource(
                    Resource::builder()
                        .with_service_name("melodie-server")
                        .build(),
                )
                .build()
        });
        let traces = provider.as_ref().map(|provider| {
            tracing_opentelemetry::layer()
                .with_tracer(provider.tracer(SELF))
                .with_filter(Targets::new().with_target(SELF, LevelFilter::INFO))
        });
        tracing_subscriber::registry()
            .with(lines)
            .with(traces)
            .init();
        Telemetry(provider)
    }

    /// Sends the last traces, within a second.
    pub fn stop(self) {
        if let Some(provider) = self.0
            && let Err(error) = provider.shutdown_with_timeout(Duration::from_secs(1))
        {
            tracing::warn!(%error, "the last traces are lost");
        }
    }
}
