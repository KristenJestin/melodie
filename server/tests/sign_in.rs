//! The sign-in, by the built server and a login provider of the tests' own (`common::provider`). What a
//! real provider does is checked by `deploy/test/page.sh`.

mod common;

use std::collections::HashMap;
use std::net::SocketAddr;
use std::time::{Duration, Instant};

use base64::Engine;
use base64::prelude::BASE64_URL_SAFE_NO_PAD;
use common::postgres::Database;
use common::program::{Program, answer, send};
use common::provider::{ACCESS, CLIENT, Provider, REFRESH, now, unsigned};
use melodie_server::parts::App;
use melodie_server::parts::jobs::{Batch, Job};
use melodie_server::parts::sign_in::Forget;
use serde_json::{Value, json};
use sqlx::postgres::PgPoolOptions;
use url::Url;
use uuid::Uuid;

const ORIGIN: &str = "https://music.example.test";
const FIRST: &str = "first@example.test";
const SECOND: &str = "second@example.test";
/// Only an `admin` gets this one.
const RESERVED: &str = "/v1/admin/jobs";

/// The built server, with its database and its provider. At the end of each test, nothing secret that was
/// exchanged may be in its log, which says everything it can.
struct Server {
    program: Program,
    address: SocketAddr,
    database: Database,
    provider: Provider,
    secrets: Vec<String>,
}

struct Reply {
    status: u16,
    headers: Vec<(String, String)>,
    body: String,
}

impl Reply {
    fn read(answer: &str) -> Reply {
        let (head, body) = answer.split_once("\r\n\r\n").expect("an answer");
        let mut lines = head.lines();
        let status = lines.next().unwrap().split(' ').nth(1).unwrap();
        Reply {
            status: status.parse().unwrap(),
            headers: lines
                .filter_map(|line| line.split_once(": "))
                .map(|(name, value)| (name.to_lowercase(), value.to_owned()))
                .collect(),
            body: body.to_owned(),
        }
    }

    #[track_caller]
    fn json(&self) -> Value {
        serde_json::from_str(&self.body).unwrap_or_else(|_| panic!("not JSON: {}", self.body))
    }

    fn header(&self, name: &str) -> Option<&str> {
        let mut found = self.headers.iter().filter(|(header, _)| header == name);
        found.next().map(|(_, value)| value.as_str())
    }

    /// The cookie given under this name, with its attributes.
    fn cookie(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .filter(|(header, _)| header == "set-cookie")
            .map(|(_, value)| value.as_str())
            .find(|value| value.starts_with(&format!("{name}=")))
    }

    /// `name=value` of the session given.
    fn session(&self) -> Option<String> {
        let cookie = self.cookie("__Host-melodie")?.split(';').next()?;
        (!cookie.ends_with('=')).then(|| cookie.to_owned())
    }
}

/// A sign-in under way: what the browser holds and what the provider was told.
struct Begun {
    state: String,
    nonce: String,
    challenge: String,
    cookie: String,
}

impl Server {
    async fn start() -> Server {
        let (database, provider) = (Database::empty().await, Provider::start().await);
        Server::start_with(database, provider, &format!("{FIRST}, {SECOND}"))
    }

    fn start_with(database: Database, provider: Provider, accounts: &str) -> Server {
        let variables = [
            ("MELODIE_LOG", "trace"),
            ("MELODIE_PUBLIC_URL", ORIGIN),
            ("MELODIE_LOGIN_ISSUER", provider.issuer.as_str()),
            (
                "MELODIE_LOGIN_AUTHORITIES",
                provider.authorities.path().to_str().unwrap(),
            ),
            ("MELODIE_ACCOUNTS", accounts),
        ];
        let mut program = Program::start(&database, &variables);
        let address = program.address();
        Server {
            program,
            address,
            database,
            provider,
            secrets: vec![ACCESS.to_owned(), REFRESH.to_owned()],
        }
    }

    fn ask(&self, request: &str, headers: &[(&str, &str)]) -> Reply {
        self.send(request, headers, None)
    }

    /// What this session may do.
    fn with_session(&self, request: &str, session: &str) -> u16 {
        self.ask(request, &[("cookie", session)]).status
    }

    /// The same with a key, or with what a request says in its place.
    fn with_key(&self, request: &str, key: &str) -> u16 {
        self.by_key(request, key, None).status
    }

    fn by_key(&self, request: &str, key: &str, body: Option<&Value>) -> Reply {
        let bearer = format!("Bearer {key}");
        self.send(request, &[("authorization", &bearer)], body)
    }

    fn send(&self, request: &str, headers: &[(&str, &str)], body: Option<&Value>) -> Reply {
        let mut said: String = headers
            .iter()
            .map(|(name, value)| format!("{name}: {value}\r\n"))
            .collect();
        if let Some(body) = body {
            let body = body.to_string();
            said += "content-type: application/json\r\n";
            said += &format!("content-length: {}\r\n\r\n{body}", body.len() + 2);
        }
        Reply::read(&answer(send(self.address, request, &said)))
    }

    /// An application presents the access token it got from the provider.
    fn registers(&mut self, token: &str) -> Reply {
        self.secrets.push(token.to_owned());
        let new = json!({"name": "An invented computer", "kind": "computer"});
        let reply = self.by_key("POST /v1/devices", token, Some(&new));
        if reply.status == 201 {
            self.secrets
                .push(reply.json()["key"].as_str().unwrap().to_owned());
        }
        reply
    }

    /// What an application gets with this access token: a key that opens the API, or a refusal.
    fn with_token(&mut self, token: &str) -> u16 {
        let reply = self.registers(token);
        match reply.status {
            201 => {
                let said = reply.json();
                self.with_key(&format!("GET {RESERVED}"), said["key"].as_str().unwrap())
            }
            status => status,
        }
    }

    fn token(&self, subject: &str, email: &str) -> String {
        self.provider
            .sign("at+jwt", &self.provider.person(subject, email))
    }

    /// A new device of this person: its id and its key.
    #[track_caller]
    fn device(&mut self, subject: &str, email: &str) -> (String, String) {
        let token = self.token(subject, email);
        let reply = self.registers(&token);
        assert_eq!(reply.status, 201, "{}", reply.body);
        let said = reply.json();
        let text = |name: &str| said[name].as_str().unwrap().to_owned();
        (text("id"), text("key"))
    }

    /// The devices this one sees.
    #[track_caller]
    fn devices(&self, key: &str) -> Vec<Value> {
        let reply = self.by_key("GET /v1/devices", key, None);
        assert_eq!(reply.status, 200, "{}", reply.body);
        reply.json().as_array().unwrap().clone()
    }

