# Full browser test: the whole app

For an AI with a browser (Claude in Chrome, computer use or Playwright), or a person. It covers
every screen an owner, a customer and a visitor can reach. Sections are independent: run one or
several per session, in any order, and report each separately. `browser-onboarding.md` goes deeper
on the setup wizard, previews and AI credit.

## Before you start

- **Use a test deployment** (a Vercel preview, or a server with test keys). Stripe must be in
  **test mode**: pay only with `4242 4242 4242 4242`, any future date, any CVC. Never use a real
  card, real customer details or a real phone number you don't own.
- **Accounts:** two test emails you can read (sign-in codes arrive by email). Call them **Owner**
  and **Stranger**.
- **Test businesses:** make them in section 2. Name each `TEST …` so cleanup is easy.
- **Don't change** anything outside your TEST businesses, Clerk/Stripe/Supabase settings, or
  other people's data. If a step needs something that isn't set up (no Twilio number, no Google
  account), mark it **Blocked** with the reason and move on.

**Report** for every step: `PASS`, `PASS with issue`, `FAIL`, `Blocked` or `Not run`, plus what you
saw. Add a screenshot for every FAIL and every "with issue". Then list **Findings**: anything
confusing, slow (over 2 s), cut off, misaligned, in the wrong colour, or worded technically
(ids, "field", "rollup", error codes) — even if the step passed. Worst first.

Marks: 💳 uses Stripe test mode · 📩 sends a test email or text · 🤖 uses AI credit (a few cents).

---

## 1. Signing in

1. Signed out, open `APP/`. You land on the setup wizard (`/start`), not an error.
2. Open `APP/login`. Sign in as Owner with the email code. You land on your business (or the wizard if you have none).
3. Sign out (Settings → Your account → Sign out). Open `APP/b/<your business id>/settings`: you're sent to sign in, and after signing in you come back to Settings.
4. Enter a wrong code once. The message is clear and you can try again.
5. Open `APP/sign-up` signed out. It offers to create an account and links back to sign in.

## 2. A business from every template

