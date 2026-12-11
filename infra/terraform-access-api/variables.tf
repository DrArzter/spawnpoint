variable "aws_region" {
  description = "Region containing the Spawnpoint control plane."
  type        = string
  default     = "eu-central-1"
}

variable "aws_profile" {
  description = "Shared AWS CLI profile used locally; never a credential value."
  type        = string
  default     = "spawnpoint"
}

variable "release_refs_table_name" {
  description = "DynamoDB table holding the state of content-addressed releases (ADR-0080); owned by ../terraform-storage."
  type        = string
  default     = "spawnpoint-release-refs"

  validation {
    condition     = can(regex("^[A-Za-z0-9_.-]{3,255}$", var.release_refs_table_name))
    error_message = "release_refs_table_name must be a valid DynamoDB table name."
  }
}

variable "control_plane_view_table_name" {
  description = "DynamoDB table containing the rebuildable dashboard projection."
  type        = string
  default     = "spawnpoint-control-plane-view"

  validation {
    condition     = can(regex("^[A-Za-z0-9_.-]{3,255}$", var.control_plane_view_table_name))
    error_message = "control_plane_view_table_name must be a valid DynamoDB table name."
  }
}

variable "panel_url" {
  description = "HTTPS origin hosting the Telegram Login Widget and calling the access API."
  type        = string

  validation {
    condition     = can(regex("^https://[^/]+/?$", var.panel_url))
    error_message = "panel_url must be one HTTPS origin with no path, query or fragment."
  }
}

variable "legacy_panel_url" {
  description = "Optional previous panel origin kept temporarily during a zero-downtime hostname migration."
  type        = string
  default     = null
  nullable    = true

  validation {
    condition     = var.legacy_panel_url == null || var.legacy_panel_url == "" || can(regex("^https://[^/]+/?$", var.legacy_panel_url))
    error_message = "legacy_panel_url must be null, empty or one HTTPS origin with no path, query or fragment."
  }
}

variable "api_domain_name" {
  description = "Optional HTTPS hostname for the access API. Set together with dns_zone_name; null keeps the execute-api endpoint for self-hosting."
  type        = string
  default     = null
  nullable    = true

  validation {
    condition     = var.api_domain_name == null || var.api_domain_name == "" || can(regex("^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$", var.api_domain_name))
    error_message = "api_domain_name must be null or a hostname without scheme, path, query or fragment."
  }
}

variable "api_behind_panel" {
  description = "True when the panel's CloudFront distribution serves this API under the panel's own origin (ADR-0112); set without api_domain_name."
  type        = bool
  default     = false

  validation {
    condition     = !var.api_behind_panel || var.api_domain_name == null || var.api_domain_name == ""
    error_message = "api_behind_panel serves the API at the panel's address, so it takes no api_domain_name."
  }
}

variable "dns_zone_name" {
  description = "Optional existing Route53 public zone containing api_domain_name. Set together with api_domain_name."
  type        = string
  default     = null
  nullable    = true

  validation {
    condition     = var.dns_zone_name == null || var.dns_zone_name == "" || can(regex("^[a-z0-9](?:[a-z0-9.-]*[a-z0-9])?$", var.dns_zone_name))
    error_message = "dns_zone_name must be null or a DNS zone name without scheme or path."
  }
}

check "custom_api_domain_configuration" {
  assert {
    condition     = (var.api_domain_name != null && var.api_domain_name != "") == (var.dns_zone_name != null && var.dns_zone_name != "")
    error_message = "api_domain_name and dns_zone_name must either both be set or both be null."
  }

  assert {
    condition = (
      var.api_domain_name == null || var.api_domain_name == "" ||
      var.dns_zone_name == null || var.dns_zone_name == "" ||
      var.api_domain_name == var.dns_zone_name || endswith(var.api_domain_name, ".${var.dns_zone_name}")
    )
    error_message = "api_domain_name must be inside dns_zone_name."
  }
}

variable "bootstrap_owner_telegram_id" {
  description = "Exact Telegram user id allowed to atomically claim the first Owner. Empty lets no Telegram account claim it, for an installation without Telegram."
  type        = string
  default     = ""
  sensitive   = true

  validation {
    condition     = var.bootstrap_owner_telegram_id == "" || can(regex("^[1-9][0-9]{4,19}$", var.bootstrap_owner_telegram_id))
    error_message = "bootstrap_owner_telegram_id must be empty or an explicitly selected numeric Telegram user id."
  }
}

variable "telegram_oidc_client_id" {
  description = "Public Telegram Login OIDC client ID issued by BotFather; empty keeps browser OIDC disabled for self-hosted deployments."
  type        = string
  default     = ""

  validation {
    condition     = var.telegram_oidc_client_id == "" || can(regex("^[1-9][0-9]+$", var.telegram_oidc_client_id))
    error_message = "telegram_oidc_client_id must be empty or the numeric Client ID issued by BotFather."
  }
}

