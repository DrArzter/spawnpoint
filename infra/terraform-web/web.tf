locals {
  bucket_name = "spawnpoint-web-${data.aws_caller_identity.current.account_id}"
  origin_id   = "spawnpoint-web-s3"
  # Without a domain the panel is served at the distribution's own address (ADR-0112).
  custom_domain = var.domain_name != ""
  # The access API as a second origin of this distribution, so the panel and the API share one origin.
  api_origin    = var.api_origin_host != ""
  api_origin_id = "spawnpoint-access-api"
  # Every top-level path of the access API; lambdas/test/panel-api-paths.test.ts keeps it complete.
  api_path_patterns = [
    "/.well-known/*", "/access/*", "/assistant/*", "/auth/*", "/control-plane", "/control-plane/*", "/flags", "/games/*",
    "/hosts/*", "/invitations/*", "/mcp", "/me", "/me/*", "/oauth/*", "/session", "/spend",
  ]
}

moved {
  from = aws_acm_certificate.site
  to   = aws_acm_certificate.site[0]
}

moved {
  from = aws_route53_record.site_certificate_validation
  to   = aws_route53_record.site_certificate_validation[0]
}

moved {
  from = aws_acm_certificate_validation.site
  to   = aws_acm_certificate_validation.site[0]
}

moved {
  from = aws_route53_record.site_ipv4
  to   = aws_route53_record.site_ipv4[0]
}

moved {
  from = aws_route53_record.site_ipv6
  to   = aws_route53_record.site_ipv6[0]
}

resource "aws_acm_certificate" "site" {
  count             = local.custom_domain ? 1 : 0
  provider          = aws.us_east_1
  domain_name       = var.domain_name
  validation_method = "DNS"

  options {
    certificate_transparency_logging_preference = "ENABLED"
  }

  lifecycle {
    create_before_destroy = true
  }

  tags = {
    Name    = var.domain_name
    Purpose = "cloudfront-viewer-certificate"
  }
}

locals {
  certificate_validation = local.custom_domain ? one(aws_acm_certificate.site[0].domain_validation_options) : null
}

resource "aws_route53_record" "site_certificate_validation" {
  count   = local.custom_domain ? 1 : 0
  zone_id = data.aws_route53_zone.primary[0].zone_id
  name    = local.certificate_validation.resource_record_name
  type    = local.certificate_validation.resource_record_type
  records = [local.certificate_validation.resource_record_value]
  ttl     = 300
}

resource "aws_acm_certificate_validation" "site" {
  count                   = local.custom_domain ? 1 : 0
  provider                = aws.us_east_1
  certificate_arn         = aws_acm_certificate.site[0].arn
  validation_record_fqdns = [aws_route53_record.site_certificate_validation[0].fqdn]
}

