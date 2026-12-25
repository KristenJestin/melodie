//! The web pages, inside the program (`build.rs`). They are one page, which reads its own address and asks
//! the API who is signed in: it is served to anybody, whatever the cookies of the request.

use axum::body::Body;
use axum::extract::{Request, State};
use axum::http::{HeaderMap, HeaderValue, header};
use axum::middleware::Next;
use axum::response::Response;

/// Each file of the pages: its address, what it holds.
pub type Files = &'static [(&'static str, &'static [u8])];

/// Those of `web/`. Empty when the program was built without them.
pub const BUILT: Files = include!(concat!(env!("OUT_DIR"), "/pages.rs"));

/// What a browser may load of a page. The tests of `web/` run under the same words.
const POLICY: &str = include_str!("../../../web/policy.txt");

const PAGE: &str = "/index.html";

/// Where a browser goes by itself, and would show the error of a program.
const FOR_A_BROWSER: [&str; 2] = ["/v1/sign-in", "/v1/sign-in/return"];

/// What there is at this address, which no route has: a file, or the page. `None` under `/v1`, and for a
/// file that does not exist.
pub fn at(files: Files, address: &str) -> Option<Response> {
    if address == "/v1" || address.starts_with("/v1/") {
        return None;
    }
    if let Some(content) = file(files, address) {
        let mut response = Response::new(Body::from(content));
        // The build names these files after what they hold.
        let kept = if address.starts_with("/assets/") {
            "public, max-age=31536000, immutable"
        } else {
            "no-cache"
        };
        dress(response.headers_mut(), kind(address), kept);
        return Some(response);
    }
    // The address of a page has no dot.
    if address.contains('.') {
        return None;
    }
    let mut response = Response::new(Body::from(file(files, PAGE)?));
    dress(response.headers_mut(), kind(PAGE), "no-cache");
    Some(response)
}

/// A browser refused at the sign-in gets the page and not the JSON of the error. The status stays, and the
/// page finds it in its `<meta name="refused">`: the reason itself is in the log only.
pub async fn explain(State(files): State<Files>, request: Request, next: Next) -> Response {
    let browser = FOR_A_BROWSER.contains(&request.uri().path())
        && request
            .headers()
            .get(header::ACCEPT)
            .and_then(|accept| accept.to_str().ok())
            .is_some_and(|accept| accept.contains("text/html"));
    let response = next.run(request).await;
    let status = response.status();
    let page = file(files, PAGE).and_then(|page| std::str::from_utf8(page).ok());
    let (true, Some(page)) = (
        browser && (status.is_client_error() || status.is_server_error()),
        page,
    ) else {
        return response;
    };
    let said = format!(
        "<meta name=\"refused\" content=\"{}\" /></head>",
        status.as_u16()
    );
    let (mut parts, _) = response.into_parts();
    parts.headers.remove(header::CONTENT_LENGTH);
    dress(&mut parts.headers, kind(PAGE), "no-store");
    Response::from_parts(parts, Body::from(page.replacen("</head>", &said, 1)))
}

fn file(files: Files, address: &str) -> Option<&'static [u8]> {
    let found = files.iter().find(|(name, _)| *name == address)?;
    Some(found.1)
}

fn dress(headers: &mut HeaderMap, kind: &'static str, kept: &'static str) {
    for (name, value) in [
        (header::CONTENT_TYPE, kind),
        (header::CACHE_CONTROL, kept),
        (header::CONTENT_SECURITY_POLICY, POLICY.trim_end()),
    ] {
        headers.insert(name, HeaderValue::from_static(value));
    }
}

fn kind(address: &str) -> &'static str {
    match address.rsplit('.').next() {
        Some("html") => "text/html; charset=utf-8",
        Some("js") => "text/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("woff2") => "font/woff2",
        _ => "application/octet-stream",
    }
}
