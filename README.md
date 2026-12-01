# Veilframe

แอปเดสก์ท็อปสำหรับเบลอใบหน้า ป้ายทะเบียน และวัตถุในวิดีโอแบบรายเป้าหมาย นำเข้าวิดีโอแล้วใช้ editor วาดกรอบ เลือกประเภท เปิดหรือปิดเบลอ ปรับความแรง และตั้งช่วงเวลาแยกกันบนไทม์ไลน์ ใช้คีย์เฟรมเปลี่ยนตำแหน่งและขนาดกรอบขณะวัตถุเคลื่อนที่ได้

การเบลอในรุ่นนี้แสดงในพรีวิวบนเครื่อง FastAPI มี health check และจุดสำหรับต่อ YOLO เพื่อตรวจจับและส่งออกวิดีโอในขั้นถัดไป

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
│   │   ├── redaction/            จุดต่อ YOLO และ pipeline
│   │   └── main.py               จุดเริ่มต้นของ API
│   ├── pyproject.toml
│   └── Dockerfile                FastAPI
├── .env.example
├── compose.yaml
└── LICENSE
```

## รันเดสก์ท็อป

ใช้ Node.js 22.12+ และ [เครื่องมือที่ Tauri ระบุสำหรับระบบปฏิบัติการ](https://v2.tauri.app/start/prerequisites/)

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
Copy-Item .env.example .env
docker compose up --build
```

เพิ่ม profile `preview` เพื่อเปิด [พรีวิว UI](http://127.0.0.1:8080) ควบคู่กัน

```powershell
docker compose --profile preview up --build
```

ตรวจ API ได้ที่ [Health check](http://127.0.0.1:8000/api/health) และ [OpenAPI docs](http://127.0.0.1:8000/docs)

## รัน FastAPI โดยตรงบน Windows

ใช้ Python 3.10 ขึ้นไป

```powershell
cd service
python -m venv .venv
.\.venv\Scripts\python -m pip install -e .
.\.venv\Scripts\python -m uvicorn app.main:app --reload
```

Ultralytics อยู่ใน optional extra `inference` ของ `service/pyproject.toml` โครง API นี้เปิดใช้งานได้โดยมีเพียง FastAPI และ Uvicorn เป็น dependencies หลัก

## สัญญาอนุญาต

[MIT](LICENSE)
