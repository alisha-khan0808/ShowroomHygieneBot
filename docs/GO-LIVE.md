# Going online for testing

The bot runs on **Vercel** (Mumbai region), uses your **Supabase** project (Mumbai, already set up), talks on
**WhatsApp** through Meta's free test number, and understands everyday language with **Claude**.

All settings for the online bot are collected in one file, **`.env.vercel`** (ignored by git, never share it).
It was created by `npm run golive:env`; the Supabase values and two app secrets are already in it.
`npm run golive:check` shows what is still missing without revealing any values.

Only you can create the accounts and copy keys. Paste keys **into `.env.vercel` only**, never into chat.

---

## 1. Claude API key (everyday-language understanding)

1. Go to **console.anthropic.com** and sign in or sign up.
2. **Billing**: add a small credit (testing costs very little).
3. **API Keys → Create key**, copy it.
4. In `.env.vercel`, set `ANTHROPIC_API_KEY=` to the key.
5. Optional, to try natural language on your computer right now: put the same line in `.env.local`
   and restart `npm run dev`. The simulator at http://localhost:3000/dev/chat then understands normal sentences.

## 2. Meta WhatsApp test number

1. Go to **developers.facebook.com → My Apps → Create app**. Choose the WhatsApp / "Connect with customers
   through WhatsApp" use case and create or pick a business portfolio when asked.
2. Open **WhatsApp → API Setup**. Copy into `.env.vercel`:
   * the **test phone number** shown under "From" → `WHATSAPP_BOT_NUMBER` (digits only, with country code)
   * **Phone number ID** → `WHATSAPP_PHONE_NUMBER_ID`
   * **Temporary access token** → `WHATSAPP_ACCESS_TOKEN` (expires after ~24 h; see "Later" below)
3. Under **To**, add the phones that will test (yours as owner, plus up to 4 employees). Each one gets a
   verification code on WhatsApp.
4. **App settings → Basic → App secret → Show**, copy → `WHATSAPP_APP_SECRET`.

## 3. Vercel (put the bot online)

1. Go to **vercel.com**, sign up with GitHub.
2. **Add New → Project**, import **ShowroomHygieneBot** from GitHub.
3. Before clicking Deploy, note the project name: your address will be `https://<project-name>.vercel.app`.
   Put that address in `.env.vercel` as `APP_URL`.
4. Run `npm run golive:check`. When everything shows ✓, open **Environment Variables** on the same
   screen, copy the **whole content of `.env.vercel`** and paste it into the first "Key" box. Vercel fills in every row.
5. Click **Deploy**. When it finishes, open the address: you should see "Zyvilo showroom hygiene".
   If the address differs from `APP_URL`, fix `APP_URL` in both places and **Redeploy**.

> Vercel's free (Hobby) plan is meant for non-commercial use. It is fine for testing; use the Pro plan for the business.

## 4. Connect WhatsApp to the bot

In the Meta app: **WhatsApp → Configuration → Webhook → Edit**
* Callback URL: `<APP_URL>/api/whatsapp/webhook`
* Verify token: the `WHATSAPP_VERIFY_TOKEN` value from `.env.vercel`
* Click **Verify and save**, then under **Webhook fields** subscribe to **messages**.

## 5. Tell Claude Code "deployed"

It then runs, for you:
* `npm run golive:scheduler`: Supabase calls the bot every minute (reminders, alerts, daily report).
* `npm run golive:data`: loads your business (owner number, branches with GPS, tasks) and makes the branch QR codes.
  Prepare: your WhatsApp number (the owner) and, for each branch, the name and the showroom's location.

## 6. Test

From the owner phone, message the test number: `hi`, then for example *"add a floor cleaning task at Baner every day at 10"*.
Invite an employee: *"invite Ravi 98xxxxxxxx to Baner"*; they open the link on their phone, and so on.

**Test-number limits:** WhatsApp only lets a business start a conversation with an approved template.
Until templates are approved (docs/templates.md), reminders reach a tester only within 24 hours of their last
message. Have each tester send *hi* once a day while testing.

## Later (before real use)

* Replace the temporary access token with a permanent one: Meta Business settings → System users → generate a token
  with `whatsapp_business_messaging`, update `WHATSAPP_ACCESS_TOKEN` in Vercel, redeploy.
* Add your real business number in Meta and submit the templates in `docs/templates.md`.
* Voice notes: add an `OPENAI_API_KEY` (speech-to-text). Without it the bot asks people to type.
