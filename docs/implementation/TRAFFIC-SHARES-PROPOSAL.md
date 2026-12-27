# Traffic shares for AI drafts (proposal)

> **Status: rows 1 to 4 and 6 to 10 are used in AI drafts as assumed values ([AIA-10](./modules/11-ai-draft-and-advisor.md#aia-10)); the team's review is still open.** Written by an AI assistant on 2026-12-25. Every value is an estimate that users see and can change. The values are in `core/knowledge/src/traffic-shares.ts`. **Row 8 is used at 1%, not the 0.1% below.** Rows 6 and 10 are used where the model says that only some of the changes, or only failed work, go that way; such a path that is in no row gets 5%. Row 5 (sign-in) is no longer used: D-47 removed the sign-in component. **Flash-sale orders use 100%, the rule of reference design B.3, not the 40% below.**

A traffic share says how much of a service's traffic takes a side path. A share of 5% of writes means that 5 of every 100 writes go that way. Without one, the engine sends every matching request down every connection, so a draft can price an approval workflow for every write.

## Values to review

One value per side path and type of system. **By definition**: follows from how the system works. **Estimate**: worked out from a public figure plus our own assumption. **Weak**: a public figure that measures something else. **Guess**: nothing behind it.

| # | Side path (share of) | Online shop | Flash sale | Booking | SaaS | Strength | Approve or change |
|---|---|---|---|---|---|---|---|
| 1 | Order or payment (writes) | 15% | 40% | 5% | n/a | Shop and flash sale: estimate. Booking: weak | |
| 2 | Order confirmation email, approval or saga | one per order | one per order | one per order | n/a | By definition | |
| 3 | Admin approval (writes) | 1% | n/a | 1% | n/a | Guess | |
| 4 | Search (reads) | 20% | 10% | 30% | 10% | Shop and booking: weak. Others: guess | |
| 5 | Sign-in (requests) | 2% | 2% | 2% | 1% | Weak | |
| 6 | Webhook (writes) | 5% | n/a | 5% | 5% | Guess | |
| 7 | Usage metering (requests) | n/a | n/a | n/a | 100% | By definition | |
| 8 | Subscription change (writes) | n/a | n/a | n/a | 0.1% | Estimate | |
| 9 | Media upload (writes) | 1% | n/a | 5% | 1% | Guess | |
| 10 | Dead-letter queue (messages) | 0.1% | 0.1% | 0.1% | 0.1% | Guess (also the data pipeline) | |
| 11 | Emails and notices without a payment (writes) | 5% | 5% | 5% | n/a | Guess | |
| 12 | Staff beside the users of a system (requests) | 5% | 5% | 5% | 5% | Guess | |
| 13 | Files opened, when the text says "most" (reads) | 80% | 80% | 80% | 80% | Guess | |

**Set a share once, on the first connection of the side path.** An email or payment behind the order queue already gets only the orders.

How the estimates were reached:

- **Shop orders, 15%.** With a cart write before every order, orders are at most 17% to 23% of writes (see below). Other writes lower it.
- **Flash sale orders, 40%.** Assumes buyers finish about as often as checkouts do at the best stores, 64% ([Shopify](https://www.shopify.com/blog/ecommerce-benchmarks), repeating Littledata). The same formula gives 39%. That figure is about checkouts, not flash sales, so treat 40% as weak support. The team's reference design B.3 uses 100%.
- **Booking payments, 5%.** A vendor gives 20 to 80 searches per booking for activities, with no source. With the traffic of B.4 and search at 30% of reads, 5% of writes gives 54 searches per booking; 20% gives 14.
- **Subscription change, 0.1%.** At most 0.75% of new customers upgrade in a month ([ChartMogul](https://chartmogul.com/reports/30-day-upsell-window/)), and each customer writes many times a month, so the share of writes is far lower.

## What the public figures say

Checked on 2026-12-25 by opening each page. None of them gives a share of requests or writes, so no value in the table is proven by them.

| Topic | Figure | What it counts | Source and limits |
|---|---|---|---|
| Carts | 70.22% of carts are abandoned | Carts, average of 50 studies from 2006 to 2025 | [Baymard](https://baymard.com/lists/cart-abandonment-rate); collects other studies |
| Funnel | 7.0% add to cart, 79% of those do not buy, 1.5% of sessions buy (medians) | Sessions, 530 Shopify stores, 90 days to 2026-12-19 | [Littledata](https://www.littledata.io/average/add-to-cart-rate); its own customers |
| Search | 24% of visitors search | Visitors, 113 retail sites, October to December 2024 | [Constructor's release](https://www.prnewswire.com/news-releases/shoppers-who-search-on-ecommerce-sites-drive-nearly-half-of-online-revenue-according-to-new-constructor-study-302394501.html); sells search, page partly read |
| Search | 16% of customers search | Customers, 4,000 stores, period not stated | [Luigi's Box](https://www.luigisbox.com/blog/site-search-data/); sells search |
| Sign-in | Access and ID tokens last 1 hour by default, refresh tokens 30 days | Settings, not traffic | [AWS](https://docs.aws.amazon.com/cognito-user-identity-pools/latest/APIReference/API_CreateUserPoolClient.html); official |

A second round opened more pages. No usable figure was found for webhooks, file uploads, admin approvals or dead-letter messages. A claim that 15% of webhook deliveries fail on the first try ([Kanopy Labs](https://kanopylabs.com/blog/webhook-architecture-best-practices-for-saas)) has no checkable source. [Contentsquare](https://contentsquare.com/blog/digital-experience-benchmark-statistics-2026/) publishes only year-on-year changes for pages per session. The booking ratios ([Linkrunner](https://linkrunner.io/blog/metrics-that-matter-travel-hospitality-edition)) are unsourced vendor figures.

An earlier version of this section cited Shopify, Adobe and Doofinder from search summaries. Shopify's figure counts sessions and repeats an older Littledata release; the other two pages were not checked. None is relied on now.

### What can be worked out (our own estimate, not a published figure)

- **Orders (row 1).** If each cart needs at least one write and each order one more, then orders are at most `r / (1 + r)` of writes, where `r` is the share of carts that become orders. With `r` of 21% (Littledata) to 30% (Baymard) that is at most 17% to 23%. Other writes, such as profile changes, lower it further. So 15% is a fair value for an ordinary shop. It says nothing about a flash sale or a direct booking.
- **Sign-in (row 5).** With one-hour tokens, the share is about 1 divided by the requests an active user makes in an hour. 1% assumes 100 requests in an hour of work; 2% assumes a short visit of about 50 requests. Neither count has a source. This is a better question to ask a user than the share itself.

## Effect on the saved live drafts

Calculated with engine 0.4.0, before change feeds were counted (0.5.0 adds about $700 a month to the booking draft), on the saved AI drafts, sized again for each case. No model was called. Low and high are a plausible spread around the proposed values, chosen by us.

| Draft | Today | Low | Proposed | High | Budget |
|---|---|---|---|---|---|
| Course shop | $16,192 | $3,034 | $3,730 | $4,451 | $2,500 |
| Booking | $71,035 | $4,976 | $5,658 | $6,829 | $4,000 |
| Flash sale | $178,000 | $60,036 | $76,888 | $178,000 | $3,000 |
| SaaS | $26,935 | $28,299 | $28,313 | $28,497 | $8,000 |

- All four still miss their budgets.
- SaaS hardly depends on these shares: its cost is mostly the API gateway and sign-in.
- **Traffic is billed as if it ran all month.** The course shop's 500 requests a second with 10% writes and 15% orders is 7.5 orders a second, about 20 million a month. The stated traffic is probably a busy-time figure, not an average. Shares alone cannot correct that.

## Questions for the team

1. **Is every write in a flash sale an order?** Reference design B.3 says so, and it costs $180,379 a month, mostly for email. With row 1, a flash-sale draft would no longer match it. Choose one rule for both.
2. **The sign-in card already sets 1%** (`token-based-sign-in`), but no rule points to it, so drafts are unlikely to receive it. Should row 5 replace its value?
3. **Subscription changes: 1% or 0.1%?** Drafts use 1%, a guess that covers plan, seat and card changes and costs more; 0.1% covers upgrades only.
4. **Settled:** users see these values, marked "Assumed", and can change them.

## After approval

1. Change `core/knowledge/src/traffic-shares.ts` where the team decides on another value, and name the reviewer there.
2. Compare the sample drafts with the table above again.

## Everyday and busy traffic (study, no code changed)

### What the app does today

- The **Traffic** box (`workload.rps`) is the everyday level. It is billed for every second of the month that is not a peak.
- **Daily peak**, under **Advanced**, adds one repeated busy level: a multiplier of Traffic, how long it lasts and how many times a month (`workload.peak`). Fixed capacity is sized for it and usage is billed for its duration (D-13).
- Drafts already read "10× peaks" and "peaks at 20,000 RPS", and ask for the normal traffic when only the peak is given. A single unqualified figure is taken as everyday traffic.

So the two figures can already be expressed, and the engine does not need to change. What is missing is that nothing tells the user that Traffic means round the clock, the busy figure is hidden and entered as a multiplier, and nobody is asked which of the two they meant.

### Effect of the everyday figure

Engine runs on the saved drafts with the proposed shares. The busiest load is unchanged; the everyday figure is a fifth or a twentieth of the stated one. Those fractions are our illustration, not data.

| Draft | Stated figure all month | Everyday 1/5 | Everyday 1/20 | Budget |
|---|---|---|---|---|
| Course shop | $3,730 | $1,301 | $845 | $2,500 |
| Booking | $5,658 | $2,241 | $1,600 | $4,000 |
| SaaS | $28,313 | $7,098 | $6,284 | $8,000 |
| Flash sale | $76,888 | $19,736 | $9,020 | $3,000 |

These columns keep each design's own peak pattern (SaaS has none, so 2 hours 8 times a month). Holding the busiest load for 4 hours every day instead gives $2,539 and $2,150 (course shop), $3,984 and $3,437 (booking), and $10,190 and $6,790 (SaaS). For the flash sale, a daily 4-hour sale is not a meaningful case.

### Options

| Option | What changes | Cost of building | Limits |
|---|---|---|---|
| A. Ask for two levels (recommended first) | Rename Traffic to "Everyday traffic (around the clock)". Show "Busy-time traffic" beside it in requests a second, with how long and how often; code works out the multiplier. Drafts ask which was meant when one figure is given | Workload bar (module 04) and requirement questions (module 11); no engine change | One busy pattern only |
| B. Ask for a volume | The user gives requests per day or month and the busiest rate; code works out the everyday level | A small addition on top of A | Needs the user to know the volume |
| C. A daily or weekly shape | Several levels and more than one kind of peak | An engine formula change: new version, goldens, independent check | Not justified yet |

For B, with `V` requests a month, busy rate `B` lasting `T` seconds a month and a month of 2,628,000 seconds: everyday = `(V - B × T) / (2,628,000 - T)`, valid only when that is not negative and not above `B`.

### Rules to keep

- Never lower the everyday figure silently. If the user does not say, keep today's reading, which costs more, and label it as assumed.
- One busy pattern cannot describe both daily busy hours and a monthly sale.
- A share is the same in every period. A flash sale's order share is also applied to ordinary days, so it stays overstated even with a lower everyday figure.

## Defaults for outside companies (2026-12-26)

These apply when the model gives a connection no name, and await the same review:

| Connection | Assumed share | Why |
|---|---|---|
| Reads a service waits for from an outside API | 100% of its reads | In doubt the draft costs more, never less. A site that calls it only sometimes needs a lower share |
| The same, when the model says only some requests need it | 5% of its reads | The cautious estimate already used for other side paths |
| Payments to several payment providers of one service | Equal parts | A customer pays once. A provider that is only a backup would get fewer |
| The size of a record of a request (usage, access log) | 1 KB, never more than the request | Who called what and when. Our estimate, no published figure |
