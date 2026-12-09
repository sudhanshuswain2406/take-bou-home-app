# TakeBouHome data API (Cloudflare Worker)

Keeps the GitHub token off the website. The app talks to this worker; the worker commits the JSON files to the data repo.

## Deploy (once)
1. Free Cloudflare account, and Node installed.
2. In this folder:

       npx wrangler login
       npx wrangler secret put GITHUB_TOKEN     # paste a fine-grained token: Contents read/write on the data repo only
       npx wrangler deploy

3. Wrangler prints the URL, e.g. `https://takebouhome-api.<you>.workers.dev`.
4. Put that URL in `data/config.json` → `sync.api` and push the app. Remove `sync.token`.

Edit `wrangler.toml` first if the repo, branch, folder or site origin differ.

## Notes
- Anyone who can open the site can call the API, so user data (emails, phones, PIN hashes) is readable by site visitors, as before. The token itself is never exposed.
- `ALLOWED_ORIGIN` only stops other websites from calling it from a browser; it does not stop scripts.
- Workers free tier: 100,000 requests/day. The app polls every 30 s with ETag checks.
