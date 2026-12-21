use super::*;
use base64::{engine::general_purpose::STANDARD, Engine};
use std::io;
use zip::{write::SimpleFileOptions, ZipWriter};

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
    let bytes = STANDARD.decode(data)?;
    ensure!(bytes.len() <= 20_000_000, "Image exceeds 20 MB.");
    let size = imagesize::blob_size(&bytes)?;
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
    temp.write_all(&bytes)?;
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
    connect(root)?.backup("main", &copy, None)?;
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
