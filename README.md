# Games for CrazyGames

## Snakes & Ladders Utsav (`snakes-ladders/`)
The sister game to Ludo Utsav: classic Snakes & Ladders with hand-drawn snakes and wooden ladders.
- Play against 1–3 computer players or with friends on the same device (2–4 players).
- Rules you can switch: roll again on a 6 (three 6s lose the turn), and needing the exact roll to land on 100.
- Three boards, each with its own snakes and ladders: Village Fair (free), Jungle Temple (250 coins), Royal Palace (500 coins).
- Upload: `dist/snakes-ladders-utsav.zip`. Covers: `snakes-ladders/marketing/` (rebuild with
  `node tools/snakes-ladders-covers.js` while serving `snakes-ladders/` on port 8768).
- Full Launch: set `CONFIG.rewardedAds = true` in `snakes-ladders/game.js`.

## Ludo Utsav (`ludo-utsav/`)
Festive Ludo with a Diwali look: diya lamps on safe squares, rangoli yards, marigold garlands.
- Play against 1–3 computer players (Easy or Smart) or with friends on the same device (2–4 players).
- Classic rules: a 6 brings a token out and gives another roll, three 6s in a row lose the turn,
  a capture sends the token back to its yard and gives a bonus roll, the exact number is needed to finish.
  An optional Quick game mode starts tokens on the board.
- Coins from wins and captures (+100 for the first win of each day) unlock the Holi and Royal Palace board themes.
- New players land straight in a match: a pointing hand and speech bubbles teach rolling and moving,
  and their first roll is a 6. Returning players get the setup card (one click to play).
- Music (tanpura, plucked strings, tabla in raag Bhupali) and all sound effects are synthesized in code.
- Upload: `dist/single/ludo-utsav/index.html` (one file; the portal does not take zips). Covers and videos:
  `ludo-utsav/marketing/` (rebuild covers with `node tools/ludo-utsav-covers.js` while serving `ludo-utsav/` on port 8767).
- Full Launch: set `CONFIG.rewardedAds = true` in `ludo-utsav/game.js` for the "Double coins" ad button.

## Core Diver (`core-diver/`)
An idle digging game. You drill down through 11 strange layers (Crystal Caves, the Lost City,
the Fungus Kingdom…) and hire robot miners. You tap relics out of the walls for permanent bonuses,
and at the planet's core an egg hatches into a Star Whale that carries you to the next planet,
which is faster every time. Robots keep digging while you're away, and there's a daily gift
with a streak. All art and sound are generated in code.

- Upload: `dist/core-diver.zip` (about 25 KB). Covers: `core-diver/marketing/`.
- Pacing: `node tools/balance-sim.js [tapsPerSec] [planet]` simulates a player
  (new layer roughly every 10 minutes in the first hour; core after about 6 hours of active play).
- Rebuild covers: serve `core-diver/` on port 8766, then run `node tools/core-diver-covers.js`.
- Full Launch: set `CONFIG.rewardedAds = true` in `core-diver/game.js` to turn on the
  "watch an ad" option for 2x speed and for doubling offline earnings.

## Orbit Leap (`orbit-leap/`)
One-tap arcade game: orbit a planet, tap to leap to the next one, collect stars, unlock skins.
All art and sound are made in code, so you own everything. Upload: `dist/orbit-leap.zip` (about 12 KB).
Covers: `orbit-leap/marketing/`.

Test locally:
```bash
cd orbit-leap && python3 -m http.server 8000
```
Then open http://localhost:8000. To rebuild the zip:
```bash
cd orbit-leap && zip -r ../dist/orbit-leap.zip index.html game.js
```

### CrazyGames SDK integration (v3)
- `init`, `loadingStart/Stop`, `gameplayStart/Stop` (start on landing, stop on death or ad)
- `happytime` on a new best score
- Midgame ad on death, after 2 minutes of session play (the SDK enforces frequency)
- Respects the `muteAudio` setting; audio is muted while an ad plays
- Progress (best score, stars, skins) saved through the `data` module, with localStorage as a fallback
- Rewarded "Continue" ad: **off for Basic Launch**. When selected for Full Launch, set
  `CONFIG.rewardedAds = true` in `game.js`, rebuild the zip and upload an update.
- Lands straight in gameplay, no in-game fullscreen button, `user-select: none`, fixed-timestep physics

## Path to earning money on CrazyGames
1. **Basic Launch** (ads off): the game runs live for 7–21 days, until it has 500 plays.
   It's judged on average play time (aim for 10+ min), Day 1 retention (10–15%),
   conversion (80%+) and thumbnail click-through rate.
2. **Full Launch**: if the numbers are good, CrazyGames selects the game. Ads are switched on
   and you earn a share of ad revenue.
3. **Payouts**: set up Billing (Tipalti) in the portal. Paid monthly once you reach €100; PayPal is supported.
