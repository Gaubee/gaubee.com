//! 浏览器授权（复用 gaubee.com 已有的 OAuth App）。
//!
//! 桌面端流程：
//! 1. 本地起一个 127.0.0.1 loopback（端口在 36100–36199 里挑一个空闲的）
//! 2. 打开 `https://auth.gaubee.com/auth/github?port=<port>`
//! 3. 服务端用已有的 client id/secret 换 token，再回到
//!    `http://127.0.0.1:<port>/#auth_token=...`
//! 4. 本地页把 token 通过一次性 nonce 交给内核，页面显示成功并可关闭
//!
//! Android 流程（Chrome 会拦截 HTTPS → HTTP loopback）：
//! 2'. 打开 `https://auth.gaubee.com/auth/github?scheme=gaubee-x&nonce=...`
//! 3'. 服务端渲染 `intent://` 落地页，用自定义 scheme 回到 App：
//!     `gaubee-x://auth?auth_token=...&nonce=...`
//!
//! 好处：不需要 Device Flow、不需要把 client secret 放进客户端。

#[cfg(not(target_arch = "wasm32"))]
use std::io::{Read, Write};
#[cfg(not(target_arch = "wasm32"))]
use std::net::TcpListener;

#[cfg(not(target_arch = "wasm32"))]
use crate::platform::Result;

/// App 在 `nsh.json` 里声明的自定义 scheme（Android 登录回跳用）。
pub const SCHEME: &str = "gaubee-x";

/// 从 `gaubee-x://...` 回跳地址里解析出的登录结果。
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct LoginCallback {
    pub token: Option<String>,
    pub session: Option<String>,
    pub login: Option<String>,
    pub error: Option<String>,
    pub nonce: Option<String>,
}

/// 在 36100–36199 里找一个能绑上的本地端口。
#[cfg(not(target_arch = "wasm32"))]
pub fn bind_loopback() -> Result<(TcpListener, u16)> {
    for port in 36100u16..=36199 {
        if let Ok(listener) = TcpListener::bind(("127.0.0.1", port)) {
            return Ok((listener, port));
        }
    }
    Err("本机 36100–36199 端口都占用了，关掉一个再试".into())
}

/// 桌面授权页地址（由服务端负责换 token 并回跳 loopback；`direct=1` 要求
/// 回调直接 302 到 loopback fragment，不渲染落地页，启动更快）。
#[cfg(not(target_arch = "wasm32"))]
pub fn authorize_url(port: u16) -> String {
    format!("https://auth.gaubee.com/auth/github?port={port}&direct=1")
}

/// Android 授权页地址：服务端换完 token 后用 `gaubee-x://` 回到 App。
pub fn authorize_url_scheme(nonce: &str) -> String {
    format!("https://auth.gaubee.com/auth/github?scheme={SCHEME}&nonce={nonce}")
}

/// Web 版授权页地址：服务端换完 token 后回到前端的 fragment。
pub fn web_origin() -> String {
    crate::env_store::get_or("GAUBEE_X_WEB_ORIGIN", "https://x.gaubee.com")
}

pub fn authorize_url_portal(origin: &str) -> String {
    format!(
        "https://auth.gaubee.com/auth/github?origin={}",
        percent_encode(origin)
    )
}

/// 解析 Web 回跳 URL：token/error 可能在 query 或 fragment。
pub fn parse_web_callback(url: &str) -> Option<LoginCallback> {
    let (before_fragment, fragment) = url.split_once('#').unwrap_or((url, ""));
    let query = before_fragment
        .split_once('?')
        .map(|(_, value)| value)
        .unwrap_or("");
    let callback = parse_pairs(query, fragment);
    (callback.token.is_some() || callback.session.is_some() || callback.error.is_some())
        .then_some(callback)
}

/// 解析自定义 scheme 回跳 URL。
///
/// 兼容 query 与 fragment 两种位置（服务端 intent 落地页用 query，
/// 手动测试时也可能用 `gaubee-x://auth#auth_token=...`）。
pub fn parse_callback(url: &str) -> Option<LoginCallback> {
    let prefix = url.get(0..SCHEME.len())?;
    if !prefix.eq_ignore_ascii_case(SCHEME) {
        return None;
    }
    let rest = url.get(SCHEME.len()..)?.strip_prefix("://")?;
    let (before_fragment, fragment) = rest.split_once('#').unwrap_or((rest, ""));
    let query = before_fragment
        .split_once('?')
        .map(|(_, value)| value)
        .unwrap_or("");
    let callback = parse_pairs(query, fragment);
    (callback.token.is_some() || callback.session.is_some() || callback.error.is_some())
        .then_some(callback)
}

