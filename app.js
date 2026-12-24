// ==========================================
// STATE
// ==========================================
const testMode = firebaseConfig.apiKey.startsWith("PASTE");

let store = null;        // saves and loads games (Firebase, or this browser in test mode)
let user = null;         // who is signed in
let games = null;        // this user's challenges, each one is its own game (null = still loading)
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
                    showMessage("Couldn't load your challenges. Check that the Firestore rules are published.");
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
    showMessage(error.code === "permission-denied"
        ? "Firebase refused that change. Check that the newest Firestore rules are published."
        : "That change wasn't saved. Check your connection and try again.");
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
    if (Object.keys(game.people).length >= 20) return showMessage("A challenge can have up to 20 people.");
    save(game.id, { [`people.${newId()}`]: { name, addedAt: Date.now(), predictions: {} } });
}

function removePerson(game, person) {
    if (!confirm(`Remove ${person.name} and all their points?`)) return;
    save(game.id, { [`people.${person.id}`]: null });
}

// Opens the chosen picture, made smaller so moving it around is smooth
async function openPicture(file) {
    const url = URL.createObjectURL(file);
    try {
        const image = new Image();
        image.src = url;
        await image.decode();
        const shrink = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.naturalWidth * shrink));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * shrink));
        const ctx = canvas.getContext("2d");
        ctx.fillStyle = "#ffffff";
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.imageSmoothingQuality = "high";
        ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
        return canvas;
    } finally {
        URL.revokeObjectURL(url);
    }
}

// The window where you move and zoom the picture.
// Gives back the small finished picture, or null if you press Cancel.
const cropper = (() => {
    const VIEW = 300;      // size of the preview
    const CIRCLE = 250;    // size of the circle inside it
    const SAVED = 320;     // size of the picture that is saved (about 20 KB)

    const dialog = document.getElementById("crop");
    const view = document.getElementById("crop-view");
    const slider = document.getElementById("crop-zoom");
    const ctx = view.getContext("2d");
    const fingers = new Map();
    let picture = null, zoom = 1, x = 0, y = 0;   // x, y = the point of the picture in the middle of the circle

    view.width = view.height = VIEW * 2;          // double, so it looks sharp

    const scale = () => CIRCLE / Math.min(picture.width, picture.height) * zoom;

    function draw() {
        // The picture must always fill the whole circle
        const half = CIRCLE / 2 / scale();
        x = Math.min(picture.width - half, Math.max(half, x));
        y = Math.min(picture.height - half, Math.max(half, y));

        const s = scale();
        ctx.setTransform(2, 0, 0, 2, 0, 0);
        ctx.fillStyle = "#000000";
        ctx.fillRect(0, 0, VIEW, VIEW);
        ctx.drawImage(picture, VIEW / 2 - x * s, VIEW / 2 - y * s, picture.width * s, picture.height * s);

        // Darken everything outside the circle
        ctx.fillStyle = "rgba(0, 0, 0, 0.6)";
        ctx.beginPath();
        ctx.rect(0, 0, VIEW, VIEW);
        ctx.arc(VIEW / 2, VIEW / 2, CIRCLE / 2, 0, Math.PI * 2, true);
        ctx.fill();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(VIEW / 2, VIEW / 2, CIRCLE / 2, 0, Math.PI * 2);
        ctx.stroke();
    }

    function setZoom(value) {
        zoom = Math.min(4, Math.max(1, value));
        slider.value = zoom;
        draw();
    }

    function move(dx, dy) {
        x -= dx / scale();
        y -= dy / scale();
        draw();
    }

    const fingerDistance = () => {
        const [a, b] = [...fingers.values()];
        return Math.hypot(a.x - b.x, a.y - b.y);
    };

    view.addEventListener("pointerdown", (e) => {
        view.setPointerCapture(e.pointerId);
        fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
    });
    view.addEventListener("pointermove", (e) => {
        const before = fingers.get(e.pointerId);
        if (!before) return;
        const oldDistance = fingers.size === 2 ? fingerDistance() : 0;
        fingers.set(e.pointerId, { x: e.clientX, y: e.clientY });
        const size = view.clientWidth / VIEW;
        move((e.clientX - before.x) / size / fingers.size, (e.clientY - before.y) / size / fingers.size);
        if (oldDistance) setZoom(zoom * fingerDistance() / oldDistance);
    });
    for (const name of ["pointerup", "pointercancel"]) {
        view.addEventListener(name, (e) => fingers.delete(e.pointerId));
    }
    view.addEventListener("wheel", (e) => {
        e.preventDefault();
        setZoom(zoom * Math.exp(-e.deltaY * 0.0015));
    }, { passive: false });
    view.addEventListener("keydown", (e) => {
        const step = { ArrowLeft: [10, 0], ArrowRight: [-10, 0], ArrowUp: [0, 10], ArrowDown: [0, -10] }[e.key];
        if (!step) return;
        e.preventDefault();
        move(...step);
    });
    slider.addEventListener("input", () => setZoom(Number(slider.value)));

    function finished() {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = SAVED;
        const size = CIRCLE / scale();
        const c = canvas.getContext("2d");
        c.imageSmoothingQuality = "high";
        c.drawImage(picture, x - size / 2, y - size / 2, size, size, 0, 0, SAVED, SAVED);
        // One challenge can hold about 1 MB, so very detailed pictures get compressed more
        let result;
        for (const quality of [0.85, 0.7, 0.5, 0.3]) {
            result = canvas.toDataURL("image/jpeg", quality);
            if (result.length < 45000) break;
        }
        return result;
    }

    return (newPicture) => new Promise(resolve => {
        picture = newPicture;
        x = picture.width / 2;
        y = picture.height / 2;
        fingers.clear();
        dialog.returnValue = "";
        dialog.addEventListener("close", () => resolve(dialog.returnValue === "save" ? finished() : null), { once: true });
        dialog.showModal();
        setZoom(1);
    });
})();

