#[cfg(windows)]
use std::ffi::OsStr;
#[cfg(windows)]
use std::os::windows::ffi::OsStrExt;
use std::path::Path;

#[cfg(windows)]
#[link(name = "kernel32")]
unsafe extern "system" {
    fn MoveFileExW(lpExistingFileName: *const u16, lpNewFileName: *const u16, dwFlags: u32) -> i32;
}

#[cfg(windows)]
#[repr(C)]
#[derive(Clone, Copy)]
struct FileTime {
    dw_low_date_time: u32,
    dw_high_date_time: u32,
}

#[cfg(windows)]
#[repr(C)]
#[derive(Clone, Copy)]
struct RmUniqueProcess {
    dw_process_id: u32,
    process_start_time: FileTime,
}

#[cfg(windows)]
#[repr(C)]
#[derive(Clone, Copy)]
struct RmProcessInfo {
    process: RmUniqueProcess,
    str_app_name: [u16; 256],
    str_service_short_name: [u16; 64],
    application_type: u32,
    app_status: u32,
    ts_session_id: u32,
    b_restartable: i32,
}

#[cfg(windows)]
#[link(name = "rstrtmgr")]
unsafe extern "system" {
    fn RmStartSession(pSessionHandle: *mut u32, dwSessionFlags: u32, strSessionKey: *mut u16)
        -> u32;
    fn RmRegisterResources(
        dwSessionHandle: u32,
        nFiles: u32,
        rgsFileNames: *const *const u16,
        nApplications: u32,
        rgApplications: *const RmUniqueProcess,
        nServices: u32,
        rgsServiceNames: *const *const u16,
    ) -> u32;
    fn RmGetList(
        dwSessionHandle: u32,
        pnProcInfoNeeded: *mut u32,
        pnProcInfo: *mut u32,
        rgAffectedApps: *mut RmProcessInfo,
        lpdwRebootReasons: *mut u32,
    ) -> u32;
    fn RmEndSession(dwSessionHandle: u32) -> u32;
}

#[cfg(windows)]
pub fn to_wide_path(path: &Path) -> Vec<u16> {
    let raw = path.as_os_str();
    let mut wide: Vec<u16> = raw.encode_wide().collect();
    // Apply extended-length prefix for absolute local paths near or exceeding MAX_PATH.
    if wide.len() >= 240 && !wide.starts_with(&[b'\\' as u16, b'\\' as u16]) {
        if let Some(s) = raw.to_str() {
            let normalized = s.replace('/', "\\");
            if normalized.len() >= 3 && normalized.as_bytes()[1] == b':' && normalized.as_bytes()[2] == b'\\' {
                let prefixed = format!("\\\\?\\{normalized}");
                wide = OsStr::new(&prefixed).encode_wide().collect();
            }
        }
    }
    wide.push(0);
    wide
}

pub fn rename_path(from: &Path, to: &Path) -> std::io::Result<()> {
    #[cfg(windows)]
    {
        let src = to_wide_path(from);
        let dst = to_wide_path(to);
        let ok = unsafe { MoveFileExW(src.as_ptr(), dst.as_ptr(), 0) };
        if ok != 0 {
            Ok(())
        } else {
            Err(std::io::Error::last_os_error())
        }
    }
    #[cfg(not(windows))]
    {
        std::fs::rename(from, to)
    }
}

#[cfg(windows)]
fn utf16_z_to_string(buf: &[u16]) -> String {
    let end = buf.iter().position(|&c| c == 0).unwrap_or(buf.len());
    String::from_utf16_lossy(&buf[..end]).trim().to_string()
}

pub fn find_locking_processes(install_dir: &Path, candidate_files: &[String]) -> Vec<String> {
    #[cfg(not(windows))]
    {
        let _ = (install_dir, candidate_files);
        Vec::new()
    }
    #[cfg(windows)]
    {
        let mut wide_files: Vec<Vec<u16>> = Vec::new();
        for rel in candidate_files {
            if wide_files.len() >= 64 {
                break;
            }
            let lower = rel.to_ascii_lowercase();
            if !(lower.ends_with(".exe")
                || lower.ends_with(".dll")
                || lower.ends_with(".node")
                || lower.ends_with(".asar"))
            {
                continue;
            }
            let full = install_dir.join(rel);
            if full.is_file() {
                wide_files.push(to_wide_path(&full));
            }
        }
        if wide_files.is_empty() {
            return Vec::new();
        }
        let ptrs: Vec<*const u16> = wide_files.iter().map(|w| w.as_ptr()).collect();
        let mut session: u32 = 0;
        let mut key: [u16; 64] = [0; 64];
        let start_rc = unsafe { RmStartSession(&mut session, 0, key.as_mut_ptr()) };
        if start_rc != 0 {
            return Vec::new();
        }
        let mut results = Vec::new();
        let reg_rc = unsafe {
            RmRegisterResources(
                session,
                ptrs.len() as u32,
                ptrs.as_ptr(),
                0,
                std::ptr::null(),
                0,
                std::ptr::null(),
            )
        };
        if reg_rc == 0 {
            let mut needed: u32 = 0;
            let mut count: u32 = 0;
            let mut reasons: u32 = 0;
            let rc1 = unsafe {
                RmGetList(
                    session,
                    &mut needed,
                    &mut count,
                    std::ptr::null_mut(),
                    &mut reasons,
                )
            };
            const ERROR_MORE_DATA: u32 = 234;
            if (rc1 == ERROR_MORE_DATA || rc1 == 0) && needed > 0 {
                let cap = needed.min(32) as usize;
                let mut infos = vec![
                    RmProcessInfo {
                        process: RmUniqueProcess {
                            dw_process_id: 0,
                            process_start_time: FileTime {
                                dw_low_date_time: 0,
                                dw_high_date_time: 0,
                            },
                        },
                        str_app_name: [0; 256],
                        str_service_short_name: [0; 64],
                        application_type: 0,
                        app_status: 0,
                        ts_session_id: 0,
                        b_restartable: 0,
                    };
                    cap
                ];
                count = cap as u32;
                let rc2 = unsafe {
                    RmGetList(
                        session,
                        &mut needed,
                        &mut count,
                        infos.as_mut_ptr(),
                        &mut reasons,
                    )
                };
                if rc2 == 0 || rc2 == ERROR_MORE_DATA {
                    for info in infos.into_iter().take(count as usize) {
                        let pid = info.process.dw_process_id;
                        let name = utf16_z_to_string(&info.str_app_name);
                        let label = if name.is_empty() {
                            format!("PID {pid}")
                        } else {
                            format!("{name} (PID {pid})")
                        };
                        if !results.contains(&label) {
                            results.push(label);
                        }
                    }
                }
            }
        }
        unsafe {
            RmEndSession(session);
        }
        results
    }
}
