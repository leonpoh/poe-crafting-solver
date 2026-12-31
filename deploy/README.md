# Putting the site online (AWS)

Everything runs on **one AWS Lightsail server** with Docker:

| Part | What it does |
|---|---|
| `web` (Caddy) | Serves the pages on your domain with HTTPS. The certificate is free and renews itself. |
| `app` | The plan keeper. It solves nothing and, since 2026-12-16, checks nothing: players' browsers solve every craft, it keeps the plan a browser sends, and the next player's browser checks it before showing it (`MAX_JOBS` brings the old server checkers back). It also keeps every craft a player shares with a link, for good, on the `shares` disk volume, and every plan it has proved on the `library` volume: after a price refresh it re-prices a kept plan (and improves it if a move now does better) instead of waiting for a browser to solve it again. |
| `redis` | The shared cache. A checked answer is kept for 12 hours (until the next price refresh, which gives every craft a new key). |

The simple page is the home page (`/`). The old full planner (`index.html`) is hidden since 2026-12-06: `/planner` sends visitors to `/`.

## What it costs (approximate: check the AWS pages before you buy)

| Item | Price |
|---|---|
| Lightsail server, 4 GB memory / 2 CPUs (recommended to start) | about **$24 / month** |
| …or 8 GB / 2 CPUs, if big crafts run out of memory | about $44 / month |
| Domain name (`.com` through Route 53) | about $15 / year (the console shows the exact price) |
| Route 53 DNS for the domain | $0.50 / month |
| Traffic | included in the server's bundle (several TB a month) |

**Start at about $25–30 a month.** Lightsail plans are a fixed monthly price, so there are no surprise
compute bills. Set a billing alert anyway (step 1).

## 1. AWS account (you do this: it needs your card)

1. Go to <https://aws.amazon.com/> → **Create an AWS Account**. Enter your email, card and phone number.
2. Sign in to the console. Turn on **MFA** (two-factor) for the root user: top right → *Security credentials*.
3. **Billing alert:** search *Billing* → *Budgets* → *Create budget* → *Monthly cost budget* →
   amount $50 → your email. You'll get an email if spending passes it.

## 2. Domain (you do this: it costs money)

1. In the console, search **Route 53** → *Registered domains* → **Register domains**.
2. Search for the name you want and buy it (about $15/year for `.com`). Registration can take up to an
   hour. Route 53 creates the DNS *hosted zone* for it automatically.

