# Trial, legal and payments plan (Spain)

How to add a free trial keyed on the company NIF, what the law requires, and how to take payments. Written 2026-12-03 against the current search API: FastAPI with SQLite, email-and-password sign-in, invite-only access through `allowed_emails` (`search-api/users.py`).

> This is a map of the issues, not legal advice. Have a Spanish lawyer or *gestor* check the final documents before charging anyone.

---

## 1. A trial based on the NIF

### The trial belongs to the company, not the user

One trial per NIF, so a company can't get a second one by signing up with another email.

```sql
CREATE TABLE organizations (
  org_id TEXT PRIMARY KEY,
  nif TEXT UNIQUE NOT NULL,          -- normalised: uppercase, no spaces or dashes, "ES" prefix removed
  razon_social TEXT,
  nif_verified_at TEXT, nif_verify_method TEXT,   -- checksum | aeat | manual
  created_at TEXT NOT NULL
);

CREATE TABLE subscriptions (
  org_id TEXT PRIMARY KEY REFERENCES organizations(org_id),
  status TEXT NOT NULL,              -- trialing | active | past_due | canceled | expired
  plan TEXT, trial_ends_at TEXT, current_period_end TEXT,
  stripe_customer_id TEXT, stripe_subscription_id TEXT
);

-- users gets an org_id column.
-- A hashed NIF is kept after an account is deleted, so the trial can't be reused (see section 2).
CREATE TABLE used_trials (nif_hash TEXT PRIMARY KEY, used_at TEXT);
```

### Access check

- The check goes into `get_current_user` (`search-api/auth.py`) or a `require_entitlement` dependency next to it.
- Allow the request when `status in (trialing, active)` and the trial hasn't ended.
- When the trial has expired, keep the account **read-only** rather than locking it out. Users can still see their saved searches, which helps them decide to pay.
- The existing digest scheduler (`search-api/digest.py`) sends the reminder emails: 3 days before the end and on the last day.

### Checking the NIF

From weakest to strongest:

| Check | What it proves | Cost |
|---|---|---|
| Control-digit check (DNI: number mod 23; NIE: X/Y/Z prefix; CIF: letter + 7 digits + control character) | Catches typos only | Free, offline |
| AEAT NIF and name check web service (*comprobación de NIF/razón social*) | The NIF exists and matches the company name | Free, but needs our own electronic certificate (*certificado electrónico*) |
| VIES | A valid EU VAT number | Free, but only covers firms registered for intra-EU trade (the ROI register) |
| Email domain matches the company, freemail flagged, email confirmed | Some link between the person and the company | Cheap |
| Card on file at sign-up (Stripe SetupIntent plus card fingerprint) | Real cost to abuse | Lowers the number of sign-ups |

**Specific to this app:** our own data is full of real company NIFs (the winning bidders). A valid NIF proves nothing about who is signing up, because anyone can copy one from the search results.

Recommended approach:

- **At sign-up:** the control-digit check plus a confirmed work email.
- **In the background:** the AEAT name check.
- **Always:** only one trial per NIF.
- **Manual review:** sign-ups from free-email domains (Gmail and so on).
- **Card:** ask for one only when the user converts to paid.

Without a card at sign-up, someone could block a real company by registering its NIF first. Give companies a "this is my company" claim path that we handle by hand.

---

## 2. Legal points

### Data protection (GDPR and the Spanish LOPDGDD)

- A company's NIF is not personal data. A self-employed person's (*autónomo*) DNI or NIE is, and so are the contact person's details.
- Legal bases:
  - **Running the contract:** the account and billing.
  - **Legitimate interest:** preventing fraud, which covers the one-trial-per-NIF rule.
  - **Legitimate interest:** keeping a *hashed* NIF after an account is deleted. Say so in the privacy policy.
- Documents needed:
  - A privacy policy.
  - A record of processing activities (*registro de actividades de tratamiento*).
  - Data processing agreements with Stripe, the email provider, the hosting provider and any LLM provider (the natural-language filters and the RAG pilot send user text to one).
  - A check of how each of them transfers data outside the EU.
- **The data itself:** procurement records include self-employed people's names and NIFs, and the company graph links them. GDPR still applies to republishing public data.
  - Write a legitimate-interest assessment.
  - Offer a way to object or have data removed.
  - The Spanish data protection authority (AEPD) has taken action over this kind of reuse before.

