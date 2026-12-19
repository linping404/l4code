#![cfg_attr(all(windows, not(test)), windows_subsystem = "windows")]

mod json;
mod win;

use std::collections::BTreeSet;
use std::fs;
use std::io::{self, Read, Write};
use std::path::{Component, Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::thread;
use std::time::{Duration, Instant};

#[cfg(windows)]
use std::os::windows::process::CommandExt;

#[derive(Debug, Clone, PartialEq, Eq)]
enum JobKind {
    WindowsDir,
    MacosApp,
}

#[derive(Debug, Clone)]
struct UpdateJob {
    kind: JobKind,
    install_path: PathBuf,
    staged_path: PathBuf,
    backup_path: PathBuf,
    failed_path: PathBuf,
    launch_exe: PathBuf,
    launch_args: Vec<String>,
    launch_with_open: bool,
    result_path: PathBuf,
    launched_marker_path: PathBuf,
    token: String,
    from_version: String,
    to_version: String,
    old_manifest_files: Vec<String>,
    lock_timeout_ms: u64,
    launch_timeout_ms: u64,
}

#[derive(Debug, Clone, PartialEq, Eq)]
struct UpdateResult {
    status: String,
    install_path: String,
    from_version: String,
    to_version: String,
    token: String,
    detail: String,
    lockers: Vec<String>,
    preserved_backup: bool,
}

fn parse_job(raw: &str) -> Result<UpdateJob, String> {
    let parsed = json::parse(raw)?;
    let obj = parsed
        .as_object()
        .ok_or_else(|| "job must be a JSON object".to_string())?;
    let get_str = |key: &str| -> Result<String, String> {
        obj.get(key)
            .and_then(|v| v.as_str())
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string())
            .ok_or_else(|| format!("missing string field '{key}'"))
    };
    let kind = match get_str("kind")?.as_str() {
        "windows-dir" => JobKind::WindowsDir,
        "macos-app" => JobKind::MacosApp,
        other => return Err(format!("unsupported job kind '{other}'")),
    };
    let launch_args = obj
        .get("launchArgs")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(|s| s.to_string()))
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let old_manifest_files = obj
        .get("oldManifestFiles")
        .and_then(|v| v.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|v| v.as_str().map(|s| s.to_string()))
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();
    let launch_with_open = obj
        .get("launchWithOpen")
        .and_then(|v| v.as_bool())
        .unwrap_or(false);
    let lock_timeout_ms = obj
        .get("lockTimeoutMs")
        .and_then(|v| v.as_u64())
        .unwrap_or(90_000)
        .clamp(100, 300_000);
    let launch_timeout_ms = obj
        .get("launchTimeoutMs")
        .and_then(|v| v.as_u64())
        .unwrap_or(20_000)
        .clamp(200, 120_000);

    Ok(UpdateJob {
        kind,
        install_path: PathBuf::from(get_str("installPath")?),
        staged_path: PathBuf::from(get_str("stagedPath")?),
        backup_path: PathBuf::from(get_str("backupPath")?),
        failed_path: PathBuf::from(get_str("failedPath")?),
        launch_exe: PathBuf::from(get_str("launchExe")?),
        launch_args,
        launch_with_open,
        result_path: PathBuf::from(get_str("resultPath")?),
        launched_marker_path: PathBuf::from(get_str("launchedMarkerPath")?),
        token: get_str("token")?,
        from_version: get_str("fromVersion")?,
        to_version: get_str("toVersion")?,
        old_manifest_files,
        lock_timeout_ms,
        launch_timeout_ms,
    })
}

fn write_result(path: &Path, result: &UpdateResult) {
    if let Some(parent) = path.parent() {
        let _ = fs::create_dir_all(parent);
    }
    let body = format!(
        "{{\n  \"status\": {},\n  \"installPath\": {},\n  \"fromVersion\": {},\n  \"toVersion\": {},\n  \"token\": {},\n  \"detail\": {},\n  \"lockers\": {},\n  \"preservedBackup\": {}\n}}\n",
        json::escape_string(&result.status),
        json::escape_string(&result.install_path),
        json::escape_string(&result.from_version),
        json::escape_string(&result.to_version),
        json::escape_string(&result.token),
        json::escape_string(&result.detail),
        json::stringify_string_array(&result.lockers),
        if result.preserved_backup { "true" } else { "false" }
    );
    let tmp = path.with_extension("json.tmp");
    if fs::write(&tmp, body.as_bytes()).is_ok() {
        let _ = fs::remove_file(path);
        if fs::rename(&tmp, path).is_err() {
            let _ = fs::write(path, body.as_bytes());
            let _ = fs::remove_file(&tmp);
        }
    } else {
        let _ = fs::write(path, body.as_bytes());
    }
}

