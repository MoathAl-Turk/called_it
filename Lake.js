// ==========================================
// COLOR THEMES
// "colors" are used by style.css, "lake" is used to draw the background.
// To add a theme, copy one and change the values.
// ==========================================
const THEMES = {
    driftwood: {
        name: "Driftwood", weather: "mist", trees: "pine",
        colors: { bg: "#c8c5c1", panel: "#efedea", ink: "#2f231b", soft: "#5f544b", strong: "#46321f", onstrong: "#f3f0ec", accent: "#84421f", lit: "#e2c6a8" },
        lake: { sky: ["#8f9294", "#d3cdc6"], disc: "#e9e4dd", hills: ["#a9a6a3", "#8b8580"], forest: "#665b52", near: "#33261c", bank: "#4b3a2c", water: ["#a39f9a", "#55524f"], glint: "#f0ebe4" }
    },
    night: {
        name: "Night fishing", weather: "fireflies", trees: "pine",
        colors: { bg: "#1b2436", panel: "#2a3650", ink: "#eaf0fa", soft: "#aebad0", strong: "#0d1422", onstrong: "#eaf0fa", accent: "#3f6fc4", lit: "#a9ccff" },
        lake: { sky: ["#0a1020", "#2b3d5f"], disc: "#e8eefc", hills: ["#223150", "#1a2640"], forest: "#121c30", near: "#070c16", bank: "#0b1220", water: ["#2a3d62", "#0a1122"], glint: "#b9d2ff" }
    },
    autumn: {
        name: "October", weather: "leaves", trees: "round",
        colors: { bg: "#dccbc3", panel: "#f6eeea", ink: "#3a1713", soft: "#6f4a42", strong: "#5c1f1a", onstrong: "#fbf1ed", accent: "#b03a1e", lit: "#ffbfa3" },
        lake: { sky: ["#a9b4bd", "#ecd9cf"], disc: "#fff3ea", hills: ["#b39a96", "#94675d"], forest: "#a2472c", near: "#7a2218", bank: "#4c241b", water: ["#b59a90", "#4d3a3d"], glint: "#ffe9dd" }
    },
    snow: {
        name: "Snowed in", weather: "snow", trees: "pine",
        colors: { bg: "#d9e3ea", panel: "#ffffff", ink: "#1c2d3a", soft: "#4e6373", strong: "#2b4557", onstrong: "#f4f9fc", accent: "#24698f", lit: "#bfe3f7" },
        lake: { sky: ["#a7b9c6", "#e9f0f4"], disc: "#ffffff", hills: ["#c9d6df", "#aebfcb"], forest: "#6d8797", near: "#2f4857", bank: "#eef4f7", water: ["#b4c8d4", "#547386"], glint: "#ffffff" }
    },
    rain: {
        name: "Mint tea in the rain", weather: "rain", trees: "round",
        colors: { bg: "#bccdc0", panel: "#eef4ee", ink: "#14291e", soft: "#456052", strong: "#1d4230", onstrong: "#eff7f1", accent: "#1f7049", lit: "#b5e8c9" },
        lake: { sky: ["#71857c", "#bccbc1"], disc: null, hills: ["#91a69a", "#6c877a"], forest: "#456a55", near: "#173526", bank: "#22402f", water: ["#8ca599", "#2b4a3d"], glint: "#e2f3e8" }
    },
    aqaba: {
        name: "Aqaba sunset", weather: "birds", trees: "palm",
        colors: { bg: "#e5c4c4", panel: "#fbeeee", ink: "#3b1633", soft: "#70485f", strong: "#4d1d47", onstrong: "#fff1f3", accent: "#b3245e", lit: "#ffb7c9" },
        lake: { sky: ["#6b4a86", "#ff9f8c"], disc: "#ffe3d6", hills: ["#a85f80", "#7c3f6d"], forest: "#5b2a57", near: "#2a0f2e", bank: "#3a1638", water: ["#e58b8e", "#4c2a66"], glint: "#ffe0d8" }
    }
};