Signed in as Owner: click the business name at the top of the menu → **New business** (with no business yet, you're in the wizard already). Choose "Not quite?" to pick by hand. For each, check the preview matches what's built, the app opens without errors, and Today makes sense for that business.

| # | Pick | Name | Describe |
|---|------|------|----------|
| 6 | Book appointments | TEST Salon | A hair salon with 2 stylists, online booking and deposits |
| 7 | Repair cars | TEST Garage | A garage with 2 bays and 2 mechanics |
| 8 | Quote & invoice jobs | TEST Builder | A landscaper who sends quotes and invoices |
| 9 | Rent out chairs | TEST Chairs | Renting 3 salon chairs to stylists |
| 10 | Sell products | TEST Shop | Handmade candles sold on Etsy and at markets |
| 11 | Manage projects | TEST Projects | Projects: Website, App, Podcast |
| 12 🤖 | Something else | TEST Club | A dog walking club with volunteers and a waiting list |

For each: every menu page opens; nothing shows "error", an id like `tbl_…`/`fld_…`, or an empty white page; sample data looks real; the business-name menu lists them all and switches between them.

## 3. Moving around

13. Menu: every page opens, the current one is highlighted, menu counts (e.g. "2 late") match what the page shows.
14. App-wide search: press Ctrl/⌘K, type part of a client name, open the result. It's the right record.
15. On a table: type in its search box, then add a filter. The address changes; reload keeps both; clearing them shows everything again.
16. Click a row: its record page (or a small edit window for small things like lines) opens with all its details, linked records and activity. The browser's Back returns to the list.

## 4. Records

17. Use **+ New …** at the top right of a page and **+ Add** on a list. Both open the same form. Fill only required fields (marked *) and save: it appears with a toast "Added".
18. Leave a required field empty and save: a clear message, nothing saved.
19. In a link picker (e.g. Client), search, then use its "add new" option: a new client is made and picked without leaving the form.
20. Choice fields: add a new choice from the form. It's kept for next time and shows as a coloured badge.
21. Upload a photo (and a PDF where files are allowed). It shows, opens full size, and stays after reload.
22. Calculated values (totals, "Open tasks", statuses that follow dates) are shown but can't be typed into.
23. Edit a record and save; edit an amount on a paid/sent item: it asks before saving the amount.
24. Delete a record: it asks first; afterwards it's gone from lists and shows in Activity.
25. **+ Add field** on a form: add a choice field. It's on the form, the record page and lists. **Remove fields**: remove it again (it asks under the field). A field other things use explains why it can't go.
26. Forms on a desktop window: two columns; on a phone-size window (390 px): one column; Cancel/Add always visible.

## 5. Lists, boards and calendars

27. Board (e.g. Jobs, Tasks): drag a card to another column; it stays after reload. Use the "next step" button on a card. A board whose status follows dates says cards move by themselves and doesn't allow dragging.
28. All columns visible on a laptop-width window, or clearly scrollable.
29. Calendar: switch Day / Week / Month, step back and forward, Today. Items sit on the right day and time; multi-day jobs span their days; the address keeps the view on reload.
30. Number tiles: click one — it goes to the page it describes, and its number matches what that page shows.

## 6. Changing the app by hand (Edit mode)

31. Click **Edit** on a page. Drag a block to another place and resize one. Save. Reload: it stayed.
32. Add a block (e.g. a list of clients) and set its title, filters and columns in its settings. Save.
33. Add a new page with an icon; rename it; hide it from the menu; show it again.
34. Switch to the phone layout in Edit mode and rearrange it differently. The desktop layout is unchanged.
35. Start editing, make changes, then discard: nothing changed. Make a change, save, then Undo: it's back.
36. Page history (from Edit mode or the page menu): restore an earlier version. It asks in the page (no browser pop-up) and the page goes back.

## 7. The assistant 🤖

37. Ask a question about your data ("What's due this week?"). The answer is right and in plain words (no ids or technical terms).
38. Ask for a setup change ("Add an Allergies field to Clients"). It's done, shows what changed, and offers **Keep / Undo**. Undo works.
39. Ask for something risky ("Delete all sample clients"). It asks you to confirm below; Cancel leaves everything; Confirm does it.
40. Ask for a new screen ("Add a page with this week's jobs per crew member"). It builds it; the page works.
41. Attach a screenshot of any simple app screen and ask to "make a page like this". It builds and checks it.
42. Settings → Assistant shows what was spent and the AI credit bar.

## 8. Automations

43. Open **Automations**: each has a plain-English description and an on/off switch. Turn one off and on.
44. Use **Test** on one: it shows what would happen without sending anything real.
45. Ask the assistant to explain one automation: the explanation matches what it does.
46. (With the test API's clock, optional) Move a test business 2 days ahead: due-date reminders appear in its outbox.

## 9. Online booking 💳 📩 (TEST Salon)

47. Settings → Online booking: services, prices, durations, team and opening hours are there; the booking page is on; copy its link.
48. In a private window (as a customer), open the booking link: pick a service, a person, a free time. Taken and closed times aren't offered.
49. Enter your test details and book. With a deposit: pay with the 4242 card. You get a confirmation page and (📩) a confirmation email.
50. In the app, the booking is on the calendar with the right time, client and status; the deposit shows as paid.
51. From the customer's confirmation (manage link), cancel the booking. The app shows it cancelled and the time is free again.
52. Book the same time twice from two windows: the second is refused or offered another time — never a double booking.

## 10. Quotes and invoices 💳 📩 (TEST Builder)

53. New quote: client, three lines (labour, materials, other), tax. Totals are right. The document preview looks like a real quote with your business details.
54. Send it (📩 to your test email). Open the link as the client: the quote shows; accept it with your name.
55. In the app: the quote shows accepted, the job moved to Won.
56. Make an invoice from the quote: lines copied, number INV-…, due date. Send it.
57. Open the invoice link as the client and pay online with the 4242 card. The app shows it paid, balance 0, payment recorded.
58. An invoice past its due date shows Overdue by itself; recording a part payment updates the balance.

## 11. Payments 💳

59. Settings → Payments: connect Stripe (test mode). Finish Stripe's test onboarding; back in the app it shows connected.
60. Make a payment link for a client and pay it in a private window with 4242. It shows paid.
61. Refund it: it asks first; afterwards it shows refunded.
62. Recurring charge (TEST Chairs rent): start one, pay with 4242, then cancel it — it asks first; afterwards no more payments are due.

## 12. Website

63. Settings → Website (or "Make my website"): a one-page site is made from the business.
64. Edit its words on the page itself; save; open the public address: the change is there.
65. As a visitor, send the contact form. It arrives in the app (as a lead/client and in the inbox) with what you typed.
66. The site looks right on a phone-size window.

## 13. Inbox, email and texts 📩

67. Settings → Email: the sending address is shown; send yourself a test.
68. Reply to an email the app sent you. The reply arrives in the Inbox on the right client.
69. Settings → WhatsApp & texts: if a number is set up, text it from your own phone (only a phone you own) and check the reply, the conversation in the Inbox and the customer assistant's limits. If no number: Blocked.
70. Customer-assistant spend shows in Settings → Assistant.

## 14. Connections

71. Settings → Integrations: each integration says plainly what it does. Connect Google Calendar (test Google account) and check a booking appears in that calendar. If you can't: Blocked.
72. "Get my calendar link" (calendar feed): subscribe in a calendar app; the business's bookings/jobs show.
73. Mailchimp (if you have a test account): connect, pick an audience, sync; only clients who agreed to marketing go.
74. Settings → AI apps: the connection address and token are shown; connecting an AI app (e.g. Claude) works and it can read the business.
75. Settings → API & code: API keys are listed by name only (never the value).

## 15. Import

76. Import a small spreadsheet (CSV with Name, Email, Phone, Notes, 5 rows) into Clients. Columns are matched sensibly, you can change a match or skip a column, and 5 clients appear. Re-importing the same file doesn't make duplicates (or warns first).

## 16. Activity, approvals, notifications

77. **Activity**: your changes from this session are listed with who did them (you or the assistant) and when; undo one (in-page confirm) and it's undone.
78. **Approvals** (if shown): a risky change the assistant asked for appears, with Approve / Decline.
79. **Notifications**: reminders and alerts from this session are listed; opening one goes to the right place.

## 17. Settings and look

80. Settings has a tab menu across the top; every tab opens without scrolling to find it.
81. General: change the business name, timezone and currency; the menu and amounts follow.
82. Appearance: change the theme colour; the app follows everywhere. Switch Light / Dark / System at the bottom of the menu.
83. **Dark mode sweep:** in dark mode open Today, a table, a board, a calendar, a record page, a form, Settings, the booking page and the website. Everything is readable; no white boxes, invisible text or purple.
84. **Phone sweep (390 px):** the same screens. The menu opens and closes; nothing is cut off or scrolls sideways except boards and calendars.
85. Settings → Assistant: change the model; the next answer says which it uses (or the setting sticks after reload).

## 18. Public demo 🤖

86. Signed out, open `APP/demo`: the demo salon works (pages, records, edit mode) and says it's a demo.
87. Ask the demo assistant two small changes. It answers and changes the demo. Don't try to use up its daily limit.

## 19. Keeping businesses apart (important)

88. As Owner, copy the address of a record in TEST Salon (`/b/<id>/r/<table>/<record>`).
89. Sign in as **Stranger** (no businesses). Open that address: it must refuse (not found / no access) and show none of the data.
90. As Stranger, open `/b/<TEST Salon id>/settings` and `/b/<id>/inbox`: refused.
91. The booking page and website of TEST Salon are public (expected), but show no private details (no client list, notes or amounts owed).

## 20. Cleanup

92. Delete every TEST business you made: Settings → **Delete business** → type its name → Delete forever. Before deleting TEST Chairs, a running recurring charge must be refused with a clear reason; stop it, then delete. Afterwards they're gone from the business-name menu, and their old addresses show nothing.
93. In Stripe test mode, nothing needs cleaning. Report any test emails or texts that went to someone else (there should be none).
