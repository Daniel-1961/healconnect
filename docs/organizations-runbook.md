# Organizations: operating notes

Organizations are group practices on HealConnect. A client books the organization. One of its licensed members
sees the client. HealConnect pays the organization, and the organization pays its members outside HealConnect.
The general runbook is [runbook.md](runbook.md).

## Who does what

| Who         | Where                         | What                                                                                             |
| ----------- | ----------------------------- | ------------------------------------------------------------------------------------------------ |
| Owner       | `/org`                        | Everything a manager can do, plus subscription, earnings, payouts, payout account and going live |
| Manager     | `/org`                        | Members, shifts, prices, bookings (confirm, reassign, cancel), reviews and replies               |
| Member      | `/pro/organization`           | Sees their shifts and organization sessions; can leave                                           |
| Admin       | Admin console › Organizations | Approves applications, suspends, sets the plan and the price, marks invoices paid or waived      |
| Super admin | Admin console › Settings      | Lists the documents to suggest to applicants                                                     |

The owner and every manager must use two-step login before the organization can go live.

## Applications

1. A professional applies from `/pro/organization`. The documents step lists the suggested documents from
   **Settings › Documents to suggest to organizations**. The list is empty until a super admin fills it in, one
   per line. Applicants can upload any document either way.
2. The admin checks the documents and approves, asks for more, or rejects. A reason is required for every
   decision except approval, and the applicant sees it.
3. After approval the owner picks a plan, pays the first invoice, adds members, shifts and prices, and goes live.

## Bookings

- On payment, the least busy member who is free at that time is held. The owner or a manager confirms or
  reassigns them.
- **Deadline:** 12 hours after payment, and no later than 1 hour before the start. When the deadline passes, the
  held member is confirmed automatically by the `assign-deadline` job.
- Managers never see the client's name, note or health details.
- Only the organization can cancel, and it always refunds in full. The client cancels and moves bookings under
  the usual rules.

## Money

- **Earnings:** a completed session, or a missed session the member was paid for, credits the organization's
  balance with the price minus the commission. Members' own balances are not touched.
- **Refunds after completion:** the refund is taken back from the organization's balance, which can go below
  zero.
- **Subscription:** each open invoice is paid from the balance automatically on its due date, but only when the
  balance covers the whole amount. The owner can also choose **Pay from earnings** at any time. Otherwise the
  usual checkout, reminders and pause after the grace period apply.
- **Payouts:** the owner requests a payout from `/org/earnings` to the organization's stored account. It
  appears in **Payments › Payouts** marked "Organization". To process it:
  - **Approve:** approve it, then mark it paid with the transfer reference. The owner is told.
  - **Reject:** reject it with a reason, and the money returns to the organization's balance.

## Reviews

- Clients rate the organization, not the member.
- Organization reviews go to the same moderation queue, shown with the organization's name and the member who
  held the session.
- Approved reviews count only toward the organization's rating. Each review can have one public reply, from the
  owner or a manager.

## Members leaving

- A member with upcoming organization sessions cannot leave or be removed (error `MEMBER_HAS_SESSIONS`). The
  owner or a manager first reassigns those sessions on the Bookings page.
- Past clients stay the organization's clients. Clinical notes stay with the member who wrote them.

## Suspending an organization

- Suspending hides the organization from clients and stops new bookings.
- The dialog shows how many confirmed sessions are still ahead.
  - **Leave the box unticked:** those sessions still happen.
  - **Tick the box:** every upcoming session is cancelled and the clients get a full refund.
- Reactivating makes the organization visible again if it is paid up.

## Checks when something looks wrong

- **The organization is not listed:**
  - Is it approved, paid until a future date, and switched live?
  - Does it have a member with shifts and at least one price?
- **No free times:** check the members' shifts, their own bookings and days off, and the organization's closed
  days.
- **A balance looks wrong:** check the organization's lines in the `earning_entries` table (`organization_id`).
  Every session line has a `booking_id`, and every subscription line has an `invoice_id`.
