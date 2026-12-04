# HealConnect on AWS (Prompt 25). Region: eu-central-1 or af-south-1 (Cape Town, closest to Ethiopia).
terraform {
  required_version = ">= 1.6"
  required_providers {
    aws     = { source = "hashicorp/aws", version = "~> 5.60" }
    random  = { source = "hashicorp/random", version = "~> 3.6" }
    archive = { source = "hashicorp/archive", version = "~> 2.5" }
  }
  # State in S3 with locking. Create the bucket and table once by hand (see docs/runbook.md).
  backend "s3" {}
}

provider "aws" {
  region = var.region
  default_tags { tags = { Project = "healconnect", Environment = var.env } }
}

# CloudFront certificates and WAF for CloudFront must live in us-east-1
provider "aws" {
  alias  = "us_east_1"
  region = "us-east-1"
  default_tags { tags = { Project = "healconnect", Environment = var.env } }
}
