# PayMall — Fresh Grocery Market, Voice Pilot & Store Platform

PayMall is an offline-first grocery Progressive Web App (PWA) and store management platform featuring in-store scan-and-go checkout, online pickup/delivery ordering, a Gemini Live voice assistant for store owners, and a Supabase-backed multi-store backend.

---

## Live Demo

- **Customer Storefront:** https://paymall-146968489956.asia-south1.run.app/
- **Store Admin & Voice Pilot:** https://paymall-146968489956.asia-south1.run.app/admin

### Demo Store Admin Credentials

Use the following Store Admin account to test `/admin` (Voice Pilot, Dashboard, Orders, Products, and Purchases):

- **Email:** `corneradmin@gmail.com`
- **Password:** `StartupKtr*123`

---

## Table of Contents

- [Live Demo](#live-demo)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Repository Structure](#repository-structure)
- [Role-Based Access Control (RBAC)](#role-based-access-control-rbac)
- [Environment Configuration](#environment-configuration)
- [Deployment](#deployment)
  - [1. Backend (Supabase)](#1-backend-supabase)
  - [2. Web Application (`paymall-pwa`)](#2-web-application-paymall-pwa)
- [Backend Edge Functions (`paymall-backend`)](#backend-edge-functions-paymall-backend)

---

## Features

### Customer Web App (`/`)
- **In-Store & Online Modes**: Browse partner marts, switch between In-Store Scan & Go and Online Pickup/Delivery, and manage mode-specific carts.
- **Barcode & QR Scanner**: Live camera barcode/QR scanning (`html5-qrcode` + native `BarcodeDetector` when supported) with continuous autofocus, tap-to-capture snapshot decoding, gallery upload, and manual barcode entry.
- **Live Carts, Checkout & Orders**: Real-time cart sync (`shop/cart/items`), checkout (`shop/checkout`), payment processing (`payments/*`), and order tracking.
- **Offline-First PWA**: IndexedDB persistence, offline sync queue, cached product imagery, and installable PWA manifest/service worker.

### Store Admin & Voice Pilot (`/admin`)
- **Voice Pilot Console**: Hands-free or Push-to-Talk Gemini Live voice assistant (`voice-pilot` tab) for updating prices, updating stock, checking low stock, calculating bills, viewing sales summaries, and undoing recent changes—with two-step confirmation, a live action log (`audit_logs`), and a one-click **Undo Last Change** button.
- **Dashboard & Reports**: Period-based KPIs (`Today`, `Yesterday`, `This Week`, `Last 30d`, `This Month`), daily revenue/profit breakdown, top products, stock health, and wholesaler spend.
- **Live Orders Management**: Auto-refreshing order feed, order detail drawer, counter payments (`cash`, `upi_qr`, `card`), order completion/handover, cancellation, refunds (with optional restock), pending refunds queue, and customer dues billing.
- **Inventory & Purchases**: Store-scoped product management, shared catalog search, barcode lookup, AI product image analysis, reorder suggestions, and wholesaler purchase bill recording.

### Master Admin (`is_platform_admin: true`)
- Full platform visibility across all marts, categories, offers, sync queue, store applications, cross-store order search, platform stats, store-by-store reports, and Voice AI latency/cost reports.

---

## Tech Stack

- **Frontend / PWA**: React 19, TypeScript, Vite 8, Tailwind CSS v4, `vite-plugin-pwa`, `html5-qrcode`
- **App Server**: Node.js, Express (`server.ts`), `@google/genai`
- **Voice AI**: Gemini Live WebSocket API (`BidiGenerateContent`)
- **Backend & Database**: Supabase (PostgreSQL, Row-Level Security, Auth, Deno Edge Functions)

---

## Repository Structure

```text
.
├── .gitignore
├── README.md
├── voice-pilot.html                  # Standalone Voice Pilot HTML prototype
├── paymall-pwa/                      # React + Vite + Express PWA (Customer & /admin)
│   ├── server.ts                     # Express server, API proxy & Gemini image analysis endpoint
│   ├── vite.config.ts                # Vite + PWA build configuration
│   ├── .env.example                  # Environment variable template
│   └── src/
│       ├── App.tsx                   # App router (customer routes + /admin)
│       ├── context/PayMallContext.tsx# Global state, auth, live catalog/cart/order sync & RBAC guards
│       ├── lib/
│       │   ├── supabase.ts           # Supabase client initialization
│       │   ├── edgeApi.ts            # Edge Function client & role helpers
│       │   ├── shopApi.ts            # Store & catalog API wrappers
│       │   ├── checkoutApi.ts        # Cart, checkout, orders, payments & purchases API
│       │   └── adminApi.ts           # Store orders, reports & platform-admin API
│       ├── pages/                    # Customer pages + AdminPage.tsx + ScanPage.tsx
│       └── components/admin/         # VoicePilotPanel, OrdersAdminPanel, ReportsDashboardPanel, PurchasesPanel
└── paymall-prototype-backend/
    └── paymall-backend/
        └── supabase/
            ├── migrations/           # PostgreSQL schema, RLS policies & RPC functions
            ├── functions/            # Supabase Edge Functions
            └── tests/                # Database security & integration tests
```

---

## Role-Based Access Control (RBAC)

Access in `/admin` is governed by `/functions/v1/me`:
- **Master Admin (`is_platform_admin: true`)**: Full access to all tabs (`Voice Pilot`, `Dashboard`, `Orders`, `Products`, `Purchases`, `Marts`, `Categories`, `Offers`, `Sync Queue`) and cross-store management.
- **Store Owner / Staff (`business_users` without `is_platform_admin`)**: Scoped strictly to their assigned `store_id` with access to `Voice Pilot`, `Dashboard`, `Orders`, `Products` (filtered to their store), and `Purchases`.
- **Customer**: Access to the storefront, barcode/QR scanner, cart, checkout, and personal order history.

---

## Environment Configuration

Configure the following environment variables in your hosting provider (never commit secret keys to Git):

| Variable | Description |
| :--- | :--- |
| `VITE_SUPABASE_URL` | Public Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | Public Supabase anon / publishable key |
| `GEMINI_API_KEY` | Google Gemini API key for server-side image analysis |
| `VITE_GEMINI_API_KEY` | Google Gemini API key for browser-based Voice Pilot sessions |
| `PORT` | Optional server port (defaults to `3000`) |

---

## Deployment

### 1. Backend (Supabase)
1. Apply the PostgreSQL migrations in `paymall-prototype-backend/paymall-backend/supabase/migrations/` to your Supabase project.
2. Deploy all Edge Functions from `paymall-prototype-backend/paymall-backend/supabase/functions/`.

### 2. Web Application (`paymall-pwa`)
1. Install dependencies and build the production PWA bundle:
   ```bash
   cd paymall-pwa
   npm install
   npm run build
   ```
2. Start the production server:
   ```bash
   NODE_ENV=production npm start
   ```
3. Access the live app at `/` (customer storefront) and `/admin` (Store Admin & Voice Pilot).

---

## Backend Edge Functions (`paymall-backend`)

Located in `paymall-prototype-backend/paymall-backend/supabase/functions/`:
- `me` — Resolves current user, `is_platform_admin`, `business` role/store, and `customer` profile.
- `shop` — Customer stores, products, cart (`carts`, `cart_items`), checkout, and orders.
- `payments` & `payment-webhook` — Payment initiation, completion, status checks, and webhooks.
- `catalog` — Store inventory management, barcode lookup, shared catalog search, and bulk CSV import.
- `store-orders` — Live store orders, counter payments, completion, cancellation, refunds, and customer dues.
- `purchases` — Wholesaler purchase bills, voiding, and reorder suggestions.
- `reports` — Store revenue, profit, daily sales, top products, stock value, and purchases reports.
- `agent-tools` — Two-step confirmed voice agent tools (`update_price`, `update_stock`, `undo_last_action`, `find_products`, `get_sales_summary`, `list_orders`, `calculate_bill`, etc.) with `audit_logs`.
- `platform-admin`, `store-admin`, `store-apply` — Store onboarding, team invites, customer moderation, and platform-wide reporting.