// ==========================================
// THE LAKE
// Still things (sky, hills, trees) are drawn once and reused, so moving them is cheap.
// ==========================================
const lake = (() => {
    const canvas = document.getElementById("lake");
    const ctx = canvas.getContext("2d");
    const FRAME = 1000 / 30;

    let W = 0, H = 0, horizon = 0, scale = 1;
    let theme = THEMES.driftwood;
    let visible = false, moving = true, timer = null, lastTime = 0, clock = 0;
    let backdrop, mirror, mistPicture;
    let trees = [], flow = [], ripples = [], stones = [], weather = [];
    const pointer = { x: 0.5, smooth: 0.5, lastX: 0, lastY: 0 };

    // Random numbers that are the same every time, so the trees don't move when the page refreshes
    let seed = 1;
    const random = () => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
    };
    const between = (a, b) => a + (b - a) * random();

    function picture(w, h) {
        const c = document.createElement("canvas");
        c.width = Math.max(1, Math.ceil(w));
        c.height = Math.max(1, Math.ceil(h));
        return c;
    }

    function mix(a, b, t) {
        const part = (hex, i) => parseInt(hex.slice(i, i + 2), 16);
        return "rgb(" + [1, 3, 5].map(i => Math.round(part(a, i) + (part(b, i) - part(a, i)) * t)).join(",") + ")";
    }

    // ---------- trees ----------
    // Each one is drawn with its foot at x, y
    function drawTree(c, kind, x, y, h, color) {
        c.fillStyle = color;
        c.strokeStyle = color;
        if (kind === "pine") {
            c.fillRect(x - h * 0.012, y - h * 0.2, h * 0.024, h * 0.2);
            const rows = 9;
            c.beginPath();
            c.moveTo(x, y - h);
            const edge = [];
            for (let i = 1; i <= rows; i++) {
                const t = i / rows;
                const half = h * (0.03 + 0.17 * t) * between(0.8, 1.1);
                const rowY = y - h + h * 0.9 * t;
                edge.push([half, rowY + h * 0.015, half * 0.5, rowY - h * 0.022]);
            }
            edge.forEach(([out, oy, inn, iy]) => { c.lineTo(x + out, oy); c.lineTo(x + inn, iy); });
            c.lineTo(x, y - h * 0.1);
            edge.reverse().forEach(([out, oy, inn, iy]) => { c.lineTo(x - inn, iy); c.lineTo(x - out * between(0.85, 1.1), oy); });
            c.closePath();
            c.fill();
        } else if (kind === "round") {
            c.lineWidth = h * 0.035;
            c.beginPath();
            c.moveTo(x, y); c.lineTo(x, y - h * 0.6);
            c.moveTo(x, y - h * 0.3); c.lineTo(x + h * 0.14, y - h * 0.52);
            c.moveTo(x, y - h * 0.36); c.lineTo(x - h * 0.13, y - h * 0.56);
            c.stroke();
            c.beginPath();
            for (let i = 0; i < 16; i++) {
                const angle = between(0, Math.PI * 2), far = Math.sqrt(random());
                const bx = x + Math.cos(angle) * far * h * 0.2;
                const by = y - h * 0.68 + Math.sin(angle) * far * h * 0.21;
                const r = h * between(0.07, 0.115);
                c.moveTo(bx + r, by);
                c.arc(bx, by, r, 0, Math.PI * 2);
            }
            c.fill();
        } else {
            const lean = between(-0.12, 0.12) * h;
            const topX = x + lean, topY = y - h * 0.78;
            c.lineWidth = h * 0.028;
            c.lineCap = "round";
            c.beginPath();
            c.moveTo(x, y);
            c.quadraticCurveTo(x + lean * 0.2, y - h * 0.45, topX, topY);
            c.stroke();
            for (let i = 0; i < 9; i++) {
                const angle = Math.PI * (1.02 + 0.96 * i / 8);
                const len = h * between(0.24, 0.31);
                const ex = topX + Math.cos(angle) * len;
                const ey = topY + Math.sin(angle) * len * 0.55 + len * 0.32;
                const mx = topX + Math.cos(angle) * len * 0.6;
                const my = topY + Math.sin(angle) * len * 0.95 - len * 0.12;
                c.beginPath();
                c.moveTo(topX, topY);
                c.quadraticCurveTo(mx, my - h * 0.02, ex, ey);
                c.quadraticCurveTo(mx, my + h * 0.05, topX, topY);
                c.fill();
            }
        }
    }

    // ---------- things drawn only once ----------
    function build() {
        const vw = innerWidth, vh = canvas.clientHeight || innerHeight;
        scale = Math.min(devicePixelRatio || 1, Math.sqrt(1.4e6 / (vw * vh)));
        W = canvas.width = Math.round(vw * scale);
        H = canvas.height = Math.round(vh * scale);
        horizon = Math.round(H * 0.56);
        seed = 4242;
        const colors = theme.lake;

        backdrop = picture(W * 1.06, horizon);
        const b = backdrop.getContext("2d");
        const bw = backdrop.width;
        const sky = b.createLinearGradient(0, 0, 0, horizon);
        sky.addColorStop(0, colors.sky[0]);
        sky.addColorStop(1, colors.sky[1]);
        b.fillStyle = sky;
        b.fillRect(0, 0, bw, horizon);
        if (theme.weather === "fireflies") {
            for (let i = 0; i < 170; i++) {
                b.globalAlpha = between(0.25, 0.95);
                b.fillStyle = "#ffffff";
                const size = between(0.7, 2) * Math.max(1, scale);
                b.fillRect(random() * bw, random() * horizon * 0.8, size, size);
            }
            b.globalAlpha = 1;
        }
        if (colors.disc) {
            b.fillStyle = colors.disc;
            b.beginPath();
            b.arc(bw * 0.8, horizon * (theme.weather === "birds" ? 0.5 : 0.36), Math.min(W, H) * 0.07, 0, Math.PI * 2);
            b.fill();
        }
        colors.hills.forEach((color, layer) => {
            const top = horizon * (0.6 + layer * 0.16), a = between(0, 9);
            b.fillStyle = color;
            b.beginPath();
            b.moveTo(0, horizon);
            for (let x = 0; x <= bw + 8; x += 8) {
                const u = x / H * (1.5 + layer);
                b.lineTo(x, top + horizon * (0.1 * Math.sin(u * 1.7 + a) + 0.05 * Math.sin(u * 4.1 + a * 2) + 0.012 * Math.sin(u * 13)));
            }
            b.lineTo(bw, horizon);
            b.fill();
        });
        const pine = theme.trees === "palm" ? 0.05 : 0.017;
        for (let x = 0; x < bw; x += H * pine * between(0.6, 1.3)) {
            drawTree(b, theme.trees, x, horizon + 1, H * between(0.07, 0.13), mix(colors.hills[1], colors.forest, between(0.55, 1)));
        }

        // The reflection: the same picture upside down, tinted like water
        const depth = H - horizon;
        mirror = picture(bw, depth);
        const m = mirror.getContext("2d");
        m.save();
        m.translate(0, depth);
        m.scale(1, -1);
        m.drawImage(backdrop, 0, 0, bw, horizon, 0, 0, bw, depth);
        m.restore();
        const tint = m.createLinearGradient(0, 0, 0, depth);
        tint.addColorStop(0, colors.water[0]);
        tint.addColorStop(1, colors.water[1]);
        m.globalAlpha = 0.62;
        m.fillStyle = tint;
        m.fillRect(0, 0, bw, depth);

        // Trees around the lake, small near the horizon and big near you
        trees = [];
        const narrow = Math.min(1, W / H);
        for (const side of [-1, 1]) {
            for (let i = 0; i < 9; i++) {
                const t = Math.min(1, (i + between(0, 0.6)) / 8);
                const h = H * (0.15 + 0.62 * t * t) * (0.65 + 0.35 * narrow);
                const pad = h * 0.36;
                const pic = picture(pad * 2, h * 1.06);
                drawTree(pic.getContext("2d"), theme.trees, pad, h * 1.05, h, mix(colors.forest, colors.near, 0.25 + 0.75 * t));
                const inland = between(0.01, 0.09) * W;
                trees.push({
                    pic, pad, h: h * 1.05, depth: t, phase: random() * 6,
                    x: side < 0 ? shore(t) - inland : W - shore(t) + inland,
                    y: horizon + (H - horizon) * 0.8 * t + H * 0.012
                });
            }
        }
        trees.sort((a, c) => a.depth - c.depth);

        flow = Array.from({ length: 90 }, () => ({ x: random() * W, z: random(), len: between(0.02, 0.09), phase: random() * 6 }));
        ripples = [];
        stones = [];
        buildWeather();
        draw(0);
    }

    // How far the ground reaches into the lake, from the horizon (t = 0) to the bottom (t = 1)
    function shore(t) {
        return W * (0.25 - 0.2 * Math.pow(t, 0.7));
    }

    function buildWeather() {
        const count = { mist: 4, fireflies: 34, leaves: 38, snow: 150, rain: 130, birds: 7 }[theme.weather];
        weather = Array.from({ length: count }, () => ({ x: random(), y: random(), size: between(0.5, 1), phase: random() * 6 }));
        if (theme.weather === "mist") {
            mistPicture = picture(256, 64);
            const c = mistPicture.getContext("2d");
            c.scale(1, 0.25);
            const g = c.createRadialGradient(128, 128, 0, 128, 128, 128);
            g.addColorStop(0, "rgba(240,237,232,0.8)");
            g.addColorStop(1, "rgba(240,237,232,0)");
            c.fillStyle = g;
            c.fillRect(0, 0, 256, 256);
        }
    }

    // ---------- drawing one frame ----------
    function addRipple(x, y, size) {
        if (y < horizon + 3 || ripples.length > 70) return;
        const z = (y - horizon) / (H - horizon);
        ripples.push({ x, y, age: 0, max: size * (0.25 + z) * H });
    }

    function draw(dt) {
        clock += dt;
        pointer.smooth += (pointer.x - pointer.smooth) * Math.min(1, dt * 3);
        const shift = (pointer.smooth - 0.5) * W * 0.03;
        const depth = H - horizon;
        const colors = theme.lake;

        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.globalAlpha = 1;
        ctx.drawImage(backdrop, -W * 0.03 - shift, 0);

        // Water: thin slices of the reflection, each pushed sideways a little
        let y = 0;
        while (y < depth) {
            const z = y / depth;
            const slice = Math.ceil(2 + z * 7);
            const wave = Math.sin(y * 0.55 / (0.4 + z * 2) - clock * 2.4) * (0.6 + z * 9) * scale;
            ctx.drawImage(mirror, 0, y, mirror.width, Math.min(slice, depth - y), -W * 0.03 - shift + wave, horizon + y, mirror.width, slice);
            y += slice;
        }

        // The current: streaks of light moving across the lake
        ctx.strokeStyle = colors.glint;
        ctx.lineCap = "round";
        for (const f of flow) {
            f.x += dt * W * (0.015 + 0.075 * f.z);
            const len = f.len * W * (0.3 + f.z);
            if (f.x - len > W) { f.x = -len; f.z = Math.random(); }
            const fy = horizon + 3 + Math.pow(f.z, 1.5) * depth;
            ctx.globalAlpha = 0.1 + 0.32 * (0.5 + 0.5 * Math.sin(clock * 1.3 + f.phase));
            ctx.lineWidth = (0.7 + 1.8 * f.z) * scale;
            ctx.beginPath();
            ctx.moveTo(f.x - len, fy);
            ctx.quadraticCurveTo(f.x - len / 2, fy - 2.5 * f.z * scale, f.x, fy);
            ctx.stroke();
        }

        // Ripples
        ripples = ripples.filter(r => (r.age += dt / 1.9) < 1);
        for (const r of ripples) {
            for (const ring of [1, 0.6]) {
                const size = r.max * Math.sqrt(r.age) * ring;
                ctx.globalAlpha = 0.75 * (1 - r.age) * ring;
                ctx.lineWidth = 1.8 * scale;
                ctx.beginPath();
                ctx.ellipse(r.x, r.y, size, size * 0.27, 0, 0, Math.PI * 2);
                ctx.stroke();
            }
        }

        // Skipping stones
        stones = stones.filter(s => {
            s.t += dt / s.time;
            if (s.t >= 1) {
                s.x += s.dx; s.y += s.dy; s.t = 0; s.hops--;
                addRipple(s.x, s.y, 0.11);
                s.dx *= 0.74; s.dy *= 0.74; s.jump *= 0.62; s.time *= 0.84;
            }
            if (s.hops <= 0 || s.y < horizon + 4) return false;
            const z = (s.y - horizon) / depth;
            ctx.globalAlpha = 1;
            ctx.fillStyle = colors.near;
            ctx.beginPath();
            ctx.ellipse(s.x + s.dx * s.t, s.y + s.dy * s.t - Math.sin(Math.PI * s.t) * s.jump, (3 + 5 * z) * scale, (2 + 2.6 * z) * scale, 0, 0, Math.PI * 2);
            ctx.fill();
            return true;
        });

        // The ground on both sides
        ctx.globalAlpha = 1;
        ctx.fillStyle = colors.bank;
        for (const side of [-1, 1]) {
            const at = (x) => side < 0 ? x : W - x;
            ctx.beginPath();
            ctx.moveTo(at(-5), horizon - 2);
            for (let i = 0; i <= 80; i++) {
                const t = i / 80;
                ctx.lineTo(at(shore(t) + (Math.sin(t * 17) + 0.5 * Math.sin(t * 39)) * W * 0.006), horizon - 2 + (depth + 4) * t);
            }
            ctx.lineTo(at(-5), H + 5);
            ctx.fill();
        }

        // Trees lean with the wind, and with your pointer
        const wind = (pointer.smooth - 0.5) * 0.05;
        for (const tree of trees) {
            const lean = -wind * (0.4 + tree.depth) - 0.014 * Math.sin(clock * 1.1 + tree.phase) - 0.006 * Math.sin(clock * 2.7 + tree.phase * 2);
            ctx.setTransform(1, 0, lean, 1, tree.x - shift * tree.depth * 1.6, tree.y);
            ctx.drawImage(tree.pic, -tree.pad, -tree.h);
        }
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        drawWeather(dt);
        ctx.globalAlpha = 1;
    }

    function drawWeather(dt) {
        const kind = theme.weather;
        const px = scale;
        for (const p of weather) {
            if (kind === "mist") {
                p.x += dt * 0.012 * p.size;
                if (p.x > 1.4) p.x = -0.4;
                ctx.globalAlpha = 0.4;
                ctx.drawImage(mistPicture, (p.x - 0.4) * W, horizon - H * (0.16 - 0.08 * p.y), W * 0.8, H * 0.2 * p.size);
            } else if (kind === "fireflies") {
                const x = (p.x + 0.03 * Math.sin(clock * 0.5 + p.phase)) * W;
                const y = horizon * 0.85 + p.y * H * 0.5 + Math.sin(clock * 0.8 + p.phase * 3) * H * 0.02;
                const glow = Math.max(0, Math.sin(clock * 1.4 + p.phase * 4));
                ctx.fillStyle = "#c9ffd8";
                for (const [r, a] of [[7, 0.14], [2, 0.95]]) {
                    ctx.globalAlpha = glow * a;
                    ctx.beginPath();
                    ctx.arc(x, y, r * p.size * px, 0, Math.PI * 2);
                    ctx.fill();
                }
            } else if (kind === "snow") {
                p.y += dt * 0.07 * p.size;
                p.x += dt * 0.012 * Math.sin(clock + p.phase);
                if (p.y > 1) { p.y = -0.02; p.x = Math.random(); }
                ctx.globalAlpha = 0.9;
                ctx.fillStyle = "#ffffff";
                ctx.beginPath();
                ctx.arc(p.x * W, p.y * H, 2.9 * p.size * p.size * px, 0, Math.PI * 2);
                ctx.fill();
            } else if (kind === "leaves") {
                p.y += dt * 0.06 * p.size;
                p.x += dt * (0.035 + 0.03 * Math.sin(clock + p.phase));
                if (p.y > 1 || p.x > 1.05) { p.y = Math.random() * 0.4 - 0.1; p.x = Math.random() - 0.1; }
                ctx.globalAlpha = 0.95;
                ctx.fillStyle = p.phase > 3 ? "#c4502c" : "#8c2b1c";
                ctx.beginPath();
                ctx.ellipse(p.x * W, p.y * H, 6 * p.size * px, 2.6 * p.size * px * (0.4 + Math.abs(Math.sin(clock * 2 + p.phase))), clock + p.phase, 0, Math.PI * 2);
                ctx.fill();
            } else if (kind === "rain") {
                p.y += dt * 1.5 * p.size;
                if (p.y > 1) {
                    p.y = -0.05;
                    p.x = Math.random();
                    if (Math.random() < 0.13) addRipple((0.1 + Math.random() * 0.8) * W, horizon + Math.random() * (H - horizon), 0.035);
                }
                ctx.globalAlpha = 0.32;
                ctx.strokeStyle = "#f2faf5";
                ctx.lineWidth = 1.2 * px;
                ctx.beginPath();
                ctx.moveTo(p.x * W, p.y * H);
                ctx.lineTo(p.x * W - 3 * px, p.y * H + 20 * p.size * px);
                ctx.stroke();
            } else {
                p.x += dt * 0.022 * p.size;
                if (p.x > 1.1) p.x = -0.1;
                const s = 11 * p.size * px, flap = Math.sin(clock * 5 + p.phase) * s * 0.5;
                const x = p.x * W, y = (0.1 + p.y * 0.26) * H;
                ctx.globalAlpha = 0.85;
                ctx.strokeStyle = theme.lake.near;
                ctx.lineWidth = 2 * px;
                ctx.beginPath();
                ctx.moveTo(x - s, y - flap);
                ctx.quadraticCurveTo(x - s * 0.4, y - s * 0.35, x, y);
                ctx.quadraticCurveTo(x + s * 0.4, y - s * 0.35, x + s, y - flap);
                ctx.stroke();
            }
        }
    }

    // ---------- running ----------
    function loop(now) {
        timer = requestAnimationFrame(loop);
        const passed = now - lastTime;
        if (passed < FRAME - 2) return;
        lastTime = now;
        draw(Math.min(passed, 100) / 1000);
    }

    // Only runs while you can see it, so it doesn't slow down the rest of the app
    function update() {
        cancelAnimationFrame(timer);
        timer = null;
        canvas.hidden = !visible;
        if (!visible) return;
        if (!W) build();
        if (moving && !document.hidden) {
            lastTime = performance.now();
            timer = requestAnimationFrame(loop);
        } else {
            draw(0);
        }
    }

    const onLake = (e) => visible && moving && !e.target.closest?.("a, button, input, select, .sign, dialog, header, footer");

    addEventListener("pointermove", (e) => {
        pointer.x = e.clientX / innerWidth;
        if (!onLake(e) || Math.hypot(e.clientX - pointer.lastX, e.clientY - pointer.lastY) < 26) return;
        pointer.lastX = e.clientX;
        pointer.lastY = e.clientY;
        addRipple(e.clientX * scale, e.clientY * scale, 0.05);
    });

    // Click the water to skip a stone
    addEventListener("click", (e) => {
        const x = e.clientX * scale, y = e.clientY * scale;
        if (!onLake(e) || y < horizon + 10) return;
        addRipple(x, y, 0.13);
        stones.push({
            x, y, t: 0, hops: 6, time: 0.42, jump: H * 0.05,
            dx: (x < W / 2 ? 1 : -1) * W * 0.09, dy: -(y - horizon) * 0.24
        });
    });

    document.addEventListener("visibilitychange", update);

    let resizeTimer, lastWidth = innerWidth, lastHeight = innerHeight;
    addEventListener("resize", () => {
        // Phones change the height a little when the address bar hides, ignore that
        if (innerWidth === lastWidth && Math.abs(innerHeight - lastHeight) < 130) return;
        lastWidth = innerWidth;
        lastHeight = innerHeight;
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => { if (visible) build(); else W = 0; }, 150);
    });

    return {
        show(value) { if (value !== visible) { visible = value; update(); } },
        move(value) { moving = value; document.body.classList.toggle("still", !value); update(); },
        setTheme(newTheme) { theme = newTheme; W = 0; update(); }
    };
})();


