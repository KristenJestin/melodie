//! What the server answers when it refuses or fails: `application/problem+json` (RFC 9457), with a
//! `code` that never changes for the programs and a title for the people.

use axum::Json;
use axum::http::{HeaderValue, StatusCode, header};
use axum::response::{IntoResponse, Response};
use serde::{Serialize, Serializer};
use utoipa::ToSchema;

pub const CONTENT_TYPE: &str = "application/problem+json";

/// The stable name of an error, for the programs.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Code {
    Unauthorized,
    NotAllowed,
    NotFound,
    CursorExpired,
    HistoryChanged,
    DeviceOffline,
    TransferFailed,
    ClientTooOld,
    TooManyRequests,
    TooLarge,
    ReadOnly,
    Invalid,
    Unavailable,
    Internal,
}

/// An error, as the server answers it.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, ToSchema)]
pub struct Problem {
    /// For a person: it may change.
    title: &'static str,
    #[serde(serialize_with = "as_number")]
    #[schema(value_type = u16)]
    status: StatusCode,
    code: Code,
}

fn as_number<S: Serializer>(status: &StatusCode, serializer: S) -> Result<S::Ok, S::Error> {
    serializer.serialize_u16(status.as_u16())
}

impl Problem {
    pub const UNAUTHORIZED: Problem = Problem::new(
        StatusCode::UNAUTHORIZED,
        Code::Unauthorized,
        "Sign in to do this",
    );
    pub const NOT_ALLOWED: Problem = Problem::new(
        StatusCode::FORBIDDEN,
        Code::NotAllowed,
        "This account may not do this",
    );
    pub const NOT_FOUND: Problem = Problem::new(
        StatusCode::NOT_FOUND,
        Code::NotFound,
        "There is nothing at this address",
    );
    /// The address exists, not for this method.
    pub const NO_SUCH_METHOD: Problem = Problem::new(
        StatusCode::METHOD_NOT_ALLOWED,
        Code::NotFound,
        "This address does not answer this method",
    );
    pub const TOO_LARGE: Problem = Problem::new(
        StatusCode::PAYLOAD_TOO_LARGE,
        Code::TooLarge,
        "This request is larger than 1 MB",
    );
    pub const INVALID: Problem = Problem::new(
        StatusCode::BAD_REQUEST,
        Code::Invalid,
        "This request cannot be read",
    );
    pub const UNAVAILABLE: Problem = Problem::new(
        StatusCode::SERVICE_UNAVAILABLE,
        Code::Unavailable,
        "The server cannot answer now",
    );
    pub const INTERNAL: Problem = Problem::new(
        StatusCode::INTERNAL_SERVER_ERROR,
        Code::Internal,
        "The server failed",
    );

    pub const fn new(status: StatusCode, code: Code, title: &'static str) -> Problem {
        Problem {
            title,
            status,
            code,
        }
    }

    /// The problem of an error answered without one, by a library: what it says stays out of the
    /// answer.
    pub fn of(status: StatusCode) -> Problem {
        match status {
            StatusCode::UNAUTHORIZED => Problem::UNAUTHORIZED,
            StatusCode::FORBIDDEN => Problem::NOT_ALLOWED,
            StatusCode::NOT_FOUND => Problem::NOT_FOUND,
            StatusCode::METHOD_NOT_ALLOWED => Problem::NO_SUCH_METHOD,
            StatusCode::PAYLOAD_TOO_LARGE => Problem::TOO_LARGE,
            StatusCode::SERVICE_UNAVAILABLE => Problem::UNAVAILABLE,
            status if status.is_client_error() => Problem::INVALID,
            _ => Problem::INTERNAL,
        }
    }
}

impl IntoResponse for Problem {
    fn into_response(self) -> Response {
        let mut response = (self.status, Json(self)).into_response();
        let headers = response.headers_mut();
        headers.insert(header::CONTENT_TYPE, HeaderValue::from_static(CONTENT_TYPE));
        if self.status == StatusCode::UNAUTHORIZED {
            headers.insert(header::WWW_AUTHENTICATE, HeaderValue::from_static("Bearer"));
        }
        response
    }
}
