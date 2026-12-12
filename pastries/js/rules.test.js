import assert from "node:assert/strict";
import test from "node:test";
import { CUSTOM_ORDER_CHANCE, DRINK_ORDER_CHANCE, DRINKS, GAME_VERSION, KITCHEN_MARKER, MUSIC_TRACKS, PARTY_EVENTS, SEASON_PLAY_MS, SEASON_START_BONUS, STORAGE_KEY, TREAT_UNLOCK_ORDER, TUTORIAL_STEPS, UPDATES, bakeryStickerText, cleanBakerName } from "./data.js";
import {
  addPlaytime,
  applySip,
  clockLabel,
  closeSeason,
  describeOrder,
  formatDuration,
  getTopping,
  getTreat,
  newGame,
  rollOrder,
  seasonClock,
  seasonTimeUp,
  seasonUnlocks,
  startSeason,
  takeResolution,
  tryServe,
  tutorialOrder,
  withOrder,
  drinkSteps,
  unlockedTreats,
  rollMailJob,
  rollCustomJob,
  normalizeMail,
  applyMailSip,
  setMailPlate,
  packMailItem,
  packCustom,
  closeMailBox,
  shipMail,
  chooseMailRibbon,
  mailPay,
  mailItemReady,
  scoreCustom,
  customPay,
  customNote,
  setCustomDecor,
  putOnCounter,
  placeFromCounter,
  returnPlateStock,
  releaseCounterTreat,
  kitchenSip,
  treatStockKey,
  drinkStockKey,
  markLeave,
  setPlate,
  canFillOrder,
} from "./rules.js";
import { load, save } from "./state.js";

function memory() {
  const map = new Map();
  return {
    getItem(key) { return map.has(key) ? map.get(key) : null; },
    setItem(key, value) { map.set(key, String(value)); },
  };
}

test("season length is 15 minutes and lives in the config constant", () => {
  assert.equal(SEASON_PLAY_MS, 15 * 60 * 1000);
  assert.equal(formatDuration(SEASON_PLAY_MS), "15 minutes");
  assert.match(clockLabel(0), /15-minute season · 15 min to go/);
  assert.equal(seasonClock(null).total, SEASON_PLAY_MS);
});

test("short visits add up and only the last chunk finishes the season", () => {
  let state = startSeason(newGame(), () => 0.1);
  const chunk = 10 * 60 * 1000;
  const step = addPlaytime(state, chunk);
  state = step.state;
  assert.equal(step.justFinished, false);
  assert.equal(step.timeUp, false);
  assert.equal(state.season.playedMs, 10 * 60 * 1000);
  const last = addPlaytime(state, chunk);
  state = last.state;
  assert.equal(last.justFinished, true);
  assert.equal(state.season.playedMs, SEASON_PLAY_MS);
  const extra = addPlaytime(state, chunk);
  assert.equal(extra.justFinished, false);
  assert.equal(extra.state.season.playedMs, SEASON_PLAY_MS);
  assert.equal(seasonTimeUp(state.season), true);
});

test("a saved season past 20 minutes completes instead of breaking", () => {
  let state = startSeason(newGame(), () => 0);
  state = {
    ...state,
    coins: 40,
    season: { ...state.season, playedMs: 60 * 60 * 1000, earned: 22 },
  };
  const store = memory();
  save(state, store);
  const loaded = load(store);
  assert.equal(loaded.season.playedMs, 60 * 60 * 1000);
  assert.equal(loaded.coins, 40);
  assert.equal(seasonTimeUp(loaded.season), true);
  assert.equal(seasonClock(loaded.season).done, true);
  assert.equal(clockLabel(loaded.season.playedMs), "Time for a new unlock!");
  const closed = closeSeason(loaded);
  assert.equal(closed.state.level, 2);
  assert.equal(closed.state.season, null);
  assert.equal(closed.state.coins, 40);
  assert.equal(closed.played, 60 * 60 * 1000);
  assert.ok(closed.unlocks.some((item) => item.kind === "treat" && item.id === "donut"));
  const almost = startSeason(newGame(), () => 0);
  almost.season.playedMs = 14 * 60 * 1000;
  assert.equal(seasonTimeUp(almost.season), false);
  almost.season.playedMs = 15 * 60 * 1000;
  assert.equal(seasonTimeUp(almost.season), true);
});

test("an in-progress season keeps minutes played and caps time left at 15", () => {
  function saved(playedMin, coins, limitMin) {
    const raw = {
      v: 1,
      coins,
      level: 2,
      bakerName: "Pip",
      music: "off",
      season: {
        playedMs: playedMin * 60 * 1000,
        earned: 11,
        bonusPaid: true,
        ...(limitMin ? { limitMs: limitMin * 60 * 1000 } : {}),
        order: { treat: "cookie", topping: "plain", qty: 1, customer: "sunny", vip: false },
        plate: { treat: null, topping: null },
      },
    };
    const store = memory();
    store.setItem(STORAGE_KEY, JSON.stringify(raw));
    return load(store);
  }
  const early = saved(0, 77, 25);
  assert.equal(early.coins, 77);
  assert.equal(early.season.playedMs, 0);
  assert.equal(early.season.limitMs, 15 * 60 * 1000);
  assert.equal(seasonClock(early.season).left, 15 * 60 * 1000);
  const halfway = saved(10, 80, 25);
  assert.equal(halfway.coins, 80);
  assert.equal(halfway.season.playedMs, 10 * 60 * 1000);
  assert.equal(seasonClock(halfway.season).left, 15 * 60 * 1000);
  assert.equal(seasonTimeUp(halfway.season), false);
  const later = saved(20, 90, 25);
  assert.equal(later.season.playedMs, 20 * 60 * 1000);
  assert.equal(seasonClock(later.season).left, 5 * 60 * 1000);
  assert.equal(later.coins, 90);
  const long = saved(10, 100, 35);
  assert.equal(long.season.playedMs, 10 * 60 * 1000);
  assert.equal(seasonClock(long.season).left, 15 * 60 * 1000);
  assert.equal(long.coins, 100);
  const current = saved(2, 64, 20);
  assert.equal(current.coins, 64);
  assert.equal(current.season.playedMs, 2 * 60 * 1000);
  assert.equal(seasonClock(current.season).left, 15 * 60 * 1000);
  const mid = saved(8, 70, 20);
  assert.equal(mid.coins, 70);
  assert.equal(mid.season.playedMs, 8 * 60 * 1000);
  assert.equal(seasonClock(mid.season).left, 12 * 60 * 1000);
});

test("closing the page does not invent play time, and the total is saved", () => {
  let state = startSeason(newGame(), () => 0.2);
  state = addPlaytime(state, 10 * 60 * 1000).state;
  const store = memory();
  save(state, store);
  const loaded = load(store);
  assert.equal(loaded.season.playedMs, 10 * 60 * 1000);
  assert.equal(store.getItem(STORAGE_KEY).includes("600000"), true);
  const gap = addPlaytime(loaded, 0);
  assert.equal(gap.state.season.playedMs, 10 * 60 * 1000);
});

