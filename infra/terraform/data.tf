# PostgreSQL: encrypted, private, daily backups kept 14 days (35 on production), point-in-time recovery.
resource "aws_db_instance" "main" {
  identifier                   = "healconnect-${var.env}"
  engine                       = "postgres"
  engine_version               = "16"
  instance_class               = var.db_instance_class
  allocated_storage            = 20
  max_allocated_storage        = 200
  storage_type                 = "gp3"
  storage_encrypted            = true
  kms_key_id                   = aws_kms_key.data.arn
  db_name                      = "healconnect"
  username                     = "healconnect"
  manage_master_user_password  = true # password kept in Secrets Manager and rotated by AWS
  db_subnet_group_name         = module.vpc.database_subnet_group_name
  vpc_security_group_ids       = [aws_security_group.data.id]
  publicly_accessible          = false
  multi_az                     = var.db_multi_az
  backup_retention_period      = var.env == "production" ? 35 : 14
  backup_window                = "00:00-01:00" # 03:00-04:00 Addis time
  maintenance_window           = "sun:01:30-sun:02:30"
  deletion_protection          = var.env == "production"
  skip_final_snapshot          = var.env != "production"
  final_snapshot_identifier    = "healconnect-${var.env}-final"
  performance_insights_enabled = true
  auto_minor_version_upgrade   = true
  parameter_group_name         = aws_db_parameter_group.main.name
}

resource "aws_db_parameter_group" "main" {
  name   = "healconnect-${var.env}-pg16"
  family = "postgres16"
  parameter {
    name  = "rds.force_ssl"
    value = "1"
  }
  parameter {
    name  = "log_min_duration_statement"
    value = "1000" # log slow queries (over 1 s), never query parameters
  }
}

# Redis for job queues and rate limits: encrypted in transit and at rest.
resource "aws_elasticache_subnet_group" "main" {
  name       = "healconnect-${var.env}"
  subnet_ids = module.vpc.private_subnets
}

resource "aws_elasticache_replication_group" "main" {
  replication_group_id       = "healconnect-${var.env}"
  description                = "HealConnect queues"
  engine                     = "redis"
  engine_version             = "7.1"
  node_type                  = var.redis_node_type
  num_cache_clusters         = 1
  subnet_group_name          = aws_elasticache_subnet_group.main.name
  security_group_ids         = [aws_security_group.data.id]
  at_rest_encryption_enabled = true
  transit_encryption_enabled = true
  auth_token                 = random_password.redis.result
  snapshot_retention_limit   = 3
}

resource "random_password" "redis" {
  length  = 48
  special = false
}

resource "aws_kms_key" "data" {
  description             = "HealConnect ${var.env} data (RDS, S3, secrets)"
  enable_key_rotation     = true
  deletion_window_in_days = 30
}
