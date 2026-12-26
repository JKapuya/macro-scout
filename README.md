# Macro Scout
Shows which Purdue dining court (Earhart, Hillenbrand, Wiley, Windsor) has the best protein for each meal.

- `scripts/fetch.mjs` pulls the menus; GitHub Actions runs it twice a day and republishes the page.
- `docs/score.js` holds every scoring rule, including the starting taste guesses.
- Test with `node --test`. Preview with `python3 -m http.server -d docs`.

Unofficial; not affiliated with Purdue University.
