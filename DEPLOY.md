# Tove Heritage — Production Deployment Guide (Hostinger Ubuntu 22.04/24.04 LTS)

Panduan langkah demi langkah men-deploy **Tove Heritage** (`toveheritage.org` + `api.toveheritage.org`) di VPS Hostinger menggunakan Ubuntu LTS, Node.js LTS, Nginx, PM2, dan Certbot SSL (**tanpa Docker**).

---

## Prasyarat DNS (Domain Panel)

Pastikan A-Record di DNS domain `toveheritage.org` sudah diarahkan ke IP publik VPS Hostinger Anda:
- `@` (`toveheritage.org`) → `<IP_VPS_ANDA>`
- `www` (`www.toveheritage.org`) → `<IP_VPS_ANDA>`
- `api` (`api.toveheritage.org`) → `<IP_VPS_ANDA>`

---

## 1. Setup Awal Server Ubuntu & Dependensi

Login via SSH ke VPS Anda lalu jalankan:

```bash
sudo apt update && sudo apt upgrade -y
sudo apt install -y curl git nginx ufw certbot python3-certbot-nginx
```

### Install Node.js LTS (22.x) & PM2

```bash
curl -fsSL https://deb.nodesource.com/setup_22.x | sudo -E bash -
sudo apt install -y nodejs
node -v && npm -v

sudo npm install -g pm2
```

---

## 2. Konfigurasi Firewall UFW

Buka hanya port SSH (`22`) dan HTTP/HTTPS (`Nginx Full`: `80` & `443`). Port backend `5000` tetap **tertutup** dari internet sehingga API hanya bisa diakses melalui Nginx reverse proxy.

```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw --force enable
sudo ufw status
```

---

## 3. Clone Repository & Struktur Direktori

```bash
sudo mkdir -p /var/www/tove-heritage
sudo chown -R $USER:$USER /var/www/tove-heritage
git clone <URL_REPO_GIT_ANDA> /var/www/tove-heritage
cd /var/www/tove-heritage
mkdir -p logs
```

---

## 4. Konfigurasi File `.env` Production Secara Manual

### A. Backend `.env` (Rahasia Server — Tidak Pernah di Git)

Buat JWT secret acak dulu:
```bash
openssl rand -hex 32
```

Buat file `.env` dari template dan edit dengan `nano`:
```bash
cp /var/www/tove-heritage/backend/.env.example /var/www/tove-heritage/backend/.env
nano /var/www/tove-heritage/backend/.env
```

Pastikan variabel berikut terisi benar:
- `NODE_ENV=production`
- `PORT=5000`
- `FRONTEND_URL="https://toveheritage.org"`
- `CORS_ORIGINS="https://toveheritage.org,https://www.toveheritage.org"`
- `DATABASE_URL` → Transaction Pooler Supabase (`...pooler.supabase.com:6543/postgres?pgbouncer=true`)
- `DIRECT_URL` → Session Pooler Supabase (`...pooler.supabase.com:5432/postgres`)
- `SUPABASE_URL` & `SUPABASE_SERVICE_ROLE_KEY` (opsional jika menggunakan storage admin)
- `JWT_SECRET` → hasil `openssl rand -hex 32` di atas
- `STELLAR_NETWORK=TESTNET` (atau `PUBLIC` saat Mainnet)
- `STELLAR_HORIZON_URL=https://horizon-testnet.stellar.org`
- `STELLAR_SOROBAN_RPC_URL=https://soroban-testnet.stellar.org`
- `STELLAR_NETWORK_PASSPHRASE="Test SDF Network ; September 2015"`
- `TH_WALLET_PUBLIC_KEY` & `TH_WALLET_SECRET_KEY` (hanya di backend `.env`!)

Simpan di `nano`: tekan `Ctrl + O`, `Enter`, lalu `Ctrl + X`.

### B. Frontend `.env` (Hanya Variabel Publik)

```bash
cp /var/www/tove-heritage/frontend/.env.example /var/www/tove-heritage/frontend/.env
nano /var/www/tove-heritage/frontend/.env
```

Isi:
```env
VITE_API_URL=https://api.toveheritage.org/api
VITE_STELLAR_NETWORK=TESTNET
VITE_STELLAR_HORIZON_URL=https://horizon-testnet.stellar.org
VITE_STELLAR_NETWORK_PASSPHRASE="Test SDF Network ; September 2015"
VITE_TH_WALLET_PUBLIC_KEY=G_PUBLIC_KEY_TOVE_HERITAGE
```
> **Keamanan:** Jangan pernah menaruh `TH_WALLET_SECRET_KEY` atau `SUPABASE_SERVICE_ROLE_KEY` di `.env` frontend.

---

## 5. Build Awal, Database Sync & PM2 Startup

### A. Build Backend & Sinkronisasi Prisma
```bash
cd /var/www/tove-heritage/backend
npm ci
npx prisma generate

# Jika database Supabase belum memakai folder prisma/migrations:
npx prisma db push
# (Atau jika sudah memakai migration files: npx prisma migrate deploy)

npm run build

# Opsional saat deploy pertama kali jika database masih kosong:
npm run prisma:seed:prod
```

### B. Build Frontend
```bash
cd /var/www/tove-heritage/frontend
npm ci
npm run build
```

### C. Jalankan & Simpan PM2 Startup
```bash
cd /var/www/tove-heritage
pm2 start ecosystem.config.cjs --env production
pm2 startup
```
> Jalankan perintah `sudo env PATH=...` yang dicetak oleh `pm2 startup`, lalu kunci proses saat ini:
```bash
pm2 save
pm2 status
curl -fsS http://127.0.0.1:5000/api/health
```

---

## 6. Aktifkan Nginx & Certbot HTTPS SSL

```bash
sudo cp /var/www/tove-heritage/deploy/nginx-toveheritage.conf /etc/nginx/sites-available/toveheritage.conf
sudo ln -sf /etc/nginx/sites-available/toveheritage.conf /etc/nginx/sites-enabled/toveheritage.conf
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t
sudo systemctl reload nginx
```

### Terbitkan Sertifikat SSL Gratis (Wajib agar Freighter Wallet Berjalan)
```bash
sudo certbot --nginx -d toveheritage.org -d www.toveheritage.org -d api.toveheritage.org
```
Ikuti prompt email & persetujui redirect otomatis HTTP → HTTPS (`Redirect`). Verifikasi auto-renewal:
```bash
sudo certbot renew --dry-run
```

---

## 7. Otomasi Deploy Saat Ada Update (`git push`)

Setiap kali ada pembaruan kode di branch `main`:

```bash
cd /var/www/tove-heritage
chmod +x deploy.sh
./deploy.sh
```
*(Jika `deploy.sh` pernah di-edit dari Windows dan muncul error `\r`, bersihkan sekali dengan `sed -i 's/\r$//' deploy.sh`.)*

---

## 8. Monitoring, Verifikasi & Rollback Cepat

### Monitoring Log & Status
```bash
pm2 status
pm2 logs tove-heritage-api --lines 100
sudo tail -n 100 /var/log/nginx/toveheritage-api.error.log
sudo tail -n 100 /var/log/nginx/toveheritage-frontend.error.log
curl -fsS https://api.toveheritage.org/api/health
```

### Rollback Jika Build/Release Bermasalah
```bash
cd /var/www/tove-heritage
git log --oneline -n 5
git checkout <COMMIT_HASH_SEBELUMNYA>

cd backend && npm ci && npx prisma generate && npm run build
cd ../frontend && npm ci && npm run build
cd ..
pm2 reload ecosystem.config.cjs --env production --update-env
```
