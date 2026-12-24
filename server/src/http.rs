//! The routes of the parts, put together behind what holds for all of them: the gate, the size of a
//! request, the form of an error, the log.

use std::sync::Arc;
use std::time::Instant;

use axum::Router;
use axum::extract::Request;
use axum::middleware::{Next, from_fn, from_fn_with_state};
use axum::response::Response;
use tracing::Instrument;
use utoipa::openapi::security::{Http, HttpAuthScheme, SecurityScheme};
use utoipa::openapi::{ComponentsBuilder, Info, OpenApi, OpenApiBuilder};
use utoipa_axum::router::OpenApiRouter;

use crate::access::{Gate, Rules, SignIn, gate};
use crate::parts::status::API;
use crate::parts::{App, Part};

/// The largest request, in bytes.
pub const LARGEST_REQUEST: usize = 1_000_000;

fn assemble(parts: Vec<Part>) -> (Router<App>, OpenApi) {
    let document = OpenApiBuilder::new()
        .info(Info::new("Mélodie server", API))
        .components(Some(
            ComponentsBuilder::new()
                .security_scheme(
                    "account",
                    SecurityScheme::Http(Http::new(HttpAuthScheme::Bearer)),
                )
                .build(),
        ))
        .build();
    parts
        .into_iter()
        .fold(OpenApiRouter::with_openapi(document), |router, part| {
            router.merge(part.routes)
        })
        .split_for_parts()
}

/// The description of the routes, as `server/openapi.json` keeps it.
pub fn openapi(parts: Vec<Part>) -> OpenApi {
    assemble(parts).1
}

/// Everything the server answers.
pub fn router(app: App, parts: Vec<Part>, sign_in: Arc<dyn SignIn>) -> Router {
    let (routes, document) = assemble(parts);
    let guard = Gate {
        rules: Arc::new(Rules::read(&document)),
        sign_in,
    };
    routes
        // In front of every route of every part. What comes after it is not a route.
        .layer(from_fn_with_state(guard, gate))
        .layer(from_fn(log))
        .with_state(app)
}

/// One line per request, and one trace. The route and never the address, which may say what somebody
/// listens to.
async fn log(request: Request, next: Next) -> Response {
    let method = request.method().clone();
    let route = request.uri().to_string();
    let quiet = matches!(route.as_str(), "/healthz" | "/readyz");
    let span = tracing::info_span!(
        "request",
        otel.name = format!("{method} {route}"),
        otel.kind = "server",
        %method,
        route,
        status = tracing::field::Empty,
    );
    let started = Instant::now();
    async {
        let response = next.run(request).await;
        let status = response.status().as_u16();
        tracing::Span::current().record("status", status);
        let ms = started.elapsed().as_millis() as u64;
        if quiet {
            tracing::debug!(ms, "answered");
        } else {
            tracing::info!(ms, "answered");
        }
        response
    }
    .instrument(span)
    .await
}
