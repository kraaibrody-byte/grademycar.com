# GradeMyCar analytics: event definitions and sources of truth

Firebase Analytics (GA4 web property `G-TT0RZ0WFN0`) exports daily to BigQuery
`grademycar.analytics_500340381.events_YYYYMMDD`. Analytics events are **evidence of behavior, not
accounting records**. For anything that counts people or money, the source of truth is the system
that actually did the thing: Firebase Authentication for accounts, Stripe for payments.

## Canonical events

| Event | Means | Fires when | Source of truth |
|---|---|---|---|
| `sign_up` | **An account was created** | Once per uid, right after Firebase Auth confirms a brand-new user (`isNewUser`). Email+password: `createUserWithEmailAndPassword` resolved. Google/Apple/email link: `additionalUserInfo.isNewUser`. Guarded per uid in the browser (`gmc_su_<uid>`). | Firebase Auth user list |
| `login` | An existing account signed in | Same sign-in code paths, when `isNewUser` is false | Firebase Auth sign-in times |
| `purchase` | **Money was collected** | Only the Stripe webhook (server, Measurement Protocol) sends it, from a paid `checkout.session.completed`. `transaction_id` = Stripe session id (`cs_live_...`), plus value and currency. Never fired from a browser. | Stripe Dashboard (live mode) |
| `unlock_report` | The server accepted an unlock: **a credit was spent, or an unlimited plan covered it** (`credit_spent` param tells which) | After the `useReportCredit` Cloud Function succeeds. Not a payment. It does not prove the report finished rendering. | `useReportCredit` / `users/<uid>/reportCredits` in Realtime Database |

## Funnel and attempt events (never count these as outcomes)