fn rename_with_retry(from: &Path, to: &Path, timeout_ms: u64) -> io::Result<()> {
    let deadline = Instant::now() + Duration::from_millis(timeout_ms);
    let mut delay_ms: u64 = 60;
    loop {
        match win::rename_path(from, to) {
            Ok(()) => return Ok(()),
            Err(err) => {
                if Instant::now() >= deadline {
                    return Err(err);
                }
                thread::sleep(Duration::from_millis(delay_ms));
                delay_ms = (delay_ms * 3 / 2).min(500);
            }
        }
    }
}

fn spawn_app(job: &UpdateJob, with_args: bool) -> io::Result<Child> {
    if job.kind == JobKind::MacosApp && job.launch_with_open {
        let mut cmd = Command::new("/usr/bin/open");
        cmd.arg("-n").arg(&job.install_path);
        if with_args && !job.launch_args.is_empty() {
            cmd.arg("--args");
            for arg in &job.launch_args {
                cmd.arg(arg);
            }
        }
        cmd.stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null());
        return cmd.spawn();
    }

    let mut cmd = Command::new(&job.launch_exe);
    if with_args {
        for arg in &job.launch_args {
            cmd.arg(arg);
        }
    }
    if let Some(parent) = job.launch_exe.parent() {
        cmd.current_dir(parent);
    }
    cmd.env_remove("ELECTRON_RUN_AS_NODE")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null());
    #[cfg(windows)]
    {
        const DETACHED_PROCESS: u32 = 0x0000_0008;
        const CREATE_NEW_PROCESS_GROUP: u32 = 0x0000_0200;
        cmd.creation_flags(DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP);
    }
    cmd.spawn()
}

fn check_launched_marker(marker_path: &Path, expected_token: &str) -> bool {
    fs::read_to_string(marker_path)
        .map(|s| s.trim() == expected_token)
        .unwrap_or(false)
}

fn wait_for_launch(job: &UpdateJob, child: &mut Child) -> Result<(), String> {
    let deadline = Instant::now() + Duration::from_millis(job.launch_timeout_ms);
    loop {
        if check_launched_marker(&job.launched_marker_path, &job.token) {
            return Ok(());
        }
        if !(job.kind == JobKind::MacosApp && job.launch_with_open) {
            if let Ok(Some(status)) = child.try_wait() {
                // Re-check marker once in case it wrote the marker right before exiting.
                if check_launched_marker(&job.launched_marker_path, &job.token) {
                    return Ok(());
                }
                return Err(format!("new process exited early ({status})"));
            }
        }
        if Instant::now() >= deadline {
            return Err("timed out waiting for new version startup marker".to_string());
        }
        thread::sleep(Duration::from_millis(100));
    }
}

fn is_safe_relative_path(rel: &str) -> bool {
    if rel.is_empty() || rel.starts_with('/') || rel.starts_with('\\') {
        return false;
    }
    let p = Path::new(rel);
    if p.is_absolute() {
        return false;
    }
    for comp in p.components() {
        match comp {
            Component::Normal(_) => {}
            _ => return false,
        }
    }
    true
}

/// Manifest-only cleanup: deletes ONLY files explicitly named in `manifest_files`,
/// then removes empty subdirectories bottom-up. Never performs recursive deletion.
/// Returns `true` if `backup_dir` was completely removed, or `false` if unknown files
/// remained and `backup_dir` was preserved.
fn cleanup_backup_by_manifest(backup_dir: &Path, manifest_files: &[String]) -> bool {
    let Ok(meta) = fs::symlink_metadata(backup_dir) else {
        return true;
    };
    if meta.file_type().is_symlink() || !meta.is_dir() {
        return false;
    }
    let mut candidate_dirs: BTreeSet<PathBuf> = BTreeSet::new();
    for rel in manifest_files {
        if !is_safe_relative_path(rel) {
            continue;
        }
        let target = backup_dir.join(rel);
        // Verify no parent segment inside backup_dir is a symlink before unlinking.
        let mut cursor = backup_dir.to_path_buf();
        let mut safe = true;
        if let Some(parent_rel) = Path::new(rel).parent() {
            for comp in parent_rel.components() {
                if let Component::Normal(seg) = comp {
                    cursor.push(seg);
                    if let Ok(m) = fs::symlink_metadata(&cursor) {
                        if m.file_type().is_symlink() {
                            safe = false;
                            break;
                        }
                    }
                    candidate_dirs.insert(cursor.clone());
                }
            }
        }
        if !safe {
            continue;
        }
        if let Ok(m) = fs::symlink_metadata(&target) {
            if !m.file_type().is_dir() {
                let _ = fs::remove_file(&target);
            }
        }
    }
    // Remove candidate directories deepest-first (non-recursive remove_dir only deletes empty dirs).
    let mut dirs: Vec<PathBuf> = candidate_dirs.into_iter().collect();
    dirs.sort_by(|a, b| b.components().count().cmp(&a.components().count()));
    for dir in dirs {
        let _ = fs::remove_dir(&dir);
    }
    fs::remove_dir(backup_dir).is_ok()
}