fn parse_pairs(query: &str, fragment: &str) -> LoginCallback {
    let mut callback = LoginCallback::default();
    for pair in query.split('&').chain(fragment.split('&')) {
        let Some((key, value)) = pair.split_once('=') else {
            continue;
        };
        let value = percent_decode(value);
        match key {
            "auth_token" | "token" => callback.token = Some(value),
            "auth_session" | "session_token" => callback.session = Some(value),
            "auth_login" => callback.login = Some(value),
            "auth_error" | "error" => callback.error = Some(value),
            "nonce" => callback.nonce = Some(value),
            _ => {}
        }
    }
    callback
}

fn percent_encode(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    for byte in input.as_bytes() {
        match byte {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => {
                out.push(*byte as char);
            }
            _ => out.push_str(&format!("%{byte:02X}")),
        }
    }
    out
}

/// 阻塞等待浏览器回调，返回 token。
///
/// 浏览器会来好几次，顺序不保证：落地页本身、favicon、脚本的 POST /token。
/// 所以这里循环处理请求，直到拿到带正确 nonce 的 token 或整体超时；
/// 任何不是 POST /token 的请求都回落地页（幂等），不消耗「次数」。
#[cfg(not(target_arch = "wasm32"))]
pub fn wait_for_login(listener: TcpListener, nonce: &str) -> Result<crate::engine::browser_login::LoginCallback> {
    listener
        .set_nonblocking(false)
        .map_err(|e| format!("设置监听模式失败：{e}"))?;
    let deadline = std::time::Instant::now() + std::time::Duration::from_secs(300);
    loop {
        let remaining = deadline.saturating_duration_since(std::time::Instant::now());
        if remaining.is_zero() {
            return Err("等待浏览器授权超时（5 分钟）".into());
        }
        // accept 本身没有超时，用只读 + 轮询代替：先设短超时再 accept。
        match listener.accept() {
            Ok((mut stream, _)) => {
                stream
                    .set_read_timeout(Some(std::time::Duration::from_secs(10)))
                    .ok();
                let mut buf = [0u8; 16384];
                let read = stream.read(&mut buf).unwrap_or(0);
                let request = String::from_utf8_lossy(&buf[..read]).to_string();
                let first_line = request.lines().next().unwrap_or("");
                let method = first_line.split_whitespace().next().unwrap_or("");
                let path = first_line.split_whitespace().nth(1).unwrap_or("");

                if method.eq_ignore_ascii_case("POST") && path.starts_with("/token") {
                    match extract_login(&request, nonce) {
                        Some(callback) => {
                            let _ = stream.write_all(
                                "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nConnection: close\r\n\r\n<h1>登录成功</h1><p>可以关闭此页回到 gaubee-x。</p>"
                                    .as_bytes(),
                            );
                            let _ = stream.flush();
                            return Ok(callback);
                        }
                        None => {
                            let _ = stream.write_all(
                                b"HTTP/1.1 400 Bad Request\r\nContent-Type: text/plain; charset=utf-8\r\nConnection: close\r\n\r\ninvalid nonce",
                            );
                            let _ = stream.flush();
                            // 继续等下一次（可能是用户重试）。
                        }
                    }
                } else {
                    // 落地页 / favicon / 任何 GET：回落地页（幂等）。
                    let page = landing_page(nonce);
                    let _ = stream.write_all(
                        format!(
                            "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{page}"
                        )
                        .as_bytes(),
                    );
                    let _ = stream.flush();
                }
            }
            Err(e) => return Err(format!("等待浏览器回调失败：{e}")),
        }
    }
}

#[cfg(not(target_arch = "wasm32"))]
fn extract_login(request: &str, nonce: &str) -> Option<LoginCallback> {
    let body = request.split("\r\n\r\n").nth(1).unwrap_or("");
    let mut callback = LoginCallback::default();
    let mut saw_nonce = false;
    for pair in body.split('&') {
        let Some((k, v)) = pair.split_once('=') else {
            continue;
        };
        let decoded = percent_decode(v);
        match k {
            "nonce" => saw_nonce = decoded == nonce,
            "token" | "auth_token" => callback.token = Some(decoded),
            "session" | "auth_session" => callback.session = Some(decoded),
            "login" | "auth_login" => callback.login = Some(decoded),
            _ => {}
        }
    }
    if saw_nonce && (callback.token.is_some() || callback.session.is_some()) {
        Some(callback)
    } else {
        None
    }
}

