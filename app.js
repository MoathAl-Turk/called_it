// ==========================================
// STATE
// ==========================================
const testMode = firebaseConfig.apiKey.startsWith("PASTE");

let store = null;        // saves and loads games (Firebase, or this browser in test mode)
let user = null;         // who is signed in
let games = null;        // this user's games (null = still loading)
let lastPoints = {};     // used to animate only the newest point

const page = document.getElementById("page");
const account = document.getElementById("account");


// ==========================================
// SMALL HELPERS
// ==========================================

// Builds an HTML element. Text is always added as plain text, never as HTML,
// so nobody can type code into a name or a prediction and have it run.
function el(tag, props = {}, ...children) {
    const node = document.createElement(tag);
    for (const [key, value] of Object.entries(props)) {
        if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
        else if (value !== false) node.setAttribute(key, value);
    }
    node.append(...children.filter(child => child !== null));
    return node;
}

function newId() {
    return "x" + Math.random().toString(36).slice(2, 10);
}

function plural(count, word) {
    return `${count} ${word}${count === 1 ? "" : "s"}`;
}

let messageTimer;
function showMessage(text) {
    const box = document.getElementById("message");
    box.textContent = text;
    box.hidden = false;
    clearTimeout(messageTimer);
    messageTimer = setTimeout(() => { box.hidden = true; }, 5000);
}

// People and predictions are saved as objects, this turns them into a list in the order they were added
function toList(object) {
    return Object.entries(object || {})
        .map(([id, data]) => ({ id, ...data }))
        .sort((a, b) => a.addedAt - b.addedAt);
}

function pointsOf(person) {
    return toList(person.predictions).reduce((sum, p) => sum + p.hits, 0);
}


// ==========================================
// SAVING: FIREBASE
// ==========================================
async function firebaseStore() {
    const base = "https://www.gstatic.com/firebasejs/10.7.1/";
    const { initializeApp } = await import(base + "firebase-app.js");
    const { getAuth, GoogleAuthProvider, signInWithPopup, onAuthStateChanged, signOut } = await import(base + "firebase-auth.js");
    const { getFirestore, collection, doc, setDoc, updateDoc, deleteDoc, deleteField, increment, onSnapshot, query, where } = await import(base + "firebase-firestore.js");

    const app = initializeApp(firebaseConfig);
    const auth = getAuth(app);
    const db = getFirestore(app);
    let stopListening = null;

    return {
        start() {
            onAuthStateChanged(auth, (newUser) => {
                if (stopListening) stopListening();
                stopListening = null;
                user = newUser;
                games = null;
                render();
                if (!user) return;

                // Only ask for games that belong to this user
                const myGames = query(collection(db, "games"), where("ownerId", "==", user.uid));
                stopListening = onSnapshot(myGames, (snapshot) => {
                    games = snapshot.docs.map(d => ({ id: d.id, ...d.data() }));
                    render();
                }, (error) => {
                    console.error(error);
                    games = games || [];
                    render();
                    showMessage("Couldn't load your games. Check that the Firestore rules are published.");
                });
            });
        },
        signIn: () => signInWithPopup(auth, new GoogleAuthProvider()),
        signOut: () => signOut(auth),
        create(game) {
            const ref = doc(collection(db, "games"));
            return { id: ref.id, saved: setDoc(ref, game) };
        },
        // changes looks like { "people.abc.name": "Sara" }.
        // null means delete that part, and { add: 1 } means add 1 to the number that is saved.
        update(id, changes) {
            const ready = {};
            for (const [path, value] of Object.entries(changes)) {
                if (value === null) ready[path] = deleteField();
                else if (value.add) ready[path] = increment(value.add);
                else ready[path] = value;
            }
            return updateDoc(doc(db, "games", id), ready);
        },
        remove: (id) => deleteDoc(doc(db, "games", id))
    };
}


