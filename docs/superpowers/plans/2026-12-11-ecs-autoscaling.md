# Việc 47: ECS Service Auto Scaling (CPU 60%)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** job-service và application-service tự tăng giảm từ 1 đến 3 task theo CPU 60%, và cả 4 service vẫn tắt được bằng một lệnh.

**Architecture:** Cả 4 service được đăng ký với Application Auto Scaling; AWS giữ số task trong khoảng min/max nên Terraform bỏ qua `desired_count`. Chỉ job và application có policy CPU và max 3; user và recommendation có min = max. Tắt service là đặt min = max = 0 cho cả 4.

**Tech Stack:** Terraform, provider AWS ~> 6.0, Application Auto Scaling, CloudWatch.

**Spec:** [Việc 47 trên Notion](https://app.notion.com/p/432c64988c948111872ee978c944d279)

**Nhánh:** `feat/infra-autoscaling` · **Người duyệt:** Thủy hoặc Lưu

## Global Constraints

- "job-service và application-service có target tracking CPU 60%, số task tối thiểu và tối đa đặt bằng biến".
- "vẫn đưa được về 0 task bằng một lệnh khi nghỉ".
- "terraform apply không ghi đè số task mà Auto Scaling đang đặt".
- "terraform plan đính kèm PR" (che account ID, API ID, email).
- Không commit `terraform.tfvars`, `backend.hcl`, `tfplan`. Mỗi lệnh `terraform apply`, `aws ... update`, `git push` cần người dùng đồng ý.

## Quyết định

| Vấn đề | Chọn | Lý do |
|---|---|---|
| Vì sao đăng ký cả 4 service | Cả 4 service dùng chung một resource `aws_ecs_service`, `ignore_changes` áp dụng cho cả 4 | Chỉ đăng ký 2 service thì user và recommendation không còn cách tắt bằng Terraform |
| Cách tắt | Biến mới `services_enabled`, bỏ `service_desired_count` | Một biến tắt cả 4; không phải nhớ đặt hai số về 0 |
| Tối đa 3 task | Cho phép đến 4, mặc định 3 | Mỗi task application mở tối đa 15 kết nối DB (pool mặc định 5 + 10), job khoảng 2. Ở 3 task: khoảng 53 kết nối, gần gấp đôi trong lúc deploy; `db.t4g.micro` chịu cỡ 100 |
| Biểu đồ số task | `AWS/ECS` `LiveTaskCount` | Miễn phí, không cần Container Insights; việc 48 cần số này |
| Cooldown | Tăng 60 giây, giảm 120 giây | Giảm còn phải chờ CPU thấp khoảng 15 phút, nên cooldown dài hơn không cần thiết |

## Review Focus

- `terraform.tfvars` của thành viên khác còn `service_desired_count = 0`: Terraform chỉ cảnh báo biến lạ rồi dùng mặc định `services_enabled = true`, tức là **bật cả 4 service**. Phải ghi rõ trong PR (Task 2).
- Số task đang khác min thì `plan` vẫn phải `No changes` (Task 3, bước 4).
- `autoscaling_min_capacity = 0` hoặc `autoscaling_max_capacity = 5`: validation phải chặn (Task 1, bước 5).
- Tắt service lúc đang có nhiều task: mọi service phải về 0 (Task 3, bước 6).
- Deploy qua GitHub Actions khi đang tắt: `update-service` không gửi `--desired-count`, số task vẫn phải là 0.

---

### Task 1: Code Terraform

**Files:**
- Create: `infra/terraform/modules/compute/autoscaling.tf`
- Modify: `infra/terraform/modules/compute/{services,variables}.tf`, `infra/terraform/{main,variables}.tf`, `infra/terraform/terraform.tfvars.example`, `infra/terraform/modules/monitoring/{dashboard,alarms}.tf`

**Interfaces:** Produces biến gốc `services_enabled` (bool, mặc định true), `autoscaling_min_capacity` (1), `autoscaling_max_capacity` (3).

- [x] **Bước 1:** Tạo nhánh từ `main` mới nhất: `git switch main; git pull; git switch -c feat/infra-autoscaling`

- [x] **Bước 2:** Tạo `modules/compute/autoscaling.tf`:

```hcl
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
```

- [x] **Bước 3:** Sửa module compute và biến.

`modules/compute/services.tf`:

```diff
@@ -136,7 +136,7 @@ resource "aws_ecs_service" "service" {
   name            = "${each.key}-service"
   cluster         = aws_ecs_cluster.main.id
   task_definition = aws_ecs_task_definition.service[each.key].arn
-  desired_count   = var.desired_count
+  desired_count   = local.task_capacity[each.key].min # chỉ dùng khi tạo service
 
   capacity_provider_strategy {
     capacity_provider = "FARGATE_SPOT"
@@ -198,7 +198,7 @@ resource "aws_ecs_service" "service" {
   # Workflow deploy-ecs.yml đăng ký revision mới (image tag = commit SHA) và trỏ service sang đó.
   # Bỏ qua để `terraform apply` không kéo service về revision image :latest của Terraform.
   lifecycle {
-    ignore_changes = [task_definition]
+    ignore_changes = [task_definition, desired_count]
   }
 
   depends_on = [
```

`modules/compute/variables.tf`:

```diff
@@ -73,15 +73,25 @@ variable "media_bucket_arn" {
   type        = string
 }
 
-variable "desired_count" {
-  description = "Số task mỗi service. Đặt 0 khi không làm việc để không tốn tiền Fargate (ALB vẫn tính phí)"
+variable "services_enabled" {
+  description = "false thì mọi service về 0 task"
+  type        = bool
+}
+
+variable "autoscaling_min_capacity" {
+  description = "Số task tối thiểu mỗi service khi đang bật"
+  type        = number
+}
+
+variable "autoscaling_max_capacity" {
+  description = "Số task tối đa của service có Auto Scaling"
   type        = number
-  default     = 1
+}
 
-  validation {
-    condition     = var.desired_count >= 0 && var.desired_count <= 2
-    error_message = "desired_count phải từ 0 đến 2 để giữ chi phí thấp."
-  }
+variable "autoscaling_cpu_target" {
+  description = "CPU trung bình (%) mà Auto Scaling giữ"
+  type        = number
+  default     = 60
 }
 
 variable "enable_execute_command" {
```

`variables.tf`:

```diff
@@ -38,10 +38,32 @@ variable "vpc_cidr" {
   default     = "10.0.0.0/16"
 }
 
-variable "service_desired_count" {
-  description = "Số task mỗi ECS service; đặt 0 khi không làm việc để tiết kiệm (ALB vẫn tính phí)"
+variable "services_enabled" {
+  description = "Bật các ECS service. Đặt false khi nghỉ: mọi service về 0 task (ALB vẫn tính phí)"
+  type        = bool
+  default     = true
+}
+
+variable "autoscaling_min_capacity" {
+  description = "Số task tối thiểu mỗi service khi đang bật"
   type        = number
   default     = 1
+
+  validation {
+    condition     = var.autoscaling_min_capacity >= 1 && var.autoscaling_min_capacity <= 2
+    error_message = "autoscaling_min_capacity phải từ 1 đến 2. Muốn tắt service thì đặt services_enabled = false."
+  }
+}
+
+variable "autoscaling_max_capacity" {
+  description = "Số task tối đa của job-service và application-service khi có tải"
+  type        = number
+  default     = 3
+
+  validation {
+    condition     = var.autoscaling_max_capacity >= var.autoscaling_min_capacity && var.autoscaling_max_capacity <= 4
+    error_message = "autoscaling_max_capacity phải từ autoscaling_min_capacity đến 4 để giữ chi phí và số kết nối RDS."
+  }
 }
 
 variable "enable_ecs_exec" {
```

`main.tf` (gồm cả Budget: không tính credit để cảnh báo hoạt động):

```diff
@@ -19,6 +19,10 @@ resource "aws_budgets_budget" "monthly" {
   limit_unit   = "USD"
   time_unit    = "MONTHLY"
 
+  cost_types {
+    include_credit = false
+  }
+
   # Báo sớm khi chi phí thực tế vượt 50% và 80% ngân sách tháng.
   dynamic "notification" {
     for_each = [50, 80]
@@ -114,26 +118,28 @@ module "storage" {
 module "compute" {
   source = "./modules/compute"
 
-  project_name           = var.project_name
-  vpc_id                 = module.network.vpc_id
-  private_subnet_ids     = module.network.private_subnet_ids
-  public_subnet_ids      = module.network.public_subnet_ids
-  alb_security_group_id  = module.network.alb_security_group_id
-  ecs_security_group_id  = module.network.ecs_security_group_id
-  ecr_repository_urls    = { for name, repo in aws_ecr_repository.service : name => repo.repository_url }
-  db_secret_arns         = module.database.db_secret_arns
-  db_port                = module.database.rds_port
-  events_table_name      = module.database.dynamodb_table_names.recommendation_events
-  events_table_arn       = module.database.dynamodb_table_arns.recommendation_events
-  cv_bucket_name         = module.storage.bucket_names["cv"]
-  media_bucket_name      = module.storage.bucket_names["media"]
-  cv_bucket_arn          = module.storage.bucket_arns["cv"]
-  media_bucket_arn       = module.storage.bucket_arns["media"]
-  media_base_url         = module.cdn.media_base_url
-  events_queue_url       = module.messaging.events_queue_url
-  events_queue_arn       = module.messaging.events_queue_arn
-  desired_count          = var.service_desired_count
-  enable_execute_command = var.enable_ecs_exec
+  project_name             = var.project_name
+  vpc_id                   = module.network.vpc_id
+  private_subnet_ids       = module.network.private_subnet_ids
+  public_subnet_ids        = module.network.public_subnet_ids
+  alb_security_group_id    = module.network.alb_security_group_id
+  ecs_security_group_id    = module.network.ecs_security_group_id
+  ecr_repository_urls      = { for name, repo in aws_ecr_repository.service : name => repo.repository_url }
+  db_secret_arns           = module.database.db_secret_arns
+  db_port                  = module.database.rds_port
+  events_table_name        = module.database.dynamodb_table_names.recommendation_events
+  events_table_arn         = module.database.dynamodb_table_arns.recommendation_events
+  cv_bucket_name           = module.storage.bucket_names["cv"]
+  media_bucket_name        = module.storage.bucket_names["media"]
+  cv_bucket_arn            = module.storage.bucket_arns["cv"]
+  media_bucket_arn         = module.storage.bucket_arns["media"]
+  media_base_url           = module.cdn.media_base_url
+  events_queue_url         = module.messaging.events_queue_url
+  events_queue_arn         = module.messaging.events_queue_arn
+  services_enabled         = var.services_enabled
+  autoscaling_min_capacity = var.autoscaling_min_capacity
+  autoscaling_max_capacity = var.autoscaling_max_capacity
+  enable_execute_command   = var.enable_ecs_exec
 }
 
 module "auth" {
```

`terraform.tfvars.example`: thay `service_desired_count = 1` bằng `services_enabled = true`, kèm chú thích "Đặt false khi nghỉ để mọi service về 0 task; ALB vẫn tính phí". Trong `terraform.tfvars` của mình thay `service_desired_count = 0` bằng `services_enabled = false`.

- [x] **Bước 4:** Sửa module monitoring.

```diff
@@ -27,17 +27,23 @@ locals {
       ]
     },
     {
-      title = "ECS: CPU (%)", x = 0, y = 9, width = 12, stat = "Average"
+      title = "ECS: CPU (%)", x = 0, y = 9, width = 8, stat = "Average"
       metrics = [for s in var.ecs_service_names :
         ["AWS/ECS", "CPUUtilization", "ClusterName", var.ecs_cluster_name, "ServiceName", s, { label = s }]
       ]
     },
     {
-      title = "ECS: bộ nhớ (%)", x = 12, y = 9, width = 12, stat = "Average"
+      title = "ECS: bộ nhớ (%)", x = 8, y = 9, width = 8, stat = "Average"
       metrics = [for s in var.ecs_service_names :
         ["AWS/ECS", "MemoryUtilization", "ClusterName", var.ecs_cluster_name, "ServiceName", s, { label = s }]
       ]
     },
+    {
+      title = "ECS: số task", x = 16, y = 9, width = 8, stat = "Maximum"
+      metrics = [for s in var.ecs_service_names :
+        ["AWS/ECS", "LiveTaskCount", "ClusterName", var.ecs_cluster_name, "ServiceName", s, { label = s }]
+      ]
+    },
     {
       title = "RDS: CPU (%)", x = 0, y = 15, width = 12, stat = "Average"
       metrics = [
@@ -3,7 +3,7 @@
 
 resource "aws_cloudwatch_metric_alarm" "api_5xx" {
   alarm_name        = "${var.project_name}-api-5xx"
-  alarm_description = "API Gateway trả từ 5 lỗi 5xx trở lên trong 5 phút. Khi service_desired_count = 0, API trả 503 nên alarm này bật là bình thường."
+  alarm_description = "API Gateway trả từ 5 lỗi 5xx trở lên trong 5 phút. Khi services_enabled = false, API trả 503 nên alarm này bật là bình thường."
 
   namespace   = "AWS/ApiGateway"
   metric_name = "5xx"
```

- [x] **Bước 5:** Kiểm tra (trong `infra/terraform`):

```powershell
terraform fmt -check -recursive
terraform validate
terraform plan
terraform plan "-var=services_enabled=true"
terraform plan "-var=autoscaling_min_capacity=0"
terraform plan "-var=autoscaling_max_capacity=5"
```

Mong đợi: `validate` thành công; hai lệnh `plan` đầu ra `6 to add, 3 to change, 0 to destroy` (thêm 4 target, 2 policy; sửa Budget, dashboard, mô tả alarm 5xx; **không** có `aws_ecs_service`); hai lệnh cuối báo lỗi validation.

- [x] **Bước 6:** Commit `feat(infra): ECS Auto Scaling theo CPU 60% cho job và application (việc 47)`

### Task 2: Tài liệu và PR

**Files:** Modify `infra/README.md`, `docs/project_overview.md`

- [x] **Bước 1:** `infra/README.md`: đổi mọi chỗ ghi `service_desired_count` sang `services_enabled` (mục Tắt/bật task, Giám sát, Deploy, Lưu ý chi phí); bật lại bằng `terraform apply "-var=services_enabled=true"` nếu tfvars đang để `false`. Thêm mục "Auto Scaling": service nào, khoảng task, đổi bằng biến nào, không chỉnh tay hai alarm `TargetTracking-*` do AWS tạo (alarm CPU thấp ở trạng thái ALARM lúc rảnh là bình thường, không gửi email), xem lịch sử bằng `aws application-autoscaling describe-scaling-activities --service-namespace ecs`.
- [x] **Bước 2:** `docs/project_overview.md`, dòng ECS: ghi rõ job và application từ 1 đến 3 task, CPU 60%.
- [x] **Bước 3:** `git grep service_desired_count -- infra docs ':!docs/superpowers'` chỉ còn dòng cảnh báo về biến cũ trong `infra/README.md`. `docs/cost-report.md` nằm ở PR 46 và còn nhắc biến cũ: PR nào merge sau thì sửa.
- [x] **Bước 4:** Commit `docs(infra): hướng dẫn Auto Scaling và cách tắt service mới (việc 47)`, push, mở PR kèm bản plan đã che ID. PR ghi rõ: **ai có `terraform.tfvars` riêng phải đổi sang `services_enabled`**.

### Task 3: Apply và kiểm tra trên AWS (sau khi merge)

- [ ] **Bước 1:** `terraform plan "-out=tfplan"` rồi `terraform apply tfplan`. Mong đợi 6 added, 3 changed; plan lại ra `No changes`; 4 service vẫn 0 task. Lần đầu AWS tự tạo role `AWSServiceRoleForApplicationAutoScaling_ECSService`.
- [ ] **Bước 2:** RDS đang `available`, bật service: `terraform apply "-var=services_enabled=true"`. Mong đợi 4 service tự lên 1 task, 4 endpoint health trả 200.
- [ ] **Bước 3:** `aws application-autoscaling describe-scaling-policies --service-namespace ecs`: 2 policy, target 60. Dashboard có biểu đồ "ECS: số task".
- [ ] **Bước 4:** Đổi số task ngoài Terraform: `aws ecs update-service --cluster recruitment-cluster --service job-service --desired-count 2`, rồi `terraform plan "-var=services_enabled=true"`. Mong đợi `No changes`.
- [ ] **Bước 5:** Chờ khoảng 15–20 phút không có tải. Mong đợi job-service tự về 1 task, có dòng trong scaling activities. (Tăng task khi có tải thật là phần của việc 48.)
- [ ] **Bước 6:** Tắt: `terraform apply "-var=services_enabled=false"`. Mong đợi cả 4 service về 0 task.
- [ ] **Bước 7:** Xóa `tfplan`, cập nhật Notion việc 47 (PR, "Xong").

## Ảnh hưởng cần biết

- **Budget:** tháng này đã dùng khoảng 10,3 USD trên ngân sách 20 USD (đo 11/12). Khi bỏ credit, email cảnh báo 50% nhiều khả năng gửi ngay sau apply.
- **Chi phí:** Auto Scaling không tính phí. Nhiều nhất thêm 4 task Fargate Spot khi có tải. Policy tạo thêm alarm (thường 2 mỗi policy), tổng khoảng 11, vượt mức miễn phí 10 alarm: khoảng 0,1 USD/tháng.
- **Việc 48:** user-service và recommendation-service không tăng task; nếu tải nộp hồ sơ nghẽn ở user-service thì thêm `"user"` vào `autoscaled_services`.
