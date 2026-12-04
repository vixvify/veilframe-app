<p align="center">
  <img src="app/src-tauri/icons/icon.png" alt="โลโก้ Veilframe" width="112">
</p>
<h1 align="center">Veilframe</h1>
<p align="center">แอป Windows สำหรับเบลอใบหน้า ป้ายทะเบียน และวัตถุในวิดีโอ</p>
<p align="center">
  <a href="https://github.com/vixvify/veilframe-app/releases/latest"><strong>ดาวน์โหลดสำหรับ Windows</strong></a>
</p>

## ติดตั้ง

1. เปิดหน้า [GitHub Releases](https://github.com/vixvify/veilframe-app/releases) แล้วดาวน์โหลดไฟล์ `Veilframe_*_x64-setup.exe` ใต้ Assets
2. เปิดตัวติดตั้ง แล้วเปิด **Veilframe** จาก Start Menu แอปจะเริ่มตัวประมวลผลให้เอง
3. ใช้อินเทอร์เน็ตตอนวิเคราะห์ด้วยแต่ละโหมดครั้งแรกเพื่อดาวน์โหลดโมเดล หลังจากนั้นแอปใช้โมเดลที่เก็บในเครื่องซ้ำได้

ตัวติดตั้งรองรับ Windows x64 และรวม runtime สำหรับประมวลผลบน CPU ผู้ใช้เปิดแอปได้ทันทีหลังติดตั้ง การวิเคราะห์และการเรนเดอร์ทำในเครื่อง

## วิธีใช้

1. เลือก **Faces** (ค่าเริ่มต้น), **Objects**, **License plates** หรือ **Mixed** แล้วเปิดไฟล์ MP4, MOV หรือ WebM แอปจะเริ่มวิเคราะห์และแสดงความคืบหน้า
2. เปิดเบลอเฉพาะรายการที่ต้องการใน **Targets** หรือใช้ **Draw region** วาดกรอบเอง ใช้ปุ่มเส้นประเพื่อซ่อนกรอบในพรีวิว
3. เลือกเป้าหมายแล้วปรับ **Blur width**, **Blur height** และ **Blur strength** ได้แยกกัน ใช้คีย์เฟรมเพื่อแก้ตำแหน่งกรอบระหว่างวัตถุเคลื่อนที่
4. ลากขอบซ้ายหรือขวาของคลิปใน **Timeline** เพื่อกำหนดจุดเริ่มและจุดสิ้นสุดของการเบลอ ช่อง **Start (s)** และ **End (s)** ใช้กรอกเวลาโดยตรงได้
5. กด **Export MP4** แอปจะดาวน์โหลดไฟล์ชื่อเดิมต่อท้ายด้วย `-blur.mp4` และเก็บแทร็กเสียงแรกของต้นฉบับเมื่อมี

## สำหรับนักพัฒนา

อ่าน [ภาพรวมระบบ](docs/architecture.md) สำหรับโครงสร้างโปรเจกต์ การวิเคราะห์ และเส้นทางการส่งออก

### สร้าง Windows installer

ใช้ Python 3.13 x64, Node.js 24, Rust stable และ [เครื่องมือ build ของ Tauri บน Windows](https://v2.tauri.app/start/prerequisites/) รันจาก root ด้วย PowerShell 7

```powershell
./scripts/build-windows.ps1
```

ไฟล์ `*-setup.exe` อยู่ใน `app/src-tauri/target/release/bundle/nsis/` เวิร์กโฟลว์ [Windows installer](https://github.com/vixvify/veilframe-app/actions/workflows/windows-installer.yml) สร้างไฟล์ให้เมื่อรันเองหรือ push tag ที่ตรงกับเวอร์ชันใน `tauri.conf.json` เช่น `v0.1.0` ดาวน์โหลด artifact `veilframe-windows-x64` แล้วแนบไฟล์ `*-setup.exe` ใน GitHub Release

<details>
<summary>รัน Tauri และ FastAPI ระหว่างพัฒนา</summary>

เปิด FastAPI จาก root ด้วย Docker หรือ Python

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
docker compose up --build
```

เพิ่ม `--profile preview` ในคำสั่ง Compose เพื่อเปิดเว็บพรีวิวที่ [127.0.0.1:8080](http://127.0.0.1:8080) FastAPI ใช้พอร์ต 8000 ตามค่าเริ่มต้น

หากใช้ Python โดยตรง

```powershell
python -m venv service/.venv
./service/.venv/Scripts/python -m pip install --index-url https://download.pytorch.org/whl/cpu torch torchvision
./service/.venv/Scripts/python -m pip install -r requirement.txt
Set-Location service
./.venv/Scripts/python -m uvicorn app.main:app --reload
```

เปิดอีกเทอร์มินัลจาก root เพื่อเริ่ม Tauri

```powershell
Set-Location app
npm ci
npm run tauri dev
```

สำหรับการรัน service แบบพัฒนา `yolo11n.pt` จะดาวน์โหลดอัตโนมัติในโหมด **Objects** ส่วนหน้าคนและป้ายทะเบียนใช้ไฟล์ที่กำหนดใน `VEILFRAME_FACE_MODEL` และ `VEILFRAME_PLATE_MODEL` ถ้าใช้ Docker ให้วาง weights ใน `models/` แล้วอ้างถึงด้วย path `/models/...` ใน `.env` ถ้าใช้ Python โดยตรงให้ตั้งตัวแปรเป็น path ของไฟล์บนเครื่อง

</details>

## สัญญาอนุญาต

ซอร์ส Veilframe ใช้ [MIT](LICENSE) รายการส่วนประกอบและโมเดลจากผู้เผยแพร่ภายนอกอยู่ใน [Desktop dependencies](docs/desktop-dependencies.md)