// ==========================================
// SAVING: TEST MODE (this browser only)
// ==========================================
function testStore() {
    const KEY = "called-it-test-games";
    let saved = [];
    try { saved = JSON.parse(localStorage.getItem(KEY)) || []; } catch { /* nothing saved yet */ }

    function changed() {
        try { localStorage.setItem(KEY, JSON.stringify(saved)); } catch { /* storage is blocked */ }
        setTimeout(() => {
            games = structuredClone(saved);
            render();
        });
    }

    return {
        start() { render(); },
        async signIn() { user = { uid: "test", displayName: "Test player" }; changed(); },
        async signOut() { user = null; render(); },
        create(game) {
            const id = newId();
            saved.push({ id, ...structuredClone(game) });
            changed();
            return { id, saved: Promise.resolve() };
        },
        async update(id, changes) {
            const game = saved.find(g => g.id === id);
            for (const [path, value] of Object.entries(changes)) {
                const parts = path.split(".");
                const last = parts.pop();
                const target = parts.reduce((obj, part) => obj[part] ??= {}, game);
                if (value === null) delete target[last];
                else if (value.add) target[last] += value.add;
                else target[last] = structuredClone(value);
            }
            changed();
        },
        async remove(id) { saved = saved.filter(g => g.id !== id); changed(); }
    };
}


// ==========================================
// ACTIONS
// ==========================================
async function signIn() {
    try {
        await store.signIn();
    } catch (error) {
        console.error(error);
        if (error.code === "auth/popup-closed-by-user" || error.code === "auth/cancelled-popup-request") return;
        if (error.code === "auth/unauthorized-domain") {
            showMessage("Add this website under Authentication > Settings > Authorized domains in Firebase.");
        } else if (error.code === "auth/popup-blocked") {
            showMessage("Your browser blocked the sign-in window. Allow pop-ups for this site and try again.");
        } else {
            showMessage("Sign-in didn't work. Check your connection and try again.");
        }
    }
}

function couldNotSave(error) {
    console.error(error);
    showMessage("That change wasn't saved. Check your connection and try again.");
}

function save(gameId, changes) {
    store.update(gameId, changes).catch(couldNotSave);
}

function createGame(name) {
    const { id, saved } = store.create({
        ownerId: user.uid,
        name,
        challenges: {},
        people: {},
        createdAt: Date.now()
    });
    saved.catch(couldNotSave);
    location.hash = id;
}

function deleteGame(game) {
    if (!confirm(`Delete "${game.name}"? You can't undo this.`)) return;
    store.remove(game.id).catch(couldNotSave);
}

function addPerson(game, name) {
    if (Object.keys(game.people).length >= 20) return showMessage("A game can have up to 20 people.");
    save(game.id, { [`people.${newId()}`]: { name, addedAt: Date.now(), predictions: {} } });
}

function removePerson(game, person) {
    if (!confirm(`Remove ${person.name} and all their points?`)) return;
    save(game.id, { [`people.${person.id}`]: null });
}

function addPrediction(game, person, text) {
    save(game.id, { [`people.${person.id}.predictions.${newId()}`]: { text, hits: 0, addedAt: Date.now() } });
}

function removePrediction(game, person, prediction) {
    if (prediction.hits > 0 && !confirm(`Remove this and its ${plural(prediction.hits, "point")}?`)) return;
    save(game.id, { [`people.${person.id}.predictions.${prediction.id}`]: null });
}

// +1 when they did it, -1 to undo
function changeHits(game, person, prediction, amount) {
    if (prediction.hits + amount < 0) return;
    prediction.hits += amount;
    save(game.id, { [`people.${person.id}.predictions.${prediction.id}.hits`]: { add: amount } });
}

// The people with the most points right now (more than one if they are tied)
function leaders(game) {
    const people = toList(game.people);
    const points = Math.max(0, ...people.map(pointsOf));
    return { points, people: points > 0 ? people.filter(p => pointsOf(p) === points) : [] };
}

function addChallenge(game, text, lasts) {
    if (Object.keys(game.challenges || {}).length >= 20) return showMessage("A game can have up to 20 challenges.");
    save(game.id, { [`challenges.${newId()}`]: { text, lasts, who: "", startedAt: 0, doneAt: 0, addedAt: Date.now() } });
}

function changeChallenge(game, challenge, changes) {
    const paths = {};
    for (const [key, value] of Object.entries(changes)) paths[`challenges.${challenge.id}.${key}`] = value;
    save(game.id, paths);
}

