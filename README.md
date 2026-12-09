# Games for CrazyGames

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
