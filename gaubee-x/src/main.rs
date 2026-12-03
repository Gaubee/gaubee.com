//! Runs the Rust application directly on the machine's native backend.

#![cfg_attr(target_os = "windows", windows_subsystem = "windows")]

use std::path::Path;

#[cfg(target_os = "linux")]
use nsh_platform_linux as platform;
#[cfg(target_os = "macos")]
use nsh_platform_macos as platform;
#[cfg(target_os = "windows")]
use nsh_platform_windows as platform;

#[cfg(any(target_os = "linux", target_os = "macos", target_os = "windows"))]
fn main() -> std::process::ExitCode {
    env_logger::init();
    let args: Vec<String> = std::env::args().collect();
    if args.len() == 3 && args[1] == "--open-package" {
        return match nsh_app_gaubee_x::packages::load_bundle(Path::new(&args[2])) {
            Ok((bundle, title, app_id)) => platform::run_app(
                platform::AppSource::Bundle(bundle),
                platform::AppOptions {
                    title,
                    app_id,
                    size: (520, 760),
                    ..Default::default()
                },
            ),
            Err(error) => {
                eprintln!("无法打开 nshpkg：{error}");
                std::process::ExitCode::FAILURE
            }
        };
    }

    platform::run_app(
        platform::AppSource::Rust(platform::Root::of::<nsh_app_gaubee_x::App>()),
        platform::AppOptions {
            title: "gaubee-x".to_owned(),
            #[cfg(any(target_os = "linux", target_os = "windows"))]
            app_id: "com.gaubee.x".to_owned(),
            size: (520, 760),
            ..Default::default()
        },
    )
}

#[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
compile_error!(
    "Run this binary on macOS, Windows or Linux; use the TSX entry with nsh run for iOS and Android."
);
