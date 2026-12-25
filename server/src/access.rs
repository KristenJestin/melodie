//! Who may call what. A route is closed to everybody until it says who may call it, in the same words
//! that describe it in `openapi.json`:
//!
//! | In `#[utoipa::path(…)]` | Who gets in |
//! |---|---|
//! | `security(())` | anyone, without signing in |
//! | `security(("provider" = []))` | who just signed in at the login provider: the handler checks the token, and uses it up |
//! | `security(("account" = []))` | any account |
//! | `security(("account" = ["admin"]))` | an `admin` |
//! | nothing, or anything else | nobody |
//!
//! Under `/v1/admin/`, only an `admin` gets in, whatever the route says.

use std::collections::HashMap;
use std::pin::Pin;
use std::sync::Arc;

use axum::extract::{FromRequestParts, MatchedPath, Request, State};
use axum::http::Method;
use axum::http::request::Parts;
use axum::middleware::Next;
use axum::response::{IntoResponse, Response};
use serde_json::{Value, json};
use utoipa::openapi::OpenApi;
use uuid::Uuid;

use crate::parts::App;
use crate::problem::Problem;

const ADMIN: &str = "/v1/admin/";

#[derive(Debug, Clone, Copy, PartialEq, Eq, serde::Serialize, utoipa::ToSchema)]
#[serde(rename_all = "snake_case")]
pub enum Role {
    Admin,
    Listener,
}

/// The account a request comes from. A handler takes it as an argument.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Account {
    pub id: Uuid,
    pub role: Role,
    /// The device of this account it comes from.
    pub device: Uuid,
}

impl<S: Sync> FromRequestParts<S> for Account {
    type Rejection = Problem;

    async fn from_request_parts(parts: &mut Parts, _: &S) -> Result<Account, Problem> {
        parts
            .extensions
            .get::<Account>()
            .copied()
            .ok_or(Problem::UNAUTHORIZED)
    }
}

/// What tells from which account a request comes. The built server has one, `parts::sign_in`.
pub trait SignIn: Send + Sync {
    /// `None`: from no account.
    fn account<'a>(
        &'a self,
        app: &'a App,
        request: &'a Parts,
    ) -> Pin<Box<dyn Future<Output = Result<Option<Account>, Problem>> + Send + 'a>>;
}

/// Who may call a route.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Access {
    Anyone,
    /// Nobody was checked yet: the handler does it.
    Provider,
    Account,
    Admin,
}

impl Access {
    /// What an operation of the OpenAPI document says. `None`: it does not say, nobody gets in.
    fn declared(operation: &Value) -> Option<Access> {
        let security = operation.get("security")?;
        [
            (json!([{}]), Access::Anyone),
            (json!([{"provider": []}]), Access::Provider),
            (json!([{"account": []}]), Access::Account),
            (json!([{"account": ["admin"]}]), Access::Admin),
        ]
        .into_iter()
        .find_map(|(said, access)| (*security == said).then_some(access))
    }
}

/// Who may call each route, read from the OpenAPI document of the routes.
#[derive(Debug)]
pub struct Rules(HashMap<(String, String), Access>);

impl Rules {
    pub fn read(openapi: &OpenApi) -> Rules {
        let document = serde_json::to_value(openapi).expect("an OpenAPI document is JSON");
        let mut rules = HashMap::new();
        for (path, operations) in document["paths"].as_object().into_iter().flatten() {
            for (method, operation) in operations.as_object().into_iter().flatten() {
                if let Some(access) = Access::declared(operation) {
                    let access = if path.starts_with(ADMIN) {
                        Access::Admin
                    } else {
                        access
                    };
                    rules.insert((method.to_uppercase(), path.clone()), access);
                }
            }
        }
        Rules(rules)
    }

    /// `None`: nobody.
    pub fn access(&self, method: &Method, route: &str) -> Option<Access> {
        self.0.get(&(method.to_string(), route.to_owned())).copied()
    }
}

#[derive(Clone)]
pub struct Gate {
    pub app: App,
    pub rules: Arc<Rules>,
    pub sign_in: Arc<dyn SignIn>,
}

/// In front of every route: lets in who the route names, with their account.
pub async fn gate(State(gate): State<Gate>, request: Request, next: Next) -> Response {
    let route = request.extensions().get::<MatchedPath>();
    let Some(access) = route.and_then(|route| gate.rules.access(request.method(), route.as_str()))
    else {
        tracing::error!("this route does not say who may call it: it is refused to everybody");
        return Problem::UNAUTHORIZED.into_response();
    };
    if matches!(access, Access::Anyone | Access::Provider) {
        return next.run(request).await;
    }
    let (mut parts, body) = request.into_parts();
    let account = match gate.sign_in.account(&gate.app, &parts).await {
        Ok(Some(account)) => account,
        Ok(None) => return Problem::UNAUTHORIZED.into_response(),
        Err(problem) => return problem.into_response(),
    };
    if access == Access::Admin && account.role != Role::Admin {
        return Problem::NOT_ALLOWED.into_response();
    }
    parts.extensions.insert(account);
    next.run(Request::from_parts(parts, body)).await
}
