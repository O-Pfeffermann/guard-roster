# מחולל שמירות (guard-roster PWA)

An offline web app in Hebrew and RTL that builds guard lists for **ש.ג.**, **משטח** and **כוננות עם שחר**.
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
After changing files, bump `VERSION` in `sw.js` so phones pick up the new version.

## Layout
| Path | What |
|---|---|
| `js/core/` | Pure engine with no DOM: time, rng, split (5-min even split), assign (search), engine (API + validation), dawn, fairness, messages (Hebrew issue texts) |
| `js/storage.js` | Roster, settings, history (60 days), last form and result, JSON backup |
| `js/share.js` | WhatsApp text (RLM/LRI marks) and PNG image (canvas) |
| `js/ui/` | `app.js` holds the shell and event delegation. Views: roster, config (setup), exceptions (bottom sheet), result |
| `DESIGN.md` | UI/UX spec (tokens, components, microcopy) |

## Rules the engine follows
- **Shift lengths:** within each section, every shift is a multiple of 5 minutes, and lengths differ by at most 5 minutes. The leftover 5-minute chunks go to whoever has the fewest recent minutes. Recent minutes are ש.ג. and משטח combined, over the last N days, which you set in settings.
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
- **History:** only lists that are confirmed (אשר ושמור) or shared are saved to history.
