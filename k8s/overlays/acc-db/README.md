# Local ACC PostgreSQL copy

This overlay deploys a separate PostgreSQL container beside production in the
`nutritrack` namespace. It has its own 10 GiB PVC and is not used by the app's
production services.

## LAN access

Connect to `192.168.1.70:30432` using PostgreSQL user `nutritrack` and one of
these databases: `diary`, `enrichment`, `food_catalog`, `health`, `nevo`,
`postgres`, or `users`. The password comes from the existing out-of-band
`db-credentials` Secret; no password is stored in this overlay.

The NodePort is filtered by `postgres-acc-lan-only` to `192.168.1.0/24` and the
sync Job. The production PostgreSQL Service remains ClusterIP-only. Do not add
an Ingress or public route for `postgres-acc`.

## Refresh behavior

`postgres-acc-sync` copies every non-template production database daily at
03:00 UTC. Each database is dumped, restored into a staging database, then
swapped into place, so a failed dump/restore leaves the prior ACC database
intact. The swap disconnects clients using that database briefly. Any changes
made directly to ACC are replaced by the next refresh; this is a writable
copy, not a standby or backup.

A successful manual initial refresh is run after deployment with:

```sh
kubectl -n nutritrack create job --from=cronjob/postgres-acc-sync postgres-acc-sync-manual
```

Use a unique Job name for each manual run. CronJob logs report database-level
progress without printing row contents.

## Apply

```sh
kubectl apply -k k8s/overlays/acc-db
```
