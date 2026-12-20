/**
 * Pastries and more!
 * Screens: home, play, shop, recipes, help, results.
 * The Selling Season clock lives in rules.js and reads SEASON_PLAY_MS.
 */
import { BOX_DECOR, GAME_VERSION, INGREDIENTS, KITCHEN_MARKER, LOGOS, MUSIC_TRACKS, MUSIC_VOLUMES, PARTY_EVENTS, PARTY_FROSTING, PARTY_TOPPINGS, RIBBONS, SEASON_PLAY_MS, SEASON_START_BONUS, TREATS, DRINKS, TUTORIAL_STEPS, bakeryStickerText, cleanBakerName, currentUpdate, BAKER_NAME_LIMIT } from "./data.js";
import {
  badgeName,
  buy,
  canFillOrder,
  chooseMailRibbon,
  closeMailBox,
  closeSeason,
  describeCustomWish,
  describeMailItem,
  describeNeeds,
  describeOrder,
  drinkStockKey,
  drinkSteps,
  formatDuration,
  getCustomer,
  getDrink,
  getTopping,
  getTreat,
  kitchenSip,
  mailItemReady,
  markLeave,
  missingIngredients,
  newGame,
  nextUnlockText,
  normalizeMail,
  orderNeeds,
  placeFromCounter,
  putOnCounter,
  packMailItem,
  packCustom,
  patienceMaxMs,
  readStockKey,
  releaseCounterDrink,
  releaseCounterTreat,
  requiredDrinkSteps,
  returnPlateStock,
  rollOrder,
  seasonClock,
  seasonTimeUp,
  selectAwning,
  setCustomDecor,
  setMailPlate,
  setPlate,
  stockCount,
  stockLabel,
  shipMail,
  startSeason,
  takeResolution,
  thanksLine,
  toppingsFor,
  totalNeeds,
  treatStockKey,
  tryServe,
  unlockedAwnings,
  unlockedTreats,
  withOrder,
  addPlaytime,
  applyMailSip,
  applySip,
  SHOP,
  AWNINGS,
  TOPPINGS,
} from "./rules.js";
import { createPlayer } from "./music.js";
import { load, save } from "./state.js";
import { bakerySvg, bookSvg, boxSvg, coinSvg, customerSvg, drinkSvg, emptyPlateSvg, gearSvg, guideArrowSvg, kitchenSvg, mailBoxSvg, noteSvg, shopSvg, sipSvg, toppingSvg, treatSvg } from "./view.js";

const IDLE_MS = 4500;
const WALK_MS = 900;
const player = createPlayer(MUSIC_TRACKS);

const app = document.querySelector("#app");
let state = newGame();
let ui = freshUi();
let timer = 0;
let timerToken = 0;
let saveAccum = 0;
let handKey = "";

function freshUi() {
  return {
    screen: "home",
    returnTo: "home",
    pause: false,
    confirmReset: false,
    clockShop: false,
    timeUp: false,
    busy: false,
    mood: "neutral",
    bubble: "",
    floater: "",
    toast: "",
    toastHtml: false,
    toastId: 0,
    results: null,
    patienceMs: 20000,
    patienceMax: 20000,
    lastNow: 0,
    lastInput: 0,
    tutorial: null,
    idleHint: null,
    musicOpen: false,
    musicLive: false,
    phase: "here",
    freshSip: "",
    homeHelp: new URLSearchParams(location.search).has("home"),
    mailIndex: null,
    shipBurst: null,
    whatsNew: false,
    seasonName: false,
    pendingTutorial: false,
    howTo: false,
    kitchen: blankKitchen(),
  };
}

function blankKitchen() {
  return { mode: null, treat: null, topping: null, drink: null, float: null, sips: [] };
}

function esc(value) {
  return String(value).replace(/[&<>"']/g, (ch) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  }[ch]));
}

function later(fn, ms) {
  const token = ++timerToken;
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (token !== timerToken) return;
    fn();
  }, ms);
}

function cancelLater() {
  timerToken += 1;
  clearTimeout(timer);
}

function toast(message, html = false) {
  ui.toast = message;
  ui.toastHtml = html;
  const id = ++ui.toastId;
  render();
  setTimeout(() => {
    if (ui.toastId === id) {
      ui.toast = "";
      ui.toastHtml = false;
      render();
    }
  }, 2200);
}

function blip(freq, dur) {
  player.blip(freq, dur);
}

function clockRunning() {
  if (!state.season || seasonTimeUp(state.season)) return false;
  if (document.hidden || ui.pause || showWhatsNew() || ui.seasonName) return false;
  if (ui.screen === "play") return true;
  return ui.screen === "shop" && ui.clockShop;
}

function frame(now) {
  if (!ui.lastNow) ui.lastNow = now;
  const dt = Math.min(1000, Math.max(0, now - ui.lastNow));
  ui.lastNow = now;
  if (!document.hidden && clockRunning()) {
    const step = addPlaytime(state, dt);
    state = step.state;
    saveAccum += dt;
    if (saveAccum >= 2000) {
      save(state);
      saveAccum = 0;
    }
    if (step.justFinished) onSeasonTimeUp();
  }
  if (ui.screen === "play" && state.season && !ui.pause && !ui.busy && !showWhatsNew() && !ui.seasonName && ui.phase === "here" && !document.hidden) {
    ui.patienceMs -= dt;
    if (ui.patienceMs <= 0) {
      ui.patienceMs = 0;
      onLeave();
    }
  }
  if (state.tutorialOn && state.guideOn === false && !ui.tutorial && !ui.idleHint && !ui.busy && !ui.pause && !ui.musicOpen && !ui.confirmReset && !showWhatsNew() && !ui.seasonName && !document.hidden) {
    if (ui.lastInput && now - ui.lastInput > IDLE_MS) {
      const hint = idleHint();
      if (hint) {
        ui.idleHint = hint;
        render();
      }
    }
  }
  paintPatience();
  paintClock();
  placeHand();
  requestAnimationFrame(frame);
}

function paintPatience() {
  const el = document.querySelector("[data-patience]");
  if (!el || !ui.patienceMax) return;
  const pct = Math.max(0, Math.min(1, ui.patienceMs / ui.patienceMax));
  el.style.width = `${pct * 100}%`;
  el.parentElement.classList.toggle("is-low", pct < 0.3);
}

function paintClock() {
  const clock = seasonClock(state.season);
  document.querySelectorAll("[data-season-meter]").forEach((el) => {
    el.dataset.played = String(Math.round(clock.played));
    el.setAttribute("aria-valuenow", String(Math.round(clock.played)));
    el.setAttribute("aria-valuetext", clock.label);
    el.classList.toggle("is-full", clock.done);
    const label = el.querySelector("[data-season-label]");
    if (label && label.textContent !== clock.label) label.textContent = clock.label;
    const bar = el.querySelector("[data-season-bar]");
    if (bar) bar.style.width = `${clock.visualRatio * 100}%`;
  });
}

function onSeasonTimeUp() {
  ui.timeUp = true;
  save(state);
  blip(520, 0.12);
  render();
}

function sampleTopping(id) {
  if (id === "flan") return "caramel";
  if (id === "cake") return "strawberry";
  if (id === "pancakes") return "syrup";
  return "plain";
}

function logoMarkup(logo, size) {
  if (logo?.kind === "drink") return drinkSvg(logo.id, size);
  return treatSvg(logo?.id || "cupcake", sampleTopping(logo?.id), size);
}

function logoFile(id, size) {
  return new URL(`../icons/logos/${id}-${size}.png`, import.meta.url).href;
}

function applyTabIcon(logo) {
  const id = LOGOS.some((item) => item.id === logo?.id) ? logo.id : "cupcake";
  const setLink = (rel, href) => {
    let link = document.querySelector(`link[rel="${rel}"]`);
    if (!link) {
      link = document.createElement("link");
      link.rel = rel;
      document.head.appendChild(link);
    }
    link.type = "image/png";
    link.href = href;
    if (rel === "apple-touch-icon") link.sizes = "180x180";
  };
  setLink("apple-touch-icon", logoFile(id, 180));
  setLink("icon", logoFile(id, 192));
}

function nameOf() {
  return cleanBakerName(state.bakerName);
}

