# Home-server deployment: wizardlydev.app/nutritrack

This overlay routes the NutriTrack SPA and API at `https://wizardlydev.app/nutritrack` through the existing K3s Traefik ingress. A Traefik `stripPrefix` middleware removes `/nutritrack` before forwarding to the existing frontend and gateway services. The frontend build embeds `/nutritrack/` as its asset/router base and uses the same-origin API prefix. Cloudflare Tunnel connects outbound from K3s to Traefik; no router port-forwarding is needed.

## What is prepared

- Kustomize overlay: `k8s/overlays/home-server`
- Cloudflare Tunnel Deployment reads its token from the `cloudflare-tunnel` Secret; no token is stored in this repository.
- The overlay deliberately does not install any credentials. Create `db-credentials` and `app-secrets` in the `nutritrack` namespace before deploying.
- Frontend build supports `VITE_BASE`; the Google OAuth callback incorporates that base path.

## One-time setup you must do

### 1. Create a Cloudflare Tunnel

In Cloudflare Zero Trust, create a remotely managed tunnel and copy its tunnel token. Add a public hostname route:

- Hostname: `wizardlydev.app`
- Path: `^/nutritrack(/.*)?$` (restricts the tunnel to this app path; keep this filter)
- Service: `http://traefik.kube-system.svc.cluster.local:80`

The tunnel preserves the request path; the K3s Ingress handles `/nutritrack` and strips that prefix before forwarding. Do not configure Cloudflare to point directly to your home IP, and do not open router ports for this tunnel.

Create the token Secret locally. In Bash, run the `read` line by itself—not as part of a pasted multi-line block. Press Enter, paste the newly rotated token at its hidden prompt, and press Enter again. Do not send the token in chat.

```bash
kubectl create namespace nutritrack --dry-run=client -o yaml | kubectl apply -f -
read -r -s -p 'New Cloudflare Tunnel token: ' TUNNEL_TOKEN
printf '\n'
printf '%s' "$TUNNEL_TOKEN" | \
kubectl -n nutritrack create secret generic cloudflare-tunnel \
  --from-file=TUNNEL_TOKEN=/dev/stdin --dry-run=client -o yaml | kubectl apply -f -
unset TUNNEL_TOKEN
```

The token is passed to the `kubectl` process during Secret creation; use a trusted shell/session. Never paste it into this repository or a chat.

### 2. Create the app Secrets

- `google-client-id` / `google-client-secret` are required for this home-server production overlay: it sets the auth service to `AUTH_MODE=prod`. The Google OAuth Web client must allow origin `https://wizardlydev.app` and redirect URI `https://wizardlydev.app/nutritrack/auth/callback`.
- `fdc-api-key`: use your USDA FoodData Central API key (the public `DEMO_KEY` is only suitable for a temporary smoke test and is rate-limited).

Create protected temporary env files outside the repo. Replace each angle-bracket value with your own value; never commit these files:

```bash
umask 077
mkdir -p "$HOME/.config/nutritrack"
nano "$HOME/.config/nutritrack/db-credentials.env"
```

Put exactly these two keys in `db-credentials.env` (keep the username `nutritrack`, because the Postgres readiness probe checks that username):

```text
username=nutritrack
password=<strong unique database password>
```

Generate a strong internal API key with `openssl rand -hex 32`, then create the second file:

```bash
nano "$HOME/.config/nutritrack/app-secrets.env"
```

Put these keys in it:

```text
internal-api-key=<64-character hex key from openssl rand -hex 32>
google-client-id=<Google OAuth Web client ID>
google-client-secret=<Google OAuth Web client secret>
fdc-api-key=<USDA FoodData Central API key>
```

Create the Kubernetes Secrets without printing their values:

```bash
kubectl -n nutritrack create secret generic db-credentials \
  --from-env-file="$HOME/.config/nutritrack/db-credentials.env" --dry-run=client -o yaml | kubectl apply -f -
kubectl -n nutritrack create secret generic app-secrets \
  --from-env-file="$HOME/.config/nutritrack/app-secrets.env" --dry-run=client -o yaml | kubectl apply -f -
kubectl -n nutritrack get secrets db-credentials app-secrets
```

Keep the env files in a password manager or another protected location for future recovery; do not paste secret values into chat. The frontend build also needs the public Google OAuth client ID as a build argument.

### 3. Configure Google OAuth (required for production mode)

On the Google OAuth Web client, add this Authorized JavaScript origin:

`https://wizardlydev.app`

Add this exact Authorized redirect URI:

`https://wizardlydev.app/nutritrack/auth/callback`

Use the same client ID in the `app-secrets` Secret and frontend build.

### 4. Build and import the app images

The manifests use local image names `nutritrack/<service>:latest`. Build them on the home server and import them into K3s's containerd image store:

```bash
for svc in auth-service user-profile-service food-catalog-service diary-service \
  nutrient-enrichment-service nevo-service gateway libretranslate; do
  docker build -t "nutritrack/$svc:latest" "./services/$svc"
done
docker build -t nutritrack/postgres:latest ./infra/postgres
docker build -t nutritrack/redis:latest ./infra/redis
docker build -t nutritrack/frontend:latest ./frontend \
  --build-arg VITE_BASE=/nutritrack \
  --build-arg VITE_API_BASE_URL=https://wizardlydev.app/nutritrack \
  --build-arg VITE_AUTH_MODE=prod \
  --build-arg VITE_GOOGLE_CLIENT_ID='<your Google OAuth client ID>'

docker save -o /tmp/nutritrack-images.tar \
  nutritrack/auth-service:latest nutritrack/user-profile-service:latest \
  nutritrack/food-catalog-service:latest nutritrack/diary-service:latest \
  nutritrack/nutrient-enrichment-service:latest nutritrack/nevo-service:latest \
  nutritrack/gateway:latest nutritrack/libretranslate:latest \
  nutritrack/postgres:latest nutritrack/redis:latest nutritrack/frontend:latest
sudo k3s ctr images import /tmp/nutritrack-images.tar
rm /tmp/nutritrack-images.tar
```

Run the build commands from the repository root. The home-server overlay sets `imagePullPolicy: IfNotPresent` so K3s uses these imported images. If you prefer a registry, push the images there and change the image references in the overlay accordingly.

## Validate and deploy

From the repository root:

```bash
kubectl apply --dry-run=server -k k8s/overlays/home-server
kubectl apply -k k8s/overlays/home-server
kubectl -n nutritrack rollout status deployment/cloudflared
kubectl -n nutritrack get pods,svc,ingress
```

Once Cloudflare reports the tunnel connector healthy, test `https://wizardlydev.app/nutritrack` and a deep link such as `https://wizardlydev.app/nutritrack/diary`. Check the browser console and sign-in/API behavior, not just the landing page. Cloudflare provides the visitor-facing HTTPS; the tunnel carries traffic privately to Traefik over the cluster network.

## Rollback

Revert the deployment commit, rebuild/import any prior frontend image if needed, then apply the prior overlay. The app PVCs and database are stateful; take a database backup before the first deployment and before future app upgrades.
