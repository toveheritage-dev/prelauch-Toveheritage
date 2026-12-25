# Tove Heritage Backend API (Step 2)

Modular Node.js + Express + TypeScript + Prisma ORM (PostgreSQL) backend for the **Tove Heritage** Web2.5 fine art marketplace.

## Directory Layout

- `prisma/schema.prisma` — PostgreSQL schema (`User`, `ArtistProfile`, `Artwork`, `DigitalCertificate`, `Quotation`, `OwnershipHistory`, `Transaction`)
- `prisma/seed.ts` — Seed script (1 Backoffice admin, 2 Artists including Rei Romero, 2 Collectors, and sample Artworks/Certificates)
- `src/config/env.ts` — Zod-validated environment configuration
- `src/routes/` — Express route definitions (`auth`, `users`, `artists`, `artworks`, `quotations`, `portfolio`, `transactions`)
- `src/controllers/` — HTTP request/response handlers
- `src/services/` — Business logic & `royalty.service.ts` pure calculation engine
- `src/middlewares/` — JWT authentication, RBAC (`requireRole`), Zod validation, and centralized error handling
- `src/validators/` — Zod request schemas
- `src/utils/` — `AppError`, `asyncHandler`, JWT helpers, Prisma client, serializers

## Setup & Commands

```bash
cd backend
cp .env.example .env
npm install
npx prisma generate
npx prisma migrate dev --name init
npm run prisma:seed
npm run dev
```

## Verification Scripts

```bash
npm run typecheck
npm run test
npm run build
```
