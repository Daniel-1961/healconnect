# Operations runbook (Prompt 25)

Production runs on AWS (`infra/terraform`): ECS Fargate (API + worker), RDS PostgreSQL, ElastiCache Redis,
S3 + CloudFront (web, admin, files), WAF, Secrets Manager, CloudWatch. Video uses LiveKit (LiveKit Cloud or
self-hosted). Staging can also run on one server with `docker-compose.staging.yml`.

## First-time setup

1. **Terraform state:** create an S3 bucket (versioned, encrypted) and a DynamoDB table `healconnect-tf-lock`, then
   `terraform init -backend-config="bucket=<bucket>" -backend-config="key=<env>.tfstate" -backend-config="region=af-south-1" -backend-config="dynamodb_table=healconnect-tf-lock"`.
2. **Certificates:** request ACM certificates (API in the main region, web/admin in us-east-1) and validate them by DNS.
3. `cp infra/terraform/staging.tfvars.example staging.tfvars`, fill in, then `terraform apply -var-file=staging.tfvars`.
4. **Secrets** (values never go into Terraform or git):
   ```bash
   for s in JWT_ACCESS_SECRET JWT_REFRESH_SECRET; do
     aws secretsmanager put-secret-value --secret-id healconnect/staging/$s --secret-string "$(openssl rand -base64 48)"
   done
   aws secretsmanager put-secret-value --secret-id healconnect/staging/DATA_ENCRYPTION_KEY --secret-string "$(openssl rand -base64 32)"
   # Chapa, LiveKit, SMTP, Sentry, voice webhook: values from each provider
   ```
   **Keep a copy of `DATA_ENCRYPTION_KEY` in a safe offline place.** Without it, encrypted notes, chat and documents
   cannot be read, even from backups.
5. **DNS:** `api` → load balancer (output `api_load_balancer_dns`); web and admin → CloudFront outputs.
6. **GitHub:** create environments `staging` and `production` (production with required reviewers). Add the
   Terraform outputs as environment variables (see `.github/workflows/deploy.yml`) and an OIDC IAM role (`AWS_ROLE_ARN`).
7. **Chapa:** set the webhook URL to `https://api.<domain>/payments/webhook/chapa` and the same secret as
   `CHAPA_WEBHOOK_SECRET`.
8. **Before production:** connect a real SMS provider (the API refuses to start in production with the mock SMS),
   and keep `allow_mock_providers = false` in `production.tfvars`.

## Deploy

Merging to `main` runs CI, then deploys to staging automatically. Production waits for an approval in GitHub.
`infra/deploy.sh` does: build and push the image → run migrations as a one-off task (stops if they fail) →
rolling update of API and worker → upload web/admin → CloudFront refresh → health check.

**Migrations must be backward compatible** (old and new code run side by side for a few minutes): add columns as
nullable or with defaults; remove columns in a later release.

## Roll back

- **Automatic:** ECS rolls back a release whose tasks fail health checks (deployment circuit breaker).
- **By hand, code only:** re-run the Deploy workflow for the previous commit (Actions → Deploy → Run workflow), or:
  ```bash
  aws ecs update-service --cluster healconnect-production --service api --task-definition hc-production-api:<previous revision>
  aws ecs update-service --cluster healconnect-production --service worker --task-definition hc-production-worker:<previous revision>
  ```
- **Web/admin:** re-deploy the previous commit (assets are content-hashed; old files remain in S3).
- **Database:** never "down-migrate" in production. Ship a new forward migration. For data damage, see restore.

## Restore a backup

RDS keeps daily snapshots and point-in-time recovery (35 days in production).

1. Restore to a **new** instance (never overwrite the live one):
   `aws rds restore-db-instance-to-point-in-time --source-db-instance-identifier healconnect-production --target-db-instance-identifier healconnect-restore-<date> --restore-time <UTC time> --db-subnet-group-name <group> --vpc-security-group-ids <data sg>`
2. Check the data on the restored instance (connect from a bastion or a one-off ECS task).
3. Either copy back only the damaged rows, or point the API at the restored instance (update `DB_HOST` in Terraform,
   apply, re-deploy) during a short maintenance window.
4. Files: the S3 bucket is versioned; restore deleted or overwritten objects from previous versions.
5. Write a short incident note: what happened, data affected, who was told (the data protection law may require
   telling users and the authority about a breach).

Test a restore on staging every 3 months.

## Rotate secrets

| Secret                                  | How                                                                                                                                                                                                                                             | Effect                                                |
| --------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Database password                       | Managed and rotated by RDS; tasks read it at start. After rotation: `aws ecs update-service --force-new-deployment` for api and worker.                                                                                                         | None                                                  |
| `JWT_ACCESS_SECRET`                     | New value → force new deployment.                                                                                                                                                                                                               | Users get a new access token automatically (refresh). |
| `JWT_REFRESH_SECRET`                    | New value → force new deployment.                                                                                                                                                                                                               | Everyone must log in again: do it at a quiet hour.    |
| Chapa / LiveKit / SMTP / Sentry / voice | Rotate at the provider, put the new value, force new deployment.                                                                                                                                                                                | None                                                  |
| `DATA_ENCRYPTION_KEY`                   | **Not a simple swap.** Data is encrypted with it. Needs a re-encryption job (add a key id to the `v1:` format, decrypt with the old key, encrypt with the new). Plan it as a project; never delete the old key until all rows are re-encrypted. | —                                                     |

After any rotation, check `/health`, a login, and a test payment on staging first.

## Alerts and what to do

Alerts go to the `alert_email` address and, if configured, a Telegram group.

| Alert                         | First steps                                                                                                         |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `api-unhealthy` (site down)   | ECS console → api service events; recent deploy? roll back. Check RDS and Redis status.                             |
| `api-5xx`, `unhandled-errors` | Sentry for the error; logs: CloudWatch `/healconnect/<env>/api`.                                                    |
| `payment-failures`            | Chapa status page, keys not expired, outbound network (NAT). Clients can retry; held slots expire after 15 minutes. |
| `amount-mismatch`             | Possible tampering: payment is already marked FAILED. Check the transaction with Chapa, keep the logs.              |
| `refund-failures`             | Refund by hand in the Chapa dashboard, then mark it in admin → Refunds. Tell the client.                            |
| `db-storage`, `db-cpu`        | Storage grows automatically up to 200 GB; check slow query logs; consider a bigger instance.                        |

Crisis tickets are not infrastructure alerts: the call center sees them first in the console.

## Useful commands

```bash
# Logs (last 30 minutes, errors only)
aws logs tail /healconnect/production/api --since 30m --filter-pattern '{ $.level >= 50 }'
# Shell in a running task (enable ECS Exec first)
aws ecs execute-command --cluster healconnect-production --task <id> --container api --interactive --command sh
# One-time job, for example encrypting old rows after the Prompt 24 upgrade
#   run the migrate task definition with command override: ["node","dist/encrypt-existing-text.js"]
```