// Opens the "choose a file" window
let fileInput;
function choosePicture(game, person) {
    fileInput = el("input", { type: "file", accept: "image/*" });
    fileInput.addEventListener("change", async () => {
        const file = fileInput.files[0];
        if (!file) return;
        try {
            const picture = await cropper(await openPicture(file));
            if (picture) save(game.id, { [`people.${person.id}.photo`]: picture });
        } catch (error) {
            console.warn(error);
            showMessage("That picture couldn't be opened. Try a JPG or PNG.");
        }
    });
    fileInput.click();
}

// Shows the picture big, with buttons to change or remove it
function previewPicture(game, person) {
    const dialog = document.getElementById("preview");
    document.getElementById("preview-name").textContent = person.name;
    const image = document.getElementById("preview-picture");
    image.src = person.photo;
    image.alt = `Picture of ${person.name}`;
    document.getElementById("preview-change").onclick = () => {
        dialog.close();
        choosePicture(game, person);
    };
    document.getElementById("preview-remove").onclick = () => {
        dialog.close();
        save(game.id, { [`people.${person.id}.photo`]: null });
    };
    dialog.showModal();
}

document.getElementById("preview").addEventListener("click", (e) => {
    if (e.target === e.currentTarget) e.currentTarget.close();   // clicked outside the window
});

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

// The timer is saved inside "challenges" because the Firestore rules already allow that name
function timerOf(game) {
    const { startedAt = 0, lasts = 0 } = game.challenges?.timer || {};
    const endsAt = startedAt + lasts;
    return { started: startedAt > 0, over: startedAt > 0 && Date.now() >= endsAt, endsAt };
}

function startTimer(game, lasts) {
    save(game.id, { "challenges.timer": { startedAt: Date.now(), lasts } });
}

