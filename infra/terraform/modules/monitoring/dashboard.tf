data "aws_region" "current" {}

locals {
  region = data.aws_region.current.region

  # Lưới rộng 24 cột: hàng 1 trạng thái alarm, hàng 2 API Gateway, hàng 3 ECS, hàng 4 RDS, hàng 5 SQS và Lambda.
  # Mỗi biểu đồ dùng chu kỳ 1 phút để xem được diễn biến khi load test.
  metric_widgets = [
    {
      title = "API: số request", x = 0, y = 3, width = 8, stat = "Sum"
      metrics = [
        ["AWS/ApiGateway", "Count", "ApiId", var.api_id, { label = "Request" }],
      ]
    },
    {
      title = "API: lỗi 4xx và 5xx", x = 8, y = 3, width = 8, stat = "Sum"
      metrics = [
        ["AWS/ApiGateway", "4xx", "ApiId", var.api_id, { label = "4xx", color = "#ff7f0e" }],
        ["AWS/ApiGateway", "5xx", "ApiId", var.api_id, { label = "5xx", color = "#d62728" }],
      ]
    },
    {
      title = "API: độ trễ (ms)", x = 16, y = 3, width = 8, stat = "p95"
      metrics = [
        ["AWS/ApiGateway", "Latency", "ApiId", var.api_id, { label = "p50", stat = "p50" }],
        ["AWS/ApiGateway", "Latency", "ApiId", var.api_id, { label = "p95", stat = "p95" }],
      ]
    },
    {
      title = "ECS: CPU (%)", x = 0, y = 9, width = 8, stat = "Average"
      metrics = [for s in var.ecs_service_names :
        ["AWS/ECS", "CPUUtilization", "ClusterName", var.ecs_cluster_name, "ServiceName", s, { label = s }]
      ]
    },
    {
      title = "ECS: bộ nhớ (%)", x = 8, y = 9, width = 8, stat = "Average"
      metrics = [for s in var.ecs_service_names :
        ["AWS/ECS", "MemoryUtilization", "ClusterName", var.ecs_cluster_name, "ServiceName", s, { label = s }]
      ]
    },
    {
      title = "ECS: số task", x = 16, y = 9, width = 8, stat = "Maximum"
      metrics = [for s in var.ecs_service_names :
        ["AWS/ECS", "LiveTaskCount", "ClusterName", var.ecs_cluster_name, "ServiceName", s, { label = s }]
      ]
    },
    {
      title = "RDS: CPU (%)", x = 0, y = 15, width = 12, stat = "Average"
      metrics = [
        ["AWS/RDS", "CPUUtilization", "DBInstanceIdentifier", var.rds_instance_identifier, { label = "CPU" }],
      ]
    },
    {
      title = "RDS: số kết nối", x = 12, y = 15, width = 12, stat = "Maximum"
      metrics = [
        ["AWS/RDS", "DatabaseConnections", "DBInstanceIdentifier", var.rds_instance_identifier, { label = "Kết nối" }],
      ]
    },
    {
      title = "SQS: message đang chờ", x = 0, y = 21, width = 8, stat = "Maximum"
      metrics = [
        ["AWS/SQS", "ApproximateNumberOfMessagesVisible", "QueueName", var.queue_name, { label = "Hàng đợi chính" }],
        ["AWS/SQS", "ApproximateNumberOfMessagesVisible", "QueueName", var.dlq_name, { label = "DLQ", color = "#d62728" }],
      ]
    },
    {
      title = "Lambda: số lần chạy", x = 8, y = 21, width = 8, stat = "Sum"
      metrics = [for name in var.lambda_function_names :
        ["AWS/Lambda", "Invocations", "FunctionName", name, { label = name }]
      ]
    },
    # Message hỏng không hiện ở đây: consumer báo lỗi từng message (ReportBatchItemFailures) nên lần chạy vẫn tính là
    # thành công. Xem message hỏng ở DLQ.
    {
      title = "Lambda: lỗi và bị giới hạn", x = 16, y = 21, width = 8, stat = "Sum"
      metrics = concat(
        [for name in var.lambda_function_names : ["AWS/Lambda", "Errors", "FunctionName", name, { label = "${name} lỗi" }]],
        [for name in var.lambda_function_names : ["AWS/Lambda", "Throttles", "FunctionName", name, { label = "${name} bị giới hạn" }]],
      )
    },
  ]
}

resource "aws_cloudwatch_dashboard" "main" {
  dashboard_name = var.project_name

  dashboard_body = jsonencode({
    widgets = concat(
      [
        {
          type = "alarm", x = 0, y = 0, width = 24, height = 3
          properties = {
            title = "Trạng thái cảnh báo"
            alarms = concat(
              [
                aws_cloudwatch_metric_alarm.api_5xx.arn,
                aws_cloudwatch_metric_alarm.api_latency.arn,
                aws_cloudwatch_metric_alarm.dlq.arn,
              ],
              [for a in aws_cloudwatch_metric_alarm.ecs_cpu : a.arn],
            )
          }
        },
      ],
      [for w in local.metric_widgets : {
        type = "metric", x = w.x, y = w.y, width = w.width, height = 6
        properties = {
          title   = w.title
          region  = local.region
          view    = "timeSeries"
          period  = 60
          stat    = w.stat
          metrics = w.metrics
          yAxis   = { left = { min = 0 } }
        }
      }],
    )
  })
}
