# Alerts (Prompt 25): email always, Telegram when a bot token is given.
variable "telegram_bot_token" {
  type      = string
  default   = ""
  sensitive = true
}
variable "telegram_chat_id" {
  type    = string
  default = ""
}

resource "aws_sns_topic" "alerts" {
  name              = "healconnect-${var.env}-alerts"
  kms_master_key_id = "alias/aws/sns"
}

resource "aws_sns_topic_subscription" "email" {
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "email"
  endpoint  = var.alert_email
}

data "archive_file" "telegram" {
  type        = "zip"
  source_file = "${path.module}/lambda/telegram.py"
  output_path = "${path.module}/.build/telegram.zip"
}

resource "aws_iam_role" "telegram" {
  count = var.telegram_bot_token == "" ? 0 : 1
  name  = "hc-${var.env}-telegram-alerts"
  assume_role_policy = jsonencode({ Version = "2012-10-17", Statement = [{ Effect = "Allow", Principal = { Service = "lambda.amazonaws.com" }, Action = "sts:AssumeRole" }] })
}
resource "aws_iam_role_policy_attachment" "telegram_logs" {
  count      = var.telegram_bot_token == "" ? 0 : 1
  role       = aws_iam_role.telegram[0].name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AWSLambdaBasicExecutionRole"
}
resource "aws_lambda_function" "telegram" {
  count            = var.telegram_bot_token == "" ? 0 : 1
  function_name    = "hc-${var.env}-telegram-alerts"
  role             = aws_iam_role.telegram[0].arn
  runtime          = "python3.12"
  handler          = "telegram.handler"
  filename         = data.archive_file.telegram.output_path
  source_code_hash = data.archive_file.telegram.output_base64sha256
  timeout          = 15
  environment { variables = { TELEGRAM_BOT_TOKEN = var.telegram_bot_token, TELEGRAM_CHAT_ID = var.telegram_chat_id } }
}
resource "aws_lambda_permission" "telegram" {
  count         = var.telegram_bot_token == "" ? 0 : 1
  action        = "lambda:InvokeFunction"
  function_name = aws_lambda_function.telegram[0].function_name
  principal     = "sns.amazonaws.com"
  source_arn    = aws_sns_topic.alerts.arn
}
resource "aws_sns_topic_subscription" "telegram" {
  count     = var.telegram_bot_token == "" ? 0 : 1
  topic_arn = aws_sns_topic.alerts.arn
  protocol  = "lambda"
  endpoint  = aws_lambda_function.telegram[0].arn
}

locals {
  alarm_actions = [aws_sns_topic.alerts.arn]
}

# ---------- Errors from the API logs ----------
locals {
  log_alerts = {
    "payment-failures" = { pattern = "\"payment init failed\"", threshold = 3, period = 300, help = "Payments could not start (Chapa down or keys wrong)" }
    "amount-mismatch"  = { pattern = "\"payment amount mismatch\"", threshold = 1, period = 300, help = "Provider amount differs from the booking: check for fraud" }
    "refund-failures"  = { pattern = "\"provider refund failed\"", threshold = 1, period = 900, help = "A refund failed at the provider: handle by hand" }
    "unhandled-errors" = { pattern = "\"Unhandled error\"", threshold = 10, period = 300, help = "Many server errors" }
  }
}

resource "aws_cloudwatch_log_metric_filter" "log_alerts" {
  for_each       = local.log_alerts
  name           = "hc-${var.env}-${each.key}"
  log_group_name = aws_cloudwatch_log_group.api.name
  pattern        = each.value.pattern
  metric_transformation {
    name          = each.key
    namespace     = "HealConnect/${var.env}"
    value         = "1"
    default_value = "0"
  }
}

resource "aws_cloudwatch_metric_alarm" "log_alerts" {
  for_each            = local.log_alerts
  alarm_name          = "hc-${var.env}-${each.key}"
  alarm_description   = each.value.help
  namespace           = "HealConnect/${var.env}"
  metric_name         = each.key
  statistic           = "Sum"
  period              = each.value.period
  evaluation_periods  = 1
  threshold           = each.value.threshold
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_actions
  ok_actions          = local.alarm_actions
}

# ---------- Infrastructure ----------
resource "aws_cloudwatch_metric_alarm" "alb_5xx" {
  alarm_name          = "hc-${var.env}-api-5xx"
  alarm_description   = "API returns many 5xx errors"
  namespace           = "AWS/ApplicationELB"
  metric_name         = "HTTPCode_Target_5XX_Count"
  dimensions          = { LoadBalancer = aws_lb.api.arn_suffix }
  statistic           = "Sum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 20
  comparison_operator = "GreaterThanOrEqualToThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_actions
  ok_actions          = local.alarm_actions
}

resource "aws_cloudwatch_metric_alarm" "unhealthy" {
  alarm_name          = "hc-${var.env}-api-unhealthy"
  alarm_description   = "No healthy API task: the site is down"
  namespace           = "AWS/ApplicationELB"
  metric_name         = "HealthyHostCount"
  dimensions          = { LoadBalancer = aws_lb.api.arn_suffix, TargetGroup = aws_lb_target_group.api.arn_suffix }
  statistic           = "Minimum"
  period              = 60
  evaluation_periods  = 2
  threshold           = 1
  comparison_operator = "LessThanThreshold"
  alarm_actions       = local.alarm_actions
  ok_actions          = local.alarm_actions
}

resource "aws_cloudwatch_metric_alarm" "latency" {
  alarm_name          = "hc-${var.env}-api-latency"
  alarm_description   = "API p95 latency over 2 seconds"
  namespace           = "AWS/ApplicationELB"
  metric_name         = "TargetResponseTime"
  dimensions          = { LoadBalancer = aws_lb.api.arn_suffix }
  extended_statistic  = "p95"
  period              = 300
  evaluation_periods  = 2
  threshold           = 2
  comparison_operator = "GreaterThanThreshold"
  treat_missing_data  = "notBreaching"
  alarm_actions       = local.alarm_actions
}

resource "aws_cloudwatch_metric_alarm" "db_cpu" {
  alarm_name          = "hc-${var.env}-db-cpu"
  namespace           = "AWS/RDS"
  metric_name         = "CPUUtilization"
  dimensions          = { DBInstanceIdentifier = aws_db_instance.main.identifier }
  statistic           = "Average"
  period              = 300
  evaluation_periods  = 3
  threshold           = 80
  comparison_operator = "GreaterThanThreshold"
  alarm_actions       = local.alarm_actions
}

resource "aws_cloudwatch_metric_alarm" "db_storage" {
  alarm_name          = "hc-${var.env}-db-storage"
  alarm_description   = "Less than 5 GB free on the database"
  namespace           = "AWS/RDS"
  metric_name         = "FreeStorageSpace"
  dimensions          = { DBInstanceIdentifier = aws_db_instance.main.identifier }
  statistic           = "Minimum"
  period              = 300
  evaluation_periods  = 1
  threshold           = 5 * 1024 * 1024 * 1024
  comparison_operator = "LessThanThreshold"
  alarm_actions       = local.alarm_actions
}
