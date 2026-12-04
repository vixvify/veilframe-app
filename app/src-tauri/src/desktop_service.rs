use std::{
    fs, io,
    net::{Ipv4Addr, TcpListener},
    os::windows::process::CommandExt,
    path::PathBuf,
    process::{Child, Command, Stdio},
    sync::Mutex,
};

use tauri::{AppHandle, Manager};

const CREATE_NO_WINDOW: u32 = 0x08000000;

pub struct Service {
    pub port: u16,
    child: Mutex<Child>,
    work: PathBuf,
}

impl Service {
    pub fn start(app: &AppHandle) -> Result<Self, Box<dyn std::error::Error>> {
        let executable = app
            .path()
            .resource_dir()?
            .join("service")
            .join("veilframe-service.exe");
        let data = app.path().app_local_data_dir()?;
        fs::create_dir_all(&data)?;
        let listener = TcpListener::bind((Ipv4Addr::LOCALHOST, 0))?;
        let port = listener.local_addr()?.port();
        drop(listener);

        let work = data
            .join("jobs")
            .join(format!("{}-{port}", std::process::id()));
        fs::create_dir_all(&work)?;
        let log = fs::File::create(work.join("service.log"))?;
        let child = Command::new(executable)
            .args(["--port", &port.to_string()])
            .current_dir(&data)
            .env("TEMP", &work)
            .env("TMP", &work)
            .env("VEILFRAME_DESKTOP", "1")
            .env("VEILFRAME_MODEL_CACHE", data.join("models"))
            .env("YOLO_CONFIG_DIR", data.join("ultralytics"))
            .env("YOLO_AUTOINSTALL", "false")
            .env("PYTHONIOENCODING", "utf-8")
            .stdin(Stdio::null())
            .stdout(log.try_clone()?)
            .stderr(log)
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|error| {
                io::Error::new(
                    error.kind(),
                    format!("Could not start Veilframe service: {error}"),
                )
            })?;

        Ok(Self {
            port,
            child: Mutex::new(child),
            work,
        })
    }

    pub fn stop(&self) {
        if let Ok(mut child) = self.child.lock() {
            let _ = child.kill();
            let _ = child.wait();
            let _ = fs::remove_dir_all(&self.work);
        }
    }
}

impl Drop for Service {
    fn drop(&mut self) {
        self.stop();
    }
}
