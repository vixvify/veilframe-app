# Veilframe

แอปเดสก์ท็อปสำหรับเบลอใบหน้า ป้ายทะเบียน และวัตถุในวิดีโอแบบรายเป้าหมาย นำเข้าวิดีโอแล้วใช้ editor วาดกรอบ เลือกประเภท เปิดหรือปิดเบลอ ปรับความแรง และตั้งช่วงเวลาแยกกันบนไทม์ไลน์ ใช้คีย์เฟรมเปลี่ยนตำแหน่งและขนาดกรอบขณะวัตถุเคลื่อนที่ได้

เลือกโหมด **Faces**, **Objects**, **License plates** หรือ **Mixed** แล้วเปิดวิดีโอ ค่าเริ่มต้นคือ **Faces** editor จะเริ่มวิเคราะห์ประเภทที่เลือกในเครื่องทันที พร้อมแสดงความคืบหน้าบนพรีวิว YOLO และ ByteTrack คืนกรอบพร้อมคีย์เฟรมแยกตามเป้าหมาย เปิดเบลอเฉพาะรายการที่ต้องการ ปรับ **Blur area** เพื่อขยายพื้นที่เบลอตลอดแทร็ก และกดปุ่มกรอบเส้นประเพื่อซ่อนเส้นกรอบในพรีวิว

กด **Export MP4** เพื่อเรนเดอร์เป้าหมายที่เลือกและเก็บแทร็กเสียงแรกของต้นฉบับ เมื่อเสร็จ editor จะเริ่มดาวน์โหลดเองโดยใช้ชื่อต้นฉบับต่อท้ายด้วย `-blur.mp4` และมีปุ่ม **Download MP4** ให้กดซ้ำได้

## โครงสร้าง

```text
veilframe/
├── app/
│   ├── src/
│   │   ├── app/                  จุดเริ่มต้นและโครงหน้าจอ
│   │   ├── features/redaction/   UI และสถานะสำหรับเบลอวิดีโอ
│   │   └── shared/               UI ที่ใช้ร่วมกัน
│   ├── src-tauri/                แอปเดสก์ท็อป Tauri
│   └── Dockerfile                พรีวิว UI ในเบราว์เซอร์
├── service/
│   ├── app/
│   │   ├── api/                  เส้นทาง FastAPI
│   │   ├── redaction/            YOLO, งานประมวลผล และ pipeline ส่งออก
│   │   └── main.py               จุดเริ่มต้นของ API
│   ├── pyproject.toml
│   └── Dockerfile                FastAPI
├── docs/architecture.md
├── .env.example
├── compose.yaml
├── requirement.txt
└── LICENSE
```

อ่านการไหลของข้อมูลและหน้าที่ของแต่ละส่วนได้ใน [ภาพรวมระบบ](docs/architecture.md)

## รันเดสก์ท็อป

เปิด FastAPI ด้วย Docker หรือรันโดยตรงตามด้านล่าง แล้วเปิดเดสก์ท็อปจากอีกเทอร์มินัล ใช้ Node.js 22.12+ และ [เครื่องมือที่ Tauri ระบุสำหรับระบบปฏิบัติการ](https://v2.tauri.app/start/prerequisites/)

```powershell
cd app
npm ci
npm run tauri dev
```

ถ้าต้องการดูเฉพาะ UI ให้ใช้ `npm run dev` ใน `app/` แล้วเปิด [127.0.0.1:1420](http://127.0.0.1:1420)

ถ้า Windows แจ้ง `No active Node.js version is configured` ให้ใช้ `nvm list` แล้วเปิดใช้ Node.js เวอร์ชันที่ติดตั้ง เช่น `nvm use 24.15.0` จากนั้นตรวจด้วย `node --version` ก่อนรันคำสั่งข้างต้น

## รันด้วย Docker

รันจาก root แล้วคัดลอก `.env.example` เป็น `.env` หากต้องการแก้ IP หรือพอร์ตที่เปิดบนเครื่อง Compose อ่าน `.env` อัตโนมัติ ค่าเริ่มต้นคือ FastAPI ที่พอร์ต 8000 และพรีวิว UI ที่พอร์ต 8080 บน `127.0.0.1`

```powershell
if (!(Test-Path .env)) { Copy-Item .env.example .env }
docker compose up --build
```

เพิ่ม profile `preview` เพื่อเปิด [พรีวิว UI](http://127.0.0.1:8080) ควบคู่กัน

```powershell
docker compose --profile preview up --build
```

ตรวจ API ได้ที่ [Health check](http://127.0.0.1:8000/api/health) และ [OpenAPI docs](http://127.0.0.1:8000/docs)

## รัน FastAPI โดยตรงบน Windows

รันจาก root ตัวอย่างนี้ใช้ Python 3.13 และ PyTorch สำหรับ CPU ไฟล์ `requirement.txt` ติดตั้ง service พร้อม YOLO จาก `service/pyproject.toml`

```powershell
python -m venv service\.venv
.\service\.venv\Scripts\python -m pip install --index-url https://download.pytorch.org/whl/cpu torch torchvision
.\service\.venv\Scripts\python -m pip install -r requirement.txt
cd service
.\.venv\Scripts\python -m uvicorn app.main:app --reload
```

สำหรับการวาดกรอบและส่งออกเอง ให้ติดตั้งด้วย `pip install -e ./service` จาก root หรือกำหนด `VEILFRAME_INSTALL_INFERENCE=0` สำหรับ Docker

## โมเดล YOLO

`yolo11n.pt` ถูกดาวน์โหลดจาก Ultralytics ครั้งแรกที่วิเคราะห์ด้วย **Objects** หรือ **Mixed** สำหรับใบหน้าและป้ายทะเบียน ให้ใช้ weights แบบ Ultralytics YOLO ที่ฝึกมาสำหรับงานนั้นโดยเฉพาะ สำหรับ Docker วางไฟล์ในโฟลเดอร์ `models/` ที่ root แล้วตั้งค่าใน `.env`

```dotenv
VEILFRAME_FACE_MODEL=/models/face.pt
VEILFRAME_PLATE_MODEL=/models/plate.pt
```

เมื่อรัน FastAPI โดยตรง ให้ตั้งตัวแปรเดียวกันในเทอร์มินัลด้วย path ของไฟล์บนเครื่องก่อนเปิด Uvicorn ถ้ายังไม่มี weights เฉพาะ สามารถวาดกรอบใบหน้าและป้ายทะเบียนเองได้

## การส่งไฟล์ระหว่าง editor กับ FastAPI

Editor ส่ง `File` เป็น request body แบบ `application/octet-stream` ไปที่ `POST /api/redaction/jobs` แล้วเก็บ job ID ไว้ใช้เรียก `/detect` และ `/export` งานทั้งสองใช้ `GET /api/redaction/jobs/{id}` เพื่อติดตามสถานะ ส่วน `/download` ส่งไฟล์ MP4 กลับมา การส่งออกใช้กรอบและคีย์เฟรมล่าสุดที่เลือกใน editor

Vite และพรีวิว Docker ส่งคำขอ `/api` ผ่าน proxy ส่วนแอป Tauri ที่ build แล้วเรียก FastAPI ผ่าน loopback โดยตรง หากเปลี่ยน `VEILFRAME_SERVICE_PORT` ให้ build แอป Tauri ใหม่เพื่อใช้พอร์ตนั้น

## สัญญาอนุญาต

[MIT](LICENSE)
