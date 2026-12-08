# Browser test: onboarding, forms, calendar, AI credit

For an AI with a browser (Claude in Chrome, computer use, or Playwright). It tests what MCP tools
can't: the setup wizard, page previews, forms, the calendar and paying for AI credit. Use a
**preview or test deployment with Stripe in test mode**. Never use a real card.

**You need:** the app's address (`APP`), an email inbox you can read for sign-in codes (or a
Clerk test account), and roughly $0.50 of AI budget. Work in a fresh private window.

**Report:** for each step write PASS or FAIL, what you saw, and a screenshot for every FAIL. End
with a list of problems (worst first) and anything that felt confusing, even if it worked.
Don't fix anything and don't change settings outside this plan.

---

## A. Setup wizard picks the right app (signed out)

1. Open `APP/start`. Paste this into "What business do you run…", leave Business name empty, and click **Continue**:
   ```
   I run a tech company that develops multiple different products at once.

   I have the following projects:
   - TailorWaves (this app)
   - Farm Hub
   - Strata Hub
   - YouTube Channell

   I'd like to manage all these projects from 1 place
   ```
   - The button briefly says "Reading what you wrote…".
   - Business name: if it's still empty, an error asks for one. Type `Building Waves Tech` and Continue again.
   - PASS if the next question is "Who works on them?" (Manage projects), not quotes, invoices or products.
2. Click **Back** twice. The green line should say it'll start from "manage projects".
3. Clear the text and paste `We run a dog walking club with volunteers and a waiting list of members.` Name: `Paws`. Continue.
   - PASS if it chooses "Something else" (assistant builds it), or a template that clearly fits. FAIL if it picks quotes/invoices, car repair or selling products.
4. Paste `I run a hair salon with 3 stylists and want online booking and fewer no-shows`. Name: `Studio Mila`. Continue.
   - PASS if it's the appointments app and it doesn't ask what kind of business it is again.

## B. Preview

5. Go back to the projects description (step 1) and continue to **Here's what I'll build**.
   - "Your menu" shows Today, Projects, Tasks, Schedule, Milestones, Team.
   - Clicking each page shows a sketch and a one-line summary that matches the page.
   - "Starts with" lists TailorWaves, Farm Hub, Strata Hub, YouTube Channell (no "(this app)").
   - "What should it handle?" has switches. Turning one off or on updates "Done for you automatically".
6. Remove **Team** with its ×. It shows as "+ Team". Remove every page except one: the last page has no ×. Add them all back.
7. Remove **Team** again and leave it removed. Click the sign-up button and sign up with the test email.
   - PASS if after sign-up the app builds by itself (your answers aren't asked again) and opens on Today with no payments/website screen.
   - Team should not be in the menu. Your four projects are under Projects.

## C. Forms

8. On Milestones, click **+ New**. On a desktop-size window the form is wide, with fields in two columns. Notes takes the full width.
9. Add a milestone: name `Beta launch`, project TailorWaves, due in 14 days. Save.
   - PASS if it saves with no error and its Status shows On track. There's no Status field to fill in.
10. Open **+ New** on Tasks, click **Remove fields**, then the bin next to **Notes** → **Remove**. Notes disappears. Close and reopen the form: still gone.
11. In the same form, click the bin next to **Due**. It should say why it can't be removed (something else uses it) and offer only OK.
12. Go to **Activity** and undo the Notes removal. Notes is back in the form.
13. Make the window phone-size (390 px wide) and open a form. One column, nothing cut off.

## D. Calendar

14. Open **Schedule**. It opens on **Month** and shows this month with Monday first.
15. Add a task due today. It appears on today's date. Switch to **Week** and **Day**: it's there in both.
16. Use the arrows to go to next month and back, then **Today**. The page address changes, and reloading keeps the view.

## E. AI credit (Stripe test mode only)

17. Open **Settings → Assistant**. There's an "AI credit" bar with "$… of $5.00 used" and **Add credit $10 / $25 / $50**.
18. Click **$10**. On Stripe's page, pay with card `4242 4242 4242 4242`, any future date, any CVC.
    - PASS if you return to Settings with "Thanks — $10 of AI credit added" and the total is now $15.00.
19. Reload the page with the same address (it still has `?credit=…`). The credit must **not** be added again: still $15.00.
20. Click **$25** and cancel on Stripe's page. You return to Settings with nothing added.

## F. Assistant builds "Something else"

21. Sign out. In a new private window, go to `APP/start`, choose "Something else" (click "Not quite?" if needed) and describe: `A small bakery: I take cake orders for pickup dates, and track ingredients I need to buy.` Name: `Crumb`. Sign up with a second test email.
    - PASS if the app opens with the assistant already building, showing its steps in the chat, and ends with pages for orders and ingredients.
    - Settings → Assistant then shows a few cents to a dollar used. Report the amount.

## G. Demo assistant limit

22. Open `APP/demo` (signed out) and ask the assistant three small things ("Add a field Allergies to Clients", …). It answers.
    - Don't try to use up the daily limit. Just note that it works and report anything odd.