// Starting the timer also locks in who does it, even if the points change later
function startChallenge(game, challenge) {
    const who = leaders(game).people.map(p => p.name).join(" & ");
    if (!who) return showMessage("Someone needs at least one point before a challenge can start.");
    changeChallenge(game, challenge, { who, startedAt: Date.now() });
}

function finishChallenge(game, challenge) {
    const who = challenge.who || leaders(game).people.map(p => p.name).join(" & ");
    changeChallenge(game, challenge, { who, doneAt: Date.now() });
}

function removeChallenge(game, challenge) {
    if (!confirm(`Delete the challenge "${challenge.text}"?`)) return;
    save(game.id, { [`challenges.${challenge.id}`]: null });
}

// Games made with the first version had one challenge saved as text. Move it to the new list.
const upgraded = new Set();
function upgradeOldGame(game) {
    if (!("challenge" in game) || upgraded.has(game.id)) return;
    upgraded.add(game.id);
    const changes = { challenge: null };
    if (game.challenge) {
        changes[`challenges.${newId()}`] = { text: game.challenge, lasts: 0, who: "", startedAt: 0, doneAt: 0, addedAt: Date.now() };
    }
    save(game.id, changes);
}


// ==========================================
// TIME
// ==========================================
const TIME_UNITS = { minutes: 60e3, hours: 3600e3, days: 86400e3, weeks: 7 * 86400e3 };

// 86400000 -> "1 day"
function duration(ms) {
    for (const [unit, size] of Object.entries(TIME_UNITS).reverse()) {
        if (ms % size === 0) return plural(ms / size, unit.slice(0, -1));
    }
    return "";
}

// More than a day: "6 days 4 h". Less: "3:05:09"
function countdown(ms) {
    const seconds = Math.max(0, Math.ceil(ms / 1000));
    const days = Math.floor(seconds / 86400);
    const hours = Math.floor(seconds / 3600) % 24;
    if (days > 0) return `${plural(days, "day")} ${hours} h`;
    const two = (n) => String(n).padStart(2, "0");
    return `${hours}:${two(Math.floor(seconds / 60) % 60)}:${two(seconds % 60)}`;
}

// Every second, update only the numbers. Redraw the page when a timer ends.
setInterval(() => {
    let ended = false;
    page.querySelectorAll("[data-ends]").forEach(node => {
        const left = node.dataset.ends - Date.now();
        node.textContent = countdown(left);
        if (left <= 0) ended = true;
    });
    if (ended) render();
}, 1000);


// ==========================================
// PIECES OF THE PAGE
// ==========================================

// Draws points as tally marks, in groups of five
function tally(points, animateLast) {
    const box = el("div", { class: "tally", "aria-hidden": "true" });
    for (let start = 0; start < points; start += 5) {
        const count = Math.min(5, points - start);
        const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
        svg.setAttribute("viewBox", "0 0 50 44");
        for (let i = 0; i < count; i++) {
            const line = document.createElementNS("http://www.w3.org/2000/svg", "path");
            const x = 9 + i * 10;
            line.setAttribute("d", i === 4 ? "M2 33 L47 11" : `M${x + (i % 2)} 4 L${x - 1} 40`);
            line.setAttribute("pathLength", "1");
            if (animateLast && start + i === points - 1) line.setAttribute("class", "new");
            svg.append(line);
        }
        box.append(svg);
    }
    return box;
}

// A text box with a button, used to add games, people and predictions
function addForm({ key, label, placeholder, button, maxlength, onadd }) {
    const input = el("input", {
        "data-key": key, "data-draft": "", "aria-label": label,
        placeholder, maxlength, dir: "auto", autocomplete: "off"
    });
    return el("form", {
        class: "add-form",
        onsubmit: (e) => {
            e.preventDefault();
            const text = input.value.trim();
            if (!text) return input.focus();
            input.value = "";
            onadd(text);
        }
    }, input, el("button", { type: "submit" }, button));
}

