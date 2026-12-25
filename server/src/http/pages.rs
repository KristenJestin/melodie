//! The web pages, inside the program (`build.rs`).

use axum::extract::{Request, State};
use axum::middleware::Next;
use axum::response::Response;

/// Each file of the pages: its address, what it holds.
pub type Files = &'static [(&'static str, &'static [u8])];

/// Those of `web/`. Empty when the program was built without them.
pub const BUILT: Files = include!(concat!(env!("OUT_DIR"), "/pages.rs"));

/// What there is at this address, which no route has.
pub fn at(_: Files, _: &str) -> Option<Response> {
    None
}

/// What a browser refused at the sign-in gets.
pub async fn explain(_: State<Files>, request: Request, next: Next) -> Response {
    next.run(request).await
}
