# PayMall backend (local)

Daily commands (run in this folder, with Docker Desktop open):

    supabase start             start everything (first run downloads images)
    supabase status            show URLs and keys again
    supabase functions serve   run the Edge Functions with live reload (second terminal)
    supabase migration up      apply NEW migration files to the running database (keeps your data)
    supabase test db           run the security tests (pgTAP)
    supabase stop              stop everything (data is kept)
    supabase db reset          wipe the database and rebuild from migrations + seed
                               (login users are deleted: redo "create owner" steps)

Local addresses (defaults)
    Studio (browse tables, SQL editor)   http://127.0.0.1:54323
    Mailpit (test email inbox)           http://127.0.0.1:54324
    API / Edge Functions                 http://127.0.0.1:54321
    Database                             postgresql://postgres:postgres@127.0.0.1:54322/postgres

Folders
    supabase/migrations   database changes, applied in file-name order
    supabase/seed.sql     demo stores, products and stock
    supabase/functions    Edge Functions: agent-tools, me, store-admin, platform-admin, catalog,
                          shop, payments, payment-webhook, store-orders, purchases, reports,
                          store-apply (+ _shared helpers)
    supabase/tests        database security tests (supabase test db)
    supabase/manual       helper SQL you run by hand in Studio
    tools                 browser test consoles (open by double-clicking)

Payments (local test mode)
    PAYMENT_GATEWAY=mock is the default. POST /payments/start begins a payment and
    POST /payments/mock/complete pretends to be the gateway. A real gateway talks to
    payment-webhook instead; the webhook checks a signature (MOCK_WEBHOOK_SECRET locally).
    Before going live, payment-webhook must be deployed with JWT checking OFF, because gateways
    cannot send a Supabase login. Nothing to change for local testing.

Who can do what (default roles)
    owner     everything, including reports (sales and profit), refunds and cancelling purchase bills
    staff     products, stock, purchases, orders and counter payments; no reports, refunds or deleting
    customer  shop, cart, checkout, own orders, apply to open a store; never sees cost prices
    master    stores, applications, support (customers, orders, refunds), catalog clean-up,
              platform reports, settings and pricing rates; never sees a store's cost or profit