// A text box that saves by itself shortly after you stop typing
function editable(tag, { value, required, onsave, ...props }) {
    const input = el(tag, { dir: "auto", autocomplete: "off", ...props });
    input.value = value;
    let timer;
    const saveNow = () => {
        clearTimeout(timer);
        const text = input.value.trim();
        if (text === value || (required && !text)) return;
        onsave(text);
    };
    input.addEventListener("input", () => { clearTimeout(timer); timer = setTimeout(saveNow, 600); });
    input.addEventListener("change", () => {
        if (required && !input.value.trim()) input.value = value;
        saveNow();
    });
    input.addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); input.blur(); } });
    return input;
}


// ==========================================
// PAGE 1: WELCOME (signed out)
// ==========================================
function welcomePage() {
    return el("div", { class: "by-the-lake" },
        el("div", { class: "sign welcome" },
            el("h1", {}, "You knew they were going to do that"),
            el("p", {}, "Write down what each friend always does. Every time they do it, they get a point. Whoever has the most points does the challenges."),
            el("button", { type: "button", class: "big", onclick: signIn }, testMode ? "Try it in test mode" : "Sign in with Google")
        ),
        el("p", { class: "hint" }, "Tap the water to skip a stone")
    );
}


// ==========================================
// PAGE 2: LIST OF GAMES
// ==========================================
function gamesPage() {
    const list = [...games].sort((a, b) => b.createdAt - a.createdAt);
    return el("div", { class: "by-the-lake" }, el("div", { class: "sign games" },
        el("h1", {}, "Your games"),
        addForm({
            key: "new-game", label: "Name of the new game", placeholder: "Input your challenge",
            button: "Start game", maxlength: 60, onadd: createGame
        }),
        list.length === 0
            ? el("p", { class: "empty" }, "No games yet. Give your first one a name and start it.")
            : el("ul", {}, ...list.map(game => {
                const names = toList(game.people).map(p => p.name).join(", ");
                return el("li", {},
                    el("a", { href: "#" + game.id },
                        el("strong", { dir: "auto" }, game.name),
                        el("span", { dir: "auto" }, names || "Nobody added yet")),
                    el("button", { type: "button", class: "quiet", "aria-label": `Delete ${game.name}`, onclick: () => deleteGame(game) }, "Delete")
                );
            }))
    ));
}


// ==========================================
// PAGE 3: ONE GAME
// ==========================================
function personColumn(game, person, isTop) {
    const points = pointsOf(person);
    const gotPoint = person.id in lastPoints && points > lastPoints[person.id];
    lastPoints[person.id] = points;

    return el("section", { class: isTop ? "person top-person" : "person" },
        el("div", { class: "person-head" },
            editable("input", {
                class: "person-name", "data-key": "name-" + person.id, "aria-label": "Name",
                value: person.name, maxlength: 30, required: true,
                onsave: (name) => save(game.id, { [`people.${person.id}.name`]: name })
            }),
            el("button", { type: "button", class: "quiet", "aria-label": `Remove ${person.name}`, onclick: () => removePerson(game, person) }, "Remove")
        ),
        el("div", { class: "score" },
            tally(points, gotPoint),
            el("span", {}, plural(points, "point"))
        ),
        ...toList(person.predictions).map(prediction =>
            el("div", { class: "prediction" },
                el("p", { dir: "auto" }, prediction.text),
                el("div", { class: "actions" },
                    el("button", {
                        type: "button", class: "did", "data-key": "did-" + prediction.id,
                        onclick: () => changeHits(game, person, prediction, 1)
                    }, "Did it"),
                    prediction.hits > 0 ? el("span", {}, prediction.hits === 1 ? "once" : `${prediction.hits} times`) : null,
                    prediction.hits > 0 ? el("button", { type: "button", class: "quiet", "data-key": "undo-" + prediction.id, onclick: () => changeHits(game, person, prediction, -1) }, "Undo") : null,
                    el("button", { type: "button", class: "quiet delete", onclick: () => removePrediction(game, person, prediction) }, "Delete")
                )
            )
        ),
        addForm({
            key: "predict-" + person.id, label: `What will ${person.name} do?`, placeholder: "What will they do?",
            button: "Add", maxlength: 120, onadd: (text) => addPrediction(game, person, text)
        })
    );
}