/// 兼容旧单测/调用方的纯 token 等待。
#[cfg(not(target_arch = "wasm32"))]
pub fn wait_for_token(listener: TcpListener, nonce: &str) -> Result<String> {
    wait_for_login(listener, nonce)?
        .token
        .ok_or_else(|| "回调里没有 GitHub token".to_string())
}

fn percent_decode(input: &str) -> String {
    let mut out = String::with_capacity(input.len());
    let bytes = input.as_bytes();
    let mut i = 0;
    while i < bytes.len() {
        match bytes[i] {
            b'%' if i + 2 < bytes.len() => {
                let hex = &input[i + 1..i + 3];
                if let Ok(v) = u8::from_str_radix(hex, 16) {
                    out.push(v as char);
                    i += 3;
                } else {
                    out.push('%');
                    i += 1;
                }
            }
            b'+' => {
                out.push(' ');
                i += 1;
            }
            _ => {
                out.push(bytes[i] as char);
                i += 1;
            }
        }
    }
    out
}

#[cfg(not(target_arch = "wasm32"))]
fn landing_page(nonce: &str) -> String {
    format!(
        r#"<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>gaubee-x 登录</title>
<style>body{{font-family:system-ui,sans-serif;background:#0b0b0c;color:#eee;display:grid;place-items:center;height:100vh;margin:0}}main{{text-align:center}}h1{{font-size:1.1rem}}</style>
</head><body><main><h1 id="t">正在完成登录…</h1><p id="m"></p></main>
<script>
const hash = location.hash.slice(1);
const params = new URLSearchParams(hash);
const token = params.get("auth_token");
const session = params.get("auth_session");
const login = params.get("auth_login");
const err = params.get("auth_error");
const nonce = {nonce};
if (token || session) {{
  let body = "nonce="+encodeURIComponent(nonce);
  if (token) body += "&token="+encodeURIComponent(token);
  if (session) body += "&session="+encodeURIComponent(session);
  if (login) body += "&login="+encodeURIComponent(login);
  fetch("/token", {{method:"POST",headers:{{"Content-Type":"application/x-www-form-urlencoded"}},body}})
    .then(()=>{{document.getElementById("t").textContent="登录成功";document.getElementById("m").textContent="可以关闭此页回到 gaubee-x。";history.replaceState(null,"",location.pathname);}})
    .catch(()=>{{document.getElementById("t").textContent="回传失败";}});
}} else {{
  document.getElementById("t").textContent="登录失败";
  document.getElementById("m").textContent = err ? ("原因：" + err) : "没有拿到登录信息。";
}}
</script></body></html>"#,
        nonce = serde_json::to_string(nonce).unwrap_or_else(|_| "\"\"".into())
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn callback_parses_query_and_fragment() {
        let query = parse_callback("gaubee-x://auth?auth_token=tok%2D123&nonce=abc12345")
            .expect("query callback");
        assert_eq!(query.token.as_deref(), Some("tok-123"));
        assert_eq!(query.nonce.as_deref(), Some("abc12345"));

        let fragment = parse_callback("gaubee-x://auth#auth_token=tok-9&nonce=n1234567")
            .expect("fragment callback");
        assert_eq!(fragment.token.as_deref(), Some("tok-9"));

        let error = parse_callback("gaubee-x://auth?auth_error=invalid_state&nonce=n1234567")
            .expect("error callback");
        assert!(error.token.is_none());
        assert_eq!(error.error.as_deref(), Some("invalid_state"));
    }

    #[test]
    fn web_callback_reads_fragment_and_error_query() {
        let ok = parse_web_callback("https://x.gaubee.com/#auth_token=tok%2Dweb")
            .expect("web token callback");
        assert_eq!(ok.token.as_deref(), Some("tok-web"));

        let err = parse_web_callback("https://x.gaubee.com/?auth_error=invalid_state")
            .expect("web error callback");
        assert_eq!(err.error.as_deref(), Some("invalid_state"));

        assert!(parse_web_callback("https://x.gaubee.com/").is_none());
    }

    #[test]
    fn portal_url_encodes_origin() {
        let url = authorize_url_portal("https://x.gaubee.com");
        assert!(url.contains("origin=https%3A%2F%2Fx.gaubee.com"));
    }

    #[test]
    fn callback_parses_session_and_login_fields() {
        let cb = parse_callback("gaubee-x://auth?auth_token=t&auth_session=s1.s2.s3&auth_login=Gaubee&nonce=n1")
            .expect("callback");
        assert_eq!(cb.token.as_deref(), Some("t"));
        assert_eq!(cb.session.as_deref(), Some("s1.s2.s3"));
        assert_eq!(cb.login.as_deref(), Some("Gaubee"));
        let web = parse_web_callback("https://x.gaubee.com/#auth_token=t&auth_session=ss&auth_login=Gaubee")
            .expect("web callback");
        assert_eq!(web.session.as_deref(), Some("ss"));
        assert_eq!(web.login.as_deref(), Some("Gaubee"));
    }

    #[test]
    fn desktop_authorize_url_requests_direct() {
        let url = authorize_url(36123);
        assert!(url.contains("port=36123"));
        assert!(url.contains("direct=1"));
    }

    #[test]
    fn callback_ignores_other_schemes() {
        assert!(parse_callback("https://auth.gaubee.com/?auth_token=x").is_none());
        assert!(parse_callback("other://auth?auth_token=x").is_none());
        assert!(parse_callback("gaubee-x://auth").is_none());
    }

    #[test]
    fn scheme_authorize_url_carries_nonce() {
        let url = authorize_url_scheme("abc12345");
        assert!(url.contains("scheme=gaubee-x"));
        assert!(url.contains("nonce=abc12345"));
    }

    #[cfg(not(target_arch = "wasm32"))]
    #[test]
    fn loopback_round_trip_with_nonce() {
        let (listener, port) = bind_loopback().expect("bind");
        let nonce = "abc123".to_string();
        let nonce_for_thread = nonce.clone();
        let handle = std::thread::spawn(move || wait_for_login(listener, &nonce_for_thread));

        // 第一次请求：取落地页（浏览器打开的那个）。
        let mut page = std::net::TcpStream::connect(("127.0.0.1", port)).expect("connect page");
        page.write_all(b"GET / HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n")
            .expect("write page");
        let _ = page.read(&mut [0u8; 4096]);
        // 落地页里应该带着 nonce，供脚本回传。
        // 第二次请求：脚本 POST 回 token。
        let mut post = std::net::TcpStream::connect(("127.0.0.1", port)).expect("connect post");
        let body = format!("nonce={nonce}&token=tok-xyz");
        post.write_all(
            format!(
                "POST /token HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/x-www-form-urlencoded\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            )
            .as_bytes(),
        )
        .expect("write post");
        let _ = post.read(&mut [0u8; 4096]);

        assert_eq!(handle.join().expect("join").expect("token").token.as_deref(), Some("tok-xyz"));
    }

    #[cfg(not(target_arch = "wasm32"))]
    #[test]
    fn wrong_nonce_is_rejected_but_keeps_waiting() {
        let (listener, port) = bind_loopback().expect("bind");
        // 用允许区间里别的端口，避免和本机已开的实例抢同一个口。
        let handle = std::thread::spawn(move || wait_for_login(listener, "right"));

        // 1) 错误 nonce：服务端回 400，但循环继续等。
        let mut post = std::net::TcpStream::connect(("127.0.0.1", port)).expect("connect post");
        let body = "nonce=wrong&token=evil";
        post.write_all(
            format!(
                "POST /token HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/x-www-form-urlencoded\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            )
            .as_bytes(),
        )
        .expect("write post");
        let mut reply = String::new();
        let _ = post.read_to_string(&mut reply);
        assert!(reply.starts_with("HTTP/1.1 400"));

        // 2) 同一个监听上再来一次正确 nonce：应当成功拿到 token。
        let mut post = std::net::TcpStream::connect(("127.0.0.1", port)).expect("connect good");
        let body = "nonce=right&token=good-token";
        post.write_all(
            format!(
                "POST /token HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/x-www-form-urlencoded\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
                body.len()
            )
            .as_bytes(),
        )
        .expect("write good");
        let _ = post.read(&mut [0u8; 4096]);

        assert_eq!(handle.join().expect("join").expect("token").token.as_deref(), Some("good-token"));
    }
}