    /// A sign-in begun on a page of Mélodie by a browser that has this session already. The provider is on
    /// another site: the browser keeps its strict cookie to itself when it comes back.
    #[track_caller]
    fn sign_in_again(&mut self, subject: &str, email: &str, session: &str) -> String {
        let begun = self.begin_with(&[("cookie", session)]);
        let mut claims = self.provider.person(subject, email);
        claims["nonce"] = json!(begun.nonce);
        let token = self.provider.sign("JWT", &claims);
        let code = self.provider.grant(&begun.challenge, &token);
        let reply = self.come_back(&code, &begun.state, &begun.cookie);
        reply.session().expect("a session")
    }

    async fn change(&self, sql: &'static str) {
        let mut database = self.database.connect().await;
        sqlx::raw_sql(sql).execute(&mut database).await.unwrap();
    }

    #[track_caller]
    fn begin(&mut self) -> Begun {
        self.begin_with(&[])
    }

    #[track_caller]
    fn begin_with(&mut self, headers: &[(&str, &str)]) -> Begun {
        let reply = self.ask("GET /v1/sign-in", headers);
        assert_eq!(
            reply.status, 303,
            "the browser is not sent to the provider: {}",
            reply.body
        );
        let to = Url::parse(reply.header("location").unwrap()).unwrap();
        assert!(to.as_str().starts_with(&self.provider.issuer), "{to}");
        let said: HashMap<String, String> = to.query_pairs().into_owned().collect();
        assert_eq!(said["response_type"], "code");
        assert_eq!(said["client_id"], CLIENT);
        assert_eq!(said["redirect_uri"], format!("{ORIGIN}/v1/sign-in/return"));
        assert_eq!(said["code_challenge_method"], "S256");
        assert!(said["scope"].split(' ').any(|scope| scope == "openid"));
        let cookie = reply.cookie("__Host-melodie-sign-in").unwrap();
        for attribute in ["HttpOnly", "Secure", "SameSite=Lax", "Path=/"] {
            assert!(cookie.contains(attribute), "{attribute}");
        }
        let begun = Begun {
            state: said["state"].clone(),
            nonce: said["nonce"].clone(),
            challenge: said["code_challenge"].clone(),
            cookie: cookie.split(';').next().unwrap().to_owned(),
        };
        self.secrets
            .extend([begun.state.clone(), begun.nonce.clone()]);
        begun
    }

    /// The browser is back from the provider.
    fn come_back(&mut self, code: &str, state: &str, cookies: &str) -> Reply {
        let request = format!("GET /v1/sign-in/return?code={code}&state={state}");
        let reply = self.ask(&request, &[("cookie", cookies)]);
        self.secrets.push(code.to_owned());
        if let Some(session) = reply.session() {
            let value = session.split_once('=').unwrap().1;
            self.secrets.push(value.to_owned());
        }
        reply
    }

    /// A whole sign-in, whose id token is what `forge` makes of the claims, the nonce already right.
    #[track_caller]
    fn sign_in_as(&mut self, mut claims: Value, forge: Forge) -> Reply {
        let begun = self.begin();
        claims["nonce"] = json!(begun.nonce);
        let token = forge(&self.provider, "JWT", &claims);
        self.secrets.push(token.clone());
        let code = self.provider.grant(&begun.challenge, &token);
        self.come_back(&code, &begun.state, &begun.cookie)
    }

    #[track_caller]
    fn sign_in(&mut self, subject: &str, email: &str) -> String {
        let claims = self.provider.person(subject, email);
        let reply = self.sign_in_as(claims, Provider::sign);
        assert_eq!(reply.status, 303, "{}", reply.body);
        assert_eq!(reply.header("location"), Some("/"));
        reply.session().expect("a session")
    }

    async fn refusals(&self) -> Vec<String> {
        sqlx::query_scalar("select refused from sign_ins where refused is not null order by id")
            .fetch_all(&mut self.database.connect().await)
            .await
            .unwrap()
    }

    /// A token is refused by both doors, the web pages' and the applications', for this reason; the one it
    /// was made from is not.
    #[track_caller]
    fn refuses(&mut self, claims: &Value, forge: Forge) {
        let reply = self.sign_in_as(claims.clone(), forge);
        assert!(
            matches!(reply.status, 401 | 403),
            "{}: {}",
            reply.status,
            reply.body
        );
        assert_eq!(reply.session(), None, "a session was given");
        let token = forge(&self.provider, "at+jwt", claims);
        assert_eq!(self.with_token(&token), reply.status);
    }

    async fn refused_for(&self, reason: &str) {
        let refusals = self.refusals().await;
        assert!(
            !refusals.is_empty() && refusals.iter().all(|refusal| refusal == reason),
            "{refusals:?}"
        );
    }

    /// The control of a refusal: with nothing wrong, the same person gets in by both doors.
    #[track_caller]
    fn lets_the_first_account_in(&mut self) {
        let session = self.sign_in("subject-1", FIRST);
        assert_eq!(self.with_session(&format!("GET {RESERVED}"), &session), 200);
        let claims = self.provider.person("subject-1", FIRST);
        let token = self.provider.sign("at+jwt", &claims);
        assert_eq!(self.with_token(&token), 200);
    }

    /// Stops it, and reads everything it said.
    #[track_caller]
    fn end(self) -> (Database, Provider) {
        self.program.terminate();
        let (status, said) = self.program.end();
        assert!(status.success(), "{said}");
        assert!(said.contains("/v1/sign-in"), "{said}");
        for secret in &self.secrets {
            assert!(!said.contains(secret), "{secret} is in the log:\n{said}");
        }
        (self.database, self.provider)
    }
}

type Forge = fn(&Provider, &str, &Value) -> String;

