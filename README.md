# Shopkeeper – bazaar manager for Torn

A Tampermonkey userscript that gives you a full overview of your bazaar, suggests prices with an automatic safety floor and lets you **prepare changes anywhere (even while flying)** and **apply them in Torn with one click**.

**Install:** open [shopkeeper.user.js](https://raw.githubusercontent.com/skur-commits/torn-scripts/main/shopkeeper.user.js) with Tampermonkey installed and press *Install*. Updates arrive automatically.

*(The author's own copy is `toppzy-bazaar-manager.user.js` – «Toppzy Manager» in Tampermonkey. It is the same script; `shopkeeper.user.js` is built from it with `python3 tools/make-public.py`. Moving from one to the other: ⚙ → 💾 Export, then Import in the other one.)*

**TornPDA (phone):** add the same file as a userscript in TornPDA. The script sees that it runs in TornPDA, uses your PDA API key automatically and shows the phone layout (one card per item, full screen). Change it under ⚙ → 📱 Layout (Auto / Mobile / Desktop).

## Getting started
1. Create a Torn API key with level **Limited** (Settings → API Keys). Limited is needed to read your own bazaar.
2. Click the 🏪 button in Torn's bottom bar (next to Notes) → 🔑 → paste the key and press *Save key*. The Terms of Service table below is shown in the same place.
3. Your bazaar loads into **🏪 Bazaar list**. The list shows what is in your bazaar **now**. Sold-out items are remembered under **Sold out**, so 📦 Fill all can refill them. Add new items under **➕ Add from inventory** (Scan now, filter by category, sort by name / amount / value).

## Simple and Advanced
- **Simple** (default): only the main numbers – In bazaar, Inv, Price, New price (with the suggestion as a blue ⇐ button), Add from inv and Status. On a phone the status is a coloured dot.
- **Advanced**: also Lowest Item Market, Lowest / Avg bazaar, Market and Suggested.

## New in 0.4.5
- The list shows what is in your bazaar now; **Sold out** and **All** are one click away.
- ▶ Apply (N) counts only changes that reach Torn.
- **Too cheap · +$X** when your own strategy would ask at least 1 % more. The red number on the button counts only items in your bazaar that need a look.
- Clear warning when your bazaar is closed, and price status is shown also while it is closed.
- Faster refresh: no price check for sold-out items you do not own. If Torn or weav3r does not answer, the last good numbers are kept.

## Buttons
| Button | What it does |
|---|---|
| ▶ Apply (N) | **One-click (0.4.0, default):** one click sends your new prices and removals straight to Torn (the same request as Torn's SAVE CHANGES); if there are new items, the panel then shows **▶ Add N items ($X)** – one more click adds them (the same request as Torn's CONFIRM). Works from any Torn page; Torn's answer is shown in the panel. 📦 Fill all and 💲 Adjust all prices only change amounts and prices in Shopkeeper's list – on every page – and nothing changes in Torn until you press ▶ Apply. (If you type something into Torn's own Manage / Add form yourself, Apply sends that too.) Open/Closed still uses the Personalize page. Settings → Advanced → *One-click Apply* off = the old way: Apply opens Manage / Add items / Personalize and you press Torn's buttons (or the big green button in the panel). Not possible while traveling – your changes are kept |
| 📦 Fill all | Refill all items in your list (amount from Settings: Everything in inventory / All −1 / All but N / %). Items where a shop pays more are skipped |
| 💲 Adjust all prices | Suggested price on all items – also empty ones, so the refill is priced too (your own prices are never touched) |
| Add from inv + Max | **0.4.3:** how many to move from your inventory to the bazaar («5 of 54»). Max = everything in your inventory. *In bazaar* shows what happens on Apply, e.g. **1 → 6**. After Apply the field is empty again; «none in inv» when your inventory has none. Plans from older versions («refill to N in total») are converted automatically |
| 🔓 / 🔒 | Open or close your bazaar (Personalize page) |
| ⚙ (per item) | Own price strategy, **fixed price** (📌 – always this price, e.g. Beer = $1,000) and floor for one item, Reset to default, Remove item |
| ✕ (Advanced) | Empty item: removed from the list at once. Item for sale: asks, then removes it from your bazaar and the list |
| ⟳ · ⚙ · 🔑 · ▁ (top right) | Refresh prices · Settings · API key · Minimize the panel (▢ restores it) |

Outside the bazaar pages (or while traveling) the buttons only prepare changes. On the bazaar pages they fill in right away. The panel stays in a fixed spot at the top right, so it no longer jumps when you switch tabs. If you click while prices are still being checked, the panel shows *Waiting for the price check to finish …* and carries on by itself.

## Prices and floor
- **Suggested** = cheapest seller (Item Market + bazaars) minus $1, by default ignoring the single cheapest listing and never below 90 % of market value (*Balanced*). Other presets: *Sell fast*, *Max profit* (the highest of market value, average bazaar price and the Balanced price, minus $1 – never lower than Balanced), *Custom*.
- **💎 Rare items** (fewer than 5 Item Market listings, e.g. Office Chair): never priced below the cheapest Item Market listing −1 %. Bazaar averages say little for rare items. Turn off or adjust under ⚙ → Advanced. Marked *rare* in Advanced view.
- **📌 Fixed price** (⚙ on the item): always this price – strategy, floor and the rare rule are ignored.
- **🔒 Floor** = never sell below. Automatic on every item: the highest of **a % of the market value you choose** (85 % by default, change it in Settings), **what Torn's shops pay** and **what you paid abroad**. Set your own floor per item with ⚙ (0 = no floor). Hover 🔒 to see which one applies. **0.4.4:** the abroad price is only read from a shop row with its own Buy button (items you carry are ignored), prices above 3× market value are ignored, and all remembered abroad prices were cleared once – an older bug could put e.g. $640k on Whale Meat. Settings → *Clear abroad prices* forgets them again.
- **Sell to shop**: when a shop pays as much as the cheapest seller, the item gets a purple status – sell it in the shop yourself.
- A price you type yourself below the floor turns red, and ▶ Apply asks you to confirm (or use the floor price) first.
- Weapons and armor get no automatic price (quality and bonuses vary).
- Before applying, the script warns you if the market moved since you set the price.

## Backup and moving devices
⚙ → 💾 **Export** gives you all settings, your bazaar list, per-item settings and fixed prices as text (your API key is never included). Paste it into Shopkeeper on another browser or TornPDA and press **Import**.

## Safety
- The script **only fills fields** – you always press *Save changes*, *Add to bazaar*, *Confirm* or *change details* yourself.
- Your API key is stored only in your browser (Tampermonkey) and only sent to `api.torn.com`.
- Bazaar prices of other players come from the free service [weav3r.dev](https://weav3r.dev) (no key is sent). Can be turned off under Settings → Advanced.

### Torn API – Terms of Service
| Data Storage | Data Sharing | Purpose of Use | Key Storage & Sharing | Key Access Level |
|---|---|---|---|---|
| Only locally in your browser (script storage) | Nobody. Only item IDs (no key, no personal data) are sent to weav3r.dev for public bazaar prices – can be turned off | Personal bazaar management: show your bazaar, inventory and market prices and suggest prices | Stored only in your browser, only sent to api.torn.com, never shared | **Limited** – user (basic, bazaar, inventory), market (itemmarket), torn (items) |

Like the script? Send a Xanax to [Toppzy [4422625]](https://www.torn.com/profiles.php?XID=4422625).

**Closed bazaar:** Torn's API shows no items while your bazaar is closed. The script then keeps the last known amounts and shows a red «Your bazaar is closed» bar with **Open bazaar**. Open Bazaar → Manage and the amounts and prices are read straight from Torn's page.

**Torn's rules:** one click = one action. The script never saves, adds or opens anything by itself.

---

# Jumpy – happy-jump helper for Torn

Install: [jumpy.user.js](https://raw.githubusercontent.com/skur-commits/torn-scripts/main/jumpy.user.js) (Tampermonkey, or TornPDA → Userscripts). Open it with the yellow 😊 button in Torn's chat bar (bottom right).

- **Jumps:** 🎮 Console, 🍬 Candy, 📀 eDVD. Settings: Xanax / candy / eDVD per jump, candy type, energy refill, your job and stars (read from the API), Voracity, book, World Diabetes Day, eDVD finisher.
- **Overview:** energy, expected gain, happy → target before Ecstasy with the quarter-hour tick timer, drug and booster cooldowns, **Next jump** countdown, and the items this jump needs (green = in your inventory, red = missing).
- **▶ Start jump** – warns if items are missing. If you already have more than 750 energy, the Xanax step is skipped.
- **Steps** – only the next step can be pressed. Jumpy follows your progress from the API (energy, happy, cooldowns, points); **✓** marks a step done yourself. A warning shows if the first happy step is too close to the next tick.
- **Gym** – the panel shrinks to a strip with energy, happy and the next step (⚡ REFILL → Points).
- **Item buttons (0.1.5):** one click uses one item – the same request Torn's own «Okay» sends on the Items page (like TornTools Quick items). Console is always Hardcore (5E). Works from any Torn page; Torn's answer is shown in the panel.
- **Job points** are read from the API (Limited key).
- **0.1.6:** Expected gain for all four stats in your active gym (– = the gym can't train it); the plan is locked when you press Start; ✓ only marks the step you saw; happy is read from Torn's answer after each item; *Jump complete* shows the stat gain, what was used and the cost (market values) per stat. Gym and refill buttons open Torn's pages – you choose there.

- **0.2.3:** Mixed candy and job points in any order.
  - Candy first no longer skips the job points step. It stays open until Torn shows the points are used, or you press **✓**.
  - Candy of any type eaten outside Jumpy is counted, also after the jump has started.
  - «You're full up» from Torn ends the candy step by itself.
  - The console amount is chosen again when candy and job points are in, from the happy you really have.
  - *Jump complete* shows your own candy and candy eaten outside Jumpy separately (the last one without a price).
  - Several Torn tabs share one log.
- **0.2.2:** The Xanax step follows your energy.
  - Xanax is counted from the energy you have, not from how many you took. If you train while stacking, the step stays open until the stack is full again. Press **✓** to jump with less.
  - All steps are locked while you are flying.
- **0.2.1:** Fixes from a real log.
  - A refill used outside Jumpy is seen on Torn's own refill counter, so the refill step moves on by itself (up to about a minute later).
  - New button **No refill – finish the jump** on the refill step.
  - Energy and happy after Xanax are read from Torn's answer (happy was 75 too low until the next read).
  - The log holds a whole jump (300 lines) and no longer fills up with repeated numbers and page loads.
- **0.2.0:** The jump now runs on **counted presses**. Jumpy reads your energy and happy once, right before the first candy / eDVD / console, fixes the plan (candy, console, energy to train) and then only counts presses that Torn confirmed. Old numbers from Torn's API or the sidebar can no longer move the button to a wrong step, lock it or change the console amount.
  - ⟳ = *read again*: counts what you did outside Jumpy (works 1 minute after your last press, because Torn's API is delayed).
  - If Torn does not answer, the press is not counted and Jumpy tells you; the buttons never hang (15 s limit).
  - If Torn says no, the reason stays on the screen with what to do next.
  - A warning if the quarter-hour tick passed before Ecstasy. The result uses the stat Torn answered after TRAIN.
  - Settings → *Log (for error reports)* → Copy log.
- **0.1.20:** Faster: within the same step (candy after candy, console after console) the main button only waits for Torn's answer – no fixed 1 s pause any more. When the button switches to a **new step** it flashes green and is locked for 1 s, so an extra tap never lands in the next step (e.g. Ecstasy).
- **0.1.19:** Fix: after the first TRAIN the **refill step was skipped**. Torn's API and the sidebar can show your old energy for a short while after a training, and Jumpy read that as «energy went up = refill done». For 60 s after a TRAIN, Jumpy now keeps the real energy and only counts a refill from Torn's refill counter or the 30 points.
- **0.1.18:** **One main button** that changes to the next step after every press (Start → Xanax → candy → job points → console → Ecstasy → Train → refill → Train). The full step list is behind «Show all steps». **TRAIN [★ stat] – all E**: one press trains all your energy in the stat you picked, with the same request Torn's own Train button sends (energy ÷ the gym's energy per train). Pick the stat (or **Manual** = the button only opens the gym) and the **jump type** in ⚙️ Settings – the three jump buttons at the top are gone. After each press the button is locked for 1 s and until Torn answers, so a double tap never uses two items.
- **0.1.17:** The result after a jump shows **⏳ updating…** until the stats have settled. Torn's API can lag the last gym session (e.g. the refill), so the first number could be too low; Jumpy now re-reads for about 2 minutes and only then shows the result as final.
- **0.1.16:** Console uses are now worked out for your real stack and the stat you jump: Jumpy tries every amount and picks the one with the biggest gain (low stats want more console, high stats less – e.g. ~90 uses for DEX at 15k, ~70 for SPD at 235k with 900–1,000E + refill). New setting **Stat I'm jumping** (Auto = your lowest stat the gym can train); that stat is marked ★ under Expected gain.
- **0.1.15:** Fix: the jump closed right after gym 1 (refill and gym 2 were skipped). Jumpy counted a refill from before the jump. Refills now only count from the moment Ecstasy is in.
- **0.1.14:** Settings: «Book I'm reading» – No book, «Yes Please Diabetes» (candy ×2) or «Get Hard or Go Home» (+20 % gym gains in the expected gain). Replaces the old diabetes checkbox (an old tick is kept).
- **0.1.13:** TornPDA: the sidebar there can stay as it was when the page opened – Jumpy now only uses sidebar numbers that change, so happy no longer falls back to an old value in the middle of the console step.
- **0.1.12:** ⭐ Job points are locked until drug cooldown is 0 (and booster 0 when candy/eDVD is planned) – their happy goes over your max and would be lost at the next tick if you used them early.
- **0.1.11:** Energy and happy are read live from Torn's sidebar (the API can be ~30 s behind). Several Torn tabs share one jump without wiping each other's counts – *Jump complete* keeps every console use and job point. Job points no longer drop to 0 in the plan after you spend them.
- **0.1.10:** ⭐ **USE JOB POINTS** is one click (the same two requests as Torn's job page: choose the special, exchange the points). A later step is never locked – press it twice to skip ahead. A lock from old data is checked against Torn again before it stops you. ⚡ **USE REFILL** is one click (the same request as «Refill Energy Bar» on Torn's Points page; if Torn says no, the button opens the Points page). Ecstasy is only counted when a new drug cooldown starts and happy about doubles – fast candy + console can no longer close the console step. Refill and the second gym step also follow a refill done on Torn's page. *Jump complete* counts every Xanax in the stack and console uses from energy/happy (also uses outside Jumpy). The console plan uses the energy you really stacked. Job points are read until the jump starts. Next jump shows Xanax and candy times.

Safety: nothing happens by itself – one click = one action (one item, one refill, one job special, or opening one Torn page). API key: Limited, stored only in your browser, only sent to api.torn.com (terms table in ⚙️ Settings).

## 🃏 Card Counter – High-Low helper

Install: [cardcounter.user.js](https://raw.githubusercontent.com/skur-commits/torn-scripts/main/cardcounter.user.js) (Tampermonkey or TornPDA).

Counts the cards in Torn's High-Low deck (Casino → High-Low) and shows:
- the best guess – **▲ HIGHER** or **▼ LOWER** – with the odds, and the chance of the same card,
- every card that is left in the deck (13 tiles: green = higher than the dealer card, blue = lower, faded = none left),
- your win streak toward the 25-in-a-row honor.

How it counts: Torn's own answers give each card a fixed ID (1–52), so no card is counted twice. Torn shuffles the full deck after 20 cards, at the end of that round («Deck has been shuffled») – the count then starts over with the next dealer card. (0.1.1 fixed a bug where the card from the shuffle round was counted in the new deck, which made the count reset in the middle of a deck.) The deck carries on across games – it is not new every game. If you open the page in the middle of a deck, the count is exact after the next shuffle.

Safety: reads only Torn's answers on the High-Low page. It never clicks, never bets and never cashes in – you decide every guess. No API key needed.



# Execute helper – opponent life in %
Install: [execute.user.js](https://raw.githubusercontent.com/skur-commits/torn-scripts/main/execute.user.js) (Tampermonkey or TornPDA). No API key.

A small box inside the opponent's area on Torn's attack page shows your opponent's life in %. It turns yellow close to the limit and green with **EXECUTE NOW** when your Execute weapon works, and the weapon gets a green frame.
- The % is read from your own Execute weapon. Without one it uses 15 % – change it with ⚙.
- Execute does not work on NPCs, and the line says so.
- If the script is not sure which side is the opponent, it shows nothing.
- It only reads the page. It never clicks and sends nothing.
- **0.1.1:** the box sits in the opponent's area, left of the weapons, and is gone when he is down. Rounding fixed.
- **0.1.0:** first test version.