// The sentence that says who has to do the challenges right now
function whoDoesIt(top, challengeCount) {
    if (top.points === 0) return el("p", { class: "who" }, "Nobody has points yet");
    const names = [];
    top.people.forEach((person, i) => {
        if (i > 0) names.push(i === top.people.length - 1 ? " and " : ", ");
        names.push(el("bdi", {}, person.name));
    });
    const what = challengeCount === 2 ? "both challenges" : challengeCount > 2 ? `all ${challengeCount} challenges` : "the challenge";
    const ending = top.people.length === 1
        ? ` does ${what}, with ${plural(top.points, "point")}`
        : ` are tied on ${plural(top.points, "point")}`;
    return el("p", { class: "who" }, ...names, ending);
}

function challengeForm(game) {
    const text = el("input", {
        "data-key": "new-challenge", "data-draft": "", "aria-label": "New challenge", class: "challenge-text",
        placeholder: "Write what you all agreed on", maxlength: 200, dir: "auto", autocomplete: "off"
    });
    const amount = el("input", {
        "data-key": "new-challenge-amount", "data-draft": "", "aria-label": "How long",
        type: "number", min: 1, max: 99, value: 1, required: ""
    });
    const unit = el("select", { "data-key": "new-challenge-unit", "data-draft": "", "aria-label": "Unit of time" },
        ...Object.keys(TIME_UNITS).map(name => el("option", { value: name, selected: name === "days" }, name)),
        el("option", { value: "none" }, "no time limit"));
    unit.addEventListener("change", () => { amount.disabled = unit.value === "none"; });

    return el("form", {
        class: "challenge-form",
        onsubmit: (e) => {
            e.preventDefault();
            const value = text.value.trim();
            if (!value) return text.focus();
            const lasts = unit.value === "none" ? 0 : Math.round(amount.value) * TIME_UNITS[unit.value];
            text.value = "";
            addChallenge(game, value, lasts);
        }
    }, text, el("div", { class: "how-long" }, amount, unit), el("button", { type: "submit" }, "Add challenge"));
}

function challengeItem(game, challenge) {
    const endsAt = challenge.startedAt + challenge.lasts;
    const running = challenge.startedAt > 0 && !challenge.doneAt;
    const timeUp = running && endsAt <= Date.now();
    const button = (text, onclick, quiet = true) => el("button", { type: "button", class: quiet ? "quiet" : "", onclick }, text);
    const who = () => el("bdi", {}, challenge.who);

    let status, actions;
    if (challenge.doneAt) {
        status = challenge.who ? ["Done by ", who()] : ["Done"];
        actions = [button("Not done", () => changeChallenge(game, challenge, { doneAt: 0 }))];
    } else if (timeUp) {
        status = [el("strong", {}, "Time's up"), " for ", who()];
        actions = [button("They did it", () => finishChallenge(game, challenge), false), button("Reset timer", () => changeChallenge(game, challenge, { who: "", startedAt: 0 }))];
    } else if (running) {
        const ends = new Date(endsAt).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
        status = [who(), " has ", el("strong", { class: "clock", "data-ends": endsAt }, countdown(endsAt - Date.now())), ` left, until ${ends}`];
        actions = [button("They did it", () => finishChallenge(game, challenge), false), button("Reset timer", () => changeChallenge(game, challenge, { who: "", startedAt: 0 }))];
    } else if (challenge.lasts) {
        status = [`${duration(challenge.lasts)} to do it`];
        actions = [button("Start timer", () => startChallenge(game, challenge), false)];
    } else {
        status = ["No time limit"];
        actions = [button("They did it", () => finishChallenge(game, challenge), false)];
    }

    return el("li", { class: challenge.doneAt ? "done" : timeUp ? "time-up" : "" },
        el("div", {},
            el("p", { class: "challenge-name", dir: "auto" }, challenge.text),
            el("p", { class: "challenge-status" }, ...status)
        ),
        el("div", { class: "actions" }, ...actions, button("Delete", () => removeChallenge(game, challenge)))
    );
}

