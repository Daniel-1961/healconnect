variable "env" {
  type        = string
  description = "staging or production"
}
variable "region" {
  type    = string
  default = "af-south-1"
}
variable "domain" {
  type        = string
  description = "Root domain, for example healconnect.et"
}
variable "web_host" { type = string }   # healconnect.et
variable "admin_host" { type = string } # admin.healconnect.et
variable "api_host" { type = string }   # api.healconnect.et
variable "alert_email" { type = string }
variable "api_image_tag" {
  type    = string
  default = "latest"
}
variable "db_instance_class" {
  type    = string
  default = "db.t4g.small"
}
variable "db_multi_az" {
  type    = bool
  default = false # true for production when traffic grows
}
variable "redis_node_type" {
  type    = string
  default = "cache.t4g.micro"
}
variable "api_cpu" {
  type    = number
  default = 512
}
variable "api_memory" {
  type    = number
  default = 1024
}
variable "api_desired_count" {
  type    = number
  default = 2
}
variable "certificate_arn_regional" {
  type        = string
  description = "ACM certificate for the API load balancer (same region)"
}
variable "certificate_arn_cloudfront" {
  type        = string
  description = "ACM certificate in us-east-1 for web and admin"
}
variable "livekit_url" {
  type        = string
  description = "wss URL of LiveKit Cloud (recommended) or a self-hosted LiveKit server"
}
variable "allow_mock_providers" {
  type        = bool
  default     = false
  description = "Staging only: allow mock SMS while no SMS provider is connected. Production must keep false."
}
