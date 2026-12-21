/* ==========================================================================
   Partial Derivatives Lab — Math Engine, Presets & Safe Expression Parser
   NMIET, Pune • FY B.Tech Mathematics Exhibition
   ========================================================================== */

(function (global) {
  'use strict';

  // ---- Safe Mathematical Expression Parser (Recursive Descent) ----
  // Supports: +, -, *, /, ^, parentheses, unary +/-, implicit multiplication
  // Variables: x, y
  // Constants: pi, e
  // Functions: sin, cos, tan, asin, acos, atan, sinh, cosh, tanh, exp, ln, log, sqrt, abs, floor, ceil

  const CONSTANTS = {
    pi: Math.PI,
    e: Math.E,
  };

  const FUNCTIONS = {
    sin: Math.sin,
    cos: Math.cos,
    tan: Math.tan,
    asin: Math.asin,
    acos: Math.acos,
    atan: Math.atan,
    sinh: Math.sinh,
    cosh: Math.cosh,
    tanh: Math.tanh,
    exp: Math.exp,
    ln: Math.log,
    log: Math.log10 ? Math.log10 : (v) => Math.log(v) / Math.LN10,
    sqrt: Math.sqrt,
    abs: Math.abs,
    floor: Math.floor,
    ceil: Math.ceil,
  };

  function tokenize(expr) {
    const tokens = [];
    let i = 0;
    const s = expr.replace(/\u2212/g, '-').replace(/\u00d7/g, '*').replace(/\u00f7/g, '/').replace(/\u03c0/gi, 'pi');

    while (i < s.length) {
      const ch = s[i];
      if (/\s/.test(ch)) {
        i++;
        continue;
      }
      if (/[0-9.]/.test(ch)) {
        let num = '';
        let dots = 0;
        while (i < s.length && /[0-9.]/.test(s[i])) {
          if (s[i] === '.') dots++;
          if (dots > 1) throw new Error('Invalid number format');
          num += s[i++];
        }
        // Scientific notation like 1e-3
        if (i < s.length && (s[i] === 'e' || s[i] === 'E') && (/[0-9]/.test(s[i + 1]) || ((s[i + 1] === '+' || s[i + 1] === '-') && /[0-9]/.test(s[i + 2])))) {
          num += s[i++];
          if (s[i] === '+' || s[i] === '-') num += s[i++];
          while (i < s.length && /[0-9]/.test(s[i])) num += s[i++];
        }
        const val = parseFloat(num);
        if (!Number.isFinite(val)) throw new Error('Invalid number: ' + num);
        tokens.push({ type: 'num', value: val });
        continue;
      }
      if (/[a-zA-Z_]/.test(ch)) {
        let id = '';
        while (i < s.length && /[a-zA-Z_]/.test(s[i])) id += s[i++];
        const low = id.toLowerCase();
        if (FUNCTIONS[low] || CONSTANTS[low] !== undefined || low === 'x' || low === 'y') {
          tokens.push({ type: 'id', value: low });
        } else {
          // Support simple implicit multiplication like "xy", "xx", "xsin" -> split letter-by-letter if valid
          let k = 0;
          while (k < low.length) {
            if (low[k] === 'x' || low[k] === 'y') {
              tokens.push({ type: 'id', value: low[k] });
              k++;
            } else if (low.slice(k, k + 2) === 'pi') {
              tokens.push({ type: 'id', value: 'pi' });
              k += 2;
            } else {
              const rest = low.slice(k);
              if (FUNCTIONS[rest]) {
                tokens.push({ type: 'id', value: rest });
                break;
              }
              throw new Error('Unknown symbol: ' + id);
            }
          }
        }
        continue;
      }
      if ('+-*/^(),'.includes(ch)) {
        tokens.push({ type: 'op', value: ch });
        i++;
        continue;
      }
      throw new Error('Unexpected character: ' + ch);
    }

    // Insert implicit multiplication tokens where needed:
    // num followed by id or '('; ')' followed by num, id, or '(';
    // var/const id followed by num, id, or '('
    const out = [];
    for (let j = 0; j < tokens.length; j++) {
      const cur = tokens[j];
      out.push(cur);
      if (j + 1 >= tokens.length) break;
      const next = tokens[j + 1];
      const curIsValue =
        cur.type === 'num' ||
        (cur.type === 'op' && cur.value === ')') ||
        (cur.type === 'id' && !FUNCTIONS[cur.value]);
      const nextStartsValue =
        next.type === 'num' ||
        next.type === 'id' ||
        (next.type === 'op' && next.value === '(');
      if (curIsValue && nextStartsValue) {
        out.push({ type: 'op', value: '*' });
      }
    }
    return out;
  }

  function compileExpression(expr) {
    const trimmed = String(expr || '').trim();
    if (!trimmed) throw new Error('Enter an expression in x and y');
    const tokens = tokenize(trimmed);
    let pos = 0;

    function peek() {
      return tokens[pos] || null;
    }
    function consume() {
      return tokens[pos++];
    }

    function parseExpr() {
      let node = parseTerm();
      while (peek() && peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
        const op = consume().value;
        const right = parseTerm();
        const left = node;
        node = op === '+' ? (x, y) => left(x, y) + right(x, y) : (x, y) => left(x, y) - right(x, y);
      }
      return node;
    }

    function parseTerm() {
      let node = parseUnary();
      while (peek() && peek().type === 'op' && (peek().value === '*' || peek().value === '/')) {
        const op = consume().value;
        const right = parseUnary();
        const left = node;
        node = op === '*' ? (x, y) => left(x, y) * right(x, y) : (x, y) => left(x, y) / right(x, y);
      }
      return node;
    }

    function parseUnary() {
      if (peek() && peek().type === 'op' && (peek().value === '+' || peek().value === '-')) {
        const op = consume().value;
        const operand = parseUnary();
        return op === '-' ? (x, y) => -operand(x, y) : operand;
      }
      return parsePower();
    }

    function parsePower() {
      const base = parsePrimary();
      if (peek() && peek().type === 'op' && peek().value === '^') {
        consume();
        const exp = parseUnary(); // right-associative, handles 2^-x
        return (x, y) => Math.pow(base(x, y), exp(x, y));
      }
      return base;
    }

    function parsePrimary() {
      const tok = peek();
      if (!tok) throw new Error('Unexpected end of expression');
      if (tok.type === 'num') {
        consume();
        const v = tok.value;
        return () => v;
      }
      if (tok.type === 'op' && tok.value === '(') {
        consume();
        const inner = parseExpr();
        const close = peek();
        if (!close || close.type !== 'op' || close.value !== ')') {
          throw new Error('Missing closing parenthesis');
        }
        consume();
        return inner;
      }
      if (tok.type === 'id') {
        consume();
        const id = tok.value;
        if (id === 'x') return (x) => x;
        if (id === 'y') return (_, y) => y;
        if (CONSTANTS[id] !== undefined) {
          const c = CONSTANTS[id];
          return () => c;
        }
        if (FUNCTIONS[id]) {
          const open = peek();
          if (!open || open.type !== 'op' || open.value !== '(') {
            throw new Error('Expected "(" after function ' + id);
          }
          consume();
          const arg = parseExpr();
          const close = peek();
          if (!close || close.type !== 'op' || close.value !== ')') {
            throw new Error('Missing ")" after ' + id + '(...)');
          }
          consume();
          const fn = FUNCTIONS[id];
          return (x, y) => fn(arg(x, y));
        }
      }
      throw new Error('Unexpected token: ' + tok.value);
    }

    const fn = parseExpr();
    if (pos < tokens.length) {
      throw new Error('Unexpected token: ' + tokens[pos].value);
    }
    // Sanity test on sample point
    const testVal = fn(0.5, -0.3);
    if (typeof testVal !== 'number') throw new Error('Expression did not evaluate to a number');
    return fn;
  }

  // ---- Surface Presets (matching Chart 1, Chart 2 & Chart 3!) ----
  const PRESETS = [
    {
      id: 'double-peak',
      name: 'Double Peak',
      tag: 'Chart 1 Hero',
      formulaText: '1.85e^(-(x+0.8)²-(y-0.55)²) + 1.3e^(-(x-0.95)²-(y+0.65)²) - 0.85e^(-(x+0.25)²-(y+1.1)²) + 0.14sin(1.4x)cos(1.4y)',
      expr: '1.85*exp(-((x+0.8)^2+(y-0.55)^2))+1.3*exp(-((x-0.95)^2+(y+0.65)^2))-0.85*exp(-((x+0.25)^2+(y+1.1)^2))+0.14*sin(1.4*x)*cos(1.4*y)',
      range: 2.5,
      zScale: 1.0,
      defaultProbe: { x: -0.15, y: 0.25 },
      fn: (x, y) =>
        1.85 * Math.exp(-((x + 0.8) * (x + 0.8) + (y - 0.55) * (y - 0.55))) +
        1.30 * Math.exp(-((x - 0.95) * (x - 0.95) + (y + 0.65) * (y + 0.65))) -
        0.85 * Math.exp(-((x + 0.25) * (x + 0.25) + (y + 1.1) * (y + 1.1))) +
        0.14 * Math.sin(1.4 * x) * Math.cos(1.4 * y),
      note: 'Two local maxima, a valley minimum, and a saddle ridge between peaks — mirrors your exhibition poster.',
    },
    {
      id: 'saddle',
      name: 'Saddle',
      tag: 'Minimax',
      formulaText: '0.28(x² - y²)',
      expr: '0.28*(x^2 - y^2)',
      range: 2.5,
      zScale: 1.0,
      defaultProbe: { x: 0.85, y: 0.55 },
      fn: (x, y) => 0.28 * (x * x - y * y),
      note: 'At (0, 0), ∂f/∂x = 0 and ∂f/∂y = 0, yet the Hessian D < 0 — upward along X, downward along Y.',
    },
    {
      id: 'local-max',
      name: 'Local Max',
      tag: 'Hilltop',
      formulaText: '1.9 - 0.36(x² + y²)',
      expr: '1.9 - 0.36*(x^2 + y^2)',
      range: 2.5,
      zScale: 0.95,
      defaultProbe: { x: 1.1, y: 0.65 },
      fn: (x, y) => 1.9 - 0.36 * (x * x + y * y),
      note: 'Every gradient arrow points radially inward toward the peak (0, 0). Here D > 0 and f_xx < 0.',
    },
    {
      id: 'local-min',
      name: 'Local Min',
      tag: 'AI Loss Bowl',
      formulaText: '0.32(x² + y²) - 0.4',
      expr: '0.32*(x^2 + y^2) - 0.4',
      range: 2.5,
      zScale: 0.95,
      defaultProbe: { x: 1.55, y: 1.2 },
      fn: (x, y) => 0.32 * (x * x + y * y) - 0.4,
      note: 'The classic convex bowl used to teach AI Gradient Descent: rolling along −∇f always finds the global minimum.',
    },
    {
      id: 'waves',
      name: 'Thermal Field',
      tag: 'Heat Map',
      formulaText: '0.95 sin(1.35x) cos(1.35y) + 0.15(x - y)',
      expr: '0.95*sin(1.35*x)*cos(1.35*y)+0.15*(x-y)',
      range: 2.5,
      zScale: 0.95,
      defaultProbe: { x: 0.45, y: 0.3 },
      fn: (x, y) => 0.95 * Math.sin(1.35 * x) * Math.cos(1.35 * y) + 0.15 * (x - y),
      note: 'Models sinusoidal heat distribution with repeating hot peaks, cold valleys, and crisp saddle points.',
    },
    {
      id: 'isobars',
      name: 'Weather Isobars',
      tag: 'Pressure Map',
      formulaText: '1.65e^(-(x+1)²-y²) - 1.55e^(-(x-1)²-(y-0.3)²)',
      expr: '1.65*exp(-((x+1)^2+y^2))-1.55*exp(-((x-1)^2+(y-0.3)^2))',
      range: 2.5,
      zScale: 1.0,
      defaultProbe: { x: 0.0, y: 0.0 },
      fn: (x, y) =>
        1.65 * Math.exp(-((x + 1.0) * (x + 1.0) + y * y)) -
        1.55 * Math.exp(-((x - 1.0) * (x - 1.0) + (y - 0.3) * (y - 0.3))),
      note: 'High-pressure ridge & low-pressure storm center. Closely packed isobars = steeper gradient = stronger winds!',
    },
    {
      id: 'rosenbrock',
      name: 'Banana Valley',
      tag: 'AI Challenge',
      formulaText: '0.08(1-x)² + 0.25(y - 0.5x²)² - 0.3',
      expr: '0.08*(1-x)^2 + 0.25*(y-0.5*x^2)^2 - 0.3',
      range: 2.5,
      zScale: 0.85,
      defaultProbe: { x: -1.4, y: 1.3 },
      fn: (x, y) => {
        const val = 0.08 * (1 - x) * (1 - x) + 0.25 * (y - 0.5 * x * x) * (y - 0.5 * x * x) - 0.3;
        return Math.min(val, 2.8);
      },
      note: 'A curved optimization canyon: steep walls with a flat winding floor. Watch gradient descent zig-zag!',
    },
    {
      id: 'euler-cone',
      name: 'Cone (Euler)',
      tag: 'Homogeneous n=1',
      formulaText: '√(x² + y²)',
      expr: 'sqrt(x^2 + y^2)',
      range: 2.5,
      zScale: 0.95,
      defaultProbe: { x: 1.0, y: 0.75 },
      fn: (x, y) => Math.sqrt(x * x + y * y + 0.002),
      note: "Euler's Theorem demo (degree n = 1): x·∂f/∂x + y·∂f/∂y = 1·f(x, y) at every point on the cone!",
    },
  ];

  // ---- Safe Evaluation Wrapper ----
  function safeEval(fn, x, y) {
    try {
      const v = fn(x, y);
      if (!Number.isFinite(v)) return 0;
      return Math.max(-25, Math.min(25, v));
    } catch {
      return 0;
    }
  }

  // ---- High-Precision Numerical Derivatives (Central Differences) ----
  function analyzePoint(fn, x, y) {
    const h = 1e-4;
    const h2 = 1e-3;
    const z = safeEval(fn, x, y);

    const fx = (safeEval(fn, x + h, y) - safeEval(fn, x - h, y)) / (2 * h);
    const fy = (safeEval(fn, x, y + h) - safeEval(fn, x, y - h)) / (2 * h);
    const gradMag = Math.hypot(fx, fy);
    const angleDeg = gradMag > 1e-6 ? ((Math.atan2(fy, fx) * 180) / Math.PI + 360) % 360 : 0;

    // Second-order partial derivatives & Clairaut check
    const fxx = (safeEval(fn, x + h2, y) - 2 * z + safeEval(fn, x - h2, y)) / (h2 * h2);
    const fyy = (safeEval(fn, x, y + h2) - 2 * z + safeEval(fn, x, y - h2)) / (h2 * h2);

    // Compute f_xy = d/dx(df/dy) and f_yx = d/dy(df/dx) using distinct stencils to test Clairaut's Theorem
    const hy = 1e-3;
    const hx = 1.1e-3;
    const dfdy = (px, py) => (safeEval(fn, px, py + hy) - safeEval(fn, px, py - hy)) / (2 * hy);
    const dfdx = (px, py) => (safeEval(fn, px + hx, py) - safeEval(fn, px - hx, py)) / (2 * hx);
    const fxy = (dfdy(x + hx, y) - dfdy(x - hx, y)) / (2 * hx);
    const fyx = (dfdx(x, y + hy) - dfdx(x, y - hy)) / (2 * hy);

    // Hessian discriminant D = f_xx * f_yy - (f_xy)^2
    const D = fxx * fyy - fxy * fxy;

    let classification = 'Sloped Surface';
    let classType = 'slope';
    if (gradMag < 0.14) {
      if (D > 0.02 && fxx < 0) {
        classification = 'Local Maximum';
        classType = 'max';
      } else if (D > 0.02 && fxx > 0) {
        classification = 'Local Minimum';
        classType = 'min';
      } else if (D < -0.02) {
        classification = 'Saddle Point';
        classType = 'saddle';
      } else {
        classification = 'Flat / Critical';
        classType = 'flat';
      }
    } else if (gradMag < 0.42) {
      if (D > 0.08 && fxx < 0) {
        classification = 'Near Local Max';
        classType = 'max';
      } else if (D > 0.08 && fxx > 0) {
        classification = 'Near Local Min';
        classType = 'min';
      } else if (D < -0.08) {
        classification = 'Near Saddle';
        classType = 'saddle';
      }
    }

    return {
      x,
      y,
      z,
      fx,
      fy,
      gradMag,
      angleDeg,
      fxx,
      fyy,
      fxy,
      fyx,
      clairautDiff: Math.abs(fxy - fyx),
      hessianD: D,
      classification,
      classType,
    };
  }

  // ---- Automatic Critical Point Finder (multi-start Newton-Raphson on ∇f = 0) ----
  function findCriticalPoints(fn, range) {
    const found = [];
    const seeds = 9;
    const lim = range * 0.92;
    const h = 1e-3;

    for (let i = 0; i < seeds; i++) {
      for (let j = 0; j < seeds; j++) {
        let x = -lim + (2 * lim * i) / (seeds - 1);
        let y = -lim + (2 * lim * j) / (seeds - 1);

        for (let iter = 0; iter < 14; iter++) {
          const z = safeEval(fn, x, y);
          const fx = (safeEval(fn, x + h, y) - safeEval(fn, x - h, y)) / (2 * h);
          const fy = (safeEval(fn, x, y + h) - safeEval(fn, x, y - h)) / (2 * h);
          const g = Math.hypot(fx, fy);
          if (g < 1e-4) break;

          const fxx = (safeEval(fn, x + h, y) - 2 * z + safeEval(fn, x - h, y)) / (h * h);
          const fyy = (safeEval(fn, x, y + h) - 2 * z + safeEval(fn, x, y - h)) / (h * h);
          const fxy =
            (safeEval(fn, x + h, y + h) -
              safeEval(fn, x + h, y - h) -
              safeEval(fn, x - h, y + h) +
              safeEval(fn, x - h, y - h)) /
            (4 * h * h);

          const det = fxx * fyy - fxy * fxy;
          if (Math.abs(det) < 1e-6) break;

          let dx = -(fyy * fx - fxy * fy) / det;
          let dy = -(-fxy * fx + fxx * fy) / det;
          const step = Math.hypot(dx, dy);
          if (step > 0.45) {
            dx *= 0.45 / step;
            dy *= 0.45 / step;
          }
          x += dx;
          y += dy;
          if (Math.abs(x) > range * 0.96 || Math.abs(y) > range * 0.96) {
            x = NaN;
            break;
          }
        }

        if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
        const info = analyzePoint(fn, x, y);
        if (info.gradMag > 0.04) continue;
        if (info.classType !== 'max' && info.classType !== 'min' && info.classType !== 'saddle') continue;

        // Deduplicate close points
        let dup = false;
        for (const p of found) {
          if (Math.hypot(p.x - x, p.y - y) < 0.22) {
            dup = true;
            break;
          }
        }
        if (!dup) {
          found.push({
            x,
            y,
            z: info.z,
            type: info.classType,
            label: info.classType === 'max' ? 'MAX' : info.classType === 'min' ? 'MIN' : 'SADDLE',
            D: info.hessianD,
          });
        }
      }
    }
    // Cap to clearest 8 points
    found.sort((a, b) => Math.abs(b.z) - Math.abs(a.z));
    return found.slice(0, 8);
  }

  // ---- Marching Squares Contour Extractor ----
  function computeContours(grid, n, range, zMin, zMax, numLevels) {
    const levels = [];
    const span = zMax - zMin;
    if (span < 1e-5) return levels;

    for (let li = 1; li <= numLevels; li++) {
      const level = zMin + (span * li) / (numLevels + 1);
      const tNorm = li / (numLevels + 1);
      const segments = [];

      for (let i = 0; i < n - 1; i++) {
        const y0 = -range + (2 * range * i) / (n - 1);
        const y1 = -range + (2 * range * (i + 1)) / (n - 1);
        for (let j = 0; j < n - 1; j++) {
          const x0 = -range + (2 * range * j) / (n - 1);
          const x1 = -range + (2 * range * (j + 1)) / (n - 1);

          const v00 = grid[i * n + j];
          const v10 = grid[i * n + j + 1];
          const v11 = grid[(i + 1) * n + j + 1];
          const v01 = grid[(i + 1) * n + j];

          let idx = 0;
          if (v00 >= level) idx |= 8;
          if (v10 >= level) idx |= 4;
          if (v11 >= level) idx |= 2;
          if (v01 >= level) idx |= 1;
          if (idx === 0 || idx === 15) continue;

          const lerp = (a, b, va, vb) => {
            const d = vb - va;
            if (Math.abs(d) < 1e-9) return 0.5 * (a + b);
            return a + ((level - va) / d) * (b - a);
          };

          const top = [lerp(x0, x1, v00, v10), y0];
          const right = [x1, lerp(y0, y1, v10, v11)];
          const bottom = [lerp(x0, x1, v01, v11), y1];
          const left = [x0, lerp(y0, y1, v00, v01)];

          const push = (a, b) => segments.push([a[0], a[1], b[0], b[1]]);
          switch (idx) {
            case 1:
            case 14:
              push(left, bottom);
              break;
            case 2:
            case 13:
              push(bottom, right);
              break;
            case 3:
            case 12:
              push(left, right);
              break;
            case 4:
            case 11:
              push(top, right);
              break;
            case 5: {
              const center = 0.25 * (v00 + v10 + v11 + v01);
              if (center >= level) {
                push(left, top);
                push(bottom, right);
              } else {
                push(left, bottom);
                push(top, right);
              }
              break;
            }
            case 6:
            case 9:
              push(top, bottom);
              break;
            case 7:
            case 8:
              push(left, top);
              break;
            case 10: {
              const center = 0.25 * (v00 + v10 + v11 + v01);
              if (center >= level) {
                push(left, bottom);
                push(top, right);
              } else {
                push(left, top);
                push(bottom, right);
              }
              break;
            }
          }
        }
      }
      if (segments.length) levels.push({ level, t: tNorm, segments });
    }
    return levels;
  }

  // ---- Chart-1 Inspired Colormap (Deep Teal -> Seafoam -> Sand -> Coral -> Peach) ----
  const COLOR_STOPS = [
    [0.00, [26, 72, 110]],
    [0.22, [38, 128, 146]],
    [0.44, [82, 178, 168]],
    [0.62, [215, 194, 120]],
    [0.80, [242, 134, 86]],
    [1.00, [255, 102, 76]],
  ];

  function colormap(t, shade = 1) {
    const c = Math.max(0, Math.min(1, t));
    let lo = COLOR_STOPS[0];
    let hi = COLOR_STOPS[COLOR_STOPS.length - 1];
    for (let i = 0; i < COLOR_STOPS.length - 1; i++) {
      if (c >= COLOR_STOPS[i][0] && c <= COLOR_STOPS[i + 1][0]) {
        lo = COLOR_STOPS[i];
        hi = COLOR_STOPS[i + 1];
        break;
      }
    }
    const f = hi[0] === lo[0] ? 0 : (c - lo[0]) / (hi[0] - lo[0]);
    const r = Math.min(255, Math.max(0, Math.round((lo[1][0] + (hi[1][0] - lo[1][0]) * f) * shade)));
    const g = Math.min(255, Math.max(0, Math.round((lo[1][1] + (hi[1][1] - lo[1][1]) * f) * shade)));
    const b = Math.min(255, Math.max(0, Math.round((lo[1][2] + (hi[1][2] - lo[1][2]) * f) * shade)));
    return [r, g, b];
  }

  function colormapHex(t) {
    const [r, g, b] = colormap(t, 1);
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  }

  global.PDMath = {
    PRESETS,
    compileExpression,
    safeEval,
    analyzePoint,
    findCriticalPoints,
    computeContours,
    colormap,
    colormapHex,
  };
})(typeof window !== 'undefined' ? window : globalThis);
