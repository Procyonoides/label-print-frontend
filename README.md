# Label Print — Frontend

Aplikasi web untuk mencetak label barcode & stiker ke printer Zebra ZT411 (ZPL RAW),
ala ZebraDesigner: halaman **Print** (data dari database → preview → cetak), **Data**
(data barcode, kode model & warna), **Designer** (desain template label/stiker) dan **Pengaturan**.

Dibuat dengan React + TypeScript (Vite). Backend: repo `label-print-backend` (FastAPI, port 3100).

## Menjalankan

```
npm install
npm run dev      # http://localhost:5173
```

Backend harus sudah jalan (`uvicorn main:app --port 3100` di repo backend).
Alamat backend lain bisa diatur lewat file `.env`:

```
VITE_API_URL=http://alamat-server:3100
```

## Build

```
npm run build    # hasil di folder dist/
```