test("customers keep coming until the play timer is full", () => {
  let state = startSeason(newGame(), () => 0);
  state = tryServe({ ...state, season: { ...state.season, plate: { treat: "cupcake", topping: "strawberry" } } }, { fast: false }).state;
  let step = takeResolution(state);
  assert.equal(step.done, false);
  assert.equal(step.state.season.playedMs, 0);
  step = { ...step, state: { ...step.state, season: { ...step.state.season, playedMs: SEASON_PLAY_MS, resolved: "sold", order: tutorialOrder() } } };
  step = takeResolution(step.state);
  assert.equal(step.done, true);
});

test("finishing a season always unlocks something visible", () => {
  const state = startSeason(newGame(), () => 0);
  state.season.playedMs = SEASON_PLAY_MS;
  state.season.earned = 12;
  const closed = closeSeason(state);
  assert.equal(closed.state.level, 2);
  assert.equal(closed.state.season, null);
  assert.ok(closed.unlocks.some((item) => item.kind === "treat" && item.id === "donut"));
  for (let level = 2; level <= 30; level += 1) {
    const items = seasonUnlocks(newGame(), level);
    assert.ok(
      items.some((item) => ["treat", "topping", "bakery", "decor", "awning"].includes(item.kind)),
      `level ${level} should unlock a treat, a topping, or a decoration`,
    );
  }
  assert.ok(seasonUnlocks(newGame(), 4).some((item) => item.kind === "bakery" && item.id === "shelf"));
  assert.ok(seasonUnlocks(newGame(), 7).some((item) => item.text.includes("window")));
  assert.ok(seasonUnlocks(newGame(), 13).some((item) => item.kind === "decor"));
});

test("treats follow TREAT_UNLOCK_ORDER and later levels stay extra", () => {
  assert.deepEqual(TREAT_UNLOCK_ORDER, [
    ["cupcake", "cookie", "pancakes"],
    ["donut"],
    ["pie"],
    ["cake"],
    ["flan"],
  ]);
  assert.deepEqual(unlockedTreats(1).map((treat) => treat.id), ["cupcake", "cookie", "pancakes"]);
  assert.equal(getTreat("donut").unlockLevel, 2);
  assert.equal(getTreat("pie").unlockLevel, 3);
  assert.equal(getTreat("cake").unlockLevel, 4);
  assert.equal(getTreat("flan").unlockLevel, 5);
  TREAT_UNLOCK_ORDER.forEach((group, index) => {
    const level = index + 1;
    if (level === 1) return;
    const treats = seasonUnlocks(newGame(), level).filter((item) => item.kind === "treat").map((item) => item.id);
    assert.deepEqual(treats, group);
  });
  for (let level = TREAT_UNLOCK_ORDER.length + 1; level <= 20; level += 1) {
    const items = seasonUnlocks(newGame(), level);
    assert.equal(items.some((item) => item.kind === "treat"), false, `level ${level} should not add another treat`);
    assert.ok(
      items.some((item) => ["topping", "decor", "awning", "bakery"].includes(item.kind)),
      `level ${level} should unlock a topping or decoration`,
    );
  }
});

test("music stays off until she picks a song, and the lesson is short", () => {
  const game = newGame();
  assert.equal(game.music, "off");
  assert.equal(game.musicMuted, false);
  assert.equal(game.sfx, true);
  assert.equal(game.tutorialSeen, false);
  assert.deepEqual(MUSIC_TRACKS.map((track) => track.id), ["midnight-muffins", "cozy-cocoa", "sweet-flan-lullaby"]);
  assert.equal(MUSIC_TRACKS.some((track) => track.src), false);
  assert.ok(TUTORIAL_STEPS.length >= 3 && TUTORIAL_STEPS.length <= 6);
  assert.deepEqual(TUTORIAL_STEPS.map((step) => step.id), ["order", "treat", "topping", "sip", "serve", "clock"]);
});

test("vanilla is the plain topping name in labels and orders", () => {
  const order = { treat: "cupcake", topping: "plain", qty: 1, customer: "sunny", vip: false };
  const said = describeOrder(order);
  assert.equal(said.line, "One vanilla cupcake, please!");
  assert.equal(said.wanted, "a vanilla cupcake");
  assert.equal(getTopping("plain").name, "Vanilla");
});

test("each Selling Season adds 30 coins once, on top of what she already has", () => {
  assert.equal(SEASON_START_BONUS, 30);
  const fresh = newGame();
  assert.equal(fresh.coins, 18);
  const first = startSeason(fresh, () => 0);
  assert.equal(first.coins, 18 + SEASON_START_BONUS);
  assert.equal(first.season.bonusPaid, true);
  const store = memory();
  save(first, store);
  assert.equal(load(store).coins, 48);
  assert.equal(load(store).season.bonusPaid, true);
  const again = load(store);
  assert.equal(again.coins, 48);
  const closed = closeSeason({ ...again, coins: 70 });
  assert.equal(closed.state.coins, 70);
  const next = startSeason(closed.state, () => 0);
  assert.equal(next.coins, 100);
  const old = startSeason(newGame(), () => 0);
  old.coins = 22;
  delete old.season.bonusPaid;
  const oldStore = memory();
  save(old, oldStore);
  const reopened = load(oldStore);
  assert.equal(reopened.coins, 22);
  assert.equal(reopened.season.bonusPaid, true);
});

test("tutorial switch is saved and does not reset the bakery", () => {
  const game = newGame();
  assert.equal(game.tutorialOn, true);
  game.coins = 55;
  game.level = 3;
  game.tutorialOn = false;
  game.tutorialSeen = true;
  const store = memory();
  save(game, store);
  const loaded = load(store);
  assert.equal(loaded.tutorialOn, false);
  assert.equal(loaded.tutorialSeen, true);
  assert.equal(loaded.coins, 55);
  assert.equal(loaded.level, 3);
  store.setItem(STORAGE_KEY, JSON.stringify({ v: 1, coins: 40, level: 2 }));
  const migrated = load(store);
  assert.equal(migrated.tutorialOn, true);
  assert.equal(migrated.coins, 40);
  assert.equal(migrated.level, 2);
});

