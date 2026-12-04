from PyInstaller.utils.hooks import collect_data_files, copy_metadata

datas = (
    collect_data_files("ultralytics")
    + collect_data_files("imageio_ffmpeg")
    + copy_metadata("ultralytics")
    + copy_metadata("lap")
)
analysis = Analysis(
    ["desktop_entry.py"],
    datas=datas,
    hiddenimports=["uvicorn.loops.asyncio", "uvicorn.protocols.http.h11_impl", "uvicorn.lifespan.on",
                   "ultralytics.trackers", "lap"],
    excludes=["IPython", "jupyter", "tkinter", "pytest"],
)
exe = EXE(PYZ(analysis.pure), analysis.scripts, [], exclude_binaries=True,
          name="veilframe-service", console=True, upx=False)
coll = COLLECT(exe, analysis.binaries, analysis.datas, name="veilframe-service", upx=False)