function stopTimer(game) {
    if (!confirm("Stop the timer? The points stay, and you can start it again.")) return;
    save(game.id, { "challenges.timer": null });
}

// Same people and predictions, but everyone goes back to 0 points
function playAgain(game) {
    if (!confirm("Play again? Everyone goes back to 0 points.")) return;
    const changes = { "challenges.timer": null };
    for (const person of toList(game.people)) {
        for (const prediction of toList(person.predictions)) {
            changes[`people.${person.id}.predictions.${prediction.id}.hits`] = 0;
        }
    }
    save(game.id, changes);
}


// ==========================================
// TIME
// ==========================================
const HOUR = 3600e3;
const DAY = 24 * HOUR;
const TIMES = [
    ["1 hour", HOUR], ["3 hours", 3 * HOUR], ["1 day", DAY], ["2 days", 2 * DAY], ["3 days", 3 * DAY],
    ["4 days", 4 * DAY], ["5 days", 5 * DAY], ["6 days", 6 * DAY], ["1 week", 7 * DAY], ["2 weeks", 14 * DAY]
];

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

// The person's picture, or nothing if they don't have one
function photo(person, className) {
    if (!person.photo?.startsWith("data:image/")) return null;
    return el("img", { src: person.photo, alt: "", class: className });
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

function fitHeight(textarea) {
    textarea.style.height = "auto";
    textarea.style.height = textarea.scrollHeight + textarea.offsetHeight - textarea.clientHeight + "px";
}

function fitAll() {
    page.querySelectorAll("textarea").forEach(fitHeight);
}

addEventListener("resize", fitAll);
document.fonts.ready.then(fitAll);
document.fonts.addEventListener("loadingdone", fitAll);

// A text box that saves by itself shortly after you stop typing
// It gets taller when the text is long, so you always see all of it.
function editable({ value, required, onsave, ...props }) {
    const input = el("textarea", { dir: "auto", autocomplete: "off", rows: 1, spellcheck: "false", ...props });
    input.value = value;
    let timer;
    const saveNow = () => {
        clearTimeout(timer);
        const text = input.value.replace(/\s+/g, " ").trim();
        if (text === value || (required && !text)) return;
        onsave(text);
    };
    input.addEventListener("input", () => { fitHeight(input); clearTimeout(timer); timer = setTimeout(saveNow, 600); });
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
            el("p", {}, "Write down what each friend always does. Every time they do it, they get a point. Whoever has the most points does the challenge."),
            el("button", { type: "button", class: "big", onclick: signIn }, testMode ? "Try it in test mode" : "Sign in with Google")
        ),
        el("p", { class: "hint" }, "Tap the water to skip a stone")
    );
}


// ==========================================
// PAGE 2: MAIN PAGE, ALL YOUR CHALLENGES
// ==========================================
function challengeStatus(game) {
    const timer = timerOf(game);
    if (!timer.started) return ["Not started"];
    if (!timer.over) return [el("span", { class: "clock", "data-ends": timer.endsAt }, countdown(timer.endsAt - Date.now())), " left"];
    const names = leaders(game).people.map(p => p.name).join(" & ");
    return names ? ["Time's up: ", el("bdi", {}, names)] : ["Time's up"];
}

function gamesPage() {
    const list = [...games].sort((a, b) => b.createdAt - a.createdAt);
    return el("div", { class: "by-the-lake" }, el("div", { class: "sign games" },
        el("h1", {}, "What's the challenge?"),
        el("p", {}, "Write it, add your friends, and predict what they'll do. Whoever gets the most points has to do the challenge."),
        addForm({
            key: "new-game", label: "Your challenge", placeholder: "Input your challenge",
            button: "Add challenge", maxlength: 60, onadd: createGame
        }),
        list.length === 0 ? null : el("ul", { "aria-label": "Your challenges" }, ...list.map(game =>
            el("li", {},
                el("a", { href: "#" + game.id },
                    el("strong", { dir: "auto" }, game.name),
                    el("span", { class: "status" }, ...challengeStatus(game))),
                el("button", { type: "button", class: "quiet", "aria-label": `Delete ${game.name}`, onclick: () => deleteGame(game) }, "Delete")
            )
        ))
    ));
}