test("the home logo is saved and a bad value stays a cupcake", () => {
  const game = newGame();
  assert.deepEqual(game.logo, { kind: "treat", id: "cupcake" });
  game.coins = 61;
  game.logo = { kind: "drink", id: "flan" };
  const store = memory();
  save(game, store);
  assert.deepEqual(load(store).logo, { kind: "treat", id: "cupcake" });
  assert.equal(load(store).coins, 61);
  game.logo = { kind: "drink", id: "hot-chocolate" };
  save(game, store);
  const loaded = load(store);
  assert.deepEqual(loaded.logo, { kind: "drink", id: "hot-chocolate" });
  assert.equal(loaded.coins, 61);
  store.setItem(STORAGE_KEY, JSON.stringify({ v: 1, coins: 33, level: 4 }));
  const old = load(store);
  assert.deepEqual(old.logo, { kind: "treat", id: "cupcake" });
  assert.equal(old.coins, 33);
  assert.equal(old.level, 4);
});

test("baker name defaults to Madison and stays short", () => {
  assert.equal(cleanBakerName(""), "Madison");
  assert.equal(cleanBakerName("  sam  "), "sam");
  assert.equal(cleanBakerName("Supercalifragilistic"), "Supercalifragili");
  const game = newGame();
  game.bakerName = "Pip";
  const store = memory();
  save(game, store);
  assert.equal(load(store).bakerName, "Pip");
});

test("a shorter config still completes when saved time already passed it", () => {
  const state = startSeason(newGame(), () => 0);
  state.season.playedMs = 10 * 60 * 1000;
  const fiveMinutes = 5 * 60 * 1000;
  assert.equal(seasonTimeUp(state.season, fiveMinutes), true);
  const step = addPlaytime(state, 0, fiveMinutes);
  assert.equal(step.timeUp, true);
  assert.equal(step.justFinished, false);
});

test("drinks are optional, priced, and old saves keep their coins", () => {
  assert.equal(DRINK_ORDER_CHANCE, 0.3);
  assert.deepEqual(DRINKS.map((drink) => drink.unlockLevel), [1, 1, 1, 1, 1]);
  assert.equal(tutorialOrder().drink, "milk");
  const said = describeOrder({ treat: "cupcake", topping: "plain", qty: 1, customer: "sunny", drink: "milk" });
  assert.equal(said.line, "One vanilla cupcake and milk, please!");
  const fresh = { ...newGame(), tutorialDone: true };
  const seq = [0, 0, 0, 0, 0, 0.1, 0, 0];
  let n = 0;
  const withDrink = rollOrder(fresh, () => seq[n++] ?? 0);
  assert.equal(withDrink.drink, "coffee");
  n = 0;
  const quiet = [0, 0, 0, 0, 0, 0.95];
  const noDrink = rollOrder(fresh, () => quiet[n++] ?? 0);
  assert.equal(noDrink.drink, null);
  const learning = rollOrder(newGame(), () => 0);
  assert.equal(learning.drink, null);

  let state = startSeason(newGame(), () => 0);
  state = {
    ...state,
    season: {
      ...state.season,
      order: { ...state.season.order, drink: "milk" },
      plate: { treat: "cupcake", topping: "strawberry", drink: null },
    },
  };
  assert.equal(tryServe(state).result, "need-drink");
  state = { ...state, season: { ...state.season, plate: { treat: "cupcake", topping: "strawberry", drink: "coffee" } } };
  const wrong = tryServe(state);
  assert.equal(wrong.result, "mismatch");
  assert.equal(wrong.state.pantry.milk, state.pantry.milk);
  state = { ...state, season: { ...state.season, plate: { treat: "cupcake", topping: "strawberry", drink: "milk" } } };
  const sold = tryServe(state, { fast: false });
  assert.equal(sold.result, "match");
  assert.equal(sold.pay, 8 + 2 + 3);
  assert.equal(sold.state.pantry.milk, state.pantry.milk - 1);
  assert.equal(sold.state.coins, state.coins + sold.pay);

  const old = {
    v: 1,
    coins: 77,
    level: 3,
    bakerName: "Pip",
    music: "cozy-cocoa",
    musicVolume: "soft",
    season: {
      playedMs: 120000,
      earned: 15,
      bonusPaid: true,
      order: { treat: "cookie", topping: "plain", qty: 1, customer: "sunny", vip: false },
      plate: { treat: "cookie", topping: "plain" },
    },
  };
  const store = memory();
  store.setItem(STORAGE_KEY, JSON.stringify(old));
  const loaded = load(store);
  assert.equal(loaded.coins, 77);
  assert.equal(loaded.level, 3);
  assert.equal(loaded.bakerName, "Pip");
  assert.equal(loaded.music, "cozy-cocoa");
  assert.equal(loaded.musicVolume, "soft");
  assert.equal(loaded.season.playedMs, 120000);
  assert.equal(loaded.season.earned, 15);
  assert.equal(loaded.season.bonusPaid, true);
  assert.equal(loaded.season.order.treat, "cookie");
  assert.equal(loaded.season.order.drink, null);
  assert.equal(loaded.season.plate.drink, null);
  assert.equal(loaded.season.order.float, null);
  assert.equal(loaded.pantry.milk, newGame().pantry.milk);
});

test("marshmallow is a starting topping and an optional cocoa add-on", () => {
  const marshmallow = getTopping("marshmallow");
  assert.equal(marshmallow.unlockLevel, 1);
  assert.equal(marshmallow.priceAdd, 2);
  assert.ok(getTreat("cupcake").toppings.includes("marshmallow"));
  assert.ok(getTreat("cookie").toppings.includes("marshmallow"));
  assert.equal(getTreat("pie").toppings.includes("marshmallow"), false);
  const said = describeOrder({
    treat: "cupcake", topping: "plain", qty: 1, customer: "sunny", drink: "hot-chocolate", float: "marshmallow",
  });
  assert.equal(said.line, "One vanilla cupcake and a hot chocolate with marshmallows, please!");
  const plainCocoa = describeOrder({
    treat: "cupcake", topping: "plain", qty: 1, customer: "sunny", drink: "hot-chocolate",
  });
  assert.equal(plainCocoa.line, "One vanilla cupcake and a hot chocolate, please!");

  const fresh = { ...newGame(), tutorialDone: true };
  const seq = [0, 0, 0, 0, 0, 0.1, 0, 0.3, 0];
  let n = 0;
  const cocoa = rollOrder(fresh, () => seq[n++] ?? 0);
  assert.equal(cocoa.drink, "hot-chocolate");
  assert.equal(cocoa.float, "marshmallow");
  n = 0;
  const skip = [0, 0, 0, 0, 0, 0.1, 0, 0.3, 0.9];
  const noPuff = rollOrder(fresh, () => skip[n++] ?? 0);
  assert.equal(noPuff.drink, "hot-chocolate");
  assert.equal(noPuff.float, null);

  let state = startSeason(newGame(), () => 0);
  state = {
    ...state,
    season: {
      ...state.season,
      order: { treat: "cupcake", topping: "strawberry", qty: 1, customer: "sunny", vip: false, drink: "hot-chocolate", float: "marshmallow" },
      plate: { treat: "cupcake", topping: "strawberry", drink: "hot-chocolate", float: null },
    },
  };
  assert.equal(tryServe(state, { fast: false }).result, "need-float");
  state = { ...state, season: { ...state.season, plate: { ...state.season.plate, float: "marshmallow" } } };
  const sold = tryServe(state, { fast: false });
  assert.equal(sold.result, "match");
  assert.equal(sold.pay, 8 + 2 + 5 + 2);
  assert.equal(sold.state.pantry.sugar, state.pantry.sugar - 2);
  assert.equal(sold.state.coins, state.coins + sold.pay);
});

