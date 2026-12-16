# מחולל שמירות (guard-roster PWA)

An offline web app in Hebrew and RTL that builds guard lists for **ש.ג.** and **משטח**, with an optional **כוננות עם שחר** group, and picks the **תורן מטבח**.
It is written in vanilla JS with ES modules and has no build step. All data stays in the phone's `localStorage`.

## Run locally
```
python -m http.server 8765 -d guard-app      # from the מילואים folder
```
Then open http://localhost:8765. ES modules and the service worker don't work from `file://`.

## Tests
```
cd guard-app && npm test        # node --test, engine + share text
```

## Install on a phone
The app has to be served over **HTTPS**, for example from GitHub Pages or Netlify.
- **Android Chrome:** open the link, then choose ⋮ → "הוסף למסך הבית" (Add to Home Screen).
- **iPhone Safari:** open the link, then choose Share → "הוסף למסך הבית".

After the first open, the app works fully offline.
After **any** change, bump `VERSION` in `sw.js`; otherwise phones keep the old version.

## Layout
| Path | What |
|---|---|
| `js/core/` | Pure engine with no DOM: time, rng, split (5-min even split), assign (search), engine (API + validation), dawn, fairness, messages (Hebrew issue texts) |
| `js/storage.js` | Roster, settings, history (60 days), last form and result, JSON backup |
| `js/share.js` | WhatsApp text (RLM/LRI marks) and PNG image (canvas) |
| `js/ui/` | `app.js` holds the shell and event delegation. Views: roster, config (setup), exceptions (bottom sheet), result, history |
| `DESIGN.md` | UI/UX spec (tokens, components, microcopy) |

## Rules the engine follows
- **Shift lengths:** within each section, every shift is a multiple of 5 minutes, and lengths differ by at most 5 minutes. The leftover 5-minute chunks go to whoever has the fewest recent minutes. Recent minutes are ש.ג. and משטח combined, over the last N days, which you set in settings.
- **Shifts per person:** "משמרות לכל אדם" splits each person's time into 2, 3 or more shorter shifts (up to 10). The list rotates through everybody, nobody stands twice in a row if it can be avoided, and totals still differ by at most 5 minutes. With sections, the number applies inside each section.
- **Section modes:**
  - "אותם אנשים בכל קטע": everyone stands once per section, in the same rotation order.
  - "אנשים שונים לכל קטע": each section has its own people.
- **Exceptions:**
  - fixed length
  - fixed time slot
  - unavailable window (a person unavailable for a whole section is removed from it)
  - excluded from a section
- **Minimum rest:** a configurable minimum rest between a person's shifts.
- **When a constraint can't be met:** the list still covers all the time and shows a ⚠ message.
- **Dawn standby:** 1 commander (⭐ in the roster) + N soldiers. They are chosen by fewest recent standbys, with random tie-breaks.
  - It is attached to a ש.ג. or משטח list with the "הוסף כוננות עם שחר" toggle; it has no tab of its own. The group then appears at the end of that list, including in the WhatsApp text and the image.
  - The shifts and the group are then planned together by two rules, each with its own checkbox:
    - the guard during the standby is one of the standby people, who are awake anyway (off: the guard is never in the group)
    - standby people get a minimum sleep gap (default 4 hours) between their last shift and the standby
  - If fairness alone can't satisfy the rules, the group is re-picked to fit. Anything still broken, also after a manual swap, is marked ⚠.
  - With the toggle off, the guard list is built without any of this.
- **Kitchen duty (מטבח):** one soldier per day, never a commander (⭐). Whoever went longest ago goes next (never = first), with random tie-breaks, so everybody goes once before anybody repeats. It doesn't count toward guard minutes.
- **History:** only lists that are confirmed (אשר ושמור) or shared are saved to history. They are kept for 60 days and can be reopened, shared again, edited or deleted in the "היסטוריה" tab.
- **Handing over:** "שלח היסטוריה" sends either a file or a readable WhatsApp summary.
  - The file holds people, lists, fairness history and default settings. The other person loads it with "קבל היסטוריה" and carries on from there.
  - Receiving adds to what is on the phone and never replaces it. People are matched by name.
