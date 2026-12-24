# Runbook

| What happens | What the system does | What a person does |
|---|---|---|
| HubSpot is down | The lead stays saved, WhatsApp still goes out, and HubSpot is tried up to 6 times over about 5 hours | Press Try again if it still failed |
| WhatsApp refuses a message | 3 tries, then the reason shows on the status page | Fix the cause, press Try again |
| Gemini is down or returns nonsense | The lead is graded from the form alone | Check the key and quota |
| The contact is deleted in HubSpot | The lead is closed, no more alerts | |
| A run stops while sending a message | After 10 minutes it is reported, not sent again, to avoid a double message | Check with the customer |
| The computer is off | Nothing runs. Waiting tasks and late alerts continue after the start | Use a server for a real business |

Common WhatsApp reasons: `#132001` the template is not approved yet or its name or language differs. `#131030` the phone is not on the test number's allowed list.

## Commands

Run in the project folder. Apply a changed phone number or `DEMO` value from `.env`:

```powershell
docker compose up -d
docker compose exec -T postgres psql -U leads -d leads -f /docker-entrypoint-initdb.d/04_local.sql
```

Apply a changed `db/02_functions.sql`. Leads are not touched:

```powershell
docker compose exec -T postgres psql -U leads -d leads -v ON_ERROR_STOP=1 -1 -f /docker-entrypoint-initdb.d/02_functions.sql
```

Erase one person (delete the contact in HubSpot as well):

```powershell
docker compose exec -T postgres psql -U leads -d leads -c "SELECT forget_lead('name@example.com')"
```

Backup:

```powershell
docker compose exec postgres pg_dump -U leads -d leads -f /tmp/leads.sql
docker compose cp postgres:/tmp/leads.sql .
```

## Known limits

- **Never run two n8n containers on the same data volume.** Both pick up the schedules, and runs fail at random.
- WhatsApp is send-only. Replies from customers are not read here.
- A call is known only when the agent changes the lead status in HubSpot. The time is accurate to about 2 minutes.
- One agent number and one manager number. No rotation between agents.
- Alerts to the team are in English.
- The status page has no login, so it opens only on the computer that runs it.
- Enquiries are read by Gemini, so the privacy notice of a real company must say so.
- Demo setup. A real business needs a server, HTTPS, its own WhatsApp number, a strong database password, a login for the status page, and scheduled backups.
