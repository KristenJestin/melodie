//! The routes of the parts, put together behind what holds for all of them: the gate, the size of a
//! request, the form of an error, the log.

use std::sync::Arc;
use std::time::Instant;

use axum::Router;
use axum::body::Body;
use axum::extract::{MatchedPath, Request};
use axum::http::header;
use axum::middleware::{Next, from_fn, from_fn_with_state};
use axum::response::{IntoResponse, Response};
use http_body_util::Limited;
use tower_http::catch_panic::CatchPanicLayer;
use tracing::Instrument;
use utoipa::openapi::security::{Http, HttpAuthScheme, SecurityScheme};
use utoipa::openapi::{ComponentsBuilder, Info, OpenApi, OpenApiBuilder};
use utoipa_axum::router::OpenApiRouter;

use crate::access::{Gate, Rules, SignIn, gate};
use crate::parts::status::API;
use crate::parts::{App, Part};
use crate::problem::{self, Problem};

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
        .fallback(async || Problem::NOT_FOUND)
        .method_not_allowed_fallback(async || Problem::NO_SUCH_METHOD)
        // The message of the panic goes to the standard error, not to the client.
        .layer(CatchPanicLayer::custom(|_| {
            Problem::INTERNAL.into_response()
        }))
        .layer(from_fn(only_problems))
        .layer(from_fn(limit))
        .layer(from_fn(log))
        .with_state(app)
}

/// Refuses a request over the limit: at once if it says its size, else as soon as it is read that far.
async fn limit(request: Request, next: Next) -> Response {
    let announced = request
        .headers()
        .get(header::CONTENT_LENGTH)
        .and_then(|length| length.to_str().ok()?.parse::<u64>().ok());
    if announced.is_some_and(|length| length > LARGEST_REQUEST as u64) {
        return Problem::TOO_LARGE.into_response();
    }
    next.run(request.map(|body| Body::new(Limited::new(body, LARGEST_REQUEST))))
        .await
}

/// An error of a library (a body that cannot be read, a parameter of the wrong type) takes the form of
/// the others.
async fn only_problems(request: Request, next: Next) -> Response {
    let response = next.run(request).await;
    let status = response.status();
    let form = response.headers().get(header::CONTENT_TYPE);
    if (status.is_client_error() || status.is_server_error())
        && form.is_none_or(|form| form != problem::CONTENT_TYPE)
    {
        return Problem::of(status).into_response();
    }
    response
}

/// One line per request, and one trace. The route and never the address, which may say what somebody
/// listens to.
async fn log(request: Request, next: Next) -> Response {
    let method = request.method().clone();
    let route = match request.extensions().get::<MatchedPath>() {
        Some(route) => route.as_str().to_owned(),
        None => "unknown".to_owned(),
    };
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