// ==========================================
// SETTINGS (saved on this device)
// ==========================================
const settings = { theme: "driftwood", motion: !matchMedia("(prefers-reduced-motion: reduce)").matches };
try { Object.assign(settings, JSON.parse(localStorage.getItem("called-it-settings"))); } catch { /* use the defaults */ }
if (!THEMES[settings.theme]) settings.theme = "driftwood";

function saveSettings() {
    try { localStorage.setItem("called-it-settings", JSON.stringify(settings)); } catch { /* storage is blocked */ }
}

function applyTheme() {
    const theme = THEMES[settings.theme];
    for (const [name, value] of Object.entries(theme.colors)) {
        document.documentElement.style.setProperty("--" + name, value);
    }
    document.querySelector('meta[name="theme-color"]').content = theme.colors.bg;
    lake.setTheme(theme);
}

function setUpSettings() {
    const dialog = document.getElementById("settings");
    const list = document.getElementById("theme-list");

    for (const [id, theme] of Object.entries(THEMES)) {
        const label = document.createElement("label");
        const radio = document.createElement("input");
        radio.type = "radio";
        radio.name = "theme";
        radio.checked = id === settings.theme;
        radio.addEventListener("change", () => { settings.theme = id; saveSettings(); applyTheme(); });

        // A tiny lake in the theme's colors
        const sample = document.createElement("span");
        const c = theme.lake;
        sample.className = "sample";
        sample.style.background = `linear-gradient(${c.sky[0]}, ${c.sky[1]} 42%, ${c.forest} 42% 58%, ${c.water[0]} 58%, ${c.water[1]})`;

        label.append(radio, sample, theme.name);
        list.append(label);
    }

    const motion = document.getElementById("motion");
    motion.checked = settings.motion;
    motion.addEventListener("change", () => { settings.motion = motion.checked; saveSettings(); lake.move(settings.motion); });

    dialog.addEventListener("click", (e) => { if (e.target === dialog) dialog.close(); });
    document.getElementById("open-settings").addEventListener("click", () => dialog.showModal());

    lake.move(settings.motion);
    applyTheme();
}

setUpSettings();
