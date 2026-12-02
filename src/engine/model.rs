/// 媒体来源。以后加 Bilibili、播客等，只在这里加枚举。
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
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
#[derive(Clone, Debug, PartialEq, Eq)]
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

/// 一次解析结果。
#[derive(Clone, Debug, PartialEq)]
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
    fn sanitizes_filenames() {
        assert_eq!(sanitize("a/b:c*d", 40), "a-b-c-d");
        assert_eq!(sanitize("中文 标题", 40), "中文-标题");
    }
}
