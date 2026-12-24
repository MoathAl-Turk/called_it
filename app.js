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
                const target = parts.reduce((obj, part) => obj[part], game);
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
        challenge: "",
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

// +1 when they said it, -1 to undo
function changeHits(game, person, prediction, amount) {
    if (prediction.hits + amount < 0) return;
    prediction.hits += amount;
    save(game.id, { [`people.${person.id}.predictions.${prediction.id}.hits`]: { add: amount } });
}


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
let demoPoints = 2;

function welcomePage() {
    const demo = el("div", { class: "demo" });
    const drawDemo = (animate) => demo.replaceChildren(
        el("h2", {}, "Ahmad"),
        tally(demoPoints, animate),
        el("div", { class: "bubble" },
            el("p", {}, "Five minutes and I'm there"),
            el("div", { class: "bubble-actions" },
                el("button", { type: "button", class: "said", onclick: () => {
                    demoPoints = demoPoints >= 15 ? 1 : demoPoints + 1;
                    drawDemo(true);
                    demo.querySelector("button").focus();
                } }, "He said it")
            )
        )
    );
    drawDemo(false);

    return el("div", { class: "welcome" },
        el("div", {},
            el("h1", {}, "You knew they were going to say that"),
            el("p", {}, "Write down what each friend always says. Every time they say it, they get a point. Whoever has the most points does the challenge."),
            el("button", { type: "button", class: "big", onclick: signIn }, testMode ? "Try it in test mode" : "Sign in with Google")
        ),
        demo
    );
}


// ==========================================
// PAGE 2: LIST OF GAMES
// ==========================================
function gamesPage() {
    const list = [...games].sort((a, b) => b.createdAt - a.createdAt);
    return el("div", { class: "games" },
        el("h1", {}, "Your games"),
        addForm({
            key: "new-game", label: "Name of the new game", placeholder: "Friday at Ali's",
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
    );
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
            el("div", { class: "bubble" },
                el("p", { dir: "auto" }, prediction.text),
                el("div", { class: "bubble-actions" },
                    el("button", {
                        type: "button", class: "said", "data-key": "said-" + prediction.id,
                        onclick: () => changeHits(game, person, prediction, 1)
                    }, "Said it"),
                    prediction.hits > 0 ? el("span", {}, prediction.hits === 1 ? "once" : `${prediction.hits} times`) : null,
                    prediction.hits > 0 ? el("button", { type: "button", class: "quiet", "data-key": "undo-" + prediction.id, onclick: () => changeHits(game, person, prediction, -1) }, "Undo") : null,
                    el("button", { type: "button", class: "quiet delete", onclick: () => removePrediction(game, person, prediction) }, "Delete")
                )
            )
        ),
        addForm({
            key: "predict-" + person.id, label: `What will ${person.name} say?`, placeholder: "They'll say…",
            button: "Add", maxlength: 120, onadd: (text) => addPrediction(game, person, text)
        })
    );
}

// The sentence that says who is doing the challenge right now
function whoDoesIt(topPeople, topPoints) {
    if (topPoints === 0) return el("p", { class: "who" }, "Nobody has points yet");
    const names = [];
    topPeople.forEach((person, i) => {
        if (i > 0) names.push(i === topPeople.length - 1 ? " and " : ", ");
        names.push(el("bdi", {}, person.name));
    });
    const ending = topPeople.length === 1
        ? ` does it, with ${plural(topPoints, "point")}`
        : ` are tied on ${plural(topPoints, "point")}`;
    return el("p", { class: "who" }, ...names, ending);
}

function gamePage(game) {
    const people = toList(game.people);
    const topPoints = Math.max(0, ...people.map(pointsOf));
    const topPeople = topPoints > 0 ? people.filter(p => pointsOf(p) === topPoints) : [];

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
            ? el("p", { class: "empty" }, "Add the first person, then write the things you think they'll say.")
            : el("div", { class: "people" }, ...people.map(p => personColumn(game, p, topPeople.includes(p)))),
        el("section", { class: "challenge" },
            el("div", {},
                el("label", { for: "challenge-text" }, "The challenge"),
                editable("textarea", {
                    id: "challenge-text", "data-key": "challenge", rows: 1, maxlength: 200,
                    placeholder: "Write what you all agreed on", value: game.challenge,
                    onsave: (challenge) => save(game.id, { challenge })
                })
            ),
            whoDoesIt(topPeople, topPoints)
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

    const game = games?.find(g => g.id === location.hash.slice(1));
    if (!user) page.replaceChildren(welcomePage());
    else if (!games) page.replaceChildren(el("p", { class: "loading" }, "Loading your games…"));
    else if (game) page.replaceChildren(gamePage(game));
    else page.replaceChildren(gamesPage());

    // Put back what was being typed
    page.querySelectorAll("[data-draft]").forEach(input => { input.value = drafts[input.dataset.key] || ""; });
    const again = focusKey && page.querySelector(`[data-key="${focusKey}"]`);
    if (again) {
        if (again.tagName !== "BUTTON") again.value = focusValue;
        again.focus({ preventScroll: true });
        if (again.tagName !== "BUTTON") again.setSelectionRange(cursor, cursor);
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
