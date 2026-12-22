variable "dns_zone_name" {
  description = "Spawnpoint's delegated DNS zone; empty for a panel without a domain of its own. Spawnpoint identities change records only under it."
  type        = string
  default     = ""

  validation {
    condition     = var.dns_zone_name == "" || can(regex("^[a-z0-9-]+(\\.[a-z0-9-]+)+$", var.dns_zone_name))
    error_message = "dns_zone_name must be empty or a lower-case domain name without a trailing dot."
  }
}