test("drinks are made one step at a time, and a wrong tap only hints", () => {
  const milk = drinkSteps("milk");
  assert.deepEqual(milk.map((step) => step.id), ["glass", "pour-milk"]);
  assert.deepEqual(drinkSteps("coffee").map((step) => step.id), ["cup", "pour-coffee"]);
  assert.deepEqual(drinkSteps("chocolate-milk").map((step) => step.id), ["glass", "milk", "chocolate", "stir"]);
  assert.deepEqual(drinkSteps("hot-chocolate").map((step) => step.id), ["mug", "cocoa", "hot-milk", "stir"]);
  assert.equal(drinkSteps("hot-chocolate", "marshmallow").at(-1).id, "marshmallow");
  let state = startSeason(newGame(), () => 0);
  state = {
    ...state,
    season: {
      ...state.season,
      plate: { treat: "cupcake", topping: "strawberry", drink: null, float: null, sips: [] },
    },
  };
  const before = state.coins;
  const wrong = applySip(state, "pour-milk");
  assert.equal(wrong.result, "hint");
  assert.equal(wrong.hint, "Tap the glass!");
  assert.equal(wrong.state.coins, before);
  assert.equal(wrong.state.season.plate.drink, null);
  state = applySip(state, "glass").state;
  const made = applySip(state, "pour-milk");
  assert.equal(made.result, "made");
  assert.equal(made.state.season.plate.drink, "milk");
  const sold = tryServe(made.state, { fast: false });
  assert.equal(sold.result, "match");
  assert.equal(sold.state.pantry.milk, state.pantry.milk - 1);
  const old = {
    v: 1,
    coins: 64,
    level: 2,
    season: {
      playedMs: 1000,
      earned: 4,
      bonusPaid: true,
      limitMs: 20 * 60 * 1000,
      order: { treat: "cupcake", topping: "strawberry", qty: 1, customer: "sunny", vip: false, drink: "coffee" },
      plate: { treat: "cupcake", topping: "strawberry", drink: "coffee" },
    },
  };
  const store = memory();
  store.setItem(STORAGE_KEY, JSON.stringify(old));
  const loaded = load(store);
  assert.equal(loaded.coins, 64);
  assert.deepEqual(loaded.season.plate.sips, ["cup", "pour-coffee"]);
  assert.equal(loaded.season.plate.drink, "coffee");
});

test("mail orders are calm, pay like a serve, and migrate without wiping the bakery", () => {
  const zero = () => 0;
  const fresh = newGame();
  const sample = rollMailJob(fresh, zero);
  assert.equal(sample.customer, "sunny");
  assert.equal(sample.items.length, 1);
  assert.deepEqual(sample.items[0], { treat: "cupcake", topping: "plain", drink: null, float: null });
  assert.equal(sample.ribbon, null);
  assert.equal(sample.sticker, "bakery");
  assert.equal(sample.packed, 0);
  assert.equal(sample.closed, false);

  const open = new Set(unlockedTreats(1).map((treat) => treat.id));
  for (const job of normalizeMail(null, fresh, zero)) {
    assert.ok(job.items.length >= 1 && job.items.length <= 3);
    if (job.kind === "custom") continue;
    for (const item of job.items) {
      assert.ok(item.treat || item.drink);
      if (item.treat) assert.ok(open.has(item.treat));
    }
  }

  let state = startSeason(fresh, zero);
  state = { ...state, season: { ...state.season, playedMs: 5000, earned: 9 } };
  const purse = state.coins;
  state = {
    ...state,
    mail: normalizeMail([{
      id: "keep-me",
      customer: "mayor",
      ribbon: "gold",
      sticker: "star",
      packed: 0,
      items: [
        { treat: "cake", topping: "strawberry" },
        { treat: "cupcake", topping: "strawberry", drink: "milk" },
      ],
      plate: { sips: ["pour-milk"] },
    }], state, zero),
  };
  assert.equal(state.mail.length, 3);
  assert.equal(state.mail[0].id, "keep-me");
  assert.equal(state.mail[0].customer, "sunny");
  assert.equal(state.mail[0].ribbon, "gold");
  assert.equal(state.mail[0].sticker, "star");
  assert.equal(state.mail[0].items.length, 1);
  assert.equal(state.mail[0].items[0].treat, "cupcake");
  assert.equal(state.mail[0].items[0].drink, "milk");
  assert.deepEqual(state.mail[0].plate.sips, []);
  const kept = [state.mail[1].id, state.mail[2].id];

  const item = state.mail[0].items[0];
  const wrong = applyMailSip(state, 0, "pour-milk");
  assert.equal(wrong.result, "hint");
  assert.equal(wrong.state.pantry.milk, state.pantry.milk);
  assert.equal(wrong.state.coins, purse);
  state = applyMailSip(state, 0, "glass").state;
  state = setMailPlate(state, 0, {
    treat: "cupcake",
    topping: "strawberry",
    drink: null,
    float: null,
    sips: state.mail[0].plate.sips,
  });
  assert.equal(mailItemReady(state.mail[0].plate, item), false);
  const early = packMailItem(state, 0);
  assert.equal(early.ok, false);
  assert.equal(early.state.pantry.flour, state.pantry.flour);
  state = applyMailSip(state, 0, "pour-milk").state;
  assert.equal(state.mail[0].plate.drink, "milk");
  assert.equal(mailItemReady(state.mail[0].plate, item), true);
  assert.equal(mailPay(state, item), 8 + 2 + 3);

  const packed = packMailItem(state, 0);
  assert.equal(packed.ok, true);
  assert.equal(packed.state.mail[0].packed, 1);
  assert.equal(packed.state.coins, purse);
  assert.equal(packed.state.pantry.flour, state.pantry.flour - 1);
  assert.equal(packed.state.pantry.fruit, state.pantry.fruit - 1);
  assert.equal(packed.state.pantry.milk, state.pantry.milk - 1);
  assert.equal(packed.state.season.playedMs, 5000);
  state = closeMailBox(packed.state, 0);
  assert.equal(state.mail[0].closed, true);
  const bare = { ...state, mail: state.mail.map((job, index) => index === 0 ? { ...job, ribbon: null } : job) };
  assert.equal(shipMail(bare, 0, zero).ok, false);
  state = chooseMailRibbon(state, 0, "pink");
  const shipped = shipMail(state, 0, zero);
  assert.equal(shipped.ok, true);
  assert.equal(shipped.pay, 13);
  assert.equal(shipped.state.coins, purse + 13);
  assert.equal(shipped.state.season.playedMs, 5000);
  assert.equal(shipped.state.season.earned, 9);
  assert.notEqual(shipped.state.mail[0].id, "keep-me");
  assert.deepEqual([shipped.state.mail[1].id, shipped.state.mail[2].id], kept);
  assert.equal(shipped.state.tutorialDone, fresh.tutorialDone);

  const store = memory();
  store.setItem(STORAGE_KEY, JSON.stringify({
    v: 1,
    coins: 77,
    level: 2,
    tutorialDone: true,
    bakerName: "Ada",
    logo: { kind: "treat", id: "donut" },
    season: {
      playedMs: 12000,
      earned: 6,
      bonusPaid: true,
      limitMs: SEASON_PLAY_MS,
      sold: 1,
      missed: 0,
      order: { treat: "cookie", topping: "plain", qty: 1, customer: "pip", vip: false },
      plate: { treat: "cookie", topping: "plain" },
    },
  }));
  const loaded = load(store);
  assert.equal(loaded.coins, 77);
  assert.equal(loaded.level, 2);
  assert.equal(loaded.tutorialDone, true);
  assert.equal(loaded.bakerName, "Ada");
  assert.deepEqual(loaded.logo, { kind: "treat", id: "donut" });
  assert.equal(loaded.season.playedMs, 12000);
  assert.equal(loaded.season.earned, 6);
  assert.equal(loaded.season.order.treat, "cookie");
  assert.equal(loaded.mail.length, 3);
  const allowed = new Set(unlockedTreats(2).map((treat) => treat.id));
  for (const job of loaded.mail) {
    assert.ok(job.items.length >= 1 && job.items.length <= 3);
    if (job.kind === "custom") {
      assert.equal(job.wish.sticker, true);
      assert.ok(job.event);
    } else {
      assert.equal(job.ribbon, null);
      assert.equal(job.sticker, "bakery");
      for (const bit of job.items) {
        assert.ok(bit.treat || bit.drink);
        if (bit.treat) assert.ok(allowed.has(bit.treat));
      }
    }
  }
});

