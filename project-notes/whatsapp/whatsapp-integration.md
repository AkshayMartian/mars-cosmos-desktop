# WhatsApp integration guide

> Research date: 7 December 2026. Meta changes its rules and prices often: check the linked pages again before building or quoting a price.
> Marks used: **[Meta]** = read on Meta's own pages. **[Guide]** = from third-party guides, not confirmed with Meta.

## 1. The short answer

- **A GST number is not needed to use WhatsApp.** Meta asks for proof that the business exists. GST is only one such proof.
- A new account can message **250 different customers in any 24 hours** before any verification **[Meta]**. Most single shops stay under that.
- To pass that limit, the business is verified (or sends 2,000 good-quality messages in 30 days) **[Meta]**.

## 2. Choose the method

| | A. Click-to-chat | B. Cloud API through a provider (BSP) | C. Cloud API, MARS as Meta Tech Provider |
|---|---|---|---|
| How it works | The app opens WhatsApp with the message typed; staff press Send | A provider (for example Interakt, AiSensy, Gupshup) gives an API | Each shop connects its own number to MARS through Meta's "Embedded Signup" |
| Automatic | No | Yes | Yes |
| Cost | Free | Meta rates + provider fee or markup | Meta rates only |
| GST / verification | None | Same as Meta's | MARS must be verified; shops as in section 4 |
| PDF bill attached | No (text only) | Yes | Yes |
| Time to launch (estimate) | About a day | 1 to 3 weeks | 4 to 8 weeks, including Meta's review |

**Recommendation:** release A now, then build C. Use B only if automatic sending is needed before Meta approves MARS.

Do **not** send every shop's bills from one MARS number: customers would see MARS, not the shop, one bad shop would lower the quality rating for all, and it may break Meta's messaging policy.

## 3. What already exists in our code

- **Click-to-chat is written but switched off.** Search for `WHATSAPP-FUTURE` (Billing, Bills, Customers, Alterations, `main/index.ts`).
- Customers already store **consent**: `waConsent` (bills) and `offersConsent` (offers and wishes). The tick boxes are commented out in `Customers.tsx`.
- The backend has a Cloud API template sender (`src/lib/messenger.ts`) with `WHATSAPP_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID` and `MESSENGER=live`. It sends MARS's own messages (codes, activation keys), not shop bills. It calls Graph API `v21.0`: **check that this version is still supported** before going live.
- Add-ons "WhatsApp bill" (₹299 a month) and "WhatsApp store" (₹799 a month) are listed in the plans.

## 4. What the shop owner must give

### Every shop (API methods B and C)

1. A **mobile number** for the shop that can receive an SMS or call for the code.
   - If the number is on the **WhatsApp Business app** (version 2.24.17 or later), it can keep using the app and the API together ("coexistence"), only through a Tech Provider or Solution Partner **[Guide, quoting Meta]**.
   - If it is on **normal WhatsApp**, move it to the Business app first, or use a new number.
2. A **Facebook account** of the owner, to create or choose a Meta business portfolio.
3. **Business name** as customers should see it (display name; Meta reviews it), category, address, email, logo.
4. A **payment card** added to their WhatsApp Business account **[Meta]** (with a BSP, you usually pay the provider instead).
5. Their agreement that they will message only customers who said yes.

### With a GST number

| Document | Note |
|---|---|
| GST registration certificate | Legal name and address must match what is typed in Meta |
| Business phone, email, website | Website helps; ask for it if they have one |

### Without a GST number

Any one of these **[Guide]**:

| Document | Note |
|---|---|
| **Udyam (MSME) certificate** | Free at udyamregistration.gov.in using Aadhaar and PAN. The easiest choice |
| Shop and Establishment licence | From the state or city authority |
| Certificate of Incorporation | Companies and LLPs |

- PAN or Aadhaar alone are reported to be **rejected** **[Guide]**.
- Meta's own pages do not list Indian documents. The **Security Centre** of the shop's business portfolio shows what it will accept.
- The most common reason for rejection is a **name or address that does not match** across documents **[Guide]**.
- No documents at all: the shop can still start, limited to 250 customers a day, or use click-to-chat.
- A shop without GST must not issue a "tax invoice". Word the message as "your bill" (the app already has a "Bill of supply" mode).

## 5. Steps: method A (click-to-chat)

1. Restore the `WHATSAPP-FUTURE` blocks (consent tick boxes, "Send on WhatsApp" on the receipt and in Bills, alteration-ready message).
2. Allow `https://wa.me/` links in `src/main/index.ts`.
3. Update the tests and build a new installer.
4. Shop PC: sign in to WhatsApp Desktop or WhatsApp Web with the shop's number. Nothing else is needed.

## 6. Steps: method C (automatic, own number)

### Once, by MARS

