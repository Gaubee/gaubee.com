//! 浏览器授权（复用 gaubee.com 已有的 OAuth App）。
//!
//! 流程：
//! 1. 本地起一个 127.0.0.1 loopback（端口在 36100–36199 里挑一个空闲的）
//! 2. 打开 `https://auth.gaubee.com/auth/github?port=<port>`
//! 3. 服务端用已有的 client id/secret 换 token，再回到
//!    `http://127.0.0.1:<port>/#auth_token=...`
//! 4. 本地页把 token 通过一次性 nonce 交给内核，页面显示成功并可关闭
//!
//! 好处：不需要 Device Flow、不需要把 client secret 放进客户端。

use std::io::{Read, Write};
use std::net::TcpListener;

use crate::platform::Result;

/// 在 36100–36199 里找一个能绑上的本地端口。
pub fn bind_loopback() -> Result<(TcpListener, u16)> {
    for port in 36100u16..=36199 {
        if let Ok(listener) = TcpListener::bind(("127.0.0.1", port)) {
            return Ok((listener, port));
        }
    }
    Err("本机 36100–36199 端口都占用了，关掉一个再试".into())
}

/// 授权页地址（由服务端负责换 token 并回跳 loopback）。
pub fn authorize_url(port: u16) -> String {
    format!("https://auth.gaubee.com/auth/github?port={port}")
}

/// 阻塞等待浏览器回调，返回 token。
///
/// 只接受一次请求：读完请求行与少量头部就回应一个提示页，
/// 然后关闭监听。token 从 URL fragment 之外拿不到（fragment 不会进
/// HTTP 请求），所以这里让浏览器执行一段脚本把 token 用 POST 回传，
/// 避免 token 出现在本机访问日志里。
pub fn wait_for_token(listener: TcpListener, nonce: &str) -> Result<String> {
    let (mut stream, _) = listener
        .accept()
        .map_err(|e| format!("等待浏览器回调失败：{e}"))?;
    stream
        .set_read_timeout(Some(std::time::Duration::from_secs(300)))
        .ok();

    let mut buf = [0u8; 8192];
    let read = stream
        .read(&mut buf)
        .map_err(|e| format!("读取回调失败：{e}"))?;
    let request = String::from_utf8_lossy(&buf[..read]).to_string();
    let first_line = request.lines().next().unwrap_or("").to_string();
    let path = first_line.split_whitespace().nth(1).unwrap_or("");

    // 页面本身：把 fragment 里的 token POST 回来。
    if path == "/" || path.starts_with("/?") || path.starts_with("/#") {
        let page = landing_page(nonce);
        let _ = stream.write_all(
            format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n{page}"
            )
            .as_bytes(),
        );
        let _ = stream.flush();
        // 浏览器随后会发 POST /token；继续在同一个连接上读会失败（Connection: close），
        // 所以换个连接继续等。
        drop(stream);
        let (mut stream, _) = listener
            .accept()
            .map_err(|e| format!("等待 token 回传失败：{e}"))?;
        let mut buf = [0u8; 8192];
        let read = stream
            .read(&mut buf)
            .map_err(|e| format!("读取 token 失败：{e}"))?;
        let request = String::from_utf8_lossy(&buf[..read]).to_string();
        let token = extract_token(&request, nonce);
        let body = if token.is_some() {
            "<h1>登录成功</h1><p>可以关闭此页回到 gaubee-x。</p>"
        } else {
            "<h1>登录失败</h1><p>没拿到登录信息，请回到 gaubee-x 重试。</p>"
        };
        let _ = stream.write_all(
            format!(
                "HTTP/1.1 200 OK\r\nContent-Type: text/html; charset=utf-8\r\nConnection: close\r\n\r\n{body}"
            )
            .as_bytes(),
        );
        let _ = stream.flush();
        return token.ok_or_else(|| "浏览器没有回传登录信息".into());
    }

    Err("回调请求不是预期路径".into())
}

fn extract_token(request: &str, nonce: &str) -> Option<String> {
    let body = request.split("\r\n\r\n").nth(1).unwrap_or("");
    let mut token = None;
    let mut saw_nonce = false;
    for pair in body.split('&') {
        let (k, v) = pair.split_once('=')?;
        let decoded = percent_decode(v);
        match k {
            "nonce" => saw_nonce = decoded == nonce,
            "token" => token = Some(decoded),
            _ => {}
        }
    }
    if saw_nonce {
        token
    } else {
        None
    }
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

fn landing_page(nonce: &str) -> String {
    format!(
        r#"<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>gaubee-x 登录</title>
<style>body{{font-family:system-ui,sans-serif;background:#0b0b0c;color:#eee;display:grid;place-items:center;height:100vh;margin:0}}main{{text-align:center}}h1{{font-size:1.1rem}}</style>
</head><body><main><h1 id="t">正在完成登录…</h1><p id="m"></p></main>
<script>
const hash = location.hash.slice(1);
const params = new URLSearchParams(hash);
const token = params.get("auth_token");
const err = params.get("auth_error");
const nonce = {nonce};
if (token) {{
  fetch("/token", {{method:"POST",headers:{{"Content-Type":"application/x-www-form-urlencoded"}},body:"nonce="+encodeURIComponent(nonce)+"&token="+encodeURIComponent(token)}})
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
    fn loopback_round_trip_with_nonce() {
        let (listener, port) = bind_loopback().expect("bind");
        let nonce = "abc123".to_string();
        let nonce_for_thread = nonce.clone();
        let handle = std::thread::spawn(move || wait_for_token(listener, &nonce_for_thread));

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

        assert_eq!(handle.join().expect("join").expect("token"), "tok-xyz");
    }

    #[test]
    fn rejects_wrong_nonce() {
        let (listener, port) = bind_loopback().expect("bind");
        let handle = std::thread::spawn(move || wait_for_token(listener, "right"));

        let mut page = std::net::TcpStream::connect(("127.0.0.1", port)).expect("connect page");
        page.write_all(b"GET / HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n")
            .expect("write page");
        let _ = page.read(&mut [0u8; 4096]);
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
        let _ = post.read(&mut [0u8; 4096]);

        assert!(handle.join().expect("join").is_err());
    }
}
