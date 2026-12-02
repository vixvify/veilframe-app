# ภาพรวมระบบ Veilframe

Veilframe เป็น editor สำหรับเบลอส่วนที่เลือกในวิดีโอ โดย Tauri และ React ดูแลการนำเข้า พรีวิว และแก้กรอบ ส่วน FastAPI ประมวลผลวิดีโอในเครื่องด้วย YOLO, ByteTrack, PyAV และ FFmpeg ผู้ใช้เปิดเบลอเฉพาะเป้าหมายที่ต้องการและส่งออกเป็น MP4 ได้

## ส่วนประกอบ

| ส่วน | หน้าที่ | ตำแหน่ง |
| --- | --- | --- |
| Editor | เล่นวิดีโอจากไฟล์ต้นฉบับ จัดการรายการเป้าหมาย ไทม์ไลน์ และคีย์เฟรม แล้วส่งเฉพาะเป้าหมายที่เปิดเบลอไปเรนเดอร์ | `app/src/features/redaction/` |
| Desktop และพรีวิว | Tauri เปิด editor ใน WebView ส่วน Vite สำหรับพัฒนาและ Nginx ใน Docker ส่งคำขอ `/api` ไปยัง FastAPI | `app/src-tauri/`, `app/vite.config.ts`, `app/nginx.conf` |
| API และสถานะงาน | รับไฟล์เป็นสตรีม เก็บ job ID และส่งสถานะประมวลผลหรือไฟล์ MP4 | `service/app/api/redaction.py`, `service/app/redaction/jobs.py` |
| ตรวจจับ | YOLO หาตำแหน่งเป้าหมายและ ByteTrack ใช้รหัสติดตามเพื่อรวมตำแหน่งตามเวลาเป็นคีย์เฟรมของแต่ละชิ้น | `service/app/redaction/yolo.py` |
| เรนเดอร์ | ปรับวิดีโอให้อยู่ในรูปแบบเดียวกัน คำนวณตำแหน่งกรอบในแต่ละเฟรม แล้วเข้ารหัส MP4 พร้อมแทร็กเสียงแรกเมื่อมี | `service/app/redaction/pipeline.py` |

## จากการนำเข้าถึงดาวน์โหลด

```mermaid
sequenceDiagram
    actor User as ผู้ใช้
    participant Editor as Veilframe editor
    participant API as FastAPI
    participant Worker as Redaction worker

    User->>Editor: เลือกวิดีโอ
    Editor->>API: POST /api/redaction/jobs ส่งไฟล์เป็น binary
    API-->>Editor: คืน job ID
    Editor->>API: POST /detect
    API->>Worker: ตรวจจับและติดตามเป้าหมาย
    loop ระหว่างวิเคราะห์
        Editor->>API: GET สถานะงาน
        API-->>Editor: ส่งเปอร์เซ็นต์ความคืบหน้า
    end
    API-->>Editor: ส่งเป้าหมายและคีย์เฟรม
    User->>Editor: เลือกและปรับกรอบ แล้วกด Export MP4
    Editor->>API: POST /export พร้อมกรอบที่เปิดเบลอ
    API->>Worker: เรนเดอร์ MP4
    loop ระหว่างเรนเดอร์
        Editor->>API: GET สถานะงาน
        API-->>Editor: ส่งเปอร์เซ็นต์ความคืบหน้า
    end
    Editor->>API: GET /download เมื่อเรนเดอร์เสร็จ
    API-->>User: ดาวน์โหลด MP4
```

เมื่อเปิดวิดีโอ editor จะเริ่มอัปโหลดและวิเคราะห์อัตโนมัติ กรอบที่ตรวจพบเริ่มโดยปิดเบลอไว้ ผู้ใช้เปิดเบลอ วาดกรอบเอง หรือแก้คีย์เฟรมได้ **Blur area** ขยายกรอบรอบตำแหน่งที่คำนวณจากคีย์เฟรมทุกเฟรม และจำกัดให้อยู่ในขอบวิดีโอ ปุ่มซ่อนกรอบมีผลกับเส้นกรอบในพรีวิว ส่วนการเบลอในไฟล์ส่งออกขึ้นกับเป้าหมายที่เปิดเบลอและความแรงของแต่ละเป้าหมาย

## สัญญา API

| คำขอ | ความหมาย |
| --- | --- |
| `POST /api/redaction/jobs` | ส่งไบต์ของไฟล์ด้วย `application/octet-stream` และรับ job ID |
| `POST /api/redaction/jobs/{id}/detect` | เริ่มงานตรวจจับ |
| `GET /api/redaction/jobs/{id}` | อ่าน phase, progress, รายการเป้าหมาย หรือข้อผิดพลาด |
| `POST /api/redaction/jobs/{id}/export` | ส่งกรอบพร้อมคีย์เฟรม ช่วงเวลา ความแรง และค่า padding เป็น JSON |
| `GET /api/redaction/jobs/{id}/download` | รับไฟล์ `veilframe-redacted.mp4` เมื่อเรนเดอร์เสร็จ |

ตำแหน่งและขนาดกรอบเป็นสัดส่วน 0 ถึง 1 ของเฟรม เวลาใช้หน่วยวินาที และ `padding` เป็นเปอร์เซ็นต์ที่เพิ่มจากความกว้างและความสูงเดิม พรีวิวกับตัวเรนเดอร์ใช้หลักการคำนวณเดียวกัน

## การรันและข้อมูลชั่วคราว

- ค่าเริ่มต้นเปิด FastAPI ที่พอร์ต 8000 และพรีวิว Docker ที่พอร์ต 8080 บน loopback ฟังก์ชันเดสก์ท็อปใช้ FastAPI ในเครื่อง
- การตรวจวัตถุทั่วไปใช้ `yolo11n.pt` ส่วนใบหน้าและป้ายทะเบียนใช้ weights เฉพาะที่ตั้งใน `.env` ค่าเริ่มต้นเก็บตัวอย่างสำหรับตรวจจับประมาณ 8 เฟรมต่อวินาที
- FastAPI รับไฟล์ได้สูงสุด 512 MiB ตามค่าเริ่มต้น และประมวลผลงานครั้งละหนึ่งงานใน worker thread สถานะงานอยู่ในหน่วยความจำ ส่วนวิดีโอต้นฉบับและ MP4 อยู่ในโฟลเดอร์ชั่วคราวของ service ไฟล์ที่ผู้ใช้ดาวน์โหลดจะอยู่ในโฟลเดอร์ดาวน์โหลดของเครื่อง
- งานที่ไม่ได้ใช้งานเกินสองชั่วโมงจะถูกล้างเมื่อมีอัปโหลดใหม่ และโฟลเดอร์ชั่วคราวถูกล้างเมื่อปิด service ตามปกติ

## การตรวจใน GitHub Actions

`ci.yml` รันเมื่อมี commit เข้า `main` และใช้ซ้ำจาก `pr.yml` เมื่อตอนเปิด PR เปิดใหม่ หรือเพิ่ม commit ชุดตรวจ build Tauri บน Windows และทดสอบ FastAPI กับพรีวิวผ่าน Docker Compose

คำสั่งติดตั้ง รัน และตั้ง weights อยู่ใน [README](../README.md)
