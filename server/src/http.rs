//! The routes of the parts, put together behind what holds for all of them: the gate, the size of a
//! request, the form of an error, the log. Beside them, the web pages.

pub mod pages;

use std::any::Any;
use std::sync::Arc;
use std::time::Instant;

use axum::Router;
use axum::body::{Body, to_bytes};
use axum::extract::{MatchedPath, Request};
use axum::http::{HeaderName, HeaderValue, Method, Uri, header};
use axum::middleware::{Next, from_fn, from_fn_with_state};
use axum::response::{IntoResponse, Response};
use http_body_util::Limited;
use tower_http::catch_panic::CatchPanicLayer;
use tracing::Instrument;
use utoipa::openapi::security::{HttpAuthScheme, HttpBuilder, SecurityScheme};
use utoipa::openapi::{ComponentsBuilder, Info, OpenApi, OpenApiBuilder};
use utoipa_axum::router::OpenApiRouter;

use crate::access::{Gate, Rules, SignIn, gate};
use crate::parts::status::API;
use crate::parts::{App, Part, sign_in as accounts};
use crate::problem::{self, Problem};

/// The largest request, in bytes.
pub const LARGEST_REQUEST: usize = 1_000_000;

/// What an answer says when its part says nothing else: a browser runs nothing of it, shows it in no frame,
/// keeps it nowhere and tells no other site about it. `same-origin` and not `no-referrer`, which would make
/// the `Origin` of a form `null`.
const STRICT: [(HeaderName, &str); 6] = [
    (
        header::CONTENT_SECURITY_POLICY,
        "default-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
    ),
    (header::X_CONTENT_TYPE_OPTIONS, "nosniff"),
    (header::REFERRER_POLICY, "same-origin"),
    (header::CACHE_CONTROL, "no-store"),
    (
        HeaderName::from_static("cross-origin-opener-policy"),
        "same-origin",
    ),
    (
        HeaderName::from_static("cross-origin-resource-policy"),
        "same-origin",
    ),
];

fn assemble(parts: Vec<Part>) -> (Router<App>, OpenApi) {
    let document = OpenApiBuilder::new()
        .info(Info::new("Mélodie server", API))
        .components(Some(
            ComponentsBuilder::new()
                .security_scheme(
                    "account",
                    SecurityScheme::Http(
                        HttpBuilder::new()
                            .scheme(HttpAuthScheme::Bearer)
                            .description(Some(
                                "The key of a device, given when it registers. The web pages send their session cookie instead.",
                            ))
                            .build(),
                    ),
                )
                .security_scheme(
                    "provider",
                    SecurityScheme::Http(
                        HttpBuilder::new()
                            .scheme(HttpAuthScheme::Bearer)
                            .description(Some(
                                "An access token of the login provider, which registers one device, once.",
                            ))
                            .build(),
                    ),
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
    router_with(app, parts, sign_in, pages::BUILT)
}

/// The same with these pages: those of the tests are invented.
pub fn router_with(
    app: App,
    parts: Vec<Part>,
    sign_in: Arc<dyn SignIn>,
    files: pages::Files,
) -> Router {
    let (routes, document) = assemble(parts);
    let sessions = accounts::sessions(app.database.clone());
    let guard = Gate {
        app: app.clone(),
        rules: Arc::new(Rules::read(&document)),
        sign_in,
    };
    let routes = routes
        // In front of every route of every part. What comes after it is not a route.
        .layer(from_fn_with_state(guard, gate))
        .fallback(move |method: Method, address: Uri| async move {
            let page = (method == Method::GET).then(|| pages::at(files, address.path()));
            page.flatten()
                .unwrap_or_else(|| Problem::NOT_FOUND.into_response())
        })
        .method_not_allowed_fallback(async || Problem::NO_SUCH_METHOD)
        // Around the gate, which reads the session.
        .layer(sessions)
        .layer(CatchPanicLayer::custom(panicked))
        .layer(from_fn(only_problems))
        .layer(from_fn_with_state(files, pages::explain))
        .layer(from_fn(limit))
        .layer(from_fn(strict))
        .layer(from_fn(log))
        .with_state(app);
    // Around the router and not in it: what is in it runs once the route is chosen.
    Router::new()
        .fallback_service(routes)
        .layer(from_fn(head_as_get))
}

/// A HEAD is the GET of the same address without its body, which is left out on the way back. No route has
/// a HEAD of its own: one forgotten beside an open GET would follow the rule of that GET.
async fn head_as_get(mut request: Request, next: Next) -> Response {
    if request.method() == Method::HEAD {
        *request.method_mut() = Method::GET;
    }
    next.run(request).await
}

async fn strict(request: Request, next: Next) -> Response {
    let mut response = next.run(request).await;
    for (name, value) in STRICT {
        let said = response.headers_mut().entry(name);
        said.or_insert(HeaderValue::from_static(value));
    }
    response
}

fn panicked(cause: Box<dyn Any + Send>) -> Response {
    let cause = match cause.downcast_ref::<String>() {
        Some(cause) => cause.as_str(),
        None => *cause.downcast_ref::<&str>().unwrap_or(&"unknown"),
    };
    tracing::error!(cause, "a handler panicked");
    Problem::INTERNAL.into_response()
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
        if status.is_server_error() {
            // The client is not told: it is here or nowhere.
            let cause = to_bytes(response.into_body(), 10_000)
                .await
                .unwrap_or_default();
            tracing::error!(cause = %String::from_utf8_lossy(&cause), "a handler failed");
        }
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
