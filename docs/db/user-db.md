# Schema: user_db
Database: pgsql
Tables: 9
Columns are NOT NULL unless marked nullable.

## users -- id = Cognito sub. Role gốc nằm ở Cognito group; bảng roles chỉ là bản sao để truy vấn.
id: uuid PK
role_id: int FK indexed
email: varchar(100)
created_at: timestamptz
is_active: boolean default:true
lock_reason: varchar(500) nullable
updated_at: timestamptz nullable

## candidate_profiles
user_id: uuid PK FK
full_name: varchar(255)
phone_number: varchar(20) unique nullable
avatar_key: varchar(255) nullable
experience_years: int nullable
bio: text nullable
updated_at: timestamptz nullable

## roles
id: serial PK
name: varchar(50) unique -- candidate, employer, admin (trùng tên nhóm Cognito)

## company_profiles
user_id: uuid PK FK
company_name: varchar(255)
description: text nullable
website: varchar(255) unique nullable
logo_key: varchar(255) nullable
updated_at: timestamptz nullable

## provinces
code: varchar(10) PK
name: varchar(50)

## wards
code: varchar(10) PK
province_code: varchar(10) FK indexed
name: varchar(50)

## user_addresses
id: serial PK
user_id: uuid FK indexed
ward_code: varchar(10) FK indexed
address_line_text1: varchar(100)
address_line_text2: varchar(100) nullable
full_address_text: varchar(255)

## work_experiences
id: serial PK
user_id: uuid FK indexed
company_name: varchar(255)
job_title: varchar(255)
start_date: date
end_date: date nullable
description: text nullable

## candidate_skills
candidate_id: uuid FK
skill_id: int
years_of_experience: int nullable

## Relationships
roles.id → users.role_id (one-to-many)
users.id → company_profiles.user_id (one-to-one)
wards.code → user_addresses.ward_code (one-to-many)
candidate_profiles.user_id → work_experiences.user_id (one-to-many)
candidate_profiles.user_id → candidate_skills.candidate_id (one-to-many)
provinces.code → wards.province_code (one-to-many)
users.id → user_addresses.user_id (one-to-many)
users.id → candidate_profiles.user_id (one-to-one)

## Groups
user_db: users, candidate_profiles, roles, company_profiles, provinces, wards, user_addresses, work_experiences, candidate_skills

## Indexes
candidate_skills.9f20c965-3275-4569-826b-9b35601cbcdf (primary): candidate_id, skill_id
users.idx_users_email_lower: lower(email) -- không UNIQUE; email lưu chữ thường, so sánh không phân biệt hoa/thường

## Notes
"candidate_skills.skill_id là tham chiếu logic tới job_db.skills.id (không có FK, Job Service sở hữu danh mục kỹ năng). provinces/wards dùng mã đơn vị hành chính chuẩn, nạp cùng bộ dữ liệu với job_db." (near: candidate_skills)
