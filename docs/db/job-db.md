# Schema: job_db
Database: pgsql
Tables: 6
Columns are NOT NULL unless marked nullable.

## jobs
id: uuid PK
employer_id: uuid indexed
title: varchar(255)
description: text
requirements: text
salary_min: decimal(15,2) nullable -- salary_min <= salary_max
salary_max: decimal(15,2) nullable -- salary_min <= salary_max
currency_id: int FK indexed nullable
work_model_id: int FK indexed
status: enum
created_at: timestamptz
updated_at: timestamptz nullable
rejection_reason: text nullable -- lý do trả tin về Nháp, xóa khi gửi duyệt lại
removed_reason: text nullable -- lý do admin gỡ tin
removed_at: timestamptz nullable
province_code: varchar(10) FK indexed
deadline: date nullable
company_name: varchar(255)
company_logo_key: varchar(255) nullable
employment_type: enum

## currencies
id: serial PK
name: varchar(50)
code: varchar(10) unique

## work_models
id: serial PK
name: varchar(20) unique

## skills
id: serial PK
name: varchar(50) unique
slug: varchar(50) unique

## job_skills
job_id: uuid FK indexed
skill_id: int FK indexed

## provinces
code: varchar(10) PK
name: varchar(50) unique

## Relationships
currencies.id → jobs.currency_id (one-to-many)
jobs.id → job_skills.job_id (one-to-many)
skills.id → job_skills.skill_id (one-to-many)
work_models.id → jobs.work_model_id (one-to-many)
provinces.code → jobs.province_code (one-to-many)

## Groups
job_db: jobs, currencies, work_models, skills, job_skills, provinces

## Enums
jobs.status: Draft, Pending, Open, Closed, Removed
jobs.employment_type: FullTime, PartTime, Internship

## Indexes
jobs.591a839a-48a8-4925-b671-0c3f4a9c4f10 (index): status, created_at
job_skills.513a8d58-29c3-4663-8b6e-ad25310fceed (primary): job_id, skill_id

## Notes
"Tạo bằng migration (DrawSQL không biểu diễn được): jobs.search_vector tsvector GENERATED ALWAYS AS (setweight(to_tsvector('simple', T), 'A') || setweight(to_tsvector('simple', D), 'B')) STORED + index GIN idx_jobs_search_vector, với T = title, D = description || ' ' || requirements, mỗi văn bản ghép thêm bản bỏ gạch nối giữa hai chữ (Front-end → Frontend) để tìm frontend khớp front-end (migration 0005), rồi ghép thêm bản bỏ dấu jobs_unaccent(...) (hàm IMMUTABLE bọc extension unaccent) để tìm không dấu (migration 0006). CHECK (salary_min IS NULL OR salary_max IS NULL OR salary_min <= salary_max). CHECK (salary_min IS NULL AND salary_max IS NULL OR currency_id IS NOT NULL)." (near: job_skills)
"company_name, company_logo_key là bản sao từ User Service lúc tạo/sửa job, để trang danh sách không phải gọi User Service cho từng job." (near: job_skills)
