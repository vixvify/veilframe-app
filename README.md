<p align="center">
  <img src="app/src-tauri/icons/icon.png" alt="Veilframe logo" width="96" height="96">
</p>

<h1 align="center">Veilframe</h1>

<p align="center">
  <a href="https://github.com/vixvify/veilframe-app/releases">
    <img src="https://img.shields.io/badge/Download%20for%20Windows-0078D4?style=for-the-badge" alt="Download for Windows">
  </a>
</p>

<p align="center">
  <strong>Blur faces, license plates, and objects in video on your Windows PC.</strong><br>
  Choose what to hide, fine-tune the blur on a timeline, and export an MP4.
</p>

<p align="center">
  <a href="#features">Features</a> ·
  <a href="#usage-guide">Usage guide</a> ·
  <a href="#run-from-source">Run from source</a> ·
  <a href="#build-a-windows-installer">Build an installer</a>
</p>

## Features

- **Local projects.** Reopen recent videos from the home screen and continue from saved detections, blur settings, and timeline edits.
- **Automatic detection.** Analyze faces, license plates, objects, or all three. Veilframe tracks detected targets as they move.
- **Selective blur.** Enable blur for individual targets or draw a custom region. Adjust blur width, height, and strength independently.
- **Timeline editing.** Drag clip edges to set the blur interval and use keyframes to refine a region as the subject moves.
- **Local processing.** Analyze and render video on your PC. Export an MP4 with the first source audio track when available.

## Install

Download `Veilframe_*_x64-setup.exe` from the Assets section of a [GitHub release](https://github.com/vixvify/veilframe-app/releases). Run the installer, then open **Veilframe** from the Start menu.

The Windows x64 installer includes the processing runtime and starts it with the app. Veilframe downloads the required models the first time you use a detection mode and reuses them from its local cache.

## Usage guide

1. Choose **Faces**, **Objects**, **License plates**, or **Mixed** and open an MP4, MOV, or WebM file. Analysis starts automatically.
2. Enable blur for the regions you want to hide under **Targets**, or use **Draw region** to create one. Use the outline toggle to hide detection boxes in the preview.
3. Select a target to adjust **Blur width**, **Blur height**, and **Blur strength**.
4. Drag either edge of its clip in the **Timeline** to set when the blur starts or ends. You can also enter an exact time in **Start (s)** or **End (s)**.
5. Click **Export MP4**. The download starts automatically with `-blur.mp4` appended to the original base name.

Back to projects saves the current edits before returning home. Each project stores a copy of the source video in the app’s local data, so you can reopen it after moving the original file. The browser preview keeps projects in its own browser profile.

## Run from source

You’ll need Node.js 24, stable Rust, and the [Tauri prerequisites for Windows](https://v2.tauri.app/start/prerequisites/). Start the local processing service with Docker Compose or Python.

<details>
<summary>Start the service with Docker Compose</summary>

Run these commands from the repository root.

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
docker compose up --build
```

To open the browser preview as well, run this command and visit [127.0.0.1:8080](http://127.0.0.1:8080).

```powershell
docker compose --profile preview up --build
```

</details>

<details>
<summary>Start the service with Python</summary>

Use Python 3.13 x64 and run these commands from the repository root.

```powershell
python -m venv service/.venv
./service/.venv/Scripts/python -m pip install --index-url https://download.pytorch.org/whl/cpu torch torchvision
./service/.venv/Scripts/python -m pip install -r requirement.txt
Set-Location service
./.venv/Scripts/python -m uvicorn app.main:app --reload
```

</details>

With the service running on port 8000, open another terminal at the repository root and start Tauri.

```powershell
Set-Location app
npm ci
npm run tauri dev
```

When running from source, object detection downloads `yolo11n.pt` automatically. Set `VEILFRAME_FACE_MODEL` and `VEILFRAME_PLATE_MODEL` to the paths of your face and plate weights. With Docker Compose, place the weights in `models/` and use paths under `/models/` in `.env`.

See the [architecture overview](docs/architecture.md) for the project structure and the video processing flow.

## Build a Windows installer

Install Python 3.13 x64 alongside the tools above. From the repository root, run the build script in PowerShell 7.

```powershell
./scripts/build-windows.ps1
```

The setup executable appears in `app/src-tauri/target/release/bundle/nsis/`.

The [Windows installer workflow](https://github.com/vixvify/veilframe-app/actions/workflows/windows-installer.yml) runs on demand or when you push a tag such as `v1.1.0`. The tagged commit must already contain the matching app version in `app/src-tauri/tauri.conf.json`. Download the `veilframe-windows-x64` artifact and attach the setup executable to the GitHub release.

## License

Veilframe source code is available under the [MIT License](LICENSE). See [Desktop dependencies](docs/desktop-dependencies.md) for third-party components and model sources.
