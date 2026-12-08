# S3 server access logs for the buckets that hold state, worlds and releases:
# who read or wrote which object, kept 90 days. Delivered by the S3 logging
# service under a bucket policy, as an owner-enforced bucket takes no ACL.

locals {
  access_log_bucket_name = "spawnpoint-access-logs-${data.aws_caller_identity.current.account_id}"
  state_bucket_name      = "spawnpoint-tfstate-${data.aws_caller_identity.current.account_id}"

  # Each source bucket writes under its own prefix.
  logged_buckets = {
    backups  = local.backup_bucket_name
    releases = local.release_bucket_name
    tfstate  = local.state_bucket_name
  }
}

resource "aws_s3_bucket" "access_logs" { # NOSONAR no access logs of its own: a log bucket that logs itself writes a record for every record it receives
  bucket = local.access_log_bucket_name

  tags = {
    Name    = local.access_log_bucket_name
    Purpose = "s3-access-logs"
  }

  lifecycle {
    prevent_destroy = true
  }
}

resource "aws_s3_bucket_ownership_controls" "access_logs" {
  bucket = aws_s3_bucket.access_logs.id

  rule {
    object_ownership = "BucketOwnerEnforced"
  }
}

resource "aws_s3_bucket_public_access_block" "access_logs" {
  bucket = aws_s3_bucket.access_logs.id

  block_public_acls       = true
  block_public_policy     = true
  ignore_public_acls      = true
  restrict_public_buckets = true
}

resource "aws_s3_bucket_server_side_encryption_configuration" "access_logs" {
  bucket = aws_s3_bucket.access_logs.id

  rule {
    apply_server_side_encryption_by_default {
      sse_algorithm = "AES256"
    }
  }
}

resource "aws_s3_bucket_lifecycle_configuration" "access_logs" {
  bucket = aws_s3_bucket.access_logs.id

  rule {
    id     = "expire-access-logs"
    status = "Enabled"

    filter {}

    expiration {
      days = 90
    }
  }
}

data "aws_iam_policy_document" "access_logs_bucket" {
  statement {
    sid     = "DenyInsecureTransport"
    effect  = "Deny"
    actions = ["s3:*"]

    resources = [
      aws_s3_bucket.access_logs.arn,
      "${aws_s3_bucket.access_logs.arn}/*",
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
    sid       = "S3LogDeliveryFromOurBuckets"
    effect    = "Allow"
    actions   = ["s3:PutObject"]
    resources = ["${aws_s3_bucket.access_logs.arn}/*"]

    principals {
      type        = "Service"
      identifiers = ["logging.s3.amazonaws.com"]
    }

    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [data.aws_caller_identity.current.account_id]
    }

    condition {
      test     = "ArnLike"
      variable = "aws:SourceArn"
      values   = [for name in values(local.logged_buckets) : "arn:aws:s3:::${name}"]
    }
  }
}

resource "aws_s3_bucket_policy" "access_logs" {
  bucket = aws_s3_bucket.access_logs.id
  policy = data.aws_iam_policy_document.access_logs_bucket.json

  depends_on = [aws_s3_bucket_public_access_block.access_logs]
}

resource "aws_s3_bucket_logging" "backups" {
  bucket        = aws_s3_bucket.backups.id
  target_bucket = aws_s3_bucket.access_logs.id
  target_prefix = "backups/"

  depends_on = [aws_s3_bucket_policy.access_logs]
}

resource "aws_s3_bucket_logging" "releases" {
  bucket        = aws_s3_bucket.releases.id
  target_bucket = aws_s3_bucket.access_logs.id
  target_prefix = "releases/"

  depends_on = [aws_s3_bucket_policy.access_logs]
}

# The state bucket belongs to ../terraform-bootstrap, which keeps local state
# and runs by hand; its logging lives here so the pipeline applies it.
resource "aws_s3_bucket_logging" "tfstate" {
  bucket        = local.state_bucket_name
  target_bucket = aws_s3_bucket.access_logs.id
  target_prefix = "tfstate/"

  depends_on = [aws_s3_bucket_policy.access_logs]
}
