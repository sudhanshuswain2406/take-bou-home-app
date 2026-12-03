# TakeBouHome

A static reservation web app. No build step, no backend, no dependencies.

```
index.html          page markup
css/styles.css      styles (light + dark theme)
js/store.js         JSON data layer (all reads/writes go through it)
js/app.js           sign-in, calendar, bookings
js/admin.js         admin console (users, reservations, settings, data)
data/*.json         the data: config, users, reservations, blackouts, settings
assets/             images and icons
```

## Run locally
`fetch()` needs http, so don't open index.html directly:

    python3 -m http.server 8000     # then open http://localhost:8000

## Publish on GitHub Pages
1. Push this folder to a repository.
2. Settings → Pages → Deploy from branch → `main` / root.

All paths are relative, so it works under `https://<user>.github.io/<repo>/`.

## How data works
- Each file in `data/` is a JSON array of records with an `id` (`config.json` is an object).
- The app loads those files on start. Changes made in the browser are saved locally and shown to that browser.
- To make changes permanent, open **Admin → Data** and either download the JSON files and commit them, or use **Publish to GitHub** (needs a fine-grained token with Contents read/write on this repo).
- **Use repository copy** discards local changes.
- Edit `data/config.json` to change locations, WhatsApp numbers, taglines and celebration messages.

## First sign-in
User ID `admin` with the PIN you were given. Change the PIN from the app, then update the admin's email and phone in Admin → Users.

## Limits to know about
- GitHub Pages is static, so a visitor's bookings are saved only in their own browser until an admin publishes JSON. To share bookings live between devices you need a small backend; only `js/store.js` would change.
- Sign-in runs in the browser. Anything committed to a public repo (user emails, phones, PIN hashes) is publicly readable and 4–6 digit PINs can be brute-forced offline. Use a private repo or keep real user data out of it.
