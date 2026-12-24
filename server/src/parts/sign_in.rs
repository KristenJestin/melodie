//! The sign-in and the accounts. Nobody gets in yet.

use std::pin::Pin;

use axum::http::request::Parts;

use super::Part;
use crate::access::{Account, SignIn};
use crate::problem::Problem;

pub fn part() -> Part {
    Part::default()
}

/// The sign-in of the built server while there is none: every request comes from nobody.
pub struct Nobody;

impl SignIn for Nobody {
    fn account<'a>(
        &'a self,
        _: &'a Parts,
    ) -> Pin<Box<dyn Future<Output = Result<Option<Account>, Problem>> + Send + 'a>> {
        Box::pin(async { Ok(None) })
    }
}