test("matcha, pancakes, ribbons, and the bakery sticker stay with her save", () => {
  assert.equal(bakeryStickerText("Madison"), "Madison's Bakery");
  assert.equal(bakeryStickerText("Chris"), "Chris' Bakery");
  assert.equal(bakeryStickerText("JAMES"), "JAMES' Bakery");
  assert.equal(getTreat("pancakes").unlockLevel, 1);
  assert.deepEqual(getTreat("pancakes").toppings, ["syrup", "butter", "berries", "marshmallow"]);
  assert.equal(getTreat("pancakes").price, 9);
  assert.deepEqual(drinkSteps("matcha").map((step) => step.id), ["matcha-cup", "matcha-powder", "hot-water", "whisk", "matcha-milk"]);
  assert.deepEqual(drinkSteps("matcha", "milk").map((step) => step.id), ["matcha-cup", "matcha-powder", "hot-water", "whisk", "matcha-milk"]);

  let state = startSeason({ ...newGame(), tutorialDone: true }, () => 0);
  state = {
    ...state,
    season: {
      ...state.season,
      order: { treat: "pancakes", topping: "syrup", qty: 1, customer: "sunny", vip: false, drink: "matcha", float: null },
      plate: { treat: "pancakes", topping: "syrup", drink: null, float: null, sips: [] },
    },
  };
  for (const id of ["matcha-cup", "matcha-powder", "hot-water", "whisk"]) state = applySip(state, id).state;
  assert.equal(state.season.plate.drink, "matcha");
  assert.equal(state.season.plate.float, null);
  const plain = tryServe(state, { fast: false });
  assert.equal(plain.result, "match");
  assert.equal(plain.pay, 9 + 2 + 5);

  state = {
    ...plain.state,
    season: {
      ...plain.state.season,
      resolved: null,
      order: { treat: "pancakes", topping: "berries", qty: 1, customer: "sunny", vip: false, drink: "matcha", float: "milk" },
      plate: { treat: "pancakes", topping: "berries", drink: "matcha", float: null, sips: ["matcha-cup", "matcha-powder", "hot-water", "whisk"] },
    },
  };
  assert.equal(tryServe(state, { fast: false }).result, "need-float");
  state = applySip(state, "matcha-milk").state;
  const milky = tryServe(state, { fast: false });
  assert.equal(milky.result, "match");
  assert.equal(milky.pay, 9 + 2 + 5 + 2);
  assert.equal(milky.state.pantry.milk, state.pantry.milk - 2);
  assert.equal(milky.state.pantry.matcha, state.pantry.matcha - 1);

  const old = { v: 1, coins: 80, level: 3, pantry: { flour: 2 }, bakerName: "Chris" };
  const store = memory();
  store.setItem(STORAGE_KEY, JSON.stringify(old));
  const loaded = load(store);
  assert.equal(loaded.coins, 80);
  assert.equal(loaded.level, 3);
  assert.equal(loaded.pantry.flour, 2);
  assert.equal(loaded.pantry.matcha, 4);
  assert.equal(loaded.bakerName, "Chris");
  assert.equal(loaded.mail.length, 3);
  assert.ok(loaded.mail.every((job) => job.kind === "custom" || job.sticker === "bakery"));
});

test("what's new shows once per version and keeps the bakery", () => {
  assert.equal(GAME_VERSION, "8");
  assert.equal(UPDATES[0].version, GAME_VERSION);
  assert.deepEqual(UPDATES[0].lines, [
    "New Kitchen! Make treats and drinks, put them on your counter, then sell them.",
  ]);
  assert.equal(UPDATES[1].version, "7");
  assert.equal(UPDATES[2].version, "6");
  assert.equal(newGame().seenVersion, "");
  assert.equal(newGame().guideOn, true);
  assert.equal(newGame().howToSeen, false);
  const store = memory();
  store.setItem(STORAGE_KEY, JSON.stringify({
    v: 1,
    coins: 77,
    level: 4,
    bakerName: "Ada",
    tutorialDone: true,
    season: {
      playedMs: 4000,
      earned: 6,
      bonusPaid: true,
      limitMs: SEASON_PLAY_MS,
      order: { treat: "cookie", topping: "plain", qty: 1, customer: "pip", vip: false },
      plate: { treat: null, topping: null },
    },
  }));
  const loaded = load(store);
  assert.equal(loaded.coins, 77);
  assert.equal(loaded.level, 4);
  assert.equal(loaded.bakerName, "Ada");
  assert.equal(loaded.tutorialDone, true);
  assert.equal(loaded.seenVersion, "");
  assert.equal(loaded.guideOn, true);
  assert.equal(loaded.howToSeen, false);
  assert.equal(loaded.season.playedMs, 4000);
  assert.equal(loaded.season.earned, 6);
  loaded.seenVersion = GAME_VERSION;
  save(loaded, store);
  const again = load(store);
  assert.equal(again.seenVersion, GAME_VERSION);
  assert.equal(again.coins, 77);
  assert.equal(again.level, 4);
  store.setItem(STORAGE_KEY, JSON.stringify({ v: 1, coins: 12, seenVersion: 5 }));
  assert.equal(load(store).seenVersion, "");
  assert.equal(load(store).coins, 12);
});

