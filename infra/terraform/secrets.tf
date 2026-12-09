# Application secrets live in Secrets Manager (encrypted with the KMS key). Values are set by hand or CI,
# never in Terraform state: create the secret here, put the value with the AWS CLI (see docs/runbook.md).
locals {
  app_secrets = [
    "JWT_ACCESS_SECRET", "JWT_REFRESH_SECRET", "DATA_ENCRYPTION_KEY",
    "CHAPA_SECRET_KEY", "CHAPA_WEBHOOK_SECRET", "LIVEKIT_API_KEY", "LIVEKIT_API_SECRET",
    "SMTP_URL", "SENTRY_DSN", "VOICE_WEBHOOK_SECRET", "SMSETHIOPIA_API_KEY",
  ]
}

resource "aws_secretsmanager_secret" "app" {
  for_each                = toset(local.app_secrets)
  name                    = "healconnect/${var.env}/${each.key}"
  kms_key_id              = aws_kms_key.data.arn
  recovery_window_in_days = 7
}

resource "aws_secretsmanager_secret" "redis" {
  name       = "healconnect/${var.env}/REDIS_URL"
  kms_key_id = aws_kms_key.data.arn
}
resource "aws_secretsmanager_secret_version" "redis" {
  secret_id     = aws_secretsmanager_secret.redis.id
  secret_string = "rediss://:${random_password.redis.result}@${aws_elasticache_replication_group.main.primary_endpoint_address}:6379"
}
