# Installing the server

From nothing to a first sign-in, on a private network. The server reads the music, and does not show it yet: this page
grows with it.

**It is made for a private network**, at home or behind a VPN. Do not open its ports to the Internet.

What runs, all of it from [`deploy/compose.yml`](../deploy/compose.yml):

| Service | What |
|---|---|
| `server` | Mélodie. Reads the music, never writes it |
| `database` | PostgreSQL: everything of Mélodie that cannot be computed again |
| `rauthy` | [Rauthy](https://sebadob.github.io/rauthy/), the login provider: accounts, passkeys, login page |
| `proxy` | [Caddy](https://caddyserver.com), optional: HTTPS for who has no reverse proxy |
| `probe` | gives Rauthy the program its health check needs, then ends |

## Before

- A Linux machine (x86_64 or arm64) with Docker Engine, its Compose plugin (2.23.1 or newer), `curl` and `openssl`.
- **Two names** that lead to it on your network, one for Mélodie and one for the login. Here `music.home.arpa`
  and `login.home.arpa`: `home.arpa` is the domain kept for private networks.
- HTTPS on both. Passkeys and the session cookie do not work without it. A reverse proxy you already have does it,
  see "With your own proxy"; else the one of the compose file does.

```sh
docker compose version
```

## 1. The files

```sh
mkdir -p melodie/secrets melodie/authorities
cd melodie
chmod 700 secrets
chmod 755 authorities
curl -fsSO https://raw.githubusercontent.com/KristenJestin/melodie/dev/deploy/compose.yml
curl -fsSO https://raw.githubusercontent.com/KristenJestin/melodie/dev/deploy/Caddyfile
```

These are the files of the newest beta. For a released version, write its tag (`v2.0.0`) in place of `dev`.

## 2. The settings

Write your own values:

```sh
cat > .env <<'END'
MELODIE_VERSION=beta
MUSIC=/srv/music
MELODIE_HOST=music.home.arpa
LOGIN_HOST=login.home.arpa
LOGIN_ADMIN=admin@example.com
ACCOUNTS=admin@example.com
COMPOSE_PROFILES=proxy
END
```

| Variable | What |
|---|---|
| `MELODIE_VERSION` | `beta` for the newest beta, `latest` for the newest release, or a version (`2.0.0`) |
| `MUSIC` | the music folder. It has to exist, and everybody has to be able to read it: the server is the user 10000 |
| `MELODIE_HOST`, `LOGIN_HOST` | the two names, without `https://`. **Passkeys belong to `LOGIN_HOST`**: changing it later loses them, and locks everybody out of Mélodie, see step 8 |
| `LOGIN_ADMIN` | the e-mail address of the first account of the login provider. Read at its first start only |
| `ACCOUNTS` | who may get in Mélodie: their e-mail addresses, separated by commas. **The first one is the `admin`** |
| `COMPOSE_PROFILES` | `proxy` starts the proxy. Remove the line if you have your own |

## 3. The secrets

Generated here, and nowhere else. The folder is closed to the other users of the machine; the files are readable
because the containers run as users of their own.

```sh
openssl rand -hex 32 > secrets/database-password
key=$(openssl rand -hex 4)
cat > secrets/rauthy.toml <<END
[bootstrap]
password_plain = "$(openssl rand -hex 16)"

[cluster]
secret_raft = "$(openssl rand -hex 24)"
secret_api = "$(openssl rand -hex 24)"

[encryption]
keys = ["$key/$(openssl rand -base64 32)"]
key_active = "$key"
END
chmod 644 secrets/database-password secrets/rauthy.toml
```

**Keep a copy of `secrets/rauthy.toml` with your backups**: without its encryption key, the data of the login
provider cannot be read.

## 4. The names

Give both names the address of the machine in the DNS of your network: most routers can. To try from one computer
only, its `hosts` file is enough. `192.0.2.10` stands for the address of the machine:

```sh
echo '192.0.2.10 music.home.arpa login.home.arpa' | sudo tee -a /etc/hosts
```

## 5. Start

```sh
docker compose up -d --wait
```

It ends when every service is healthy. If one is not, `docker compose logs <service>` says why.

## 6. HTTPS

No public authority signs a name of a private network, so the proxy made an authority of its own. Its
certificate, which is not a secret:

```sh
docker compose cp proxy:/data/caddy/pki/authorities/local/root.crt authorities/melodie-ca.crt
chmod 644 authorities/melodie-ca.crt
```

The server trusts the certificates of the folder `authorities`, there and nowhere else than for the login provider: it
asks it by its public name, as everybody. No restart is needed.

**Each device has to trust `melodie-ca.crt`** too: install it as a certificate authority in the settings of the system or
of the browser. A browser that only skips the warning refuses passkeys. The key of this authority is in the volume
`proxy`: who has it can pass for any site to these devices.

## 7. It answers

```sh
curl -fsS --cacert authorities/melodie-ca.crt -w '%{http_code}\n' https://music.home.arpa/readyz
curl -fsS --cacert authorities/melodie-ca.crt -o /dev/null -w '%{http_code}\n' https://login.home.arpa/auth/v1/
```

Both say `200`. The pages of Mélodie are at `https://music.home.arpa/`:

```sh
curl -fsS --cacert authorities/melodie-ca.crt https://music.home.arpa/ | grep '<title>'
```

In a browser, `https://login.home.arpa/auth/v1/` shows the page of the login provider. Its first
account is the address of `LOGIN_ADMIN`, with the `password_plain` of `secrets/rauthy.toml`: it was only read at the
first start, so change it there and remove the line.

## 8. The first sign-in

In a browser, open `https://music.home.arpa/` and choose "Sign in". The page of the login provider asks for the address and
the password, then sends the browser back to Mélodie, signed in: the address is at the foot of the menu, with the sign-out.
`https://music.home.arpa/v1/admin/jobs`, which only the `admin` can read, shows the jobs under way: most often none, `[]`.

The server scans the music folder at its start, then every hour. `https://music.home.arpa/v1/admin/problems` shows what it
could not read, and says in `folder` when the music folder is absent, empty, or lost more than 20 % of its files: nothing
is changed until it is back. Most often, the disk is not mounted.

To let somebody else in, make their account at the login provider (`https://login.home.arpa/auth/v1/admin`), add their
address to `ACCOUNTS`, after the first one, then `docker compose up -d --wait`. To cut somebody, take their address out and
run the same command: they are refused at the first request after this restart, even with a session still open.

- **The provider has to say that the address is verified**: it does once the person opened the link it sent them, or when
  its administrator says so.
- **The address links the account at the first sign-in**, to that person of the provider. Nobody else gets it afterwards,
  not even with the same address.
- **That first address stays in `ACCOUNTS`**, even when the person changes it at the provider: it is the name of the
  account here, and its place in the list says who is the `admin`. Replaced by the new one, the person is refused, until
  the first one is put back.
- **What locks everybody out, the `admin` too**: another `LOGIN_HOST`, or the loss of the volume `rauthy`. For Mélodie,
  the people of this provider are then others, with addresses already linked. Nothing is deleted: after another
  `LOGIN_HOST`, put the first one back, run `docker compose up -d --wait`, and the same accounts get in again. For a lost
  volume there is no way back yet: do not delete it.
- A session of a browser lasts 7 days. Then, or after a sign-out, the browser goes through the provider again. Somebody
  disabled at the provider alone keeps an open session until then, and their applications without end: take their address
  out of `ACCOUNTS` to cut both.

When the way back is refused, a page says what to do. It does not say why, as anybody can see it:

| The page | What happened |
|---|---|
| "This sign-in is no longer valid" (`401`) | it was too old or already used: sign in again |
| "The sign-in does not answer" (`503`) | the server cannot ask the provider: `docker compose logs server` says why |
| "This account does not get in here" (`403`) | this person does not get in: the same command says the reason, below |

| `reason` | What it means |
|---|---|
| `address_not_verified` | first sign-in: the provider does not say that the address is verified |
| `unknown_account` | first sign-in: the address is not in `ACCOUNTS`. Later: the one of their first sign-in is not there any more |
| `address_already_linked` | the address is linked to somebody else of the provider: another person, the same one made again there, or a provider that changed its name |

## With your own proxy

Remove `COMPOSE_PROFILES` from `.env`, and skip step 6. The proxy has to be on the same machine, as these two ports
are open to that machine alone:

| Name | To | |
|---|---|---|
| `MELODIE_HOST` | `http://127.0.0.1:8480` | WebSocket allowed |
| `LOGIN_HOST` | `http://127.0.0.1:8481` | |

It has to pass the `Host` header as it came, and to set `X-Forwarded-For` itself, never to pass on the one it was sent.
It serves both names over HTTPS on the port 443.

**The server asks the login provider by its public name**, so its container has to find `LOGIN_HOST`: the DNS of your
network has to know it, the `hosts` file of the machine is not enough. If your certificates come from an authority of your
own, put its certificate, ending in `.crt` or `.pem`, in the folder `authorities`.

## Afterwards

- **Update**: `docker compose pull`, then `docker compose up -d --wait`. The database is brought up to date at the start; a
  server older than its database refuses to start.
- **Take `compose.yml` again too** (step 1), before these two commands: it also says how the applications come back from
  the login page. The login provider reads it at each start; your `.env` and your secrets stay as they are.
- **The volume `cache` can be deleted at any time.** The volumes `database` and `rauthy` cannot: they hold what
  nothing can compute again. `docker compose down --volumes` deletes them all.
- Between the server and its database, the connection is not encrypted: they are alone on a network of their own, inside
  the machine. Do not move the database to another machine.
