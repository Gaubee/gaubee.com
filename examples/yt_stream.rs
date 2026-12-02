//! 验证 rusty_ytdl 自己的流式下载能否拿到 googlevideo 数据。

use rusty_ytdl::{Video, VideoOptions, VideoQuality, VideoSearchOptions};

#[tokio::main]
async fn main() {
    let url = std::env::args()
        .nth(1)
        .unwrap_or_else(|| "https://www.youtube.com/watch?v=dQw4w9WgXcQ".into());
    let options = VideoOptions {
        quality: VideoQuality::Lowest,
        filter: VideoSearchOptions::VideoAudio,
        ..Default::default()
    };
    let video = match Video::new_with_options(&url, options) {
        Ok(video) => video,
        Err(e) => {
            eprintln!("new failed: {e:?}");
            return;
        }
    };
    match video.stream().await {
        Ok(mut stream) => {
            let mut total = 0usize;
            loop {
                match stream.chunk().await {
                    Ok(Some(bytes)) => {
                        total += bytes.len();
                        if total >= 1024 * 1024 {
                            break;
                        }
                    }
                    Ok(None) => break,
                    Err(e) => {
                        eprintln!("chunk failed: {e:?}");
                        return;
                    }
                }
            }
            println!("streamed {total} bytes");
        }
        Err(e) => eprintln!("stream failed: {e:?}"),
    }
}
