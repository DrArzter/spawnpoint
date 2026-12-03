variable "aws_region" {
  description = "Region containing the static site origin."
  type        = string
  default     = "eu-central-1"
}

variable "aws_profile" {
  description = "Shared AWS CLI profile used locally; never a credential value."
  type        = string
  default     = "spawnpoint"
}

variable "domain_name" {
  description = "Public hostname of the panel; its delegated Route 53 zone must already exist. Empty serves the panel at the distribution's own address."
  type        = string
  default     = ""

  validation {
    condition     = var.domain_name == "" || var.domain_name == trimsuffix(lower(var.domain_name), ".") && can(regex("^[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?)+$", var.domain_name))
    error_message = "domain_name must be a lowercase fully qualified domain name without a trailing dot."
  }
}

variable "api_origin_host" {
  description = "The access API's execute-api hostname, served under this distribution's API paths; empty keeps the API on its own address."
  type        = string
  default     = ""

  validation {
    condition     = var.api_origin_host == "" || can(regex("^[a-z0-9]+\\.execute-api\\.[a-z0-9-]+\\.amazonaws\\.com$", var.api_origin_host))
    error_message = "api_origin_host must be empty or an execute-api hostname without scheme or path."
  }
}
