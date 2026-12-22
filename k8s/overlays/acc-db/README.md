# Local ACC PostgreSQL copy

This overlay deploys a separate PostgreSQL container beside production in the
`nutritrack` namespace. It has its own 10 GiB PVC and is not used by the app's
production services.

## LAN access

Connect to `192.168.1.70:30432` using PostgreSQL user `nutritrack` and one of
these databases: `diary`, `enrichment`, `food_catalog`, `health`, `nevo`,
`postgres`, or `users`. From the repository root, run:

```sh
psql "host=192.168.1.70 port=30432 dbname=users user=nutritrack sslmode=verify-full sslrootcert=k8s/overlays/acc-db/acc-db-ca.crt"
```

`psql` prompts for the password. Use the `password` value from the existing
out-of-band `db-credentials` Secret; no password is stored in this repository.
Change `dbname=users` to another listed database when needed.

The NodePort is filtered by `postgres-acc-lan-only` to `192.168.1.0/24` and the
sync Job. The production PostgreSQL Service remains ClusterIP-only. Do not add
an Ingress or public route for `postgres-acc`.

Kubernetes Secret `postgres-acc-tls` holds the server certificate and private
key; do not commit the key. The server certificate is valid through March 26,
2029; renew the Secret and bundled CA before it expires or if the node IP changes.

## Refresh behavior

`postgres-acc-sync` copies every non-template production database weekly on
Sundays at 03:00 UTC. Each database is dumped, restored into a staging
database, then swapped into place, so a failed dump/restore leaves the prior ACC
database intact. The swap disconnects clients using that database briefly. Any
changes made directly to ACC are replaced by the next refresh; this is a writable
copy, not a standby or backup.

A successful manual initial refresh is run after deployment with:

```sh
kubectl -n nutritrack create job --from=cronjob/postgres-acc-sync postgres-acc-sync-manual
```

Use a unique Job name for each manual run. CronJob logs report database-level
progress without printing row contents.

## Apply

The namespace, `db-credentials` Secret, and `postgres-acc-tls` Secret must exist
before applying. Keep Secret data out of Git. The `nutritrack/postgres:latest`
image must be available to K3s on the node.

```sh
kubectl apply -k k8s/overlays/acc-db
```
