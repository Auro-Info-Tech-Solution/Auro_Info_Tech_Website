const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const os = require("node:os");
const path = require("node:path");
const http = require("node:http");
const { spawn } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");

const root = path.resolve(__dirname, "..", "..");
const browser = process.env.BROWSER_PATH || "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe";

test("Website acceptance checks in a real browser (no messages are sent)", { timeout: 60000 }, async (t) => {
  assert.ok(fs.existsSync(browser), "Set BROWSER_PATH to an installed Edge or Chrome executable.");
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), "auro-enquiry-"));
  const imageFiles = fs.readdirSync(path.join(root, "assets", "images"), { recursive: true })
    .filter((name) => [".svg", ".jpg", ".jpeg", ".png", ".webp"].includes(path.extname(name).toLowerCase()));
  const imageTypes = { ".svg": "image/svg+xml", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp" };
  const server = http.createServer((request, response) => {
    const files = {
      "/": ["index.html", "text/html"],
      "/preview/": ["index.html", "text/html"],
      "/assets/scripts/site.js": ["assets/scripts/site.js", "text/javascript"],
      "/assets/videos/Video%20Project.mp4": ["assets/videos/Video Project.mp4", "video/mp4"],
      "/assets/styles/site.css": ["assets/styles/site.css", "text/css"]
    };
    for (const name of imageFiles) {
      const url = `/assets/images/${name.split(path.sep).join("/")}`;
      files[url] = [path.join("assets", "images", name), imageTypes[path.extname(name).toLowerCase()]];
    }
    const url = request.url.startsWith("/preview/assets/") ? request.url.slice("/preview".length) : request.url;
    const file = files[url];
    if (!file) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, { "Content-Type": file[1].startsWith("image/") ? file[1] : `${file[1]}; charset=utf-8` });
    response.end(fs.readFileSync(path.join(root, file[0])));
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const child = spawn(browser, [
    "--headless=new", "--disable-gpu", "--no-first-run", "--no-default-browser-check",
    "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"
  ], { stdio: "ignore" });
  const exited = new Promise((resolve) => child.once("exit", resolve));
  let socket;
  t.after(async () => {
    socket?.close();
    child.kill();
    await Promise.race([exited, delay(5000)]);
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  });
  const portFile = path.join(profile, "DevToolsActivePort");
  for (let attempt = 0; !fs.existsSync(portFile) && attempt < 100; attempt++) await delay(100);
  assert.ok(fs.existsSync(portFile), "Browser debugging port did not become available.");
  const port = fs.readFileSync(portFile, "utf8").split("\n")[0];
  const targets = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  socket = new WebSocket(targets.find((target) => target.type === "page").webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let nextId = 0;
  const pending = new Map();
  const runtimeErrors = [];
  socket.addEventListener("message", ({ data }) => {
    const message = JSON.parse(data);
    if (message.method === "Runtime.exceptionThrown") runtimeErrors.push(message.params.exceptionDetails);
    if (!message.id) return;
    const handler = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) handler.reject(new Error(message.error.message));
    else handler.resolve(message.result);
  });
  function command(method, params = {}) {
    return new Promise((resolve, reject) => {
      const id = ++nextId;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });
  }
  async function evaluate(expression) {
    const result = await command("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
    assert.ok(!result.exceptionDetails, JSON.stringify(result.exceptionDetails));
    return result.result.value;
  }
  await command("Network.enable");
  await command("Runtime.enable");
  await command("Network.setBlockedURLs", { urls: ["*fonts.googleapis.com*", "*fonts.gstatic.com*"] });
  await command("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/` });
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await evaluate(`Boolean(document.querySelector('.form-submit') && !document.querySelector('.form-submit').disabled)`)) break;
    await delay(50);
  }
  assert.equal(await evaluate(`document.querySelector('.form-submit').disabled`), false);
  await t.test("Contact links open Gmail compose, never the default mail app", async () => {
    const links = await evaluate(`Array.from(document.querySelectorAll('a.contact-email, noscript a'), a=>({href:a.href,target:a.target,rel:a.rel}))`);
    assert.ok(links.length > 0);
    for (const link of links) {
      const url = new URL(link.href);
      assert.equal(url.hostname, "mail.google.com");
      assert.equal(url.searchParams.get("to"), "bestresearchsolutions62@gmail.com");
      assert.equal(link.target, "_blank");
      assert.match(link.rel, /noopener/);
    }
    assert.equal(await evaluate(`document.querySelectorAll('a[href^="mailto:"]').length`), 0);
  });
  await t.test("Service filters update visible cards and accessible selected state", async () => {
    const filter = async (value) => evaluate(`document.querySelector('[data-service-filter="${value}"]').click()`);
    const visibleServices = () => evaluate(`Array.from(document.querySelectorAll('.service-card:not([hidden]) h3'), heading => heading.textContent)`);
    assert.equal(await evaluate(`document.querySelectorAll('.service-card:not([hidden])').length`), 6);
    await filter("web");
    assert.deepEqual(await visibleServices(), ["Website Development", "E-commerce Development"]);
    assert.equal(await evaluate(`document.querySelector('[data-service-filter="web"]').getAttribute('aria-pressed')`), "true");
    assert.match(await evaluate(`document.querySelector('#service-filter-status').textContent`), /Showing 2 services/);
    await filter("development");
    assert.deepEqual(await visibleServices(), ["PHP Backend Development"]);
    await filter("visibility");
    assert.deepEqual(await visibleServices(), ["Search Engine Optimization"]);
    await filter("support");
    assert.deepEqual(await visibleServices(), ["Website Maintenance", "Domain & Hosting"]);
    await filter("all");
    assert.equal(await evaluate(`document.querySelectorAll('.service-card:not([hidden])').length`), 6);
    assert.equal(await evaluate(`document.querySelector('[data-service-filter="all"]').getAttribute('aria-pressed')`), "true");
  });
  await t.test("Renamed page resources and CSS watermark resolve from the project root", async () => {
    const resources = await evaluate(`Array.from(document.querySelectorAll('img[src], script[src], link[href]'), element => element.getAttribute('src') || element.getAttribute('href')).filter(url => url.startsWith('assets/'))`);
    resources.push("assets/images/brand/auro-blue-orange.png");
    for (const resource of new Set(resources)) {
      const response = await fetch(`http://127.0.0.1:${server.address().port}/${resource}`);
      assert.equal(response.status, 200, resource);
    }
    assert.ok((await evaluate(`getComputedStyle(document.querySelector('.hero'), '::after').backgroundImage`)).includes("images/brand/auro-blue-orange.png"));
  });
  await t.test("Supplied wordmark stays uncropped and the emblem favicon decodes", async () => {
    const logos = await evaluate(`Promise.all(Array.from(document.querySelectorAll('.brand-logo, .intro-logo-wrap img'), async image => {
      await image.decode();
      const style = getComputedStyle(image);
      return { source: image.getAttribute('src'), width: image.naturalWidth, height: image.naturalHeight, fit: style.objectFit, radius: style.borderRadius };
    }))`);
    assert.equal(logos.length, 3);
    for (const logo of logos) {
      assert.equal(logo.source, "assets/images/brand/auro-blue-orange.png");
      assert.equal(logo.width, 1380);
      assert.equal(logo.height, 510);
      assert.notEqual(logo.fit, "cover");
      assert.notEqual(logo.radius, "50%");
    }
    const icon = await evaluate(`(async () => {
      const image = new Image();
      image.src = document.querySelector('link[rel="icon"]').href;
      await image.decode();
      return { width: image.naturalWidth, height: image.naturalHeight };
    })()`);
    assert.deepEqual(icon, { width: 128, height: 128 });
  });
  await t.test("Transparent brand assets blend into both themes without rectangular backdrops", async () => {
    for (const theme of ["light", "dark"]) {
      const result = await evaluate(`(async () => {
        if (document.documentElement.dataset.theme !== ${JSON.stringify(theme)}) document.querySelector('#theme-toggle').click();
        const logo = document.querySelector('.brand-logo');
        await logo.decode();
        const canvas = document.createElement('canvas');
        canvas.width = logo.naturalWidth;
        canvas.height = logo.naturalHeight;
        const context = canvas.getContext('2d');
        context.drawImage(logo, 0, 0);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        const corners = [0, canvas.width - 1, (canvas.height - 1) * canvas.width, canvas.width * canvas.height - 1];
        const style = getComputedStyle(logo);
        return {
          cornerAlphas: corners.map(pixel => pixels[pixel * 4 + 3]),
          visiblePixels: pixels.some((value, index) => index % 4 === 3 && value === 255),
          background: style.backgroundColor,
          border: style.borderTopWidth
        };
      })()`);
      assert.deepEqual(result.cornerAlphas, [0, 0, 0, 0]);
      assert.equal(result.visiblePixels, true);
      assert.equal(result.background, "rgba(0, 0, 0, 0)");
      assert.equal(result.border, "0px");
    }
    await evaluate(`document.querySelector('#theme-toggle').click()`);
  });
  const field = (name) => `document.querySelector('#contact-form [name="${name}"]')`;
  async function fill(name, value) {
    await evaluate(`${field(name)}.value = ${JSON.stringify(value)}; ${field(name)}.dispatchEvent(new Event('input', {bubbles:true}));`);
  }
  const submit = () => evaluate(`document.querySelector('#contact-form').requestSubmit()`);
  const status = () => evaluate(`document.querySelector('#form-status').textContent`);
  async function resize(width, height = 900) {
    await command("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile: false });
    await delay(50);
  }
  async function ready(expectedPath) {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await evaluate(`Boolean(${expectedPath ? `location.pathname === ${JSON.stringify(expectedPath)} &&` : ""} !window.qaReloadPending && document.readyState === 'complete' && document.querySelector('.form-submit') && !document.querySelector('.form-submit').disabled)`)) return;
      await delay(50);
    }
    assert.fail("Website did not initialize.");
  }
  await t.test("Navigation indicates the visible section and clears at the top", async () => {
    await resize(1440);
    await command("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    for (const id of ["about", "services", "process", "faq", "contact"]) {
      await evaluate(`window.scrollTo(0, document.querySelector('#${id}').offsetTop - 90)`);
      await delay(80);
      assert.equal(await evaluate(`document.querySelector('#nav-links [aria-current="location"]')?.getAttribute('href')`), `#${id}`);
      assert.equal(await evaluate(`document.querySelectorAll('#nav-links [aria-current="location"]').length`), 1);
    }
    await evaluate(`window.scrollTo(0, 0)`);
    await delay(80);
    assert.equal(await evaluate(`document.querySelector('#nav-links [aria-current="location"]')`), null);
  });
  await t.test("Mobile menu, Escape, resize, and theme switching preserve accessible focus", async () => {
    await resize(375, 500);
    await evaluate(`document.querySelector('.menu-toggle').click()`);
    assert.equal(await evaluate(`document.body.classList.contains('menu-open')`), true);
    await evaluate(`document.querySelector('#theme-toggle').focus(); document.querySelector('#theme-toggle').click()`);
    assert.equal(await evaluate(`document.activeElement.id === 'theme-toggle' && getComputedStyle(document.querySelector('#nav-links')).display === 'none'`), false, "Focus must not remain in a hidden menu");
    await evaluate(`document.querySelector('.menu-toggle').click()`);
    await command("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape" });
    assert.equal(await evaluate(`document.activeElement.className`), "menu-toggle");
    assert.equal(await evaluate(`document.querySelector('.menu-toggle').getAttribute('aria-expanded')`), "false");
    await evaluate(`document.querySelector('.menu-toggle').click()`);
    await resize(1440);
    assert.equal(await evaluate(`document.body.classList.contains('menu-open')`), false);
  });
  await t.test("Primary navigation hover text retains readable contrast", async () => {
    await resize(1440);
    await command("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    const point = await evaluate(`(() => { const r = document.querySelector('.nav-contact').getBoundingClientRect(); return {x:r.x+r.width/2,y:r.y+r.height/2}; })()`);
    await command("Input.dispatchMouseEvent", { type: "mouseMoved", ...point });
    await delay(300);
    const ratio = await evaluate(`(() => {
      const s=getComputedStyle(document.querySelector('.nav-contact'));
      const luminance=color=>color.match(/[\\d.]+/g).slice(0,3).map(Number).map(v=>{v/=255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;}).reduce((a,v,i)=>a+v*[.2126,.7152,.0722][i],0);
      const a=luminance(s.color), b=luminance(s.backgroundColor);
      return (Math.max(a,b)+.05)/(Math.min(a,b)+.05);
    })()`);
    assert.ok(ratio >= 4.5, `Hover contrast was ${ratio.toFixed(2)}:1`);
    await command("Input.dispatchMouseEvent", { type: "mouseMoved", x: 0, y: 0 });
  });

  await t.test("Service cards align and contact fields show theme-appropriate focus outlines", async () => {
    await resize(1440);
    const layout = await evaluate(`(() => {
      const cards=Array.from(document.querySelectorAll('.service-card')).slice(0,3);
      const bottoms=cards.map(card=>card.querySelector('a').getBoundingClientRect().bottom);
      return {
        heights:cards.map(card=>card.getBoundingClientRect().height),
        linkBottoms:bottoms,
        cardDisplay:getComputedStyle(cards[0]).display,
        heroNote:document.querySelector('.hero-note').textContent
      };
    })()`);
    assert.ok(Math.max(...layout.heights)-Math.min(...layout.heights) < 1);
    assert.ok(Math.max(...layout.linkBottoms)-Math.min(...layout.linkBottoms) < 1);
    assert.equal(layout.cardDisplay, "flex");
    assert.match(layout.heroNote, /Websites built around your business/);
    for (const theme of ["light", "dark"]) {
      const focusStyle = await evaluate(`(() => {
        if (document.documentElement.dataset.theme !== ${JSON.stringify(theme)}) document.querySelector('#theme-toggle').click();
        const field=document.querySelector('#contact-name');
        field.focus();
        const style=getComputedStyle(field);
        return {outlineStyle:style.outlineStyle,outlineWidth:style.outlineWidth,outlineColor:style.outlineColor};
      })()`);
      assert.deepEqual(focusStyle, {
        outlineStyle: "solid", outlineWidth: "3px",
        outlineColor: theme === "dark" ? "rgb(255, 148, 31)" : "rgb(7, 91, 181)"
      });
    }
  });

  await t.test("Scroll reveals rise in a stagger and respect reduced motion", async () => {
    await command("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
    await evaluate(`window.qaReloadPending=true`);
    await command("Page.reload");
    await ready();
    await evaluate(`(() => {
      window.qaReveals=[];
      const animate=Element.prototype.animate;
      window.qaOriginalAnimate=animate;
      Element.prototype.animate=function(keyframes, options) {
        window.qaReveals.push({className:this.className, keyframes, delay:options.delay});
        return animate.call(this,keyframes,options);
      };
      document.querySelector('.services-section').scrollIntoView();
    })()`);
    for (let attempt = 0; attempt < 20; attempt++) {
      if (await evaluate(`window.qaReveals.filter(item=>item.className==='service-card').length`) >= 3) break;
      await delay(25);
    }
    const reveals = await evaluate(`window.qaReveals.filter(item=>item.className==='service-card')`);
    assert.equal(reveals.length, 3);
    assert.deepEqual(reveals.map(item => item.delay), [0, 90, 180]);
    assert.ok(reveals.every(item => item.keyframes[0].transform === "translateY(18px)" && item.keyframes[1].transform === "translateY(0)"));
    assert.match(await evaluate(`getComputedStyle(document.querySelector('.service-card')).transitionProperty`), /border-color/);
    await evaluate(`Element.prototype.animate=window.qaOriginalAnimate; window.qaReveals=[]`);

    await command("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
    await evaluate(`window.qaReloadPending=true`);
    await command("Page.reload");
    await ready();
    await evaluate(`document.querySelector('.services-section').scrollIntoView()`);
    await delay(100);
    assert.equal(await evaluate(`Array.from(document.querySelectorAll('.service-card')).some(card=>card.getAnimations().length)`), false);
  });

  await t.test("Project message counter updates, warns near the limit, and resets", async () => {
    assert.equal(await evaluate(`document.querySelector('#message-count').textContent`), "0 / 1800");
    await fill("message", "a".repeat(1620));
    assert.equal(await evaluate(`document.querySelector('#message-count').textContent`), "1620 / 1800");
    assert.equal(await evaluate(`document.querySelector('#message-count').classList.contains('is-near-limit')`), true);
    await evaluate(`document.querySelector('#contact-form').reset()`);
    await delay(0);
    assert.equal(await evaluate(`document.querySelector('#message-count').textContent`), "0 / 1800");
    assert.equal(await evaluate(`document.querySelector('#message-count').classList.contains('is-near-limit')`), false);
  });

  await t.test("Empty, whitespace-only, invalid email, and overlength values are rejected", async () => {
    await evaluate(`(() => {
      window.qaMailtoLinks = [];
      const click = HTMLAnchorElement.prototype.click;
      HTMLAnchorElement.prototype.click = function() {
        if (this.hostname === 'mail.google.com') window.qaMailtoLinks.push(this.href);
        else click.call(this);
      };
    })()`);
    await submit();
    assert.match(await status(), /correct the highlighted/);
    assert.equal(await evaluate(`window.qaMailtoLinks.length`), 0);
    await fill("name", "   ");
    await fill("email", "not-an-email");
    await fill("service", "Website Development");
    await fill("message", "  ");
    await submit();
    assert.equal(await evaluate(`${field("name")}.validity.valid`), false);
    assert.equal(await evaluate(`${field("email")}.validity.valid`), false);
    assert.equal(await evaluate(`${field("message")}.validity.valid`), false);
    await fill("name", "Jane");
    await fill("email", "jane@example.com");
    await fill("message", "a".repeat(1801));
    await submit();
    assert.equal(await evaluate(`${field("message")}.validity.valid`), false);
    assert.equal(await evaluate(`window.qaMailtoLinks.length`), 0);
  });
  await t.test("Changing a previously invalid service clears its validation error", async () => {
    await fill("service", "");
    await submit();
    assert.equal(await evaluate(`${field("service")}.getAttribute('aria-invalid')`), "true");
    await evaluate(`${field("service")}.value = 'Website Development'; ${field("service")}.dispatchEvent(new Event('change', {bubbles:true}))`);
    assert.equal(await evaluate(`${field("service")}.validity.valid`), true);
    assert.equal(await evaluate(`${field("service")}.hasAttribute('aria-invalid')`), false);
  });
  await t.test("Valid enquiry opens a prefilled email without a review step", async () => {
    await fill("name", "  Jane & Co  ");
    await fill("email", "jane@example.com");
    await fill("phone", "   ");
    assert.equal(await evaluate(`document.querySelector('#contact-budget')`), null);
    await fill("timeline", "Within 1–3 months");
    await fill("message", "  Build a site: A&B + 50%? #launch\nUnicode: \u00e9 \u2713  ");
    await submit();
    assert.equal(await evaluate(`document.querySelector('#enquiry-preview')`), null);
    assert.equal(await evaluate(`window.qaMailtoLinks.length`), 1);
    const href = await evaluate(`window.qaMailtoLinks[0]`);
    const url = new URL(href);
    assert.equal(url.protocol, "https:");
    assert.equal(url.hostname, "mail.google.com");
    assert.equal(url.searchParams.get("view"), "cm");
    assert.equal(url.searchParams.get("to"), "bestresearchsolutions62@gmail.com");
    assert.equal(url.searchParams.get("su"), "Project enquiry: Website Development");
    assert.match(url.searchParams.get("body"), /Name: Jane & Co\r\n/);
    assert.doesNotMatch(url.searchParams.get("body"), /Phone:/);
    assert.doesNotMatch(url.searchParams.get("body"), /Budget:/);
    assert.match(url.searchParams.get("body"), /Preferred timeline: Within 1–3 months/);
    assert.ok(url.searchParams.get("body").startsWith("Dear AURO INFO TECH Team,\r\n"));
    assert.match(url.searchParams.get("body"), /PROJECT REQUIREMENTS\r\n/);
    assert.doesNotMatch(url.searchParams.get("body"), /NEXT STEPS|---/);
    assert.match(url.searchParams.get("body"), /estimated cost, and expected timeline/);
    assert.ok(url.searchParams.get("body").endsWith("Kind regards,\r\nJane & Co"));
    assert.ok(url.searchParams.get("body").includes("A&B + 50%? #launch\nUnicode: \u00e9 \u2713"));
    assert.match(await status(), /not been sent/);
  });
  await t.test("Provided optional contact details are included", async () => {
    await fill("phone", "  +1 555 0100  ");
    await submit();
    assert.match(new URL(await evaluate(`window.qaMailtoLinks.at(-1)`)).searchParams.get("body"), /Phone: \+1 555 0100\r\n/);
  });
  await t.test("Edits and service shortcuts are reflected in subsequent emails", async () => {
    await fill("message", "Updated project");
    assert.equal(await status(), "");
    await submit();
    assert.ok(new URL(await evaluate(`window.qaMailtoLinks.at(-1)`)).searchParams.get("body").includes("Updated project"));
    await evaluate(`document.querySelector('[data-service="Website Maintenance"]').click()`);
    assert.equal(await evaluate(`${field("service")}.value`), "Website Maintenance");
    assert.equal(await status(), "");
    await submit();
    assert.equal(new URL(await evaluate(`window.qaMailtoLinks.at(-1)`)).searchParams.get("su"), "Project enquiry: Website Maintenance");
    await evaluate(`document.querySelector('#contact-form').reset()`);
    assert.equal(await status(), "");
  });
  await t.test("Every service shortcut selects its matching enquiry option", async () => {
    const services = await evaluate(`Array.from(document.querySelectorAll('[data-service]'), link => link.dataset.service)`);
    assert.equal(services.length, 6);
    for (const service of services) {
      await evaluate(`Array.from(document.querySelectorAll('[data-service]')).find(link => link.dataset.service === ${JSON.stringify(service)}).click()`);
      assert.equal(await evaluate(`${field("service")}.value`), service);
      assert.equal(await evaluate(`${field("service")}.validity.valid`), true);
    }
  });
  await t.test("Maximum-length Unicode message and HTML-like text remain intact and inert", async () => {
    const prefix = "<img src=x onerror=alert(1)>";
    const message = prefix + "\u00e9".repeat(1800 - prefix.length);
    assert.equal(message.length, 1800);
    await fill("name", "Jane");
    await fill("email", "jane@example.com");
    await fill("message", message);
    await submit();
    const href = await evaluate(`window.qaMailtoLinks.at(-1)`);
    assert.doesNotMatch(new URL(href).searchParams.get("body"), /Preferred timeline:|Phone:|Not provided|Flexible \/ to be discussed/);
    assert.ok(new URL(href).searchParams.get("body").includes(`PROJECT REQUIREMENTS\r\n${message}\r\n`));
    assert.equal(await evaluate(`document.querySelector('#contact-form img')`), null);
  });
  await t.test("Distinct light and dark palettes keep decorative shapes behind responsive content", async () => {
    for (const width of [320, 375, 820, 1000, 1440]) {
      await command("Emulation.setDeviceMetricsOverride", { width, height: 900, deviceScaleFactor: 1, mobile: false });
      for (const theme of ["light", "dark"]) {
        await evaluate(`(() => {
          if (window.innerWidth <= 820 && !document.querySelector('#nav-links').classList.contains('is-open')) document.querySelector('.menu-toggle').click();
          if (document.documentElement.dataset.theme !== ${JSON.stringify(theme)}) document.querySelector('#theme-toggle').click();
        })()`);
        const expectedBackground = theme === "dark" ? "rgb(7, 11, 20)" : "rgb(245, 248, 255)";
        for (let attempt = 0; attempt < 20; attempt++) {
          if (await evaluate(`getComputedStyle(document.body).backgroundColor`) === expectedBackground) break;
          await delay(50);
        }
        const colors = await evaluate(`(() => {
          const style = getComputedStyle(document.body);
          const decoration = getComputedStyle(document.body, '::before');
          return {
            background: style.backgroundColor,
            text: style.color,
            scheme: getComputedStyle(document.documentElement).colorScheme,
            sectionText: Array.from(document.querySelectorAll('.hero,.process-section,.contact-section'), el=>getComputedStyle(el).color),
            surface: getComputedStyle(document.querySelector('.contact-form')).backgroundColor,
            metadata: document.querySelector('meta[name="theme-color"]').content,
            decorationPointerEvents: decoration.pointerEvents,
            decorationFilter: decoration.filter,
            overflow: document.documentElement.scrollWidth > window.innerWidth
          };
        })()`);
        assert.equal(colors.background, expectedBackground, `Theme ${theme} at ${width}px`);
        const expectedText = theme === "dark" ? "rgb(237, 244, 255)" : "rgb(20, 36, 59)";
        assert.equal(colors.text, expectedText);
        assert.equal(colors.scheme, theme);
        assert.deepEqual(colors.sectionText, [expectedText, expectedText, expectedText]);
        assert.equal(colors.surface, theme === "dark" ? "rgb(21, 31, 45)" : "rgb(255, 255, 255)");
        assert.equal(colors.metadata, theme === "dark" ? "#070b14" : "#f5f8ff");
        assert.equal(colors.decorationPointerEvents, "none");
        assert.equal(colors.decorationFilter, "blur(55px)");
        assert.equal(colors.overflow, false);
      }
    }
  });
  await t.test("Theme persists after reload and relative resources work below a deployment subpath", async () => {
    await evaluate(`localStorage.setItem('auro-theme','dark')`);
    await command("Page.navigate", { url: `http://127.0.0.1:${server.address().port}/preview/` });
    await ready("/preview/");
    assert.equal(await evaluate(`document.documentElement.dataset.theme`), "dark");
    const assets = await evaluate(`Array.from(document.querySelectorAll('img[src],script[src],link[rel="stylesheet"],link[rel="icon"]'), el=>el.src||el.href)`);
    for (const asset of assets.filter(asset => asset.startsWith(`http://127.0.0.1:${server.address().port}/`))) {
      assert.equal((await fetch(asset)).status, 200, asset);
    }
  });
  await t.test("Service images decode and the hero video stays inside its preview", async () => {
    for (const width of [320, 375, 820, 1440]) {
      await resize(width);
      const layout = await evaluate(`(() => {
        const video=document.querySelector('.preview-video').getBoundingClientRect();
        const box=document.querySelector('.preview-window').getBoundingClientRect();
        return {overlap:video.left<box.left-1 || video.right>box.right+1 || video.bottom>box.bottom+1, clipped:Array.from(document.querySelectorAll('.service-card,.contact-form,.hero-copy')).filter(el=>el.scrollWidth>el.clientWidth+1).map(el=>el.className)};
      })()`);
      assert.equal(layout.overlap, false, `Video overflows at ${width}px`);
      assert.deepEqual(layout.clipped, [], `Clipped content at ${width}px`);
    }
    const broken = await evaluate(`(async () => {
      const failures=[];
      for (const img of document.images) {
        img.loading='eager';
        try { await img.decode(); if (!img.naturalWidth) failures.push(img.src); }
        catch { failures.push(img.src); }
      }
      return failures;
    })()`);
    assert.deepEqual(broken, []);
  });
  await t.test("Hero MP4 decodes, loops, and respects reduced motion", async () => {
    const video = await evaluate(`(async () => {
      const video = document.querySelector('.preview-video');
      if (video.readyState < 2) await new Promise((resolve, reject) => {
        video.addEventListener('loadeddata', resolve, {once:true});
        video.addEventListener('error', () => reject(new Error('Video failed to decode')), {once:true});
      });
      return {loop:video.loop, muted:video.muted, controls:video.controls, inline:video.playsInline, paused:video.paused, width:video.videoWidth, duration:video.duration};
    })()`);
    assert.equal(video.loop, true);
    assert.equal(video.muted, true);
    assert.equal(video.controls, true);
    assert.equal(video.inline, true);
    assert.equal(video.paused, true);
    assert.ok(video.width > 0);
    assert.ok(video.duration > 0);
    await evaluate(`document.querySelector('.preview-video').play()`);
    const start = await evaluate(`document.querySelector('.preview-video').currentTime`);
    await delay(250);
    assert.ok(await evaluate(`document.querySelector('.preview-video').currentTime`) > start);
    await evaluate(`document.querySelector('.preview-video').currentTime = document.querySelector('.preview-video').duration - .1`);
    await delay(450);
    assert.ok(await evaluate(`document.querySelector('.preview-video').currentTime < 2`));
    await evaluate(`document.querySelector('.preview-video').pause()`);
  });
  await t.test("FAQ keyboard activation, internal anchors, labels, and reduced motion work", async () => {
    const issues = await evaluate(`(() => {
      const ids=Array.from(document.querySelectorAll('[id]'),el=>el.id);
      return {
        duplicateIds: ids.filter((id,i)=>ids.indexOf(id)!==i),
        missingTargets: Array.from(document.querySelectorAll('a[href^="#"]')).filter(a=>!document.getElementById(a.hash.slice(1))).map(a=>a.hash),
        unlabelled: Array.from(document.querySelectorAll('input,select,textarea')).filter(el=>!el.labels.length).map(el=>el.id),
        introVisible: getComputedStyle(document.querySelector('.site-intro')).display !== 'none'
      };
    })()`);
    assert.deepEqual(issues, { duplicateIds: [], missingTargets: [], unlabelled: [], introVisible: false });
    await evaluate(`document.querySelector('.faq-item summary').focus()`);
    await command("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", text: "\r", windowsVirtualKeyCode: 13 });
    await command("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
    await delay(50);
    assert.equal(await evaluate(`document.querySelector('.faq-item').open`), true);
    assert.deepEqual(runtimeErrors, []);
  });
  await t.test("Unavailable browser storage does not break themes or enquiries", async () => {
    const script = await command("Page.addScriptToEvaluateOnNewDocument", {
      source: `Object.defineProperty(window,'localStorage',{get(){throw new DOMException('Storage blocked','SecurityError');}})`
    });
    await evaluate(`window.qaReloadPending=true`);
    await command("Page.reload");
    await ready();
    const previous = await evaluate(`document.documentElement.dataset.theme`);
    await evaluate(`document.querySelector('#theme-toggle').click()`);
    assert.notEqual(await evaluate(`document.documentElement.dataset.theme`), previous);
    assert.equal(await evaluate(`document.querySelector('.form-submit').disabled`), false);
    await command("Page.removeScriptToEvaluateOnNewDocument", { identifier: script.identifier });
  });
  await t.test("Opening animation finishes and keyboard navigation immediately reveals hero content", async () => {
    await command("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "no-preference" }] });
    await evaluate(`window.qaReloadPending=true`);
    await command("Page.reload");
    await ready();
    await evaluate(`document.querySelector('.skip-link').focus()`);
    assert.equal(await evaluate(`getComputedStyle(document.querySelector('.site-intro')).display`), "none");
    assert.equal(await evaluate(`getComputedStyle(document.querySelector('.hero-copy')).opacity`), "1");
    await evaluate(`window.qaReloadPending=true`);
    await command("Page.reload");
    await ready();
    for (let attempt = 0; attempt < 60; attempt++) {
      if (await evaluate(`getComputedStyle(document.querySelector('.site-intro')).visibility`) === "hidden") break;
      await delay(50);
    }
    assert.equal(await evaluate(`getComputedStyle(document.querySelector('.site-intro')).visibility`), "hidden");
    assert.deepEqual(runtimeErrors, []);
  });
  await t.test("Without JavaScript mobile navigation and direct email remain usable", async () => {
    await resize(375);
    await command("Emulation.setScriptExecutionDisabled", { value: true });
    await command("Page.reload");
    await delay(500);
    assert.equal(await evaluate(`document.querySelector('.form-submit').disabled`), true);
    assert.equal(await evaluate(`Array.from(document.querySelectorAll('[data-service-filter]')).every(button=>getComputedStyle(button).display === 'none')`), true);
    assert.equal(await evaluate(`Array.from(document.querySelectorAll('.service-card')).every(card=>getComputedStyle(card).display !== 'none')`), true);
    assert.match(await evaluate(`document.querySelector('noscript').innerText`), /email.*directly/s);
    assert.notEqual(await evaluate(`getComputedStyle(document.querySelector('#nav-links')).display`), "none");
  });
});
