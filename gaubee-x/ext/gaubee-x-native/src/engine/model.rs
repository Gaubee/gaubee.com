/// 媒体来源。以后加 Bilibili、播客等，只在这里加枚举。
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Source {
    X,
    YouTube,
}

impl Source {
    pub fn label(self) -> &'static str {
        match self {
            Source::X => "X",
            Source::YouTube => "YouTube",
        }
    }

    pub fn slug(self) -> &'static str {
        match self {
            Source::X => "x",
            Source::YouTube => "youtube",
        }
    }
}

/// 一个可选的下载档位。
#[derive(Clone, Debug, PartialEq, Eq, serde::Serialize, serde::Deserialize)]
pub struct Format {
    pub id: String,
    pub label: String,
    pub ext: String,
    pub size: Option<u64>,
    pub note: String,
    pub url: String,
    /// 当前平台能否直接落盘。需要音视频合并的 DASH 档位先标 false。
    pub downloadable: bool,
}

impl Format {
    pub fn size_label(&self) -> String {
        human_size(self.size)
    }
}

/// 从档位标签里取竖向分辨率：`1280x720` → 720，`720p` → 720。
pub fn resolution_height(label: &str) -> u64 {
    let lower = label.to_ascii_lowercase();
    let raw = lower.split_once('x').map(|(_, height)| height).unwrap_or(&lower);
    let digits: String = raw
        .chars()
        .skip_while(|c| !c.is_ascii_digit())
        .take_while(|c| c.is_ascii_digit())
        .collect();
    digits.parse().unwrap_or(0)
}

/// 推荐档位：可直接下载的最高分辨率；分辨率相同取文件更大的那个。
pub fn recommend_format(formats: &[Format]) -> Option<&Format> {
    formats
        .iter()
        .filter(|format| format.downloadable)
        .max_by_key(|format| (resolution_height(&format.label), format.size.unwrap_or(0)))
}

/// 一次解析结果。
#[derive(Clone, Debug, PartialEq, serde::Serialize, serde::Deserialize)]
pub struct MediaInfo {
    pub source: Source,
    pub id: String,
    pub title: String,
    pub author: String,
    pub duration_secs: Option<f64>,
    pub formats: Vec<Format>,
}

pub fn human_size(bytes: Option<u64>) -> String {
    match bytes {
        None | Some(0) => "—".into(),
        Some(bytes) => {
            let mb = bytes as f64 / 1024.0 / 1024.0;
            if mb >= 1024.0 {
                format!("{:.2} GB", mb / 1024.0)
            } else {
                format!("{mb:.1} MB")
            }
        }
    }
}

/// 小文件大小：B / KB / MB，目录行和文件行用。
pub fn human_bytes(bytes: u64) -> String {
    if bytes < 1024 {
        format!("{bytes} B")
    } else if bytes < 1024 * 1024 {
        format!("{:.1} KB", bytes as f64 / 1024.0)
    } else {
        human_size(Some(bytes))
    }
}

pub fn human_duration(secs: Option<f64>) -> String {
    match secs {
        None => String::new(),
        Some(secs) if secs.is_finite() && secs >= 0.0 => {
            let total = secs.round() as u64;
            let (h, m, s) = (total / 3600, (total % 3600) / 60, total % 60);
            if h > 0 {
                format!("{h}:{m:02}:{s:02}")
            } else {
                format!("{m}:{s:02}")
            }
        }
        Some(_) => String::new(),
    }
}

/// 文件名安全化：保留字母、数字、中文和少量分隔符。
pub fn sanitize(input: &str, max_chars: usize) -> String {
    let mut out = String::new();
    let mut last_dash = false;
    for c in input.chars() {
        let keep = c.is_alphanumeric() || matches!(c, '-' | '_' | '.');
        if keep {
            out.push(c);
            last_dash = false;
        } else if !last_dash {
            out.push('-');
            last_dash = true;
        }
        if out.chars().count() >= max_chars {
            break;
        }
    }
    let trimmed = out.trim_matches('-').to_string();
    if trimmed.is_empty() {
        "media".into()
    } else {
        trimmed
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn formats_sizes() {
        assert_eq!(human_size(Some(1183406)), "1.1 MB");
        assert_eq!(human_size(None), "—");
        assert_eq!(human_duration(Some(213.089)), "3:33");
    }

    #[test]
    fn formats_small_file_sizes() {
        assert_eq!(human_bytes(0), "0 B");
        assert_eq!(human_bytes(900), "900 B");
        assert_eq!(human_bytes(4300), "4.2 KB");
        assert_eq!(human_bytes(1_800_000), "1.7 MB");
    }

    #[test]
    fn sanitizes_filenames() {
        assert_eq!(sanitize("a/b:c*d", 40), "a-b-c-d");
        assert_eq!(sanitize("中文 标题", 40), "中文-标题");
    }

    fn format(label: &str, size: Option<u64>, downloadable: bool) -> Format {
        Format {
            id: label.into(),
            label: label.into(),
            ext: "mp4".into(),
            size,
            note: String::new(),
            url: String::new(),
            downloadable,
        }
    }

    #[test]
    fn reads_resolution_from_common_labels() {
        assert_eq!(resolution_height("1280x720"), 720);
        assert_eq!(resolution_height("720p"), 720);
        assert_eq!(resolution_height("1080p60"), 1080);
        assert_eq!(resolution_height("audio"), 0);
    }

    #[test]
    fn recommends_highest_downloadable_resolution() {
        let formats = vec![
            format("1080p", Some(61_200_000), false),
            format("720p", Some(24_800_000), true),
            format("360p", Some(11_300_000), true),
        ];
        assert_eq!(recommend_format(&formats).map(|item| item.label.as_str()), Some("720p"));
        assert!(recommend_format(&[]).is_none());
        assert!(
            recommend_format(&[format("1080p", None, false)]).is_none(),
            "不可下载的档位不能成为推荐"
        );
    }
}