1. Create a **Meta business portfolio** and complete **business verification** with MARS's documents. App Review cannot start before this **[Meta]**.
2. Create a **Meta app** with the WhatsApp use case. Add app icon, category and a **privacy policy** page.
3. Test with Meta's test number.
4. Submit **App Review** for `whatsapp_business_messaging` and `whatsapp_business_management` (Advanced access), with two screen recordings: sending a message that arrives in WhatsApp, and creating a template **[Meta]**.
5. Add **Embedded Signup** to the admin portal. Check the current version: Embedded Signup v2 was reported to be retired on 15 October 2026 **[Guide]**.

### Backend work

1. Store per shop: WhatsApp account id, phone number id, token (encrypted), template status.
2. Webhook endpoint (HTTPS) for delivered, read, failed and template or account alerts; verify Meta's signature.
3. `POST /v1/whatsapp/send-bill`, identified by licence key + PC id like the other app calls; check the shop has the add-on.
4. A **queue** with retry, because the POS works offline: save the message on the PC and send when the internet is back. Never let a failure block billing.
5. Message log and monthly count per shop, for billing and support.

### POS work

1. Consent tick boxes (as in method A).
2. Make the **bill PDF** and upload it with the message.
3. Setting: "Send bill on WhatsApp automatically", and a status on each bill (sent, delivered, failed).

### Per shop (onboarding)

1. Admin switches on the add-on.
2. Owner clicks **Connect WhatsApp**, signs in with Facebook, picks the business, enters the number and code.
3. Owner adds the payment card.
4. MARS creates the templates in their account and waits for approval.
5. Send a test bill to the owner.

## 7. Message templates to get approved

| Name | Category | Text |
|---|---|---|
| `bill_receipt` | Utility | Hi {{1}}, thank you for shopping at {{2}}. Your bill {{3}} for ₹{{4}} is attached. (PDF header) |
| `alteration_ready` | Utility | Hi {{1}}, your alteration {{2}} is ready for pickup at {{3}}. |
| `return_credit` | Utility | Hi {{1}}, a credit note of ₹{{2}} was added at {{3}}. It is valid until {{4}}. |
| `offer_message` | Marketing | Hi {{1}}, {{2}} has an offer for you: {{3}}. Reply STOP to opt out. |

Keep bills free of promotion, or Meta may re-class the template as Marketing, which costs more.

## 8. Cost (India, per delivered message, before GST) 

| Type | Rate |
|---|---|
| Utility (bills, alteration ready) | about ₹0.115 **[Guide]** |
| Authentication (codes) | about ₹0.115 **[Guide]** |
| Marketing (offers) | about ₹0.8631 **[Guide]** |
| Service (free-form replies) | first 1,000 a month per number free, then charged **[Meta]** |

Example: a shop sending 600 bills a month pays Meta about **₹69 + GST**; 600 offers would be about **₹518 + GST**. Decide whether the ₹299 add-on includes message charges. In method C, the shop's own card pays Meta.

## 9. Rules to follow

- Send only to customers who agreed; record date and staff name; honour "STOP".
- Offers need their own consent, separate from bills.
- Do not use unofficial "WhatsApp automation" tools or QR-scan libraries: numbers get banned.
- Cover phone numbers and bills in the privacy policy (India's DPDP Act applies to this data; ask a lawyer).

## 10. Message to send a shop owner

> To send your bills on WhatsApp we need:
> 1. Your shop's WhatsApp number (WhatsApp Business app preferred), with the phone in your hand for the code.
> 2. Your Facebook login (you type it yourself; do not share the password).
> 3. Shop name, address, email and logo.
> 4. One business proof: GST certificate, or Udyam certificate, or Shop and Establishment licence.
> 5. A debit or credit card for WhatsApp's message charges.

## 11. Decisions still open

1. Method A first, then C? 
2. Who pays Meta's charges?
3. PDF bill, or text with the total?
4. Offers too, or only bills and alteration messages?

## Sources

- Meta: [pricing](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing) · [messaging limits](https://developers.facebook.com/documentation/business-messaging/whatsapp/messaging-limits) · [becoming a Tech Provider](https://developers.facebook.com/documentation/business-messaging/whatsapp/solution-providers/get-started-for-tech-providers) · [onboarding Business app users](https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/onboarding-business-app-users/)
- Guides: [without a GST number](https://www.zoko.io/post/whatsapp-business-api-no-gst-number) · [verification in India](https://richautomate.in/blog/meta-business-verification-whatsapp-api-india-2026) · [India rates](https://productgrowth.in/tools/engagement/whatsapp-business-platform/) · [coexistence](https://theautomate.ai/blog/whatsapp-coexistence/) · [Embedded Signup versions](https://360dialog.com/blog/embedded-signup-versions-migration/)
