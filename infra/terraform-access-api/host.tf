# Operating a host from the panel (ADR-0126). One SSM document runs one script,
# host-action.sh, and nothing else. No parameter carries free text: the action
# is one of four words, and the world, slot and diagnostics key are held to
# patterns that admit no quote, space or shell metacharacter. The document is
# sent like the console's, to Spawnpoint's own hosts only (console.tf).

resource "aws_ssm_document" "host" {
  name            = "spawnpoint-host"
  document_type   = "Command"
  document_format = "JSON"

  content = jsonencode({
    schemaVersion = "2.2"
    description   = "Run one fixed action on a Spawnpoint host (ADR-0126)."
    parameters = {
      action = {
        type           = "String"
        description    = "The action to run."
        allowedPattern = "^(report|restart-game|free-disk|diagnostics)$"
      }
      worldId = {
        type           = "String"
        description    = "For restart-game: the world whose game restarts."
        default        = ""
        allowedPattern = "^([a-z0-9][a-z0-9-]{0,31})?$"
      }
      slot = {
        type           = "String"
        description    = "For restart-game: the session's slot; empty for a session that was not placed."
        default        = ""
        allowedPattern = "^([0-9]{1,3})?$"
      }
      diagnosticsKey = {
        type           = "String"
        description    = "For diagnostics: the backup-bucket key the archive goes to."
        default        = ""
        allowedPattern = "^(diagnostics/i-[0-9a-f]{8,32}/[0-9A-Za-z-]{1,64}\\.tar\\.gz)?$"
      }
    }
    mainSteps = [{
      action = "aws:runShellScript"
      name   = "host"
      inputs = {
        # A restart waits for the game's own grace period, up to 180 seconds.
        timeoutSeconds = "600"
        runCommand = [
          "script=/srv/spawnpoint/app/server/scripts/host-action.sh",
          "[ -x \"$script\" ] || { echo 'This host has no host action script yet. Update its checkout.'; exit 9; }",
          "HOST_ACTION='{{ action }}' WORLD_ID='{{ worldId }}' SPAWNPOINT_SLOT='{{ slot }}' DIAGNOSTICS_KEY='{{ diagnosticsKey }}' \"$script\"",
        ]
      }
    }]
  })

  tags = {
    Name    = "spawnpoint-host"
    Purpose = "host-actions"
  }
}

data "aws_iam_policy_document" "access_api_host" {
  # A diagnostics archive, for host.operate only: the handler checks the key is
  # the host's own and presigns this read for fifteen minutes.
  statement {
    sid       = "DownloadHostDiagnostics"
    actions   = ["s3:GetObject"]
    resources = ["${data.aws_s3_bucket.backups.arn}/diagnostics/*"]
  }

  # Close or open a host (ADR-0126): the host records only, never a lifecycle record.
  statement {
    sid       = "WriteHostRecords"
    actions   = ["dynamodb:PutItem"]
    resources = [data.aws_dynamodb_table.lifecycle.arn]

    condition {
      test     = "ForAllValues:StringLike"
      variable = "dynamodb:LeadingKeys"
      values   = ["host#*"]
    }
  }
}

resource "aws_iam_role_policy" "access_api_host" {
  name   = "spawnpoint-access-api-host"
  role   = aws_iam_role.access_api.id
  policy = data.aws_iam_policy_document.access_api_host.json
}