function stillMotion() {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function beginCustomer() {
  if (!state.season?.order) return;
  const customer = getCustomer(state.season.order.customer);
  ui.patienceMax = patienceMaxMs(state, customer);
  ui.patienceMs = ui.patienceMax;
  ui.mood = "neutral";
  ui.bubble = "";
  ui.floater = "";
  ui.phase = stillMotion() ? "here" : "entering";
  ui.busy = ui.phase === "entering";
  player.ding();
  render();
  if (ui.phase !== "entering") return;
  later(() => {
    if (ui.phase !== "entering") return;
    ui.phase = "here";
    ui.busy = false;
    render();
  }, WALK_MS);
}

function endSeason() {
  if (!state.season) return;
  cancelLater();
  state = returnPlateStock(state);
  const closed = closeSeason(state);
  state = closed.state;
  ui.results = closed;
  ui.screen = "results";
  ui.timeUp = false;
  ui.pause = false;
  ui.busy = false;
  ui.clockShop = false;
  save(state);
  blip(660, 0.1);
  setTimeout(() => blip(880, 0.12), 120);
  render();
}

function finishVisit() {
  ui.busy = false;
  ui.mood = "neutral";
  ui.bubble = "";
  ui.floater = "";
  if (!state.season?.resolved) {
    ui.phase = "here";
    render();
    return;
  }
  const step = takeResolution(state);
  state = step.state;
  if (step.done || seasonTimeUp(state.season)) {
    endSeason();
    return;
  }
  state = withOrder(state, rollOrder(state, Math.random));
  save(state);
  beginCustomer();
}

function settle(kind) {
  ui.busy = true;
  ui.phase = "here";
  ui.mood = kind === "sold" ? "happy" : "sad";
  ui.bubble = kind === "sold" ? thanksLine(state.season?.sold || 0) : "Maybe next time!";
  ui.floater = kind === "sold" ? state.season?.lastPay || 0 : "";
  if (kind === "sold") blip(660, 0.08);
  else blip(220, 0.1);
  save(state);
  render();
  later(() => {
    if (stillMotion()) {
      finishVisit();
      return;
    }
    ui.phase = "leaving";
    player.ding();
    render();
    later(() => finishVisit(), WALK_MS);
  }, kind === "sold" ? 650 : 560);
}

function onLeave() {
  if (ui.busy || !state.season || state.season.resolved) return;
  state = markLeave(state);
  settle("leave");
}

function onServe() {
  if (ui.busy || ui.screen !== "play" || !state.season) return;
  const fast = ui.patienceMs / ui.patienceMax > 0.65;
  const out = tryServe(state, { fast });
  if (out.result === "incomplete") {
    toast(state.season.plate?.treat ? "Now pick a topping!" : "Pick a treat first!");
    return;
  }
  if (out.result === "need-drink") {
    const steps = drinkSteps(state.season.order?.drink, state.season.order?.float);
    const next = steps[(state.season.plate?.sips || []).length];
    toast(next?.hint || "Make their drink!");
    return;
  }
  if (out.result === "need-float") {
    toast(state.season.order?.float === "milk" ? "Add milk!" : "Add marshmallows!");
    return;
  }
  if (out.result === "short") {
    const names = out.missing.map((item) => item.name.toLowerCase()).join(", ");
    toast(`You need ${names}. The shop can help!`);
    return;
  }
  if (out.result === "mismatch") {
    state = out.state;
    ui.busy = true;
    ui.mood = "sad";
    const order = state.season.order;
    const who = getCustomer(order.customer).name;
    ui.bubble = `${who} wanted ${describeOrder(order).wanted}.`;
    if (!out.usedBell) ui.patienceMs = Math.max(0, ui.patienceMs * 0.62);
    const leaveAfter = ui.patienceMs <= 400;
    blip(180, 0.1);
    save(state);
    render();
    later(() => {
      ui.busy = false;
      ui.mood = "neutral";
      ui.bubble = "";
      if (leaveAfter) onLeave();
      else render();
    }, 850);
    return;
  }
  if (out.result !== "match") return;
  const teachServe = tutorialStep()?.waitFor === "serve";
  state = { ...out.state, tutorialDone: true };
  if (teachServe) nextTutorial();
  settle("sold");
}

function pickTreat(id) {
  if (ui.screen === "kitchen") {
    pickKitchenTreat(id);
    return;
  }
  if (inMail()) {
    pickMailTreat(id);
    return;
  }
  if (ui.busy || !state.season) return;
  const treat = getTreat(id);
  if (!treat) return;
  if (treat.unlockLevel > state.level) {
    toast(`${treat.name} unlocks at level ${treat.unlockLevel}. Keep baking!`);
    return;
  }
  const plate = state.season.plate || { treat: null, topping: null };
  if (tutorialStep()?.waitFor === "treat" && id === state.season.order.treat && plate.treat === id) {
    nextTutorial();
    render();
    return;
  }
  const turningOff = plate.treat === id;
  if (plate.fromStockTreat) state = releaseCounterTreat(state);
  const current = state.season.plate || plate;
  const stillOk = current.topping && toppingsFor(id, state.level).some((top) => top.id === current.topping);
  state = setPlate(state, {
    treat: turningOff ? null : id,
    topping: turningOff ? null : (stillOk ? current.topping : null),
    drink: turningOff ? null : (current.drink || null),
    float: turningOff ? null : (current.float || null),
    sips: turningOff ? [] : (current.sips || []),
    fromStockTreat: false,
    fromStockDrink: !turningOff && !!current.fromStockDrink,
  });
  if (state.season.plate.treat === state.season.order.treat) maybeAdvance("treat");
  save(state);
  render();
}

function pickTopping(id) {
  if (ui.screen === "kitchen") {
    pickKitchenTopping(id);
    return;
  }
  if (inMail()) {
    pickMailTopping(id);
    return;
  }
  if (ui.busy || !state.season) return;
  const plate = state.season.plate || { treat: null, topping: null };
  if (!plate.treat) {
    toast("Pick a treat first!");
    return;
  }
  if (tutorialStep()?.waitFor === "topping" && id === state.season.order.topping && plate.topping === id) {
    nextTutorial();
    render();
    return;
  }
  const allowed = toppingsFor(plate.treat, state.level);
  if (!allowed.some((top) => top.id === id)) {
    const top = getTopping(id);
    if (top && top.unlockLevel > state.level) toast(`${top.name} unlocks at level ${top.unlockLevel}.`);
    else toast("That topping goes on a different treat.");
    return;
  }
  if (plate.fromStockTreat) state = releaseCounterTreat(state);
  const current = state.season.plate || plate;
  state = setPlate(state, {
    treat: current.treat,
    topping: current.topping === id ? null : id,
    drink: current.drink || null,
    float: current.float || null,
    sips: current.sips || [],
    fromStockTreat: false,
    fromStockDrink: !!current.fromStockDrink,
  });
  if (state.season.plate.treat === state.season.order.treat && state.season.plate.topping === state.season.order.topping) maybeAdvance("topping");
  save(state);
  render();
}

function onSip(id) {
  if (ui.screen === "kitchen") {
    onKitchenSip(id);
    return;
  }
  if (inMail()) {
    onMailSip(id);
    return;
  }
  if (ui.busy || !state.season?.order?.drink) return;
  if (state.season.plate?.fromStockDrink) state = releaseCounterDrink(state);
  const out = applySip(state, id);
  if (out.result === "hint") {
    toast(out.hint || "Try the next step!");
    return;
  }
  if (out.result !== "ok" && out.result !== "made") return;
  state = out.state;
  ui.freshSip = id;
  blip(out.result === "made" ? 660 : 520, 0.08);
  if (out.result === "made" && tutorialStep()?.waitFor === "sip") nextTutorial();
  save(state);
  render();
}

function pickKitchenTreat(id) {
  const treat = getTreat(id);
  if (!treat) return;
  if (treat.unlockLevel > state.level) {
    toast(`${treat.name} unlocks at level ${treat.unlockLevel}. Keep baking!`);
    return;
  }
  const k = ui.kitchen || blankKitchen();
  ui.kitchen = k.treat === id
    ? { ...blankKitchen(), mode: "treat" }
    : { mode: "treat", treat: id, topping: null, drink: null, float: null, sips: [] };
  render();
}

function pickKitchenTopping(id) {
  const k = ui.kitchen || blankKitchen();
  if (!k.treat) {
    toast("Pick a treat first!");
    return;
  }
  const allowed = toppingsFor(k.treat, state.level);
  if (!allowed.some((top) => top.id === id)) {
    const top = getTopping(id);
    if (top && top.unlockLevel > state.level) toast(`${top.name} unlocks at level ${top.unlockLevel}.`);
    else toast("That topping goes on a different treat.");
    return;
  }
  ui.kitchen = { ...k, topping: k.topping === id ? null : id, drink: null, float: null, sips: [] };
  render();
}

function pickKitchenDrink(id) {
  const drink = getDrink(id);
  if (!drink) return;
  if (drink.unlockLevel > state.level) {
    toast(`${drink.name} unlocks at level ${drink.unlockLevel}. Keep baking!`);
    return;
  }
  const k = ui.kitchen || blankKitchen();
  ui.kitchen = k.drink === id
    ? { ...blankKitchen(), mode: "drink" }
    : { mode: "drink", treat: null, topping: null, drink: id, float: null, sips: [] };
  render();
}

function onKitchenSip(id) {
  const out = kitchenSip(ui.kitchen || blankKitchen(), id);
  if (out.result === "hint") {
    toast(out.hint || "Try the next step!");
    return;
  }
  if (out.result !== "ok" && out.result !== "made") return;
  ui.kitchen = { ...out.draft, mode: "drink" };
  ui.freshSip = id;
  blip(out.result === "made" ? 660 : 520, 0.08);
  render();
}

function putKitchenItem() {
  const out = putOnCounter(state, ui.kitchen || blankKitchen());
  if (!out.ok && out.reason === "short") {
    const names = out.missing.map((item) => item.name.toLowerCase()).join(", ");
    toast(`You need ${names}. The shop can help!`);
    return;
  }
  if (!out.ok && out.reason === "locked") {
    toast("That unlocks later. Keep baking!");
    return;
  }
  if (!out.ok && out.reason === "full") {
    toast("The counter is full of those!");
    return;
  }
  if (!out.ok && out.reason === "topping") {
    toast("That topping goes on a different treat.");
    return;
  }
  if (!out.ok) {
    const k = ui.kitchen || blankKitchen();
    toast(k.drink ? "Finish the drink first!" : k.treat ? "Now pick a topping!" : "Pick a treat or a drink!");
    return;
  }
  state = out.state;
  ui.kitchen = blankKitchen();
  toast("On the counter!");
  blip(640, 0.08);
  save(state);
  render();
}

function serveFromCounter(key) {
  if (ui.busy || ui.screen !== "play" || !state.season) return;
  const out = placeFromCounter(state, key);
  if (!out.ok && out.reason === "mismatch") {
    toast("They asked for a different one!");
    return;
  }
  if (!out.ok && out.reason === "short") {
    toast(out.need > 1 ? `You need ${out.need} of those on the counter.` : "Make one more in the Kitchen!");
    return;
  }
  if (!out.ok) return;
  state = out.state;
  blip(520, 0.08);
  toast("From the counter!");
  const plate = state.season.plate || {};
  const order = state.season.order;
  if (plate.treat === order.treat) maybeAdvance("treat");
  if (plate.topping === order.topping) maybeAdvance("topping");
  save(state);
  render();
}

function mailJob() {
  return state.mail?.[ui.mailIndex] || null;
}

function mailItem() {
  const job = mailJob();
  if (!job || job.packed >= job.items.length) return null;
  return job.items[job.packed];
}

function pickMailTreat(id) {
  if (mailJob()?.kind === "custom") return;
  const item = mailItem();
  const job = mailJob();
  if (!item?.treat || !job) return;
  const treat = getTreat(id);
  if (!treat) return;
  if (treat.unlockLevel > state.level) {
    toast(`${treat.name} unlocks at level ${treat.unlockLevel}. Keep baking!`);
    return;
  }
  const plate = job.plate || {};
  const turningOff = plate.treat === id;
  const stillOk = plate.topping && toppingsFor(id, state.level).some((top) => top.id === plate.topping);
  state = setMailPlate(state, ui.mailIndex, {
    treat: turningOff ? null : id,
    topping: turningOff ? null : (stillOk ? plate.topping : null),
    drink: turningOff ? null : (plate.drink || null),
    float: turningOff ? null : (plate.float || null),
    sips: turningOff ? [] : (plate.sips || []),
  });
  save(state);
  render();
}

function pickMailTopping(id) {
  if (mailJob()?.kind === "custom") return;
  const item = mailItem();
  const job = mailJob();
  if (!item?.treat || !job) return;
  const plate = job.plate || {};
  if (!plate.treat) {
    toast("Pick a treat first!");
    return;
  }
  const allowed = toppingsFor(plate.treat, state.level);
  if (!allowed.some((top) => top.id === id)) {
    const top = getTopping(id);
    if (top && top.unlockLevel > state.level) toast(`${top.name} unlocks at level ${top.unlockLevel}.`);
    else toast("That topping goes on a different treat.");
    return;
  }
  state = setMailPlate(state, ui.mailIndex, {
    treat: plate.treat,
    topping: plate.topping === id ? null : id,
    drink: plate.drink || null,
    float: plate.float || null,
    sips: plate.sips || [],
  });
  save(state);
  render();
}

function onMailSip(id) {
  if (mailJob()?.kind === "custom") return;
  const item = mailItem();
  if (!item?.drink) return;
  const out = applyMailSip(state, ui.mailIndex, id);
  if (out.result === "hint") {
    toast(out.hint || "Try the next step!");
    return;
  }
  if (out.result !== "ok" && out.result !== "made") return;
  state = out.state;
  ui.freshSip = id;
  blip(out.result === "made" ? 660 : 520, 0.08);
  save(state);
  render();
}

function packCurrent() {
  const custom = mailJob()?.kind === "custom";
  const out = custom ? packCustom(state, ui.mailIndex) : packMailItem(state, ui.mailIndex);
  if (!out.ok && out.reason === "short") {
    const names = out.missing.map((item) => item.name.toLowerCase()).join(", ");
    toast(`You need ${names}. The shop can help!`);
    return;
  }
  if (!out.ok) {
    toast(custom ? "Pick a frosting color!" : "Finish this item first!");
    return;
  }
  state = out.state;
  blip(640, 0.08);
  toast("In the box!");
  save(state);
  render();
}

function closeCurrentBox() {
  const before = mailJob();
  if (!before || before.packed < before.items.length) return;
  state = closeMailBox(state, ui.mailIndex);
  blip(520, 0.08);
  save(state);
  render();
}

function shipCurrent() {
  const job = mailJob();
  if (!job?.closed) return;
  const who = getCustomer(job.customer).name;
  const out = shipMail(state, ui.mailIndex);
  if (!out.ok) return;
  state = out.state;
  ui.toast = "";
  ui.shipBurst = { pay: out.pay, name: who, ribbon: job.ribbon, ribbon2: job.made?.ribbon2 || job.wish?.ribbon2, sticker: job.sticker, note: out.note || "" };
  save(state);
  blip(660, 0.1);
  setTimeout(() => blip(880, 0.12), 120);
  render();
  later(() => {
    if (!ui.shipBurst) return;
    ui.shipBurst = null;
    ui.mailIndex = null;
    render();
  }, stillMotion() ? 700 : 1500);
}

function mailHint() {
  if (ui.mailIndex == null) return { target: "open", text: "Tap an order." };
  if (ui.shipBurst) return null;
  const job = mailJob();
  if (!job) return { target: "back", text: "Tap Back." };
  if (job.kind === "custom") {
    if (job.closed) return { target: "ship", text: "Tap Ship!" };
    if (job.packed) return { target: "close", text: "Tap Close the box." };
    if (!job.made?.frosting) return { target: "frosting", text: "Tap the frosting they asked for." };
    if (!job.made?.topping) return { target: "sprinkle", text: "Tap the topping." };
    if (job.wish?.extra && !job.made?.extra) return { target: "extra", text: "Tap the extra decoration." };
    if (!job.made?.ribbon) return { target: "ribbon", text: "Tap the ribbon." };
    if (job.wish?.ribbon2 && !job.made?.ribbon2) return { target: "ribbon2", text: "Tap another ribbon." };
    if (!job.made?.sticker) return { target: "sticker", text: "Tap your bakery sticker." };
    return { target: "pack", text: "Tap Put in the box." };
  }
  if (job.closed && !RIBBONS.some((ribbon) => ribbon.id === job.ribbon)) return { target: "ribbon", text: "Tap a ribbon." };
  if (job.closed) return { target: "ship", text: "Tap Ship!" };
  if (job.packed >= job.items.length) return { target: "close", text: "Tap Close the box." };
  const item = job.items[job.packed];
  const plate = job.plate || {};
  if (mailItemReady(plate, item)) {
    const poured = item.float || (item.drink === "matcha" && plate.float === "milk" ? "milk" : null);
    if (missingIngredients(state.pantry, totalNeeds(item.treat, item.topping, 1, item.drink, poured)).length) {
      return { target: "shop", text: "Tap Shop to buy." };
    }
    return { target: "pack", text: "Tap Put in the box." };
  }
  if (item.treat && plate.treat !== item.treat) return { target: "treat", text: "Tap this treat." };
  if (item.treat && plate.topping !== item.topping) return { target: "topping", text: "Tap this topping." };
  if (item.drink) {
    const steps = requiredDrinkSteps(item.drink, item.float);
    const next = steps[(plate.sips || []).length];
    return { target: "sip", text: next?.hint || "Tap the next step!" };
  }
  return { target: "pack", text: "Tap Put in the box." };
}

function tutorialStep() {
  if (!ui.tutorial) return null;
  return TUTORIAL_STEPS[ui.tutorial.index] || null;
}

function nextTutorial() {
  if (!ui.tutorial) return;
  const next = ui.tutorial.index + 1;
  if (next >= TUTORIAL_STEPS.length) {
    ui.tutorial = null;
    state = { ...state, tutorialSeen: true };
    save(state);
  } else {
    ui.tutorial = { index: next };
  }
  ui.idleHint = null;
  ui.lastInput = performance.now();
  handKey = "";
}

function maybeAdvance(waitFor) {
  if (tutorialStep()?.waitFor === waitFor) nextTutorial();
}

function enterPlay(forceTutorial) {
  if (seasonTimeUp(state.season)) return false;
  if (!state.season) {
    ui.seasonName = true;
    ui.pendingTutorial = !!forceTutorial;
    render();
    return true;
  }
  return openSeasonPlay(forceTutorial);
}

function openSeasonPlay(forceTutorial) {
  let freshSeason = false;
  if (!state.season) {
    state = startSeason(state, Math.random);
    freshSeason = true;
    ui.timeUp = false;
  }
  if (!state.season.order) state = withOrder(state, rollOrder(state, Math.random));
  ui.screen = "play";
  ui.pause = false;
  ui.musicOpen = false;
  ui.idleHint = null;
  ui.tutorial = state.tutorialOn && (forceTutorial || !state.tutorialSeen) ? { index: 0 } : null;
  ui.lastInput = performance.now();
  handKey = "";
  state = returnPlateStock(state);
  state = setPlate(state, { treat: null, topping: null });
  save(state);
  beginCustomer();
  if (freshSeason) toast(`+${money(SEASON_START_BONUS)} for the new season!`, true);
  return true;
}

function finishSeasonName(saveName) {
  if (saveName) {
    const input = document.querySelector("#season-name");
    state = { ...state, bakerName: cleanBakerName(input ? input.value : state.bakerName) };
  }
  const force = !!ui.pendingTutorial;
  ui.seasonName = false;
  ui.pendingTutorial = false;
  openSeasonPlay(force);
}

function showWhatsNew() {
  if (!ui.whatsNew || ui.tutorial || ui.homeHelp || !currentUpdate()) return false;
  return true;
}

function activeHint() {
  if (showWhatsNew() || ui.seasonName || showHowTo()) return null;
  if (ui.tutorial) {
    const step = tutorialStep();
    if (!step) return null;
    return { target: step.id, text: step.text, cta: step.waitFor ? "" : (step.cta || "Next"), tutorial: true };
  }
  if (state.guideOn === false) return null;
  return nextStep();
}

function nextStep() {
  return idleHint();
}

function idleHint() {
  if (ui.screen === "home") {
    if (seasonTimeUp(state.season)) return { target: "claim", text: "Tap for your unlock!" };
    if (state.season) return { target: "continue", text: "Tap to keep baking!" };
    return { target: "start", text: "Tap to start!" };
  }
  if (ui.screen === "results") return { target: "home", text: "Tap to go back!" };
  if (ui.screen === "shop" || ui.screen === "recipes" || ui.screen === "help" || ui.screen === "settings") {
    return { target: "back", text: "Tap Back." };
  }
  if (ui.screen === "orders") return mailHint();
  if (ui.screen === "kitchen") return kitchenHint();
  if (ui.screen === "play" && state.season && !ui.pause) {
    if (ui.timeUp) return { target: "claim", text: "Tap for your unlock!" };
    const order = state.season.order;
    const plate = state.season.plate || {};
    const qty = order?.qty || 1;
    const treatReady = plate.treat === order?.treat && plate.topping === order?.topping;
    const treatStock = order ? stockCount(state.stock, treatStockKey(order.treat, order.topping)) : 0;
    if (!treatReady) {
      if (!plate.fromStockTreat && treatStock >= qty) return { target: "counter-treat", text: "Tap the one on your counter." };
      if (!plate.fromStockTreat && treatStock > 0 && treatStock < qty) return { target: "kitchen", text: "Make one more in the Kitchen." };
      if (!canFillOrder(state)) return { target: "shop", text: "Tap Shop to buy." };
      if (plate.treat !== order?.treat) return { target: "treat", text: "Tap this treat." };
      return { target: "topping", text: "Tap this topping." };
    }
    if (order?.drink && plate.drink !== order.drink) {
      const drinkStock = stockCount(state.stock, drinkStockKey(order.drink, order.float));
      if (!plate.fromStockDrink && drinkStock >= 1) return { target: "counter-drink", text: "Tap the drink on your counter." };
      if (!canFillOrder(state)) return { target: "shop", text: "Tap Shop to buy." };
      const steps = drinkSteps(order.drink, order.float);
      const next = steps[(plate.sips || []).length];
      return { target: "sip", text: next?.hint || "Tap the next step!" };
    }
    if (!canFillOrder(state)) return { target: "shop", text: "Tap Shop to buy." };
    return { target: "serve", text: "Tap Serve!" };
  }
  return null;
}

function kitchenHint() {
  const k = ui.kitchen || blankKitchen();
  if (!k.mode) return { target: "kitchen-treats", text: "Tap Make a treat or Make a drink." };
  if (k.mode === "treat") {
    if (!k.treat) return { target: "treat", text: "Tap a treat." };
    if (!k.topping) return { target: "topping", text: "Tap a topping." };
    if (missingIngredients(state.pantry, totalNeeds(k.treat, k.topping, 1)).length) return { target: "shop", text: "Tap Shop to buy." };
    return { target: "counter-put", text: "Tap Put on the counter." };
  }
  if (!k.drink) return { target: "drink", text: "Tap a drink." };
  const required = requiredDrinkSteps(k.drink, k.float);
  const done = required.length > 0 && required.every((step, index) => k.sips?.[index] === step.id);
  if (!done) {
    const next = required[(k.sips || []).length];
    return { target: "sip", text: next?.hint || "Tap the next step!" };
  }
  if (missingIngredients(state.pantry, totalNeeds(null, null, 1, k.drink, k.float)).length) return { target: "shop", text: "Tap Shop to buy." };
  return { target: "counter-put", text: "Tap Put on the counter." };
}

function placeHand() {
  const arrow = document.querySelector(".guide-arrow");
  if (!arrow) return;
  const target = document.querySelector(`[data-hint="${arrow.dataset.target}"]`);
  if (!target) {
    arrow.hidden = true;
    return;
  }
  arrow.hidden = false;
  const key = `${arrow.dataset.target}:${ui.tutorial ? ui.tutorial.index : "next"}`;
  if (key !== handKey) {
    handKey = key;
    const scroller = target.closest(".screen");
    if (scroller) {
      const item = target.getBoundingClientRect();
      const frame = scroller.getBoundingClientRect();
      const serve = scroller.querySelector(".serve-row");
      const visibleBottom = serve ? Math.min(frame.bottom, serve.getBoundingClientRect().top) - 8 : frame.bottom - 4;
      if (item.top < frame.top + 4) scroller.scrollTop -= frame.top - item.top + 8;
      else if (item.bottom > visibleBottom) scroller.scrollTop += item.bottom - visibleBottom + 8;
    }
  }
  const box = target.getBoundingClientRect();
  const appBox = app.getBoundingClientRect();
  const x = Math.max(28, Math.min(appBox.width - 28, box.left + box.width / 2 - appBox.left));
  const point = box.top + box.height * 0.2 - appBox.top;
  const below = point < 90;
  arrow.classList.toggle("is-below", below);
  arrow.style.left = `${x}px`;
  arrow.style.top = `${below ? box.bottom - appBox.top + 4 : box.top - appBox.top}px`;
  const banner = document.querySelector(".hint-banner");
  if (banner) banner.classList.toggle("is-top", box.top > appBox.top + appBox.height * 0.55);
}

function openSub(screen) {
  if (ui.screen === "play" || ui.screen === "home" || ui.screen === "orders" || ui.screen === "kitchen") ui.returnTo = ui.screen;
  if (screen === "shop") ui.clockShop = ui.returnTo === "play" && !!state.season;
  else ui.clockShop = false;
  ui.screen = screen;
  ui.pause = false;
  save(state);
  render();
}

function goBack() {
  ui.clockShop = false;
  if (ui.returnTo === "orders" || ui.returnTo === "kitchen") ui.screen = ui.returnTo;
  else ui.screen = ui.returnTo === "play" && state.season ? "play" : "home";
  render();
}

function inMail() {
  return ui.screen === "orders" && ui.mailIndex != null;
}

function handle(act, id) {
  ui.lastInput = performance.now();
  if (ui.idleHint && act !== "tutorial-next" && act !== "tutorial-skip") ui.idleHint = null;
  if (act === "music") {
    ui.musicOpen = !ui.musicOpen;
    ui.pause = false;
    render();
    return;
  }
  if (act === "music-close") {
    ui.musicOpen = false;
    render();
    return;
  }
  if (act === "music-pick") {
    if (id === "off") {
      player.stop();
      state = { ...state, music: "off" };
      ui.musicLive = false;
    } else {
      player.setMuted(false);
      player.setVolume(state.musicVolume || "medium");
      player.start(id);
      state = { ...state, music: id, musicMuted: false };
      ui.musicLive = true;
    }
    save(state);
    render();
    return;
  }
  if (act === "music-volume") {
    state = { ...state, musicVolume: id };
    player.setVolume(id);
    save(state);
    render();
    return;
  }
  if (act === "sfx-toggle") {
    const next = state.sfx === false;
    state = { ...state, sfx: next };
    player.setEffects(next);
    if (next && !state.musicMuted) player.ding();
    save(state);
    render();
    return;
  }
  if (act === "music-mute") {
    const muted = !state.musicMuted;
    state = { ...state, musicMuted: muted };
    player.setMuted(muted);
    if (!muted && state.music && state.music !== "off" && !ui.musicLive) {
      player.setVolume(state.musicVolume || "medium");
      player.start(state.music);
      ui.musicLive = true;
    }
    save(state);
    render();
    return;
  }
  if (act === "tutorial-next") {
    nextTutorial();
    render();
    return;
  }
  if (act === "tutorial-skip") {
    ui.tutorial = null;
    state = { ...state, tutorialSeen: true };
    ui.lastInput = performance.now();
    save(state);
    render();
    return;
  }
  if (act === "howto") {
    if (!state.tutorialOn) {
      if (ui.screen === "help") toast("Turn Tutorial on in Settings to see the taps.");
      else openSub("help");
      return;
    }
    if (!enterPlay(true)) openSub("help");
    return;
  }
  if (act === "home-screen") {
    const id = LOGOS.some((item) => item.id === state.logo?.id) ? state.logo.id : "cupcake";
    location.assign(new URL(`../logo/${id}/?home=1`, import.meta.url).href);
    return;
  }
  if (act === "home-help-done") {
    ui.homeHelp = false;
    const clean = new URL(location.href);
    clean.searchParams.delete("home");
    history.replaceState(null, "", clean.pathname + clean.search + clean.hash);
    render();
    return;
  }
  if (act === "guide-on") {
    state = { ...state, guideOn: true };
    save(state);
    render();
    return;
  }
  if (act === "guide-off") {
    state = { ...state, guideOn: false };
    ui.idleHint = null;
    save(state);
    render();
    return;
  }
  if (act === "howto-card") {
    ui.howTo = true;
    render();
    return;
  }
  if (act === "howto-done" || act === "howto-skip") {
    state = { ...state, howToSeen: true };
    ui.howTo = false;
    save(state);
    render();
    return;
  }
  if (act === "whats-new-close") {
    state = { ...state, seenVersion: GAME_VERSION };
    ui.whatsNew = false;
    save(state);
    render();
    return;
  }
  if (act === "pick-logo") {
    const [kind, logoId] = String(id).split(":");
    if (!LOGOS.some((item) => item.kind === kind && item.id === logoId)) return;
    state = { ...state, logo: { kind, id: logoId } };
    save(state);
    applyTabIcon(state.logo);
    render();
    return;
  }
  if (act === "tutorial-on") {
    if (state.tutorialOn) return;
    state = { ...state, tutorialOn: true, tutorialSeen: false };
    ui.idleHint = null;
    ui.tutorial = null;
    save(state);
    if (ui.returnTo === "play" && state.season && !seasonTimeUp(state.season)) {
      state = setPlate(state, { treat: null, topping: null, drink: null, float: null, sips: [] });
      ui.screen = "play";
      ui.pause = false;
      ui.tutorial = { index: 0 };
      ui.lastInput = performance.now();
      handKey = "";
      save(state);
    }
    render();
    return;
  }
  if (act === "tutorial-off") {
    if (!state.tutorialOn && !ui.tutorial && !ui.idleHint) return;
    state = { ...state, tutorialOn: false };
    ui.tutorial = null;
    ui.idleHint = null;
    save(state);
    render();
    return;
  }
  if (act === "season-name-save") {
    finishSeasonName(true);
    return;
  }
  if (act === "season-name-keep") {
    finishSeasonName(false);
    return;
  }
  if (act === "start" && !state.season) {
    enterPlay(false);
    return;
  }
  if (act === "continue" && state.season && !seasonTimeUp(state.season)) {
    enterPlay(false);
    return;
  }
  if (act === "claim") {
    if (state.season?.resolved) {
      const step = takeResolution(state);
      state = step.state;
    }
    endSeason();
    return;
  }
  if (act === "pause") {
    ui.pause = !ui.pause;
    save(state);
    render();
    return;
  }
  if (act === "resume") {
    ui.pause = false;
    render();
    return;
  }
  if (act === "save-home") {
    ui.pause = false;
    ui.screen = "home";
    ui.clockShop = false;
    cancelLater();
    ui.busy = false;
    save(state);
    render();
    return;
  }
  if (act === "shop" || act === "recipes" || act === "help" || act === "settings") {
    openSub(act === "shop" ? "shop" : act);
    return;
  }
  if (act === "orders") {
    state = { ...state, mail: normalizeMail(state.mail, state) };
    ui.mailIndex = null;
    ui.shipBurst = null;
    openSub("orders");
    return;
  }
  if (act === "kitchen") {
    if (!ui.kitchen) ui.kitchen = blankKitchen();
    openSub("kitchen");
    return;
  }
  if (act === "kitchen-mode") {
    ui.kitchen = { ...blankKitchen(), mode: id === "drink" ? "drink" : "treat" };
    render();
    return;
  }
  if (act === "kitchen-reset") {
    ui.kitchen = blankKitchen();
    render();
    return;
  }
  if (act === "kitchen-drink") {
    pickKitchenDrink(id);
    return;
  }
  if (act === "kitchen-put") {
    putKitchenItem();
    return;
  }
  if (act === "serve-stock") {
    serveFromCounter(id);
    return;
  }
  if (act === "open-order") {
    const index = Number(id);
    if (!state.mail?.[index]) return;
    ui.mailIndex = index;
    ui.shipBurst = null;
    render();
    return;
  }
  if (act === "back") {
    if (ui.screen === "orders" && ui.mailIndex != null) {
      ui.mailIndex = null;
      ui.shipBurst = null;
      render();
      return;
    }
    goBack();
    return;
  }
  if (act === "home") {
    ui.screen = "home";
    ui.results = null;
    render();
    return;
  }
  if (act === "pick-treat") {
    pickTreat(id);
    return;
  }
  if (act === "pick-topping") {
    pickTopping(id);
    return;
  }
  if (act === "sip") {
    onSip(id);
    return;
  }
  if (act === "clear" && inMail()) {
    const plate = mailJob()?.plate || {};
    state = setMailPlate(state, ui.mailIndex, { treat: null, topping: null, drink: null, float: null, sips: [] });
    if (plate.treat || plate.drink || (plate.sips || []).length) save(state);
    render();
    return;
  }
  if (act === "clear" && state.season && !ui.busy) {
    state = returnPlateStock(state);
    state = setPlate(state, { treat: null, topping: null });
    save(state);
    render();
    return;
  }
  if (act === "pack") {
    packCurrent();
    return;
  }
  if (act === "close-box") {
    closeCurrentBox();
    return;
  }
  if (act === "ribbon") {
    state = chooseMailRibbon(state, ui.mailIndex, id);
    save(state);
    render();
    return;
  }
  if (act === "party-frosting" || act === "party-topping" || act === "party-extra" || act === "party-ribbon" || act === "party-ribbon2") {
    const key = act.slice("party-".length);
    state = setCustomDecor(state, ui.mailIndex, { [key]: id });
    save(state);
    render();
    return;
  }
  if (act === "party-sticker") {
    state = setCustomDecor(state, ui.mailIndex, { sticker: "toggle" });
    save(state);
    render();
    return;
  }
  if (act === "ship") {
    shipCurrent();
    return;
  }
  if (act === "serve") {
    onServe();
    return;
  }
  if (act === "let-go") {
    onLeave();
    return;
  }
  if (act === "preview-treat") {
    const treat = getTreat(id);
    if (!treat) return;
    toast(treat.unlockLevel > state.level
      ? `${treat.name} unlocks at level ${treat.unlockLevel}.`
      : `${treat.name}s are on the menu!`);
    return;
  }
  if (act === "buy") {
    const result = buy(state, id);
    state = result.state;
    if (!result.ok && result.reason === "coins") toast(`You need ${result.need} more ${coinSvg(18)}`, true);
    else if (!result.ok && result.reason === "owned") toast("Already in your bakery!");
    else if (result.ok) {
      toast(`${result.item.name} is yours!`);
      blip(700, 0.08);
    }
    save(state);
    render();
    return;
  }
  if (act === "awning") {
    const result = selectAwning(state, id);
    if (!result.ok) toast("That awning unlocks later.");
    else {
      state = result.state;
      toast("The awning looks so cute!");
      save(state);
    }
    render();
    return;
  }
  if (act === "save-name") {
    const input = document.querySelector("#baker-name");
    state = { ...state, bakerName: cleanBakerName(input ? input.value : state.bakerName) };
    save(state);
    toast(`Baker ${nameOf()}!`);
    return;
  }
  if (act === "ask-reset") {
    ui.confirmReset = true;
    render();
    return;
  }
  if (act === "cancel-reset") {
    ui.confirmReset = false;
    render();
    return;
  }
  if (act === "reset") {
    player.stop();
    state = newGame();
    ui = freshUi();
    ui.whatsNew = true;
    ui.lastInput = performance.now();
    save(state);
    render();
  }
}

function textBtn(act, label, cls = "", id = "", hint = "") {
  const idAttr = id ? ` data-id="${esc(id)}"` : "";
  const hintAttr = hint ? ` data-hint="${esc(hint)}"` : "";
  const next = hint && activeHint()?.target === hint ? " is-next" : "";
  const icons = { shop: shopSvg, recipes: bookSvg, settings: gearSvg, music: noteSvg, orders: boxSvg, kitchen: kitchenSvg };
  const draw = icons[act];
  const inner = draw
    ? `<span class="btn-with-icon">${draw(22)}<span>${esc(label)}</span></span>`
    : esc(label);
  return `<button type="button" class="btn ${cls}${next}" data-act="${esc(act)}"${idAttr}${hintAttr}>${inner}</button>`;
}

function money(amount, size = 18) {
  return `<span class="money" aria-label="${amount}">${coinSvg(size)}<b>${amount}</b></span>`;
}

function hintBox() {
  const hint = activeHint();
  if (!hint) return "";
  const showCoin = hint.target === "serve" || hint.target === "clock";
  const cta = hint.cta ? `<button type="button" class="btn btn-go hint-next" data-act="tutorial-next">${esc(hint.cta)}</button>` : "";
  const skip = hint.tutorial ? `<button type="button" class="btn btn-quiet hint-skip" data-act="tutorial-skip">Skip</button>` : "";
  const actions = cta || skip ? `<div class="hint-actions">${cta}${skip}</div>` : "";
  const line = hint.tutorial || String(hint.text).startsWith("Next:") ? hint.text : `Next: ${hint.text}`;
  const arrow = state.guideOn === false ? "" : `<div class="guide-arrow" data-target="${esc(hint.target)}">${guideArrowSvg()}</div>`;
  return `<div class="hint-banner"><div class="hint-label"><p>${esc(line)}</p>${showCoin ? coinSvg(22) : ""}${actions}</div></div>
    ${arrow}`;
}

function musicSheet() {
  if (!ui.musicOpen) return "";
  const songs = [{ id: "off", name: "Off", feel: "Quiet" }, ...MUSIC_TRACKS].map((track) => {
    const on = state.music === track.id;
    const waiting = on && track.id !== "off" && !ui.musicLive;
    return `<button type="button" class="btn song ${on ? "is-on" : ""}" data-act="music-pick" data-id="${track.id}">
      <span>${esc(track.name)}</span>
      <small>${esc(waiting ? "Tap to play" : track.feel)}</small>
    </button>`;
  }).join("");
  const volumes = MUSIC_VOLUMES.map((item) =>
    `<button type="button" class="btn ${state.musicVolume === item.id ? "is-on" : ""}" data-act="music-volume" data-id="${item.id}">${esc(item.label)}</button>`
  ).join("");
  return `<div class="overlay"><div class="sheet">
    <h2>Music</h2>
    <p>Pick a song. It stays quiet until you tap one.</p>
    <div class="song-list">${songs}</div>
    <div class="btn-row">${volumes}</div>
    ${textBtn("music-mute", state.musicMuted ? "Sound is muted" : "Mute")}
    ${textBtn("sfx-toggle", state.sfx === false ? "Effects are off" : "Effects are on")}
    ${textBtn("music-close", "Close", "btn-quiet")}
  </div></div>`;
}

function seasonMeter(extraClass = "") {
  const clock = seasonClock(state.season);
  const hinting = activeHint()?.target === "clock" ? " is-next" : "";
  return `<div class="season-meter ${extraClass}${clock.done ? " is-full" : ""}${hinting}" data-season-meter data-hint="clock" data-played="${Math.round(clock.played)}" data-total="${clock.total}" role="progressbar" aria-valuemin="0" aria-valuemax="${clock.total}" aria-valuenow="${Math.round(clock.played)}" aria-label="Selling Season progress" aria-valuetext="${esc(clock.label)}">
    <div class="season-meter-top"><span>Selling Season</span><span data-season-label>${esc(clock.label)}</span></div>
    <div class="season-track" aria-hidden="true"><span data-season-bar style="width:${clock.visualRatio * 100}%"></span></div>
  </div>`;
}

function pantryHtml() {
  return `<div class="scroller pantry" data-scroller="pantry">${INGREDIENTS.map((item) => {
    const n = state.pantry[item.id] || 0;
    const cls = n === 0 ? "is-out" : n === 1 ? "is-low" : "";
    return `<span class="chip ${cls}"><span class="chip-emoji" aria-hidden="true">${item.emoji}</span><span class="chip-name">${esc(item.name)}</span><b>${n}</b></span>`;
  }).join("")}</div>`;
}

function itemArt(item, size = 72) {
  const treat = item?.treat ? treatSvg(item.treat, item.topping || "plain", size) : "";
  const drink = item?.drink ? drinkSvg(item.drink, Math.round(size * 0.82), item.float) : "";
  return `${treat}${drink}`;
}

function renderCustomOrder(job, who, note, meter) {
  const event = PARTY_EVENTS.find((item) => item.id === job.event);
  const wish = job.wish || {};
  const made = job.made || {};
  const hint = activeHint();
  const wishes = describeCustomWish(job).map((line) => `<li>${esc(line)}</li>`).join("");
  const label = made.sticker ? bakeryStickerText(state.bakerName) : "";
  const decor = {
    packed: job.packed ? 1 : 0,
    closed: job.closed,
    ribbon: made.ribbon || null,
    ribbon2: made.ribbon2 || null,
    sticker: made.sticker ? "bakery" : null,
    label,
  };
  const frostingButtons = PARTY_FROSTING.map((id) => {
    const top = getTopping(id);
    if (!top || top.unlockLevel > state.level) return "";
    const on = made.frosting === id;
    const guide = !made.frosting && id === wish.frosting;
    const next = guide && hint?.target === "frosting" ? " is-next" : "";
    return `<button type="button" class="choice${on ? " is-on" : ""}${next}" data-act="party-frosting" data-id="${id}" ${guide ? 'data-hint="frosting"' : ""} aria-pressed="${on}">
      ${toppingSvg(id, 48)}
      <span class="name">${esc(top.name)}</span>
    </button>`;
  }).join("");
  const toppingButtons = PARTY_TOPPINGS.map((id) => {
    const top = getTopping(id);
    if (!top || top.unlockLevel > state.level) return "";
    const on = made.topping === id;
    const guide = made.frosting && !made.topping && id === wish.topping;
    const next = guide && hint?.target === "sprinkle" ? " is-next" : "";
    return `<button type="button" class="choice${on ? " is-on" : ""}${next}" data-act="party-topping" data-id="${id}" ${guide ? 'data-hint="sprinkle"' : ""} aria-pressed="${on}">
      ${toppingSvg(id, 48)}
      <span class="name">${esc(top.name)}</span>
    </button>`;
  }).join("");
  const ribbonButtons = RIBBONS.map((ribbon) => {
    const on = made.ribbon === ribbon.id;
    const guide = made.frosting && made.topping && !made.ribbon && ribbon.id === wish.ribbon;
    const next = guide && hint?.target === "ribbon" ? " is-next" : "";
    return `<button type="button" class="choice${on ? " is-on" : ""}${next}" data-act="party-ribbon" data-id="${ribbon.id}" ${guide ? 'data-hint="ribbon"' : ""} aria-pressed="${on}">
      <span class="ribbon-swatch" style="background:${ribbon.color}"></span>
      <span class="name">${esc(ribbon.name)}</span>
    </button>`;
  }).join("");
  const extraButtons = wish.extra ? PARTY_TOPPINGS.map((id) => {
    const top = getTopping(id);
    if (!top || top.unlockLevel > state.level) return "";
    const on = made.extra === id;
    const guide = made.frosting && made.topping && !made.extra && id === wish.extra;
    const next = guide && hint?.target === "extra" ? " is-next" : "";
    return `<button type="button" class="choice${on ? " is-on" : ""}${next}" data-act="party-extra" data-id="${id}" ${guide ? 'data-hint="extra"' : ""} aria-pressed="${on}">
      ${toppingSvg(id, 48)}
      <span class="name">${esc(top.name)}</span>
    </button>`;
  }).join("") : "";
  const ribbon2Buttons = wish.ribbon2 ? RIBBONS.map((ribbon) => {
    const on = made.ribbon2 === ribbon.id;
    const guide = made.frosting && made.topping && (!wish.extra || made.extra) && made.ribbon && !made.ribbon2 && ribbon.id === wish.ribbon2;
    const next = guide && hint?.target === "ribbon2" ? " is-next" : "";
    return `<button type="button" class="choice${on ? " is-on" : ""}${next}" data-act="party-ribbon2" data-id="${ribbon.id}" ${guide ? 'data-hint="ribbon2"' : ""} aria-pressed="${on}">
      <span class="ribbon-swatch" style="background:${ribbon.color}"></span>
      <span class="name">${esc(ribbon.name)}</span>
    </button>`;
  }).join("") : "";
  const stickerOn = !!made.sticker;
  const stickerGuide = made.frosting && made.topping && made.ribbon && (!wish.extra || made.extra) && (!wish.ribbon2 || made.ribbon2) && !stickerOn;
  const decorating = job.packed ? "" : `
    <div class="order-art mail-now">${treatSvg("cake", made.frosting || "plain", 120)}</div>
    <p class="row-label">Frosting color</p>
    <div class="scroller" data-scroller="frosting">${frostingButtons}</div>
    <p class="row-label">Sprinkles and toppings</p>
    <div class="scroller" data-scroller="party-tops">${toppingButtons}</div>
    ${extraButtons ? `<p class="row-label">Extra decoration</p><div class="scroller" data-scroller="party-extra">${extraButtons}</div>` : ""}
    <p class="row-label">Ribbon</p>
    <div class="scroller ribbon-row" data-scroller="party-ribbons">${ribbonButtons}</div>
    ${ribbon2Buttons ? `<p class="row-label">Another ribbon</p><div class="scroller ribbon-row" data-scroller="party-ribbon2">${ribbon2Buttons}</div>` : ""}
    <button type="button" class="btn ${stickerOn ? "btn-go" : ""}${stickerGuide && hint?.target === "sticker" ? " is-next" : ""}" data-act="party-sticker" ${stickerGuide ? 'data-hint="sticker"' : ""} aria-pressed="${stickerOn}">
      ${stickerOn ? "Bakery sticker is on" : "Add your bakery sticker"}
    </button>
    ${textBtn("pack", "Put in the box", made.frosting ? "btn-go" : "btn-ghost", "", "pack")}
    ${textBtn("shop", "Shop")}`;
  const close = job.packed && !job.closed ? textBtn("close-box", "Close the box", "btn-go", "", "close") : "";
  const ship = job.closed ? textBtn("ship", "Ship", "btn-go", "", "ship") : "";
  return `<section class="screen sub" data-screen="orders" data-mail="${ui.mailIndex}" data-custom="1">
    <header class="topbar">${textBtn("back", "Back", "", "", "back")}<h2>${esc(event?.emoji || "🎉")} ${esc(event?.name || "Party")}</h2><span class="pill">${money(state.coins)}</span></header>
    ${note}
    ${meter}
    <p class="fine">${esc(who.name)} asked for a ${esc((event?.name || "party").toLowerCase())} cake.</p>
    <ul class="mail-lines">${wishes}</ul>
    <div class="mail-box-wrap" data-closed="${job.closed ? "1" : "0"}" data-packed="${job.packed ? "1" : "0"}">${job.packed ? mailBoxSvg(decor, 150) : ""}</div>
    ${decorating}
    ${close}
    ${ship}
  </section>`;
}

function renderOrders() {
  if (ui.shipBurst) {
    return `<section class="screen sub" data-screen="orders" data-shipped="1">
      <div class="ship-burst" role="status"><div class="ship-card">
        ${mailBoxSvg({ packed: 0, closed: true, ribbon: ui.shipBurst.ribbon || BOX_DECOR.ribbon, ribbon2: ui.shipBurst.ribbon2 || null, sticker: ui.shipBurst.sticker || BOX_DECOR.sticker, label: bakeryStickerText(state.bakerName) }, 160)}
        <h2>Shipped!</h2>
        <p>${esc(ui.shipBurst.note || `${ui.shipBurst.name} will be so happy.`)}</p>
        <p class="ship-pay">${money(ui.shipBurst.pay, 28)}</p>
        <p class="fine">You now have ${money(state.coins)}</p>
      </div></div>
    </section>`;
  }
  const jobs = state.mail || [];
  const note = `<p class="fine">No timer here. Make each item, tuck it in the box, close it, pick a ribbon, and tap Ship. A party card is a Custom Order. The Selling Season clock waits.</p>`;
  const meter = state.season ? seasonMeter() : "";
  if (ui.mailIndex == null) {
    const cards = jobs.map((job, index) => {
      const who = getCustomer(job.customer);
      const hint = index === 0 ? ' data-hint="open"' : "";
      const next = index === 0 && activeHint()?.target === "open" ? " is-next" : "";
      if (job.kind === "custom") {
        const event = PARTY_EVENTS.find((item) => item.id === job.event);
        const wishes = describeCustomWish(job).map((line) => `<li>${esc(line)}</li>`).join("");
        return `<button type="button" class="mail-card custom-order${next}" data-act="open-order" data-id="${index}"${hint}>
          <span class="mail-who"><span class="party-mark" aria-hidden="true">${esc(event?.emoji || "🎉")}</span><span><b>Custom Order</b><small>${esc(event?.name || "Party")} · ${esc(who.name)}</small></span></span>
          <ul class="mail-items">${wishes}</ul>
        </button>`;
      }
      const lines = job.items.map((item) => `<li>${esc(describeMailItem(item))}</li>`).join("");
      return `<button type="button" class="mail-card${next}" data-act="open-order" data-id="${index}"${hint}>
        <span class="mail-who">${customerSvg(who, "neutral")}<span><b>${esc(who.name)}</b><small>${job.items.length} item${job.items.length === 1 ? "" : "s"}</small></span></span>
        <ul class="mail-items">${lines}</ul>
      </button>`;
    }).join("");
    return `<section class="screen sub" data-screen="orders">
      <header class="topbar">${textBtn("back", "Back", "", "", "back")}<h2>Orders</h2><span class="pill">${money(state.coins)}</span></header>
      ${note}
      ${meter}
      <div class="mail-list">${cards}</div>
    </section>`;
  }
  const job = jobs[ui.mailIndex];
  if (!job) {
    ui.mailIndex = null;
    return renderOrders();
  }
  const who = getCustomer(job.customer);
  if (job.kind === "custom") return renderCustomOrder(job, who, note, meter);
  const decor = {
    packed: job.packed,
    closed: job.closed,
    ribbon: job.ribbon || BOX_DECOR.ribbon,
    sticker: job.sticker || BOX_DECOR.sticker,
    label: bakeryStickerText(state.bakerName),
  };
  const lines = job.items.map((item, index) => {
    const done = index < job.packed;
    const now = !job.closed && index === job.packed;
    const mark = done ? "In the box" : now ? "Make this" : "Next";
    return `<li class="${done ? "is-done" : ""} ${now ? "is-now" : ""}"><b>${mark}.</b> ${esc(describeMailItem(item))}</li>`;
  }).join("");
  const item = !job.closed && job.packed < job.items.length ? job.items[job.packed] : null;
  const plate = job.plate || {};
  const hint = activeHint();
  let making = "";
  if (item) {
    const treats = item.treat ? TREATS.map((treat) => {
      const locked = treat.unlockLevel > state.level;
      const on = plate.treat === treat.id;
      const guide = treat.id === item.treat;
      const next = guide && hint?.target === "treat" ? " is-next" : "";
      return `<button type="button" class="choice ${on ? "is-on" : ""} ${locked ? "is-locked" : ""}${next}" data-act="pick-treat" data-id="${treat.id}" ${guide ? 'data-hint="treat"' : ""} aria-pressed="${on}">
        ${treatSvg(treat.id, "plain", 52)}
        <span class="name">${esc(treat.name)}</span>
        ${locked ? `<em>Lv ${treat.unlockLevel}</em>` : ""}
      </button>`;
    }).join("") : "";
    const toppingSource = item.treat
      ? (plate.treat ? toppingsFor(plate.treat, state.level) : TOPPINGS.filter((top) => top.unlockLevel <= state.level))
      : [];
    const toppings = toppingSource.map((top) => {
      const on = plate.topping === top.id;
      const guide = top.id === item.topping;
      const next = guide && hint?.target === "topping" ? " is-next" : "";
      return `<button type="button" class="choice ${on ? "is-on" : ""}${next}" data-act="pick-topping" data-id="${top.id}" ${guide ? 'data-hint="topping"' : ""} aria-pressed="${on}">
        ${toppingSvg(top.id, 48)}
        <span class="name">${esc(top.name)}</span>
      </button>`;
    }).join("");
    const steps = item.drink ? drinkSteps(item.drink, item.float) : [];
    const doneSips = plate.sips || [];
    const nextSip = steps[doneSips.length];
    const sipButtons = steps.map((step, index) => {
      const done = index < doneSips.length;
      const current = step.id === nextSip?.id;
      const fresh = ui.freshSip === step.id ? " is-fresh" : "";
      return `<button type="button" class="btn sip-step ${done ? "is-done" : ""}${current && hint?.target === "sip" ? " is-next" : ""}${fresh}" data-act="sip" data-id="${step.id}" ${current ? 'data-hint="sip"' : ""} aria-pressed="${done}">
        ${sipSvg(step.id, 56)}
        <span class="name">${esc(step.name)}</span>
      </button>`;
    }).join("");
    const ready = mailItemReady(plate, item);
    const needs = totalNeeds(item.treat, item.topping, 1, item.drink, item.float);
    const missing = ready ? missingIngredients(state.pantry, needs) : [];
    const needNote = missing.length
      ? `Need ${missing.map((bit) => `${bit.short} ${bit.name.toLowerCase()}`).join(", ")}`
      : (ready ? "Ready for the box" : "Match the order");
    making = `
      <div class="order-art mail-now ${item.drink ? "has-drink" : ""}">${itemArt(item, 88)}</div>
      <div class="plate-row">
        <div class="plate">
          ${plate.treat ? treatSvg(plate.treat, plate.topping || "plain", 78) : emptyPlateSvg(78)}
          ${plate.drink ? `<span class="sip">${drinkSvg(plate.drink, 56, plate.float)}</span>` : ""}
        </div>
        <div>
          <strong>${plate.treat ? esc(getTreat(plate.treat).name) : (item.treat ? "Your tray" : "The drink")}</strong>
          ${item.treat ? `<span>${plate.topping ? esc(getTopping(plate.topping).name) : "No topping yet"}</span>` : ""}
          ${plate.drink ? `<span>${esc(getDrink(plate.drink).name)}</span>` : ""}
          <span class="${missing.length ? "need" : ""}">${esc(needNote)}</span>
        </div>
      </div>
      ${treats ? `<div class="scroller" data-scroller="treats">${treats}</div>` : ""}
      ${toppings ? `<div class="scroller" data-scroller="toppings">${toppings}</div>` : ""}
      ${steps.length ? `<p class="row-label">Make the ${esc(getDrink(item.drink)?.name || "drink")}</p><div class="sip-row" data-scroller="sips">${sipButtons}</div>` : ""}
      <div class="serve-row">
        ${textBtn("pack", "Put in the box", ready ? "btn-go" : "btn-ghost", "", "pack")}
        ${textBtn("clear", "Clear", "btn-ghost")}
        ${textBtn("shop", "Shop", "btn-ghost", "", "shop")}
      </div>`;
  }
  const close = !item && !job.closed ? textBtn("close-box", "Close the box", "btn-go", "", "close") : "";
  const ribbonChosen = RIBBONS.some((ribbon) => ribbon.id === job.ribbon);
  const ribbons = job.closed ? `<p class="row-label">Pick a ribbon</p><div class="scroller ribbon-row" data-scroller="ribbons">${RIBBONS.map((ribbon, index) => {
    const on = job.ribbon === ribbon.id;
    const guide = !ribbonChosen && index === 0;
    const next = guide && activeHint()?.target === "ribbon" ? " is-next" : "";
    return `<button type="button" class="choice${on ? " is-on" : ""}${next}" data-act="ribbon" data-id="${ribbon.id}" ${guide ? 'data-hint="ribbon"' : ""} aria-pressed="${on}">
      <span class="ribbon-swatch" style="background:${ribbon.color}"></span>
      <span class="name">${esc(ribbon.name)}</span>
    </button>`;
  }).join("")}</div>` : "";
  const ship = job.closed && ribbonChosen ? textBtn("ship", "Ship", "btn-go", "", "ship") : "";
  return `<section class="screen sub" data-screen="orders" data-mail="${ui.mailIndex}">
    <header class="topbar">${textBtn("back", "Back", "", "", "back")}<h2>${esc(who.name)}</h2><span class="pill">${money(state.coins)}</span></header>
    ${note}
    ${meter}
    <div class="mail-box-wrap" data-closed="${job.closed ? "1" : "0"}" data-packed="${job.packed}">${mailBoxSvg(decor, 150)}</div>
    <ul class="mail-lines">${lines}</ul>
    ${making}
    ${close}
    ${ribbons}
    ${ship}
  </section>`;
}

function counterBoard({ serve = false } = {}) {
  const entries = Object.entries(state.stock || {}).filter(([, count]) => count > 0);
  const order = serve ? state.season?.order : null;
  const hintNow = activeHint();
  const cards = entries.map(([key, count]) => {
    const item = readStockKey(key);
    if (!item) return "";
    const art = item.kind === "treat"
      ? treatSvg(item.treat, item.topping, 52)
      : drinkSvg(item.drink, 52, item.float);
    let hint = "";
    if (order) {
      if (treatStockKey(order.treat, order.topping) === key) hint = "counter-treat";
      if (order.drink && drinkStockKey(order.drink, order.float) === key) hint = "counter-drink";
    }
    const next = hint && hintNow?.target === hint ? " is-next" : "";
    const hintAttr = hint ? ` data-hint="${hint}"` : "";
    if (!serve) {
      return `<div class="choice counter-card${hint ? " is-match" : ""}">
        ${art}
        <span class="name">${esc(stockLabel(key))}</span>
        <b class="count">${count}</b>
      </div>`;
    }
    return `<button type="button" class="choice counter-card${hint ? " is-match" : ""}${next}" data-act="serve-stock" data-id="${esc(key)}"${hintAttr}>
      ${art}
      <span class="name">${esc(stockLabel(key))}</span>
      <b class="count">${count}</b>
    </button>`;
  }).join("");
  const empty = serve
    ? `<p class="fine">Nothing on the counter yet. You can still make this order here.</p>`
    : `<p class="fine">Nothing ready yet. Make a treat or a drink!</p>`;
  const kitchen = serve && !ui.tutorial ? textBtn("kitchen", "Kitchen", "btn-ghost", "", "kitchen") : "";
  return `<div class="counter-board" data-counter="${entries.length ? "stock" : "empty"}" data-marker="${esc(KITCHEN_MARKER)}">
    <div class="counter-head"><p class="row-label">On the counter</p>${kitchen}</div>
    ${entries.length ? `<div class="scroller${serve && (hintNow?.target === "counter-treat" || hintNow?.target === "counter-drink") ? " has-arrow" : ""}" data-scroller="counter">${cards}</div>` : empty}
  </div>`;
}

function homeCounter() {
  if (!Object.values(state.stock || {}).some((count) => count > 0)) return "";
  return counterBoard({ serve: false });
}

function renderKitchen() {
  const k = ui.kitchen || blankKitchen();
  const hint = activeHint();
  let treatHinted = false;
  const treats = TREATS.map((treat) => {
    const locked = treat.unlockLevel > state.level;
    const on = k.treat === treat.id;
    const guide = !k.treat && !locked && !treatHinted;
    if (guide) treatHinted = true;
    const next = guide && hint?.target === "treat" ? " is-next" : "";
    return `<button type="button" class="choice ${on ? "is-on" : ""} ${locked ? "is-locked" : ""}${next}" data-act="pick-treat" data-id="${treat.id}" ${guide ? 'data-hint="treat"' : ""} aria-pressed="${on}">
      ${treatSvg(treat.id, "plain", 52)}
      <span class="name">${esc(treat.name)}</span>
      ${locked ? `<em>Lv ${treat.unlockLevel}</em>` : ""}
    </button>`;
  }).join("");
  const toppingSource = k.treat ? toppingsFor(k.treat, state.level) : [];
  const toppings = toppingSource.map((top, index) => {
    const on = k.topping === top.id;
    const guide = !k.topping && index === 0;
    const next = guide && hint?.target === "topping" ? " is-next" : "";
    return `<button type="button" class="choice ${on ? "is-on" : ""}${next}" data-act="pick-topping" data-id="${top.id}" ${guide ? 'data-hint="topping"' : ""} aria-pressed="${on}">
      ${toppingSvg(top.id, 48)}
      <span class="name">${esc(top.name)}</span>
    </button>`;
  }).join("");
  let drinkHinted = false;
  const drinks = DRINKS.map((drink) => {
    const locked = drink.unlockLevel > state.level;
    const on = k.drink === drink.id;
    const guide = !k.drink && !locked && !drinkHinted;
    if (guide) drinkHinted = true;
    const next = guide && hint?.target === "drink" ? " is-next" : "";
    return `<button type="button" class="choice ${on ? "is-on" : ""} ${locked ? "is-locked" : ""}${next}" data-act="kitchen-drink" data-id="${drink.id}" ${guide ? 'data-hint="drink"' : ""} aria-pressed="${on}">
      ${drinkSvg(drink.id, 52)}
      <span class="name">${esc(drink.name)}</span>
    </button>`;
  }).join("");
  const steps = k.drink ? drinkSteps(k.drink, k.drink === "hot-chocolate" ? "marshmallow" : k.float) : [];
  const doneSips = k.sips || [];
  const required = k.drink ? requiredDrinkSteps(k.drink, k.float) : [];
  const nextSip = required[doneSips.length];
  const sipButtons = steps.map((step) => {
    const done = doneSips.includes(step.id);
    const current = step.id === nextSip?.id;
    const fresh = ui.freshSip === step.id ? " is-fresh" : "";
    return `<button type="button" class="btn sip-step ${done ? "is-done" : ""}${current && hint?.target === "sip" ? " is-next" : ""}${fresh}" data-act="sip" data-id="${step.id}" ${current ? 'data-hint="sip"' : ""} aria-pressed="${done}">
      ${sipSvg(step.id, 56)}
      <span class="name">${esc(step.name)}</span>
    </button>`;
  }).join("");
  const readyTreat = k.mode === "treat" && k.treat && k.topping;
  const readyDrink = k.mode === "drink" && k.drink && required.length > 0 && required.every((step, index) => doneSips[index] === step.id);
  const preview = readyTreat
    ? treatSvg(k.treat, k.topping, 78)
    : (k.drink && doneSips.length ? drinkSvg(k.drink, 72, k.float) : emptyPlateSvg(78));
  const previewName = readyTreat
    ? stockLabel(treatStockKey(k.treat, k.topping))
    : (k.drink ? stockLabel(drinkStockKey(k.drink, k.float)) : "Your tray");
  return `<section class="screen sub" data-screen="kitchen" data-marker="${esc(KITCHEN_MARKER)}">
    <header class="topbar">${textBtn("back", "Back", "", "", "back")}<h2>Kitchen</h2><span class="pill">${money(state.coins)}</span></header>
    <p class="lead">Make a treat or a drink, then put it on the counter.</p>
    ${counterBoard({ serve: false })}
    ${k.mode ? textBtn("kitchen-reset", "Pick something else", "btn-quiet") : ""}
    ${k.mode ? "" : `<div class="kitchen-picks">
      ${textBtn("kitchen-mode", "Make a treat", "btn-go", "treat", "kitchen-treats")}
      ${textBtn("kitchen-mode", "Make a drink", "", "drink")}
    </div>`}
    ${k.mode === "treat" ? `<p class="row-label">Treats</p><div class="scroller" data-scroller="kitchen-treats">${treats}</div>` : ""}
    ${k.mode === "treat" && k.treat ? `<p class="row-label">Topping</p><div class="scroller" data-scroller="kitchen-toppings">${toppings}</div>` : ""}
    ${k.mode === "drink" ? `<p class="row-label">Drinks</p><div class="scroller" data-scroller="kitchen-drinks">${drinks}</div>` : ""}
    ${k.mode === "drink" && steps.length ? `<p class="row-label">Make the ${esc(getDrink(k.drink)?.name || "drink")}</p><div class="sip-row" data-scroller="kitchen-sips">${sipButtons}</div>` : ""}
    ${k.mode ? `<div class="plate-row">
      <div class="plate">${preview}</div>
      <div><strong>${esc(previewName)}</strong><span>${readyTreat || readyDrink ? "Ready for the counter" : "Keep tapping"}</span></div>
    </div>` : ""}
    ${k.mode ? textBtn("kitchen-put", "Put on the counter", "btn-go", "", "counter-put") : ""}
    ${pantryHtml()}
    ${textBtn("shop", "Shop", "", "", "shop")}
  </section>`;
}

function renderHome() {
  const timeUp = seasonTimeUp(state.season);
  const inSeason = !!state.season && !timeUp;
  const lead = timeUp
    ? "Your Selling Season is full. A new unlock is waiting!"
    : inSeason
      ? `Welcome back, ${nameOf()}! Your minutes are still saved.`
      : `Hi, ${nameOf()}! The bakery is open.`;
  const primary = timeUp
    ? textBtn("claim", "See my unlock", "btn-go", "", "claim")
    : inSeason
      ? textBtn("continue", "Continue Selling Season", "btn-go", "", "continue")
      : textBtn("start", "Start Selling Season", "btn-go", "", "start");
  const menu = TREATS.map((treat) => {
    const locked = treat.unlockLevel > state.level;
    return `<button type="button" class="choice ${locked ? "is-locked" : ""}" data-act="preview-treat" data-id="${treat.id}">
      ${treatSvg(treat.id, sampleTopping(treat.id), 64)}
      <span class="name">${esc(treat.name)}</span>
      <em>${locked ? `Level ${treat.unlockLevel}` : "Ready"}</em>
    </button>`;
  }).join("");
  return `<section class="screen home" data-screen="home">
    <div class="hero">
      ${bakerySvg(state)}
      <div class="logo-badge" data-logo="${esc(state.logo?.kind || "treat")}:${esc(state.logo?.id || "cupcake")}">${logoMarkup(state.logo, 112)}</div>
    </div>
    <h1>Pastries and more!</h1>
    <p class="tag" data-baker-name>Baker ${esc(nameOf())}</p>
    <p class="lead">${esc(lead)}</p>
    <div class="pills">
      <span class="pill">${money(state.coins)}</span>
      <span class="pill">Level ${state.level}</span>
      <span class="pill">${esc(badgeName(state.level))}</span>
    </div>
    ${seasonMeter("season-meter-home")}
    ${primary}
    <div class="btn-row">${textBtn("kitchen", "Kitchen", "btn-kitchen")}</div>
    ${homeCounter()}
    <p class="fine">Each Selling Season is ${esc(formatDuration(SEASON_PLAY_MS))} of baking. Close the game whenever you want. The minutes add up on this device.</p>
    <div class="btn-row">
      ${textBtn("shop", "Shop")}
      ${textBtn("recipes", "Recipes")}
      ${textBtn("orders", "Orders")}
    </div>
    <div class="btn-row">
      ${textBtn("howto", "How to play")}
      ${textBtn("settings", "Settings")}
      ${textBtn("music", "Music")}
    </div>
    <p class="next">${esc(nextUnlockText(state.level))}</p>
    <div class="scroller" data-scroller="home-menu">${menu}</div>
    <p class="fine">Best season ${money(state.stats.best)} · Baked ${state.stats.baked}</p>
  </section>`;
}

function renderPlay() {
  const season = state.season;
  const order = season.order;
  const customer = getCustomer(order.customer);
  const described = describeOrder(order);
  const plate = season.plate || { treat: null, topping: null };
  const line = ui.bubble || described.line;
  const canFill = canFillOrder(state);
  const hint = activeHint();
  const treats = TREATS.map((treat) => {
    const locked = treat.unlockLevel > state.level;
    const on = plate.treat === treat.id;
    const guide = treat.id === order.treat;
    const next = guide && hint?.target === "treat" ? " is-next" : "";
    return `<button type="button" class="choice ${on ? "is-on" : ""} ${locked ? "is-locked" : ""}${next}" data-act="pick-treat" data-id="${treat.id}" ${guide ? 'data-hint="treat"' : ""} aria-pressed="${on}">
      ${treatSvg(treat.id, "plain", 52)}
      <span class="name">${esc(treat.name)}</span>
      ${locked ? `<em>Lv ${treat.unlockLevel}</em>` : ""}
    </button>`;
  }).join("");
  const toppingSource = plate.treat ? toppingsFor(plate.treat, state.level) : TOPPINGS.filter((top) => top.unlockLevel <= state.level);
  const toppings = toppingSource.map((top) => {
    const on = plate.topping === top.id;
    const guide = top.id === order.topping;
    const next = guide && hint?.target === "topping" ? " is-next" : "";
    return `<button type="button" class="choice ${on ? "is-on" : ""}${next}" data-act="pick-topping" data-id="${top.id}" ${guide ? 'data-hint="topping"' : ""} aria-pressed="${on}">
      ${toppingSvg(top.id, 48)}
      <span class="name">${esc(top.name)}</span>
    </button>`;
  }).join("");
  const steps = order.drink ? drinkSteps(order.drink, order.float) : [];
  const doneSips = plate.sips || [];
  const nextSip = steps[doneSips.length];
  const sipButtons = steps.map((step, index) => {
    const done = index < doneSips.length;
    const current = step.id === nextSip?.id;
    const fresh = ui.freshSip === step.id ? " is-fresh" : "";
    return `<button type="button" class="btn sip-step ${done ? "is-done" : ""}${current && hint?.target === "sip" ? " is-next" : ""}${fresh}" data-act="sip" data-id="${step.id}" ${current ? 'data-hint="sip"' : ""} aria-pressed="${done}">
      ${sipSvg(step.id, 56)}
      <span class="name">${esc(step.name)}</span>
    </button>`;
  }).join("");
  const drinkReady = !order.drink || plate.drink === order.drink;
  const liveNeeds = plate.treat && plate.topping && drinkReady
    ? totalNeeds(
      plate.fromStockTreat ? null : plate.treat,
      plate.fromStockTreat ? null : plate.topping,
      order.qty,
      plate.fromStockDrink ? null : plate.drink,
      plate.fromStockDrink ? null : plate.float,
    )
    : null;
  const fromCounter = plate.fromStockTreat || plate.fromStockDrink;
  const needs = liveNeeds
    ? (describeNeeds(liveNeeds) || (fromCounter ? "From the counter" : "Ready to serve"))
    : (plate.treat && plate.topping && order.drink ? (nextSip?.hint || "Make their drink") : "Pick a treat and a topping");
  const missing = liveNeeds ? missingIngredients(state.pantry, liveNeeds) : [];
  const needNote = missing.length
    ? `Need ${missing.map((item) => `${item.short} ${item.name.toLowerCase()}`).join(", ")}`
    : needs;
  const special = season.special && season.special === order.treat ? `<em class="tag">Today's special ${money(4, 16)}</em>` : "";
  const vip = order.vip ? `<em class="tag tag-vip">VIP ${money(5, 16)}</em>` : "";
  const qty = order.qty === 2 ? `<em class="tag">Batch of 2</em>` : "";
  const timeBanner = ui.timeUp ? `<div class="timeup"><p>The season timer is full!</p><p>Finish this customer, or open your unlock.</p>${textBtn("claim", "See my unlock", "btn-go")}</div>` : "";
  const pause = ui.pause ? `<div class="overlay"><div class="sheet">
      <h2>Paused</h2>
      <p>The season clock is paused. Your minutes stay saved.</p>
      ${textBtn("resume", "Keep baking", "btn-go")}
      ${textBtn("kitchen", "Kitchen")}
      ${textBtn("shop", "Shop")}
      ${textBtn("orders", "Orders")}
      ${textBtn("recipes", "Recipes")}
      ${textBtn("howto", "How to play")}
      ${textBtn("settings", "Settings")}
      ${textBtn("help", "Tips")}
      ${textBtn("save-home", "Save and come back later", "btn-quiet")}
    </div></div>` : "";
  return `<section class="screen play" data-screen="play">
    <header class="hud" data-coins="${state.coins}" data-level="${state.level}" data-music-live="${ui.musicLive ? "1" : "0"}">
      <button type="button" class="icon-btn" data-act="pause" aria-label="Pause">II</button>
      <div class="hud-stat" data-hint="coins">${money(state.coins, 16)}</div>
      <div class="hud-stat" aria-label="Level ${state.level}">Lv ${state.level}</div>
      <div class="hud-stat season-earned" title="Earned this season">${money(season.earned, 16)}</div>
      <button type="button" class="icon-btn" data-act="music" aria-label="Music">♪</button>
    </header>
    ${seasonMeter()}
    <div class="play-grid">
      <div class="scene" data-order-treat="${esc(order.treat)}" data-order-topping="${esc(order.topping)}" data-order-drink="${esc(order.drink || "")}" data-order-float="${esc(order.float || "")}" data-order-qty="${order.qty}">
        ${bakerySvg(state)}
        <div class="bakery-door ${ui.phase === "entering" || ui.phase === "leaving" ? "is-open" : ""}" aria-hidden="true">
          <div class="door-frame"><div class="door-slab"><span class="door-glass"></span><span class="door-knob"></span></div></div>
        </div>
        <div class="actors">
          <div class="customer ${esc(ui.phase || "here")} ${ui.phase === "here" ? esc(ui.mood) : ""}" data-phase="${esc(ui.phase || "here")}">${customerSvg(customer, ui.mood)}</div>
          <div class="bubble">
            <div class="order-art ${order.drink ? "has-drink" : ""} ${hint?.target === "order" ? "is-next" : ""}" data-hint="order">
              ${treatSvg(order.treat, order.topping, 104)}
              ${order.drink ? drinkSvg(order.drink, 88, order.float) : ""}
            </div>
            <div>
              <p class="${line.length > 70 ? "longer" : line.length > 44 ? "long" : ""}">${esc(line)}</p>
              <small>${esc(customer.name)}</small>
              <span class="tags">${qty}${special}${vip}</span>
            </div>
            ${ui.floater !== "" && ui.floater != null && tutorialStep()?.id !== "clock" ? `<b class="floater">${money(ui.floater, 16)}</b>` : ""}
          </div>
        </div>
        <div class="patience" aria-label="How long the customer waits"><span data-patience></span></div>
      </div>
      <div class="dock">
        <div class="dock-main">
          ${timeBanner}
          ${ui.tutorial && !Object.values(state.stock || {}).some((count) => count > 0) ? "" : counterBoard({ serve: true })}
          <div class="plate-row">
            <div class="plate">
              ${plate.treat ? treatSvg(plate.treat, plate.topping || "plain", 78) : emptyPlateSvg(78)}
              ${plate.drink ? `<span class="sip">${drinkSvg(plate.drink, 56, plate.float)}</span>` : ""}
            </div>
            <div>
              <strong>${plate.treat ? esc(getTreat(plate.treat).name) : "Your tray"}</strong>
              <span>${plate.topping ? esc(getTopping(plate.topping).name) : "No topping yet"}</span>
              ${plate.drink ? `<span>${esc(getDrink(plate.drink).name)}</span>` : ""}
              <span class="${missing.length ? "need" : ""}">${esc(needNote)}</span>
            </div>
          </div>
          <div class="scroller" data-scroller="treats">${treats}</div>
          <div class="scroller" data-scroller="toppings">${toppings}</div>
          ${canFill ? "" : textBtn("let-go", "Let them go kindly", "btn-quiet wide")}
        </div>
        ${steps.length ? `<p class="row-label">Make the ${esc(getDrink(order.drink)?.name || "drink")}</p><div class="sip-row" data-scroller="sips">${sipButtons}</div>` : ""}
        ${pantryHtml()}
        <div class="serve-row">
          ${ui.tutorial ? "" : textBtn("clear", "Clear", "btn-ghost")}
          ${textBtn("serve", "Serve", "btn-go", "", "serve")}
          ${textBtn("shop", "Shop", "btn-ghost", "", "shop")}
        </div>
      </div>
    </div>
    ${pause}
  </section>`;
}

function renderShop() {
  const groups = [
    ["Ingredients", SHOP.filter((item) => item.kind === "ingredient")],
    ["Upgrades", SHOP.filter((item) => item.kind === "upgrade")],
    ["Decorations", SHOP.filter((item) => item.kind === "decor")],
  ];
  const cards = groups.map(([title, items]) => `
    <h3>${title}</h3>
    <div class="shop-grid">${items.map((item) => {
      const owned = (item.kind === "upgrade" && state.upgrades[item.id]) || (item.kind === "decor" && (state.decor[item.id] || (item.freeAt && state.level >= item.freeAt)));
      return `<button type="button" class="shop-card ${owned ? "is-owned" : ""}" data-act="buy" data-id="${item.id}">
        <span class="shop-emoji">${item.emoji}</span>
        <span class="shop-name">${esc(item.name)}</span>
        <span class="shop-desc">${esc(item.desc)}</span>
        <span class="shop-cost">${owned ? "Got it!" : money(item.cost)}</span>
      </button>`;
    }).join("")}</div>`).join("");
  const awnings = unlockedAwnings(state.level).concat(AWNINGS.filter((a) => a.unlockLevel > state.level));
  const awningCards = `<h3>Awnings</h3><div class="shop-grid">${awnings.map((awning) => {
    const locked = awning.unlockLevel > state.level;
    const on = state.awning === awning.id;
    return `<button type="button" class="shop-card ${on ? "is-owned" : ""}" data-act="awning" data-id="${awning.id}">
      <span class="swatch" style="background:linear-gradient(90deg, ${awning.a} 50%, ${awning.b} 50%)"></span>
      <span class="shop-name">${esc(awning.name)}</span>
      <span class="shop-cost">${locked ? `Level ${awning.unlockLevel}` : on ? "On the bakery" : "Use this"}</span>
    </button>`;
  }).join("")}</div>`;
  const banner = ui.timeUp ? `<div class="timeup"><p>The season timer is full!</p>${textBtn("claim", "See my unlock", "btn-go")}</div>` : "";
  return `<section class="screen sub" data-screen="shop">
    <header class="topbar">${textBtn("back", "Back", "", "", "back")}<h2>Shop</h2><span class="pill">${money(state.coins)}</span></header>
    ${seasonMeter()}
    ${banner}
    ${pantryHtml()}
    ${cards}
    ${awningCards}
  </section>`;
}

function renderRecipes() {
  const blocks = TREATS.map((treat) => {
    const locked = treat.unlockLevel > state.level;
    const tops = treat.toppings.map((id) => getTopping(id)?.name).filter(Boolean);
    return `<article class="recipe ${locked ? "is-locked" : ""}">
      ${treatSvg(treat.id, treat.id === "pancakes" ? "syrup" : treat.id === "flan" ? "caramel" : "strawberry", 84)}
      <div>
        <h3>${esc(treat.name)} ${locked ? `<em>Level ${treat.unlockLevel}</em>` : ""}</h3>
        <p>${esc(describeNeeds(treat.needs))}</p>
        <p class="sub">Toppings: ${esc(tops.join(", "))}</p>
        <p class="sub">${money(treat.price)} plus ${money(2)} with a topping</p>
      </div>
    </article>`;
  }).join("");
  const drinkBlocks = DRINKS.map((drink) => {
    const locked = drink.unlockLevel > state.level;
    const needs = describeNeeds(drink.needs);
    return `<article class="recipe ${locked ? "is-locked" : ""}">
      ${drinkSvg(drink.id, 84)}
      <div>
        <h3>${esc(drink.name)} ${locked ? `<em>Level ${drink.unlockLevel}</em>` : ""}</h3>
        <p>${esc(needs || "Ready to pour")}</p>
        <p class="sub">${esc(drinkSteps(drink.id).map((step) => step.name).join(" → "))}</p>
        ${drink.id === "matcha" ? `<p class="sub">Add milk if you like.</p>` : ""}
        <p class="sub">${money(drink.price)}</p>
      </div>
    </article>`;
  }).join("");
  return `<section class="screen sub" data-screen="recipes">
    <header class="topbar">${textBtn("back", "Back", "", "", "back")}<h2>Recipes</h2></header>
    ${blocks}
    <h2>Drinks</h2>
    ${drinkBlocks}
  </section>`;
}

function renderSettings() {
  return `<section class="screen sub" data-screen="settings">
    <header class="topbar">${textBtn("back", "Back", "", "", "back")}<h2>Settings</h2></header>
    <label class="name-label" for="baker-name">Baker name</label>
    <input id="baker-name" class="name-field" maxlength="${BAKER_NAME_LIMIT}" autocomplete="off" enterkeyhint="done" value="${esc(state.bakerName && String(state.bakerName).trim() ? nameOf() : "")}" placeholder="Madison">
    <p class="fine">Up to ${BAKER_NAME_LIMIT} letters. This name is on your bakery.</p>
    ${textBtn("save-name", "Save name", "btn-go")}
    <p class="name-label">Tutorial</p>
    <p class="fine">On shows the tapping tips. Off lets you bake right away.</p>
    <div class="btn-row">
      ${textBtn("tutorial-on", "On", state.tutorialOn ? "btn-go" : "")}
      ${textBtn("tutorial-off", "Off", state.tutorialOn ? "" : "btn-go")}
    </div>
    <p class="name-label">Next arrow</p>
    <p class="fine">On shows a soft arrow on the next tap. Off hides it.</p>
    <div class="btn-row">
      ${textBtn("guide-on", "On", state.guideOn === false ? "" : "btn-go")}
      ${textBtn("guide-off", "Off", state.guideOn === false ? "btn-go" : "")}
    </div>
    <p class="name-label">Logo</p>
    <p class="fine">This picture sits on the home screen.</p>
    <div class="logo-grid">${LOGOS.map((item) => {
      const on = state.logo?.kind === item.kind && state.logo?.id === item.id;
      return `<button type="button" class="choice ${on ? "is-on" : ""}" data-act="pick-logo" data-id="${item.kind}:${item.id}" aria-pressed="${on}">
        ${item.kind === "drink" ? drinkSvg(item.id, 56) : treatSvg(item.id, sampleTopping(item.id), 56)}
        <span class="name">${esc(item.name)}</span>
      </button>`;
    }).join("")}</div>
    ${textBtn("home-screen", "Put this on my Home Screen", "btn-go")}
    <p class="fine">Opens a page for this picture. Delete the old icon, then tap Share, then Add to Home Screen.</p>
  </section>`;
}

function renderHelp() {
  const reset = ui.confirmReset
    ? `<div class="sheet inset">${textBtn("reset", "Yes, start over", "btn-go")}${textBtn("cancel-reset", "Keep my bakery")}</div>`
    : textBtn("ask-reset", "Start over", "btn-quiet");
  return `<section class="screen sub" data-screen="help">
    <header class="topbar">${textBtn("back", "Back", "", "", "back")}<h2>How to play</h2></header>
    <ol class="steps">
      <li><b>1.</b> Read the customer's bubble. The picture is the order.</li>
      <li><b>2.</b> Tap that treat, then the topping. If they want a drink, tap each step in order. A wrong tap just shows what is next. Then tap Serve.</li>
      <li><b>3.</b> A happy customer pays ${coinSvg(22)} Ingredients stay if the order is wrong.</li>
      <li><b>4.</b> A Selling Season is ${esc(formatDuration(SEASON_PLAY_MS))} of baking and shopping. Leave whenever you want. The minutes are saved, and they add up.</li>
      <li><b>5.</b> When the season timer fills, you unlock something new. The bakery never closes.</li>
      <li><b>6.</b> Orders are calm mail requests. There is no timer. Make each item, put it in the box, close it, pick a ribbon, and tap Ship. The sticker uses your baker name. The Selling Season clock waits while Orders is open.</li>
      <li><b>7.</b> The Kitchen is where you make treats and drinks ahead of time. Tap Put on the counter. During a Selling Season, tap the matching one on the counter to serve it. You can still make the order fresh if the counter is empty. The season clock waits while the Kitchen is open.</li>
    </ol>
    ${textBtn("howto", "Show me how", "btn-go")}
    ${textBtn("howto-card", "Show the steps")}
    <p class="fine">On an iPhone or iPad, tap Share, then Add to Home Screen.</p>
    <h3>Start over</h3>
    <p class="fine">This clears your ${coinSvg(18)}, ingredients, the season timer, and level.</p>
    ${reset}
  </section>`;
}

function renderResults() {
  const result = ui.results || { earned: 0, played: 0, toLevel: state.level, unlocks: [] };
  const pictures = (result.unlocks || []).filter((item) => item.kind === "treat").map((item) => treatSvg(item.id, item.id === "flan" ? "caramel" : "strawberry", 120)).join("");
  const lines = (result.unlocks || []).map((item) => `<li>${esc(item.text)}</li>`).join("");
  const confetti = Array.from({ length: 16 }, (_, i) => `<i style="left:${(i * 6.2) % 100}%; background:${["#ff7aa2", "#ffd166", "#7ddebe", "#8ec8ff", "#c9b6ff"][i % 5]}; animation-delay:${(i % 6) * 0.05}s"></i>`).join("");
  return `<section class="screen results" data-screen="results" data-met="1">
    <div class="confetti" aria-hidden="true">${confetti}</div>
    <p class="tag">Season complete</p>
    <h1>Level ${result.toLevel}!</h1>
    <p class="lead">You played ${esc(formatDuration(result.played || SEASON_PLAY_MS))} and earned ${money(result.earned)}.</p>
    <div class="unlock-art">${pictures || bakerySvg(state)}</div>
    <h2>New this season</h2>
    <ul class="unlocks">${lines}</ul>
    ${textBtn("home", "Back to the bakery", "btn-go", "", "home")}
  </section>`;
}

function showHowTo() {
  if (ui.tutorial || ui.seasonName || ui.homeHelp || showWhatsNew()) return false;
  return !!ui.howTo || !state.howToSeen;
}

function howToCard() {
  if (!showHowTo()) return "";
  return `<div class="overlay how-to" role="dialog" aria-label="How to play">
    <div class="sheet">
      <p class="tag">How to play</p>
      <h2>Four easy steps</h2>
      <ol class="whats-lines">
        <li><b>1.</b> Read the order. The picture shows it.</li>
        <li><b>2.</b> Tap that treat, then the topping. Drinks are one tap at a time.</li>
        <li><b>3.</b> Tap Serve. In Orders, box it, close it, and tap Ship.</li>
        <li><b>4.</b> A soft arrow shows the next tap. You can turn the arrow off in Settings.</li>
      </ol>
      ${textBtn("howto-done", "Let's bake!", "btn-go")}
      ${textBtn("howto-skip", "Skip", "btn-quiet")}
    </div>
  </div>`;
}

function seasonNameCard() {
  if (!ui.seasonName) return "";
  return `<div class="overlay season-name" role="dialog" aria-label="Baker name">
    <div class="sheet">
      <p class="tag">New Selling Season</p>
      <h2>What is your name?</h2>
      <p>This is the name on your bakery sticker.</p>
      <label class="name-label" for="season-name">Baker name</label>
      <input id="season-name" class="name-field" maxlength="${BAKER_NAME_LIMIT}" autocomplete="off" enterkeyhint="done" value="${esc(nameOf())}">
      ${textBtn("season-name-save", "Save my name", "btn-go")}
      ${textBtn("season-name-keep", "Keep my name", "btn-quiet")}
    </div>
  </div>`;
}

function whatsNewCard() {
  const update = currentUpdate();
  if (!showWhatsNew() || !update) return "";
  const lines = update.lines.map((line) => `<li>${esc(line)}</li>`).join("");
  return `<div class="overlay whats-new" role="dialog" aria-label="What's New">
    <div class="sheet">
      <p class="tag">A new bake</p>
      <h2>What's New!</h2>
      <ul class="whats-lines">${lines}</ul>
      ${textBtn("whats-new-close", "Yay, let's bake!", "btn-go")}
    </div>
  </div>`;
}

function render() {
  if (tutorialStep()?.waitFor === "sip" && state.season?.order?.drink && state.season.plate?.drink === state.season.order.drink) {
    nextTutorial();
  }
  const prev = document.querySelector(".screen");
  const prevName = prev?.dataset.screen;
  const top = prev?.scrollTop || 0;
  const lefts = {};
  document.querySelectorAll("[data-scroller]").forEach((el) => {
    lefts[el.dataset.scroller] = el.scrollLeft;
  });
  const screen = state.season && ui.screen === "play" ? renderPlay()
    : ui.screen === "orders" ? renderOrders()
    : ui.screen === "kitchen" ? renderKitchen()
    : ui.screen === "shop" ? renderShop()
    : ui.screen === "recipes" ? renderRecipes()
    : ui.screen === "settings" ? renderSettings()
    : ui.screen === "help" ? renderHelp()
    : ui.screen === "results" ? renderResults()
    : renderHome();
  const toastHtml = ui.toast ? `<div class="toast" role="status">${ui.toastHtml ? ui.toast : esc(ui.toast)}</div>` : "";
  const homeHelp = ui.homeHelp ? `<div class="overlay home-help"><div class="sheet">
      <h2>Put this on your Home Screen</h2>
      ${logoMarkup(state.logo, 88)}
      <p>1. Delete the old icon.</p>
      <p>2. Tap Share. It looks like a square with an arrow.</p>
      <p>3. Tap Add to Home Screen.</p>
      ${textBtn("home-help-done", "OK", "btn-go")}
    </div></div>` : "";
  app.innerHTML = screen + hintBox() + musicSheet() + toastHtml + homeHelp + whatsNewCard() + howToCard() + seasonNameCard();
  const next = document.querySelector(".screen");
  if (next && next.dataset.screen === prevName) next.scrollTop = top;
  document.querySelectorAll("[data-scroller]").forEach((el) => {
    if (lefts[el.dataset.scroller]) el.scrollLeft = lefts[el.dataset.scroller];
  });
  paintPatience();
  paintClock();
  placeHand();
}

function unlockAudio(event) {
  const btn = event.target?.closest?.("[data-act]");
  const act = btn?.dataset.act || "";
  const id = btn?.dataset.id || "";
  if (act === "music-pick" && id && id !== "off") {
    player.setMuted(false);
    player.setVolume(state.musicVolume || "medium");
    player.start(id);
    return;
  }
  if (act === "music-mute" && state.musicMuted && state.music && state.music !== "off") {
    player.setMuted(false);
    player.setVolume(state.musicVolume || "medium");
    if (ui.musicLive) player.resumeIfWanted();
    else player.start(state.music);
    return;
  }
  if (ui.musicLive && state.music && state.music !== "off" && !state.musicMuted) player.resumeIfWanted();
}

app.addEventListener("pointerdown", (event) => {
  ui.lastInput = performance.now();
  unlockAudio(event);
  if (!ui.idleHint || event.target.closest(".guide-arrow")) return;
  ui.idleHint = null;
  document.querySelector(".guide-arrow")?.remove();
  document.querySelectorAll(".is-next").forEach((el) => el.classList.remove("is-next"));
});
document.addEventListener("touchend", unlockAudio, { passive: true });

app.addEventListener("input", (event) => {
  if (event.target.id !== "baker-name") return;
  state = { ...state, bakerName: String(event.target.value || "").slice(0, BAKER_NAME_LIMIT) };
  save(state);
});

app.addEventListener("click", (event) => {
  const btn = event.target.closest("[data-act]");
  if (!btn) return;
  handle(btn.dataset.act, btn.dataset.id || "");
});

function wakeMusic() {
  ui.lastNow = performance.now();
  if (ui.musicLive && state.music && state.music !== "off" && !state.musicMuted) player.resumeIfWanted();
}

document.addEventListener("visibilitychange", () => {
  if (document.hidden) {
    player.prepareForBackground();
    save(state);
  } else wakeMusic();
});
window.addEventListener("pageshow", wakeMusic);
window.addEventListener("focus", wakeMusic);
window.addEventListener("pagehide", () => save(state));

state = load();
if (!Array.isArray(state.mail) || state.mail.length !== 3) {
  state = { ...state, mail: normalizeMail(state.mail, state) };
}
applyTabIcon(state.logo);
ui.timeUp = seasonTimeUp(state.season);
ui.whatsNew = state.seenVersion !== GAME_VERSION;
ui.lastInput = performance.now();
player.setMuted(state.musicMuted);
player.setVolume(state.musicVolume || "medium");
player.setEffects(state.sfx !== false);
render();
requestAnimationFrame(frame);
