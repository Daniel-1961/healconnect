# UX review (Prompt 22)

How it was checked: an automated sweep with Playwright and axe-core (WCAG 2 A/AA) over 25 client, public and
professional screens, in English, Amharic and Afaan Oromo, at 360, 768 and 1440 px (225 screen checks),
plus a visual review of screenshots at 360 px in Amharic. Checks: horizontal overflow, touch targets under
44 px, contrast, accessible names, layout breaks with Ethiopic text.

## Problems found, ranked by impact, and what was done

| #   | Impact | Problem                                                                                                          | Fix                                                                                                                    |
| --- | ------ | ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| 1   | High   | Home page scrolled sideways at 360 px in all languages (and 768 px in Oromo): long button labels could not wrap. | Buttons can now wrap and stay centered (`packages/ui` Button). Fixes every long translation, not one page.             |
| 2   | High   | Professional weekly hours: at 360 px the delete button was cut off and times were truncated.                     | Time fields shrink, smaller text on phones, picker icon hidden on phones (tapping opens the picker).                   |
| 3   | Medium | Footer and header links had 17–40 px touch areas.                                                                | All footer links are 44 px tall; small buttons raised from 40 to 44 px.                                                |
| 4   | Medium | Progress bar on phones had no accessible name (screen readers said "progress bar").                              | `aria-label` plus a spoken value ("2 / 4: Time").                                                                      |
| 5   | Medium | Warning badges (for example "Waiting") failed contrast (about 4.0:1).                                            | Warning color darkened to `#8A5300` (5.6:1 on its tint). Web and mobile tokens.                                        |
| 6   | Low    | Crisis button floats over content while scrolling at 360 px.                                                     | Kept on purpose: it must be visible on every client screen. Pages have bottom padding so nothing is hidden at the end. |

After the fixes the sweep reports **no axe violations and no horizontal overflow** at 360 and 768 px in all three
languages. Remaining "small target" reports are expected: radio buttons inside 44 px labels, inline links inside
sentences (exempt in WCAG 2.5.8) and professional names on cards (the whole card is the link).

## Other checks

- One clear primary action per screen: yes on all checked screens (teal primary button, secondary actions outlined).
- Booking takes 4 steps: type → time → review → pay. Free and sponsored sessions skip payment.
- Empty, loading, error and success states exist on lists, booking, payments, documents, self-help and portals.
- Amharic and Oromo did not break layouts after fix 1. Oromo strings are often 30–60% longer than English:
  keep allowing buttons and chips to wrap in new screens.
- Text: plain and kind. Self-check results never use diagnostic words. Notifications stay discreet.

## Still to do with real people

- Usability sessions with 5–8 first-time users in Addis Ababa and one regional town, on a low-cost Android phone on 3G.
- Native-speaker review of all Amharic and Afaan Oromo text (they were written by the development team).

Note for developers: the login rate limit (10 tries per 15 minutes) also applies in development. Restart the API
to clear it when running many automated logins.
