# Setup

For Windows with Docker Desktop and an n8n container named `n8n`. About 30 minutes, plus the time Meta needs to approve the templates (up to 24 hours).

## 1. HubSpot

1. In account settings, set the currency to the one in `db/03_seed.sql` (JOD) and the right time zone. Otherwise amounts show with the wrong currency sign.
2. Create a service key with these scopes:

```
crm.objects.contacts.read
crm.objects.contacts.write
crm.objects.deals.read
crm.objects.deals.write
```

## 2. WhatsApp

In a Meta app with WhatsApp added, note the **Phone Number ID**. With a test number, add every receiving phone to its allowed list.

In WhatsApp Manager, create three templates in the Utility category. The names must match exactly.

`lead_welcome`, English:

```
Hi {{1}}, Olive Gate Realty received your request about {{2}}. Your request number is {{3}}. An agent will call you on this number. Working hours: {{4}}. Thank you.
```

`lead_welcome`, Arabic:

```
مرحبًا {{1}}، تم تسجيل طلبك: {{2}}. رقم الطلب: {{3}}. سنتصل بك بخصوص طلبك خلال ساعات العمل: {{4}}. هذه رسالة تأكيد استلام.
```

`lead_alert`, English:

```
Lead update: {{1}}. Customer: {{2}}. Phone: {{3}}. Details: {{4}}. Please call the customer, then change the lead status in HubSpot.
```

Everything else works while the templates are in review.

## 3. Install

```powershell
Copy-Item .env.example .env
notepad .env
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

In `.env`, fill in the Phone Number ID and the WhatsApp numbers of the agent and the manager **before** running the installer. `DEMO=1` uses deadlines of a few minutes; `DEMO=0` uses real working hours.

The installer starts the database and the pages, then adds five workflows and four credentials to n8n. It can be run again: saved keys are kept.

## 4. Keys

Paste each key straight into n8n, under Credentials:

| Credential | Key |
|---|---|
| Leads HubSpot | The service key |
| Leads WhatsApp | A permanent access token of a Meta system user, and the WhatsApp Business Account ID |
| Leads Gemini | A key from Google AI Studio |

Leads PostgreSQL is already filled in.

## 5. Publish

Open each workflow and press Publish, in this order:

```
05 Error Handler
02 Lead Processing
01 Lead Intake
04 Status Page
03 Follow-up Watch
```

## 6. Try it

- Form: http://localhost:8091
- Status page: http://localhost:8091/status.html

Send a lead with your own number and tick the WhatsApp box. Then change its **Lead status** in HubSpot to Connected: within about 2 minutes the status page shows how long the call took.

## Fit it to a business

Working days, hours, deadlines, budgets, currency, deal stage and template names are rows in the `settings` table (`db/03_seed.sql`).

`hs_legal_basis` in the Save Contact node is required by HubSpot accounts with data privacy settings on. The company must choose the value that is true for it.
