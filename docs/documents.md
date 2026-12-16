# Quotes and invoices (documents)

A **document** is something a customer receives and acts on: a **quote** (scope of work they
accept online) or an **invoice** (they pay online). It is config (`blueprint.documents`) that maps
onto ordinary tables, so totals, statuses and history stay plain data.

```
documents: [{ id: "doc_quote", kind: "quote" | "invoice", label, table,
  number?, prefix?,            // text field numbered on create ("Q-0007"), per-business counter
  customer,                    // link field to the customer (name/email/phone/address read from it)
  title?, intro?, terms?, footer?, issued?, due?, sent?,
  lines: { table, via, description, qty?, unit?, price?, total, group? },
  totals: { subtotal?, tax?, total, paid?, balance? },
  accept?: { acceptedOn, acceptedBy?, declinedOn? },          // quotes
  pay?: { table, via, amount, date, title?, method?, card? },  // invoices
  from?: { document: "doc_quote", link } }]                   // invoice made from a quote
```

- **Facts, not statuses** (docs/data-rules.md): `sent`, `acceptedOn`, `declinedOn`, payments are stored;
  the status field is derived (Draft / Sent / Accepted / Declined / Expired; Draft / Sent / Overdue / Paid).
- **Customer link** `/d/<token>`: private, no account. Read, accept with their name, decline, pay
  (Stripe Checkout for the balance), print / save as PDF. Tokens live in `document_links` (server only).
- **Paid online** → Stripe webhook marks the payment paid → a payment record is added on the
  invoice (`pay`), so Paid / Balance / status update by themselves.
- **In the app**: a `document` block on the record page shows the document with Send (email + link,
  marks it sent), Copy link, Customer view, and Create invoice (accepted quote → invoice with its lines).
- **Numbers**: `next_document_number(business, document)` — never repeats, never reused.
- Any template can add the standard set with `invoicingTables()` (src/templates/invoicing.ts):
  Quotes, Quote lines, Invoices, Invoice lines, Payments + both documents.

## How documents look

- One renderer, `DocumentView` (src/components/documents/DocumentView.tsx), for the record page, the
  client link and print. Paper colours stay light; the business's accent, font and layout change it.
  It follows the width it gets (container queries), so it reads on a phone and on Letter/A4.
- **Shop-wide look** in `blueprint.documentStyle` (op `setDocumentStyle`, safe): `template`
  (classic | bold | minimal), `accent`, `font`, `logo` (logo | name | both), `show` (which business
  details, the client's contact, qty/rate `columns`: auto | always | never), `payment` (how to pay,
  on unpaid invoices) and a `footer` line. Unset accent/font fall back to the website's brand colour,
  then the theme. `documentLook(bp)` resolves it.
- **Per document** on `DocumentDef`: `label`, `prefix`, `footer` (default terms), `notes` (a note to
  the client) and `dueDays` (valid for / due in; 30 for quotes and 14 for invoices when unset, 0 = empty).
  New documents get today's issued date and that due date.
- **Letterhead details** on `business`: address, phone, `email`, `website`, `taxNumber`, logo.
- Totals: the tax row shows only when there is tax, labelled with `business.taxName` and its rate.
- Owners change all of it in Settings › Documents, with a live preview.