#[tokio::test(flavor = "multi_thread")]
async fn a_token_with_a_wrong_signature_is_refused() {
    let mut server = Server::start().await;
    let claims = server.provider.person("subject-1", FIRST);
    server.refuses(&claims, Provider::sign_as_a_stranger);
    server.refused_for("signature").await;
    server.lets_the_first_account_in();
    server.end();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_token_of_another_issuer_is_refused() {
    let mut server = Server::start().await;
    let mut claims = server.provider.person("subject-1", FIRST);
    // The same without its final slash is another one too.
    for issuer in [
        "https://login.example.test/auth/v1/",
        server.provider.issuer.clone().trim_end_matches('/'),
    ] {
        claims["iss"] = json!(issuer);
        server.refuses(&claims, Provider::sign);
    }
    server.refused_for("issuer").await;
    server.lets_the_first_account_in();
    server.end();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_token_for_another_audience_is_refused() {
    let mut server = Server::start().await;
    let mut claims = server.provider.person("subject-1", FIRST);
    claims["aud"] = json!(["another-client"]);
    server.refuses(&claims, Provider::sign);
    server.refused_for("audience").await;
    server.lets_the_first_account_in();
    server.end();
}

#[tokio::test(flavor = "multi_thread")]
async fn an_expired_token_is_refused() {
    let mut server = Server::start().await;
    let mut claims = server.provider.person("subject-1", FIRST);
    claims["exp"] = json!(now() - 120);
    server.refuses(&claims, Provider::sign);
    server.refused_for("expired").await;
    server.lets_the_first_account_in();
    server.end();
}

#[tokio::test(flavor = "multi_thread")]
async fn an_account_that_is_not_in_the_configuration_is_refused() {
    let mut server = Server::start().await;
    let claims = server.provider.person("subject-3", "third@example.test");
    server.refuses(&claims, Provider::sign);
    server.refused_for("unknown_account").await;
    server.lets_the_first_account_in();
    server.end();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_token_that_needs_no_signature_is_refused() {
    let mut server = Server::start().await;
    let claims = server.provider.person("subject-1", FIRST);
    server.refuses(&claims, |_, typ, claims| unsigned(typ, claims));
    server.refused_for("token").await;
    server.lets_the_first_account_in();
    server.end();
}

/// Both are signed by the provider for this server: only the access token opens the API.
#[tokio::test(flavor = "multi_thread")]
async fn an_id_token_does_not_open_the_api() {
    let mut server = Server::start().await;
    server.lets_the_first_account_in();
    let claims = server.provider.person("subject-1", FIRST);
    let token = server.provider.sign("JWT", &claims);
    assert_eq!(server.with_token(&token), 401);
    server.end();
}

#[tokio::test(flavor = "multi_thread")]
async fn an_address_the_provider_does_not_say_is_verified_is_refused() {
    let mut server = Server::start().await;
    for said in [json!(false), json!("true"), json!(null)] {
        let mut claims = server.provider.person("subject-1", FIRST);
        claims["email_verified"] = said;
        server.refuses(&claims, Provider::sign);
        claims.as_object_mut().unwrap().remove("email_verified");
        server.refuses(&claims, Provider::sign);
    }
    server.refused_for("address_not_verified").await;
    server.lets_the_first_account_in();
    server.end();
}

#[tokio::test(flavor = "multi_thread")]
async fn an_account_is_not_given_to_another_person_with_the_same_address() {
    let mut server = Server::start().await;
    server.lets_the_first_account_in();
    let claims = server.provider.person("subject-2", FIRST);
    server.refuses(&claims, Provider::sign);
    server.refused_for("address_already_linked").await;

    // The address only counted the first time: the person keeps the account without it.
    let mut claims = server.provider.person("subject-1", "changed@example.test");
    claims["email_verified"] = json!(false);
    let reply = server.sign_in_as(claims.clone(), Provider::sign);
    let session = reply.session().expect("a session");
    assert_eq!(
        server.with_session(&format!("GET {RESERVED}"), &session),
        200
    );
    let token = server.provider.sign("at+jwt", &claims);
    assert_eq!(server.with_token(&token), 200);
    server.end();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_return_with_a_wrong_state_is_refused() {
    let mut server = Server::start().await;
    let begun = server.begin();
    let other = server.begin();
    let mut claims = server.provider.person("subject-1", FIRST);
    claims["nonce"] = json!(begun.nonce);
    let token = server.provider.sign("JWT", &claims);
    let code = server.provider.grant(&begun.challenge, &token);
    for (state, cookies) in [
        // Not the one of this browser, or of a browser that began nothing.
        ("invented", begun.cookie.as_str()),
        (&other.state, &begun.cookie),
        (&begun.state, &other.cookie),
        (&begun.state, "other=1"),
        // The same on both sides, that this server never gave.
        ("invented", "__Host-melodie-sign-in=invented"),
        ("", "__Host-melodie-sign-in="),
    ] {
        let reply = server.come_back(&code, state, cookies);
        assert_eq!(reply.status, 401, "{}", reply.body);
        assert_eq!(reply.session(), None);
    }
    server.refused_for("state").await;
    // Nothing of it was used: the right one still gets in.
    let reply = server.come_back(&code, &begun.state, &begun.cookie);
    assert!(reply.session().is_some(), "{}", reply.body);
    server.end();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_return_with_a_wrong_nonce_is_refused() {
    let mut server = Server::start().await;
    for nonce in [json!("invented"), json!(null)] {
        let begun = server.begin();
        let mut claims = server.provider.person("subject-1", FIRST);
        claims["nonce"] = nonce;
        let token = server.provider.sign("JWT", &claims);
        let code = server.provider.grant(&begun.challenge, &token);
        let reply = server.come_back(&code, &begun.state, &begun.cookie);
        assert_eq!(reply.status, 401, "{}", reply.body);
        assert_eq!(reply.session(), None);
    }
    server.refused_for("nonce").await;
    server.lets_the_first_account_in();
    server.end();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_return_played_twice_is_refused() {
    let mut server = Server::start().await;
    let begun = server.begin();
    let mut claims = server.provider.person("subject-1", FIRST);
    claims["nonce"] = json!(begun.nonce);
    let token = server.provider.sign("JWT", &claims);
    let code = server.provider.grant(&begun.challenge, &token);
    let first = server.come_back(&code, &begun.state, &begun.cookie);
    assert!(first.session().is_some(), "{}", first.body);
    // Even if the provider gave a token again.
    let again = server.provider.grant(&begun.challenge, &token);
    for code in [&code, &again] {
        let reply = server.come_back(code, &begun.state, &begun.cookie);
        assert_eq!(reply.status, 401, "{}", reply.body);
        assert_eq!(reply.session(), None);
    }
    server.refused_for("state").await;
    server.end();
}

#[tokio::test(flavor = "multi_thread")]
async fn the_cookie_is_strict_and_another_one_at_each_sign_in() {
    let mut server = Server::start().await;
    let claims = server.provider.person("subject-1", FIRST);
    let reply = server.sign_in_as(claims.clone(), Provider::sign);
    let cookie = reply.cookie("__Host-melodie").expect("a session");
    for attribute in ["HttpOnly", "Secure", "SameSite=Strict", "Path=/"] {
        assert!(cookie.contains(attribute), "{attribute} is missing");
    }
    assert!(!cookie.contains("Domain"));
    let old = reply.session().unwrap();

    // Again from the same browser, which sends the session it has.
    let begun = server.begin();
    let mut claims = claims;
    claims["nonce"] = json!(begun.nonce);
    let token = server.provider.sign("JWT", &claims);
    let code = server.provider.grant(&begun.challenge, &token);
    let cookies = format!("{}; {old}", begun.cookie);
    let new = server.come_back(&code, &begun.state, &cookies).session();
    let new = new.expect("a session");
    assert!(new != old, "the session kept its id");
    let request = format!("GET {RESERVED}");
    assert_eq!(server.with_session(&request, &new), 200);
    assert_eq!(server.with_session(&request, &old), 401);

    // One chosen by somebody else is not taken over.
    let begun = server.begin();
    claims["nonce"] = json!(begun.nonce);
    let token = server.provider.sign("JWT", &claims);
    let code = server.provider.grant(&begun.challenge, &token);
    let planted = "__Host-melodie=AAAAAAAAAAAAAAAAAAAAAA";
    let cookies = format!("{}; {planted}", begun.cookie);
    let reply = server.come_back(&code, &begun.state, &cookies);
    assert_ne!(reply.session().expect("a session"), planted);
    assert_eq!(server.with_session(&request, planted), 401);
    server.end();
}

#[tokio::test(flavor = "multi_thread")]
async fn after_a_sign_out_the_old_cookie_is_refused() {
    let mut server = Server::start().await;
    let session = server.sign_in("subject-1", FIRST);
    let other = server.sign_in("subject-1", FIRST);
    let headers = [("cookie", session.as_str()), ("origin", ORIGIN)];
    let reply = server.ask("POST /v1/sign-out", &headers);
    assert_eq!(reply.status, 204, "{}", reply.body);
    // The browser only takes back a `__Host-` cookie with the attributes it came with.
    let taken_back = reply.headers.iter().any(|(name, value)| {
        name == "set-cookie"
            && value.starts_with("__Host-melodie=;")
            && ["Max-Age=0", "Secure", "Path=/"]
                .iter()
                .all(|attribute| value.contains(attribute))
    });
    assert!(taken_back, "the browser keeps its cookie");
    let request = format!("GET {RESERVED}");
    assert_eq!(server.with_session(&request, &session), 401);
    assert_eq!(server.with_session(&request, &other), 200, "another device");
    server.end();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_change_asked_from_another_origin_is_refused() {
    let mut server = Server::start().await;
    let session = server.sign_in("subject-1", FIRST);
    let request = format!("GET {RESERVED}");
    for origin in [
        Some("https://elsewhere.example.test"),
        Some("http://music.example.test"),
        Some("https://music.example.test:8443"),
        Some("null"),
        None,
    ] {
        let mut headers = vec![("cookie", session.as_str())];
        headers.extend(origin.map(|origin| ("origin", origin)));
        let reply = server.ask("POST /v1/sign-out", &headers);
        assert_eq!(reply.status, 403, "from {origin:?}: {}", reply.body);
        assert!(reply.body.contains("not_allowed"), "{}", reply.body);
        assert_eq!(server.with_session(&request, &session), 200, "{origin:?}");
    }
    let headers = [("cookie", session.as_str()), ("origin", ORIGIN)];
    assert_eq!(server.ask("POST /v1/sign-out", &headers).status, 204);
    server.end();
}

/// A whole sign-in and a sign-out, with everything that can be refused on the way: `end` looks for each
/// secret in what the server said at `trace`.
#[tokio::test(flavor = "multi_thread")]
async fn no_token_in_the_log_at_any_level() {
    let mut server = Server::start().await;
    server.lets_the_first_account_in();
    let claims = server.provider.person("subject-3", "third@example.test");
    server.refuses(&claims, Provider::sign);
    server.refuses(&claims, Provider::sign_as_a_stranger);
    server.refuses(&claims, |_, typ, claims| unsigned(typ, claims));
    // A code the provider does not know, an error it sends, a header cut short.
    let begun = server.begin();
    let reply = server.come_back("invented-unknown-code", &begun.state, &begun.cookie);
    assert_eq!(reply.status, 401, "{}", reply.body);
    let begun = server.begin();
    let request = format!(
        "GET /v1/sign-in/return?error=access_denied&state={}",
        begun.state
    );
    let refused = server.ask(&request, &[("cookie", &begun.cookie)]);
    assert_eq!(refused.status, 401, "{}", refused.body);
    assert_eq!(server.with_token("invented.token"), 401);
    let session = server.sign_in("subject-1", FIRST);
    let headers = [("cookie", session.as_str()), ("origin", ORIGIN)];
    assert_eq!(server.ask("POST /v1/sign-out", &headers).status, 204);
    server.end();
}

#[tokio::test(flavor = "multi_thread")]
async fn the_first_address_of_the_configuration_is_the_admin() {
    let mut server = Server::start().await;
    // The other one comes first.
    let listener = server.sign_in("subject-2", "Second@Example.test");
    let admin = server.sign_in("subject-1", FIRST);
    let request = format!("GET {RESERVED}");
    assert_eq!(server.with_session(&request, &listener), 403);
    assert_eq!(server.with_session(&request, &admin), 200);
    server.end();
}

/// By the restart that reads the new configuration, whatever is still open. The account is not lost.
#[tokio::test(flavor = "multi_thread")]
async fn an_address_taken_out_of_the_configuration_is_refused_at_its_next_request() {
    let mut server = Server::start().await;
    let first = server.sign_in("subject-1", FIRST);
    let second = server.sign_in("subject-2", SECOND);
    let (_, key) = server.device("subject-1", FIRST);
    let request = format!("GET {RESERVED}");
    assert_eq!(server.with_session(&request, &first), 200);
    assert_eq!(server.with_key(&request, &key), 200);

    let (database, provider) = server.end();
    let mut server = Server::start_with(database, provider, SECOND);
    assert_eq!(server.with_session(&request, &first), 401);
    assert_eq!(server.with_key(&request, &key), 401);
    server.refused_for("unknown_account").await;
    // The first of the list from now on.
    assert_eq!(server.with_session(&request, &second), 200);
    server.begin();

    let (database, provider) = server.end();
    let mut server = Server::start_with(database, provider, &format!("{FIRST},{SECOND}"));
    server.begin();
    assert_eq!(server.with_session(&request, &first), 200);
    assert_eq!(server.with_key(&request, &key), 200);
    server.end();
}

/// Its certificate is checked: the authority of the tests is one nobody else knows.
#[tokio::test(flavor = "multi_thread")]
async fn a_provider_whose_authority_is_not_trusted_is_not_asked() {
    let (database, provider) = (Database::empty().await, Provider::start().await);
    std::fs::remove_file(provider.authorities.path().join("invented.crt")).unwrap();
    let mut server = Server::start_with(database, provider, FIRST);
    let reply = server.ask("GET /v1/sign-in", &[]);
    assert_eq!(reply.status, 503, "{}", reply.body);
    assert!(reply.body.contains("unavailable"), "{}", reply.body);
    // Nobody is told to sign in again because the provider is out of reach.
    let claims = server.provider.person("subject-1", FIRST);
    let token = server.provider.sign("at+jwt", &claims);
    assert_eq!(server.with_token(&token), 503);
    server.end();
}

/// A key the server does not know is a wrong one only if the provider was asked about it. Until then the
/// application has to try again, not to sign in again.
#[tokio::test(flavor = "multi_thread")]
async fn a_new_key_is_not_refused_while_the_provider_cannot_be_asked() {
    // The time the server leaves between two questions, and a little more.
    let pause = Duration::from_millis(5500);
    let mut server = Server::start().await;
    server.lets_the_first_account_in();
    let claims = server.provider.person("subject-1", FIRST);
    server.provider.change_key();
    let token = server.provider.sign("at+jwt", &claims);
    let authority = server.provider.authorities.path().join("invented.crt");
    let certificate = std::fs::read(&authority).unwrap();
    std::fs::remove_file(&authority).unwrap();
    assert_eq!(server.with_token(&token), 503, "asked a moment ago");
    tokio::time::sleep(pause).await;
    assert_eq!(server.with_token(&token), 503, "out of reach");
    assert_eq!(server.refusals().await, [""; 0]);

    // It answers again: it does not know this key, and then it does.
    std::fs::write(&authority, certificate).unwrap();
    tokio::time::sleep(pause).await;
    assert_eq!(server.with_token(&token), 401);
    server.refused_for("signature").await;
    server.provider.publish_its_key();
    tokio::time::sleep(pause).await;
    assert_eq!(server.with_token(&token), 200);
    server.end();
}

#[tokio::test(flavor = "multi_thread")]
async fn info_says_where_to_sign_in() {
    let mut server = Server::start().await;
    let info: Value = serde_json::from_str(&server.ask("GET /v1/info", &[]).body).unwrap();
    let login = json!({"issuer": server.provider.issuer, "client_id": CLIENT});
    assert_eq!(info["login"], login);
    server.begin();
    server.end();
}

/// Every answer, an error too. A part that needs less strict ones says its own.
#[tokio::test(flavor = "multi_thread")]
async fn the_headers_are_strict() {
    let mut server = Server::start().await;
    for request in ["GET /v1/info", "GET /v1/nothing", "GET /v1/sign-in"] {
        let reply = server.ask(request, &[]);
        let policy = reply.header("content-security-policy").unwrap_or_default();
        assert!(
            policy.contains("default-src 'none'") && policy.contains("frame-ancestors 'none'"),
            "{request}: {policy}"
        );
        assert_eq!(reply.header("x-content-type-options"), Some("nosniff"));
        assert_eq!(reply.header("referrer-policy"), Some("same-origin"));
        assert_eq!(reply.header("cache-control"), Some("no-store"));
        assert_eq!(reply.header("access-control-allow-origin"), None);
    }
    server.begin();
    server.end();
}

/// Each sign-in, and each reason to refuse one, with its date.
#[tokio::test(flavor = "multi_thread")]
async fn sign_ins_and_refusals_are_kept() {
    let mut server = Server::start().await;
    server.sign_in("subject-1", FIRST);
    server.sign_in("subject-1", FIRST);
    let claims = server.provider.person("subject-3", "third@example.test");
    // Played again and again, one refusal does not fill the database.
    for _ in 0..3 {
        server.sign_in_as(claims.clone(), Provider::sign);
    }
    let mut database = server.database.connect().await;
    let kept: Vec<(Option<String>, Option<String>, bool)> = sqlx::query_as(
        "select email, refused, account is not null from sign_ins where at > now() - interval '1 minute' order by id",
    )
    .fetch_all(&mut database)
    .await
    .unwrap();
    let signed_in = (Some(FIRST.to_owned()), None, true);
    let refused = (
        Some("third@example.test".to_owned()),
        Some("unknown_account".to_owned()),
        false,
    );
    assert_eq!(kept, [signed_in.clone(), signed_in, refused]);
    server.end();
}

/// By batches: there is more to delete here than one takes. The server is stopped, it would do it too.
#[tokio::test(flavor = "multi_thread")]
async fn sign_ins_and_refusals_are_forgotten_after_90_days() {
    let mut server = Server::start().await;
    let session = server.sign_in("subject-1", FIRST);
    let ended = server.sign_in("subject-1", FIRST);
    server.begin();
    let (kept, provider) = server.end();
    let mut database = kept.connect().await;
    sqlx::raw_sql(
        "insert into sign_ins (at, refused)
             select now() - interval '91 days', 'old' from generate_series(1, 2500);
         insert into sign_ins (at, refused) values (now() - interval '89 days', 'recent');
         insert into sign_ins_begun (state, nonce, verifier, at) values ('old', '', '', now() - interval '11 minutes');
         update sessions set expires_at = now() - interval '1 second'
             where id = (select id from sessions order by expires_at desc, ctid desc limit 1);",
    )
    .execute(&mut database)
    .await
    .unwrap();
    let app = App {
        database: PgPoolOptions::new()
            .connect_with(kept.options())
            .await
            .unwrap(),
        history: Uuid::nil(),
        login: None,
        music: None,
    };
    let mut job = Forget::default();
    let mut batches = 0;
    while job.batch(&app).await.unwrap() != Batch::Done {
        batches += 1;
    }
    assert_eq!(batches, 3);
    let left: Vec<Option<String>> = sqlx::query_scalar("select refused from sign_ins order by at")
        .fetch_all(&mut database)
        .await
        .unwrap();
    assert_eq!(left, [Some("recent".to_owned()), None, None]);
    let left: (i64, i64) = sqlx::query_as(
        "select (select count(*) from sessions), (select count(*) from sign_ins_begun)",
    )
    .fetch_one(&mut database)
    .await
    .unwrap();
    assert_eq!(left, (1, 1), "the session and the sign-in under way");
    let mut server = Server::start_with(kept, provider, FIRST);
    server.begin();
    let request = format!("GET {RESERVED}");
    let mut open = [
        server.with_session(&request, &session),
        server.with_session(&request, &ended),
    ];
    open.sort();
    assert_eq!(open, [200, 401]);
    server.end();
}

#[tokio::test(flavor = "multi_thread")]
async fn the_server_forgets_by_itself() {
    let mut server = Server::start().await;
    server.sign_in("subject-1", FIRST);
    server.begin();
    let (kept, provider) = server.end();
    let mut database = kept.connect().await;
    sqlx::raw_sql(
        "update sign_ins set at = now() - interval '91 days';
         update sessions set expires_at = now() - interval '1 second';
         update sign_ins_begun set at = now() - interval '11 minutes';",
    )
    .execute(&mut database)
    .await
    .unwrap();
    let server = Server::start_with(kept, provider, FIRST);
    let started = Instant::now();
    loop {
        let left: (i64, i64, i64) = sqlx::query_as(
            "select (select count(*) from sign_ins), (select count(*) from sessions),
                    (select count(*) from sign_ins_begun)",
        )
        .fetch_one(&mut database)
        .await
        .unwrap();
        if left == (0, 0, 0) {
            break;
        }
        assert!(started.elapsed().as_secs() < 20, "still there: {left:?}");
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    drop(server);
}

#[tokio::test(flavor = "multi_thread")]
async fn a_page_and_an_application_ask_who_is_signed_in() {
    let mut server = Server::start().await;
    let who = "GET /v1/account";
    assert_eq!(server.ask(who, &[]).status, 401);
    for (subject, email, role) in [
        ("subject-1", FIRST, "admin"),
        ("subject-2", SECOND, "listener"),
    ] {
        let session = server.sign_in(subject, email);
        let (_, key) = server.device(subject, email);
        let bearer = format!("Bearer {key}");
        for header in [
            ("cookie", session.as_str()),
            ("authorization", bearer.as_str()),
        ] {
            let reply = server.ask(who, &[header]);
            assert_eq!(reply.status, 200, "{}", reply.body);
            let said: Value = serde_json::from_str(&reply.body).unwrap();
            assert_eq!(said, json!({"email": email, "role": role}));
        }
    }
    server.end();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_revoked_device_is_refused_at_its_next_request() {
    let mut server = Server::start().await;
    let (lost, lost_key) = server.device("subject-1", FIRST);
    let (_, kept_key) = server.device("subject-1", FIRST);
    let browser = server.sign_in("subject-1", FIRST);
    let request = format!("GET {RESERVED}");
    assert_eq!(server.with_key(&request, &lost_key), 200);

    let address = format!("DELETE /v1/devices/{lost}");
    assert_eq!(server.with_key(&address, &kept_key), 204);
    assert_eq!(server.with_key(&request, &lost_key), 401);
    server.refused_for("device_revoked").await;
    assert_eq!(server.with_key(&request, &kept_key), 200);
    assert_eq!(server.with_session(&request, &browser), 200);
    assert!(
        server
            .devices(&kept_key)
            .iter()
            .all(|one| one["id"] != lost)
    );
    // It is over once.
    assert_eq!(server.with_key(&address, &kept_key), 404);
    server.end();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_revoked_browser_loses_its_session() {
    let mut server = Server::start().await;
    let (_, key) = server.device("subject-1", FIRST);
    let lost = server.sign_in("subject-1", FIRST);
    let kept = server.sign_in("subject-1", FIRST);
    let seen = server.ask("GET /v1/devices", &[("cookie", &lost)]).json();
    let seen = seen.as_array().unwrap();
    let own: Vec<&Value> = seen.iter().filter(|one| one["current"] == true).collect();
    assert_eq!((seen.len(), own.len()), (3, 1), "{seen:?}");
    assert_eq!(own[0]["kind"], "web");

    let address = format!("DELETE /v1/devices/{}", own[0]["id"].as_str().unwrap());
    assert_eq!(server.with_key(&address, &key), 204);
    let request = format!("GET {RESERVED}");
    assert_eq!(server.with_session(&request, &lost), 401);
    assert_eq!(server.with_session(&request, &kept), 200);
    assert_eq!(server.with_key(&request, &key), 200);
    server.end();
}

/// Neither seen nor changed, and nothing says that it exists.
#[tokio::test(flavor = "multi_thread")]
async fn a_device_of_another_account_answers_like_one_that_does_not_exist() {
    let mut server = Server::start().await;
    let (theirs, their_key) = server.device("subject-2", SECOND);
    let their_browser = server.sign_in("subject-2", SECOND);
    let (own, key) = server.device("subject-1", FIRST);
    let seen = server.devices(&key);
    assert_eq!(seen.len(), 1, "an admin too sees their own alone: {seen:?}");
    assert_eq!(seen[0]["id"], own);

    let theirs_before = server.devices(&their_key);
    assert_eq!(theirs_before.len(), 2);
    let nobodys = Uuid::now_v7().to_string();
    let name = json!({"name": "Taken"});
    for (method, body) in [("PATCH", Some(&name)), ("DELETE", None)] {
        let missing = server.by_key(&format!("{method} /v1/devices/{nobodys}"), &key, body);
        assert_eq!(missing.status, 404, "{}", missing.body);
        for one in &theirs_before {
            let address = format!("{method} /v1/devices/{}", one["id"].as_str().unwrap());
            let reply = server.by_key(&address, &key, body);
            let said = |reply: &Reply| {
                let mut headers = reply.headers.clone();
                headers.retain(|(name, _)| name != "date");
                (reply.status, headers, reply.body.clone())
            };
            assert_eq!(said(&reply), said(&missing), "{address}");
        }
    }
    let names = |devices: &[Value]| {
        let mut names: Vec<String> = devices
            .iter()
            .map(|one| format!("{} {}", one["id"], one["name"]))
            .collect();
        names.sort();
        names
    };
    assert_eq!(names(&server.devices(&their_key)), names(&theirs_before));
    assert!(theirs_before.iter().any(|one| one["id"] == theirs));
    assert_eq!(server.with_session("GET /v1/account", &their_browser), 200);
    server.end();
}

#[tokio::test(flavor = "multi_thread")]
async fn an_access_token_registers_one_device_once() {
    let mut server = Server::start().await;
    let token = server.token("subject-1", FIRST);
    let first = server.registers(&token);
    assert_eq!(first.status, 201, "{}", first.body);
    let (id, key) = (first.json()["id"].clone(), first.json()["key"].clone());
    let key = key.as_str().unwrap();
    assert_eq!(server.registers(&token).status, 401);
    // Its signature written the other way it can be: the same token.
    let twin = other_signature(&token);
    assert_ne!(twin, token);
    assert_eq!(server.registers(&twin).status, 401);
    assert_eq!(server.devices(key).len(), 1);

    // Once revoked, the device does not come back with the token it still holds.
    let address = format!("DELETE /v1/devices/{}", id.as_str().unwrap());
    assert_eq!(server.with_key(&address, key), 204);
    assert_eq!(server.registers(&token).status, 401);
    server.refused_for("token_used").await;
    // The person does, by a new sign-in.
    server.device("subject-1", FIRST);
    server.begin();
    server.end();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_token_sent_twice_at_once_registers_one_device() {
    let mut server = Server::start().await;
    server.lets_the_first_account_in();
    let token = server.token("subject-1", FIRST);
    server.secrets.push(token.clone());
    let body = json!({"name": "An invented phone", "kind": "phone"}).to_string();
    let headers = format!(
        "authorization: Bearer {token}\r\ncontent-type: application/json\r\ncontent-length: {}\r\n\r\n{body}",
        body.len() + 2
    );
    let sent: Vec<_> = (0..6)
        .map(|_| send(server.address, "POST /v1/devices", &headers))
        .collect();
    let mut got = Vec::new();
    for stream in sent {
        let reply = Reply::read(&answer(stream));
        if reply.status == 201 {
            let key = reply.json()["key"].as_str().unwrap().to_owned();
            server.secrets.push(key);
        }
        got.push(reply.status);
    }
    got.sort();
    assert_eq!(got, [201, 401, 401, 401, 401, 401]);
    server.end();
}

/// And a key registers nothing.
#[tokio::test(flavor = "multi_thread")]
async fn an_access_token_opens_no_other_route() {
    let mut server = Server::start().await;
    let (id, key) = server.device("subject-1", FIRST);
    let token = server.token("subject-1", FIRST);
    let name = json!({"name": "Taken"});
    for (request, body) in [
        ("GET /v1/account".to_owned(), None),
        (format!("GET {RESERVED}"), None),
        ("GET /v1/devices".to_owned(), None),
        (format!("PATCH /v1/devices/{id}"), Some(&name)),
        (format!("DELETE /v1/devices/{id}"), None),
        ("POST /v1/sign-out".to_owned(), None),
    ] {
        let reply = server.by_key(&request, &token, body);
        assert_eq!(reply.status, 401, "{request}: {}", reply.body);
    }
    assert_eq!(server.registers(&key).status, 401);
    // It was good, and still is.
    assert_eq!(server.registers(&token).status, 201);
    server.begin();
    server.end();
}

#[tokio::test(flavor = "multi_thread")]
async fn the_key_is_shown_once_and_only_its_hash_is_kept() {
    let mut server = Server::start().await;
    let (_, key) = server.device("subject-1", FIRST);
    // 256 bits, 6 by character.
    assert_eq!(key.len(), 43);
    let seen = server.by_key("GET /v1/devices", &key, None).body;
    assert!(!seen.contains(&key) && !seen.contains("key"), "{seen}");
    let mut database = server.database.connect().await;
    let (kept, bytes): (String, i32) =
        sqlx::query_as("select devices::text, length(key) from devices")
            .fetch_one(&mut database)
            .await
            .unwrap();
    assert!(!kept.contains(&key), "the key itself is kept");
    assert_eq!(bytes, 32);
    server.begin();
    server.end();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_device_unused_for_90_days_is_refused() {
    let mut server = Server::start().await;
    let (_, key) = server.device("subject-1", FIRST);
    let request = format!("GET {RESERVED}");
    assert_eq!(server.with_key(&request, &key), 200);
    server
        .change("update devices set last_used_at = now() - interval '89 days', created_at = now() - interval '1 year'")
        .await;
    assert_eq!(server.with_key(&request, &key), 200);
    // This request counts: 90 days start again.
    server
        .change("update devices set last_used_at = last_used_at - interval '89 days'")
        .await;
    assert_eq!(server.with_key(&request, &key), 200);
    server
        .change("update devices set last_used_at = now() - interval '90 days'")
        .await;
    assert_eq!(server.with_key(&request, &key), 401);
    server.refused_for("device_unused").await;

    // One that registered and never came, which is what a lost answer leaves.
    let (_, key) = server.device("subject-1", FIRST);
    server
        .change(
            "update devices set created_at = now() - interval '90 days' where last_used_at is null",
        )
        .await;
    assert_eq!(server.with_key(&request, &key), 401);
    server.begin();
    server.end();
}

#[tokio::test(flavor = "multi_thread")]
async fn the_last_use_is_written_once_an_hour_at_most() {
    let mut server = Server::start().await;
    let (_, key) = server.device("subject-1", FIRST);
    let mut database = server.database.connect().await;
    assert!(server.devices(&key)[0]["last_used_at"].is_i64());
    for (minutes, written) in [(59, false), (61, true)] {
        sqlx::query("update devices set last_used_at = now() - make_interval(mins => $1)")
            .bind(minutes)
            .execute(&mut database)
            .await
            .unwrap();
        server.devices(&key);
        let recent: bool =
            sqlx::query_scalar("select last_used_at > now() - interval '30 minutes' from devices")
                .fetch_one(&mut database)
                .await
                .unwrap();
        assert_eq!(recent, written, "{minutes} minutes later");
    }
    server.begin();
    server.end();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_browser_that_ended_leaves_the_list() {
    let mut server = Server::start().await;
    let (_, key) = server.device("subject-1", FIRST);
    let browsers = |server: &Server| {
        let mut seen = server.devices(&key);
        seen.retain(|one| one["kind"] == "web");
        seen.len()
    };
    let mut session = server.sign_in("subject-1", FIRST);
    for _ in 0..3 {
        session = server.sign_in_again("subject-1", FIRST, &session);
        assert_eq!(browsers(&server), 1, "the same browser signs in again");
    }
    let begun = server.begin_with(&[("cookie", &session)]);
    let refused = server.come_back("invented", &begun.state, &begun.cookie);
    assert_eq!(refused.status, 401);
    assert_eq!(
        server.with_session("GET /v1/account", &session),
        200,
        "a sign-in that fails ends nothing"
    );
    let headers = [("cookie", session.as_str()), ("origin", ORIGIN)];
    assert_eq!(server.ask("POST /v1/sign-out", &headers).status, 204);
    assert_eq!(browsers(&server), 0, "it signed out");
    server.sign_in("subject-1", FIRST);
    assert_eq!(browsers(&server), 1);
    server
        .change("update sessions set expires_at = now() - interval '1 second'")
        .await;
    assert_eq!(browsers(&server), 0, "its 7 days are over");
    server.end();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_browser_is_named_by_its_program_and_its_system() {
    let mut server = Server::start().await;
    let (_, key) = server.device("subject-1", FIRST);
    for (agent, name) in [
        (
            "Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0",
            "Firefox, Linux",
        ),
        (
            "Mozilla/5.0 (Windows NT 10.0) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36 Edg/140.0",
            "Edge, Windows",
        ),
        (
            "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1 Version/18.0 Mobile Safari/604.1",
            "Safari, iPhone",
        ),
        ("<b>invented</b>", "Web"),
    ] {
        let begun = server.begin();
        let mut claims = server.provider.person("subject-1", FIRST);
        claims["nonce"] = json!(begun.nonce);
        let token = server.provider.sign("JWT", &claims);
        let code = server.provider.grant(&begun.challenge, &token);
        let request = format!("GET /v1/sign-in/return?code={code}&state={}", begun.state);
        let headers = [("cookie", begun.cookie.as_str()), ("user-agent", agent)];
        let session = server.ask(&request, &headers).session();
        server.secrets.push(session.expect("a session"));
        let seen = server.devices(&key);
        assert!(
            seen.iter().any(|one| one["name"] == name),
            "{name}: {seen:?}"
        );
    }
    server.end();
}

#[tokio::test(flavor = "multi_thread")]
async fn a_device_is_renamed() {
    let mut server = Server::start().await;
    let (id, key) = server.device("subject-1", FIRST);
    let (_, other) = server.device("subject-1", FIRST);
    let address = format!("PATCH /v1/devices/{id}");
    let names = |server: &Server| {
        let seen = server.devices(&key);
        let one = seen.iter().find(|one| one["id"] == id).unwrap();
        one["name"].as_str().unwrap().to_owned()
    };
    assert_eq!(names(&server), "An invented computer");
    let longest = "é".repeat(100);
    for (name, kept) in [
        ("  In the kitchen ", "In the kitchen"),
        (&longest, &longest),
    ] {
        let reply = server.by_key(&address, &other, Some(&json!({"name": name})));
        assert_eq!(reply.status, 204, "{}", reply.body);
        assert_eq!(names(&server), kept);
    }
    for wrong in [
        json!({"name": " "}),
        json!({"name": "a".repeat(101)}),
        json!({"name": "two\nlines"}),
        json!({"name": 7}),
        json!({}),
    ] {
        let reply = server.by_key(&address, &key, Some(&wrong));
        assert_eq!(reply.status, 400, "{wrong}: {}", reply.body);
        assert_eq!(names(&server), longest);
    }
    server.begin();
    server.end();
}

/// The person does not sign in again for it.
#[tokio::test(flavor = "multi_thread")]
async fn a_registration_that_cannot_be_read_does_not_use_the_token_up() {
    let mut server = Server::start().await;
    let token = server.token("subject-1", FIRST);
    for wrong in [
        json!({"name": "", "kind": "computer"}),
        json!({"name": "A browser", "kind": "web"}),
        json!({"name": "A lamp", "kind": "lamp"}),
        json!({"name": "No kind"}),
    ] {
        let reply = server.by_key("POST /v1/devices", &token, Some(&wrong));
        assert_eq!(reply.status, 400, "{wrong}: {}", reply.body);
    }
    assert_eq!(server.registers(&token).status, 201);
    server.begin();
    server.end();
}

/// The provider signs in; it is not asked afterwards.
#[tokio::test(flavor = "multi_thread")]
async fn a_device_gets_in_while_the_provider_is_out_of_reach() {
    let mut server = Server::start().await;
    let (_, key) = server.device("subject-1", FIRST);
    let session = server.sign_in("subject-1", FIRST);
    let (database, provider) = server.end();
    std::fs::remove_file(provider.authorities.path().join("invented.crt")).unwrap();
    let server = Server::start_with(database, provider, FIRST);
    let request = format!("GET {RESERVED}");
    assert_eq!(server.ask("GET /v1/sign-in", &[]).status, 503);
    assert_eq!(server.with_key(&request, &key), 200);
    assert_eq!(server.with_session(&request, &session), 200);
    server.end();
}

/// Those that can still get in stay.
#[tokio::test(flavor = "multi_thread")]
async fn devices_that_ended_are_forgotten() {
    let mut server = Server::start().await;
    let (_, key) = server.device("subject-1", FIRST);
    server.sign_in("subject-1", FIRST);
    server.devices(&key);
    let (kept, provider) = server.end();
    let mut database = kept.connect().await;
    sqlx::raw_sql(
        "insert into devices (id, account, name, kind, key, created_at, last_used_at, revoked_at)
             select gen_random_uuid(), accounts.id, one.name, 'computer', one.name::bytea,
                    now() - interval '1 year', now() - one.used * interval '1 day', now() - one.revoked * interval '1 day'
             from accounts, (values ('used 89 days ago', 89, null), ('used 91 days ago', 91, null),
                                    ('revoked 89 days ago', 200, 89), ('revoked 91 days ago', 1, 91))
                            as one (name, used, revoked);
         insert into devices (id, account, name, kind)
             select gen_random_uuid(), id, 'browser that ended', 'web' from accounts;
         insert into sessions (id, device, expires_at)
             select 'ended'::bytea, id, now() - interval '1 second' from devices where name = 'browser that ended';
         insert into tokens_used values ('old', now() - interval '1 second');",
    )
    .execute(&mut database)
    .await
    .unwrap();
    let app = App {
        database: PgPoolOptions::new()
            .connect_with(kept.options())
            .await
            .unwrap(),
        history: Uuid::nil(),
        login: None,
        music: None,
    };
    let mut job = Forget::default();
    while job.batch(&app).await.unwrap() != Batch::Done {}
    let left: Vec<String> =
        sqlx::query_scalar("select name from devices order by convert_to(name, 'UTF8')")
            .fetch_all(&mut database)
            .await
            .unwrap();
    assert_eq!(
        left,
        [
            "An invented computer",
            "Web",
            "revoked 89 days ago",
            "used 89 days ago"
        ]
    );
    let left: (i64, i64) = sqlx::query_as(
        "select (select count(*) from sessions), (select count(*) from tokens_used)",
    )
    .fetch_one(&mut database)
    .await
    .unwrap();
    assert_eq!(left, (1, 1), "the open session, and the token not expired");
    drop(provider);
}

/// The same ES256 token with its other valid signature: `(r, n - s)` in place of `(r, s)`.
fn other_signature(token: &str) -> String {
    /// The order of the curve P-256.
    const N: [u8; 32] = [
        0xff, 0xff, 0xff, 0xff, 0x00, 0x00, 0x00, 0x00, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff, 0xff,
        0xff, 0xbc, 0xe6, 0xfa, 0xad, 0xa7, 0x17, 0x9e, 0x84, 0xf3, 0xb9, 0xca, 0xc2, 0xfc, 0x63,
        0x25, 0x51,
    ];
    let (said, signature) = token.rsplit_once('.').unwrap();
    let mut signature = BASE64_URL_SAFE_NO_PAD.decode(signature).unwrap();
    let mut borrowed = 0;
    for (byte, n) in signature[32..].iter_mut().zip(N).rev() {
        let left = 256 + i32::from(n) - i32::from(*byte) - borrowed;
        *byte = (left % 256) as u8;
        borrowed = i32::from(left < 256);
    }
    format!("{said}.{}", BASE64_URL_SAFE_NO_PAD.encode(signature))
}

/// Before anything deletes them.
#[tokio::test(flavor = "multi_thread")]
async fn a_session_and_a_sign_in_under_way_do_not_last_for_ever() {
    let mut server = Server::start().await;
    let session = server.sign_in("subject-1", FIRST);
    let begun = server.begin();
    let mut claims = server.provider.person("subject-1", FIRST);
    claims["nonce"] = json!(begun.nonce);
    let token = server.provider.sign("JWT", &claims);
    let code = server.provider.grant(&begun.challenge, &token);
    let mut database = server.database.connect().await;
    let days: f64 = sqlx::query_scalar(
        "select (extract(epoch from expires_at - now()) / 86400)::float8 from sessions",
    )
    .fetch_one(&mut database)
    .await
    .unwrap();
    assert!((6.9..=7.0).contains(&days), "{days}");
    sqlx::raw_sql(
        "update sessions set expires_at = now() - interval '1 second';
         update sign_ins_begun set at = now() - interval '11 minutes';",
    )
    .execute(&mut database)
    .await
    .unwrap();
    assert_eq!(
        server.with_session(&format!("GET {RESERVED}"), &session),
        401
    );
    let reply = server.come_back(&code, &begun.state, &begun.cookie);
    assert_eq!(reply.status, 401, "{}", reply.body);
    server.refused_for("state").await;
    server.end();
}
