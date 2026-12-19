# Coalign website

Public deployment assets for https://coalign.github.io/.

The development repository is maintained separately. This repository contains the static website and applicable asset licenses. GitHub Pages publishes the main branch.

The site is two static pages with no build step: `index.html` (home) and `contact.html` (updates), sharing `site.css` and `art.js`. `art.js` draws every animation on canvas; the two agent colours come from `--a` and `--b` in `site.css`.

Demo links open `contact.html#demo`, which offers an email draft and a plain address for webmail users. Update links open `contact.html`. Because Pages cannot run the local signup database, the published form prepares an email draft to open in a mail app; visitors must send the email to request updates. It does not claim to save an address automatically. Local SQLite storage and CSV exports remain private and are not deployed.

## Browser checks

Start the site with `python3 -m http.server 8132 --bind 127.0.0.1`. With Playwright and its browsers installed, run `node tests/site.cjs chromium`, then repeat with `firefox` and `webkit`. Set `NODE_PATH` to the platform web project's node_modules directory to reuse its Playwright installation. The suite checks the draft without sending an email.