(Any registrar works. If you buy elsewhere, you'll point its DNS at the server in step 4 instead.)

## 3. The server

1. Search **Lightsail** → **Create instance**.
   - Region: the one nearest your players (e.g. *Frankfurt* or *Virginia*).
   - Platform **Linux/Unix**, blueprint **OS Only → Ubuntu 24.04 LTS**.
   - Plan: **4 GB / 2 vCPUs**.
   - Name it `poe2-craft` and click **Create instance**.
2. *Networking* tab → **Create static IP** → attach it to `poe2-craft`. Note the IP address.
3. Same tab, *IPv4 Firewall*: add rules for **HTTPS (443)** and **HTTP (80)**. SSH (22) is already there.

## 4. Point the domain at the server

Route 53 → *Hosted zones* → your domain → **Create record**:
- Record name: empty (the bare domain), type **A**, value: the static IP, then **Create**.
- Optionally another with name `www`, type **A**, the same IP.
  To serve it, list both names in `.env`: `DOMAIN=yourdomain.com, www.yourdomain.com`. The Caddyfile sends
  every `www.` visit on to the bare domain, so search engines see one address.

## 5. Install and start the site

In Lightsail, click your instance → **Connect using SSH** (a terminal opens in the browser), then:

```bash
# Docker (the official install script)
curl -fsSL https://get.docker.com | sudo sh
sudo usermod -aG docker ubuntu && newgrp docker

# The code
git clone https://github.com/leonpoh/POE-solver.git poe2 && cd poe2/deploy

# Your domain (replace with yours)
echo "DOMAIN=yourdomain.com" > .env

# Build and start (the first build takes a few minutes)
docker compose up -d --build
```

The repository is private, so `git clone` asks you to sign in: use your GitHub username and a
[personal access token](https://github.com/settings/tokens) (read-only *Contents* permission is enough)
as the password.

Open `https://yourdomain.com`. The first load can take a minute while Caddy gets the certificate.

## 6. Price refresh, every 12 hours

Prices come from poe.ninja and are fetched on every build. To rebuild twice a day, at 06:00 and 18:00 UTC:

```bash
chmod +x ~/poe2/deploy/update.sh
( crontab -l 2>/dev/null; echo "0 6,18 * * * ~/poe2/deploy/update.sh >> ~/poe2-update.log 2>&1" ) | crontab -
```

The same script deploys a code change by hand: `~/poe2/deploy/update.sh`. Once step 7 is set up, a
merge to `main` does it for you. Two runs never overlap (a lock in the script), and if the cron run
can't pull from GitHub it still rebuilds the code already there, so the prices stay fresh.

## 7. Deploy on merge (GitHub Actions)

`.github/workflows/deploy.yml` deploys `main` after CI passes on it: it connects over SSH with a key
that may only run `deploy/remote-deploy.sh`, hands it a short-lived read-only GitHub token (so the
server needs no GitHub login of its own), checks the server is on the merged commit, and checks the
site answers. It can also be run by hand: GitHub → **Actions** → **Deploy** → **Run workflow**.

One-time setup:

1. On the server (Lightsail → **Connect using SSH**), with this code already pulled
   (`~/poe2/deploy/update.sh` once by hand), paste:

   ```bash
   ssh-keygen -t ed25519 -N "" -C github-deploy -f ~/gha_deploy
   echo "command=\"sh $HOME/poe2/deploy/remote-deploy.sh\",restrict $(cat ~/gha_deploy.pub)" >> ~/.ssh/authorized_keys
   cat ~/gha_deploy                          # 1) the private key
   cat /etc/ssh/ssh_host_ed25519_key.pub     # 2) the server's host key
   ```

2. GitHub → the repository → **Settings** → **Secrets and variables** → **Actions** → **New repository
   secret**, three times:

   | Name | Value |
   |---|---|
   | `DEPLOY_HOST` | the server's static IP |
   | `DEPLOY_SSH_KEY` | output 1, all of it, `-----BEGIN` to `END … KEY-----` |
   | `DEPLOY_HOST_KEY` | output 2 (the line starting `ssh-ed25519`) |

3. Back on the server, delete the key files: `rm ~/gha_deploy ~/gha_deploy.pub` (the public half
   stays in `authorized_keys`).
4. GitHub → **Actions** → **Deploy** → **Run workflow** to try it. It takes as long as a hand deploy.

The Lightsail firewall must let SSH (22) in from any address, which is its default: GitHub's machines
have no fixed address. To turn auto-deploy off, delete the `github-deploy` line from
`~/.ssh/authorized_keys`.

## 8. Faster pages abroad: Cloudflare's CDN (free)

The server is in Virginia, so a player in Asia waits a quarter of a second for every round trip, and the
first visit downloads about 2.6 MB of code and game data across the ocean. Cloudflare keeps a copy of the
files under `/static/` (their names change on every build, so a copy is never stale) in a city near each
player. Pages, `/api/…` and share links still come from the server every time.

The Caddyfile is already ready for it: it trusts only Cloudflare's addresses to name the player
(`CF-Connecting-IP`), so the solve server's per-player limits keep counting players, not Cloudflare cities.
**Deploy that first**, then:

1. <https://dash.cloudflare.com/sign-up> → make a free account → **Add a domain** → `yourdomain.com` →
   **Free** plan. It reads your current DNS records.
2. Check the list it shows. You need, and add any that are missing:
   - `A` `@` → the server's IP, **Proxied** (orange cloud)
   - `A` `www` → the same IP, **Proxied**
   - every `MX` and `TXT` record you had (email forwarding, SPF, Google's site verification), **DNS only**
3. **SSL/TLS** → *Overview* → **Full (strict)**. Leave *Edge Certificates* → **Always Use HTTPS off**:
   Caddy redirects to HTTPS itself, and its certificate renewal needs plain HTTP to reach it.
4. **Caching** → *Cache Rules* → **Create rule**: name `static files`; *When incoming requests match* →
   *URI Path* *starts with* `/static/`; *Cache eligibility* → **Eligible for cache**; *Edge TTL* → **Use
   cache-control header if present**. **Deploy**. (Without it Cloudflare won't keep the `.json` game data.)
5. Leave these off (the defaults, but check): *Speed* → **Rocket Loader**; *Security* → *Bots* → **Bot
   Fight Mode** (it would challenge the price check extension and plan uploads); *Scrape Shield* → **Email
   Address Obfuscation** (turn it off: it rewrites pages).
6. At your registrar, replace the nameservers with the two Cloudflare shows you (Porkbun: *Domain
   Management* → the domain → *Details* → *Authoritative Nameservers* → **Edit**). If DNSSEC is on there,
   turn it off first. Cloudflare emails you when the domain is active (minutes to a few hours); nothing goes
   down while it switches.

Check: `curl -sI https://yourdomain.com/static/js/<any file> | grep -i cf-cache-status` says `HIT` on the
second request.

## Publishing the in-game overlay

The overlay's installer is served from this server (Caddy, `/downloads/`), never GitHub. Build it on a Windows PC
(`overlay-app/README.md`), copy the `.exe`, `latest.yml` and the `.exe.blockmap` from `overlay-app/release/` to one
folder on the server, then:

```bash
cd ~/poe2 && deploy/publish-overlay.sh ~/overlay/poe-crafting-overlay-setup-0.2.0.exe
```

It copies the files into the `downloads` volume and writes `/downloads/overlay.json`, which the Tools page reads
for its button. `latest.yml` goes up last: from 0.2.0 every installed overlay reads it every few hours and updates
itself, installing when the player closes it (`overlay-app/update.cjs`). The script refuses a `latest.yml` that
names another version. Each version has its own file name, so Caddy serves it cached for a year (a CDN can too);
`overlay.json` and `latest.yml` are cached 5 minutes. Until the first publish, the page says the download is coming soon.
Behind Cloudflare (section 8), `.exe` files are cached by default and follow Caddy's cache header; no extra rule needed.

## Settings (`deploy/.env`)

| Name | Default | Meaning |
|---|---|---|
| `DOMAIN` | — (required) | the site's domain |
| `MAX_JOBS` | 0 | plan checkers on the server. 0 since 2026-12-16: every plan is checked in the next player's browser instead, and the server runs no solver. Set 2 to bring them back |
| `APP_MEM_LIMIT` | 3g | memory cap for the solve server (and its checkers, if `MAX_JOBS` brings them back); past it the kernel stops a process inside the container, so the machine itself never runs out (set about 1 GB under the server's RAM) |
| `SOLVE_TTL_MS` | 43200000 | how long an answer stays in the fast cache (12 hours); it is kept for good in the plan library |
| `SOLVE_SEED_MAX_MILLIS` | 60000 | how long one plan check may run (a minute) |
| `REDIS_MAXMEMORY` | 1gb | cache size; the oldest answers go first when full |
| `SHARE_MAX_TOTAL` | 2147483648 | room for shared crafts on disk (2 GB, gzipped); when full, new links carry the craft only and are worked out again when opened |
| `SOLVE_LIBRARY_MAX` | 4294967296 | room for proved plans on disk (4 GB, gzipped); when full, the plans read longest ago go first |
| `SOLVE_BIG_PLANS_MAX` | 8589934592 | room for plans too big to check on the server (8 GB, gzipped), kept for good and re-costed in the next player's browser after a price change |
| `DISCORD_PROFIT_WEBHOOK` | — (none) | the webhook of the Discord channel that gets the weekly post of the library's top 5 profit crafts (Mondays from 12:00 UTC, `server/weeklyPost.mjs`). A secret: anyone holding it can post in that channel. Unset, nothing is posted. A week with no sure profit posts a one-line note asking players to price-check crafts; `WEEKLY_EMPTY_NOTE=0` posts nothing instead. Try it first with `docker compose exec app node tools/discord/weeklyProfit.mjs --dry`, which prints the post without sending it |
| `STATS_KEY` | — (none) | the owner's key to the returning-visitors page, `/stats.html` (do players come back after 1, 7 and 30 days; `server/returningVisitors.mjs`). Any random text of 16 characters or more, e.g. `openssl rand -base64 24`; keep it secret. The page asks for it once and remembers it in that browser. Unset, the page shows nothing |
| `VITE_SENTRY_DSN` | — (none) | the Sentry project's public DSN, read when the site is built: players' browsers report errors there, a shared plan they refuse included. Unset, nothing is reported |

After changing one: `cd ~/poe2/deploy && docker compose up -d` (`VITE_SENTRY_DSN`: `docker compose up -d --build`, since it is built into the site).

## Checking on it

```bash
cd ~/poe2/deploy
docker compose ps            # all three should say "running"
docker compose logs -f app   # the plan checker
```

## Trying it on your own PC first

With Docker Desktop running, in `deploy/`: put `DOMAIN=localhost` in `.env`, run `docker compose up -d --build`,
and open <https://localhost> (your browser warns about the local certificate; that's expected here).

## Visits from creators' links

A sponsored creator's link is any link to the site with `&ref=<id>` added (for example a recipe's link from the
recipe library). Add the creator to `data/simple/creators.json` first (`{ "id": "their-id", "name": "How they are
shown" }`), then deploy: only listed refs show the welcome banner and are counted. To read the counts, per month:
`visitors` is unique visitors (each browser once a month, the number to tell a creator), `visits` every tab their
link opened, and `crafts` how many visits opened a craft. Bots are left out: the page counts a visit only after it
has been on screen 3 seconds and never from a scripted browser, and the server drops known bots by User-Agent. Months
counted before 2026-12-09 have no `visitors`. A unique visitor is a browser, so one person on a phone and a PC is two,
and someone who clears their browser on a later day is counted again: read it as close, not exact.

```
cd ~/poe2/deploy && docker compose exec app cat /data/shares/creator-visits.json
```
