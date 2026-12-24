# Installing the server

From nothing to a server that answers and the page of its login provider, on a private network. The server
does not sign anybody in yet and does not read the music yet: this page grows with it.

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

- A Linux machine (x86_64 or arm64) with Docker Engine, its Compose plugin, `curl` and `openssl`.
- **Two names** that lead to it on your network, one for Mélodie and one for the login. Here `music.home.arpa`
  and `login.home.arpa`: `home.arpa` is the domain kept for private networks.
- HTTPS on both. Passkeys and the session cookie do not work without it. A reverse proxy you already have does it,
  see "With your own proxy"; else the one of the compose file does.

```sh
docker compose version
```

## 1. The files

```sh
mkdir -p melodie/secrets
cd melodie
chmod 700 secrets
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
COMPOSE_PROFILES=proxy
END
```

| Variable | What |
|---|---|
| `MELODIE_VERSION` | `beta` for the newest beta, `latest` for the newest release, or a version (`2.0.0`) |
| `MUSIC` | the music folder. It has to exist, and everybody has to be able to read it: the server is the user 10000 |
| `MELODIE_HOST`, `LOGIN_HOST` | the two names, without `https://`. **Passkeys belong to `LOGIN_HOST`**: changing it later loses them |
| `LOGIN_ADMIN` | the e-mail address of the first account of the login provider. Read at its first start only |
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
docker compose cp proxy:/data/caddy/pki/authorities/local/root.crt melodie-ca.crt
```

**Each device has to trust `melodie-ca.crt`**: install it as a certificate authority in the settings of the system or
of the browser. A browser that only skips the warning refuses passkeys. The key of this authority is in the volume
`proxy`: who has it can pass for any site to these devices.

## 7. It answers

```sh
curl -fsS --cacert melodie-ca.crt -w '%{http_code}\n' https://music.home.arpa/readyz
curl -fsS --cacert melodie-ca.crt -o /dev/null -w '%{http_code}\n' https://login.home.arpa/auth/v1/
```

Both say `200`. In a browser, `https://login.home.arpa/auth/v1/` shows the page of the login provider. Its first
account is the address of `LOGIN_ADMIN`, with the `password_plain` of `secrets/rauthy.toml`: it was only read at the
first start, so change it there and remove the line.

## With your own proxy

Remove `COMPOSE_PROFILES` from `.env`, and skip step 6. The proxy has to be on the same machine, as these two ports
are open to that machine alone:

| Name | To | |
|---|---|---|
| `MELODIE_HOST` | `http://127.0.0.1:8480` | WebSocket allowed |
| `LOGIN_HOST` | `http://127.0.0.1:8481` | |

It has to pass the `Host` header as it came, and to set `X-Forwarded-For` itself, never to pass on the one it was sent.
It serves both names over HTTPS on the port 443.

## Afterwards

- **Update**: `docker compose pull`, then `docker compose up -d --wait`. The database is brought up to date at the start; a
  server older than its database refuses to start.
- **The volume `cache` can be deleted at any time.** The volumes `database` and `rauthy` cannot: they hold what
  nothing can compute again. `docker compose down --volumes` deletes them all.
- Between the server and its database, the connection is not encrypted: they are alone on a network of their own, inside
  the machine. Do not move the database to another machine.
