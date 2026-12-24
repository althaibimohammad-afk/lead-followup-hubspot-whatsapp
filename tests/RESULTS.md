# Test results

19 of 19 passed on n8n 2.44.6 and PostgreSQL 16. HubSpot, WhatsApp and Gemini were simulated on the same computer, and the AI replies were scripted, so these tests prove the logic, not the AI's reading skill.

| # | Test | Input | Expected | Result | |
|---|---|---|---|---|---|
| 1 | Complete lead | Form sent in English with a clear, urgent request | Graded hot; one HubSpot contact and deal; welcome sent; agent alerted | Visitor answered in 107 ms; everything else done in 2.3 s | Pass |
| 2 | Wrong input | Bad email, phone, budget and an empty request | Refused with the names of the wrong fields; nothing saved | 3 of 3 refused, 0 rows added | Pass |
| 3 | Same person, twice | The form is sent 5 times at the same moment, then again with a new message | One lead, one contact, one deal; the new message is added | 6 sends became 1 lead, 1 deal, 1 message | Pass |
| 4 | Known contact comes back | The same email asks about selling an office after the first call | Same HubSpot contact, second deal, status New again | 1 contact, 2 deals | Pass |
| 5 | Arabic, without WhatsApp consent | Arabic form with Arabic digits, consent box not ticked; then one with consent | No message without consent; Arabic template with consent | 0 messages without consent, 1 Arabic message with it | Pass |
| 6 | Nobody calls | A lead passes its deadline, then the second deadline | Agent alerted once, then the manager once | 1 alert each, not repeated by later checks | Pass |
| 7 | Agent calls in time | Status set to Connected in HubSpot before the deadline; another set to Unqualified | No late alert; response time recorded | 0 late alerts for 2 leads | Pass |
| 8 | HubSpot is down | HubSpot answers 503 while a lead arrives and becomes late | Lead kept, messages and late alert still sent, HubSpot filled after it returns | Nothing lost; contact and deal added on the next try | Pass |
| 9 | Answer lost after the deal was created | HubSpot creates the deal, but the reply never arrives | The retry finds the deal instead of making a second one | 1 deal after 2 tries | Pass |
| 10 | Two leads in one run | Two different people wait in the queue and are processed together | Each lead gets its own contact and deal | IDs match for both | Pass |
| 11 | WhatsApp refuses a message | The welcome is refused 3 times, then somebody presses Try again | Other steps finish; the failure shows on the status page and can be repeated | Shown with the reason, sent after Try again | Pass |
| 12 | AI down or talking nonsense | Gemini answers 503, then plain text instead of fields | Graded from the form; nothing stops | 2 of 2 graded and delivered without the AI | Pass |
| 13 | Grades | Vague request; medium request; advertising text | Cold, warm, and spam: kept in HubSpot, no alert | cold 10, warm 50, cold 0 | Pass |
| 14 | Text that tries to break things | Quotes, SQL, HTML, a template expression and line breaks in name and message | Saved as plain text everywhere | Stored and delivered unchanged; tables intact | Pass |
| 15 | Night and weekend | Leads at 23:00 on Thursday and 17:50 on Sunday, office open Sunday to Thursday 9 to 18 | The clock runs only in working hours; no staff alert at night | 2027-01-10 09:15 and 2027-01-04 09:05 | Pass |
| 16 | Contact deleted in HubSpot | The sales team deletes the contact of an open lead | The lead is closed, no late alerts | Closed without an alert | Pass |
| 17 | Bots | The hidden field is filled in | Looks accepted, but nothing is saved | 0 rows added | Pass |
| 18 | A run dies half way | A message task and a HubSpot task are stuck as running for 11 minutes | HubSpot is repeated; the message is reported, not repeated | 1 deal, 1 message, problem shown | Pass |
| 19 | Erase a person | forget_lead for one email | Lead and tasks gone | 1 lead erased | Pass |
