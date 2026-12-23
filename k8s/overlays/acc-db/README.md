# Local ACC PostgreSQL copy

This overlay deploys a separate PostgreSQL container beside production in the
`nutritrack` namespace. It has its own 10 GiB PVC and is not used by the app's
production services.

## LAN access

Connect to `192.168.1.70:30432` using PostgreSQL user `acc_user` and one of
these databases: `diary`, `enrichment`, `food_catalog`, `health`, `nevo`,
`postgres`, or `users`. `training` appears after the first weekly refresh that
runs once production has that database. From the repository root, run:

```sh
psql "host=192.168.1.70 port=30432 dbname=users user=acc_user sslmode=verify-full sslrootcert=k8s/overlays/acc-db/acc-db-ca.crt"
```

`psql` prompts for the password; use the `password` value from the
out-of-band Kubernetes Secret `postgres-acc-user`. Change `dbname=users` to
another listed database when needed. `acc_user` can read and modify table data
(SELECT, INSERT, UPDATE, DELETE), but cannot create databases or manage schema.

Credential roles are separated by purpose. Secret `postgres-acc-export` holds
`acc_export`, a read-only production dump role. Secret `postgres-acc-sync` holds
`acc_sync`, the non-superuser ACC role that owns/replaces the copied databases.
Secret `postgres-acc-user` holds `acc_user` for local DML. Secret
`postgres-acc-bootstrap` holds the ACC-only bootstrap superuser and is not for
client access. No database passwords are stored in this repository.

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

The namespace, PostgreSQL roles, and these out-of-band Kubernetes Secrets must
exist before applying: `postgres-acc-bootstrap`, `postgres-acc-export`,
`postgres-acc-sync`, `postgres-acc-user`, and `postgres-acc-tls`. Do not put
Secret data in Git. The `nutritrack/postgres:latest` image must be available to
K3s on the node.

```sh
kubectl apply -k k8s/overlays/acc-db
```
