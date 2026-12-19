// Animated drawings for the home page. Each <canvas data-scene="..."> gets one scene.
// A scene is a pure function of time, so it can be paused, resumed or drawn once
// (for people who ask for reduced motion) without keeping any state.
(() => {
  'use strict';

  const year = document.getElementById('year');
  if (year) year.textContent = new Date().getFullYear();

  const tokens = getComputedStyle(document.documentElement);
  const token = (name, fallback) => tokens.getPropertyValue(name).trim() || fallback;
  const C = {
    a: token('--a', '#2d5be3'),
    b: token('--b', '#e2572b'),
    ink: token('--ink', '#121316'),
    paper: token('--paper', '#ffffff'),
  };
  const still = window.matchMedia('(prefers-reduced-motion: reduce)');
  const control = document.querySelector('.motion-control');
  let pausedAt = null, pausedDuration = 0;
  const redraw = [];
  if (control) {
    const updateMotion = () => {
      control.hidden = still.matches;
      control.title = pausedAt === null ? 'Pause animations' : 'Resume animations';
      control.setAttribute('aria-label', control.title);
      control.classList.toggle('paused', pausedAt !== null);
      redraw.forEach(sync => sync());
    };
    control.addEventListener('click', () => {
      if (pausedAt === null) pausedAt = performance.now();
      else {
        pausedDuration += performance.now() - pausedAt;
        pausedAt = null;
      }
      updateMotion();
    });
    still.addEventListener('change', updateMotion);
    updateMotion();
  }

  const TAU = Math.PI * 2;

  const clamp = (x, lo = 0, hi = 1) => (x < lo ? lo : x > hi ? hi : x);
  const seg = (u, from, to) => clamp((u - from) / (to - from));
  const smooth = (x) => x * x * (3 - 2 * x);
  const inOut = (x) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
  const lerp = (a, b, x) => a + (b - a) * x;
  // 0 → 1 between a and b, back to 0 between c and d.
  const span = (u, a, b, c, d) => smooth(seg(u, a, b)) * (1 - smooth(seg(u, c, d)));

  function random(seed) {
    let s = seed | 0;
    return () => {
      s = (s + 0x6d2b79f5) | 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  // Roughly normal, mean 0 and deviation 1.
  const gauss = (r) => (r() + r() + r() + r() - 2) / 0.577;

  function bezier(p0, p1, p2, p3, t) {
    const m = 1 - t;
    const a = m * m * m, b = 3 * m * m * t, c = 3 * m * t * t, d = t * t * t;
    return [a * p0[0] + b * p1[0] + c * p2[0] + d * p3[0], a * p0[1] + b * p1[1] + c * p2[1] + d * p3[1]];
  }

  // The Coalign mark: two slanted bars, in the 32-unit box of assets/mark.svg.
  const MARK = [
    [[3, 27], [16, 5], [23, 5], [10, 27]],
    [[17, 27], [25, 13], [32, 13], [24, 27]],
  ];
  function markPath(g, cx, cy, height) {
    const s = height / 22;
    g.beginPath();
    for (const bar of MARK) {
      bar.forEach(([x, y], i) => {
        const px = cx + (x - 17.5) * s, py = cy + (y - 16) * s;
        if (i) g.lineTo(px, py); else g.moveTo(px, py);
      });
      g.closePath();
    }
  }

  /* ---------- The four small drawings ---------- */
  // All four are made of the same two things: the bars of the mark, drawn as leaning
  // solids in thin line, and grains that fill them and move between them.
  // Blue grains are your agent's context, coral ones a teammate's.

  const VIEW = { w: 480, h: 250 };
  const LEAN = 13 / 22;   // the mark's slant: how far right a bar goes for each unit up
  const BACK = [14, -8];  // a solid's depth, as it is drawn on the page
  const STEPS = 8;        // opacity steps a grain can take

  // A solid stands on `base` with its front face starting at x.
  const solid = (x, base, h, w = (h * 7) / 22) => ({ x, base, w, h });
  // A point in a solid: u across, v up, t back, each from 0 to 1.
  const spot = (b, u, v, t) => [b.x + u * b.w + v * b.h * LEAN + t * BACK[0], b.base - v * b.h + t * BACK[1]];

  // The edges of a solid, or of the slice of it between two heights.
  function wire(g, b, hair, alpha, low = 0, high = 1, color = C.ink, dash = null) {
    if (alpha <= 0.01) return;
    const trace = (...corners) => {
      g.beginPath();
      corners.forEach(([u, v, t], i) => {
        const [x, y] = spot(b, u, v, t);
        if (i) g.lineTo(x, y); else g.moveTo(x, y);
      });
      g.stroke();
    };
    g.strokeStyle = color;
    g.lineWidth = hair;
    g.lineJoin = 'round';
    g.setLineDash(dash || []);
    // The three edges that would be hidden if it were not see-through.
    g.globalAlpha = Math.min(1, alpha * 0.2);
    trace([1, low, 1], [0, low, 1], [0, high, 1]);
    trace([0, low, 0], [0, low, 1]);
    g.globalAlpha = Math.min(1, alpha * 0.66);
    trace([0, low, 0], [1, low, 0], [1, high, 0], [0, high, 0], [0, low, 0]);
    trace([0, high, 0], [0, high, 1], [1, high, 1], [1, high, 0]);
    trace([1, high, 1], [1, low, 1], [1, low, 0]);
    g.setLineDash([]);
  }

  // Grains are collected through a frame, then drawn in a few fills, each on a whole pixel.
  // Grains that are lying still are painted once into a picture and stamped from then on.
  function grainStore(scale, ratio, ox, oy) {
    const fine = Math.max(1, Math.round(1.1 * ratio));
    const bold = Math.max(1, Math.round(1.7 * ratio));
    const buckets = Array.from({ length: 4 * STEPS }, () => []);
    const px = (x) => Math.round((ox + x * scale) * ratio);
    const py = (y) => Math.round((oy + y * scale) * ratio);
    const step = (alpha) => Math.min(STEPS - 1, Math.floor(alpha * STEPS));
    return {
      put(color, alpha, x, y, big) {
        if (alpha < 0.06) return;
        buckets[(big ? 2 * STEPS : 0) + color * STEPS + step(alpha)].push(px(x), py(y));
      },
      flush(g) {
        g.save();
        g.setTransform(1, 0, 0, 1, 0, 0);
        buckets.forEach((bucket, i) => {
          if (!bucket.length) return;
          const size = i < 2 * STEPS ? fine : bold;
          g.fillStyle = Math.floor(i / STEPS) % 2 ? C.b : C.a;
          g.globalAlpha = ((i % STEPS) + 1) / STEPS;
          for (let n = 0; n < bucket.length; n += 2) g.fillRect(bucket[n], bucket[n + 1], size, size);
          bucket.length = 0;
        });
        g.restore();
      },
      // `lift` brightens every grain towards full strength.
      bake(list, color, lift = 0) {
        if (!list.length) return null;
        let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
        const places = list.map((p) => {
          const x = px(p.x), y = py(p.y);
          if (x < left) left = x;
          if (x > right) right = x;
          if (y < top) top = y;
          if (y > bottom) bottom = y;
          return [x, y];
        });
        const canvas = document.createElement('canvas');
        canvas.width = right - left + fine;
        canvas.height = bottom - top + fine;
        const c = canvas.getContext('2d');
        c.fillStyle = color ? C.b : C.a;
        list.forEach((p, i) => {
          c.globalAlpha = (step(lerp(p.a, 1, lift)) + 1) / STEPS;
          c.fillRect(places[i][0] - left, places[i][1] - top, fine, fine);
        });
        return { canvas, left, top };
      },
      stamp(g, picture, alpha = 1, shift = 0) {
        if (!picture || alpha < 0.02) return;
        g.save();
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.globalAlpha = Math.min(1, alpha);
        g.drawImage(picture.canvas, picture.left + Math.round(shift * scale * ratio), picture.top);
        g.restore();
      },
    };
  }

  // Grains lying in a solid between two heights, a little denser lower down.
  function heap(r, b, count, low, high) {
    const list = [];
    for (let i = 0; i < count; i += 1) {
      const u = 0.04 + r() * 0.92, v = lerp(low, high, Math.pow(r(), 1.15)), t = 0.05 + r() * 0.9;
      const [x, y] = spot(b, u, v, t);
      list.push({ u, v, t, x, y, a: (0.36 + r() * 0.64) * lerp(1, 0.74, t), k: r(), big: r() < 0.1 });
    }
    return list;
  }
  // The larger grains catch the light now and then.
  const glint = (p, time) => 0.84 + 0.16 * Math.sin(time * (0.5 + p.k) + p.k * 60);
  const resting = (p, time) => (p.big ? p.a * glint(p, time) : p.a);
  // Even speed with soft ends, so a stream looks like a stream and not two clumps.
  const glide = (x) => lerp(x, smooth(x), 0.45);

  // A heap ready to draw: its fine grains as one picture, the larger ones kept loose.
  const pile = (sand, list, color, lift = 0) => ({
    color,
    lift,
    still: sand.bake(list.filter((p) => !p.big), color, lift),
    loose: list.filter((p) => p.big),
  });
  function lay(g, sand, heaped, time, alpha = 1, shift = 0) {
    if (alpha < 0.02) return;
    sand.stamp(g, heaped.still, alpha, shift);
    for (const p of heaped.loose) sand.put(heaped.color, lerp(p.a, 1, heaped.lift) * alpha * glint(p, time), p.x + shift, p.y, true);
  }

  function diagram(period, stillAt, build) {
    return (w, h) => {
      const scale = Math.min(w / VIEW.w, h / VIEW.h);
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const ox = (w - VIEW.w * scale) / 2, oy = (h - VIEW.h * scale) / 2;
      const paint = build({
        hair: Math.max(1, 1.1 * scale) / scale,
        sand: grainStore(scale, ratio, ox, oy),
        // How many grains cover an area of the stage, whatever size it is drawn at.
        count: (area, each = 1.15) => Math.max(12, Math.round((area * scale * scale) / each)),
      });
      return {
        still: stillAt * period,
        draw(g, time) {
          g.save();
          g.translate(ox, oy);
          g.scale(scale, scale);
          paint(g, (time % period) / period, time);
          g.restore();
        },
      };
    };
  }

  // Connect: a line joins the two, and grains start to cross it both ways.
  const connect = diagram(9, 0.6, ({ hair, sand, count }) => {
    const r = random(31);
    const mine = solid(30, 196, 126), theirs = solid(364, 196, 80.2, mine.w);
    const blue = pile(sand, heap(r, mine, count(mine.w * mine.h * 0.9), 0, 0.9), 0);
    const coral = pile(sand, heap(r, theirs, count(theirs.w * theirs.h * 0.88), 0, 0.88), 1);
    const y = 152;
    const from = mine.x + mine.w + (mine.base - y - 4) * LEAN + 7;
    const to = theirs.x + (theirs.base - y) * LEAN;
    const mid = (from + to) / 2;
    const trips = [];
    const each = count(1500, 12);
    for (let i = 0; i < each * 2; i += 1) {
      const color = i % 2;
      const [home, other] = color ? [theirs, mine] : [mine, theirs];
      trips.push({
        color,
        dir: color ? -1 : 1,
        start: spot(home, r(), color ? 0.2 + r() * 0.6 : 0.12 + r() * 0.42, r()),
        end: spot(other, 0.08 + r() * 0.84, 0.08 + r() * 0.72, 0.1 + r() * 0.8),
        lane: y + (color ? 3 : -3) + (r() - 0.5) * 3,
        a: color ? to : from,
        b: color ? from : to,
        at: 0.33 + r() * 0.37,
      });
    }
    // Out of one solid, along the line, into the other.
    const place = (p, q) => {
      if (q < 0.16) return bezier(p.start, [p.start[0] + p.dir * 14, p.start[1]], [p.a - p.dir * 16, p.lane], [p.a, p.lane], q / 0.16);
      if (q < 0.84) return [lerp(p.a, p.b, (q - 0.16) / 0.68), p.lane];
      return bezier([p.b, p.lane], [p.b + p.dir * 16, p.lane], [p.end[0] - p.dir * 12, p.end[1]], p.end, (q - 0.84) / 0.16);
    };
    return (g, u, time) => {
      const gone = 1 - smooth(seg(u, 0.9, 0.97));
      const linked = smooth(seg(u, 0.08, 0.27)) * (1 - smooth(seg(u, 0.91, 0.985)));
      lay(g, sand, blue, time);
      lay(g, sand, coral, time);
      for (const p of trips) {
        const q = (u - p.at) / 0.2;
        if (q <= 0) continue;
        if (q >= 1) { sand.put(p.color, 0.95 * gone, p.end[0], p.end[1], true); continue; }
        const [x, py] = place(p, q);
        sand.put(p.color, 0.95, x, py, true);
      }
      sand.flush(g);
      wire(g, mine, hair, 1);
      wire(g, theirs, hair, 1);
      if (linked > 0) {
        g.globalAlpha = 0.45;
        g.strokeStyle = C.ink;
        g.lineWidth = hair;
        g.beginPath();
        g.moveTo(from, y);
        g.lineTo(lerp(from, mid - 13, linked), y);
        g.moveTo(to, y);
        g.lineTo(lerp(to, mid + 13, linked), y);
        g.stroke();
        const on = smooth(seg(linked, 0.8, 1));
        if (on > 0) {
          g.globalAlpha = on;
          g.fillStyle = C.ink;
          markPath(g, mid, y, 12);
          g.fill();
        }
      }
    };
  });

  // Share: one slice of yours is marked, and a copy of just that slice goes over.
  const share = diagram(10, 0.7, ({ hair, sand, count }) => {
    const r = random(47);
    const mine = solid(42, 208, 154), theirs = solid(322, 208, 98, mine.w);
    const low = 0.36, high = 0.56, middle = (low + high) / 2;
    const area = mine.w * mine.h;
    const rest = pile(sand, heap(r, mine, count(area * low), 0, low - 0.012).concat(heap(r, mine, count(area * (0.94 - high)), high + 0.012, 0.94)), 0);
    const slice = heap(r, mine, count(area * (high - low)), low + 0.012, high - 0.012);
    slice.forEach((p) => { p.lag = (1 - p.u) * 0.035 + r() * 0.045; });
    const chosen = pile(sand, slice, 0), marked = pile(sand, slice, 0, 0.5);
    const coral = pile(sand, heap(r, theirs, count(theirs.w * theirs.h * 0.53), 0, 0.53), 1);
    const reach = theirs.x - mine.x;
    return (g, u, time) => {
      const gone = 1 - smooth(seg(u, 0.9, 0.975));
      const picked = smooth(seg(u, 0.05, 0.15)) * gone;
      const slide = reach * inOut(seg(u, 0.25, 0.56));
      lay(g, sand, rest, time, lerp(1, 0.4, picked));
      lay(g, sand, chosen, time);
      sand.stamp(g, marked.still, picked);
      // The copy: its grains set off one after another, then lie still again on the far side.
      if (u >= 0.63) lay(g, sand, marked, time, gone, reach);
      else if (u > 0.25) {
        for (const p of slice) {
          const q = seg(u, 0.25 + p.lag, 0.54 + p.lag);
          if (q > 0) sand.put(0, lerp(p.a, 1, 0.5), p.x + reach * inOut(q), p.y, p.big);
        }
      }
      lay(g, sand, coral, time);
      sand.flush(g);
      wire(g, mine, hair, 1);
      wire(g, theirs, hair, 1);
      wire(g, mine, hair, picked * 1.3, low, high, C.a);
      if (u > 0.25 && gone > 0) {
        const copy = { ...mine, x: mine.x + slide };
        wire(g, copy, hair, gone * 1.3, low, high, C.a);
        // The copy stays tied to where it came from.
        const [x1, y1] = spot(mine, 1, middle, 0.5);
        const [x2, y2] = spot(copy, 0, middle, 0.5);
        if (x2 > x1 + 2) {
          g.globalAlpha = 0.6 * gone;
          g.strokeStyle = C.a;
          g.lineWidth = hair;
          g.setLineDash([2, 3]);
          g.beginPath();
          g.moveTo(x1, y1);
          g.lineTo(x2, y2);
          g.stroke();
          g.setLineDash([]);
        }
      }
    };
  });

  // Ask: a question goes over, the other side is searched, and an answer comes back.
  const ask = diagram(10, 0.86, ({ hair, sand, count }) => {
    const r = random(59);
    const mine = solid(44, 204, 129), theirs = solid(350, 204, 82, mine.w);
    const blue = pile(sand, heap(r, mine, count(mine.w * mine.h * 0.6), 0, 0.6), 0);
    const known = heap(r, theirs, count(theirs.w * theirs.h * 0.92), 0, 0.92);
    const coral = pile(sand, known, 1);
    const reply = [];
    for (const p of known) {
      if (p.v < 0.34 || p.v > 0.58 || r() > 0.55) continue;
      const end = spot(mine, 0.05 + r() * 0.9, 0.64 + r() * 0.13, 0.06 + r() * 0.88);
      const lift = 30 + r() * 16;
      reply.push({ from: [p.x, p.y], end, c1: [p.x - 50, lift], c2: [end[0] + 60, lift], at: 0.53 + r() * 0.09, a: p.a, big: r() < 0.3 });
    }
    const q0 = spot(mine, 0.5, 0.63, 0.5), q3 = spot(theirs, 0.5, 0.95, 0.5);
    const q1 = [q0[0] + 70, 18], q2 = [q3[0] - 70, 18];
    return (g, u, time) => {
      const gone = 1 - smooth(seg(u, 0.91, 0.98));
      const away = span(u, 0.02, 0.09, 0.9, 0.98);
      const asking = seg(u, 0.12, 0.31);
      const searching = span(u, 0.3, 0.33, 0.46, 0.5);
      const found = span(u, 0.44, 0.49, 0.6, 0.68);
      const band = lerp(0.98, -0.06, seg(u, 0.31, 0.47));
      lay(g, sand, blue, time);
      lay(g, sand, coral, time, lerp(1, 0.66, away) * lerp(1, 0.6, searching));
      // A band of light runs down through what the other agent knows.
      if (searching > 0) {
        for (const p of known) {
          const lit = searching * clamp(1 - Math.abs(p.v - band) / 0.075);
          if (lit > 0.1) sand.put(1, lit, p.x, p.y, p.big || lit > 0.5);
        }
      }
      for (const p of reply) {
        if (found > 0) sand.put(1, found, p.from[0], p.from[1], found > 0.5);
        const q = (u - p.at) / 0.2;
        if (q <= 0) continue;
        if (q >= 1) { sand.put(1, lerp(p.a, 1, 0.4) * gone, p.end[0], p.end[1]); continue; }
        const [x, y] = bezier(p.from, p.c1, p.c2, p.end, glide(q));
        sand.put(1, 0.95, x, y, p.big);
      }
      sand.flush(g);
      wire(g, mine, hair, 1);
      wire(g, theirs, hair, lerp(1, 0.62, away), 0, 1, C.ink, away > 0.5 ? [3, 3] : null);
      // The question, and the way it took.
      if (asking > 0) {
        const reached = glide(asking);
        const fade = 1 - smooth(seg(u, 0.32, 0.44));
        if (fade > 0) {
          g.globalAlpha = 0.4 * fade;
          g.strokeStyle = C.a;
          g.lineWidth = hair;
          g.setLineDash([2, 4]);
          g.beginPath();
          g.moveTo(q0[0], q0[1]);
          for (let i = 1; i <= 40; i += 1) {
            const [x, y] = bezier(q0, q1, q2, q3, (reached * i) / 40);
            g.lineTo(x, y);
          }
          g.stroke();
          g.setLineDash([]);
        }
        if (asking < 1) {
          const [x, y] = bezier(q0, q1, q2, q3, reached);
          g.globalAlpha = Math.min(1, asking * 12);
          g.fillStyle = C.paper;
          g.strokeStyle = C.a;
          g.lineWidth = Math.max(hair, 1.5);
          g.beginPath();
          g.arc(x, y, 4.2, 0, TAU);
          g.fill();
          g.stroke();
        }
      }
    };
  });

  // Align: both start building in the same place, then settle side by side, as the mark.
  const align = diagram(11, 0.87, ({ hair, sand, count }) => {
    const r = random(71);
    const unit = 7.2;
    const left = solid(128, 214, 22 * unit), right = solid(128 + 14 * unit, 214, 14 * unit, 7 * unit);
    const roomLeft = left.w * left.h, roomRight = right.w * right.h;
    // A grain comes in from its own side of the picture.
    const enter = (color, end, at) => {
      const from = [color ? VIEW.w + 8 : -8, 152 + gauss(r) * 15];
      return { color, from, end, c1: [lerp(from[0], end[0], 0.5), from[1]], c2: [lerp(from[0], end[0], 0.78), end[1]], at };
    };
    const arrive = (color, b, n, low, high, first, last) => heap(r, b, n, low, high).map((p) => ({ ...p, ...enter(color, [p.x, p.y], lerp(first, last, r())) }));
    const blueFirst = arrive(0, left, count(roomLeft * 0.5), 0, 0.5, 0.02, 0.2);
    const blueLater = arrive(0, left, count(roomLeft * 0.44), 0.5, 0.94, 0.56, 0.74);
    const coralLater = arrive(1, right, count(roomRight * 0.3), 0.62, 0.92, 0.56, 0.74);
    // Coral's first grains land in blue's bar, then move over to their own.
    const coralFirst = heap(r, right, count(roomRight * 0.62), 0, 0.62).map((p) => {
      const wrong = spot(left, 0.04 + r() * 0.92, r() * 0.5, 0.05 + r() * 0.9);
      return { ...p, ...enter(1, wrong, lerp(0.02, 0.2, r())), hop: 0.42 + (1 - p.v / 0.62) * 0.05 + r() * 0.05 };
    });
    const settled = [blueFirst, blueLater, coralLater, coralFirst].map((list) => pile(sand, list, list[0].color));
    return (g, u, time) => {
      const gone = 1 - smooth(seg(u, 0.91, 0.98));
      const clash = span(u, 0.29, 0.32, 0.4, 0.45);
      const flying = (p) => {
        const q = (u - p.at) / 0.11;
        if (q <= 0) return true;
        if (q >= 1) return false;
        const [x, y] = bezier(p.from, p.c1, p.c2, p.end, glide(q));
        sand.put(p.color, 0.85 * Math.min(1, q * 5), x, y, p.big);
        return true;
      };
      const shake = (p) => clash * 1.3 * Math.sin(u * 430 + p.k * 40);
      // Once a whole group has landed and nothing disturbs it, it is drawn as one picture.
      const group = (list, heaped, landed, shaken) => {
        if (u >= landed && !(shaken && clash > 0)) { lay(g, sand, heaped, time, gone); return; }
        for (const p of list) if (!flying(p)) sand.put(p.color, resting(p, time), p.x + (shaken ? shake(p) : 0), p.y, p.big);
      };
      group(blueFirst, settled[0], 0.31, true);
      group(blueLater, settled[1], 0.85, false);
      group(coralLater, settled[2], 0.85, false);
      if (u >= 0.65) lay(g, sand, settled[3], time, gone);
      else {
        for (const p of coralFirst) {
          if (flying(p)) continue;
          const q = (u - p.hop) / 0.12;
          if (q <= 0) sand.put(1, resting(p, time), p.end[0] + shake(p), p.end[1], p.big);
          else if (q < 1) {
            const [x, y] = bezier(p.end, [p.end[0] + 8, p.end[1] - 30], [p.x - 8, p.y - 30], [p.x, p.y], inOut(q));
            sand.put(1, 0.85, x, y, p.big);
          } else sand.put(1, resting(p, time), p.x, p.y, p.big);
        }
      }
      sand.flush(g);
      wire(g, left, hair, 1);
      wire(g, right, hair, span(u, 0.35, 0.43, 0.93, 0.99));
    };
  });

  /* ---------- Hero: both sides stream in and line up as the mark ---------- */

  function hero(w, h) {
    const r = random(21);
    const ratio = Math.min(window.devicePixelRatio || 1, 2);
    const snap = (v) => Math.round(v * ratio) / ratio;
    const cx = w / 2, cy = h / 2;
    const s = Math.min(h * 0.56, w * 0.26) / 22;
    const fine = Math.max(1, Math.round(1.5 * ratio)) / ratio;
    const bold = Math.max(1, Math.round(2 * ratio)) / ratio;
    const area = w * h;
    const period = 26;
    // Phases of one dot's trip: wait on its shore, stream in, sit in the mark, stream out, fade.
    const LEAVE = 0.05, SIT = 0.34, GO = 0.74, LAND = 0.92;
    const sitting = Math.round(clamp(area / 150, 900, 3800));
    const count = Math.round(sitting / (GO - SIT));

    const shoreX = (side, reach) => (side < 0 ? reach : w - reach);

    // The shores are sand that does not move: painted once, then reused every frame.
    const sand = document.createElement('canvas');
    sand.width = Math.round(w * ratio);
    sand.height = Math.round(h * ratio);
    const paintSand = sand.getContext('2d');
    const speck = Math.max(1, Math.round(1.1 * ratio));
    const specks = Math.round(clamp(area / 13, 7000, 46000));
    for (let i = 0; i < specks; i += 1) {
      const side = i % 2 ? 1 : -1;
      const x = shoreX(side, Math.abs(gauss(r)) * w * 0.1);
      const y = cy + gauss(r) * h * 0.26;
      const other = r() < 0.04;
      paintSand.fillStyle = (side < 0) !== other ? C.a : C.b;
      paintSand.globalAlpha = 0.1 + r() * r() * 0.8;
      paintSand.fillRect(Math.round(x * ratio), Math.round(y * ratio), speck, speck);
    }

    // A little of the sand shimmers.
    const glints = [];
    const glintCount = Math.round(clamp(area / 420, 300, 1400));
    for (let i = 0; i < glintCount; i += 1) {
      const side = i % 2 ? 1 : -1;
      glints.push({
        x: shoreX(side, Math.abs(gauss(r)) * w * 0.09), y: cy + gauss(r) * h * 0.24,
        color: side < 0 ? 0 : 1, phase: r() * TAU, speed: 0.2 + r() * 0.5, reach: 1 + r() * 3, alpha: 0.3 + r() * 0.6,
      });
    }

    // n says how far below the middle a dot starts, in deviations. Its height in the bar
    // and on the far shore follow from the same n, so the streams fan in without crossing.
    const movers = [];
    for (let i = 0; i < count; i += 1) {
      const color = r() < 0.61 ? 0 : 1;
      const side = color === 0 ? -1 : 1;
      const n = gauss(r);
      const from = [shoreX(side, Math.abs(gauss(r)) * w * 0.07), cy + n * h * 0.15];
      const v = 1 / (1 + Math.exp(1.7 * n));
      const barX = (color === 0 ? lerp(3, 16, v) : lerp(17, 25, v)) + r() * 7;
      const barY = color === 0 ? lerp(27, 5, v) : lerp(27, 13, v);
      const to = [cx + (barX - 17.5) * s, cy + (barY - 16) * s];
      const end = [shoreX(-side, Math.abs(gauss(r)) * w * 0.09), cy + (n * 0.8 + gauss(r) * 0.3) * h * 0.2];
      movers.push({
        color, from, to, end,
        in1: [lerp(from[0], to[0], 0.5), from[1]],
        in2: [lerp(from[0], to[0], 0.8), to[1]],
        out1: [lerp(to[0], end[0], 0.2), to[1]],
        out2: [lerp(to[0], end[0], 0.5), end[1]],
        phase: r(), alpha: 0.5 + r() * 0.5,
      });
    }
    // Two sizes × two colours × five opacity steps: twenty fills a frame.
    const buckets = Array.from({ length: 20 }, () => []);
    const put = (color, alpha, x, y, big) => {
      if (alpha <= 0.03) return;
      buckets[(big ? 10 : 0) + color * 5 + Math.min(4, Math.floor(alpha * 5))].push(snap(x), snap(y));
    };

    return {
      still: 6,
      draw(g, time) {
        g.drawImage(sand, 0, 0, w, h);
        for (const bucket of buckets) bucket.length = 0;
        for (const p of glints) {
          const k = time * p.speed + p.phase;
          put(p.color, p.alpha * (0.5 + 0.5 * Math.sin(k * 1.7)), p.x + Math.cos(k) * p.reach, p.y + Math.sin(k * 0.8) * p.reach, false);
        }
        for (const p of movers) {
          const u = (time / period + p.phase) % 1;
          if (u < LEAVE) {
            put(p.color, p.alpha * seg(u, 0, LEAVE * 0.6), p.from[0], p.from[1], false);
          } else if (u < SIT) {
            const [x, y] = bezier(p.from, p.in1, p.in2, p.to, glide(seg(u, LEAVE, SIT)));
            put(p.color, p.alpha, x, y, false);
          } else if (u < GO) {
            put(p.color, lerp(p.alpha, 1, 0.6), p.to[0], p.to[1], true);
          } else if (u < LAND) {
            const q = seg(u, GO, LAND);
            const [x, y] = bezier(p.to, p.out1, p.out2, p.end, glide(q));
            put(p.color, p.alpha * lerp(0.7, 0.3, q), x, y, false);
          } else {
            put(p.color, p.alpha * 0.3 * (1 - seg(u, 0.95, 1)), p.end[0], p.end[1], false);
          }
        }
        buckets.forEach((bucket, i) => {
          const size = i < 10 ? fine : bold;
          g.fillStyle = i % 10 < 5 ? C.a : C.b;
          g.globalAlpha = ((i % 5) + 1) / 5;
          for (let n = 0; n < bucket.length; n += 2) g.fillRect(bucket[n], bucket[n + 1], size, size);
        });
      },
    };
  }

  /* ---------- Closing panel: dots moving in parallel lanes, at the mark's slant ---------- */

  function lanes(w, h) {
    const r = random(5);
    const along = [0.509, -0.861];
    const across = [0.861, 0.509];
    const spacing = 13, pitch = 7;
    const reach = Math.hypot(w, h);
    const list = [];
    for (let offset = -reach; offset < reach; offset += spacing) {
      list.push({ offset, speed: 5 + r() * 9, color: list.length % 2, seed: Math.floor(r() * 1000) });
    }
    const size = w < 420 ? 2 : 2.5;
    const on = (lane, index) => {
      const n = Math.sin((index * 12.9898 + lane.seed * 78.233) * 1.0) * 43758.5453;
      return n - Math.floor(n);
    };
    return {
      still: 3,
      draw(g, time) {
        for (const lane of list) {
          const travelled = lane.speed * time;
          const shift = travelled % pitch;
          const passed = Math.floor(travelled / pitch);
          g.fillStyle = lane.color ? C.b : C.a;
          for (let d = -reach; d < reach; d += pitch) {
            const pos = d + shift;
            const x = w / 2 + lane.offset * across[0] + pos * along[0];
            const y = h / 2 + lane.offset * across[1] + pos * along[1];
            if (x < -4 || x > w + 4 || y < -4 || y > h + 4) continue;
            const weight = on(lane, Math.round(d / pitch) - passed);
            if (weight < 0.52) continue;
            g.globalAlpha = (weight - 0.52) * 1.9;
            g.fillRect(x, y, size, size);
          }
        }
      },
    };
  }

  /* ---------- Updates page: two streams pass side by side and make the mark ---------- */

  function sign(w, h) {
    const r = random(9);
    const along = [0.509, -0.861];
    const across = [0.861, 0.509];
    const cx = w / 2, cy = h / 2;
    const s = Math.min(h * 0.6, w * 0.36) / 22;
    // The mark is two slanted bars a bar's width apart, so it fits a lane grid:
    // `per` lanes of one colour, `per` empty, `per` of the other.
    const per = Math.max(3, Math.round((6.03 * s) / 6.6));
    const gap = (6.03 * s) / per;
    const first = -6.89 * s;
    const top = [cy - 11 * s, cy - 3 * s], bottom = cy + 11 * s;
    const size = gap * 0.42;
    const lanes = [];
    const from = Math.floor((-w * 0.5 * across[0] - h * 0.5 * across[1] - first) / gap) - 1;
    const to = Math.ceil((w * 0.5 * across[0] + h * 0.5 * across[1] - first) / gap) + 1;
    for (let i = from; i <= to; i++) {
      const second = i >= per * 1.5;
      lanes.push({
        offset: first + (i + 0.5) * gap,
        bar: i >= 0 && i < per ? 0 : i >= per * 2 && i < per * 3 ? 1 : -1,
        color: second ? C.b : C.a,
        speed: (second ? -1 : 1) * (5 + r() * 6),
        seed: Math.floor(r() * 1000),
      });
    }
    const weigh = (lane, index) => {
      const n = Math.sin(index * 12.9898 + lane.seed * 78.233) * 43758.5453;
      return n - Math.floor(n);
    };
    return {
      still: 4,
      draw(g, time) {
        for (const lane of lanes) {
          const ox = cx + lane.offset * across[0], oy = cy + lane.offset * across[1];
          const travelled = lane.speed * time;
          const low = Math.ceil(((oy - h - 4) / -along[1] - travelled) / gap);
          const high = Math.floor(((oy + 4) / -along[1] - travelled) / gap);
          g.fillStyle = lane.color;
          for (let k = low; k <= high; k++) {
            const pos = k * gap + travelled;
            const x = ox + pos * along[0];
            if (x < -4 || x > w + 4) continue;
            const y = oy + pos * along[1];
            const weight = weigh(lane, k);
            const inside = lane.bar < 0 ? 0 : clamp(Math.min(y - top[lane.bar], bottom - y) / 5 + 0.5);
            const far = clamp(Math.abs(x - cx) / (w * 0.5));
            const loose = weight > 0.7 ? (weight - 0.7) * 1.5 * (1 - 0.6 * far * far) : 0;
            const held = weight > 0.07 ? 0.42 + 0.58 * weight : 0;
            const alpha = lerp(loose, held, inside);
            if (alpha < 0.02) continue;
            const side = size * lerp(0.82, 1.12, inside);
            g.globalAlpha = alpha;
            g.fillRect(x - side / 2, y - side / 2, side, side);
          }
        }
      },
    };
  }

  /* ---------- Mounting ---------- */

  const scenes = { hero, connect, share, ask, align, lanes, sign };

  function mount(canvas, make) {
    const g = canvas.getContext('2d');
    const began = performance.now();
    let scene = null, w = 0, h = 0, ratio = 1, visible = false, frame = 0, painted = 0;

    const paint = (now) => {
      if (!scene) return;
      painted = now;
      g.setTransform(ratio, 0, 0, ratio, 0, 0);
      g.clearRect(0, 0, w, h);
      g.globalAlpha = 1;
      scene.draw(g, still.matches ? scene.still : ((pausedAt ?? now) - began - pausedDuration) / 1000);
    };
    const tick = (now) => {
      // These move slowly: about 60 frames a second is plenty, even on a faster screen.
      if (now - painted > 14) paint(now);
      frame = visible && !still.matches && pausedAt === null ? requestAnimationFrame(tick) : 0;
    };
    const sync = () => {
      if (visible && !still.matches && pausedAt === null) {
        if (!frame) frame = requestAnimationFrame(tick);
      } else {
        if (frame) cancelAnimationFrame(frame);
        frame = 0;
        paint(performance.now());
      }
    };
    const resize = () => {
      const box = canvas.getBoundingClientRect();
      if (!box.width || !box.height) return;
      ratio = Math.min(window.devicePixelRatio || 1, 2);
      w = box.width;
      h = box.height;
      canvas.width = Math.round(w * ratio);
      canvas.height = Math.round(h * ratio);
      scene = make(w, h);
      paint(performance.now());
    };

    new ResizeObserver(resize).observe(canvas);
    new IntersectionObserver(([entry]) => { visible = entry.isIntersecting; sync(); }, { rootMargin: '120px' }).observe(canvas);
    if (control) redraw.push(sync);
    else still.addEventListener('change', sync);
  }

  document.querySelectorAll('canvas[data-scene]').forEach((canvas) => {
    const make = scenes[canvas.dataset.scene];
    if (make) mount(canvas, make);
  });
})();
