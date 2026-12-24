# Lead Follow-up in HubSpot and WhatsApp

Sales teams lose leads when a website request waits and nobody notices. This system saves every request, tells an agent on WhatsApp, files it in HubSpot, and warns the manager when nobody has called in time.

![Lead status page beside the WhatsApp alerts for the sales team](docs/screenshots/cover-en.png)

**[Watch the 65-second demo](docs/video/demo-en.mp4)** ([Arabic](docs/video/demo-ar.mp4))

> Portfolio project. The real estate agency and its customers are fictional.

## What it does

- **Never loses a request.** It is saved before anything else happens, even if HubSpot, WhatsApp or the AI is down
- **Grades fairly.** Gemini reads the message and writes one sentence for the agent. Fixed points in the database decide hot, warm or cold
- **Keeps HubSpot clean.** Contacts are matched by email and deals are looked up first, so retries make no duplicates
- **Follows up.** It reads the lead status in HubSpot every 2 minutes. No call by the deadline alerts the agent, then the manager, once each
- **Respects people.** The customer gets a WhatsApp message only after ticking the box, and staff get no alerts outside working hours
- **Shows what went wrong.** Failed steps are retried, then appear on the status page with the reason and a Try again button
- **Works in English and Arabic**

The sales team keeps working in HubSpot. There is no new system to learn.

## How it works

```mermaid
flowchart LR
  F[Website form] --> I[01 Lead Intake] --> P[(PostgreSQL<br>rules, task queue)]
  I --> W[02 Lead Processing]
  P <--> W
  W <--> G[Gemini<br>reads only]
  W --> H[HubSpot<br>contact, deal]
  W --> A[WhatsApp<br>customer, agent, manager]
  T[03 Follow-up Watch<br>every 2 minutes] --> P
  H -->|lead status| T
  T --> W
  B[Status page] <--> S[04 Status Page] <--> P
  E[05 Error Handler] --> P
```

## The five workflows

### 01 Lead Intake

Checks the form, saves the lead, and answers the visitor right away with a request number. Sending the same form twice does not make two leads.

![01 Lead Intake](docs/screenshots/01-lead-intake.png)

### 02 Lead Processing

The core. The database hands out one task at a time: read the message, send WhatsApp, or save in HubSpot. If one step fails, the others carry on.

![02 Lead Processing](docs/screenshots/02-lead-processing.png)

### 03 Follow-up Watch

Reads up to 100 open leads from HubSpot in one request, records who was called, and creates late alerts. Alerts still go out when HubSpot cannot be read.

![03 Follow-up Watch](docs/screenshots/03-followup-watch.png)

### 04 Status Page

Feeds the status page and restarts a failed step on request.

![04 Status Page](docs/screenshots/04-status-page.png)

### 05 Error Handler

When any workflow fails, it saves the error and shows it on the status page.

![05 Error Handler](docs/screenshots/05-error-handler.png)

## Screens

Status page, with one late lead and one message that WhatsApp refused:

![Lead status page](docs/screenshots/status.png)

| Form in English | Form on a phone, in Arabic |
|---|---|
| ![Lead form](docs/screenshots/form.png) | <img src="docs/screenshots/form-mobile-ar.png" width="230" alt="Arabic lead form on a phone"> |

The deal it created in a real HubSpot account, with the contact linked. The customer is fictional:

![Deal LD-1001 in HubSpot, linked to its contact](docs/screenshots/hubspot-real.png)

A real confirmation, received on a phone through the WhatsApp Cloud API:

<img src="docs/screenshots/whatsapp-real-ar.png" width="460" alt="Arabic WhatsApp message confirming request LD-1006">

## Tests

19 of 19 end-to-end tests passed on n8n 2.44.6 and PostgreSQL 16. See [the results](tests/RESULTS.md). HubSpot, WhatsApp and Gemini were simulated there, so those tests prove the logic.

It was then run by hand with a real HubSpot account, Gemini and a WhatsApp test number: contacts and deals were created, a status changed in HubSpot was read back, and the customer and agent messages arrived on a phone.

## Run it

Installs beside an n8n you already run in Docker, without restarting it or changing its settings. Needs Docker Desktop, a free HubSpot account, a Meta app with a WhatsApp test number, and a Gemini key.

Step by step: [docs/SETUP.md](docs/SETUP.md)

## Files

| Path | Content |
|---|---|
| `workflows/` | Five n8n workflows, and `build.py`, which generates them |
| `db/` | Tables, rules and settings |
| `web/` | Form and status page |
| `docs/` | Setup, [runbook and known limits](docs/RUNBOOK.md), screenshots, demo video |
| `tests/` | Test runner, simulated services, results |
