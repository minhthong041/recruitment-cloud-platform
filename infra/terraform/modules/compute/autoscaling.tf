# Số task của cả 4 service do Application Auto Scaling giữ trong khoảng [min, max]; Terraform không đặt desired_count nữa.
# Đổi min/max là AWS tự đưa số task về trong khoảng mới, nên tắt service = đặt cả hai về 0.

locals {
  # Chỉ hai service chịu tải khi load test được tăng task. Service còn lại giữ cố định ở mức tối thiểu.
  autoscaled_services = toset(["job", "application"])

  task_capacity = {
    for key in keys(local.services) : key => {
      min = var.services_enabled ? var.autoscaling_min_capacity : 0
      max = !var.services_enabled ? 0 : (
        contains(local.autoscaled_services, key) ? var.autoscaling_max_capacity : var.autoscaling_min_capacity
      )
    }
  }
}

resource "aws_appautoscaling_target" "service" {
  for_each = local.task_capacity

  service_namespace  = "ecs"
  scalable_dimension = "ecs:service:DesiredCount"
  resource_id        = "service/${aws_ecs_cluster.main.name}/${aws_ecs_service.service[each.key].name}"
  min_capacity       = each.value.min
  max_capacity       = each.value.max
}

resource "aws_appautoscaling_policy" "cpu" {
  for_each = local.autoscaled_services

  name               = "${var.project_name}-${each.key}-service-cpu-target"
  policy_type        = "TargetTrackingScaling"
  service_namespace  = aws_appautoscaling_target.service[each.key].service_namespace
  scalable_dimension = aws_appautoscaling_target.service[each.key].scalable_dimension
  resource_id        = aws_appautoscaling_target.service[each.key].resource_id

  target_tracking_scaling_policy_configuration {
    target_value       = var.autoscaling_cpu_target
    scale_out_cooldown = 60
    scale_in_cooldown  = 120

    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageCPUUtilization"
    }
  }
}
