use super::*;
use base64::{engine::general_purpose::STANDARD, Engine};
use std::{
    io::{self, Read},
    net::{IpAddr, ToSocketAddrs},
    time::Duration,
};
use zip::{write::SimpleFileOptions, ZipWriter};

const IMAGE_LIMIT: usize = 20_000_000;

pub fn valid(src: &str) -> bool {
    src.strip_prefix("/media/")
        .and_then(|name| name.split_once('.'))
        .is_some_and(|(stem, ext)| {
            !stem.is_empty()
                && stem
                    .bytes()
                    .all(|b| b.is_ascii_alphanumeric() || matches!(b, b'-' | b'_'))
                && matches!(ext, "png" | "jpg" | "jpeg" | "webp" | "gif" | "avif")
        })
}
pub fn read(root: &Path, src: &str) -> Result<(String, Vec<u8>)> {
    ensure!(valid(src), "Invalid media path");
    let file = root.join(&src[1..]);
    ensure!(
        !root.join("media").is_symlink() && !file.is_symlink() && file.is_file(),
        "Missing media"
    );
    let ext = src.rsplit('.').next().unwrap();
    Ok((
        format!("image/{}", if ext == "jpg" { "jpeg" } else { ext }),
        fs::read(file)?,
    ))
}
pub fn upload(root: &Path, data: &str) -> Result<Value> {
    ensure!(data.len() <= 26_666_668, "Image exceeds 20 MB.");
    store_image(root, &STANDARD.decode(data)?)
}

fn public_ip(address: IpAddr) -> bool {
    match address {
        IpAddr::V4(ip) => !matches!(
            ip.octets(),
            [0 | 10 | 127 | 224..=255, ..]
                | [100, 64..=127, ..]
                | [169, 254, ..]
                | [172, 16..=31, ..]
                | [192, 0 | 168, ..]
                | [192, 88, 99, _]
                | [198, 18 | 19, ..]
                | [198, 51, 100, _]
                | [203, 0, 113, _]
        ),
        IpAddr::V6(ip) => {
            let [first, second, ..] = ip.segments();
            matches!(first, 0x2000..=0x3fff)
                && first != 0x2002
                && !(first == 0x2001 && (second < 0x0200 || second == 0xdb8))
                && first != 0x3fff
        }
    }
}

pub fn import_image(root: &Path, source: &str) -> Result<Value> {
    let mut url =
        tauri::Url::parse(source).context("The clipboard did not contain accessible image data")?;
    for _ in 0..=5 {
        ensure!(
            matches!(url.scheme(), "http" | "https")
                && url.port().is_none()
                && url.username().is_empty()
                && url.password().is_none(),
            "Use a public HTTP or HTTPS image URL."
        );
        let host = url.host_str().context("Missing image host")?;
        let port = url.port_or_known_default().context("Missing image port")?;
        let addresses = (host.trim_matches(['[', ']']), port)
            .to_socket_addrs()?
            .filter(|address| public_ip(address.ip()))
            .collect::<Vec<_>>();
        ensure!(!addresses.is_empty(), "Image host has no public address.");
        let client = reqwest::blocking::Client::builder()
            .no_proxy()
            .redirect(reqwest::redirect::Policy::none())
            .timeout(Duration::from_secs(12))
            .resolve_to_addrs(host, &addresses)
            .build()?;
        let response = client
            .get(url.clone())
            .send()
            .map_err(|error| error.without_url())?;
        if response.status().is_redirection() {
            let next = response
                .headers()
                .get(reqwest::header::LOCATION)
                .context("Missing image redirect")?;
            url = url.join(next.to_str()?)?;
            continue;
        }
        let response = response
            .error_for_status()
            .map_err(|error| error.without_url())?;
        ensure!(
            response.content_length().unwrap_or_default() <= IMAGE_LIMIT as u64,
            "Image exceeds 20 MB."
        );
        let mut bytes = Vec::new();
        response
            .take(IMAGE_LIMIT as u64 + 1)
            .read_to_end(&mut bytes)?;
        return store_image(root, &bytes);
    }
    bail!("Too many image redirects.")
}

fn store_image(root: &Path, bytes: &[u8]) -> Result<Value> {
    ensure!(bytes.len() <= IMAGE_LIMIT, "Image exceeds 20 MB.");
    let size = imagesize::blob_size(bytes)?;
    ensure!(
        size.width.saturating_mul(size.height) <= 40_000_000 && size.width > 0 && size.height > 0,
        "Invalid dimensions or over 40 megapixels."
    );
    let ext = if bytes.starts_with(b"\x89PNG\r\n\x1a\n") {
        "png"
    } else if bytes.starts_with(b"GIF8") {
        "gif"
    } else if bytes.starts_with(&[255, 216, 255]) {
        "jpg"
    } else if bytes.get(8..12) == Some(b"WEBP") {
        "webp"
    } else if matches!(bytes.get(4..12), Some(b"ftypavif" | b"ftypavis")) {
        "avif"
    } else {
        bail!("Unsupported image format")
    };
    let name = format!("{}.{}", token(), ext);
    let folder = root.join("media");
    ensure!(
        !folder.is_symlink() && root.join("archive.sqlite3").is_file(),
        "Library unavailable"
    );
    let mut temp = tempfile::NamedTempFile::new_in(&folder)?;
    temp.write_all(bytes)?;
    temp.persist_noclobber(folder.join(&name))?;
    Ok(json!(format!("/media/{name}")))
}
pub fn backup(root: &Path, target: &Path) -> Result<()> {
    let parent = target.parent().context("Choose a backup destination")?;
    ensure!(
        target
            .extension()
            .is_some_and(|v| v.eq_ignore_ascii_case("zip"))
            && !parent
                .canonicalize()?
                .starts_with(root.join("media").canonicalize()?),
        "Save a ZIP outside media."
    );
    let tmp = tempfile::tempdir()?;
    let copy = tmp.path().join("archive.sqlite3");
    connect(root)?.backup("main", &copy, None::<fn(rusqlite::backup::Progress)>)?;
    let mut output = tempfile::NamedTempFile::new_in(parent)?;
    let mut zip = ZipWriter::new(output.as_file_mut());
    let options = SimpleFileOptions::default();
    zip.start_file("archive.sqlite3", options)?;
    io::copy(&mut fs::File::open(copy)?, &mut zip)?;
    ensure!(!root.join("media").is_symlink(), "Invalid media directory");
    for entry in fs::read_dir(root.join("media"))? {
        let file = entry?;
        if file.file_type()?.is_file() {
            let name = file.file_name();
            let name = name.to_str().context("Invalid media filename")?;
            ensure!(!name.contains(['\\', ':']), "Nonportable media filename");
            zip.start_file(format!("media/{name}"), options)?;
            io::copy(&mut fs::File::open(file.path())?, &mut zip)?;
        }
    }
    zip.finish()?.sync_all()?;
    output.persist(target)?;
    Ok(())
}
