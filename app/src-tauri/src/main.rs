#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use tauri::AppHandle;

#[cfg(feature = "bundled-service")]
mod desktop_service;

#[tauri::command]
fn service_port(app: AppHandle) -> Option<u16> {
    #[cfg(feature = "bundled-service")]
    {
        use tauri::Manager;
        app.try_state::<desktop_service::Service>()
            .map(|service| service.port)
    }
    #[cfg(not(feature = "bundled-service"))]
    {
        let _ = app;
        None
    }
}

fn main() {
    let builder = tauri::Builder::default().invoke_handler(tauri::generate_handler![service_port]);

    #[cfg(feature = "bundled-service")]
    let builder = builder.setup(|app| {
        let service = desktop_service::Service::start(app.handle())?;
        use tauri::Manager;
        app.manage(service);
        Ok(())
    });

    builder
        .build(tauri::generate_context!())
        .expect("could not start Veilframe")
        .run(|_app, _event| {
            #[cfg(feature = "bundled-service")]
            if let tauri::RunEvent::Exit = _event {
                use tauri::Manager;
                if let Some(service) = _app.try_state::<desktop_service::Service>() {
                    service.stop();
                }
            }
        });
}