| Event | Means |
|---|---|
| `signup_prompt_shown`, `signup_field_focus`, `signup_prompt_click`, `signup_prompt_dismissed` | The user saw or touched the signup UI |
| `signup_started` | They chose to **create** an account (signup mode only) |
| `auth_attempt` (was `signup_submitted`) | They pressed submit on **sign-in or sign-up**. Param `mode` = `signup`, `signin`, `signin_link`. Includes logins and failures, so it is not a signup count |
| `signup_link_opened` | They opened the emailed sign-in link (the account may or may not be new) |
| `signup_error` | Auth rejected the attempt (`error_code`) |
| `unlock_attempt` | They tapped Unlock. Fires before the server answers, including when they have no credits (`out_of_credits` follows). Since 2026-12-03 mileage is optional; `has_mileage` (`yes`/`no`, also on `unlock_report`) says whether they typed one. Before that, a tap with no mileage was blocked and sent no event |
| `paywall_view` | A price was put in front of them. `source` = `buy_screen`, `out_of_credits`, `unlock_button` (the priced Unlock button sent them to checkout, or to sign-up then checkout when `signed_in` = `no`), `guest_save_card` (the "Checking more cars?" card under a guest's free report, led by a "Get 5 full reports · $1.99" button since 2026-12-09; before that a small text line; fires on display, not tap), `compare_offer` (the "Comparing cars?" card above the sign-up card, shown from the 3rd different car graded within a day when the next report would cost money; `cars_seen` param; fires on display) or `index_pricing` (pricing cards scrolled into view). Not a choice of plan |
| `select_plan_link` | They tapped a "5 full reports for $1.99" offer; opens the buy screen. `source` = `guest_save_card` (under a guest's free report) or `compare_offer` (comparing-cars card, with `cars_seen`) |
| `compare_offer_dismissed` | They closed the comparing-cars card (✕) |
| `select_plan`, `begin_checkout` | They picked a plan / were sent to Stripe Checkout. Not a payment |
| `purchase_returned` | The browser came back from Stripe to the app. Not a payment, can be reloaded |
| `extension_store_click` | They clicked a Chrome Web Store link on the homepage. `link_location` = `extension_section` or `footer`. Not an install (installs are only in the Web Store dashboard) |

## $9.99 Before You Buy Pack price test

Who is in it: signed-out visitors who open their free report on a car the pack can be built for.
Half of browsers (`PACK_SHARE` in phone.html) see the pack, half see the old $1.99 button.

- `price_test` (`pack` or `control`) is on `paywall_view`, `select_plan`, `select_plan_link`, `begin_checkout`,
  `pack_view`. Count viewers with `paywall_view`, `source = 'guest_save_card'`, `in_test = 'yes'`.
- Sales and dollars: Stripe, live mode, Checkout Session metadata `priceTest` and `bundleType`. Leave out `internal = true`.
- To check a version yourself: `phone.html?internal=1&price_test=pack` (or `control`).
- **Decide at 100 pack viewers.** 0 pack sales: change the offer. Otherwise keep whichever arm makes more dollars per viewer.

## Car Watch demand test (owner subscription, started Dec 2026)

A fake door: Car Watch (alerts before a car's known failure mileage, plus recall alerts) is not built and nothing is charged.
On every graded car, phone.html shows a "Know before it breaks" card. "Add to my garage" reveals the price ($2.99/month)
and a waitlist form (email, optional mileage).

| Event | Means |
|---|---|
| `car_watch_shown` | The card was on the results screen for a car (once per car per page load). `joined` = `yes` if this browser already joined |
| `car_watch_click` | They tapped **Add to my garage** and saw the price. `price` param |
| `car_watch_join` | **The email was saved** to `car_watch_waitlist` (Realtime Database). `has_miles`, `signed_in` |
| `car_watch_dismissed` | They closed the card. `step` = `intro` or `price` |
| `car_watch_error` | The save failed (`msg`) |

- Source of truth for joins: `car_watch_waitlist` in Realtime Database, exported with `AI/export-carwatch-waitlist.js` (one row per email).
  Needs the rules from `AI/add-carwatch-rules.js --apply`; without them every join fails with `car_watch_error`.
- **Decide at 300 people shown the card.** 10+ joins (about 3%): build a free garage with recall alerts first, then charge for Car Watch.
  Taps on Add but almost no joins after the price: the idea is wanted, the price isn't. Few taps at all: owners don't want it from us; drop it.
## $25 car check (`/check.html`, started Dec 2026)

A done-by-hand service: the buyer pays through a Stripe Payment Link (made in the Stripe dashboard, with a
"Listing link" custom field and metadata `product=car_check`) and gets a written check by email.
Until `PAYMENT_LINK` is set in check.html, the buttons open an email to support@ instead.

| Event | Means |
|---|---|
| `car_check_view` | The page loaded. `src` = the `?src=` in the link (use `ig_story`, `ig_bio`, etc. when sharing it) |
| `car_check_click` | They tapped a buy button. `where` (`hero`, `bottom`), `src`, `link_set` (`no` = the email fallback). Not a payment |
| `purchase` | Sent by the Stripe webhook as for the packs, with `item_id` = `car_check` (from the link's metadata). The source of truth is Stripe |

`src` also goes to Stripe as `client_reference_id`, so each sale shows where the buyer came from.

## Reliability pages (`/reliability/`, static SEO pages)

`reliability/track.js` (added by `scripts/build-seo-pages.js`, so every regenerated page has it) uses the
same flags as the app via `/attribution.js` (off on localhost and non-grademycar.com hosts and with
`?gmc_test=1`; `?internal=1` adds `internal=true`, `traffic_type=internal` and the `internal_user`
property). It is loaded deferred and does not download Firebase when analytics is off. The
noindex shared-report page `/r/` is not instrumented.

| Event | Means |
|---|---|
| `page_view` | Automatic from Firebase Analytics. Filter by page path starting `/reliability/` |
| `reliability_grade_seen` | A model or model-year page loaded showing its overall grade. Params `make`, `model`, `grade`. Not hub pages. Fires on load, not on scroll |
| `seo_cta_click` | A click or form submit that leads into the app (`/phone.html` links, the model page's year picker, the year page's mileage form). Params `src` (`seo_nav`, `seo_foot`, `seo_page`, `seo_year`, `seo_issues`, `seo_rate`, `seo_ypage`, `seo_ypage_risk`), `page_type` (`model`, `year` or `hub`; year pages reported `model` before 2026-12-24), `make`, `model` on model and year pages, and `has_mileage` (`yes`/`no`, year page form only; the mileage itself is never sent, and phone.html drops `miles` from the address before Analytics starts). An attempt to enter the app, not a signup |

Removed: `signup_completed` (it was always a second copy of `sign_up`; both fired on the same line).
Renamed: `signup_submitted` -> `auth_attempt`. Old rows keep their old names in BigQuery.

## Internal and test traffic

| Situation | What happens |
|---|---|
| `localhost`, `*.localhost`, `*.test`, file:// | No analytics sent (console only) |
| Any host other than `grademycar.com` / `www.grademycar.com` (previews, staging, `*.web.app`, `*.firebaseapp.com`) | No analytics sent (console only) |
| Browser flagged `?gmc_test=1` | No analytics sent. `?gmc_test=0` undoes it |
| Browser flagged `?internal=1` | Events are sent but carry `internal=true`, `traffic_type=internal`, and user property `internal_user=true`. Filter these out in reports. `?internal=0` undoes it |
| `?gmc_debug=1` | Events go to GA4 DebugView with `debug_mode`; reports filter them out |
| Checkout started from an internal browser | `internal` rides in the Stripe session so the webhook can tag `purchase` |
| Stripe test mode | Test sessions are `cs_test_...`. The reporting SQL counts only `cs_live_...` |

Limits: the flags are per browser (clearing site data removes `?internal=1`), and events from before
2026-10-12 were never tagged. `analytics/queries.sql` therefore also takes lists of internal uids and
pseudo ids that you fill in by hand.

## Reporting

Use `analytics/queries.sql`. It excludes internal, test, debug, localhost and non-live-Stripe rows,
and counts purchases once per `transaction_id`. Historical rows in BigQuery are untouched; the query
filters them at read time.

## Verifying signups (Firebase Auth)

1. `firebase auth:export users.json --format=json --project grademycar`
   (or Firebase console -> Authentication -> Users).
2. Each user has `localId` (the uid), `createdAt` (ms) and `providerUserInfo`.
3. Run query 1b in `analytics/queries.sql`. Every `sign_up` row with a `user_id` should match a
   `localId` whose `createdAt` is within a minute of the event time. Rows with no `user_id`
   (all sign-ups before 2026-10-17) cannot be matched by id: match by date and sign-in method.
4. Accounts in the list that are yours or test accounts do not count as customers.
   Real signups = Auth users minus those.

## Verifying purchases (Stripe)

1. Stripe Dashboard, **live mode** -> Payments, filter Status = Succeeded. Or
   `stripe checkout sessions list --live --limit 100`.
2. Each succeeded payment's Checkout Session id should appear once as `transaction_id` in query 2b,
   with matching value and currency. A `transaction_id` with no Stripe payment, or a payment with no
   event, is a discrepancy to investigate.
3. Payments from your own card are still real revenue in Stripe; refund them if they were tests.

## Not in this repo (cannot be verified from here)

The Cloud Functions (`verifyPurchase`, the Stripe webhook, `useReportCredit`,
`createCheckout*`) are not in this repository. Before relying on `purchase`, confirm in that code that
the webhook (a) checks the Stripe signature, (b) sends only for `payment_status == "paid"`,
(c) ignores `livemode == false` events or labels them, (d) uses the Stripe session id as
`transaction_id`, (e) is safe to retry (Stripe re-delivers events; GA4 reports dedupe on
`transaction_id`, but the BigQuery export does not, so ideally keep a "already reported" marker per
session id), and (f) sets `internal` from your own account list on the server, not only from the
browser flag.