variable "google_oidc_client_id" {
  description = "Public Google OAuth client ID (Web application) for Sign in with Google; empty keeps Google sign-in off and its routes undeployed."
  type        = string
  default     = ""

  validation {
    condition     = var.google_oidc_client_id == "" || can(regex("^[A-Za-z0-9-]+\\.apps\\.googleusercontent\\.com$", var.google_oidc_client_id))
    error_message = "google_oidc_client_id must be empty or a client ID ending in .apps.googleusercontent.com from the Google Cloud console."
  }
}

variable "password_login_enabled" {
  description = "Offer sign-in for existing email-and-password credentials beside Telegram (ADR-0055)."
  type        = bool
  default     = true
}

variable "password_registration_enabled" {
  description = "Allow anonymous visitors to create email-and-password credentials. Keep off except during an intentional registration window or behind an invitation flow."
  type        = bool
  default     = false
}

variable "email_delivery_provider" {
  description = "Transactional email adapter used for verification and password recovery. `ses` sends through Amazon SES in this account and is what the deploy workflows choose when the repository sets nothing; `resend` uses the Resend HTTP API; `none` keeps email-dependent flows unavailable."
  type        = string
  default     = "none"

  validation {
    condition     = contains(["none", "resend", "ses"], var.email_delivery_provider)
    error_message = "email_delivery_provider must be none, resend or ses."
  }
}

variable "resend_api_key_parameter" {
  description = "SecureString parameter containing the Resend API key when email_delivery_provider is resend."
  type        = string
  default     = "/spawnpoint/email/resend-api-key"

  validation {
    condition     = can(regex("^/spawnpoint/email/[A-Za-z0-9_.-]+$", var.resend_api_key_parameter))
    error_message = "resend_api_key_parameter must stay below /spawnpoint/email/."
  }
}

variable "email_from" {
  description = "Transactional sender, for example `Spawnpoint <auth@example.dev>`. Required for Resend and SES. With SES, its domain becomes an SES identity, signed with DKIM records in dns_zone_name when the domain is inside that zone."
  type        = string
  default     = ""

  validation {
    condition     = var.email_delivery_provider == "none" || can(regex("^[^\r\n<>]+ <[^@[:space:]]+@[^@[:space:]]+\\.[^@[:space:]]+>$", var.email_from))
    error_message = "email_from must be a display name and email address from a verified sending domain."
  }
}

variable "email_reply_to" {
  description = "Optional reply-to address for transactional authentication mail."
  type        = string
  default     = ""

  validation {
    condition     = var.email_reply_to == "" || can(regex("^[^@[:space:]]+@[^@[:space:]]+\\.[^@[:space:]]+$", var.email_reply_to))
    error_message = "email_reply_to must be empty or one email address."
  }
}

check "email_delivery_configuration" {
  assert {
    condition = (
      var.email_delivery_provider == "none" ||
      (var.email_delivery_provider == "ses" && trimspace(var.email_from) != "") ||
      (startswith(var.resend_api_key_parameter, "/") && trimspace(var.email_from) != "")
    )
    error_message = "Email delivery requires a non-empty email_from, and Resend also an absolute resend_api_key_parameter."
  }
}

variable "password_auth_throttling_burst_limit" {
  description = "Short burst allowed separately on each public password-auth route."
  type        = number
  default     = 5

  validation {
    condition     = var.password_auth_throttling_burst_limit >= 1 && floor(var.password_auth_throttling_burst_limit) == var.password_auth_throttling_burst_limit
    error_message = "password_auth_throttling_burst_limit must be a positive integer."
  }
}

variable "password_auth_throttling_rate_limit" {
  description = "Steady requests per second allowed separately on each public password-auth route."
  type        = number
  default     = 2

  validation {
    condition     = var.password_auth_throttling_rate_limit > 0
    error_message = "password_auth_throttling_rate_limit must be positive."
  }
}

variable "bot_token_parameter" {
  description = "Existing SecureString parameter containing the Telegram bot token used to verify login signatures."
  type        = string
  default     = "/spawnpoint/bot/token"
}

variable "session_signing_secret_parameter" {
  description = "Existing SecureString parameter containing the provider-neutral Spawnpoint access-token signing secret."
  type        = string
}

variable "connection_host" {
  description = "Host part of every world's address — the overlay IPv4 address this deployment publishes. Each game's port completes it."
  type        = string
  default     = "172.29.23.24"

  validation {
    condition     = can(cidrhost("${var.connection_host}/32", 0))
    error_message = "connection_host must be an IPv4 address without a port; the game catalog appends each game's port."
  }
}

