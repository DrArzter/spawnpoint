mock_provider "aws" {
  override_during = plan

  override_data {
    target = data.aws_caller_identity.current
    values = {
      account_id = "123456789012"
    }
  }

  override_data {
    target = data.aws_route53_zone.primary
    values = {
      zone_id = "Z00000000000000000000"
      name    = "spawnpoint.example.dev."
    }
  }

  override_data {
    target = data.aws_cloudfront_cache_policy.caching_optimized
    values = {
      id = "managed-cache-policy"
    }
  }

  override_data {
    target = data.aws_iam_policy_document.site
    values = {
      json = "{\"Version\":\"2012-10-17\",\"Statement\":[]}"
    }
  }

  override_resource {
    target = aws_cloudfront_distribution.site
    values = {
      domain_name    = "distribution.cloudfront.net"
      hosted_zone_id = "ZCLOUDFRONT"
    }
  }

  override_resource {
    target = aws_cloudfront_response_headers_policy.site
    values = {
      id = "spawnpoint-response-headers"
    }
  }
}

mock_provider "aws" {
  alias = "us_east_1"
}

run "private_origin_and_https_edge" {
  command = plan

  variables {
    domain_name = "spawnpoint.example.dev"
  }

  assert {
    condition = alltrue([
      aws_s3_bucket_public_access_block.site.block_public_acls,
      aws_s3_bucket_public_access_block.site.block_public_policy,
      aws_s3_bucket_public_access_block.site.ignore_public_acls,
      aws_s3_bucket_public_access_block.site.restrict_public_buckets,
    ])
    error_message = "The S3 origin must never become public."
  }

  assert {
    condition     = aws_cloudfront_origin_access_control.site.signing_behavior == "always"
    error_message = "CloudFront must sign every S3 origin request."
  }

  assert {
    condition     = aws_cloudfront_distribution.site.default_cache_behavior[0].viewer_protocol_policy == "redirect-to-https"
    error_message = "Telegram Mini Apps must be served over HTTPS."
  }

  assert {
    condition     = aws_cloudfront_distribution.site.price_class == "PriceClass_100"
    error_message = "The preview stays on the smallest CloudFront edge footprint."
  }

  assert {
    condition = (
      aws_cloudfront_distribution.site.default_cache_behavior[0].response_headers_policy_id == aws_cloudfront_response_headers_policy.site.id &&
      one(aws_cloudfront_response_headers_policy.site.custom_headers_config[0].items).header == "Cross-Origin-Opener-Policy" &&
      one(aws_cloudfront_response_headers_policy.site.custom_headers_config[0].items).value == "same-origin-allow-popups"
    )
    error_message = "Telegram Login popups require a permissive opener policy without dropping the site's security policy."
  }

  assert {
    condition     = aws_cloudfront_distribution.site.aliases == toset(["spawnpoint.example.dev"])
    error_message = "CloudFront must serve the externally configured panel hostname."
  }

  assert {
    condition = (
      aws_cloudfront_distribution.site.viewer_certificate[0].cloudfront_default_certificate == null &&
      aws_cloudfront_distribution.site.viewer_certificate[0].minimum_protocol_version == "TLSv1.2_2021" &&
      aws_cloudfront_distribution.site.viewer_certificate[0].ssl_support_method == "sni-only"
    )
    error_message = "The custom hostname must use the validated ACM certificate and modern viewer TLS."
  }

  assert {
    condition = (
      aws_route53_record.site_ipv4[0].name == "spawnpoint.example.dev" &&
      aws_route53_record.site_ipv6[0].name == "spawnpoint.example.dev" &&
      aws_route53_record.site_ipv4[0].alias[0].zone_id == "ZCLOUDFRONT" &&
      aws_route53_record.site_ipv6[0].alias[0].zone_id == "ZCLOUDFRONT"
    )
    error_message = "Both IP families must alias the panel hostname to the distribution without a hosted-zone constant."
  }

  assert {
    condition     = length(aws_cloudfront_distribution.site.custom_error_response) == 2 && length(aws_cloudfront_distribution.site.ordered_cache_behavior) == 0
    error_message = "A panel without the API origin keeps its index.html fallback and no API paths."
  }
}

run "no_domain_serves_the_panel_and_the_api_from_one_cloudfront_address" {
  command = plan

  variables {
    domain_name     = ""
    api_origin_host = "abc123.execute-api.eu-central-1.amazonaws.com"
  }

  assert {
    condition = (
      length(aws_acm_certificate.site) == 0 &&
      length(aws_route53_record.site_ipv4) == 0 &&
      length(aws_route53_record.site_ipv6) == 0 &&
      length(aws_cloudfront_distribution.site.aliases) == 0
    )
    error_message = "Without a domain nothing needs a certificate, a zone or an alias."
  }

  assert {
    condition     = aws_cloudfront_distribution.site.viewer_certificate[0].cloudfront_default_certificate == true
    error_message = "Without a domain the distribution serves its own address with CloudFront's certificate."
  }

  assert {
    condition = (
      length(aws_cloudfront_distribution.site.ordered_cache_behavior) == 14 &&
      alltrue([for behavior in aws_cloudfront_distribution.site.ordered_cache_behavior : behavior.target_origin_id == "spawnpoint-access-api" && behavior.viewer_protocol_policy == "https-only"])
    )
    error_message = "Every API path goes to the API origin over HTTPS only."
  }

  assert {
    condition     = length(aws_cloudfront_distribution.site.custom_error_response) == 0
    error_message = "The index.html fallback would rewrite the API's own 403 and 404."
  }

  assert {
    condition     = output.mini_app_url == "https://distribution.cloudfront.net/"
    error_message = "The panel address is the distribution's own address."
  }
}

run "an_api_origin_must_be_an_execute_api_host" {
  command = plan

  variables {
    domain_name     = ""
    api_origin_host = "https://example.com/api"
  }

  expect_failures = [var.api_origin_host]
}