### Website obligations (LSSI-CE, Ley 34/2002)

- A legal notice (*aviso legal*) with our name, NIF, address and company registry details, plus a contact email.
- **Cookies:** the login cookies are strictly necessary and don't need consent. Analytics cookies do, so they need a banner that follows the AEPD guidance.

### Terms and contracts

- **Sell only to businesses** and say so in the terms. Self-employed people buying for their work count as businesses. This keeps consumer law (TRLGDCU), including the 14-day withdrawal right, out of scope.
- Standard terms still have to be visible and clear (Ley 7/1998 on standard contract terms).
- Before the trial turns into a paid plan, state the price, the renewal period and how to cancel.
- Make cancelling as easy as signing up. The Stripe Customer Portal (section 3) does this.
- Add a disclaimer: the data comes from public sources and may be incomplete or out of date, and AI-generated filters can be wrong.
- **EU AI Act:** tell users when they're interacting with AI, meaning the natural-language filters and the RAG pilot. The transparency rules apply from August 2026.

### Reusing public data (Ley 37/2007)

- PLACSP and BORME data can be reused commercially.
- Cite the source and the date it was last updated, and don't distort the data.

### Tax and invoicing

- **VAT:**
  - Spanish customers: 21%.
  - EU businesses with a VIES-valid number: reverse charge.
  - Customers outside the EU: no Spanish VAT.
- We must be registered with the tax agency (forms 036/037 and an IAE activity code).
- Invoices must follow RD 1619/2012.
- **Verifactu** (RD 1007/2023, the new invoicing-software rules) was postponed to 2027: 1 January for companies, 1 July for everyone else.
  - Stripe's invoices don't meet it on their own.
  - Either send Stripe's data into Verifactu-compliant invoicing software (Holded, Quaderno and similar), or use a merchant of record (section 3, option B).
- Mandatory B2B e-invoicing under the *Crea y Crece* law is still waiting on its regulation. Keep an eye on it.

---

## 3. Payments

### Option A (recommended): Stripe Billing

- Stripe Checkout handles strong customer authentication (SCA, required by PSD2).
- It collects the tax ID (`tax_id_collection` accepts `es_cif` and `eu_vat`).
- It takes cards and SEPA Direct Debit. Spanish companies often prefer direct debit.
- Stripe Tax calculates VAT, and the Customer Portal gives users self-service cancellation.
- **Fees:** roughly 1.5% + €0.25 for EU cards and about €0.35 per SEPA debit.

### Option B: Paddle or Lemon Squeezy as merchant of record

- They sell to our customer and handle VAT and invoices. We invoice them once a period, which removes most of the Verifactu and VAT work.
- **Cost:** about 5% + $0.50 per sale.
- Some Spanish companies dislike getting an invoice from a foreign seller.

### Redsys or Bizum

Only worth it if customers ask. Recurring payments through them are awkward.

### How Stripe fits the trial

The trial runs **in our own database** with no Stripe objects. Stripe comes in only when the customer subscribes.

```python
# POST /api/billing/checkout
session = stripe.checkout.Session.create(
    mode="subscription",
    customer=org.stripe_customer_id or None,
    client_reference_id=org.org_id,
    line_items=[{"price": PRICE_ID, "quantity": 1}],
    automatic_tax={"enabled": True},
    tax_id_collection={"enabled": True},
    payment_method_types=["card", "sepa_debit"],
    success_url=f"{APP}/account?paid=1", cancel_url=f"{APP}/account",
)

# POST /api/billing/webhook  (check the signature with stripe.Webhook.construct_event)
# checkout.session.completed          -> save customer and subscription IDs, status=active
# customer.subscription.updated       -> copy status and current_period_end
# invoice.payment_failed              -> past_due (a few days' grace before read-only)
# customer.subscription.deleted       -> canceled
```

- The webhook is the only thing that changes `subscriptions.status`.
- Make it idempotent: store the `event.id` of each event handled and skip repeats.

---

## Build order

1. Add the `organizations`, `subscriptions` and `used_trials` tables and the access check.
2. Add the NIF control-digit check and the one-trial-per-NIF rule, replacing the invite-only gate or sitting alongside it.
3. Add Stripe Checkout, the webhook and the Customer Portal.
4. Add the AEAT check once we have the electronic certificate.
5. Get the legal documents reviewed before charging anyone.
