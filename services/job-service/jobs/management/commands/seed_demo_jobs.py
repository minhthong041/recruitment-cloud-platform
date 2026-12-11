"""Nạp tin tuyển dụng mẫu cho demo và load test.

    python manage.py seed_demo_jobs            # nạp (chạy lại không tạo trùng)
    python manage.py seed_demo_jobs --clear    # chỉ xóa dữ liệu mẫu

Cần migration 0004 (kỹ năng ngoài IT) đã chạy. Tin do nhà tuyển dụng có id cố định trong
jobs/demo_data.py đăng; tài khoản tương ứng được tạo bởi `seed_demo_users` của user-service.
Tin khóa theo (employer_id, title): chạy lại chỉ cập nhật nội dung và gia hạn hạn nộp.
"""

from datetime import timedelta

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction
from django.utils import timezone

from jobs import demo_data
from jobs.models import Currency, Job, JobSkill, JobStatus, Province, Skill, WorkModel

DEADLINE_DAYS = 60


class Command(BaseCommand):
    help = "Nạp (hoặc xóa với --clear) tin tuyển dụng mẫu."

    def add_arguments(self, parser):
        parser.add_argument("--clear", action="store_true", help="Chỉ xóa tin mẫu, không nạp lại.")

    def handle(self, *args, **options):
        employer_ids = [employer["id"] for employer in demo_data.EMPLOYERS]
        if options["clear"]:
            deleted, _ = Job.objects.filter(employer_id__in=employer_ids).delete()
            self.stdout.write(f"Đã xóa {deleted} bản ghi dữ liệu mẫu (tin và kỹ năng gắn kèm).")
            return
        with transaction.atomic():
            created, updated = self.seed()
        self.stdout.write(self.style.SUCCESS(f"Tin mẫu: tạo mới {created}, cập nhật {updated}."))

    def seed(self):
        skills = {skill.slug: skill for skill in Skill.objects.all()}
        work_models = {model.name: model for model in WorkModel.objects.all()}
        vnd = Currency.objects.filter(code="VND").first()
        provinces = set(Province.objects.values_list("code", flat=True))
        if not vnd or not work_models:
            raise CommandError("Thiếu danh mục tiền tệ/hình thức làm việc; chạy migrate trước.")

        today = timezone.localdate()
        now = timezone.now()
        created = updated = 0
        sequence = 0
        for index, employer in enumerate(demo_data.EMPLOYERS):
            if employer["province_code"] not in provinces:
                raise CommandError(
                    f"Không có tỉnh {employer['province_code']}; chạy migrate trước."
                )
            for title, slugs, low, high, work_model, employment_type in demo_data.JOBS[index]:
                missing = [slug for slug in slugs if slug not in skills]
                if missing:
                    raise CommandError(
                        f"Thiếu kỹ năng {', '.join(missing)}: chạy migrate để nạp migration 0004."
                    )
                description, requirements = demo_data.build_description(employer, title)
                job, was_created = Job.objects.update_or_create(
                    employer_id=employer["id"],
                    title=title,
                    defaults={
                        "description": description,
                        "requirements": requirements,
                        "salary_min": low * 1_000_000,
                        "salary_max": high * 1_000_000,
                        "currency": vnd,
                        "work_model": work_models[work_model],
                        "status": JobStatus.OPEN,
                        "province_id": employer["province_code"],
                        "deadline": today + timedelta(days=DEADLINE_DAYS),
                        "company_name": employer["company_name"],
                        "employment_type": employment_type,
                    },
                )
                JobSkill.objects.filter(job=job).delete()
                JobSkill.objects.bulk_create(
                    JobSkill(job=job, skill=skills[slug]) for slug in slugs
                )
                if was_created:
                    # Rải created_at để danh sách "mới nhất" có thứ tự khác nhau khi demo.
                    Job.objects.filter(pk=job.pk).update(
                        created_at=now - timedelta(hours=sequence * 5)
                    )
                created += was_created
                updated += not was_created
                sequence += 1
        return created, updated