test("custom party cakes pay more for a full match and stay kind", () => {
  const fresh = newGame();
  const seq = [0.9, 0, 0, 0, 0, 0];
  let n = 0;
  const rolled = rollMailJob(fresh, () => seq[n++] ?? 0);
  assert.equal(rolled.kind, "custom");
  assert.equal(rolled.event, "birthday");
  assert.equal(rolled.wish.frosting, "plain");
  assert.equal(rolled.wish.sticker, true);
  assert.ok(["sprinkles", "marshmallow", "berries", "chocolate"].includes(rolled.wish.topping));
  assert.ok(["pink", "red", "blue", "purple", "gold"].includes(rolled.wish.ribbon));

  const wish = { frosting: "strawberry", topping: "sprinkles", ribbon: "gold", sticker: true };
  const job = {
    kind: "custom",
    id: "party-test",
    customer: "sunny",
    event: "birthday",
    wish,
    made: { frosting: "strawberry", topping: "sprinkles", ribbon: "gold", sticker: true },
    items: [{ treat: "cake", topping: "strawberry", drink: null, float: null }],
    packed: 1,
    closed: true,
    ribbon: "gold",
    sticker: "bakery",
    plate: { treat: null, topping: null, drink: null, float: null, sips: [] },
  };
  const full = scoreCustom(job);
  assert.equal(full.full, true);
  assert.equal(full.matched, 4);
  const partialJob = { ...job, made: { frosting: "chocolate", topping: "sprinkles", ribbon: null, sticker: false } };
  const partial = scoreCustom(partialJob);
  assert.equal(partial.full, false);
  assert.equal(partial.matched, 1);
  const none = scoreCustom({ ...job, made: { frosting: "chocolate", topping: "marshmallow", ribbon: "blue", sticker: false } });
  assert.equal(none.matched, 0);
  const purse = fresh;
  assert.ok(customPay(purse, none) > 0);
  assert.ok(customPay(purse, partial) > customPay(purse, none));
  assert.ok(customPay(purse, full) > customPay(purse, partial));
  for (const score of [none, partial, full]) {
    const said = customNote(score);
    assert.match(said, /glad|love|hoped/);
    assert.doesNotMatch(said, /wrong|bad|miss|fail|nope|terrible/i);
  }

  let state = { ...fresh, coins: 40, season: { playedMs: 2500, earned: 4, limitMs: SEASON_PLAY_MS, bonusPaid: true, order: { treat: "cupcake", topping: "plain", qty: 1, customer: "sunny", vip: false }, plate: { treat: null, topping: null } }, mail: [job, rollMailJob(fresh, () => 0), rollMailJob(fresh, () => 0)] };
  state = setCustomDecor({ ...state, mail: [{ ...job, packed: 0, closed: false, made: { frosting: null, topping: null, ribbon: null, sticker: false } }, state.mail[1], state.mail[2]] }, 0, { frosting: "strawberry" });
  state = setCustomDecor(state, 0, { topping: "sprinkles" });
  state = setCustomDecor(state, 0, { ribbon: "gold" });
  state = setCustomDecor(state, 0, { sticker: "toggle" });
  assert.equal(scoreCustom(state.mail[0]).full, true);
  const packed = packCustom(state, 0);
  assert.equal(packed.ok, true);
  assert.equal(packed.state.pantry.flour, state.pantry.flour - 2);
  assert.equal(packed.state.pantry.fruit, state.pantry.fruit - 1);
  assert.equal(packed.state.pantry.sprinkles, state.pantry.sprinkles - 1);
  state = closeMailBox(packed.state, 0);
  const shipped = shipMail(state, 0, () => 0);
  assert.equal(shipped.ok, true);
  assert.equal(shipped.full, true);
  assert.equal(shipped.pay, customPay(state, full));
  assert.equal(shipped.state.coins, 40 + shipped.pay);
  assert.equal(shipped.state.season.playedMs, 2500);
  assert.equal(shipped.state.season.earned, 4);
  assert.notEqual(shipped.state.mail[0].id, "party-test");
  assert.match(shipped.note, /hoped/);

  const kind = shipMail({ ...state, mail: [{ ...partialJob, packed: 1, closed: true }, state.mail[1], state.mail[2]] }, 0, () => 0);
  assert.equal(kind.ok, true);
  assert.equal(kind.full, false);
  assert.ok(kind.pay > 0);
  assert.match(kind.note, /glad/);

  const store = memory();
  store.setItem(STORAGE_KEY, JSON.stringify({ v: 1, coins: 55, level: 2, mail: [job] }));
  const loaded = load(store);
  assert.equal(loaded.coins, 55);
  assert.equal(loaded.level, 2);
  assert.equal(loaded.mail.length, 3);
  assert.equal(loaded.mail[0].kind, "custom");
  assert.equal(loaded.mail[0].wish.frosting, "strawberry");
  assert.equal(loaded.mail[0].made.ribbon, "gold");
});