resource "aws_s3_bucket" "site" { # NOSONAR private bucket behind CloudFront; public build only
  bucket = local.bucket_name

  tags = {
    Name    = local.bucket_name
    Purpose = "telegram-mini-app"
  }

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_s3_bucket_ownership_controls" "site" {
  bucket = aws_s3_bucket.site.id

  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_public_access_block" "site" {
  bucket = aws_s3_bucket.site.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "site" {
  bucket = aws_s3_bucket.site.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_cloudfront_origin_access_control" "site" {
  name                              = "spawnpoint-web"
  description                       = "CloudFront-only access to the Spawnpoint Mini App origin"
  origin_access_control_origin_type = "s3"
  signing_behavior                  = "always"
  signing_protocol                  = "sigv4"
}

resource "aws_cloudfront_response_headers_policy" "site" {
  name    = "spawnpoint-web-security"
  comment = "Browser security headers compatible with Telegram Login popups"

  custom_headers_config {
    items {
      header   = "Cross-Origin-Opener-Policy"
      value    = "same-origin-allow-popups"
      override = true
    }
  }

  security_headers_config {
    content_type_options {
      override = true
    }

    frame_options {
      frame_option = "SAMEORIGIN"
      override     = false
    }

    referrer_policy {
      referrer_policy = "strict-origin-when-cross-origin"
      override        = false
    }

    strict_transport_security {
      access_control_max_age_sec = 31536000
      include_subdomains         = false
      override                   = false
      preload                    = false
    }

    xss_protection {
      mode_block = true
      override   = false
      protection = true
    }
  }
}

resource "aws_cloudfront_distribution" "site" { # NOSONAR public static build; logs would only collect visitor IPs
  enabled             = true
  is_ipv6_enabled     = true
  default_root_object = "index.html"
  comment             = "Spawnpoint Telegram Mini App"
  price_class         = "PriceClass_100"
  http_version        = "http2and3"
  aliases             = local.custom_domain ? [var.domain_name] : []

  origin {
    domain_name              = aws_s3_bucket.site.bucket_regional_domain_name
    origin_id                = local.origin_id
    origin_access_control_id = aws_cloudfront_origin_access_control.site.id
  }

  dynamic "origin" {
    for_each = local.api_origin ? [var.api_origin_host] : []
    content {
      domain_name = origin.value
      origin_id   = local.api_origin_id

      custom_origin_config {
        http_port              = 80
        https_port             = 443
        origin_protocol_policy = "https-only"
        origin_ssl_protocols   = ["TLSv1.2"]
      }
    }
  }

  # Nothing of the API is cached, and the viewer's own Host never reaches API Gateway.
  dynamic "ordered_cache_behavior" {
    for_each = local.api_origin ? local.api_path_patterns : []
    content {
      path_pattern             = ordered_cache_behavior.value
      target_origin_id         = local.api_origin_id
      viewer_protocol_policy   = "https-only"
      allowed_methods          = ["GET", "HEAD", "OPTIONS", "PUT", "POST", "PATCH", "DELETE"]
      cached_methods           = ["GET", "HEAD"]
      compress                 = true
      cache_policy_id          = data.aws_cloudfront_cache_policy.caching_disabled.id
      origin_request_policy_id = data.aws_cloudfront_origin_request_policy.all_viewer_except_host.id
    }
  }

  default_cache_behavior {
    target_origin_id           = local.origin_id
    viewer_protocol_policy     = "redirect-to-https"
    allowed_methods            = ["GET", "HEAD", "OPTIONS"]
    cached_methods             = ["GET", "HEAD"]
    compress                   = true
    cache_policy_id            = data.aws_cloudfront_cache_policy.caching_optimized.id
    response_headers_policy_id = aws_cloudfront_response_headers_policy.site.id
  }

  # The panel routes in the URL fragment, so a missing object needs no fallback once the API shares this
  # distribution; a distribution-wide fallback would turn the API's own 403 and 404 into index.html.
  dynamic "custom_error_response" {
    for_each = local.api_origin ? [] : [403, 404]
    content {
      error_code            = custom_error_response.value
      response_code         = 200
      response_page_path    = "/index.html"
      error_caching_min_ttl = 0
    }
  }

  restrictions {
    geo_restriction {
      restriction_type = "none"
    }
  }

  viewer_certificate {
    acm_certificate_arn            = local.custom_domain ? aws_acm_certificate_validation.site[0].certificate_arn : null
    cloudfront_default_certificate = local.custom_domain ? null : true
    minimum_protocol_version       = local.custom_domain ? "TLSv1.2_2021" : "TLSv1"
    ssl_support_method             = local.custom_domain ? "sni-only" : null
  }

  tags = {
    Name    = "spawnpoint-web"
    Purpose = "telegram-mini-app"
  }
}

resource "aws_route53_record" "site_ipv4" {
  count   = local.custom_domain ? 1 : 0
  zone_id = data.aws_route53_zone.primary[0].zone_id
  name    = var.domain_name
  type    = "A"

  alias {
    name                   = aws_cloudfront_distribution.site.domain_name
    zone_id                = aws_cloudfront_distribution.site.hosted_zone_id
    evaluate_target_health = false
  }
}

resource "aws_route53_record" "site_ipv6" {
  count   = local.custom_domain ? 1 : 0
  zone_id = data.aws_route53_zone.primary[0].zone_id
  name    = var.domain_name
  type    = "AAAA"

  alias {
    name                   = aws_cloudfront_distribution.site.domain_name
    zone_id                = aws_cloudfront_distribution.site.hosted_zone_id
    evaluate_target_health = false
  }
}

data "aws_iam_policy_document" "site" {
  statement {
    sid     = "DenyInsecureTransport"
    effect  = "Deny"
    actions = ["s3:*"]

    resources = [
      aws_s3_bucket.site.arn,
      "${aws_s3_bucket.site.arn}/*",
    ]

    principals {
      type        = "*"
      identifiers = ["*"]
    }

    condition {
      test     = "Bool"
      variable = "aws:SecureTransport"
      values   = ["false"]
    }
  }

  statement {
    sid       = "AllowCloudFrontReadOnly"
    effect    = "Allow"
    actions   = ["s3:GetObject"]
    resources = ["${aws_s3_bucket.site.arn}/*"]

    principals {
      type        = "Service"
      identifiers = ["cloudfront.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "AWS:SourceArn"
      values   = [aws_cloudfront_distribution.site.arn]
    }
  }
}

resource "aws_s3_bucket_policy" "site" {
  bucket = aws_s3_bucket.site.id
  policy = data.aws_iam_policy_document.site.json

  depends_on = [aws_s3_bucket_public_access_block.site]
}