fn execute_job(job: &UpdateJob) -> UpdateResult {
    let make_result = |status: &str, detail: String, lockers: Vec<String>, preserved_backup: bool| {
        UpdateResult {
            status: status.to_string(),
            install_path: job.install_path.to_string_lossy().to_string(),
            from_version: job.from_version.clone(),
            to_version: job.to_version.clone(),
            token: job.token.clone(),
            detail,
            lockers,
            preserved_backup,
        }
    };

    // Clean any stale launched marker from an earlier attempt.
    let _ = fs::remove_file(&job.launched_marker_path);

    // Phase 1: Move existing install directory to backup path (with lock retry).
    if let Err(err) = rename_with_retry(&job.install_path, &job.backup_path, job.lock_timeout_ms) {
        let lockers = win::find_locking_processes(&job.install_path, &job.old_manifest_files);
        let detail = if lockers.is_empty() {
            format!("rename install dir failed: {err}")
        } else {
            lockers.join(", ")
        };
        let res = make_result("locked", detail, lockers, false);
        write_result(&job.result_path, &res);
        // Old installation is untouched; relaunch it so the user is not stranded.
        let _ = spawn_app(job, false);
        return res;
    }

    // Phase 2: Move staged directory into place.
    if let Err(err) = rename_with_retry(&job.staged_path, &job.install_path, 5_000) {
        let rollback_ok = rename_with_retry(&job.backup_path, &job.install_path, 10_000).is_ok();
        let detail = format!("move staged into place failed: {err}; rollback={rollback_ok}");
        let res = make_result("failed", detail, Vec::new(), !rollback_ok);
        write_result(&job.result_path, &res);
        if rollback_ok {
            let _ = spawn_app(job, false);
        }
        return res;
    }

    // Phase 3: Launch new version and wait for early startup marker (before backend/DB migration).
    let launched = match spawn_app(job, true) {
        Ok(mut child) => wait_for_launch(job, &mut child),
        Err(err) => Err(format!("failed to spawn new version: {err}")),
    };

    match launched {
        Ok(()) => {
            let cleaned = if !job.old_manifest_files.is_empty() {
                cleanup_backup_by_manifest(&job.backup_path, &job.old_manifest_files)
            } else {
                false
            };
            let res = make_result("succeeded", String::new(), Vec::new(), !cleaned);
            write_result(&job.result_path, &res);
            res
        }
        Err(reason) => {
            // Rollback ONLY because new version failed before reaching early startup marker.
            let moved_failed = rename_with_retry(&job.install_path, &job.failed_path, 15_000).is_ok();
            let restored = if moved_failed {
                rename_with_retry(&job.backup_path, &job.install_path, 15_000).is_ok()
            } else {
                false
            };
            let detail = format!("{reason}; restored={restored}");
            let res = make_result(
                if restored { "rolled-back" } else { "failed" },
                detail,
                Vec::new(),
                !restored,
            );
            write_result(&job.result_path, &res);
            if restored {
                let _ = spawn_app(job, false);
            }
            res
        }
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() != 2 {
        std::process::exit(2);
    }
    let raw = match fs::read_to_string(&args[1]) {
        Ok(s) => s,
        Err(_) => std::process::exit(3),
    };
    let job = match parse_job(&raw) {
        Ok(j) => j,
        Err(_) => std::process::exit(4),
    };

    // Handshake: tell the parent process we parsed the job and are armed.
    {
        let mut stdout = io::stdout();
        if stdout.write_all(b"ready\n").is_err() || stdout.flush().is_err() {
            std::process::exit(5);
        }
    }

    // Wait for parent process to close stdin / exit (immune to PID reuse).
    let mut sink = Vec::new();
    let _ = io::stdin().read_to_end(&mut sink);

    let result = execute_job(&job);
    let _ = fs::remove_file(&args[1]);
    if result.status == "succeeded" {
        std::process::exit(0);
    } else {
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::sync::atomic::{AtomicU64, Ordering};

    static COUNTER: AtomicU64 = AtomicU64::new(1);

    fn temp_root(label: &str) -> PathBuf {
        let id = COUNTER.fetch_add(1, Ordering::Relaxed);
        let dir = std::env::temp_dir().join(format!(
            "l4-helper-test-{label}-{}-{id}",
            std::process::id()
        ));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        dir
    }

    fn make_mock_app(dir: &Path, marker_path: &Path, token: &str, write_marker: bool) -> PathBuf {
        #[cfg(windows)]
        {
            let script = dir.join("mock-app.cmd");
            let body = if write_marker {
                format!(
                    "@echo off\r\n>\"{}\" echo {}\r\nexit /b 0\r\n",
                    marker_path.display(),
                    token
                )
            } else {
                "@echo off\r\nexit /b 1\r\n".to_string()
            };
            fs::write(&script, body).unwrap();
            script
        }
        #[cfg(not(windows))]
        {
            use std::os::unix::fs::PermissionsExt;
            let script = dir.join("mock-app.sh");
            let body = if write_marker {
                format!(
                    "#!/bin/sh\nprintf '%s' '{}' > '{}'\nexit 0\n",
                    token,
                    marker_path.display()
                )
            } else {
                "#!/bin/sh\nexit 1\n".to_string()
            };
            fs::write(&script, body).unwrap();
            let mut perms = fs::metadata(&script).unwrap().permissions();
            perms.set_mode(0o755);
            fs::set_permissions(&script, perms).unwrap();
            script
        }
    }

    #[test]
    fn json_roundtrip_handles_special_and_unicode_paths() {
        let special = r#"C:\Users\测试 用户\a'b$c%d!e\L4 "Code"\app"#;
        let raw = format!(
            r#"{{
              "kind": "windows-dir",
              "installPath": {},
              "stagedPath": "C:\\stage",
              "backupPath": "C:\\bak",
              "failedPath": "C:\\fail",
              "launchExe": "C:\\app\\L4 Code.exe",
              "launchArgs": ["--l4-update-token=abc123"],
              "resultPath": "C:\\res.json",
              "launchedMarkerPath": "C:\\launched.txt",
              "token": "abc123",
              "fromVersion": "0.2.3",
              "toVersion": "0.2.4",
              "oldManifestFiles": ["L4 Code.exe", "resources/app.asar"]
            }}"#,
            json::escape_string(special)
        );
        let job = parse_job(&raw).unwrap();
        assert_eq!(job.install_path, PathBuf::from(special));
        assert_eq!(job.old_manifest_files.len(), 2);
    }

    #[test]
    fn normal_swap_succeeds_and_cleans_only_manifest_files() {
        let root = temp_root("swap-ok");
        let install = root.join("L4 Code");
        let staged = root.join("staged");
        let backup = root.join("backup");
        let failed = root.join("failed");
        let result_path = root.join("state").join("result.json");
        let marker_path = root.join("state").join("launched.txt");
        fs::create_dir_all(install.join("resources")).unwrap();
        fs::create_dir_all(staged.join("resources")).unwrap();
        fs::create_dir_all(root.join("state")).unwrap();

        fs::write(install.join("resources/app.asar"), "old").unwrap();
        fs::write(staged.join("resources/app.asar"), "new").unwrap();
        let token = "tok-ok-1234";
        let _old_exe = make_mock_app(&install, &marker_path, token, false);
        let new_exe = make_mock_app(&staged, &marker_path, token, true);
        let exe_name = new_exe.file_name().unwrap().to_string_lossy().to_string();

        let job = UpdateJob {
            kind: JobKind::WindowsDir,
            install_path: install.clone(),
            staged_path: staged.clone(),
            backup_path: backup.clone(),
            failed_path: failed,
            launch_exe: install.join(&exe_name),
            launch_args: vec![format!("--l4-update-token={token}")],
            launch_with_open: false,
            result_path: result_path.clone(),
            launched_marker_path: marker_path,
            token: token.to_string(),
            from_version: "0.2.3".to_string(),
            to_version: "0.2.4".to_string(),
            old_manifest_files: vec![exe_name, "resources/app.asar".to_string()],
            lock_timeout_ms: 2_000,
            launch_timeout_ms: 5_000,
        };

        let res = execute_job(&job);
        assert_eq!(res.status, "succeeded");
        assert!(!res.preserved_backup);
        assert_eq!(
            fs::read_to_string(install.join("resources/app.asar")).unwrap(),
            "new"
        );
        assert!(!backup.exists());
        assert!(result_path.is_file());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn cleanup_never_deletes_unknown_user_files() {
        let root = temp_root("preserve-unknown");
        let backup = root.join("backup");
        fs::create_dir_all(backup.join("resources")).unwrap();
        fs::write(backup.join("resources/app.asar"), "old").unwrap();
        fs::write(backup.join("user-notes.txt"), "keep me").unwrap();

        let cleaned = cleanup_backup_by_manifest(&backup, &["resources/app.asar".to_string()]);
        assert!(!cleaned);
        assert!(!backup.join("resources/app.asar").exists());
        assert!(!backup.join("resources").exists());
        assert_eq!(
            fs::read_to_string(backup.join("user-notes.txt")).unwrap(),
            "keep me"
        );
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn rolls_back_when_new_version_fails_before_launched_marker() {
        let root = temp_root("rollback");
        let install = root.join("L4 Code");
        let staged = root.join("staged");
        let backup = root.join("backup");
        let failed = root.join("failed");
        let result_path = root.join("state").join("result.json");
        let marker_path = root.join("state").join("launched.txt");
        fs::create_dir_all(install.join("resources")).unwrap();
        fs::create_dir_all(staged.join("resources")).unwrap();
        fs::create_dir_all(root.join("state")).unwrap();

        fs::write(install.join("resources/app.asar"), "old").unwrap();
        fs::write(staged.join("resources/app.asar"), "broken-new").unwrap();
        let token = "tok-fail-9999";
        let _old_exe = make_mock_app(&install, &marker_path, token, false);
        let new_exe = make_mock_app(&staged, &marker_path, token, false);
        let exe_name = new_exe.file_name().unwrap().to_string_lossy().to_string();

        let job = UpdateJob {
            kind: JobKind::WindowsDir,
            install_path: install.clone(),
            staged_path: staged,
            backup_path: backup.clone(),
            failed_path: failed.clone(),
            launch_exe: install.join(&exe_name),
            launch_args: vec![format!("--l4-update-token={token}")],
            launch_with_open: false,
            result_path,
            launched_marker_path: marker_path,
            token: token.to_string(),
            from_version: "0.2.3".to_string(),
            to_version: "0.2.4".to_string(),
            old_manifest_files: vec![exe_name, "resources/app.asar".to_string()],
            lock_timeout_ms: 2_000,
            launch_timeout_ms: 2_000,
        };

        let res = execute_job(&job);
        assert_eq!(res.status, "rolled-back");
        assert_eq!(
            fs::read_to_string(install.join("resources/app.asar")).unwrap(),
            "old"
        );
        assert!(failed.join("resources/app.asar").is_file());
        let _ = fs::remove_dir_all(&root);
    }

    #[cfg(windows)]
    #[test]
    fn locked_install_dir_leaves_old_install_untouched() {
        use std::os::windows::fs::OpenOptionsExt;

        let root = temp_root("locked");
        let install = root.join("L4 Code");
        let staged = root.join("staged");
        let backup = root.join("backup");
        let failed = root.join("failed");
        let result_path = root.join("state").join("result.json");
        let marker_path = root.join("state").join("launched.txt");
        fs::create_dir_all(&install).unwrap();
        fs::create_dir_all(&staged).unwrap();
        fs::create_dir_all(root.join("state")).unwrap();

        let locked_file = install.join("L4 Code.exe");
        fs::write(&locked_file, "old-exe").unwrap();
        fs::write(staged.join("L4 Code.exe"), "new-exe").unwrap();

        // Hold an exclusive handle with share_mode(0) so MoveFileExW fails with sharing violation.
        let _guard = fs::OpenOptions::new()
            .read(true)
            .write(true)
            .share_mode(0)
            .open(&locked_file)
            .unwrap();

        let job = UpdateJob {
            kind: JobKind::WindowsDir,
            install_path: install.clone(),
            staged_path: staged.clone(),
            backup_path: backup.clone(),
            failed_path: failed,
            launch_exe: install.join("nonexistent-relaunch.exe"),
            launch_args: vec![],
            launch_with_open: false,
            result_path: result_path.clone(),
            launched_marker_path: marker_path,
            token: "tok-locked".to_string(),
            from_version: "0.2.3".to_string(),
            to_version: "0.2.4".to_string(),
            old_manifest_files: vec!["L4 Code.exe".to_string()],
            lock_timeout_ms: 300,
            launch_timeout_ms: 500,
        };

        let res = execute_job(&job);
        drop(_guard);
        assert_eq!(res.status, "locked");
        assert!(!backup.exists());
        assert_eq!(fs::read_to_string(&locked_file).unwrap(), "old-exe");
        assert!(staged.join("L4 Code.exe").is_file());
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn special_chars_path_swap_succeeds() {
        // Test Unicode, spaces, quotes and shell metacharacters in install/staged/backup paths.
        let root = temp_root("中文 路径 $'!");
        let state_root = temp_root("state-ascii");
        let install = root.join("L4 Code");
        let staged = root.join("staged");
        let backup = root.join("backup");
        let failed = root.join("failed");
        let result_path = state_root.join("result.json");
        let marker_path = state_root.join("launched.txt");
        fs::create_dir_all(&install).unwrap();
        fs::create_dir_all(&staged).unwrap();

        let token = "tok-unicode-777";
        let _old = make_mock_app(&install, &marker_path, token, false);
        let new_exe = make_mock_app(&staged, &marker_path, token, true);
        let exe_name = new_exe.file_name().unwrap().to_string_lossy().to_string();

        let job = UpdateJob {
            kind: JobKind::WindowsDir,
            install_path: install.clone(),
            staged_path: staged,
            backup_path: backup,
            failed_path: failed,
            launch_exe: install.join(&exe_name),
            launch_args: vec![format!("--l4-update-token={token}")],
            launch_with_open: false,
            result_path,
            launched_marker_path: marker_path,
            token: token.to_string(),
            from_version: "0.2.3".to_string(),
            to_version: "0.2.4".to_string(),
            old_manifest_files: vec![exe_name],
            lock_timeout_ms: 2_000,
            launch_timeout_ms: 5_000,
        };

        let res = execute_job(&job);
        assert_eq!(res.status, "succeeded", "detail: {}", res.detail);
        let _ = fs::remove_dir_all(&root);
        let _ = fs::remove_dir_all(&state_root);
    }

    #[test]
    fn rename_path_handles_ampersand_percent_and_long_paths() {
        let root = temp_root("chars & % $ ' !");
        let deep = root
            .join("segment_a_012345678901234567890123456789")
            .join("segment_b_012345678901234567890123456789")
            .join("segment_c_012345678901234567890123456789")
            .join("segment_d_012345678901234567890123456789");
        fs::create_dir_all(&deep).unwrap();
        let src = deep.join("L4 Code");
        let dst = deep.join("L4 Code.bak");
        fs::create_dir_all(&src).unwrap();
        fs::write(src.join("ok.txt"), "ok").unwrap();
        win::rename_path(&src, &dst).unwrap();
        assert!(!src.exists());
        assert_eq!(fs::read_to_string(dst.join("ok.txt")).unwrap(), "ok");
        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn phase2_missing_stage_restores_original_install() {
        let root = temp_root("phase2-fail");
        let install = root.join("L4 Code");
        let staged = root.join("missing-staged");
        let backup = root.join("backup");
        let failed = root.join("failed");
        let result_path = root.join("state").join("result.json");
        let marker_path = root.join("state").join("launched.txt");
        fs::create_dir_all(&install).unwrap();
        fs::create_dir_all(root.join("state")).unwrap();
        fs::write(install.join("marker.txt"), "original").unwrap();

        let job = UpdateJob {
            kind: JobKind::WindowsDir,
            install_path: install.clone(),
            staged_path: staged,
            backup_path: backup.clone(),
            failed_path: failed,
            launch_exe: install.join("nonexistent.exe"),
            launch_args: vec![],
            launch_with_open: false,
            result_path,
            launched_marker_path: marker_path,
            token: "tok-p2".to_string(),
            from_version: "0.2.3".to_string(),
            to_version: "0.2.4".to_string(),
            old_manifest_files: vec!["marker.txt".to_string()],
            lock_timeout_ms: 200,
            launch_timeout_ms: 500,
        };

        let res = execute_job(&job);
        assert_eq!(res.status, "failed");
        assert!(!backup.exists());
        assert_eq!(
            fs::read_to_string(install.join("marker.txt")).unwrap(),
            "original"
        );
        let _ = fs::remove_dir_all(&root);
    }
}