test("wedding cakes are fancier and sleepover cakes stay cozy", () => {
  assert.deepEqual(PARTY_EVENTS.map((event) => event.id), ["birthday", "graduation", "holiday", "wedding", "sleepover"]);
  const weddingEvent = PARTY_EVENTS.find((event) => event.id === "wedding");
  const sleepEvent = PARTY_EVENTS.find((event) => event.id === "sleepover");
  assert.equal(weddingEvent.emoji, "💒");
  assert.equal(sleepEvent.emoji, "🛌");
  assert.ok(weddingEvent.bonus > 8);
  assert.ok(weddingEvent.frosting.includes("plain"));
  assert.ok(sleepEvent.toppings.includes("marshmallow"));
  assert.ok(sleepEvent.toppings.includes("sprinkles"));
  assert.ok(sleepEvent.frosting.every((id) => ["plain", "strawberry", "lemon", "blueberry"].includes(id)));

  const values = [0.61, 0, 0, 0, 0, 0, 0];
  let n = 0;
  const wedding = rollCustomJob(newGame(), () => values[n++] ?? 0);
  assert.equal(wedding.event, "wedding");
  assert.equal(wedding.wish.frosting, "plain");
  assert.equal(wedding.wish.topping, "sprinkles");
  assert.equal(wedding.wish.extra, "berries");
  assert.equal(wedding.wish.ribbon, "gold");
  assert.equal(wedding.wish.ribbon2, "pink");
  assert.notEqual(wedding.wish.ribbon, wedding.wish.ribbon2);

  n = 0;
  const sleep = rollCustomJob(newGame(), () => [0.85, 0, 0, 0, 0][n++] ?? 0);
  assert.equal(sleep.event, "sleepover");
  assert.equal(sleep.wish.frosting, "plain");
  assert.equal(sleep.wish.topping, "marshmallow");
  assert.equal(sleep.wish.extra, null);
  assert.equal(sleep.wish.ribbon2, null);

  const made = {
    frosting: wedding.wish.frosting,
    topping: wedding.wish.topping,
    extra: wedding.wish.extra,
    ribbon: wedding.wish.ribbon,
    ribbon2: wedding.wish.ribbon2,
    sticker: true,
  };
  const full = scoreCustom({ ...wedding, made });
  assert.equal(full.full, true);
  assert.equal(full.matched, 6);
  assert.equal(full.bonus, 16);
  const birthday = scoreCustom({
    event: "birthday",
    wish: { frosting: "strawberry", topping: "sprinkles", ribbon: "gold", sticker: true },
    made: { frosting: "strawberry", topping: "sprinkles", ribbon: "gold", sticker: true },
  });
  assert.equal(birthday.matched, 4);
  assert.ok(customPay(newGame(), full) > customPay(newGame(), birthday));
  const partial = scoreCustom({ ...wedding, made: { ...made, extra: "sprinkles", ribbon2: null, sticker: false } });
  assert.equal(partial.full, false);
  assert.ok(customPay(newGame(), partial) > 0);
  assert.ok(customPay(newGame(), partial) < customPay(newGame(), full));
  for (const event of PARTY_EVENTS) {
    for (const score of [
      { matched: 0, total: 4, full: false },
      { matched: 2, total: 4, full: false },
      { matched: event.fancy ? 6 : 4, total: event.fancy ? 6 : 4, full: true },
    ]) {
      const said = customNote(score, event.id);
      assert.ok(said.length > 8, said);
      assert.doesNotMatch(said, /wrong|bad|miss|fail|nope|terrible/i);
    }
  }
  assert.match(customNote({ matched: 6, full: true }, "wedding"), /wedding|fancy|beautiful/i);
  assert.match(customNote({ matched: 0, full: false }, "sleepover"), /sleepover|glad/i);
  assert.match(customNote({ matched: 4, full: true }, "birthday"), /hoped/);
});

test("more than half of new orders are custom cakes, and one stays available", () => {
  assert.ok(CUSTOM_ORDER_CHANCE >= 0.5);
  let custom = 0;
  const rolls = 300;
  for (let i = 0; i < rolls; i += 1) {
    const job = rollMailJob(newGame(), () => (i + 0.5) / rolls);
    if (job.kind === "custom") custom += 1;
  }
  assert.ok(custom / rolls >= 0.5);
  assert.ok(custom / rolls < 0.9);

  const fresh = newGame();
  const open = normalizeMail(null, fresh, () => 0);
  assert.equal(open.length, 3);
  assert.equal(open.filter((job) => job.kind === "custom").length, 1);

  const started = {
    id: "keep-progress",
    customer: "sunny",
    items: [{ treat: "cupcake", topping: "strawberry", drink: null, float: null }],
    packed: 1,
    closed: false,
    ribbon: null,
    sticker: "bakery",
    plate: { treat: "cupcake", topping: "strawberry", drink: null, float: null, sips: [] },
  };
  const saved = normalizeMail([started, started, started], fresh, () => 0);
  assert.equal(saved.filter((job) => job.id === "keep-progress").length, 3);
  assert.equal(saved.filter((job) => job.kind === "custom").length, 0);

  const party = {
    kind: "custom",
    id: "only-party",
    customer: "sunny",
    event: "birthday",
    wish: { frosting: "strawberry", topping: "sprinkles", ribbon: "gold", sticker: true },
    made: { frosting: "strawberry", topping: "sprinkles", ribbon: "gold", sticker: true },
    items: [{ treat: "cake", topping: "strawberry", drink: null, float: null }],
    packed: 1,
    closed: true,
    ribbon: "gold",
    sticker: "bakery",
    plate: { treat: null, topping: null, drink: null, float: null, sips: [] },
  };
  const plain = rollMailJob(fresh, () => 0);
  const shipped = shipMail({ ...fresh, coins: 20, mail: [party, plain, plain] }, 0, () => 0);
  assert.equal(shipped.ok, true);
  assert.equal(shipped.state.mail[0].kind, "custom");
  assert.notEqual(shipped.state.mail[0].id, "only-party");
  assert.equal(shipped.state.mail[1].id, plain.id);
  assert.equal(shipped.state.coins, 20 + shipped.pay);
});