// ==========================================
// PAGE 3: ONE CHALLENGE
// ==========================================
function personColumn(game, person, timer, isTop) {
    const points = pointsOf(person);
    const gotPoint = person.id in lastPoints && points > lastPoints[person.id];
    const playing = timer.started && !timer.over;   // points only count while the timer is running
    lastPoints[person.id] = points;

    return el("section", { class: isTop ? "person top-person" : "person" },
        el("div", { class: "person-head" },
            el("button", {
                type: "button", class: person.photo ? "picture" : "picture no-picture", "data-key": "photo-" + person.id,
                "aria-label": `${person.photo ? "View" : "Add"} picture of ${person.name}`, title: person.photo ? "View picture" : "Add picture",
                onclick: () => person.photo ? previewPicture(game, person) : choosePicture(game, person)
            }, photo(person, "") ?? "Add picture"),
            el("div", { class: "person-title" },
                editable({
                    class: "person-name", "data-key": "name-" + person.id, "aria-label": "Name",
                    value: person.name, maxlength: 60, required: true,
                    onsave: (name) => save(game.id, { [`people.${person.id}.name`]: name })
                }),
                timer.over ? null : el("button", { type: "button", class: "quiet", "aria-label": `Remove ${person.name}`, onclick: () => removePerson(game, person) }, "Remove")
            )
        ),
        timer.started || points > 0
            ? el("div", { class: "score" }, tally(points, gotPoint), el("span", {}, plural(points, "point")))
            : null,
        ...toList(person.predictions).map(prediction =>
            el("div", { class: playing ? "prediction" : "prediction waiting" },
                el("p", { dir: "auto" }, prediction.text),
                el("div", { class: "actions" },
                    playing ? el("button", {
                        type: "button", class: "did", "data-key": "did-" + prediction.id,
                        onclick: () => changeHits(game, person, prediction, 1)
                    }, "Did it") : null,
                    prediction.hits > 0 ? el("span", {}, prediction.hits === 1 ? "once" : `${prediction.hits} times`) : null,
                    playing && prediction.hits > 0 ? el("button", { type: "button", class: "quiet", "data-key": "undo-" + prediction.id, onclick: () => changeHits(game, person, prediction, -1) }, "Undo") : null,
                    timer.over ? null : el("button", { type: "button", class: "quiet delete", onclick: () => removePrediction(game, person, prediction) }, "Delete")
                )
            )
        ),
        timer.over ? null : addForm({
            key: "predict-" + person.id, label: `What will ${person.name} do?`, placeholder: "What will they do?",
            button: "Add", maxlength: 120, onadd: (text) => addPrediction(game, person, text)
        })
    );
}

