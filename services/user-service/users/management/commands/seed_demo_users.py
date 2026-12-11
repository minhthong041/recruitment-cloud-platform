"""Nạp tài khoản mẫu (nhà tuyển dụng và ứng viên) cho demo và load test.

    python manage.py seed_demo_users                  # nạp (chạy lại không tạo trùng)
    python manage.py seed_demo_users --skip-skills    # không gọi Job Service, bỏ kỹ năng ứng viên
    python manage.py seed_demo_users --clear          # chỉ xóa dữ liệu mẫu

Đây là bản ghi trong user_db, không phải tài khoản Cognito: dùng cho trang công ty, hồ sơ ứng viên,
và làm dữ liệu cho gợi ý/load test. Muốn đăng nhập thật thì tạo user trên Cognito.
Kỹ năng ứng viên lưu skill_id, nên cần Job Service đã chạy migration kỹ năng (JOB_SERVICE_URL).
"""

from datetime import date

from django.core.management.base import BaseCommand, CommandError
from django.db import transaction

from users import demo_data
from users.job_client import JobServiceUnavailable, fetch_skill_ids
from users.models import (
    CandidateProfile,
    CandidateSkill,
    CompanyProfile,
    Role,
    User,
    UserAddress,
    Ward,
    WorkExperience,
)


class Command(BaseCommand):
    help = "Nạp (hoặc xóa với --clear) tài khoản mẫu."

    def add_arguments(self, parser):
        parser.add_argument("--clear", action="store_true", help="Chỉ xóa dữ liệu mẫu.")
        parser.add_argument(
            "--skip-skills",
            action="store_true",
            help="Không gọi Job Service; ứng viên mẫu sẽ không có kỹ năng.",
        )

    def handle(self, *args, **options):
        ids = [item["id"] for item in demo_data.EMPLOYERS + demo_data.CANDIDATES]
        if options["clear"]:
            deleted, _ = User.objects.filter(id__in=ids).delete()
            self.stdout.write(f"Đã xóa {deleted} bản ghi dữ liệu mẫu (tài khoản và hồ sơ gắn kèm).")
            return

        skill_ids = {}
        if not options["skip_skills"]:
            try:
                skill_ids = fetch_skill_ids()
            except JobServiceUnavailable as exc:
                raise CommandError(
                    "Không gọi được Job Service để lấy mã kỹ năng. Kiểm tra JOB_SERVICE_URL "
                    "hoặc chạy lại với --skip-skills."
                ) from exc

        with transaction.atomic():
            self.seed_employers()
            self.seed_candidates(skill_ids)
        self.stdout.write(
            self.style.SUCCESS(
                f"Đã nạp {len(demo_data.EMPLOYERS)} nhà tuyển dụng và "
                f"{len(demo_data.CANDIDATES)} ứng viên mẫu."
            )
        )

    def seed_employers(self):
        role = Role.objects.get(name=Role.EMPLOYER)
        for item in demo_data.EMPLOYERS:
            user, _ = User.objects.update_or_create(
                id=item["id"], defaults={"role": role, "email": item["email"], "is_active": True}
            )
            CompanyProfile.objects.update_or_create(
                user=user,
                defaults={
                    "company_name": item["company_name"],
                    "website": item["website"],
                    "description": item["description"],
                },
            )

    def seed_candidates(self, skill_ids):
        role = Role.objects.get(name=Role.CANDIDATE)
        for item in demo_data.CANDIDATES:
            user, _ = User.objects.update_or_create(
                id=item["id"], defaults={"role": role, "email": item["email"], "is_active": True}
            )
            profile, _ = CandidateProfile.objects.update_or_create(
                user=user,
                defaults={
                    "full_name": item["full_name"],
                    "phone_number": item["phone_number"],
                    "experience_years": item["experience_years"],
                    "bio": item["bio"],
                },
            )
            self.replace_skills(profile, item["skills"], skill_ids)
            self.replace_experiences(profile, item["experiences"])
            self.replace_address(user, item["address"])

    def replace_skills(self, profile, skills, skill_ids):
        CandidateSkill.objects.filter(candidate=profile).delete()
        rows = []
        for slug, years in skills:
            if slug in skill_ids:
                rows.append(
                    CandidateSkill(
                        candidate=profile, skill_id=skill_ids[slug], years_of_experience=years
                    )
                )
            elif skill_ids:
                raise CommandError(
                    f"Job Service chưa có kỹ năng '{slug}': chạy migrate job-service."
                )
        CandidateSkill.objects.bulk_create(rows)

    def replace_experiences(self, profile, experiences):
        WorkExperience.objects.filter(candidate=profile).delete()
        WorkExperience.objects.bulk_create(
            WorkExperience(
                candidate=profile,
                company_name=company,
                job_title=title,
                start_date=date.fromisoformat(start),
                end_date=date.fromisoformat(end) if end else None,
                description=description,
            )
            for company, title, start, end, description in experiences
        )

    def replace_address(self, user, address):
        province_code, line = address
        ward = Ward.objects.filter(province_id=province_code).order_by("code").first()
        if ward is None:
            raise CommandError(f"Không có xã/phường của tỉnh {province_code}; chạy migrate trước.")
        UserAddress.objects.filter(user=user).delete()
        UserAddress.objects.create(
            user=user,
            ward=ward,
            address_line_text1=line,
            full_address_text=f"{line}, {ward.name}, {ward.province.name}",
        )
