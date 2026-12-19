use serde::{Deserialize, Serialize};
use tauri::{
    AppHandle, Emitter, EventTarget, LogicalPosition, LogicalSize, Manager, Rect, Url, Webview,
    WebviewUrl,
    webview::{DownloadEvent, NewWindowResponse, WebviewBuilder},
};

const ARCHIVE_HOME: &str = "https://www.doomworld.com/idgames/";
const LABEL: &str = "idgames-archive";

#[derive(Clone, Serialize)]
struct ArchiveDownload {
    url: String,
    path: String,
}

fn plain_origin(url: &Url) -> bool {
    url.username().is_empty() && url.password().is_none() && url.port().is_none()
}

fn archive_path(url: &Url) -> Option<&str> {
    if !plain_origin(url) {
        return None;
    }
    let prefix = match url.host_str()? {
        "www.doomworld.com" | "doomworld.com" | "legacy.doomworld.com" => "/idgames/",
        "ftp.fu-berlin.de" => "/pc/games/idgames/",
        "youfailit.net"
        | "www.gamers.org"
        | "archives.gamers.org"
        | "ftp.gamers.org"
        | "gamers.org"
        | "ftpmirror.infania.net"
        | "ftpmirror1.infania.net"
        | "mirror.braindrainlan.nu" => "/pub/idgames/",
        "lethe.chinstrap.org"
        | "mirrors.lug.mtu.edu"
        | "planetzdoom.com"
        | "files.xvertigox.com" => "/idgames/",
        "www.quaddicted.com" | "quaddicted.com" => "/files/idgames/",
        _ => return None,
    };
    url.path().strip_prefix(prefix)
}

fn archive_download(url: &Url) -> Option<ArchiveDownload> {
    if !matches!(url.scheme(), "https" | "http" | "ftp") {
        return None;
    }
    let path = archive_path(url)?;
    let (name, ext) = path.rsplit('/').next()?.rsplit_once('.')?;
    if name.is_empty() || !matches!(ext.to_ascii_lowercase().as_str(), "zip" | "wad" | "pk3") {
        return None;
    }
    // Older idgames pages still publish FTP/HTTP mirror links. Use the
    // mirror's HTTPS endpoint, including the path and any query parameters.
    let mut download_url =
        Url::parse(&format!("https://{}{}", url.host_str()?, url.path())).ok()?;
    download_url.set_query(url.query());
    Some(ArchiveDownload {
        url: download_url.into(),
        path: path.to_string(),
    })
}

fn allowed_navigation(url: &Url) -> bool {
    if url.scheme() != "https" || !plain_origin(url) {
        return false;
    }
    if archive_path(url).is_some() {
        return true;
    }
    // WebKit runs navigation checks for subframes, including Doomworld's
    // browser-verification frame.
    match url.host_str() {
        Some("www.doomworld.com" | "doomworld.com" | "legacy.doomworld.com") => {
            url.path() == "/idgames" || url.path().starts_with("/cdn-cgi/challenge-platform/")
        }
        Some("challenges.cloudflare.com") => url.path().starts_with("/cdn-cgi/challenge-platform/"),
        _ => false,
    }
}

fn catch_download(app: &AppHandle, url: &Url) -> bool {
    if let Some(download) = archive_download(url) {
        let _ = app.emit_to(EventTarget::webview("main"), "idgames-download", download);
        true
    } else {
        false
    }
}

#[derive(Deserialize)]
pub struct BrowserBounds {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
}

fn check_caller(caller: &Webview) -> Result<(), String> {
    if caller.label() != "main" {
        return Err("The archive browser is managed by the launcher window.".into());
    }
    Ok(())
}

#[tauri::command]
pub async fn set_idgames_browser(
    caller: Webview,
    bounds: Option<BrowserBounds>,
) -> Result<(), String> {
    check_caller(&caller)?;
    let app = caller.app_handle();
    let browser = app.get_webview(LABEL);
    let Some(bounds) = bounds else {
        return browser.map_or(Ok(()), |browser| {
            browser.hide().map_err(|err| err.to_string())
        });
    };

    let position = LogicalPosition::new(bounds.x, bounds.y);
    let size = LogicalSize::new(bounds.width, bounds.height);
    if let Some(browser) = browser {
        browser
            .set_bounds(Rect {
                position: position.into(),
                size: size.into(),
            })
            .map_err(|err| err.to_string())?;
        return browser.show().map_err(|err| err.to_string());
    }

    let nav_app = app.clone();
    let popup_app = app.clone();
    let builder = WebviewBuilder::new(
        LABEL,
        WebviewUrl::External(ARCHIVE_HOME.parse().expect("valid idgames home URL")),
    )
    .focused(false)
    .devtools(false)
    .disable_drag_drop_handler()
    .on_navigation(move |url| !catch_download(&nav_app, url) && allowed_navigation(url))
    .on_new_window(move |url, _| {
        if !catch_download(&popup_app, &url) && allowed_navigation(&url) {
            let app = popup_app.clone();
            tauri::async_runtime::spawn(async move {
                if let Some(browser) = app.get_webview(LABEL) {
                    let _ = browser.navigate(url);
                }
            });
        }
        NewWindowResponse::Deny
    })
    .on_download(|browser, event| {
        if let DownloadEvent::Requested { url, .. } = event {
            catch_download(browser.app_handle(), &url);
        }
        // The launcher stages and validates recognized downloads itself.
        false
    });

    caller
        .window()
        .add_child(builder, position, size)
        .map_err(|err| err.to_string())?;
    Ok(())
}

#[tauri::command]
pub async fn navigate_idgames_browser(caller: Webview, back: bool) -> Result<(), String> {
    check_caller(&caller)?;
    let Some(browser) = caller.app_handle().get_webview(LABEL) else {
        return Ok(());
    };
    if back {
        browser.eval("history.back()")
    } else {
        browser.navigate(ARCHIVE_HOME.parse().expect("valid idgames home URL"))
    }
    .map_err(|err| err.to_string())
}

#[tauri::command]
pub fn create_import_temp_dir() -> Result<String, String> {
    super::game_archives::create_temp_dir().map(|path| path.to_string_lossy().into_owned())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn recognizes_mirror_links_and_upgrades_legacy_ftp_links() {
        let url =
            Url::parse("ftp://ftp.fu-berlin.de/pc/games/idgames/levels/doom2/example.ZIP").unwrap();
        let file = archive_download(&url).unwrap();
        assert_eq!(
            file.url,
            "https://ftp.fu-berlin.de/pc/games/idgames/levels/doom2/example.ZIP"
        );
        assert_eq!(file.path, "levels/doom2/example.ZIP");
        assert!(allowed_navigation(&ARCHIVE_HOME.parse().unwrap()));
        assert!(archive_download(&ARCHIVE_HOME.parse().unwrap()).is_none());
    }

    #[test]
    fn rejects_non_archive_origins_and_file_types() {
        for link in [
            "https://www.doomworld.com.evil.example/idgames/example.zip",
            "http://localhost:1420/idgames/example.zip",
            "https://www.gamers.org/other/example.zip",
            "https://user@www.gamers.org/pub/idgames/example.zip",
        ] {
            let url = link.parse().unwrap();
            assert!(!allowed_navigation(&url));
            assert!(archive_download(&url).is_none());
        }
        assert!(
            archive_download(
                &"https://youfailit.net/pub/idgames/example.exe"
                    .parse()
                    .unwrap()
            )
            .is_none()
        );
    }
}
