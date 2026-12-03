//! 开发用 CLI：不启动 NSH UI，直接验证解析与下载核心。
//!
//! `cargo run --example probe -- <url> [format-index]`

use std::io::Write;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;

use nsh_app_gaubee_x::engine;
use nsh_app_gaubee_x::platform::{self, Progress};

#[tokio::main]
async fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() < 2 {
        eprintln!("usage: probe <url> [format-index]");
        return;
    }
    let platform = platform::default_platform();
    println!("platform: {}", platform.name());
    let meta = match engine::probe(platform.clone(), &args[1]).await {
        Ok(meta) => meta,
        Err(e) => {
            eprintln!("probe failed: {e}");
            std::process::exit(1);
        }
    };
    println!("source: {:?}", meta.source);
    println!("title: {}", meta.title);
    println!("author: {}", meta.author);
    println!("id: {}", meta.id);
    for (i, format) in meta.formats.iter().enumerate() {
        println!(
            "#{i}  {:<10} {:<5} {:<9} {}  downloadable={}",
            format.label,
            format.ext,
            format.size_label(),
            format.note,
            format.downloadable
        );
    }
    let Some(index) = args.get(2).and_then(|v| v.parse::<usize>().ok()) else {
        return;
    };
    let Some(format) = meta.formats.get(index).cloned() else {
        eprintln!("format index out of range");
        std::process::exit(1);
    };
    println!("url: {}", format.url);
    let last_mb = Arc::new(AtomicU64::new(0));
    let progress: Progress = {
        let last_mb = last_mb.clone();
        Arc::new(move |done, total| {
            let mb = done / 1024 / 1024;
            if mb != last_mb.swap(mb, Ordering::Relaxed) {
                match total {
                    Some(total) => {
                        print!("\r{:>6.1} / {:.1} MB", mb as f64, total as f64 / 1024.0 / 1024.0)
                    }
                    None => print!("\r{mb} MB"),
                }
                let _ = std::io::stdout().flush();
            }
        })
    };
    match engine::download::download(platform, &meta, &format, progress).await {
        Ok(path) => println!("\nsaved: {}", path.display()),
        Err(e) => {
            eprintln!("\ndownload failed: {e}");
            std::process::exit(1);
        }
    }
}
