//! 开发用 CLI：验证星标数据抓取与本地检索。
//!
//! `cargo run --example stars -- [query]`

use nsh_app_gaubee_x::engine::stars;
use nsh_app_gaubee_x::platform;

#[tokio::main]
async fn main() {
    let platform = platform::default_platform();
    println!("platform: {}", platform.name());
    let started = std::time::Instant::now();
    let list = match stars::load(platform.http()).await {
        Ok(list) => list,
        Err(e) => {
            eprintln!("load failed: {e}");
            std::process::exit(1);
        }
    };
    println!("loaded {} repos in {:?}", list.len(), started.elapsed());

    let langs = stars::languages(&list);
    println!("languages: {:?}", &langs[..langs.len().min(5)]);

    let query = std::env::args().nth(1).unwrap_or_default();
    if !query.is_empty() {
        let hits = stars::search(&list, &query, None);
        println!("query {query:?}: {} hits", hits.len());
        for repo in hits.iter().take(5) {
            println!("  {} — {}", repo.name, repo.desc);
        }
    }
}
