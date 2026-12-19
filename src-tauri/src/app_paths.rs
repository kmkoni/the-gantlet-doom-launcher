use std::fs;
use std::io;
use std::path::{Path, PathBuf};
use tauri::{Manager, Runtime};

const PREVIOUS_IDENTIFIER: &str = "rusted-doom-launcher";

/// Move the old app directory before Tauri and its plugins open files in it.
fn migrate_directory(current: &Path) -> io::Result<()> {
    let previous = current.with_file_name(PREVIOUS_IDENTIFIER);
    if current.symlink_metadata().is_ok() || !previous.try_exists()? {
        return Ok(());
    }
    match fs::rename(&previous, current) {
        // Another instance may have completed the same move.
        Err(_) if !previous.try_exists()? && current.try_exists()? => Ok(()),
        result => result,
    }
}

pub fn migration<R: Runtime>() -> tauri::plugin::TauriPlugin<R> {
    tauri::plugin::Builder::new("gantlet-path-migration")
        .setup(|app, _| {
            let data_dir = app.path().app_data_dir()?;
            let config_dir = app.path().app_config_dir()?;
            migrate_directory(&data_dir)?;
            if config_dir != data_dir {
                migrate_directory(&config_dir)?;
            }
            Ok(())
        })
        .build()
}

pub fn migrated_data_path(data_dir: &Path, path: &Path) -> Option<PathBuf> {
    let previous = data_dir.with_file_name(PREVIOUS_IDENTIFIER);
    let relative = path.strip_prefix(&previous).ok()?;
    if previous.try_exists().ok()? {
        return None;
    }
    let migrated = if relative.as_os_str().is_empty() {
        data_dir.to_owned()
    } else {
        data_dir.join(relative)
    };
    migrated.exists().then_some(migrated)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::game_archives::{cleanup_temp_dir, create_temp_dir};

    #[test]
    fn moves_existing_data_and_resolves_stored_paths() {
        let root = create_temp_dir().unwrap();
        let current = root.join("gantlet");
        let previous = root.join(PREVIOUS_IDENTIFIER);
        fs::create_dir(&previous).unwrap();
        fs::write(previous.join("doom.wad"), b"existing library file").unwrap();

        migrate_directory(&current).unwrap();
        migrate_directory(&current).unwrap();

        assert!(!previous.exists());
        assert_eq!(
            migrated_data_path(&current, &previous),
            Some(current.clone())
        );
        assert_eq!(
            migrated_data_path(&current, &previous.join("doom.wad")),
            Some(current.join("doom.wad"))
        );
        assert_eq!(
            fs::read(current.join("doom.wad")).unwrap(),
            b"existing library file"
        );
        cleanup_temp_dir(root.to_str().unwrap()).unwrap();
    }

    #[test]
    fn preserves_existing_gantlet_and_legacy_directories() {
        let root = create_temp_dir().unwrap();
        let current = root.join("gantlet");
        let previous = root.join(PREVIOUS_IDENTIFIER);
        fs::create_dir(&current).unwrap();
        fs::create_dir(&previous).unwrap();

        migrate_directory(&current).unwrap();

        assert!(current.exists());
        assert!(previous.exists());
        assert_eq!(migrated_data_path(&current, &previous), None);
        cleanup_temp_dir(root.to_str().unwrap()).unwrap();
    }
}