function gamePage(game) {
    const people = toList(game.people);
    const top = leaders(game);
    // Unfinished challenges first
    const challenges = toList(game.challenges).sort((a, b) => (a.doneAt > 0) - (b.doneAt > 0));
    const unfinished = challenges.filter(c => !c.doneAt).length;

    return el("div", { class: "game" },
        el("div", { class: "game-head" },
            el("a", { href: "#" }, "All games"),
            editable("input", {
                class: "game-name", "data-key": "game-name", "aria-label": "Game name",
                value: game.name, maxlength: 60, required: true,
                onsave: (name) => save(game.id, { name })
            }),
            addForm({
                key: "new-person", label: "Name of the person to add", placeholder: "Friend's name",
                button: "Add person", maxlength: 30, onadd: (name) => addPerson(game, name)
            })
        ),
        people.length === 0
            ? el("p", { class: "empty" }, "Add the first person, then write the things you think they'll do.")
            : el("div", { class: "people" }, ...people.map(p => personColumn(game, p, top.people.some(t => t.id === p.id)))),
        el("div", { class: "who-bar" }, whoDoesIt(top, unfinished)),
        el("section", { class: "challenges" },
            el("h2", {}, "Challenges"),
            challengeForm(game),
            challenges.length === 0
                ? el("p", { class: "none-yet" }, "No challenges yet. Add as many as you want, each with its own time.")
                : el("ul", {}, ...challenges.map(c => challengeItem(game, c)))
        )
    );
}


// ==========================================
// DRAWING THE PAGE
// ==========================================
let pointerDown = false;
let renderWaiting = false;

// Don't redraw in the middle of a click, or the click gets lost
addEventListener("pointerdown", () => { pointerDown = true; });
for (const name of ["pointerup", "pointercancel"]) {
    addEventListener(name, () => setTimeout(() => {
        pointerDown = false;
        if (renderWaiting) render();
    }, 50));
}

function render() {
    if (pointerDown) { renderWaiting = true; return; }
    renderWaiting = false;

    // Remember what is being typed, so a redraw doesn't erase it
    const active = document.activeElement;
    const focusKey = active?.dataset?.key;
    const focusValue = active?.value;
    const cursor = active?.selectionStart;
    const drafts = {};
    page.querySelectorAll("[data-draft]").forEach(input => { drafts[input.dataset.key] = input.value; });

    account.replaceChildren(...(user ? [
        el("span", { dir: "auto" }, user.displayName || "Signed in"),
        el("button", { type: "button", class: "quiet", onclick: () => store.signOut() }, "Sign out")
    ] : []));

    const game = user && games?.find(g => g.id === location.hash.slice(1));
    if (game) upgradeOldGame(game);
    // The lake is for the first pages. Inside a game the background stays calm.
    const openingGame = user && !games && location.hash.length > 1;
    lake.show(!game && !openingGame);
    if (!user) page.replaceChildren(welcomePage());
    else if (!games) page.replaceChildren(el("p", { class: "loading" }, "Loading your games…"));
    else if (game) page.replaceChildren(gamePage(game));
    else page.replaceChildren(gamesPage());

    // Put back what was being typed
    page.querySelectorAll("[data-draft]").forEach(input => {
        if (input.dataset.key in drafts) input.value = drafts[input.dataset.key];
        if (input.tagName === "SELECT") input.dispatchEvent(new Event("change"));
    });
    const again = focusKey && page.querySelector(`[data-key="${focusKey}"]`);
    if (again) {
        if (again.tagName !== "BUTTON") again.value = focusValue;
        again.focus({ preventScroll: true });
        if (typeof cursor === "number") again.setSelectionRange(cursor, cursor);
    }
}

addEventListener("hashchange", () => {
    lastPoints = {};
    render();
    scrollTo(0, 0);
});


// ==========================================
// START
// ==========================================
async function start() {
    document.getElementById("test-notice").hidden = !testMode;
    try {
        store = testMode ? testStore() : await firebaseStore();
        store.start();
    } catch (error) {
        console.error(error);
        page.replaceChildren(el("p", { class: "loading" }, "Firebase didn't load. Check your connection and the values in firebase-config.js, then refresh."));
    }
}

start();