variable "placement" {
  description = "How a start chooses its host (ADR-0054): `single` starts the configured instance; `shared` registers it before placement; `fleet` considers only ephemeral launched hosts so portable worlds scale to zero."
  type        = string
  default     = "single"

  validation {
    condition     = contains(["single", "shared", "fleet"], var.placement)
    error_message = "placement must be single, shared or fleet."
  }
}

variable "game_dns_suffix" {
  description = "Optional Route 53 suffix for public world addresses; empty keeps the DNS choice unavailable in the panel."
  type        = string
  default     = ""
}

variable "launch" {
  description = "Whether a session nothing has room for may launch a host from the fleet template (ADR-0054, phase 12). `disabled` refuses and cancels the session; `enabled` creates an instant EC2 Fleet for the footprint's requirements."
  type        = string
  default     = "disabled"

  validation {
    condition     = contains(["disabled", "enabled"], var.launch)
    error_message = "launch must be disabled or enabled."
  }
}

variable "app_commit" {
  description = "The commit of this repository a host checks out into its app directory: a launched host through its AppCommit tag, a running host through the /spawnpoint/host/app-commit parameter before each session (ADR-0067). `main` follows the branch; the deploy pipeline pins the tested commit."
  type        = string
  default     = "main"

  # The host refuses a value git could read as an option, so this does too.
  validation {
    condition     = can(regex("^[A-Za-z0-9][A-Za-z0-9._/-]{0,119}$", var.app_commit))
    error_message = "app_commit must be a commit hash or a ref name that starts with a letter or digit."
  }
}

variable "assistant_enabled" {
  description = "Whether owners may ask an AI model to explain a world's log (ADR-0094). Off by default: each answer is paid for by this account through Amazon Bedrock."
  type        = bool
  default     = false
}

variable "assistant_monthly_cap_usd" {
  description = "The most the log assistant may spend in one UTC month, in US dollars, estimated from token counts and assistant_prices (ADR-0094). The cap is checked before each question, so one answer may pass it."
  type        = number
  default     = 5

  validation {
    condition     = var.assistant_monthly_cap_usd > 0 && var.assistant_monthly_cap_usd <= 100
    error_message = "assistant_monthly_cap_usd must be more than 0 and at most 100."
  }
}

variable "assistant_haiku_model_id" {
  description = "The Bedrock inference profile the assistant's Haiku choice calls. An EU profile keeps the log in the EU."
  type        = string
  default     = "eu.anthropic.claude-haiku-5-5"

  validation {
    condition     = can(regex("^eu\\.anthropic\\.[a-z0-9.-]+$", var.assistant_haiku_model_id))
    error_message = "assistant_haiku_model_id must be an EU Anthropic inference profile id."
  }
}

variable "assistant_sonnet_model_id" {
  description = "The Bedrock inference profile the assistant's Sonnet choice calls. An EU profile keeps the log in the EU."
  type        = string
  default     = "eu.anthropic.claude-sonnet-5-5"

  validation {
    condition     = can(regex("^eu\\.anthropic\\.[a-z0-9.-]+$", var.assistant_sonnet_model_id))
    error_message = "assistant_sonnet_model_id must be an EU Anthropic inference profile id."
  }
}

variable "assistant_prices" {
  description = "Each assistant model's price in US dollars per million input and output tokens, for the monthly cap's estimate. The defaults are the regional (EU profile) rates in the Bedrock Marketplace offers accepted on 2026-11-24, 10% above the global rates."
  type = object({
    haiku  = object({ input = number, output = number })
    sonnet = object({ input = number, output = number })
  })
  default = {
    haiku  = { input = 0.11, output = 0.55 }
    sonnet = { input = 2.2, output = 11 }
  }
}

variable "session_volume" {
  description = "ADR-0102: whether fleet sessions keep their world on a session volume. The panel offers the Spot choice only while this and spot are both enabled."
  type        = string
  default     = "disabled"

  validation {
    condition     = contains(["disabled", "enabled"], var.session_volume)
    error_message = "session_volume must be disabled or enabled."
  }
}

variable "spot" {
  description = "ADR-0102: whether a cold session of a game that declares Spot may launch on Spot. The panel shows each fleet world's Spot or On-Demand choice only while enabled."
  type        = string
  default     = "disabled"

  validation {
    condition     = contains(["disabled", "enabled"], var.spot)
    error_message = "spot must be disabled or enabled."
  }
}

variable "spend_budget_name" {
  description = "ADR-0124: the AWS budget whose limit the panel's spend card shows. The name infra/terraform-guardrails gives its monthly budget; a name no budget has shows no limit."
  type        = string
  default     = "20$/Month"

  validation {
    condition     = length(var.spend_budget_name) > 0 && length(var.spend_budget_name) <= 100
    error_message = "spend_budget_name must be 1 to 100 characters."
  }
}