// Top right: choose a time, or see how much is left
function timerBox(game, timer, peopleCount) {
    if (timer.over) {
        return el("div", { class: "timer" },
            el("p", { class: "time" }, "Time's up"),
            el("button", { type: "button", onclick: () => playAgain(game) }, "Play again"));
    }
    if (timer.started) {
        const ends = new Date(timer.endsAt).toLocaleString("en-GB", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
        return el("div", { class: "timer" },
            el("p", { class: "time clock", "data-ends": timer.endsAt }, countdown(timer.endsAt - Date.now())),
            el("p", { class: "ends" }, `Ends ${ends}`),
            el("button", { type: "button", class: "quiet", onclick: () => stopTimer(game) }, "Stop timer"));
    }

    const locked = peopleCount < 2;
    const choice = el("select", { id: "time-choice", "data-key": "time-choice", "data-draft": "", disabled: locked },
        ...TIMES.map(([name, ms]) => el("option", { value: ms, selected: ms === DAY }, name)));
    return el("form", {
        class: "timer",
        onsubmit: (e) => { e.preventDefault(); startTimer(game, Number(choice.value)); }
    },
        el("label", { for: "time-choice" }, "Timer"),
        el("div", { class: "timer-row" }, choice, el("button", { type: "submit", disabled: locked }, "Start")),
        locked ? el("p", { class: "ends" }, peopleCount === 0 ? "Add 2 people first" : "Add 1 more person first") : null);
}

// One sentence that always says what to do next
function nextStep(people, timer) {
    if (timer.started) return "When someone does one of these, tap Did it to give them a point.";
    if (people.length === 0) return "Add the friends who are playing.";
    if (people.length === 1) return "Add one more friend.";
    if (people.some(p => toList(p.predictions).length === 0)) return "Write what you think each friend will do.";
    return "Ready? Choose a time and press Start.";
}

// Who has to do the challenge, now or at the end
function whoDoesIt(top, over) {
    if (top.points === 0) return over ? ["Nobody got a point, so nobody has to do it"] : ["Nobody has points yet"];
    const names = [];
    top.people.forEach((person, i) => {
        if (i > 0) names.push(i === top.people.length - 1 ? " and " : ", ");
        const picture = photo(person, "small-picture");
        names.push(el("span", { class: "who-name" }, ...(picture ? [picture] : []), el("bdi", {}, person.name)));
    });
    const one = top.people.length === 1;
    const points = plural(top.points, "point");
    if (over) return [...names, one ? ` has to do it, with ${points}` : ` are tied on ${points}, so they all have to do it`];
    return ["Right now: ", ...names, one ? ` has to do it, with ${points}` : ` are tied on ${points}`];
}

function gamePage(game) {
    const people = toList(game.people);
    const timer = timerOf(game);
    const top = leaders(game);

    return el("div", { class: "game" },
        el("a", { class: "back", href: "#" }, "All challenges"),
        el("div", { class: "game-head" },
            editable({
                class: "game-name", "data-key": "game-name", "aria-label": "The challenge",
                value: game.name, maxlength: 60, required: true,
                onsave: (name) => save(game.id, { name })
            }),
            timerBox(game, timer, people.length)
        ),
        timer.over
            ? el("p", { class: "who result" }, ...whoDoesIt(top, true))
            : el("div", { class: "next" },
                el("p", {}, nextStep(people, timer)),
                addForm({
                    key: "new-person", label: "Friend's name", placeholder: "Friend's name",
                    button: "Add person", maxlength: 60, onadd: (name) => addPerson(game, name)
                })
            ),
        el("div", { class: "people" }, ...people.map(p => personColumn(game, p, timer, timer.started && top.people.some(t => t.id === p.id)))),
        timer.started && !timer.over
            ? el("div", { class: "who-bar" }, el("p", { class: "who" }, ...whoDoesIt(top, false)))
            : null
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
    // The lake is for the first pages. Inside a game the background stays calm.
    const openingGame = user && !games && location.hash.length > 1;
    lake.show(!game && !openingGame);
    if (!user) page.replaceChildren(welcomePage());
    else if (!games) page.replaceChildren(el("p", { class: "loading" }, "Loading your challenges…"));
    else if (game) page.replaceChildren(gamePage(game));
    else page.replaceChildren(gamesPage());

    // Put back what was being typed
    page.querySelectorAll("[data-draft]").forEach(input => {
        if (input.dataset.key in drafts) input.value = drafts[input.dataset.key];
    });
    const again = focusKey && page.querySelector(`[data-key="${focusKey}"]`);
    if (again) {
        if (again.tagName !== "BUTTON") again.value = focusValue;
        again.focus({ preventScroll: true });
        if (typeof cursor === "number") again.setSelectionRange(cursor, cursor);
    }
    fitAll();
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