test("kitchen stock spends ingredients once and old saves still load", () => {
  assert.equal(KITCHEN_MARKER, "pastries-kitchen-counter-v8");
  const fresh = newGame();
  assert.deepEqual(fresh.stock, {});
  const baked = putOnCounter(fresh, { treat: "cupcake", topping: "strawberry" });
  assert.equal(baked.ok, true);
  assert.equal(baked.state.stock[treatStockKey("cupcake", "strawberry")], 1);
  assert.equal(baked.state.pantry.flour, fresh.pantry.flour - 1);
  assert.equal(baked.state.pantry.fruit, fresh.pantry.fruit - 1);
  assert.equal(baked.state.coins, fresh.coins);
  const again = putOnCounter(baked.state, { treat: "cupcake", topping: "strawberry" });
  assert.equal(again.state.stock[treatStockKey("cupcake", "strawberry")], 2);

  const short = putOnCounter({ ...fresh, pantry: { ...fresh.pantry, flour: 0 } }, { treat: "cupcake", topping: "plain" });
  assert.equal(short.ok, false);
  assert.equal(short.reason, "short");
  assert.deepEqual(short.state.stock, {});
  assert.equal(short.state.pantry.flour, 0);
  const locked = putOnCounter(fresh, { treat: "cake", topping: "plain" });
  assert.equal(locked.ok, false);
  assert.equal(locked.reason, "locked");

  let drink = { drink: "milk", float: null, sips: [] };
  const wrong = kitchenSip(drink, "pour-milk");
  assert.equal(wrong.result, "hint");
  drink = kitchenSip(drink, "glass").draft;
  drink = kitchenSip(drink, "pour-milk").draft;
  const poured = putOnCounter(again.state, drink);
  assert.equal(poured.ok, true);
  assert.equal(poured.state.stock[drinkStockKey("milk")], 1);
  assert.equal(poured.state.pantry.milk, again.state.pantry.milk - 1);
  assert.equal(poured.state.pantry.flour, again.state.pantry.flour);

  let cocoa = { drink: "hot-chocolate", float: null, sips: [] };
  for (const step of ["mug", "cocoa", "hot-milk", "stir", "marshmallow"]) cocoa = kitchenSip(cocoa, step).draft;
  const fancy = putOnCounter(poured.state, cocoa);
  assert.equal(fancy.ok, true);
  assert.equal(fancy.state.stock[drinkStockKey("hot-chocolate", "marshmallow")], 1);

  let selling = { ...fancy.state, tutorialDone: true };
  selling = startSeason(selling, () => 0.9);
  const beforeCoins = selling.coins;
  selling = withOrder(selling, {
    treat: "cupcake", topping: "strawberry", qty: 1, customer: "sunny", vip: false, drink: "milk", float: null,
  });
  const treatKey = treatStockKey("cupcake", "strawberry");
  const drinkKey = drinkStockKey("milk");
  const placedTreat = placeFromCounter(selling, treatKey);
  assert.equal(placedTreat.ok, true);
  assert.equal(placedTreat.state.stock[treatKey], 1);
  assert.equal(placedTreat.state.season.plate.fromStockTreat, true);
  const placedDrink = placeFromCounter(placedTreat.state, drinkKey);
  assert.equal(placedDrink.ok, true);
  assert.equal(placedDrink.state.stock[drinkKey], undefined);
  const pantryBeforeServe = { ...placedDrink.state.pantry };
  const served = tryServe(placedDrink.state, { fast: false });
  assert.equal(served.result, "match");
  assert.deepEqual(served.state.pantry, pantryBeforeServe);
  assert.ok(served.state.coins > beforeCoins);

  let handmade = withOrder(served.state, {
    treat: "cookie", topping: "chocolate", qty: 1, customer: "pip", vip: false, drink: null, float: null,
  });
  const flour = handmade.pantry.flour;
  handmade = setPlate(handmade, { treat: "cookie", topping: "chocolate" });
  const made = tryServe(handmade, { fast: false });
  assert.equal(made.result, "match");
  assert.equal(made.state.pantry.flour, flour - 1);
  assert.equal(made.state.pantry.chocolate, handmade.pantry.chocolate - 2);

  let mixed = putOnCounter(made.state, { treat: "cookie", topping: "plain" });
  mixed = withOrder(mixed.state, {
    treat: "cookie", topping: "plain", qty: 1, customer: "sunny", vip: false, drink: "milk", float: null,
  });
  let milk = { drink: "milk", float: null, sips: [] };
  milk = kitchenSip(milk, "glass").draft;
  milk = kitchenSip(milk, "pour-milk").draft;
  const milkPantry = mixed.pantry.milk;
  const onlyTreat = placeFromCounter(mixed, treatStockKey("cookie", "plain"));
  onlyTreat.state = setPlate(onlyTreat.state, {
    ...onlyTreat.state.season.plate,
    drink: "milk",
    float: null,
    sips: milk.sips,
    fromStockTreat: true,
    fromStockDrink: false,
  });
  const mixedServe = tryServe(onlyTreat.state, { fast: false });
  assert.equal(mixedServe.result, "match");
  assert.equal(mixedServe.state.pantry.flour, onlyTreat.state.pantry.flour);
  assert.equal(mixedServe.state.pantry.milk, milkPantry - 1);

  let batch = putOnCounter(mixedServe.state, { treat: "cupcake", topping: "plain" });
  batch = withOrder(batch.state, {
    treat: "cupcake", topping: "plain", qty: 2, customer: "sunny", vip: false, drink: null, float: null,
  });
  const one = placeFromCounter(batch, treatStockKey("cupcake", "plain"));
  assert.equal(one.ok, false);
  assert.equal(one.reason, "short");
  assert.equal(one.state.stock[treatStockKey("cupcake", "plain")], 1);
  const second = putOnCounter(batch, { treat: "cupcake", topping: "plain" });
  const both = placeFromCounter(second.state, treatStockKey("cupcake", "plain"));
  assert.equal(both.ok, true);
  assert.equal(both.state.stock[treatStockKey("cupcake", "plain")], undefined);
  const batchFlour = both.state.pantry.flour;
  const batchServe = tryServe(both.state, { fast: false });
  assert.equal(batchServe.result, "match");
  assert.equal(batchServe.state.pantry.flour, batchFlour);

  let held = putOnCounter(batchServe.state, { treat: "cupcake", topping: "plain" });
  assert.equal(held.ok, true);
  held = withOrder(held.state, {
    treat: "cupcake", topping: "plain", qty: 1, customer: "sunny", vip: false, drink: null, float: null,
  });
  held = placeFromCounter(held, treatStockKey("cupcake", "plain")).state;
  assert.equal(canFillOrder(held), true);
  const changed = releaseCounterTreat(held);
  assert.equal(changed.stock[treatStockKey("cupcake", "plain")], 1);
  assert.equal(changed.season.plate.fromStockTreat, false);
  held = placeFromCounter(changed, treatStockKey("cupcake", "plain")).state;
  const left = markLeave(held);
  assert.equal(left.stock[treatStockKey("cupcake", "plain")], 1);
  assert.equal(left.season.plate.fromStockTreat, false);

  held = placeFromCounter(withOrder(left, {
    treat: "cupcake", topping: "plain", qty: 1, customer: "sunny", vip: false, drink: null, float: null,
  }), treatStockKey("cupcake", "plain")).state;
  held = setPlate(held, { treat: "cookie", topping: "chocolate", fromStockTreat: true });
  const missed = tryServe(held, { fast: false });
  assert.equal(missed.result, "mismatch");
  assert.equal(missed.state.stock[treatStockKey("cupcake", "plain")], 1);

  const returned = returnPlateStock(placeFromCounter(missed.state, treatStockKey("cupcake", "plain")).state);
  assert.equal(returned.stock[treatStockKey("cupcake", "plain")], 1);

  const store = memory();
  store.setItem(STORAGE_KEY, JSON.stringify({ v: 1, coins: 41, level: 2, pantry: { flour: 3 } }));
  const loaded = load(store);
  assert.equal(loaded.coins, 41);
  assert.equal(loaded.level, 2);
  assert.equal(loaded.pantry.flour, 3);
  assert.deepEqual(loaded.stock, {});
  save({
    ...loaded,
    stock: { "treat:cookie:chocolate": 2, nope: 9, "treat:cupcake:nope": 4, "drink:milk": 1 },
  }, store);
  const kept = load(store);
  assert.equal(kept.stock["treat:cookie:chocolate"], 2);
  assert.equal(kept.stock["drink:milk"], 1);
  assert.equal(kept.stock.nope, undefined);
  assert.equal(kept.coins, 41);
});
