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
- Service: `http://traefik.kube-system.svc.cluster.local:80`

The tunnel preserves the request path; the K3s Ingress handles `/nutritrack` and strips that prefix before forwarding. Do not configure Cloudflare to point directly to your home IP, and do not open router ports for this tunnel.

Create the token Secret in the cluster without putting the token in Git. For example, enter it at the prompt:

```bash
kubectl create namespace nutritrack --dry-run=client -o yaml | kubectl apply -f -
read -rsp 'Cloudflare tunnel token: ' TUNNEL_TOKEN; echo
kubectl -n nutritrack create secret generic cloudflare-tunnel \
  --from-literal=TUNNEL_TOKEN="$TUNNEL_TOKEN" --dry-run=client -o yaml | kubectl apply -f -
unset TUNNEL_TOKEN
```

The token is passed to the `kubectl` process during Secret creation; use a trusted shell/session. Never paste it into this repository or a chat.

### 2. Create the app Secrets

Create these Kubernetes Secrets out-of-band in `nutritrack` (Rancher UI or your secret manager works):

- `db-credentials`: `username`, `password`
- `app-secrets`: `internal-api-key`, `google-client-id`, `google-client-secret`, `fdc-api-key`

Use a unique, strong database password and internal API key. The frontend build also needs the public Google OAuth client ID as a build argument. There is intentionally no in-repository Secret template; create these credentials out-of-band and never commit them.

### 3. Set up Google OAuth if you want Google sign-in

On the Google OAuth Web client, add this Authorized JavaScript origin:

`https://wizardlydev.app`

Add this exact Authorized redirect URI:

`https://wizardlydev.app/nutritrack/auth/callback`

Use the same client ID in the `app-secrets` Secret and frontend build. If you do not use Google sign-in, that provider can remain unconfigured.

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
