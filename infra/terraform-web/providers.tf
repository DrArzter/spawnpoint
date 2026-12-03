provider "aws" {
  region  = var.aws_region
  profile = var.aws_profile

  default_tags {
    tags = {
      Project     = "spawnpoint"
      Environment = "production"
      ManagedBy   = "terraform-web"
    }
  }
}

# CloudFront accepts ACM certificates only from us-east-1. This alias is an AWS
# edge-service invariant, not the region in which the site's S3 origin lives.
provider "aws" {
  alias   = "us_east_1"
  region  = "us-east-1"
  profile = var.aws_profile

  default_tags {
    tags = {
      Project     = "spawnpoint"
      Environment = "production"
      ManagedBy   = "terraform-web"
    }
  }
}

data "aws_caller_identity" "current" {}

data "aws_route53_zone" "primary" {
  count        = local.custom_domain ? 1 : 0
  name         = var.domain_name
  private_zone = false
}

data "aws_cloudfront_cache_policy" "caching_optimized" {
  name = "Managed-CachingOptimized"
}

data "aws_cloudfront_cache_policy" "caching_disabled" {
  name = "Managed-CachingDisabled"
}

data "aws_cloudfront_origin_request_policy" "all_viewer_except_host" {
  name = "Managed-AllViewerExceptHostHeader"
}
