use reqwest::{header, Client, Response, StatusCode};
use serde::{Deserialize, Serialize};
use std::time::{Duration, Instant, SystemTime};
use tauri::{ipc::Response as IpcResponse, State};
use tokio::sync::Mutex;

#[derive(Debug, Serialize)]
pub struct MarketError {
    status: u16,
    pub message: String,
}

fn error(status: u16, message: impl Into<String>) -> MarketError {
    MarketError {
        status,
        message: message.into(),
    }
}
fn unavailable(_: reqwest::Error) -> MarketError {
    error(
        502,
        "Could not reach the market service. Check your connection and try again.",
    )
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Credentials {
    client_id: String,
    client_secret: String,
}
impl Credentials {
    fn valid(&self) -> bool {
        let printable =
            |s: &str| !s.is_empty() && s.len() <= 512 && s.bytes().all(|b| b.is_ascii_graphic());
        printable(&self.client_id)
            && !self.client_id.contains(':')
            && printable(&self.client_secret)
    }
}

fn vault() -> Result<keyring::Entry, MarketError> {
    keyring::Entry::new("Goblin BI", "Blizzard API")
        .map_err(|_| error(500, "Windows Credential Manager is unavailable."))
}
fn read_saved() -> Result<Option<Credentials>, MarketError> {
    match vault()?.get_password() {
        Ok(data) => serde_json::from_str::<Credentials>(&data)
            .ok()
            .filter(Credentials::valid)
            .map(Some)
            .ok_or_else(|| error(500, "Could not read the saved Blizzard credentials.")),
        Err(keyring::Error::NoEntry) => Ok(None),
        Err(_) => Err(error(500, "Could not read Windows Credential Manager.")),
    }
}

struct Token {
    value: String,
    expires: Instant,
}
struct Account {
    credentials: Option<Credentials>,
    token: Option<Token>,
    warning: String,
    retry_until: Option<Instant>,
}
pub struct Market {
    http: Client,
    account: Mutex<Account>,
}

impl Market {
    pub fn new() -> Result<Self, reqwest::Error> {
        let (credentials, warning) = match read_saved() {
            Ok(value) => (value, String::new()),
            Err(e) => (None, e.message),
        };
        Ok(Self {
            http: Client::builder()
                .redirect(reqwest::redirect::Policy::none())
                .timeout(Duration::from_secs(30))
                .build()?,
            account: Mutex::new(Account {
                credentials,
                token: None,
                warning,
                retry_until: None,
            }),
        })
    }

    async fn login(&self, credentials: &Credentials) -> Result<Token, MarketError> {
        #[derive(Deserialize)]
        struct Grant {
            access_token: String,
            expires_in: u64,
        }
        let response = self
            .http
            .post("https://oauth.battle.net/token")
            .basic_auth(&credentials.client_id, Some(&credentials.client_secret))
            .form(&[("grant_type", "client_credentials")])
            .timeout(Duration::from_secs(12))
            .send()
            .await
            .map_err(unavailable)?;
        if !response.status().is_success() {
            return Err(match response.status().as_u16() {
                400 | 401 | 403 => error(
                    401,
                    "Battle.net declined these credentials. Check the client ID and secret.",
                ),
                429 => error(
                    429,
                    "Battle.net is limiting authentication requests. Try again later.",
                ),
                _ => error(502, "Battle.net authentication is temporarily unavailable."),
            });
        }
        let grant: Grant = response
            .json()
            .await
            .map_err(|_| error(502, "Invalid Battle.net token response."))?;
        if grant.access_token.is_empty() || grant.expires_in == 0 {
            return Err(error(502, "Invalid Battle.net token response."));
        }
        Ok(Token {
            value: grant.access_token,
            expires: Instant::now()
                + Duration::from_secs(grant.expires_in.saturating_sub(60).min(86_400)),
        })
    }

    async fn access_token(&self, rejected: Option<&str>) -> Result<String, MarketError> {
        let mut account = self.account.lock().await;
        if account
            .retry_until
            .is_some_and(|until| until > Instant::now())
        {
            return Err(error(
                429,
                "Blizzard is limiting requests. Try again after the cooldown.",
            ));
        }
        if let Some(token) = &account.token {
            if token.expires > Instant::now() && rejected != Some(&token.value) {
                return Ok(token.value.clone());
            }
        }
        let credentials = account
            .credentials
            .as_ref()
            .ok_or_else(|| error(503, "Set up Blizzard credentials in Market connection."))?;
        let token = self.login(credentials).await?;
        let value = token.value.clone();
        account.token = Some(token);
        Ok(value)
    }

    pub async fn save(&self, credentials: Credentials) -> Result<(), MarketError> {
        if !credentials.valid() {
            return Err(error(400, "Enter a valid Blizzard client ID and secret."));
        }
        let mut account = self.account.lock().await;
        let token = self.login(&credentials).await?;
        let data = serde_json::to_string(&credentials)
            .map_err(|_| error(500, "Could not save credentials."))?;
        vault()?.set_password(&data).map_err(|_| {
            error(
                500,
                "Could not save the Blizzard client in Windows Credential Manager.",
            )
        })?;
        account.credentials = Some(credentials);
        account.token = Some(token);
        account.warning.clear();
        account.retry_until = None;
        Ok(())
    }

    pub async fn import_if_empty(&self, path: &std::ffi::OsStr) -> Result<(), MarketError> {
        if read_saved()?.is_some() {
            return Ok(());
        }
        let bytes =
            std::fs::read(path).map_err(|_| error(400, "Could not open the credential file."))?;
        let credentials =
            serde_json::from_slice(&bytes).map_err(|_| error(400, "Invalid credential file."))?;
        self.save(credentials).await
    }

    async fn check(&self, response: Response) -> Result<Response, MarketError> {
        let status = response.status();
        if status.is_success() {
            return Ok(response);
        }
        if status == StatusCode::TOO_MANY_REQUESTS {
            let after = response
                .headers()
                .get(header::RETRY_AFTER)
                .and_then(|v| v.to_str().ok());
            let seconds = after
                .and_then(|v| {
                    v.parse::<u64>().ok().or_else(|| {
                        httpdate::parse_http_date(v)
                            .ok()?
                            .duration_since(SystemTime::now())
                            .ok()
                            .map(|d| d.as_secs())
                    })
                })
                .unwrap_or(60)
                .clamp(1, 86_400);
            self.account.lock().await.retry_until =
                Some(Instant::now() + Duration::from_secs(seconds));
            return Err(error(
                429,
                format!("Blizzard is limiting requests. Try again after {seconds} seconds."),
            ));
        }
        Err(error(
            status.as_u16(),
            match status.as_u16() {
                401 | 403 => "Blizzard declined the saved credentials.",
                404 => "Blizzard has no document for this ruleset and auction house.",
                _ => "Blizzard could not supply this market document.",
            },
        ))
    }
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CredentialStatus {
    configured: bool,
    local_setup: bool,
    storage_warning: String,
}
#[tauri::command]
pub async fn credential_status(state: State<'_, Market>) -> Result<CredentialStatus, ()> {
    let account = state.account.lock().await;
    Ok(CredentialStatus {
        configured: account.credentials.is_some(),
        local_setup: true,
        storage_warning: account.warning.clone(),
    })
}
#[tauri::command]
pub async fn save_credentials(
    state: State<'_, Market>,
    client_id: String,
    client_secret: String,
) -> Result<(), MarketError> {
    state
        .save(Credentials {
            client_id,
            client_secret,
        })
        .await
}

fn numeric(s: &str) -> bool {
    s.parse::<u32>().is_ok_and(|n| n > 0 && n.to_string() == s)
}
fn allowed_path(path: &str) -> bool {
    let Some(tail) = path.strip_prefix("/data/wow/ruleset/") else {
        return false;
    };
    match tail.split('/').collect::<Vec<_>>().as_slice() {
        ["index"] => true,
        [rule, "auctions", house] => {
            numeric(rule) && (house.is_empty() || *house == "index" || numeric(house))
        }
        [rule, "auctions", house, "commodities"] => numeric(rule) && numeric(house),
        _ => false,
    }
}

#[tauri::command]
pub async fn market_document(
    state: State<'_, Market>,
    region: String,
    path: String,
) -> Result<IpcResponse, MarketError> {
    let locale = match region.as_str() {
        "us" => "en_US",
        "eu" => "en_GB",
        "kr" => "ko_KR",
        "tw" => "zh_TW",
        _ => return Err(error(400, "Unknown market region.")),
    };
    if !allowed_path(&path) {
        return Err(error(400, "Unknown market document."));
    }
    let url = format!("https://{region}.api.blizzard.com{path}?namespace=dynamic-forever-{region}&locale={locale}");
    let send = |token: &str| state.http.get(&url).bearer_auth(token).send();
    let token = state.access_token(None).await?;
    let mut response = send(&token).await.map_err(unavailable)?;
    if response.status() == StatusCode::UNAUTHORIZED {
        response = send(&state.access_token(Some(&token)).await?)
            .await
            .map_err(unavailable)?;
    }
    let response = state.check(response).await?;
    let modified = response
        .headers()
        .get(header::LAST_MODIFIED)
        .and_then(|v| v.to_str().ok());
    // Send large auction books through binary IPC. The shared reader parses and validates the JSON once.
    let mut envelope = br#"{"modified":"#.to_vec();
    serde_json::to_writer(&mut envelope, &modified)
        .map_err(|_| error(502, "Invalid publication date."))?;
    envelope.extend_from_slice(br#","data":"#);
    envelope.extend_from_slice(&response.bytes().await.map_err(unavailable)?);
    envelope.push(b'}');
    Ok(IpcResponse::new(envelope))
}

#[tauri::command]
pub async fn demand_overview(
    state: State<'_, Market>,
    key: String,
) -> Result<IpcResponse, MarketError> {
    if !matches!(key.split('-').collect::<Vec<_>>().as_slice(), ["us" | "eu", "2", house] if numeric(house))
    {
        return Err(error(400, "Unknown demand market."));
    }
    let response = state
        .http
        .get(format!("https://auctionhouse.tk.gg/api/m/{key}"))
        .timeout(Duration::from_secs(6))
        .send()
        .await
        .map_err(unavailable)?
        .error_for_status()
        .map_err(unavailable)?;
    Ok(IpcResponse::new(
        response.bytes().await.map_err(unavailable)?.to_vec(),
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    #[test]
    fn accepts_only_forever_market_documents() {
        for path in [
            "index",
            "2/auctions/",
            "2/auctions/index",
            "2/auctions/111",
            "2/auctions/111/commodities",
        ] {
            assert!(allowed_path(&format!("/data/wow/ruleset/{path}")));
        }
        for path in [
            "https://example.com",
            "/oauth/token",
            "/data/wow/ruleset/2/auctions/111?scope=other",
            "/data/wow/ruleset/../auctions/111",
        ] {
            assert!(!allowed_path(path));
        }
    }
}
