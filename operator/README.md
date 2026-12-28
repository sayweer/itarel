# Run an itarel key server

itarel splits every key across three servers, and any two together can open what is locked to them. That only protects people if the servers belong to different organizations. This folder is everything you need to run one.

**What your server does.** It answers one question: "does the ledger say this person may open this?" If yes, it returns its share of the key, encrypted to that person. It never sees the content, keeps no database and holds no money.

**What you promise.** Keep the key secret, keep the server up, and do not run it together with another operator: not the same company, hosting account or RPC provider.

You need a Linux machine (1 CPU, 512 MB is plenty) with Docker, a domain name, ports 80 and 443, and a Stellar address.

## Set it up

1. Copy this folder to the server and fill in the settings.

   ```sh
   cp .env.example .env
   ```

   `ENGINES` and `REGISTRY` come from the app you are running this for.

2. Get the server image. Building it yourself is best, because then you do not have to trust ours:

   ```sh
   git clone https://github.com/sayweer/itarel.git
   docker build -f itarel/services/keyserver/Dockerfile -t itarel-keyserver itarel
   ```

   Or set `ITAREL_IMAGE` to `ghcr.io/sayweer/itarel-keyserver:<commit>` after reading that commit.

3. Make your key.

   ```sh
   ./operator.sh key
   ```

   **Back up `secrets/msk` offline now.** If you lose it, your server cannot help open anything already locked. If it leaks together with one other server's key, everything locked to you both can be read.

4. Point the domain at the machine and start.

   ```sh
   docker compose up -d
   ./operator.sh check
   ```

   Caddy gets the HTTPS certificate by itself.

5. Register. This prints a command with no secrets in it. Sign it with your Stellar address, from any machine that has the `stellar` CLI:

   ```sh
   ./operator.sh register
   ```

6. Send the app team your **key id** (in `public.json`). They add it to their committee. New locks use it from then on.

## Keep it running

- **Watch it.** Poll `https://<domain>/health`. One server down is fine, two down means nobody can open anything.
- **Update it.** Rebuild or change `ITAREL_IMAGE`, then `docker compose up -d`. There is no data to migrate.
- **New contract version.** The app team sends you a new Engine id. *Add* it to `ENGINES` after a comma. If you remove an old one, everything locked through it stops opening.
- **Moving.** Copy this folder including `secrets/` to the new machine, change DNS, delete the old copy. If the domain changes, call `update` on the Registry.
- **Stopping.** Tell the app team first, and keep the server up until everything locked to your key has expired. The key cannot be swapped for another one.
- **If the key leaks,** tell the app team at once. They have to stop using your key for new locks. Things already locked cannot be protected again.

## What can go wrong

| | |
|---|---|
| `keyserver` restarts in a loop | `docker compose logs keyserver`. Usually an empty setting in `.env` |
| `check` says "different key" | The domain points at another machine, or `secrets/msk` was replaced |
| `check` says it does not answer | DNS or ports 80 and 443. See `docker compose logs caddy` |
| People get "no grant" | Your RPC is behind. Try another provider |

The server trusts its RPC. If the RPC lies about who may open something, your server is fooled, so use your own node or a provider the other operators do not use.
