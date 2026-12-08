# The topic, its policy and email subscription, the budget and the anomaly
# monitor and subscription were created by hand before this root existed
# (README, "Adopting the existing manual resources"). Imported once; Terraform
# then brings them to this root's values. Remove these blocks after the apply.

import {
  for_each = var.adopt_hand_made_resources ? { 0 = 0 } : {}
  to       = aws_sns_topic.alerts
  id       = "arn:aws:sns:${var.aws_region}:${data.aws_caller_identity.current.account_id}:spawnpoint-alert"
}

import {
  for_each = var.adopt_hand_made_resources ? { 0 = 0 } : {}
  to       = aws_sns_topic_policy.alerts
  id       = "arn:aws:sns:${var.aws_region}:${data.aws_caller_identity.current.account_id}:spawnpoint-alert"
}

import {
  for_each = var.adopt_hand_made_resources ? { 0 = 0 } : {}
  to       = aws_sns_topic_subscription.alerts_email
  id       = "arn:aws:sns:${var.aws_region}:${data.aws_caller_identity.current.account_id}:spawnpoint-alert:1e14f999-c981-4730-a790-eaa02b859441"
}

import {
  for_each = var.adopt_hand_made_resources ? { 0 = 0 } : {}
  to       = aws_budgets_budget.monthly
  id       = "${data.aws_caller_identity.current.account_id}:20$/Month"
}

import {
  for_each = var.adopt_hand_made_resources && var.enable_anomaly_detection ? { 0 = 0 } : {}
  to       = aws_ce_anomaly_monitor.services[each.value]
  id       = "arn:aws:ce::${data.aws_caller_identity.current.account_id}:anomalymonitor/56252a51-f78e-4289-90a4-46e1899ef9d9"
}

import {
  for_each = var.adopt_hand_made_resources && var.enable_anomaly_detection ? { 0 = 0 } : {}
  to       = aws_ce_anomaly_subscription.services[each.value]
  id       = "arn:aws:ce::${data.aws_caller_identity.current.account_id}:anomalysubscription/410146cf-533a-4dbc-a9a5-3fdc88742097"
}
