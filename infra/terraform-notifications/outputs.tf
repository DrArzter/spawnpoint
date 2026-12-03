output "notifications_table_name" {
  description = "Events and inboxes of the notification router (ADR-0113)."
  value       = aws_dynamodb_table.notifications.name
}

output "notifications_table_stream_arn" {
  description = "The stream the panel's reload follows."
  value       = aws_dynamodb_table.notifications.stream_arn
}
